'use client';

import { API_PREFIX } from './api';
import type { OcrLine, OcrWord } from './ocrParse';

export type PdfImportResult = {
	text: string;
	lines: OcrLine[];
	width: number;
	height: number;
	pageCount: number;
	previewUrl: string;
	/** 第一页渲染图：用于扫描版 PDF 走 OCR */
	canvas: HTMLCanvasElement | null;
	hasText: boolean;
};

/**
 * 只请求服务端文本层（不加载浏览器端 pdf.js）。
 * 批量上传 PDF 时优先走这里：既不需要预览渲染，也避免开发模式 HMR 后旧页面的 pdf.js 动态 chunk 失效。
 */
export const extractPdfTextViaServer = async (
	file: File
): Promise<{ text: string; lines: OcrLine[]; width: number; height: number; pageCount: number; hasText: boolean } | null> => {
	try {
		const bytes = new Uint8Array(await file.arrayBuffer());
		let binary = '';
		const chunk = 0x8000;
		for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
		const res = await fetch(`${API_PREFIX}/api/pdf`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ dataBase64: btoa(binary) }),
		});
		const j: any = await res.json().catch(() => null);
		if (j?.ok && typeof j.text === 'string') {
			return {
				text: j.text,
				lines: Array.isArray(j.lines) ? j.lines : [],
				width: Number(j.width) || 0,
				height: Number(j.height) || 0,
				pageCount: Number(j.pageCount) || 1,
				hasText: !!j.hasText,
			};
		}
	} catch {
		// 服务端不可用：调用方可回退 loadPdfForImport
	}
	return null;
};

/** pdf.js v4 在某些旧浏览器/旧 WebView 需要 Promise.withResolvers */
const polyfillPromiseWithResolvers = () => {
	const P: any = Promise;
	if (typeof P.withResolvers !== 'function') {
		P.withResolvers = function () {
			let resolve: any;
			let reject: any;
			const promise = new this((res: any, rej: any) => {
				resolve = res;
				reject = rej;
			});
			return { promise, resolve, reject };
		};
	}
};

/**
 * 读取 PDF：提取文本层（电子发票 PDF 自带完整文字，无需 OCR），
 * 同时把第一页渲染成 canvas 作为预览；若 PDF 是扫描图片（无文本层），调用方可用该 canvas 走 OCR。
 */
export const loadPdfForImport = async (file: File): Promise<PdfImportResult> => {
	polyfillPromiseWithResolvers();
	const pdfjs: any = await import('pdfjs-dist');
	pdfjs.GlobalWorkerOptions.workerSrc = `${API_PREFIX}/pdfjs/pdf.worker.min.mjs`;

	const data = new Uint8Array(await file.arrayBuffer());
	// 在把 data 交给 pdf.js 之前先转成 base64：pdf.js 会把 ArrayBuffer transfer 给 worker，
	// 之后原 Uint8Array 会被 detach（length=0），届时再读就是空的（Edge 上表现为 /api/pdf 400）。
	let pdfBase64 = '';
	{
		let binary = '';
		const chunk = 0x8000;
		for (let i = 0; i < data.length; i += chunk) binary += String.fromCharCode(...data.subarray(i, i + chunk));
		pdfBase64 = btoa(binary);
	}
	const doc = await pdfjs.getDocument({
		data,
		cMapUrl: `${API_PREFIX}/pdfjs/cmaps/`,
		cMapPacked: true,
		standardFontDataUrl: `${API_PREFIX}/pdfjs/standard_fonts/`,
	}).promise;

	const pageCount: number = doc.numPages;
	const firstPage = await doc.getPage(1);
	const baseViewport = firstPage.getViewport({ scale: 1 });
	const width = baseViewport.width;
	const height = baseViewport.height;

	const scale = Math.max(2, Math.min(3.5, 1800 / Math.max(width, 1)));
	const viewport = firstPage.getViewport({ scale });
	const canvas = document.createElement('canvas');
	canvas.width = Math.round(viewport.width);
	canvas.height = Math.round(viewport.height);
	const ctx = canvas.getContext('2d');
	let previewUrl = '';
	if (ctx) {
		ctx.fillStyle = '#ffffff';
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		await firstPage.render({ canvasContext: ctx, viewport }).promise;
		previewUrl = canvas.toDataURL('image/jpeg', 0.9);
	}

	// 提取文本层：优先由服务端 Node 端读取（本地 cmaps，避免 Edge 等浏览器 Worker 里
	// HTTP 加载 bcmap 失败导致中文 CID 字体映射为空、误判无文字层）。服务端失败再回退浏览器本地提取。
	let text = '';
	let allLines: OcrLine[] = [];
	let serverOk = false;
	try {
		const res = await fetch(`${API_PREFIX}/api/pdf`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ dataBase64: pdfBase64 }),
		});
		const j: any = await res.json().catch(() => null);
		if (j?.ok && typeof j.text === 'string') {
			text = j.text;
			allLines = Array.isArray(j.lines) ? j.lines : [];
			serverOk = true;
		}
	} catch {
		// 服务端不可用：使用浏览器本地提取
	}

	if (!serverOk) {
		const texts: string[] = [];
		const maxPages = Math.min(pageCount, 3);
		for (let i = 1; i <= maxPages; i++) {
			const page = i === 1 ? firstPage : await doc.getPage(i);
			const tc = await page.getTextContent();
			const items: { str: string; x: number; y: number }[] = [];
			for (const item of tc.items as any[]) {
				const str = String(item.str ?? '').trim();
				if (!str) continue;
				items.push({ str, x: Number(item.transform?.[4] ?? 0), y: Number(item.transform?.[5] ?? 0) });
			}
			items.sort((a, b) => b.y - a.y || a.x - b.x);
			const rows: { y: number; items: { str: string; x: number; y: number }[] }[] = [];
			for (const it of items) {
				const row = rows.find((r) => Math.abs(r.y - it.y) <= 3);
				if (row) row.items.push(it);
				else rows.push({ y: it.y, items: [it] });
			}
			rows.sort((a, b) => b.y - a.y);
			for (const row of rows) {
				row.items.sort((a, b) => a.x - b.x);
				let lineText = '';
				for (const it of row.items) {
					if (lineText && /[A-Za-z0-9]$/.test(lineText) && /^[A-Za-z0-9]/.test(it.str)) lineText += ' ';
					lineText += it.str;
				}
				texts.push(lineText);
				const words: OcrWord[] = row.items.map((it) => ({ text: it.str, x: it.x, y: it.y, w: 0, h: 0 }));
				allLines.push({ text: lineText, words });
			}
		}
		text = texts.join('\n');
	}

	// 只要提取到可见字符（≥8 个非空白字符）就认为有文本层；文本是否能解析由后续解析器判断。
	const visibleChars = text.replace(/\s/g, '').length;
	const hasText = visibleChars >= 8;

	return { text, lines: allLines, width, height, pageCount, previewUrl, canvas, hasText };
};

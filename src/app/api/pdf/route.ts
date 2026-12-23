import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { join, sep } from 'node:path';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type PdfLine = { text: string; words: { text: string; x: number; y: number; w: number; h: number }[] };

/**
 * 服务端 PDF 文本层提取。
 * 浏览器里 pdf.js 通过 HTTP 加载 bcmap 在部分浏览器（如 Edge 的 Worker 环境）会失败，
 * 导致中文 CID 字体映射不出来、文字层被判为空。Node 端用本地文件路径加载 cmaps 稳定可靠。
 */
export async function POST(req: Request) {
	try {
		const body = (await req.json()) as { dataBase64?: string };
		if (!body.dataBase64) return Response.json({ ok: false, error: '缺少 PDF 数据' }, { status: 400 });
		const buf = Buffer.from(body.dataBase64, 'base64');
		if (buf.length < 100) return Response.json({ ok: false, error: 'PDF 数据为空' }, { status: 400 });

		const root = join(process.cwd(), 'node_modules', 'pdfjs-dist');
		const cmapUrl = join(root, 'cmaps') + sep;
		const fontUrl = join(root, 'standard_fonts') + sep;

		const loadingTask = getDocument({
			data: new Uint8Array(buf),
			useSystemFonts: true,
			disableFontFace: true,
			cMapUrl: cmapUrl,
			cMapPacked: true,
			standardFontDataUrl: fontUrl,
			verbosity: 0,
		});
		const doc = await loadingTask.promise;
		const pageCount: number = doc.numPages;
		const firstPage = await doc.getPage(1);
		const base = firstPage.getViewport({ scale: 1 });

		const lines: PdfLine[] = [];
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
				lines.push({ text: lineText, words: row.items.map((it) => ({ text: it.str, x: it.x, y: it.y, w: 0, h: 0 })) });
			}
		}

		const text = texts.join('\n');
		const hasText = text.replace(/\s/g, '').length >= 8;
		return Response.json({ ok: true, text, lines, width: base.width, height: base.height, pageCount, hasText });
	} catch (e: any) {
		console.error('[pdf-text] failed:', e);
		return Response.json({ ok: false, error: e?.message ?? String(e) }, { status: 500 });
	}
}

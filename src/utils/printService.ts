'use client';

import { API_PREFIX } from './api';
import { buildPrintTicketData, getTicketStandardSize, renderTicketToCanvas } from './renderTicket';

export type PrinterInfo = {
	name: string;
	driver: string;
	port: string;
	status: string;
	isBTP: boolean;
	default: boolean;
};

export type PrintOptions = {
	printerName?: string;
	widthMm?: number;
	heightMm?: number;
	dpi?: number;
	threshold?: number;
	copies?: number;
	dither?: boolean;
	blankBackground?: boolean;
	blackWhiteTicketNo?: boolean;
	/** 紙帯の幅（印刷可能幅, mm）。この幅を超える券面は自動回転して印刷する */
	mediaWidthMm?: number;
	autoRotate?: boolean;
	/** 印刷範囲を示す黒枠を描く */
	frame?: boolean;
	/** 印刷前後の余白（mm, 撕纸保护） */
	padTopMm?: number;
	padBottomMm?: number;
};

export type PrintResult = {
	ok: boolean;
	error?: string;
	printer?: string;
	dots?: [number, number];
	paper?: [number, number];
	rotate?: number;
	pageWidthMm?: number;
	pageHeightMm?: number;
};

export const PRINT_SETTINGS_KEY = 'simticket.print.settings';
/** BTP-3300E は 305dpi、用紙幅 110mm / 最大印字幅 104mm */
export const MEDIA_PRINT_WIDTH_MM = 104;

export const loadPrintSettings = (): Partial<PrintOptions> => {
	try {
		return JSON.parse(localStorage.getItem(PRINT_SETTINGS_KEY) || '{}');
	} catch {
		return {};
	}
};

export const savePrintSettings = (settings: PrintOptions) => {
	try {
		localStorage.setItem(PRINT_SETTINGS_KEY, JSON.stringify(settings));
	} catch {}
};

let printerCache: PrinterInfo[] | null = null;

export const fetchPrinters = async (useCache = false): Promise<{ printers: PrinterInfo[]; recommended: string }> => {
	if (useCache && printerCache) {
		return { printers: printerCache, recommended: printerCache.find((p) => p.isBTP)?.name ?? printerCache[0]?.name ?? '' };
	}
	const res = await fetch(`${API_PREFIX}/api/print`);
	const data = await res.json();
	if (!data.ok) throw new Error(data.error || 'failed to load printers');
	printerCache = data.printers ?? [];
	return { printers: printerCache ?? [], recommended: data.recommended ?? '' };
};

/**
 * 券面を実際の標準サイズで描画して、ローカルの印刷 API へ送る。
 * 編集内容はそのまま（背景のみ空白化）。
 */
export const printTicket = async (
	companyId: number,
	ticketTypeId: number,
	ticketData: any,
	options: PrintOptions = {}
): Promise<PrintResult> => {
	const settings = loadPrintSettings();
	const standard = getTicketStandardSize(companyId, ticketData);
	const widthMm = options.widthMm ?? standard.width;
	const heightMm = options.heightMm ?? standard.height;
	const dpi = options.dpi ?? settings.dpi ?? 305;
	const threshold = options.threshold ?? settings.threshold ?? 150;
	const copies = options.copies ?? settings.copies ?? 1;
	const autoRotate = options.autoRotate ?? settings.autoRotate ?? true;
	const mediaWidthMm = options.mediaWidthMm ?? settings.mediaWidthMm ?? MEDIA_PRINT_WIDTH_MM;
	const rotate = autoRotate && widthMm > mediaWidthMm ? 90 : 0;
	const pageWidthMm = rotate ? heightMm : widthMm;
	const pageHeightMm = rotate ? widthMm : heightMm;

	await ensurePrinters();

	const targetW = (widthMm / 25.4) * dpi * 2;
	const targetH = (heightMm / 25.4) * dpi * 2;
	const maxPixels = 12_000_000;
	let renderW = targetW;
	let renderH = targetH;
	if (renderW * renderH > maxPixels) {
		const k = Math.sqrt(maxPixels / (renderW * renderH));
		renderW *= k;
		renderH *= k;
	}

	const canvas = await renderTicketToCanvas({
		companyId,
		ticketTypeId,
		ticketData: buildPrintTicketData(companyId, ticketData, {
			blankBackground: options.blankBackground ?? true,
			blackWhiteTicketNo: options.blackWhiteTicketNo ?? true,
		}),
		width: renderW,
		height: renderH,
	});

	if (options.frame ?? settings.frame) {
		const ctx = canvas.getContext('2d');
		if (ctx) {
			const lineWidth = Math.max(2, Math.round(canvas.width / 340));
			ctx.strokeStyle = '#000000';
			ctx.lineWidth = lineWidth;
			ctx.strokeRect(lineWidth / 2, lineWidth / 2, canvas.width - lineWidth, canvas.height - lineWidth);
		}
	}

	let printerName = options.printerName || settings.printerName || '';
	if (!printerName || !printerCache?.some((p) => p.name === printerName)) {
		printerName = printerCache?.find((p) => p.isBTP)?.name ?? printerCache?.[0]?.name ?? '';
	}

	const response = await fetch(`${API_PREFIX}/api/print`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			imageDataUrl: canvas.toDataURL('image/png'),
			printerName,
			widthMm: pageWidthMm,
			heightMm: pageHeightMm,
			dpi,
			threshold,
			copies,
			dither: options.dither ?? false,
			padTopMm: options.padTopMm ?? settings.padTopMm ?? 0,
			padBottomMm: options.padBottomMm ?? settings.padBottomMm ?? 10,
			rotate,
		}),
	});
	const result = (await response.json()) as PrintResult;
	if (!result.ok) throw new Error(result.error || 'print failed');
	return { ...result, rotate, pageWidthMm, pageHeightMm };
};

const ensurePrinters = async () => {
	if (!printerCache?.length) {
		await fetchPrinters().catch(() => {});
	}
};

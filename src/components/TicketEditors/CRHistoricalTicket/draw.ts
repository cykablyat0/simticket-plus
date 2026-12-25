import { drawQRCode } from '@/utils/utils';
import { CRHistoricalDrawParameters } from './type';
import { getHistoricalStyle } from './value';
import { normalizeRailwayPrice } from '@/utils/railwayPrice';

const FONT_FAMILIES: Record<string, string> = {
	宋体: '"SimSun", "Songti SC", serif',
	黑体: '"SimHei", "Heiti SC", sans-serif',
	楷体: '"KaiTi", "STKaiti", serif',
	魏碑: '"STXinwei", "华文新魏", "SimSun", serif',
	点阵: '"Courier New", "SimSun", monospace',
};

type TextOpts = { color?: string; align?: CanvasTextAlign; bold?: boolean; family?: string };

/** 装飾用の一次元バーコード（読み取り不可、見た目のみ） */
const drawDecorativeBarcode = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, text: string) => {
	let seed = 2166136261;
	for (const ch of text) seed = ((seed ^ ch.charCodeAt(0)) * 16777619) >>> 0;
	ctx.fillStyle = '#000000';
	let cx = x;
	while (cx < x + w - 1) {
		const v = (seed >>> (cx % 29)) & 7;
		const bar = 1 + (v & 3);
		const gap = 1 + ((v >> 2) & 2);
		if (cx + bar > x + w) break;
		ctx.fillRect(cx, y, bar, h);
		cx += bar + gap;
		seed = ((seed * 1103515245 + 12345) >>> 0);
	}
};

const formatDate = (value: string) => {
	const d = new Date(value);
	if (Number.isNaN(d.getTime())) return value;
	return `${d.getFullYear()}年${String(d.getMonth() + 1).padStart(2, '0')}月${String(d.getDate()).padStart(2, '0')}日`;
};

const tidy = (s: string) => (s ?? '').toString();

/**
 * 卡片式客票 / II型(1984) / 1996 / 2000 の券面を描く。
 */
export const drawCRHistoricalTicket = (canvas: HTMLCanvasElement | null, width: number, height: number, ctx: CanvasRenderingContext2D | null, partial: Partial<CRHistoricalDrawParameters>, onDone?: () => void) => {
	if (!canvas || !ctx) return;
	const style = getHistoricalStyle(Number(partial.style ?? 0));
	const p = { ...style, ...partial } as any as CRHistoricalDrawParameters;

	const w = Math.max(1, Math.round(width));
	const h = Math.max(1, Math.round(height));
	// 描画座標系はデザイン基準（カード=570x300、その他=900x600）。canvas の実サイズに合わせて拡縮する
	const baseW = style.id === 0 ? 570 : 900;
	const baseH = style.id === 0 ? 300 : 600;
	const k = Math.min(w / baseW, h / baseH);
	const ox = (w - baseW * k) / 2;
	const oy = (h - baseH * k) / 2;

	ctx.clearRect(0, 0, w, h);
	ctx.fillStyle = '#ffffff';
	ctx.fillRect(0, 0, w, h);

	ctx.save();
	ctx.translate(ox, oy);
	ctx.scale(k, k);

	const styleFamily = FONT_FAMILIES[p.fontStyle] ?? '"SimSun", serif';
	const text = (s: string, x: number, y: number, size: number, opts: TextOpts = {}) => {
		const { color = '#1a1a1a', align = 'left', bold = false, family = styleFamily } = opts;
		ctx.fillStyle = color;
		ctx.font = `${bold ? 'bold ' : ''}${size}px ${family}`;
		ctx.textAlign = align;
		ctx.fillText(tidy(s), x, y);
	};

	const pad = (v: string, n: number) => tidy(v).padStart(n, ' ');

	// ===== 卡片式客票 =====
	if (style.id === 0) {
		ctx.fillStyle = '#f6ecd2';
		ctx.fillRect(0, 0, 570, 300);
		ctx.strokeStyle = '#3b2f1e';
		ctx.lineWidth = 4;
		ctx.strokeRect(6, 6, 558, 288);
		ctx.strokeStyle = '#8a7550';
		ctx.lineWidth = 1;
		ctx.strokeRect(14, 14, 542, 272);

		text(p.ticketNo, 24, 46, 24, { color: '#b3121b', bold: true, family: '"Courier New", monospace' });
		text(p.headerTitle, 285, 50, 22, { align: 'center', bold: true, family: '"SimHei", sans-serif' });
		text(p.headerSubtitle, 285, 76, 15, { align: 'center', family: '"SimHei", sans-serif', color: '#5b4a32' });

		text(p.station1, 30, 148, 46, { bold: true, family: '"SimHei", sans-serif' });
		text(p.stationSuffix, 30 + 46 * Math.max(p.station1.length, 1) + 2, 148, 18, { family: '"SimHei", sans-serif' });
		text(p.arrowText, 285, 142, 24, { align: 'center', color: '#7a6a4f' });
		text(p.station2, 540, 148, 46, { align: 'right', bold: true, family: '"SimHei", sans-serif' });
		text(p.stationSuffix, 540 - 46 * Math.max(p.station2.length, 1) - 2, 148, 18, { family: '"SimHei", sans-serif', align: 'right' });

		ctx.strokeStyle = '#b9a887';
		ctx.lineWidth = 1;
		ctx.beginPath();
		ctx.moveTo(24, 168);
		ctx.lineTo(546, 168);
		ctx.stroke();

		text(p.seatClass, 30, 206, 26, { bold: true, family: '"SimHei", sans-serif' });
		text(`${normalizeRailwayPrice(p.price) || p.price} 元`, 30, 246, 24, { family: '"SimHei", sans-serif' });
		text(`车次 ${p.routeIdentifier}`, 285, 206, 22, { align: 'center', family: '"SimHei", sans-serif' });
		text(p.date || '', 540, 206, 20, { align: 'right', family: '"SimHei", sans-serif' });
		text(p.message, 540, 246, 15, { align: 'right', color: '#5b4a32' });
		text(p.serialCode, 30, 278, 11, { color: '#6b5a3e', family: '"Courier New", monospace' });
		text(p.footerNote, 540, 278, 11, { align: 'right', color: '#6b5a3e', family: '"SimHei", sans-serif' });

		if (p.showWatermark) {
			ctx.save();
			ctx.globalAlpha = 0.18;
			ctx.translate(285, 150);
			ctx.rotate(-Math.PI / 8);
			text(p.watermark || '样票', 0, 0, 64, { align: 'center', color: '#b3121b', bold: true, family: '"SimHei", sans-serif' });
			ctx.restore();
		}
	}

	// ===== II型客票(1984) =====
	if (style.id === 1) {
		ctx.fillStyle = '#f8f8f1';
		ctx.fillRect(0, 0, 900, 600);
		ctx.strokeStyle = '#222';
		ctx.lineWidth = 3;
		ctx.strokeRect(8, 8, 884, 584);
		ctx.strokeStyle = '#777';
		ctx.lineWidth = 1;
		ctx.strokeRect(18, 18, 864, 564);

		const mono = '"Courier New", monospace';
		text(p.headerTitle, 40, 66, 30, { bold: true, family: mono });
		text(p.headerSubtitle, 780, 66, 30, { bold: true, family: mono, align: 'right' });
		text(`票号 ${p.ticketNo}`, 780, 100, 18, { align: 'right', family: mono, color: '#333' });

		text(p.station1, 40, 200, 68, { bold: true, family: '"SimHei", sans-serif' });
		text(p.stationSuffix, 40 + 68 * Math.max(p.station1.length, 1) + 4, 200, 22, { family: '"SimHei", sans-serif' });
		text(p.arrowText, 450, 190, 40, { align: 'center', family: mono });
		text(p.station2, 860, 200, 68, { align: 'right', bold: true, family: '"SimHei", sans-serif' });
		text(p.stationSuffix, 860 - 68 * Math.max(p.station2.length, 1) - 4, 200, 22, { align: 'right', family: '"SimHei", sans-serif' });

		const rows: [string, string][] = [
			['车次', p.routeIdentifier],
			['日期', formatDate(p.date)],
			['时间', p.time],
			['席别', p.seatClass],
			['票价', `${normalizeRailwayPrice(p.price) || p.price} 元`],
		];
		rows.forEach(([label, value], i) => {
			const y = 290 + i * 44;
			text(`${label}：`, 50, y, 24, { family: mono, color: '#333' });
			text(value, 170, y, 26, { family: mono, bold: true });
		});
		text('乘车人：', 520, 290, 24, { family: mono, color: '#333' });
		text(p.passenger, 640, 290, 26, { family: '"SimHei", sans-serif', bold: true });
		text('证件号：', 520, 334, 24, { family: mono, color: '#333' });
		text(p.idNumber, 640, 334, 20, { family: mono });
		text(p.message, 520, 380, 20, { family: '"SimHei", sans-serif', color: '#333' });

		ctx.fillStyle = '#000';
		drawDecorativeBarcode(ctx, 50, 470, 560, 70, p.serialCode + p.ticketNo);
		text(p.serialCode, 50, 566, 14, { family: mono, color: '#333' });
		text(p.footerNote, 850, 566, 18, { align: 'right', family: '"SimHei", sans-serif', color: '#333' });

		if (p.showWatermark) {
			ctx.save();
			ctx.globalAlpha = 0.16;
			ctx.translate(450, 300);
			ctx.rotate(-Math.PI / 8);
			text(p.watermark || '样票', 0, 0, 110, { align: 'center', color: '#b3121b', bold: true, family: '"SimHei", sans-serif' });
			ctx.restore();
		}
	}

	// ===== 1996 =====
	if (style.id === 2) {
		ctx.fillStyle = '#ffffff';
		ctx.fillRect(0, 0, 900, 600);
		ctx.fillStyle = '#f2c9c9';
		ctx.fillRect(0, 0, 900, 26);
		ctx.fillRect(0, 574, 900, 26);
		ctx.strokeStyle = '#c98b8b';
		ctx.lineWidth = 2;
		ctx.strokeRect(14, 34, 872, 530);

		text(p.ticketNo, 34, 82, 28, { color: '#c01f2b', bold: true, family: '"Courier New", monospace' });
		text(p.headerTitle, 450, 86, 34, { align: 'center', bold: true, family: '"SimHei", sans-serif' });
		text(p.headerSubtitle, 866, 82, 18, { align: 'right', family: '"SimHei", sans-serif', color: '#555' });

		text(p.station1, 60, 200, 64, { bold: true, family: '"SimHei", sans-serif' });
		text(p.stationSuffix, 60 + 64 * Math.max(p.station1.length, 1) + 4, 200, 20, { family: '"SimHei", sans-serif' });
		text(p.arrowText, 450, 192, 44, { align: 'center', family: '"SimHei", sans-serif' });
		text(p.station2, 840, 200, 64, { align: 'right', bold: true, family: '"SimHei", sans-serif' });
		text(p.stationSuffix, 840 - 64 * Math.max(p.station2.length, 1) - 4, 200, 20, { align: 'right', family: '"SimHei", sans-serif' });

		ctx.strokeStyle = '#333';
		ctx.lineWidth = 2;
		ctx.strokeRect(60, 232, 780, 58);
		text(`车次 ${p.routeIdentifier}`, 80, 272, 30, { family: '"SimHei", sans-serif', bold: true });
		text(`${formatDate(p.date)}  ${p.time} 开`, 820, 272, 24, { align: 'right', family: '"SimHei", sans-serif' });

		text(`${p.seatClass}`, 80, 350, 28, { family: '"SimHei", sans-serif', bold: true });
		text(`${p.carriage ? p.carriage + '车 ' : ''}${p.seat1}${p.seat2 ? p.seat2 : ''}${p.seat3 ? p.seat3 : ''}号`, 300, 350, 26, { family: '"SimHei", sans-serif' });
		text(`票价 ￥${normalizeRailwayPrice(p.price) || p.price}`, 820, 350, 28, { align: 'right', family: '"SimHei", sans-serif', bold: true });

		text(`乘车人 ${p.passenger}`, 80, 400, 22, { family: '"SimHei", sans-serif' });
		text(p.idNumber, 360, 400, 20, { family: '"Courier New", monospace' });
		text(p.message, 820, 400, 20, { align: 'right', family: '"SimHei", sans-serif', color: '#444' });

		drawDecorativeBarcode(ctx, 60, 460, 520, 66, p.serialCode + p.ticketNo);
		text(p.serialCode, 60, 552, 14, { family: '"Courier New", monospace', color: '#444' });
		text('限乘当日当次车', 840, 506, 18, { align: 'right', family: '"SimHei", sans-serif', color: '#444' });
		text(p.footerNote, 840, 552, 12, { align: 'right', family: '"SimHei", sans-serif', color: '#8a6a6a' });

		if (p.showWatermark) {
			ctx.save();
			ctx.globalAlpha = 0.16;
			ctx.translate(450, 330);
			ctx.rotate(-Math.PI / 8);
			text(p.watermark || '样票', 0, 0, 120, { align: 'center', color: '#c01f2b', bold: true, family: '"SimHei", sans-serif' });
			ctx.restore();
		}
	}

	// ===== 2000 =====
	if (style.id === 3) {
		ctx.fillStyle = '#f2f8fc';
		ctx.fillRect(0, 0, 900, 600);
		ctx.fillStyle = '#cfe4f3';
		ctx.fillRect(0, 0, 900, 22);
		ctx.fillRect(0, 578, 900, 22);
		ctx.strokeStyle = '#9db8cb';
		ctx.lineWidth = 2;
		ctx.strokeRect(12, 30, 876, 540);

		text(p.ticketNo, 34, 80, 26, { color: '#b3121b', bold: true, family: '"Courier New", monospace' });
		text(p.headerTitle, 450, 84, 32, { align: 'center', bold: true, family: '"SimHei", sans-serif' });
		text(p.headerSubtitle, 862, 80, 16, { align: 'right', family: '"SimHei", sans-serif', color: '#4a6b82' });

		text(p.station1, 60, 190, 62, { bold: true, family: '"SimHei", sans-serif' });
		text(p.stationSuffix, 60 + 62 * Math.max(p.station1.length, 1) + 4, 190, 20, { family: '"SimHei", sans-serif' });
		text(p.arrowText, 450, 182, 36, { align: 'center', family: '"SimHei", sans-serif', color: '#3f6d8c' });
		text(p.station2, 840, 190, 62, { align: 'right', bold: true, family: '"SimHei", sans-serif' });
		text(p.stationSuffix, 840 - 62 * Math.max(p.station2.length, 1) - 4, 190, 20, { align: 'right', family: '"SimHei", sans-serif' });

		text(`车次 ${p.routeIdentifier}`, 60, 266, 30, { family: '"SimHei", sans-serif', bold: true });
		text(`${formatDate(p.date)}`, 300, 266, 24, { family: '"SimHei", sans-serif' });
		text(`${p.time} 开`, 640, 266, 24, { family: '"SimHei", sans-serif' });

		text(p.seatClass, 60, 340, 28, { family: '"SimHei", sans-serif', bold: true });
		text(`${p.carriage ? p.carriage + '车 ' : ''}${p.seat1}${p.seat2 ? p.seat2 : ''}${p.seat3 ? p.seat3 : ''}号`, 300, 340, 26, { family: '"SimHei", sans-serif' });
		text(`￥${normalizeRailwayPrice(p.price) || p.price}`, 700, 340, 30, { align: 'right', family: '"SimHei", sans-serif', bold: true, color: '#b3121b' });

		text(`乘车人 ${p.passenger}`, 60, 394, 22, { family: '"SimHei", sans-serif' });
		text(p.idNumber, 300, 394, 20, { family: '"Courier New", monospace' });
		text(p.message, 700, 394, 20, { align: 'right', family: '"SimHei", sans-serif', color: '#444' });

		if (p.doShowQRCode) {
			ctx.fillStyle = '#ffffff';
			ctx.fillRect(716, 420, 140, 140);
			drawQRCode(ctx, 718, 422, 136, p.qrCodeText || p.serialCode);
			text(p.qrCaption, 786, 572, 11, { align: 'center', family: '"SimHei", sans-serif', color: '#6b8ba1' });
		}
		drawDecorativeBarcode(ctx, 60, 460, 560, 64, p.serialCode + p.ticketNo);
		text(p.serialCode, 60, 550, 14, { family: '"Courier New", monospace', color: '#444' });

		if (p.showWatermark) {
			ctx.save();
			ctx.globalAlpha = 0.14;
			ctx.translate(420, 330);
			ctx.rotate(-Math.PI / 8);
			text(p.watermark || '样票', 0, 0, 120, { align: 'center', color: '#1f5c86', bold: true, family: '"SimHei", sans-serif' });
			ctx.restore();
		}
	}

	ctx.restore();
	onDone?.();
};

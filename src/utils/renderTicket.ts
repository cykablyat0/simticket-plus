import { drawTicket } from './drawTicket';
import { API_PREFIX } from './api';
import { CRTicketBackGround } from '@/components/TicketEditors/CRWideTicket/type';
import { JRTicketBackGround } from '@/components/TicketEditors/JRWideTicket/JRWideTicketBgSelector';
import { getHistoricalStyle } from '@/components/TicketEditors/CRHistoricalTicket/value';

/** 券面样式ごとの実物標準サイズ（mm） */
export const getTicketStandardSize = (companyId: number, ticketData: any): { width: number; height: number; key: string } => {
	if (companyId === 0 && ticketData && typeof ticketData.style === 'number') {
		const style = getHistoricalStyle(ticketData.style);
		return { key: 'hist' + style.id, width: style.mm[0], height: style.mm[1] };
	}
	if (companyId === 1) {
		if (ticketData?.is120mm) return { key: 'jr120', width: 120, height: 57.5 };
		return { key: 'jr', width: 85, height: 57.5 };
	}
	const isMag = [CRTicketBackGround.MagRed, CRTicketBackGround.MagBlue, CRTicketBackGround.MagNoneBackground].includes(ticketData?.background);
	if (isMag) return { key: 'mag', width: 85.6, height: 54 };
	return { key: 'paper', width: 90, height: 60 };
};

/**
 * 印刷用の券面データを作る。編集内容（すべてのフィールド）はそのまま使い、
 * 背景だけを空白（NoneBackground）に差し替える。
 */
export const buildPrintTicketData = (
	companyId: number,
	ticketData: any,
	options: { blankBackground?: boolean; blackWhiteTicketNo?: boolean } = {}
): any => {
	const { blankBackground = true, blackWhiteTicketNo = true } = options;
	const data = { ...ticketData };
	if (blankBackground) {
		if (companyId === 0 && ticketData && typeof ticketData.style === 'number') {
		const style = getHistoricalStyle(ticketData.style);
		return { key: 'hist' + style.id, width: style.mm[0], height: style.mm[1] };
	}
	if (companyId === 1) {
			data.background = JRTicketBackGround.JR_Empty;
		} else {
			const isMag = [CRTicketBackGround.MagRed, CRTicketBackGround.MagBlue, CRTicketBackGround.MagNoneBackground].includes(ticketData?.background);
			data.background = isMag ? CRTicketBackGround.MagNoneBackground : CRTicketBackGround.SoftNoneBackground;
		}
	}
	if (companyId === 0 && blackWhiteTicketNo) data.ticketNoBlackWhite = true;
	return data;
};

const CR_FONTS = [
	{ name: 'HuawenXinwei', file: 'STXINWEI.woff2' },
	{ name: 'SongTi', file: 'LXGWNeoZhiSong.woff2' },
	{ name: 'SongTiEn', file: 'NimbusRomNo9L-Regu.woff2' },
	{ name: 'HeiTi', file: 'simhei.woff2' },
	{ name: 'TicketNoFont', file: 'cr_ticketNo.woff2' },
	{ name: 'TrainCodeFont', file: 'traincode.woff2' },
];

const JR_FONTS = [{ name: 'DotFont', file: 'JF-Dot-Izumi16.woff2' }];

/**
 * 印刷・高解像度出力の前に、券面で使うフォントを確実に読み込む。
 * （drawTicket 内の fontsLoader は非同期で、読み込み完了を待たずに描画するため）
 */
export const ensureTicketFonts = async (companyId: number) => {
	if (typeof document === 'undefined') return;
	const list = companyId === 1 ? JR_FONTS : CR_FONTS;
	await Promise.all(
		list.map(async (font) => {
			try {
				if (document.fonts.check(`1em ${font.name}`)) return;
				const face = new FontFace(font.name, `url('${API_PREFIX}/assets/fonts/${font.file}')`);
				await face.load();
				document.fonts.add(face);
			} catch {
				// フォントが読めなくても代替フォントで描画を続行する
			}
		})
	);
};

/**
 * canvas を 90/180/270 度回転した新しい canvas を返す（印刷プレビュー用）
 */
export const rotateCanvas = (canvas: HTMLCanvasElement, deg: number): HTMLCanvasElement => {
	if (deg % 360 === 0) return canvas;
	const rad = ((deg % 360) * Math.PI) / 180;
	const swap = deg % 180 !== 0;
	const out = document.createElement('canvas');
	out.width = swap ? canvas.height : canvas.width;
	out.height = swap ? canvas.width : canvas.height;
	const ctx = out.getContext('2d');
	if (!ctx) return canvas;
	ctx.fillStyle = '#ffffff';
	ctx.fillRect(0, 0, out.width, out.height);
	ctx.translate(out.width / 2, out.height / 2);
	ctx.rotate(rad);
	ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
	return out;
};

export const renderTicketToCanvas = async (options: {
	companyId: number;
	ticketTypeId: number;
	ticketData: any;
	width: number;
	height: number;
	isFlip?: boolean;
}): Promise<HTMLCanvasElement> => {
	const { companyId, ticketTypeId, ticketData, width, height, isFlip = false } = options;
	await ensureTicketFonts(companyId);

	return new Promise<HTMLCanvasElement>((resolve) => {
		const canvas = document.createElement('canvas');
		canvas.width = Math.max(1, Math.round(width));
		canvas.height = Math.max(1, Math.round(height));
		const ctx = canvas.getContext('2d');
		if (!ctx) {
			resolve(canvas);
			return;
		}
		ctx.fillStyle = '#ffffff';
		ctx.fillRect(0, 0, canvas.width, canvas.height);

		let done = false;
		const finish = () => {
			if (done) return;
			done = true;
			resolve(canvas);
		};
		// 画像の読み込みが失敗した場合でも固まらないようにする
		setTimeout(finish, 8000);

		drawTicket(
			canvas,
			ctx,
			companyId,
			ticketTypeId,
			ticketData,
			canvas.width,
			canvas.height,
			() => {},
			() => {},
			isFlip,
			finish
		);
	});
};

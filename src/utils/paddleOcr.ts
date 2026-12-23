import { API_PREFIX } from './api';
import type { OcrLine } from './ocrParse';

type PaddleOcrModule = {
	init: (detPath?: string | null, recPath?: string | null) => Promise<void>;
	recognize: (image: HTMLImageElement) => Promise<{ text: string[]; points: number[][][] }>;
};

let ocrPromise: Promise<PaddleOcrModule> | null = null;

/** PaddleOCR（PP-OCRv2）模型随项目放在 public/paddleocr 下，约 12MB，首次使用时加载 */
export const getPaddleOcr = async (): Promise<PaddleOcrModule> => {
	if (!ocrPromise) {
		ocrPromise = (async () => {
			const mod = (await import('@paddlejs-models/ocr')) as unknown as PaddleOcrModule;
			await mod.init(`${API_PREFIX}/paddleocr/det/model.json`, `${API_PREFIX}/paddleocr/rec/model.json`);
			return mod;
		})();
		ocrPromise.catch(() => {
			ocrPromise = null;
		});
	}
	return ocrPromise;
};

const loadImage = (dataUrl: string): Promise<HTMLImageElement> =>
	new Promise((resolve, reject) => {
		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = () => reject(new Error('图片加载失败'));
		img.src = dataUrl;
	});

/**
 * 浏览器内 PaddleOCR 识别（WebGL）。
 * 跨平台：Windows / macOS / Linux / Android / iOS 均可，不依赖服务端。
 */
export const recognizeWithPaddle = async (canvas: HTMLCanvasElement): Promise<{ text: string; lines: OcrLine[] }> => {
	const mod = await getPaddleOcr();
	const img = await loadImage(canvas.toDataURL('image/png'));
	const result = await mod.recognize(img);
	const texts = result.text ?? [];
	const points = result.points ?? [];

	const lines: OcrLine[] = texts.map((text, i) => {
		const pts = points[i] ?? [];
		const xs = pts.map((p) => p[0]);
		const ys = pts.map((p) => p[1]);
		const x = xs.length ? Math.min(...xs) : 0;
		const y = ys.length ? Math.min(...ys) : 0;
		const w = xs.length ? Math.max(...xs) - x : 0;
		const h = ys.length ? Math.max(...ys) - y : 0;
		return { text, words: [{ text, x, y, w, h }] };
	});

	return { text: texts.join('\n'), lines };
};

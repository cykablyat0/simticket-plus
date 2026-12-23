declare module '@paddlejs-models/ocr' {
	export function init(detPath?: string | null, recPath?: string | null): Promise<void>;
	export function detect(image: HTMLImageElement | HTMLCanvasElement): Promise<number[][][]>;
	export function recognize(image: HTMLImageElement | HTMLCanvasElement): Promise<{ text: string[]; points: number[][][] }>;
}

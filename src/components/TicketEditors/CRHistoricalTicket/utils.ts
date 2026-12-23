import { CRHistoricalDrawParameters } from './type';

const b64encodeUtf8 = (json: string) => {
	const bytes = new TextEncoder().encode(json);
	let binary = '';
	bytes.forEach((b) => (binary += String.fromCharCode(b)));
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const b64decodeUtf8 = (str: string) => {
	const base64 = str.replace(/-/g, '+').replace(/_/g, '/');
	const binary = typeof atob === 'function' ? atob(base64) : Buffer.from(base64, 'base64').toString('binary');
	const bytes = new Uint8Array([...binary].map((c) => c.charCodeAt(0)));
	return new TextDecoder().decode(bytes);
};

export const encodeCRHistoricalParams = (p: CRHistoricalDrawParameters): string => {
	try {
		return b64encodeUtf8(JSON.stringify(p));
	} catch {
		return '';
	}
};

export const decodeCRHistoricalParams = (str: string): CRHistoricalDrawParameters => {
	const arr = JSON.parse(b64decodeUtf8(str));
	return arr as CRHistoricalDrawParameters;
};

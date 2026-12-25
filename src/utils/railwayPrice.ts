/**
 * 铁路票价 / 退票费只精确到角（1 位小数）。
 *  - '54.50' → '54.5'
 *  - '61' → '61.0'
 *  - '￥113.50元' → '113.5'
 * 解析不出数字时原样返回（trim 后）。
 */
export const normalizeRailwayPrice = (input: unknown): string => {
	const raw = String(input ?? '').trim();
	if (!raw) return '';
	const m = raw.replace(/[,，\s]/g, '').match(/-?\d+(?:\.\d+)?/);
	if (!m) return raw;
	const n = Number(m[0]);
	if (!Number.isFinite(n)) return raw;
	return (Math.round((n + Number.EPSILON) * 10) / 10).toFixed(1);
};

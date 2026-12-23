import codes from './tmisCodes.json';
import { API_PREFIX } from './api';

/**
 * 车站 TMIS 码（5 位）。
 * 内置数据来自 OpenStreetMap 的 railway:ref（截至抓取时共 2832 站），仅用于票面模拟；
 * 未收录的车站可通过「电子发票识别 → 自学习」补充，也可用外置维护页 /simticket/tmis-editor.html 手工维护。
 * 运行时覆盖数据保存在 data/tmis-overrides.json。
 */
export const TMIS_BUILTIN_CODES = codes as Record<string, string>;
const TMIS_CODES = TMIS_BUILTIN_CODES;

export const TMIS_SOURCE_NOTE = '内置：OpenStreetMap（railway:ref）；电子发票识别会自学习，外置 UI 可维护覆盖项';

export type TmisOverride = {
	code: string;
	source?: 'learned' | 'manual' | string;
	count?: number;
	/** 自学习时各 5 位码的出现次数；最终 code 取出现次数最多者 */
	candidates?: Record<string, number>;
	updatedAt?: string;
};

let overrides: Record<string, TmisOverride> = {};
let overridesLoaded = false;
let loadingPromise: Promise<void> | null = null;

export const setTmisOverrides = (value: Record<string, TmisOverride> | null | undefined) => {
	overrides = value ?? {};
	overridesLoaded = true;
};

export const getTmisOverrides = () => overrides;

/** 从服务端 /api/tmis 载入覆盖数据（自学习/手工维护） */
export const loadTmisOverrides = async (force = false): Promise<Record<string, TmisOverride>> => {
	if (overridesLoaded && !force) return overrides;
	if (loadingPromise && !force) {
		await loadingPromise;
		return overrides;
	}
	loadingPromise = (async () => {
		try {
			const res = await fetch(`${API_PREFIX}/api/tmis`, { cache: 'no-store' });
			const j = await res.json().catch(() => null);
			if (j?.ok && j.overrides && typeof j.overrides === 'object') {
				overrides = j.overrides as Record<string, TmisOverride>;
				overridesLoaded = true;
			}
		} catch {
			// 离线时仍可使用内置数据
		} finally {
			loadingPromise = null;
		}
	})();
	await loadingPromise;
	return overrides;
};

export const normalizeStationName = (name: string): string =>
	(name ?? '')
		.replace(/\s/g, '')
		.replace(/站$/, '')
		.replace(/[（(].*?[）)]/g, '')
		.trim();

const simplifyName = (name: string) => name.replace(/東/g, '东').replace(/臺/g, '台').replace(/灣/g, '湾');

export const lookupTmisCode = (station: string): string | null => {
	const name = normalizeStationName(station);
	if (!name) return null;
	const simplified = simplifyName(name);
	const pickOverride = (key: string) => {
		const o = overrides[key];
		return o && typeof o.code === 'string' && /^\d{5}$/.test(o.code) ? o.code : null;
	};
	// 自学习/手工覆盖优先于内置数据
	return pickOverride(name) ?? TMIS_CODES[name] ?? pickOverride(simplified) ?? TMIS_CODES[simplified] ?? null;
};

export type TmisLearnResult = { learned: boolean; code?: string; ignored?: boolean; source?: string; reason?: string };

/**
 * 自学习：电子客票号前 5 位通常等于出发站 TMIS，但样例中发现例外（如 珠海→明珠 的部分票据前 5 位是明珠 65942，
 * 而珠海站是 65948）——即前 5 位可能是发站或周边的制票/发售站。
 *
 * 规则：
 *  - 内置已有站码 -> 只确认，不改内置；与内置不同则忽略（避免把周边站码学给发站）
 *  - 前 5 位等于到达站已知站码而发站站码不同 -> 视为周边/到站码，不学给发站
 *  - 其余缺失站：按 5 位码出现次数投票（candidates），次数最多者生效；手工覆盖优先且不会被改动
 */
export const learnTmisFromInvoice = async (station: string, tmis: string, destination?: string): Promise<TmisLearnResult> => {
	const name = normalizeStationName(station);
	const code = (tmis ?? '').trim();
	if (!name || !/^\d{5}$/.test(code)) return { learned: false };
	const simplified = simplifyName(name);
	const builtin = TMIS_CODES[name] ?? TMIS_CODES[simplified];
	if (builtin === code) return { learned: false, code, reason: 'builtin' };
	if (builtin && builtin !== code) return { learned: false, code, ignored: true, reason: 'builtin-diff' };
	try {
		const res = await fetch(`${API_PREFIX}/api/tmis`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ station: name, code, source: 'learned', destination: normalizeStationName(destination ?? '') }),
		});
		const j = await res.json().catch(() => null);
		if (j?.ok) {
			if (j.override) {
				overrides = { ...overrides, [name]: j.override as TmisOverride };
				overridesLoaded = true;
				return { learned: j.learned === true, code, ignored: !!j.ignored, source: j.override.source, reason: j.reason };
			}
			return { learned: false, code, ignored: !!j.ignored, reason: j.reason };
		}
	} catch {
		// 忽略，自学习失败不影响填票
	}
	return { learned: false };
};

/**
 * 财收结账日期（串号第 11–14 位，MMDD）。
 * 规则：一般取购票（结账）日期；车站通常在下午交班后改为次日，部分路局再错后一天。
 * 这里默认 18:00 之后算次日，可在界面上手动改。
 */
export const getAccountingDate = (date: Date = new Date(), handoverHour = 18): string => {
	const d = new Date(date.getTime());
	if (d.getHours() >= handoverHour) d.setDate(d.getDate() + 1);
	return `${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
};

export const buildSerialCode = (options: {
	tmis: string;
	machineNo?: string;
	accountingDate?: string;
	ticketNo?: string;
	certType?: string;
	passportCode?: string;
}): string => {
	const tmis = (options.tmis ?? '').slice(0, 5);
	const machine = (options.machineNo ?? '00001').padStart(5, '0').slice(-5);
	const date = (options.accountingDate ?? '').padStart(4, '0').slice(-4);
	const ticketNo = options.ticketNo ?? '';
	const cert = options.certType ? ` ${options.certType}${options.passportCode ? ` ${options.passportCode}` : ''}` : '';
	return `${tmis}${machine}${date}${ticketNo}${cert}`;
};

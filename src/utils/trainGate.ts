import { API_PREFIX } from './api';

export type TrainGateResponse = {
	ok: boolean;
	train?: string;
	station?: string;
	date?: string;
	entrances?: string[];
	platform?: string;
	source?: string;
	fetchedAt?: string;
	note?: string;
	cached?: boolean;
	error?: string;
	reason?: string;
};

/** 通过本地 /api/train-gate 查 RailGo 的检票口/站台数据（只传车次、发站、日期） */
export const fetchTrainGate = async (input: { train: string; station: string; date: string; destination?: string }): Promise<TrainGateResponse> => {
	try {
		const q = new URLSearchParams({ train: input.train, station: input.station, date: input.date });
		if (input.destination) q.set('destination', input.destination);
		const res = await fetch(`${API_PREFIX}/api/train-gate?${q.toString()}`, { cache: 'no-store' });
		const j = await res.json().catch(() => null);
		if (!j) return { ok: false, error: `检票口查询服务返回异常（HTTP ${res.status}）` };
		return j as TrainGateResponse;
	} catch (e: any) {
		return { ok: false, error: `无法连接检票口查询服务：${e?.message ?? e}` };
	}
};

/**
 * RailGo 的检票口文本 → 票面「检票」字段用的短文本：
 *  「16检票口」「检票口20A、21A」→「16」「20A、21A」；「快速进站3厅16、17检票口」→「快速进站3厅16、17」；
 *  「检票口」这种无编号的单一检票区域 → 保留「检票口」
 */
export const gateShortLabel = (entrance: string): string => {
	const s = String(entrance ?? '')
		.replace(/\s+/g, '')
		.replace(/^检票口/, '')
		.replace(/检票口$/, '')
		.trim();
	if (s) return s;
	const raw = String(entrance ?? '').replace(/\s+/g, '');
	return /检票/.test(raw) ? '检票口' : '';
};

/** 多个检票口时自动选一个作为默认：优先简洁代号（16 / A18、A19），其次其它含检票口文本；无有效文本返回空 */
export const pickGateLabel = (entrances: string[] | undefined): string => {
	const list = (entrances ?? []).map((e) => String(e).trim()).filter(Boolean);
	const cands = Array.from(new Set(list.map(gateShortLabel).filter(Boolean)));
	if (cands.length === 0) return '';
	const simple = cands.find((c) => /^[A-Za-z0-9]+(?:[、,，/\-][A-Za-z0-9]+)*$/.test(c));
	return simple ?? cands[0] ?? '';
};

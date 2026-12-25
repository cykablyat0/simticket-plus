import { CRWideTicketDrawParameters } from '@/components/TicketEditors/CRWideTicket/type';
import { seatType, sleepingCarSeatType } from '@/components/TicketEditors/CRWideTicket/value';
import { purchaseCertTypeList } from '@/components/TicketEditors/CRWideTicket/value';
import { normalizeRailwayPrice } from './railwayPrice';

export type OcrFieldKey =
	| 'station1'
	| 'station2'
	| 'routeIdentifier'
	| 'date'
	| 'time'
	| 'carriage'
	| 'seat1'
	| 'seat2'
	| 'seat3'
	| 'seatClass'
	| 'price'
	| 'passenger'
	| 'idNumber'
	| 'ticketNo'
	| 'serialCode'
	| 'seatStatus'
	| 'info1'
	| 'info3';

export type OcrParsedField = {
	key: OcrFieldKey;
	value: string;
	/** 0-1, 解析の確からしさ（目安） */
	confidence: number;
};

export type OcrWord = { text: string; x: number; y: number; w: number; h: number };

export type OcrLine = { text: string; words: OcrWord[] };

export type OcrParseResult = {
	fields: OcrParsedField[];
	/** true = 铁路电子发票（票面没有购票方式，不能从「买票请到12306」页脚猜成“网”） */
	isInvoice?: boolean;
	/** 車票標識コードから分解したもの */
	serialParts?: {
		tmis?: string;
		machineNo?: string;
		purchaseDate?: string;
		ticketNo?: string;
		certType?: string;
		passportCode?: string;
	};
	warnings: string[];
	/** AI が返した購入方法（网/站/…） */
	purchaseMethods?: string[];
	rawText: string;
	normalizedText: string;
};

const STATION_STOP_WORDS = [
	'乘车人',
	'乘车',
	'订单',
	'车厢',
	'车次',
	'座位',
	'票价',
	'出发',
	'到达',
	'出发站',
	'到达站',
	'售票',
	'改签',
	'退票',
	'学生',
	'儿童',
	'成人',
	'残疾',
	'军人',
	'车站',
	'检票',
	'入口',
	'出口',
	'验证',
	'身份证',
	'护照',
	'二维码',
	'电子',
	'发票',
	'报销',
	'凭证',
	'铁路',
	'中国',
	'订单号',
	'取票号',
	'席别',
	'铺位',
	'开车',
	'历时',
	'换乘',
	'中转',
	'预订',
	'支付',
	'服务',
	'我的',
	'温馨提示',
	'支付',
	'购买',
	'现金',
	'成人',
	'有效',
	'当日',
	'当次',
	'折',
	'已',
	'旅客',
	'信息',
	'详情',
	'乘车日期',
];

/** 全角数字・記号を半角へ、OCR のよくある誤認識を補正する */
export const normalizeOcrText = (text: string): string => {
	let s = text;
	s = s
		.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
		.replace(/[Ａ-Ｚａ-ｚ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
		.replace(/：/g, ':')
		.replace(/／/g, '/')
		.replace(/－|—|–|ー|一(?=\d)/g, '-')
		.replace(/￥|¤/g, '¥')
		.replace(/[·．]/g, '.')
		.replace(/(\d)\s*\.\s*(\d)/g, '$1.$2')
		.replace(/(\d)\s*:\s*(\d)/g, '$1:$2')
		.replace(/(?<=\s|^)[YҰ](?=\s*\d)/g, '¥')
		.replace(/[（]/g, '(')
		.replace(/[）]/g, ')')
		.replace(/[ \t\u3000]+/g, ' ')
		.replace(/\r/g, '');

	// 数字の誤認識（O→0, l/I→1）は数字の文脈だけで補正する
	s = s.replace(/(?<=[\d¥:.\-/])\s*[Oo](?=\d)/g, '0');
	s = s.replace(/(?<=\d)\s*[lI](?=\d)/g, '1');
	return s;
};

const cleanStationName = (name: string): string => {
	let n = name.replace(/\s/g, '');
	n = n.replace(/^[站:：]+/, '').replace(/[站:：]+$/, '');
	n = n.replace(/[^\u4e00-\u9fa5]/g, '');
	return n;
};

const isPlausibleStation = (name: string): boolean => {
	if (name.length < 2 || name.length > 8) return false;
	if (STATION_STOP_WORDS.some((w) => name.includes(w))) return false;
	if (STATION_STOP_WORDS.includes(name)) return false;
	return true;
};

const findStations = (text: string, ocrLines?: OcrLine[], imageWidth?: number): [string, string] | null => {
	// 0) 位置情報がある場合：同じ行の左右にある駅名を拾う（12306 の注文カードなど）
	if (ocrLines && ocrLines.length > 0) {
		// Windows OCR は漢字1文字ずつを別 word として返すため、行内で近接する word を連結する
		const groups: { text: string; x: number; y: number; w: number }[] = [];
		for (const line of ocrLines) {
			const ws = [...(line.words ?? [])].sort((a, b) => a.x - b.x);
			let cur: { text: string; x: number; y: number; w: number } | null = null;
			for (const w of ws) {
				const t = (w.text ?? '').replace(/\s/g, '');
				if (!t) continue;
				if (cur && w.x - (cur.x + cur.w) < 36) {
					cur.text += t;
					cur.w = w.x + w.w - cur.x;
				} else {
					if (cur) groups.push(cur);
					cur = { text: t, x: w.x, y: w.y, w: w.w };
				}
			}
			if (cur) groups.push(cur);
		}
		const allWords = ocrLines.flatMap((l) => l.words ?? []);
		const width = imageWidth ?? Math.max(...allWords.map((w) => w.x + w.w), 1);
		const stationGroups = groups.filter((g) => /^[\u4e00-\u9fa5]{2,4}$/.test(g.text) && isPlausibleStation(g.text));
		for (const left of stationGroups) {
			if (left.x > width * 0.42) continue;
			const right = stationGroups.find((g) => Math.abs(g.y - left.y) < 24 && g.x > width * 0.55 && g.x - left.x > width * 0.25);
			if (right) {
				const a = cleanStationName(left.text);
				const b = cleanStationName(right.text);
				if (isPlausibleStation(a) && isPlausibleStation(b) && a !== b) return [a, b];
			}
		}
	}

	// 1) 「北京南 → 天津」のような並び（矢印は OCR で「一」「-」「~」などに化けやすい）
	const arrowPatterns = [
		/([\u4e00-\u9fa5]{2,8})\s*站?\s*(?:→|->|⇒|➡|~|～|至|—|-|一)\s*([\u4e00-\u9fa5]{2,8})\s*站?/,
		/(?:出发站?|出发)[:：\s]*([\u4e00-\u9fa5]{2,8})\s*站?[\s\S]{0,40}?(?:到达站?|到达)[:：\s]*([\u4e00-\u9fa5]{2,8})\s*站?/,
		/([\u4e00-\u9fa5]{2,8})站[\s\S]{0,30}?([\u4e00-\u9fa5]{2,8})站/,
	];
	for (const pattern of arrowPatterns) {
		const m = text.match(pattern);
		if (m) {
			const a = cleanStationName(m[1]);
			const b = cleanStationName(m[2]);
			if (isPlausibleStation(a) && isPlausibleStation(b) && a !== b) return [a, b];
		}
	}

	const lines = text
		.split('\n')
		.map((l) => l.trim())
		.filter(Boolean);

	// 2) 1行に「駅名 … 駅名」の2つだけが並ぶ行（矢印が消えていても拾う）
	for (const line of lines) {
		const runs = [...line.matchAll(/[\u4e00-\u9fa5]{2,8}/g)].map((m) => cleanStationName(m[0]));
		if (runs.length === 2 && runs.every((r) => isPlausibleStation(r)) && runs[0] !== runs[1]) {
			if (/\s{3,}/.test(line) || /[→一~～至\-—]/.test(line)) {
				return [runs[0], runs[1]];
			}
		}
	}

	// 3) 単独行の駅名（前後に「站」が付くもの）を順に2つ拾う
	const candidates: string[] = [];
	for (const line of lines) {
		const m = line.match(/^([\u4e00-\u9fa5]{2,8})站$/);
		if (m) {
			const name = cleanStationName(m[1]);
			if (isPlausibleStation(name) && !candidates.includes(name)) candidates.push(name);
		}
	}
	if (candidates.length >= 2) return [candidates[0], candidates[1]];

	return null;
};

const findSeatClass = (text: string): string | null => {
	// OCR は「二等 座」のように空白を挟むことがあるので、空白を除いて照合する
	const compact = text.replace(/\s/g, '');
	// 「二等/Second Class」のような二言語表記は中国語部分だけで比較する
	const candidates = Array.from(new Set(seatType.map((s) => s.split('/')[0]).filter((s) => s !== ''))).sort((a, b) => b.length - a.length);
	for (const s of candidates) {
		if (compact.includes(s)) return s;
	}
	return null;
};

/**
 * 発車時刻を選ぶ。
 * - 12306 の注文カードは同じ行の左が発車・右が到着なので、行内で左端の時刻を採る
 * - 「08:00开」のように開/発が付く時刻を最優先
 * - 注文日時・支払日時などは除外
 */
const pickDepartureTime = (text: string, ocrLines?: OcrLine[]): string | null => {
	if (ocrLines && ocrLines.length > 0) {
		const entries: { time: string; x: number; y: number; text: string }[] = [];
		for (const line of ocrLines) {
			const compact = normalizeOcrText(line.text ?? '').replace(/\s+/g, '');
			const words = line.words ?? [];
			const y = words.length ? Math.min(...words.map((w) => w.y)) : 0;
			const x = words.length ? Math.min(...words.map((w) => w.x)) : 0;
			for (const m of compact.matchAll(/([01]?\d|2[0-3]):([0-5]\d)/g)) {
				entries.push({ time: `${m[1].padStart(2, '0')}:${m[2]}`, x, y, text: compact });
			}
		}
		const usable = entries.filter((e) => !/(下单|订单|支付|创建|提交|购票|退票|改签)/.test(e.text));
		const list = usable.length > 0 ? usable : entries;
		if (list.length > 0) {
			const explicit = list.find((e) => /[开发発]/.test(e.text));
			if (explicit) return explicit.time;
			const sorted = [...list].sort((a, b) => a.y - b.y || a.x - b.x);
			const clusters: (typeof sorted)[] = [];
			for (const e of sorted) {
				const cluster = clusters.find((c) => Math.abs(c[0].y - e.y) < 26);
				if (cluster) cluster.push(e);
				else clusters.push([e]);
			}
			const twoTimesRow = clusters.find((c) => c.length >= 2);
			if (twoTimesRow) return [...twoTimesRow].sort((a, b) => a.x - b.x)[0].time;
			return sorted[0].time;
		}
	}
	const m = text.match(/([01]?\d|2[0-3])\s*:\s*([0-5]\d)/);
	return m ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
};

export const parseOcrText = (rawText: string, ocrLines?: OcrLine[], imageWidth?: number): OcrParseResult => {
	const normalizedText = normalizeOcrText(rawText);
	const text = normalizedText;
	const fields: OcrParsedField[] = [];
	const warnings: string[] = [];
	const push = (key: OcrFieldKey, value: string, confidence = 0.8) => {
		if (value === undefined || value === null || value === '' || Number.isNaN(value as any)) return;
		fields.push({ key, value: String(value), confidence });
	};

	// 駅名
	const stations = findStations(text, ocrLines, imageWidth);
	if (stations) {
		push('station1', stations[0], 0.75);
		push('station2', stations[1], 0.75);
	} else {
		warnings.push('未能识别出发/到达站');
	}

	// 車次
	// Windows OCR は「G 1 71 3」のように空白を挟むので、空白を除いた文字列でも探す
	const compactText = text.replace(/\s+/g, '');
	// 行単位なら前後の数字と連結しないので、まず行から探す（例: 「G 1 713」）
	const lineTrain = ocrLines?.map((l) => (l.text ?? '').replace(/\s+/g, '')).find((t) => /^[GDCZTKSY]\d{3,4}$/.test(t));
	const trainCandidates = [...text.matchAll(/(?:^|[\s:：])([GDCZTKSY]\s?\d{1,4})(?=\s|$|[^\d])/g)].map((m) => m[1].replace(/\s/g, ''));
	trainCandidates.push(...[...compactText.matchAll(/([GDCZTKSY]\d{3,4})(?=[^\d]|$)/g)].map((m) => m[1]));
	const trainNo = lineTrain ?? [...trainCandidates].sort((a, b) => b.length - a.length).find((t) => /^[GDCZTKSY]\d{3,4}$/.test(t));
	if (trainNo) push('routeIdentifier', trainNo, 0.9);
	else warnings.push('未能识别车次');

	// 日付
	let date = '';
	const dateMatch = compactText.match(/(20\d{2})[-年/.](\d{1,2})[-月/.](\d{1,2})/);
	if (dateMatch) {
		date = `${dateMatch[1]}-${dateMatch[2].padStart(2, '0')}-${dateMatch[3].padStart(2, '0')}`;
	} else {
		const md = compactText.match(/(\d{1,2})月(\d{1,2})日/);
		if (md) {
			const year = new Date().getFullYear();
			date = `${year}-${md[1].padStart(2, '0')}-${md[2].padStart(2, '0')}`;
			warnings.push('截图中没有年份，已按今年填写');
		}
	}
	if (date) push('date', date, 0.85);
	else warnings.push('未能识别乘车日期');

	// 時刻（発車時刻）
	// 12306 の注文カードは「左＝発車、右＝到着」なので、位置から発車時刻を選ぶ。
	// 文字の並び順は OCR エンジンによって前後するため、単純に最初の時刻を採ってはいけない。
	const departureTime = pickDepartureTime(text, ocrLines);
	if (departureTime) {
		push('time', departureTime, 0.85);
	}

	// 車両・座席
	const carriageMatch = text.match(/(\d{1,2})\s*车/);
	if (carriageMatch) push('carriage', carriageMatch[1].padStart(2, '0'), 0.85);
	const seatMatch = text.match(/(\d{1,2})\s*车\s*(\d{1,3})\s*([A-F])?\s*号?/);
	if (seatMatch) {
		push('seat1', seatMatch[2], 0.8);
		if (seatMatch[3]) push('seat2', seatMatch[3], 0.8);
	} else {
		const seatOnly = text.match(/(\d{1,3})\s*([A-F])?\s*号/);
		if (seatOnly) {
			push('seat1', seatOnly[1], 0.6);
			if (seatOnly[2]) push('seat2', seatOnly[2], 0.6);
		}
	}
	const berth = text.match(/(上铺|中铺|下铺|上层|下层)/);
	if (berth) push('seat3', berth[1], 0.8);

	// 席別
	const seatClass = findSeatClass(text);
	if (seatClass) push('seatClass', seatClass, 0.8);
	else warnings.push('未能识别席别');

	// 価格
	const priceMatches = [...text.matchAll(/[¥￥Y¤]\s*(\d{1,5}(?:\.\d{1,2})?)/g)].map((m) => m[1]);
	if (priceMatches.length > 0) {
		// 合計金額らしいもの（最初のもの）
		push('price', normalizeRailwayPrice(priceMatches[0]), 0.8);
	} else {
		const priceLine = text.match(/(?:票价|金额|合计)[:：\s]*(\d{1,5}(?:\.\d{1,2})?)/);
		if (priceLine) push('price', normalizeRailwayPrice(priceLine[1]), 0.6);
		else {
			// 「54.5」のように金額記号が落ちて単独行になることがある
			const standalone = text.match(/^\s*(\d{1,5}\.\d{1,2})\s*$/m);
			if (standalone) push('price', normalizeRailwayPrice(standalone[1]), 0.5);
		}
	}

	// 身分証番号
	const idMatch = text.match(/(\d{6,14}\*{2,12}\d{3,4}[\dXx]?)|((?<!\d)\d{17}[\dXx](?!\d))/);
	if (idMatch) push('idNumber', idMatch[1] || idMatch[2], 0.8);

	// 乗客名（身分証番号の直前/直後の中国語2-4文字、または「乘车人:」の後）
	let passenger = '';
	const named = text.match(/(?:乘车人|旅客|姓名)[:：\s]*([\u4e00-\u9fa5]{2,4})/);
	if (named) passenger = named[1];
	if (!passenger && idMatch) {
		const before = text.slice(Math.max(0, idMatch.index! - 12), idMatch.index!).replace(/[\s:：]/g, '');
		const m = before.match(/([\u4e00-\u9fa5]{2,4})$/);
		if (m && isPlausibleStation(m[1])) passenger = m[1];
	}
	if (passenger) push('passenger', passenger, 0.6);

	// 票号（紙券の赤い券番 / 12306 の注文番号 EB24317541 など）
	const ticketNoMatch = text.match(/(?:票号|取票号|订单号)[:：\s]*([A-Z]{0,3}\d{5,10})/) || text.match(/\b([A-Z]{1,3}\d{6,10})\b/);
	if (ticketNoMatch) push('ticketNo', ticketNoMatch[1], 0.6);

	// 車票標識コード（例: 45364000010301A114514 JM）
	// 証明書番号（18桁）を誤検出しないよう、末尾の証件種別コードを必須にする
	const certTypePattern = 'JM|HZ|WH|NG|NT|GN|TN|QT|DL';
	const serialMatch = text.match(new RegExp(`(\\d{14,18})([A-Z]{1,2}\\d{0,6})?\\s*(${certTypePattern})\\b`));
	let serialParts: OcrParseResult['serialParts'] | undefined;
	if (serialMatch) {
		const body = serialMatch[1];
		const isIdNumber = idMatch && (body === (idMatch[1] || idMatch[2]) || (idMatch[1] || idMatch[2] || '').startsWith(body.slice(0, 14)));
		if (!isIdNumber) {
			serialParts = {
				tmis: body.slice(0, 5),
				machineNo: body.slice(5, 10),
				purchaseDate: body.slice(10, 14),
			};
			const ticketPart = (body.slice(14) + (serialMatch[2] ?? '')).trim();
			if (ticketPart) serialParts.ticketNo = ticketPart;
			if (serialMatch[3]) serialParts.certType = serialMatch[3];
			push('serialCode', `${body}${serialMatch[2] ?? ''} ${serialMatch[3]}`, 0.65);
		}
	}

	// 無座
	if (text.includes('无座')) push('seatStatus', '无座', 0.7);

	return { fields, serialParts, warnings, rawText, normalizedText };
};

/** 解析結果を券面パラメータへ変換（未設定の項目は含めない） */
export const ocrFieldsToDrawParameters = (fields: OcrParsedField[]): Partial<CRWideTicketDrawParameters> => {
	const result: Partial<CRWideTicketDrawParameters> = {};
	for (const f of fields) {
		(result as any)[f.key] = f.value;
	}
	if (result.seatClass && !sleepingCarSeatType.includes(result.seatClass) && !result.seat2) {
		// 座席記号が取れていない場合は既定の F 席を入れない（利用者の入力を尊重）
	}
	return result;
};

export const ocrCertTypes = purchaseCertTypeList.map((c) => c.value);

/** 購入方法の推定 */
export const guessPurchaseMethods = (text: string): string[] => {
	const methods: string[] = [];
	if (/12306|铁路12306|网上|互联网|手机|APP|客户端/i.test(text)) methods.push('网');
	if (/窗口|售票处|车站|代售点/.test(text)) methods.push('站');
	return methods;
};

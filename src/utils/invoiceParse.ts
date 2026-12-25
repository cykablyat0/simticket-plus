import type { OcrFieldKey, OcrLine, OcrParseResult, OcrParsedField } from './ocrParse';
import { normalizeOcrText, parseOcrText } from './ocrParse';
import { seatType } from '@/components/TicketEditors/CRWideTicket/value';
import { normalizeRailwayPrice } from './railwayPrice';

const INVOICE_SEAT_CLASSES = Array.from(
	new Set([
		...seatType.map((s) => s.split('/')[0]).filter(Boolean),
		'一等卧',
		'二等卧',
		'三等卧',
		'硬卧',
		'软卧',
		'一等座',
		'二等座',
		'商务座',
		'特等座',
		'硬座',
		'软座',
		'无座',
	])
).sort((a, b) => b.length - a.length);

/** 是否像铁路电子发票（电子发票（铁路电子客票）） */
export const isInvoiceText = (rawText: string): boolean => {
	const flat = normalizeOcrText(rawText ?? '').replace(/\s+/g, '');
	if (!flat) return false;
	if (/铁路电子客票/.test(flat)) return true;
	if (/发票号码[:：]?\d{10,}/.test(flat) && /电子客票号|票价|退票费|乘车/.test(flat)) return true;
	if (/电子客票号[:：]?\d{15,}/.test(flat)) return true;
	return false;
};

/**
 * 解析铁路电子发票（PDF 文本层或 OCR 文本）：
 *   发票号码 / 开票日期 / 车站 × 车次 / 乘车日期时间 / 车厢座位席别 / 票价 / 乘车人 / 证件号 / 电子客票号
 * 电子客票号 25 位 = 5 位 TMIS 站码 + 5 位售票机号 + 4 位结账日期 MMDD + 7 位票号 + 4 位年份。
 */
export const parseInvoiceText = (rawText: string, lines?: OcrLine[], _imageWidth?: number): OcrParseResult => {
	const normalizedText = normalizeOcrText(rawText ?? '');
	const flat = normalizedText.replace(/\s+/g, '');
	const fields: OcrParsedField[] = [];
	const warnings: string[] = [];

	const push = (key: OcrFieldKey, value: string, confidence = 0.9) => {
		if (value === undefined || value === null || value === '') return;
		fields.push({ key, value: String(value), confidence });
	};

	// 发票号码（税务发票号，标准 20 位；OCR 偶发多读一位时截断到 20 位）
	let invoiceNo = flat.match(/发票号码[:：]?(\d{8,25})/)?.[1] ?? '';
	if (invoiceNo.length > 20) invoiceNo = invoiceNo.slice(0, 20);
	if (invoiceNo) warnings.push(`发票号码：${invoiceNo}`);

	// 开票日期
	const issueMatch = flat.match(/开票日期[:：]?(\d{4})[年\-\/.](\d{1,2})[月\-\/.](\d{1,2})/);
	const issueDate = issueMatch ? `${issueMatch[1]}-${issueMatch[2].padStart(2, '0')}-${issueMatch[3].padStart(2, '0')}` : '';

	// 电子客票号 → 串号
	const eTicket = flat.match(/电子客票号[:：]?(\d{15,30})/)?.[1] ?? '';
	let serialParts: OcrParseResult['serialParts'] | undefined;
	if (eTicket.length >= 19) {
		const tmis = eTicket.slice(0, 5);
		const machineNo = eTicket.slice(5, 10);
		const purchaseDate = eTicket.slice(10, 14);
		const ticketNo = eTicket.length >= 21 ? eTicket.slice(14, 21) : eTicket.slice(14);
		serialParts = { tmis, machineNo, purchaseDate, ticketNo, certType: 'JM' };
		push('serialCode', eTicket, 0.9);
		push('ticketNo', ticketNo, 0.85);
	} else if (invoiceNo) {
		// 没有电子客票号时，退而用发票号码作为票号
		push('ticketNo', invoiceNo, 0.6);
		warnings.push('未找到电子客票号，票号使用发票号码');
	}

	// 乘车日期 + 发车时间：「2026年09月20日 19:26开」
	const dt = flat.match(/(\d{4})年(\d{1,2})月(\d{1,2})日(\d{1,2})[:：](\d{2})开/);
	if (dt) {
		push('date', `${dt[1]}-${dt[2].padStart(2, '0')}-${dt[3].padStart(2, '0')}`, 0.9);
		push('time', `${dt[4].padStart(2, '0')}:${dt[5]}`, 0.9);
	} else {
		const d = flat.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/);
		if (d) push('date', `${d[1]}-${d[2].padStart(2, '0')}-${d[3].padStart(2, '0')}`, 0.7);
		const t = flat.match(/(\d{1,2})[:：](\d{2})开/);
		if (t) push('time', `${t[1].padStart(2, '0')}:${t[2]}`, 0.85);
	}

	// 站名 + 车次：「北京南站 C2263 天津站」
	// 先逐行找（PDF 文本层/OCR 行），避免把表头「国家税务总局…北京南站」一起吞进站名
	const stationStop = /税务局|税务|发票|监制|国家|北京市|天津市|上海市|省|铁路局|集团公司|客票/;
	const stationFromLine = (line: string): [string, string, string] | null => {
		const m = line.replace(/\s+/g, '').match(/([\u4e00-\u9fa5]{2,8})站([GDCZTKSY]\d{1,4})([\u4e00-\u9fa5]{2,8})站/);
		if (!m) return null;
		if (stationStop.test(m[1]) || stationStop.test(m[3])) return null;
		return [m[1], m[2], m[3]];
	};
	let found: [string, string, string] | null = null;
	for (const line of lines ?? []) {
		const r = stationFromLine(line.text ?? '');
		if (r) {
			found = r;
			break;
		}
	}
	if (!found) {
		for (const m of flat.matchAll(/([\u4e00-\u9fa5]{2,8})站([GDCZTKSY]\d{1,4})([\u4e00-\u9fa5]{2,8})站/g)) {
			if (stationStop.test(m[1]) || stationStop.test(m[3])) continue;
			found = [m[1], m[2], m[3]];
			break;
		}
	}
	// OCR（Paddle 等）可能把「北京南站」「C2263」「天津站」拆成独立文本框：用坐标找车次左右两侧的站名
	if (!found && lines && lines.length > 0) {
		const boxOf = (line: OcrLine) => {
			const w0 = line.words?.[0];
			return { x: w0?.x ?? 0, y: w0?.y ?? 0, w: w0?.w ?? 0, h: w0?.h ?? 0 };
		};
		const trainLine = lines.find((l) => {
			const t = (l.text ?? '').replace(/\s+/g, '');
			return /^[GDCZTKSY]\d{1,4}$/.test(t);
		});
		if (trainLine) {
			const train = (trainLine.text ?? '').replace(/\s+/g, '');
			const tb = boxOf(trainLine);
			const cy = tb.y + tb.h / 2;
			const stationCandidates = lines
				.map((l) => ({ l, text: (l.text ?? '').replace(/\s+/g, ''), b: boxOf(l) }))
				.filter(({ l, text, b }) => {
					if (l === trainLine) return false;
					if (!/^[\u4e00-\u9fa5]{2,8}站?$/.test(text)) return false;
					if (stationStop.test(text)) return false;
					if (b.h > 0 && Math.abs(b.y + b.h / 2 - cy) > Math.max(24, tb.h * 1.2)) return false;
					return true;
				});
			const left = stationCandidates.filter((s) => s.b.x < tb.x).sort((a, b) => (tb.x - a.b.x) - (tb.x - b.b.x))[0];
			const right = stationCandidates.filter((s) => s.b.x > tb.x).sort((a, b) => (a.b.x - tb.x) - (b.b.x - tb.x))[0];
			if (left && right) {
				const clean = (s: string) => s.replace(/站$/, '');
				found = [clean(left.text), train, clean(right.text)];
			}
		}
	}
	if (found) {
		push('station1', found[0], 0.9);
		push('routeIdentifier', found[1], 0.9);
		push('station2', found[2], 0.9);
	} else {
		// 站字可能被 OCR 漏掉
		const st2 = flat.match(/([\u4e00-\u9fa5]{2,7})([GDCZTKSY]\d{1,4})([\u4e00-\u9fa5]{2,7})/);
		if (st2) {
			push('station1', st2[1], 0.7);
			push('routeIdentifier', st2[2], 0.8);
			push('station2', st2[3], 0.7);
		} else {
			const train = flat.match(/车次[:：]?([GDCZTKSY]\d{1,4})/)?.[1] ?? '';
			if (train) push('routeIdentifier', train, 0.8);
			else warnings.push('未能识别车次');
		}
	}

	// 车厢、座位、铺位
	const seat = flat.match(/(\d{1,2})车(\d{1,3})([A-Fa-f])?号/);
	if (seat) {
		push('carriage', seat[1].padStart(2, '0'), 0.9);
		push('seat1', seat[2], 0.9);
		if (seat[3]) push('seat2', seat[3].toUpperCase(), 0.9);
	} else {
		// 无座票可能只印「04车 无座」（无座但指定了车厢）——仍要显示几号车
		const carOnly = flat.match(/(\d{1,2})车/);
		if (carOnly) push('carriage', carOnly[1].padStart(2, '0'), 0.8);
		const seatNo = flat.match(/(\d{1,3})([A-Fa-f])号/);
		if (seatNo) {
			push('seat1', seatNo[1], 0.7);
			if (seatNo[2]) push('seat2', seatNo[2].toUpperCase(), 0.7);
		}
	}
	const berth = flat.match(/(上铺|中铺|下铺|上层|下层)/);
	if (berth) push('seat3', berth[1], 0.9);

	// 席别（长名优先）——珠机城际等发票会标注「不对号入座二等座」：席位等级仍按票面保留为二等座
	const noSeatMark = /不对号/.test(flat);
	const standingMark = /无座/.test(flat);
	const cls = INVOICE_SEAT_CLASSES.find((c) => flat.includes(c));
	if (cls) push('seatClass', cls, 0.9);

	// 票价（退票/差额退票发票只有退票费，没有票价 → 票价栏填退票费金额，信息3=退票费）
	const priceMatch = flat.match(/票价[:：]?[¥￥]?(-?\d+(?:\.\d{1,2})?)/);
	let refundFee = '';
	if (priceMatch) {
		push('price', normalizeRailwayPrice(priceMatch[1]), 0.9);
	} else {
		const refund = flat.match(/(?:退票费|差额退票)[:：]?[¥￥]?(\d+(?:\.\d{1,2})?)/);
		if (refund) {
			refundFee = refund[1];
			push('price', normalizeRailwayPrice(refund[1]), 0.9);
			warnings.push(`退票发票：票面没有原票价，票价栏填入退票费 ￥${refund[1]}（信息3=退票费，信息1留空）`);
		} else {
			warnings.push('未能识别票价');
		}
	}

	// 证件号（保留 * 掩码）：逐行找，避免把上一行「54.50」粘成前缀；再找 18 位完整号码（排除发票号 20 位的子串）
	let idValue = '';
	for (const line of normalizedText.split(/\r?\n/)) {
		const compact = line.replace(/[ \t]+/g, '');
		const m = compact.match(/(?:^|[^\d])(\d{6,14}\*{2,12}\d{3,4}[\dXx]?)/);
		if (m) {
			idValue = m[1];
			break;
		}
	}
	if (!idValue) {
		const masked = flat.match(/(?<!\d)(\d{10}\*{2,12}\d{3,4}[\dXx]?)/);
		if (masked) idValue = masked[1];
	}
	if (!idValue) {
		const fullId = flat.match(/(?<!\d)(\d{17}[\dXx])(?!\d)/);
		if (fullId) idValue = fullId[1];
	}
	if (idValue) push('idNumber', idValue, 0.9);

	// 乘车人/购买方名称
	let passenger = '';
	const buyer = flat.match(/购买方名称[;:：]?([\u4e00-\u9fa5·]{2,12}?)(?:统一社|买票请到|发货请到|$)/);
	if (buyer) passenger = buyer[1];
	if (!passenger && idValue) {
		const after = flat.slice(flat.indexOf(idValue) + idValue.length);
		const m = after.match(/^[^\u4e00-\u9fa5]{0,3}([\u4e00-\u9fa5]{2,4})/);
		if (m) passenger = m[1];
	}
	if (!passenger) {
		const named = flat.match(/(?:乘车人|旅客)[:：]?([\u4e00-\u9fa5]{2,4})/);
		if (named) passenger = named[1];
	}
	if (passenger) push('passenger', passenger, 0.8);

	// 票面信息：
	//  - 普通客票：信息1=限乘当日当次车，信息3 留空
	//  - 始发改签：信息1=限乘当日当次车，信息3=始发改签
	//  - 退票 / 差额退票：信息1 留空，信息3=退票费，票价栏填退票费金额
	let info3 = '';
	let info1 = '限乘当日当次车';
	let invoiceKind = '普通车票';
	if (/变更到站/.test(flat)) {
		info3 = '变更到站';
		invoiceKind = '变更到站';
	} else if (/始发改签|(?<!退票)改签(?!时须交回)/.test(flat)) {
		info3 = '始发改签';
		invoiceKind = '始发改签';
	} else if (/差额退票/.test(flat)) {
		info3 = '退票费';
		info1 = '';
		invoiceKind = '差额退票';
	} else if (refundFee) {
		// 只有真正出现「退票费：￥金额」才判为退票；不再用宽松的 /退票/ 全文字匹配，
		// 避免票面备注/页脚出现「退票改签…」时把普通车次误判成退票费。
		info3 = '退票费';
		info1 = '';
		invoiceKind = '退票';
	}
	// 即使为空也要写入，用于清除模板/上一张票残留的特殊标记
	fields.push({ key: 'info3', value: info3, confidence: 0.9 });
	fields.push({ key: 'info1', value: info1, confidence: 0.9 });

	// 座位状态预设（主界面座位号下方的选项）：
	//  - 发票写「无座」：席别照填二等座，座位状态填「无座」，车厢/座号/字母/铺位留空
	//  - 珠机城际「不对号入座」：席别照填二等座，座位状态填「不对号入座」，车厢/座号/字母/铺位留空
	// 发票是否给出了车厢号（有「04车」就显示几号车；完全没有车厢号才由 noCarriage 去掉「车」字）
	const hasParsedCarriage = fields.some((f) => f.key === 'carriage' && String(f.value ?? '').trim() !== '');
	if (standingMark) {
		for (const k of ['seat1', 'seat2', 'seat3'] as const) fields.push({ key: k, value: '', confidence: 0.9 });
		if (!hasParsedCarriage) fields.push({ key: 'carriage', value: '', confidence: 0.9 });
		fields.push({ key: 'seatStatus', value: '无座', confidence: 0.9 });
		warnings.push('无座票：席别保留票面席别（二等座）、座位状态=无座；有印车厢号则保留，否则车厢/座位号/座位字母/铺位留空');
	} else if (noSeatMark) {
		for (const k of ['seat1', 'seat2', 'seat3'] as const) fields.push({ key: k, value: '', confidence: 0.9 });
		if (!hasParsedCarriage) fields.push({ key: 'carriage', value: '', confidence: 0.9 });
		fields.push({ key: 'seatStatus', value: '不对号入座', confidence: 0.9 });
		warnings.push('珠机城际等「不对号入座」票：席别=二等座、座位状态=不对号入座；有印车厢号则保留，否则车厢/座位号/座位字母/铺位留空');
	}

	if (issueDate) warnings.push(`开票日期：${issueDate}（票面乘车日期以识别结果为准）`);
	warnings.push(
		`发票类型：${invoiceKind}${info3 ? `（信息3=${info3}${info1 ? '' : '，信息1留空'}）` : '（信息1=限乘当日当次车，信息3留空）'}`
	);

	// 铁路电子发票不打印购票方式（票种/售票方式那些圆圈）→ 不猜、默认为空；由 applyOcrResult 清掉模板旧值
	return { fields, warnings, rawText, normalizedText, serialParts, purchaseMethods: [], isInvoice: true };
};

/** 统一入口：自动判断是铁路电子发票还是普通车票/订单截图 */
export const parseTicketDocumentText = (rawText: string, lines?: OcrLine[], imageWidth?: number): OcrParseResult => {
	if (isInvoiceText(rawText)) return parseInvoiceText(rawText, lines, imageWidth);
	return parseOcrText(rawText, lines, imageWidth);
};

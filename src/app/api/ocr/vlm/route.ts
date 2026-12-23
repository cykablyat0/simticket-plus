import type { OcrFieldKey } from '@/utils/ocrParse';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type VlmConfig = {
	provider: 'ollama' | 'openai';
	baseUrl: string;
	model: string;
	apiKey: string;
};

const PROMPT = `你是铁路车票识别引擎，需要处理 12306 截图、报销凭证、纸质车票照片、手写字条、单据照片等。
只输出一个 JSON 对象，不要输出解释、Markdown 或代码块。
字段如下（识别不到就填空字符串 ""）：
{
  "station1": "出发站中文名，不含“站”字",
  "station2": "到达站中文名，不含“站”字",
  "routeIdentifier": "车次，如 G1713 / D1234 / K45 / Z114",
  "date": "乘车日期 YYYY-MM-DD，只有月日时使用今年",
  "time": "发车时间 HH:MM（24小时制），没有则空",
  "seatClass": "席别，如 二等座/一等座/商务座/硬卧/软卧/无座",
  "carriage": "车厢号，两位数字，如 07",
  "seat1": "座位号数字，保留前导零，如 05",
  "seat2": "座位字母 A-F，没有则空",
  "seat3": "铺位：上铺/中铺/下铺，没有则空",
  "price": "票价数字，不含货币符号，如 329.5",
  "passenger": "乘车人姓名",
  "idNumber": "证件号，保留 * 掩码",
  "ticketNo": "票号或订单号，如左上角红字编号 / 12306 订单号 EB24317541",
  "purchaseMethod": "购票方式，从 网/站/工/农/中/招/建/支/微/京/现 中选，未知填空"
}
规则：
- 站名不要带“站”字，也不要把“已支付/成人票/非现金支付”等当作站名。
- 车次与日期挨在一起时不要混淆（如 G1713 与 11月20日）。
- 数字保留原样（05D 要拆成 seat1=05, seat2=D）。
- 如果图片里没有任何车票信息，返回全部为空字符串的同一结构。`;

const normalizeFields = (raw: any): { fields: Record<string, string>; purchaseMethod: string } => {
	const src = raw && typeof raw === 'object' ? raw : {};
	const pick = (...keys: string[]) => {
		for (const k of keys) {
			const v = src[k];
			if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
		}
		return '';
	};

	const fields: Record<string, string> = {};
	fields.station1 = pick('station1', 'fromStation', 'from', '出发站', '出发');
	fields.station2 = pick('station2', 'toStation', 'to', '到达站', '到达');
	fields.routeIdentifier = pick('routeIdentifier', 'trainNo', 'train', '车次').replace(/\s+/g, '').toUpperCase();
	fields.time = pick('time', 'departureTime', '发车时间', '开车时间');
	fields.seatClass = pick('seatClass', 'seatType', '席别', '座席');
	fields.carriage = pick('carriage', 'coach', '车厢', '车厢号').replace(/\D/g, '');
	fields.seat1 = pick('seat1', 'seatNo', 'seatNumber', '座位号', '座位').replace(/\D/g, '');
	fields.seat2 = pick('seat2', 'seatLetter', '座位字母').toUpperCase();
	fields.seat3 = pick('seat3', 'berth', '铺位');
	fields.price = pick('price', 'fare', 'amount', '票价', '金额').replace(/[^\d.]/g, '');
	fields.passenger = pick('passenger', 'name', '乘车人', '姓名');
	fields.idNumber = pick('idNumber', 'id', '证件号', '身份证号', '身份证');
	fields.ticketNo = pick('ticketNo', 'orderNo', 'orderNumber', '票号', '订单号').replace(/\s+/g, '');
	fields.seatStatus = pick('seatStatus', '座位状态');

	// 座位号可能被合并成 "05D" / "5D"
	const seatCombined = pick('seat1', 'seatNo', 'seatNumber', '座位号', '座位');
	const m = seatCombined.match(/^(\d{1,3})\s*([A-Fa-f])?$/);
	if (m) {
		fields.seat1 = m[1];
		if (!fields.seat2 && m[2]) fields.seat2 = m[2].toUpperCase();
	}

	// 日期补年份
	let date = pick('date', 'departureDate', '乘车日期', '日期').replace(/[年月/.]/g, '-').replace(/日/g, '');
	if (/^\d{1,2}-\d{1,2}$/.test(date)) date = `${new Date().getFullYear()}-${date}`;
	const dm = date.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
	fields.date = dm ? `${dm[1]}-${dm[2].padStart(2, '0')}-${dm[3].padStart(2, '0')}` : '';

	// 时间标准化
	const tm = fields.time.match(/(\d{1,2})\s*[:：]\s*(\d{2})/);
	fields.time = tm ? `${tm[1].padStart(2, '0')}:${tm[2]}` : '';

	// 车次合法性
	if (!/^[GDCZTKSY]\d{1,4}$/.test(fields.routeIdentifier)) fields.routeIdentifier = '';

	const purchaseMethod = pick('purchaseMethod', 'channel', '购票方式');
	return { fields, purchaseMethod };
};

const stripCodeFence = (text: string): string => {
	let t = text.trim();
	t = t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
	const start = t.indexOf('{');
	const end = t.lastIndexOf('}');
	if (start >= 0 && end > start) t = t.slice(start, end + 1);
	return t;
};

export async function POST(req: Request) {
	try {
		const body = (await req.json()) as {
			imageDataUrl?: string;
			provider?: string;
			baseUrl?: string;
			model?: string;
			apiKey?: string;
		};
		if (!body.imageDataUrl || !body.imageDataUrl.startsWith('data:image/')) {
			return Response.json({ ok: false, error: '缺少图片数据' }, { status: 400 });
		}

		const provider: VlmConfig['provider'] = (body.provider as any) || (process.env.SIMTICKET_VLM_PROVIDER as any) || 'ollama';
		const baseUrl = (body.baseUrl || process.env.SIMTICKET_VLM_BASE_URL || (provider === 'ollama' ? 'http://127.0.0.1:11434' : '')).replace(/\/+$/, '');
		const model = body.model || process.env.SIMTICKET_VLM_MODEL || '';
		const apiKey = body.apiKey || process.env.SIMTICKET_VLM_API_KEY || '';

		if (!baseUrl) return Response.json({ ok: false, error: '未配置 AI 服务地址' }, { status: 400 });
		if (!model) return Response.json({ ok: false, error: '未配置 AI 模型名称' }, { status: 400 });

		const base64 = body.imageDataUrl.slice(body.imageDataUrl.indexOf(',') + 1);
		const signal = AbortSignal.timeout(180_000);

		let content = '';
		if (provider === 'ollama') {
			const res = await fetch(`${baseUrl}/api/chat`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					model,
					stream: false,
					format: 'json',
					messages: [{ role: 'user', content: PROMPT, images: [base64] }],
					options: { temperature: 0, num_predict: 400 },
				}),
				signal,
			});
			const data = await res.json().catch(() => null);
			if (!res.ok) {
				throw new Error(data?.error || `Ollama 返回 ${res.status}`);
			}
			content = data?.message?.content ?? '';
		} else {
			const res = await fetch(`${baseUrl}/chat/completions`, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
				},
				body: JSON.stringify({
					model,
					temperature: 0,
					max_tokens: 500,
					response_format: { type: 'json_object' },
					messages: [
						{
							role: 'user',
							content: [
								{ type: 'text', text: PROMPT },
								{ type: 'image_url', image_url: { url: body.imageDataUrl } },
							],
						},
					],
				}),
				signal,
			});
			const data = await res.json().catch(() => null);
			if (!res.ok) {
				throw new Error(data?.error?.message || data?.error || `AI 服务返回 ${res.status}`);
			}
			content = data?.choices?.[0]?.message?.content ?? '';
		}

		if (!content) throw new Error('AI 未返回内容');
		const parsed = JSON.parse(stripCodeFence(content));
		const { fields, purchaseMethod } = normalizeFields(parsed);
		const nonEmpty = Object.entries(fields).filter(([, v]) => v !== '');

		return Response.json({
			ok: true,
			engine: 'vlm',
			provider,
			model,
			fields,
			purchaseMethod,
			fieldCount: nonEmpty.length,
		});
	} catch (e: any) {
		const message = e?.name === 'TimeoutError' ? '本地 AI 识别超时（模型可能过大或未加载）' : (e?.message ?? String(e));
		return Response.json({ ok: false, error: message }, { status: 200 });
	}
}

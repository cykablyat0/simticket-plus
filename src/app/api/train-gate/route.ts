import telecodes from '@/utils/stationTelecodes.json';
import { normalizeStationName } from '@/utils/tmis';
import { matchGateRule } from '@/utils/gateRules';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const TELECODES = telecodes as Record<string, string>;
const CACHE_TTL = 10 * 60 * 1000;
const UPSTREAM_TIMEOUT = 12_000;
const cache = new Map<string, { at: number; data: any }>();

const todayShanghai = () =>
	new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const json = (body: any, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** RailGo 的检票口文本里，去掉「检票口」后无内容或仅「检票」的视为有效（无编号检票口） */
const cleanEntrances = (input: unknown): string[] => {
	if (!Array.isArray(input)) return [];
	const out: string[] = [];
	for (const raw of input) {
		const s = String(raw ?? '').trim();
		if (!s) continue;
		const stripped = s.replace(/\s/g, '').replace(/^检票口/, '').replace(/检票口$/, '');
		if (stripped.length > 0 || /检票/.test(s)) out.push(s);
	}
	return Array.from(new Set(out));
};

async function fetchRailGo(url: URL): Promise<any> {
	const res = await fetch(url, {
		headers: { Accept: 'application/json', 'User-Agent': 'SimTicket/1.0 (local ticket mockup)' },
		signal: AbortSignal.timeout(UPSTREAM_TIMEOUT),
		cache: 'no-store',
	});
	let body: any = null;
	try {
		body = await res.json();
	} catch {
		/* ignore */
	}
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	return body;
}

/**
 * 查询某车次在某站、某日期的检票口 / 站台。依次尝试：
 *  1) RailGo V2 getExit（按车次+电报码+日期）
 *  2) 日期为当天时：RailGo V2 getStationBigScreen（车站大屏里按车次匹配检票口）
 *  3) 公开资料整理的「固定检票口规则」gateRules.ts（如 珠海站→珠机城际方向 B2、珠海长隆/明珠单一检票区域）
 *  4) 都没有 → recognized=false, entrances=[]（UI 标记「未识别到检票口」，可手动填写）
 *
 * 仅发送车次、电报码、日期；不发送任何乘车人信息。
 * 说明：第三方数据是当前维护值，历史日期不保证为当天真实检票口。
 */
export async function GET(req: Request) {
	try {
		const url = new URL(req.url);
		const train = (url.searchParams.get('train') ?? '').trim().toUpperCase().replace(/\s+/g, '');
		const station = normalizeStationName(url.searchParams.get('station') ?? '');
		const destination = normalizeStationName(url.searchParams.get('destination') ?? '');
		let date = (url.searchParams.get('date') ?? '').trim().replace(/[./]/g, '-');
		if (!date) date = todayShanghai();

		if (!train) return json({ ok: false, error: '缺少车次' }, 400);
		if (!/^[A-Z0-9]{1,10}$/.test(train)) return json({ ok: false, error: '车次格式不正确' }, 400);
		if (!station) return json({ ok: false, error: '缺少出发站' }, 400);
		if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ ok: false, error: '日期格式应为 YYYY-MM-DD' }, 400);

		const telecode = TELECODES[station] ?? TELECODES[station.replace(/東/g, '东').replace(/臺/g, '台').replace(/灣/g, '湾')];
		if (!telecode) {
			return json(
				{
					ok: false,
					error: `12306 站名表里没有收录「${station}」的电报码，无法查询检票口（可换发站全称/去掉「站」再试）`,
					reason: 'telecode-not-found',
				},
				404
			);
		}

		const key = `${train}|${telecode}|${date}|${destination}`;
		const hit = cache.get(key);
		if (hit && Date.now() - hit.at < CACHE_TTL) return json({ ...hit.data, cached: true });

		let entrances: string[] = [];
		let platform = '';
		let source = 'RailGo V2 getExit';
		let note = 'RailGo 聚合数据：检票口以车站当日实际指引/大屏为准；历史日期不保证为当天真实值';
		let sourceRef = '';
		let upstreamError = '';

		// 1) RailGo getExit
		try {
			const exitUrl = new URL('https://rg-api.zenglingkun.cn/api/v2/getExit');
			exitUrl.searchParams.set('trainNum', train);
			exitUrl.searchParams.set('stationTelecode', telecode);
			exitUrl.searchParams.set('date', date);
			exitUrl.searchParams.set('kind', 'departure');
			const body = await fetchRailGo(exitUrl);
			if (body?.success) {
				entrances = cleanEntrances(body?.data?.entrance);
				platform = body?.data?.platform ? String(body.data.platform) : '';
			} else {
				upstreamError = `RailGo getExit：${body?.msg ?? '未知错误'}`;
			}
		} catch (e: any) {
			upstreamError = e?.name === 'TimeoutError' ? 'RailGo getExit 查询超时' : `RailGo getExit 失败（${e?.message ?? e}）`;
		}

		// 2) 当天查：车站大屏（按车次匹配 bigScreenPort）
		if (entrances.length === 0 && date === todayShanghai()) {
			try {
				const bsUrl = new URL('https://rg-api.zenglingkun.cn/api/v2/getStationBigScreen');
				bsUrl.searchParams.set('stationTelecode', telecode);
				bsUrl.searchParams.set('kind', 'departure');
				const bs = await fetchRailGo(bsUrl);
				if (bs?.success && Array.isArray(bs.data)) {
					const row = bs.data.find((x: any) => String(x?.trainNum ?? '').trim().toUpperCase() === train);
					const ports = cleanEntrances(row?.bigScreenPort);
					if (ports.length > 0) {
						entrances = ports;
						source = 'RailGo 车站大屏（当天）';
						note = '来自 RailGo 车站大屏当天数据；以车站当日实际指引为准';
					}
				}
			} catch {
				// 大屏失败不阻断，继续走固定规则
			}
		}

		// 3) 公开资料整理的固定检票口规则
		if (entrances.length === 0) {
			const rule = matchGateRule({ station, destination, train });
			if (rule) {
				entrances = [rule.gate];
				source = '固定检票口规则（公开资料整理）';
				note = rule.note;
				sourceRef = rule.source;
				platform = '';
			}
		}

		const recognized = entrances.length > 0;
		const data: any = {
			ok: true,
			train,
			station,
			destination,
			telecode,
			date,
			entrances: recognized ? entrances : [],
			platform: recognized ? platform : '',
			recognized,
			source: recognized ? source : '',
			sourceRef: recognized ? sourceRef : '',
			note: recognized
				? note
				: `未识别到检票口：RailGo 没有 ${station} ${train}（${date}）的检票口数据，也没有适用的固定规则；可手动填写`,
			...(upstreamError ? { upstreamError } : {}),
			fetchedAt: new Date().toISOString(),
		};
		if (cache.size > 600) cache.clear();
		cache.set(key, { at: Date.now(), data });
		return json(data);
	} catch (e: any) {
		console.error('[train-gate] failed:', e);
		return json({ ok: false, error: e?.message ?? String(e) }, 500);
	}
}

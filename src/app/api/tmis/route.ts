import { promises as fs } from 'node:fs';
import path from 'node:path';
import { normalizeStationName, TMIS_BUILTIN_CODES, type TmisOverride } from '@/utils/tmis';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const storeFile = () => path.join(process.cwd(), 'data', 'tmis-overrides.json');
const codeOk = (c: unknown) => typeof c === 'string' && /^\d{5}$/.test(c.trim());

async function readOverrides(): Promise<Record<string, TmisOverride>> {
	try {
		const raw = await fs.readFile(storeFile(), 'utf8');
		const parsed = JSON.parse(raw);
		return parsed && typeof parsed === 'object' ? parsed : {};
	} catch {
		return {};
	}
}

async function writeOverrides(value: Record<string, TmisOverride>) {
	const file = storeFile();
	await fs.mkdir(path.dirname(file), { recursive: true });
	await fs.writeFile(file, JSON.stringify(value, null, 2), 'utf8');
}

function sanitize(value: unknown): Record<string, TmisOverride> {
	const out: Record<string, TmisOverride> = {};
	if (!value || typeof value !== 'object') return out;
	for (const [rawStation, raw] of Object.entries(value as Record<string, any>)) {
		const station = normalizeStationName(rawStation).slice(0, 24);
		if (!station) continue;
		const code = String(raw?.code ?? raw ?? '').trim();
		if (!codeOk(code)) continue;
		const source = raw?.source === 'learned' ? 'learned' : 'manual';
		const candidates: Record<string, number> = {};
		if (raw?.candidates && typeof raw.candidates === 'object') {
			for (const [c, n] of Object.entries(raw.candidates as Record<string, unknown>)) {
				if (/^\d{5}$/.test(c) && Number.isFinite(Number(n)) && Number(n) > 0) candidates[c] = Math.floor(Number(n));
			}
		}
		out[station] = {
			code,
			source,
			count: Number.isFinite(Number(raw?.count)) ? Math.max(0, Math.floor(Number(raw.count))) : 0,
			...(Object.keys(candidates).length ? { candidates } : {}),
			updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
		};
	}
	return out;
}

const builtinFor = (name: string) => TMIS_BUILTIN_CODES[name] ?? TMIS_BUILTIN_CODES[name.replace(/東/g, '东').replace(/臺/g, '台').replace(/灣/g, '湾')];

export async function GET() {
	const overrides = await readOverrides();
	return Response.json({ ok: true, builtin: TMIS_BUILTIN_CODES, overrides });
}

/** 外置 UI 整表保存覆盖数据（只保存覆盖项，内置数据仍来自 tmisCodes.json） */
export async function PUT(req: Request) {
	try {
		const body = (await req.json()) as { overrides?: unknown };
		const clean = sanitize(body.overrides);
		await writeOverrides(clean);
		return Response.json({ ok: true, overrides: clean });
	} catch (e: any) {
		return Response.json({ ok: false, error: e?.message ?? String(e) }, { status: 400 });
	}
}

/**
 * 单条写入：
 *  - source=learned（电子发票自学习）：手工覆盖优先，不覆盖 manual；已学过的同码累加次数
 *  - source=manual（外部 UI）：直接写入手工覆盖；若与内置值相同则删除覆盖=恢复默认
 */
export async function POST(req: Request) {
	try {
		const body = (await req.json()) as { station?: string; code?: string; source?: string; destination?: string };
		const station = normalizeStationName(String(body.station ?? '')).slice(0, 24);
		const code = String(body.code ?? '').trim();
		const destination = normalizeStationName(String(body.destination ?? '')).slice(0, 24);
		if (!station) return Response.json({ ok: false, error: '站名不能为空' }, { status: 400 });
		if (!codeOk(code)) return Response.json({ ok: false, error: 'TMIS 站码必须是 5 位数字' }, { status: 400 });
		const overrides = await readOverrides();
		const existing = overrides[station];
		const builtin = builtinFor(station);
		const now = new Date().toISOString();

		if (body.source === 'learned') {
			if (existing?.source === 'manual') {
				if (existing.code === code) return Response.json({ ok: true, override: existing, learned: false, ignored: false });
				return Response.json({ ok: true, override: existing, learned: false, ignored: true, reason: 'manual-override' });
			}
			// 内置已有站码：内置值为准，不用票面观察覆盖（样例中 15/42 与内置一致）
			if (builtin) {
				if (builtin === code) {
					if (existing) {
						delete overrides[station];
						await writeOverrides(overrides);
					}
					return Response.json({ ok: true, override: null, learned: false, builtin: true, reason: 'builtin' });
				}
				return Response.json({ ok: true, override: existing ?? null, learned: false, ignored: true, reason: 'builtin-diff' });
			}
			// 前 5 位恰好是到达站（或别站）已知站码，而发站没有这个码 -> 视为周边/到站码，不学给发站
			const destBuiltin = builtinFor(destination);
			const destOverride = destination ? overrides[destination] : undefined;
			const destCode = destBuiltin ?? destOverride?.code ?? '';
			const currentCode = existing?.code ?? '';
			if (destination && destCode === code && currentCode !== code) {
				return Response.json({ ok: true, override: existing ?? null, learned: false, ignored: true, reason: 'destination-code' });
			}
			// 缺失站：按票面观察的 5 位码出现次数投票（避免单张改签/周边站票把发站学错）
			const candidates: Record<string, number> = { ...(existing?.candidates ?? {}) };
			if (existing && !existing.candidates && existing.code) candidates[existing.code] = Math.max(1, existing.count ?? 1);
			candidates[code] = (candidates[code] ?? 0) + 1;
			let best = code;
			let bestCount = -1;
			for (const [c, n] of Object.entries(candidates)) {
				if (n > bestCount || (n === bestCount && c === existing?.code)) {
					best = c;
					bestCount = n;
				}
			}
			overrides[station] = { code: best, source: 'learned', count: bestCount, candidates, updatedAt: now };
			await writeOverrides(overrides);
			return Response.json({ ok: true, override: overrides[station], learned: true, reason: best === code ? undefined : 'majority' });
		}

		// 手工维护
		if (builtin === code) {
			if (existing) {
				delete overrides[station];
				await writeOverrides(overrides);
			}
			return Response.json({ ok: true, override: null, learned: false, builtin: true });
		}
		overrides[station] = { code, source: 'manual', count: existing?.count ?? 0, updatedAt: now };
		await writeOverrides(overrides);
		return Response.json({ ok: true, override: overrides[station], learned: false });
	} catch (e: any) {
		return Response.json({ ok: false, error: e?.message ?? String(e) }, { status: 400 });
	}
}

export async function DELETE(req: Request) {
	try {
		const url = new URL(req.url);
		const station = normalizeStationName(url.searchParams.get('station') ?? '').slice(0, 24);
		if (!station) return Response.json({ ok: false, error: '缺少站名' }, { status: 400 });
		const overrides = await readOverrides();
		delete overrides[station];
		await writeOverrides(overrides);
		return Response.json({ ok: true, overrides });
	} catch (e: any) {
		return Response.json({ ok: false, error: e?.message ?? String(e) }, { status: 400 });
	}
}

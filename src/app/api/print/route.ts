import { writeFile, rm, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runPowerShell } from '@/lib/runPowerShell';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const SCRIPT_DIR = join(process.cwd(), 'scripts');

type PrinterInfo = {
	name: string;
	driver: string;
	port: string;
	status: string;
	isBTP: boolean;
	default: boolean;
};

const runPs = async (script: string, args: string[], timeout = 60_000) => {
	const { stdout, stderr } = await runPowerShell(join(SCRIPT_DIR, script), args, timeout, 1024 * 1024 * 8);
	if (stderr && stderr.trim()) {
		console.warn('[print] powershell stderr:', stderr.trim().slice(0, 500));
	}
	return stdout.trim();
};

const parseJsonOutput = (stdout: string): any => {
	// PowerShell output is base64 encoded to survive console code page conversion
	const b64Line = stdout
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter(Boolean)
		.reverse()
		.find((l) => l.startsWith('B64:'));
	if (b64Line) {
		try {
			return JSON.parse(Buffer.from(b64Line.slice(4), 'base64').toString('utf8'));
		} catch {}
	}
	// Fallback: take the last JSON line
	const lines = stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
	for (let i = lines.length - 1; i >= 0; i--) {
		try {
			return JSON.parse(lines[i]);
		} catch {}
	}
	throw new Error('无法解析打印机脚本输出: ' + stdout.slice(0, 300));
};

export async function GET() {
	try {
		const stdout = await runPs('list-printers.ps1', [], 20_000);
		const printers = parseJsonOutput(stdout) as PrinterInfo[];
		const list = Array.isArray(printers) ? printers : [printers];
		list.sort((a, b) => Number(b.isBTP) - Number(a.isBTP) || Number(b.default) - Number(a.default));
		return Response.json({
			ok: true,
			printers: list,
			recommended: (list.find((p) => p.isBTP) ?? list.find((p) => p.default) ?? list[0])?.name ?? '',
			platform: process.platform,
		});
	} catch (e: any) {
		return Response.json({ ok: false, error: e?.message ?? String(e), printers: [] }, { status: 500 });
	}
}

export async function POST(req: Request) {
	let tempDir = '';
	try {
		const body = (await req.json()) as {
			imageDataUrl?: string;
			printerName?: string;
			widthMm?: number;
			heightMm?: number;
			dpi?: number;
			threshold?: number;
			copies?: number;
			dither?: boolean;
			rotate?: number;
			padTopMm?: number;
			padBottomMm?: number;
			dryRun?: boolean;
		};

		if (!body.imageDataUrl || !body.imageDataUrl.startsWith('data:image/')) {
			return Response.json({ ok: false, error: '缺少图片数据 (imageDataUrl)' }, { status: 400 });
		}

		const widthMm = Math.min(Math.max(Number(body.widthMm) || 85.6, 10), 200);
		const heightMm = Math.min(Math.max(Number(body.heightMm) || 54, 10), 300);
		const dpi = Math.min(Math.max(Math.round(Number(body.dpi) || 305), 72), 1200);
		const threshold = Math.min(Math.max(Math.round(Number(body.threshold ?? 150)), 1), 254);
		const copies = Math.min(Math.max(Math.round(Number(body.copies) || 1), 1), 20);
		const padTopMm = Math.min(Math.max(Number(body.padTopMm) || 0, 0), 80);
		const padBottomMm = Math.min(Math.max(Number(body.padBottomMm) || 0, 0), 80);

		if (process.platform !== 'win32') {
			return Response.json({ ok: false, error: '当前系统不支持直接调用 Windows 打印机' }, { status: 501 });
		}

		const base64 = body.imageDataUrl.slice(body.imageDataUrl.indexOf(',') + 1);
		const buffer = Buffer.from(base64, 'base64');
		if (buffer.length < 100) {
			return Response.json({ ok: false, error: '图片数据为空' }, { status: 400 });
		}

		tempDir = await mkdtemp(join(tmpdir(), 'simticket-print-'));
		const imagePath = join(tempDir, 'ticket.png');
		await writeFile(imagePath, buffer);

		const args = [
			'-ImagePath',
			imagePath,
			'-WidthMm',
			String(widthMm),
			'-HeightMm',
			String(heightMm),
			'-Dpi',
			String(dpi),
			'-Threshold',
			String(threshold),
			'-Copies',
			String(copies),
		];
		if (body.printerName) args.push('-PrinterName', body.printerName);
		if (body.dither) args.push('-Dither');
		if (padTopMm > 0) args.push('-PadTopMm', String(padTopMm));
		if (padBottomMm > 0) args.push('-PadBottomMm', String(padBottomMm));
		const rotate = [0, 90, 180, 270].includes(Number(body.rotate)) ? Number(body.rotate) : 0;
		if (rotate) args.push('-Rotate', String(rotate));
		if (body.dryRun) args.push('-DoNotPrint');

		const stdout = await runPs('print-ticket.ps1', args, 120_000);
		const result = parseJsonOutput(stdout);
		if (!result.ok) {
			return Response.json(result, { status: 500 });
		}
		return Response.json(result);
	} catch (e: any) {
		return Response.json({ ok: false, error: e?.message ?? String(e), hint: e?.hint }, { status: 500 });
	} finally {
		if (tempDir) {
			await rm(tempDir, { recursive: true, force: true }).catch(() => {});
		}
	}
}

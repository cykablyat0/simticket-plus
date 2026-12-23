import { writeFile, rm, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runPowerShell } from '@/lib/runPowerShell';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const SCRIPT_DIR = join(process.cwd(), 'scripts');

const parseJsonOutput = (stdout: string): any => {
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
	throw new Error('无法解析 OCR 脚本输出: ' + stdout.slice(0, 300));
};

/**
 * Windows 本地 OCR（Windows.Media.Ocr）。
 * 中国語スクリーンショットの認識精度が Tesseract より高く、完全にローカルで動作する。
 */
export async function POST(req: Request) {
	let tempDir = '';
	try {
		const body = (await req.json()) as { imageDataUrl?: string };
		if (!body.imageDataUrl || !body.imageDataUrl.startsWith('data:image/')) {
			return Response.json({ ok: false, error: '缺少图片数据', fallback: 'tesseract' }, { status: 400 });
		}
		if (process.platform !== 'win32') {
			return Response.json({ ok: false, error: 'Windows OCR 仅在 Windows 上可用', fallback: 'tesseract' }, { status: 200 });
		}

		const base64 = body.imageDataUrl.slice(body.imageDataUrl.indexOf(',') + 1);
		const buffer = Buffer.from(base64, 'base64');
		if (buffer.length < 100) {
			return Response.json({ ok: false, error: '图片数据为空', fallback: 'tesseract' }, { status: 400 });
		}

		tempDir = await mkdtemp(join(tmpdir(), 'simticket-ocr-'));
		const imagePath = join(tempDir, 'input.png');
		await writeFile(imagePath, buffer);

		const { stdout, stderr } = await runPowerShell(join(SCRIPT_DIR, 'ocr-windows.ps1'), ['-ImagePath', imagePath], 60_000);
		if (stderr && stderr.trim()) console.warn('[ocr] stderr:', stderr.trim().slice(0, 300));

		const result = parseJsonOutput(stdout);
		if (!result.ok) {
			return Response.json({ ok: false, error: result.error ?? 'Windows OCR 不可用', fallback: 'tesseract' }, { status: 200 });
		}
		return Response.json(result);
	} catch (e: any) {
		return Response.json({ ok: false, error: e?.message ?? String(e), fallback: 'tesseract' }, { status: 200 });
	} finally {
		if (tempDir) await rm(tempDir, { recursive: true, force: true }).catch(() => {});
	}
}

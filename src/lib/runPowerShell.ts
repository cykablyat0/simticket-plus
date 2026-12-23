import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';

const execFileAsync = promisify(execFile);

export type PowerShellResult = { stdout: string; stderr: string };

const getCandidates = (): string[] => {
	const list: string[] = [];
	if (process.env.SIMTICKET_POWERSHELL) list.push(process.env.SIMTICKET_POWERSHELL);
	const root = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
	list.push(join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'));
	list.push('powershell.exe');
	list.push('pwsh.exe');
	return Array.from(new Set(list));
};

/**
 * 在没有子进程权限（EPERM）、PATH 被裁剪等情况下也能尽量启动 PowerShell。
 * - 优先使用绝对路径的 Windows PowerShell
 * - 逐个尝试 powershell.exe / pwsh.exe
 * - 全部失败时抛出带有可操作提示的错误
 */
export const runPowerShell = async (scriptPath: string, args: string[] = [], timeout = 60_000, maxBuffer = 16 * 1024 * 1024): Promise<PowerShellResult> => {
	let lastError: any = null;
	const errors: string[] = [];

	for (const exe of getCandidates()) {
		try {
			const { stdout, stderr } = await execFileAsync(exe, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, ...args], {
				timeout,
				windowsHide: true,
				maxBuffer,
				encoding: 'utf8',
			});
			return { stdout, stderr };
		} catch (e: any) {
			lastError = e;
			errors.push(`${exe}: ${e?.code ?? ''} ${e?.message ?? e}`);
			// ENOENT: 该可执行文件不存在，换下一个
			// EPERM: 被沙箱/杀软拦截，换 pwsh 再试一次
			if (e?.code === 'ENOENT' || e?.code === 'EPERM' || e?.code === 'EACCES') continue;
			throw e;
		}
	}

	const detail = errors.join(' | ');
	const err: any = new Error(`无法启动 PowerShell（spawn EPERM/ENOENT）。${detail}`);
	err.code = lastError?.code ?? 'EPERM';
	err.hint =
		'请用普通用户终端运行 npm run dev / node server.js（不要用 Windows 服务、计划任务或受限沙箱）；' +
		'把 node.exe 与项目目录加入杀毒软件白名单；' +
		'也可设置环境变量 SIMTICKET_POWERSHELL 指向 powershell.exe 的完整路径。' +
		'若仍失败，可在项目根目录手动运行 scripts/print-ticket.ps1 验证脚本本身。';
	throw err;
};

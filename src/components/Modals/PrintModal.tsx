'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from '../InfrastructureCompo/Modal';
import { useLocale } from '@/utils/hooks/useLocale';
import { API_PREFIX } from '@/utils/api';
import { TicketListItemProperty } from '@/utils/utils';
import { renderTicketToCanvas, rotateCanvas } from '@/utils/renderTicket';
import { CRTicketBackGround } from '../TicketEditors/CRWideTicket/type';
import { JRTicketBackGround } from '../TicketEditors/JRWideTicket/JRWideTicketBgSelector';
import { useHint } from '../InfrastructureCompo/HintProvider';

type PrinterInfo = {
	name: string;
	driver: string;
	port: string;
	status: string;
	isBTP: boolean;
	default: boolean;
};

type PrintSettings = {
	printerName: string;
	preset: string;
	dpi: number;
	threshold: number;
	copies: number;
	dither: boolean;
	blankBackground: boolean;
	blackWhiteTicketNo: boolean;
	/** 纸带宽度 / 可打印宽度（mm）；超过该宽度的长版会自动旋转 90° */
	mediaWidthMm: number;
	autoRotate: boolean;
	frame: boolean;
	padTopMm: number;
	padBottomMm: number;
};

const SETTINGS_KEY = 'simticket.print.settings';

/** 用纸の横幅（BTP-3300E は 110mm ロール / 最大印字幅 104mm） */
const MEDIA_PRINT_WIDTH_MM = 104;

const loadSettings = (): Partial<PrintSettings> => {
	try {
		return JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
	} catch {
		return {};
	}
};

const saveSettings = (settings: PrintSettings) => {
	try {
		localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
	} catch {}
};

interface Props {
	show: boolean;
	ticketInfo: TicketListItemProperty;
	onClose: () => void;
}

export const PrintModal = ({ show, ticketInfo, onClose }: Props) => {
	const { t } = useLocale();
	const hint = useHint();
	const isJR = ticketInfo.companyId === 1;
	const ticketData = ticketInfo.ticketData as any;

	/** この券面样式の標準サイズ（実物の寸法） */
	const natural = useMemo(() => {
		if (isJR) {
			if (ticketData?.is120mm) return { key: 'jr120', width: 120, height: 57.5, label: t('print.preset.jr120') };
			return { key: 'jr', width: 85, height: 57.5, label: t('print.preset.jr') };
		}
		const isMag = [CRTicketBackGround.MagRed, CRTicketBackGround.MagBlue, CRTicketBackGround.MagNoneBackground].includes(ticketData?.background);
		if (isMag) return { key: 'mag', width: 85.6, height: 54, label: t('print.preset.mag') };
		return { key: 'paper', width: 90, height: 60, label: t('print.preset.paper') };
	}, [isJR, ticketData?.is120mm, ticketData?.background, t]);

	const presets = useMemo(() => {
		const others = isJR
			? [
					{ key: 'jr', width: 85, height: 57.5, label: t('print.preset.jr') },
					{ key: 'jr120', width: 120, height: 57.5, label: t('print.preset.jr120') },
			  ]
			: [
					{ key: 'mag', width: 85.6, height: 54, label: t('print.preset.mag') },
					{ key: 'paper', width: 90, height: 60, label: t('print.preset.paper') },
			  ];
		return [{ key: 'natural', width: natural.width, height: natural.height, label: `${t('print.preset.natural')} ${natural.width} × ${natural.height} mm` }, ...others.filter((o) => o.key !== natural.key || o.width !== natural.width)];
	}, [isJR, natural, t]);

	const saved = useRef<Partial<PrintSettings>>({});
	const [printers, setPrinters] = useState<PrinterInfo[]>([]);
	const [printersError, setPrintersError] = useState('');
	const [printerName, setPrinterName] = useState('');
	const [preset, setPreset] = useState('natural');
	const [widthMm, setWidthMm] = useState(natural.width);
	const [heightMm, setHeightMm] = useState(natural.height);
	const [dpi, setDpi] = useState(305);
	const [threshold, setThreshold] = useState(150);
	const [copies, setCopies] = useState(1);
	const [dither, setDither] = useState(false);
	const [blankBackground, setBlankBackground] = useState(true);
	const [blackWhiteTicketNo, setBlackWhiteTicketNo] = useState(true);
	const [mediaWidthMm, setMediaWidthMm] = useState(MEDIA_PRINT_WIDTH_MM);
	const [autoRotate, setAutoRotate] = useState(true);
	const [frame, setFrame] = useState(false);
	const [padTopMm, setPadTopMm] = useState(0);
	const [padBottomMm, setPadBottomMm] = useState(10);
	const [previewUrl, setPreviewUrl] = useState('');
	const [isPrinting, setIsPrinting] = useState(false);
	const [status, setStatus] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);

	useEffect(() => {
		if (!show) return;
		saved.current = loadSettings();
		setPreset('natural');
		setWidthMm(natural.width);
		setHeightMm(natural.height);
		setDpi(saved.current.dpi ?? 305);
		setThreshold(saved.current.threshold ?? 150);
		setCopies(saved.current.copies ?? 1);
		setDither(saved.current.dither ?? false);
		setBlankBackground(saved.current.blankBackground ?? true);
		setBlackWhiteTicketNo(saved.current.blackWhiteTicketNo ?? true);
		setMediaWidthMm(saved.current.mediaWidthMm ?? MEDIA_PRINT_WIDTH_MM);
		setAutoRotate(saved.current.autoRotate ?? true);
		setFrame(saved.current.frame ?? false);
		setPadTopMm(saved.current.padTopMm ?? 0);
		setPadBottomMm(saved.current.padBottomMm ?? 10);
		setStatus(null);
	}, [show, natural.width, natural.height]);

	// プリンタ一覧
	useEffect(() => {
		if (!show) return;
		let cancelled = false;
		setPrintersError('');
		fetch(`${API_PREFIX}/api/print`)
			.then(async (r) => {
				const data = await r.json();
				if (cancelled) return;
				if (!data.ok) {
					const err: any = new Error(data.error || 'failed');
					err.hint = data.hint;
					throw err;
				}
				return data;
			})
			.then((data) => {
				setPrinters(data.printers ?? []);
				const savedName = saved.current.printerName;
				const exists = (data.printers ?? []).some((p: PrinterInfo) => p.name === savedName);
				setPrinterName(exists ? savedName! : data.recommended || data.printers?.[0]?.name || '');
			})
			.catch((e) => {
				if (cancelled) return;
				setPrintersError(`${e?.message ?? e}${e?.hint ? ' — ' + e.hint : ''}`);
			});
		return () => {
			cancelled = true;
		};
	}, [show]);

	const backgroundOverride = useMemo(() => {
		if (!blankBackground) return undefined;
		if (isJR) return JRTicketBackGround.JR_Empty;
		const current = ticketData?.background;
		const isMag = [CRTicketBackGround.MagRed, CRTicketBackGround.MagBlue, CRTicketBackGround.MagNoneBackground].includes(current);
		return isMag ? CRTicketBackGround.MagNoneBackground : CRTicketBackGround.SoftNoneBackground;
	}, [blankBackground, isJR, ticketData?.background]);

	const buildTicketData = useCallback(() => {
		const data = { ...ticketData };
		if (backgroundOverride !== undefined) data.background = backgroundOverride;
		if (!isJR && blackWhiteTicketNo) data.ticketNoBlackWhite = true;
		return data;
	}, [ticketData, backgroundOverride, blackWhiteTicketNo, isJR]);

	// 用紙幅を超える長辺は 90° 回転して印刷する（紙帯の幅は設定で変更可能）
	const rotate = useMemo(() => (autoRotate && widthMm > mediaWidthMm ? 90 : 0), [autoRotate, widthMm, mediaWidthMm]);
	const pageWidthMm = rotate ? heightMm : widthMm;
	const pageHeightMm = rotate ? widthMm : heightMm;
	const mediaOverflow = pageWidthMm > mediaWidthMm + 0.05;

	// プレビュー（実際に印刷される向き）
	useEffect(() => {
		if (!show) return;
		let cancelled = false;
		const timer = setTimeout(async () => {
			try {
				const previewWidth = 720;
				const previewHeight = Math.max(1, Math.round((previewWidth * heightMm) / widthMm));
				const canvas = await renderTicketToCanvas({
					companyId: ticketInfo.companyId,
					ticketTypeId: ticketInfo.ticketTypeId,
					ticketData: buildTicketData(),
					width: previewWidth,
					height: previewHeight,
				});
				const rotated = rotateCanvas(canvas, rotate);
				if (!cancelled) setPreviewUrl(rotated.toDataURL('image/png'));
			} catch {
				if (!cancelled) setPreviewUrl('');
			}
		}, 250);
		return () => {
			cancelled = true;
			clearTimeout(timer);
		};
	}, [show, widthMm, heightMm, rotate, buildTicketData, ticketInfo.companyId, ticketInfo.ticketTypeId]);

	const dots = useMemo(
		() => ({
			w: Math.round((pageWidthMm / 25.4) * dpi),
			h: Math.round(((pageHeightMm + padTopMm + padBottomMm) / 25.4) * dpi),
		}),
		[pageWidthMm, pageHeightMm, padTopMm, padBottomMm, dpi]
	);

	const handlePrint = async () => {
		if (isPrinting) return;
		if (mediaOverflow) {
			setStatus({ kind: 'error', text: t('print.mediaOverflow') });
			return;
		}
		setIsPrinting(true);
		setStatus({ kind: 'info', text: t('print.printing') });
		try {
			const ss = 2; // supersampling
			let targetW = (widthMm / 25.4) * dpi * ss;
			let targetH = (heightMm / 25.4) * dpi * ss;
			const maxPixels = 12_000_000;
			if (targetW * targetH > maxPixels) {
				const k = Math.sqrt(maxPixels / (targetW * targetH));
				targetW *= k;
				targetH *= k;
			}

			const canvas = await renderTicketToCanvas({
				companyId: ticketInfo.companyId,
				ticketTypeId: ticketInfo.ticketTypeId,
				ticketData: buildTicketData(),
				width: targetW,
				height: targetH,
			});
			if (frame) {
				const ctx = canvas.getContext('2d');
				if (ctx) {
					const lineWidth = Math.max(2, Math.round(canvas.width / 340));
					ctx.strokeStyle = '#000000';
					ctx.lineWidth = lineWidth;
					ctx.strokeRect(lineWidth / 2, lineWidth / 2, canvas.width - lineWidth, canvas.height - lineWidth);
				}
			}
			const imageDataUrl = canvas.toDataURL('image/png');

			saveSettings({ printerName, preset, dpi, threshold, copies, dither, blankBackground, blackWhiteTicketNo, mediaWidthMm, autoRotate, frame, padTopMm, padBottomMm });

			const response = await fetch(`${API_PREFIX}/api/print`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					imageDataUrl,
					printerName,
					widthMm: pageWidthMm,
					heightMm: pageHeightMm,
					dpi,
					threshold,
					copies,
					dither,
					rotate,
					padTopMm,
					padBottomMm,
				}),
			});
			const result = await response.json();
			if (!result.ok) throw new Error(`${result.error || 'print failed'}${result.hint ? ' — ' + result.hint : ''}`);
			setStatus({
				kind: 'ok',
				text: `${t('print.success')} — ${pageWidthMm.toFixed(1)} × ${pageHeightMm.toFixed(1)} mm / ${dots.w} × ${dots.h} dots${rotate ? ` / ${t('print.rotated')} 90°` : ''}`,
			});
			hint('top', t('print.success'), 'green', 2500);
		} catch (e: any) {
			setStatus({ kind: 'error', text: `${t('print.failed')}: ${e?.message ?? e}` });
		} finally {
			setIsPrinting(false);
		}
	};

	return (
		<Modal title={t('print.title')} isOpen={show} onClose={onClose} className="print-modal" style={{ minWidth: 'min(920px, 92vw)' }} showOkButton okText={t('print.print')} onOk={handlePrint}>
			<div className="flex flex-col gap-3 p-1 text-[13px]">
				<div className="flex justify-center bg-[#f4f4f4] border border-[#ddd] rounded p-2">
					{previewUrl ? (
						// eslint-disable-next-line @next/next/no-img-element
						<img src={previewUrl} alt="preview" style={{ maxWidth: 680, maxHeight: 420, width: 'auto', height: 'auto' }} />
					) : (
						<div className="text-gray-400 py-10">{t('print.loading')}</div>
					)}
				</div>

				<div className="grid grid-cols-1 md:grid-cols-2 gap-3">
					<label className="flex flex-col gap-1">
						<span className="font-semibold">{t('print.printer')}</span>
						<select value={printerName} onChange={(e) => setPrinterName(e.target.value)} className="menu-input">
							{printers.length === 0 && <option value="">{t('print.noPrinter')}</option>}
							{printers.map((p) => (
								<option key={p.name} value={p.name}>
									{(p.isBTP ? '★ ' : '') + p.name + (p.isBTP ? ` (${t('print.btpDetected')})` : '')}
								</option>
							))}
						</select>
						{printersError && (
							<span className="text-red-500">
								{t('print.localServiceError')}: {printersError}
							</span>
						)}
					</label>

					<label className="flex flex-col gap-1">
						<span className="font-semibold">{t('print.paper')}</span>
						<select
							value={preset}
							onChange={(e) => {
								const key = e.target.value;
								setPreset(key);
								const p = presets.find((x) => x.key === key);
								if (p) {
									setWidthMm(p.width);
									setHeightMm(p.height);
								}
							}}
							className="menu-input"
						>
							{presets.map((p) => (
								<option key={p.key} value={p.key}>
									{p.label}
								</option>
							))}
							<option value="custom">{t('print.preset.custom')}</option>
						</select>
						<div className="flex items-center gap-2 mt-1 flex-wrap">
							<span>{t('print.width')}</span>
							<input
								type="number"
								step="0.1"
								value={widthMm}
								onChange={(e) => {
									setWidthMm(Number(e.target.value));
									setPreset('custom');
								}}
								style={{ width: 78 }}
							/>
							<span>mm ×</span>
							<input
								type="number"
								step="0.1"
								value={heightMm}
								onChange={(e) => {
									setHeightMm(Number(e.target.value));
									setPreset('custom');
								}}
								style={{ width: 78 }}
							/>
							<span>mm</span>
						</div>
						<span className="text-gray-500 text-[12px]">{t('print.mediaWidthHint')}</span>
					</label>

					<label className="flex flex-col gap-1">
						<span className="font-semibold">{t('print.mediaWidth')}</span>
						<div className="flex items-center gap-2">
							<input
								type="number"
								min={10}
								max={300}
								step="0.5"
								value={mediaWidthMm}
								onChange={(e) => setMediaWidthMm(Number(e.target.value))}
								style={{ width: 78 }}
							/>
							<span>mm</span>
						</div>
						<span className="text-gray-500 text-[12px]">{t('print.mediaWidthSettingHint')}</span>
					</label>

					<label className="flex flex-col gap-1">
						<span className="font-semibold">{t('print.dpi')}</span>
						<select value={dpi} onChange={(e) => setDpi(Number(e.target.value))} className="menu-input">
							<option value={203}>203 dpi (BTP-3200E)</option>
							<option value={305}>305 dpi (BTP-3300E)</option>
							<option value={600}>600 dpi</option>
						</select>
						<span className="text-gray-500 text-[12px]">
							{t('print.pageSize')}: {pageWidthMm.toFixed(1)} × {(pageHeightMm + padTopMm + padBottomMm).toFixed(1)} mm / {dots.w} × {dots.h} dots
						</span>
					</label>

					<div className="flex flex-col gap-1">
						<label className="flex items-center gap-2">
							<span>{t('print.copies')}</span>
							<input type="number" min={1} max={20} value={copies} onChange={(e) => setCopies(Number(e.target.value))} style={{ width: 70 }} />
						</label>
						<label className="flex items-center gap-2">
							<span>{t('print.threshold')}</span>
							<input type="range" min={40} max={230} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} />
							<span>{threshold}</span>
						</label>
						<label className="flex items-center gap-2">
							<input type="checkbox" checked={dither} onChange={(e) => setDither(e.target.checked)} />
							<span>{t('print.dither')}</span>
						</label>
					</div>

					<div className="flex flex-col gap-1">
						<span className="font-semibold">{t('print.padding')}</span>
						<div className="flex items-center gap-2">
							<span className="w-[70px]">{t('print.padTop')}</span>
							<input type="number" min={0} max={80} step="1" value={padTopMm} onChange={(e) => setPadTopMm(Number(e.target.value))} style={{ width: 70 }} />
							<span>mm</span>
						</div>
						<div className="flex items-center gap-2">
							<span className="w-[70px]">{t('print.padBottom')}</span>
							<input type="number" min={0} max={80} step="1" value={padBottomMm} onChange={(e) => setPadBottomMm(Number(e.target.value))} style={{ width: 70 }} />
							<span>mm</span>
						</div>
						<span className="text-gray-500 text-[12px]">{`${t('print.totalLength')}: ${(pageHeightMm + padTopMm + padBottomMm).toFixed(1)} mm`}</span>
					</div>

					<label className="flex items-center gap-2">
						<input type="checkbox" checked={blankBackground} onChange={(e) => setBlankBackground(e.target.checked)} />
						<span>{t('print.blankBackground')}</span>
					</label>

					<label className="flex items-center gap-2">
						<input type="checkbox" checked={autoRotate} onChange={(e) => setAutoRotate(e.target.checked)} />
						<span>{t('print.autoRotate')}</span>
					</label>

					<label className="flex items-center gap-2">
						<input type="checkbox" checked={frame} onChange={(e) => setFrame(e.target.checked)} />
						<span>{t('print.frame')}</span>
					</label>

					{!isJR && (
						<label className="flex items-center gap-2">
							<input type="checkbox" checked={blackWhiteTicketNo} onChange={(e) => setBlackWhiteTicketNo(e.target.checked)} />
							<span>{t('print.blackWhiteTicketNo')}</span>
						</label>
					)}
				</div>

				{rotate !== 0 && <div className="text-[12px] text-blue-700">{t('print.rotateHint')}</div>}
				{mediaOverflow && <div className="text-[12px] text-red-600">{t('print.mediaOverflow')}</div>}
				<div className="text-[12px] text-gray-500">{t('print.hint')}</div>
				{status && <div className={status.kind === 'error' ? 'text-red-600' : status.kind === 'ok' ? 'text-green-700' : 'text-gray-700'}>{status.text}</div>}
			</div>
		</Modal>
	);
};

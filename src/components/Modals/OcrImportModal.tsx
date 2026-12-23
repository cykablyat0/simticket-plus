'use client';

import { useEffect, useRef, useState } from 'react';
import { Modal } from '../InfrastructureCompo/Modal';
import { useLocale } from '@/utils/hooks/useLocale';
import { API_PREFIX } from '@/utils/api';
import { OcrFieldKey, OcrParseResult, OcrParsedField } from '@/utils/ocrParse';
import { parseTicketDocumentText } from '@/utils/invoiceParse';
import { loadPdfForImport } from '@/utils/pdfImport';
import { recognizeWithPaddle } from '@/utils/paddleOcr';

type Props = {
	show: boolean;
	onClose: () => void;
	onApply: (result: OcrParseResult) => void;
};

type TesseractWorker = {
	recognize: (image: any) => Promise<{ data: { text: string } }>;
	terminate: () => Promise<unknown>;
};

let workerPromise: Promise<TesseractWorker> | null = null;
let currentProgressHandler: ((progress: number, status: string) => void) | null = null;

const getWorker = async (): Promise<TesseractWorker> => {
	if (!workerPromise) {
		workerPromise = (async () => {
			const { createWorker } = await import('tesseract.js');
			const worker = await createWorker('chi_sim', 1, {
				workerPath: `${API_PREFIX}/ocr/worker.min.js`,
				corePath: `${API_PREFIX}/ocr/core`,
				langPath: `${API_PREFIX}/ocr/lang`,
				logger: (m: any) => {
					currentProgressHandler?.(Number(m.progress) || 0, String(m.status ?? ''));
				},
			});
			return worker as unknown as TesseractWorker;
		})();
		workerPromise.catch(() => {
			workerPromise = null;
		});
	}
	return workerPromise;
};

const FIELD_LABELS: Record<string, string> = {
	station1: '出发站',
	station2: '到达站',
	routeIdentifier: '车次',
	date: '乘车日期',
	time: '发车时间',
	carriage: '车厢',
	seat1: '座位号',
	seat2: '座位字母',
	seat3: '铺位',
	seatClass: '席别',
	price: '票价',
	passenger: '乘车人',
	idNumber: '证件号',
	ticketNo: '票号',
	serialCode: '车票标识码',
	seatStatus: '座位状态',
	info1: '信息1',
	info3: '信息3',
};

const PERSONAL_KEYS: OcrFieldKey[] = ['passenger', 'idNumber'];

const preprocessImage = (file: File): Promise<HTMLCanvasElement> =>
	new Promise((resolve, reject) => {
		const img = new Image();
		const url = URL.createObjectURL(file);
		img.onload = () => {
			try {
				const targetWidth = Math.min(2600, Math.max(1400, img.width));
				const scale = targetWidth / img.width;
				const canvas = document.createElement('canvas');
				canvas.width = Math.round(img.width * scale);
				canvas.height = Math.round(img.height * scale);
				const ctx = canvas.getContext('2d')!;
				ctx.fillStyle = '#ffffff';
				ctx.fillRect(0, 0, canvas.width, canvas.height);
				ctx.imageSmoothingEnabled = true;
				ctx.imageSmoothingQuality = 'high';
				ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
				resolve(canvas);
			} catch (e) {
				reject(e);
			} finally {
				URL.revokeObjectURL(url);
			}
		};
		img.onerror = (e) => {
			URL.revokeObjectURL(url);
			reject(e);
		};
		img.src = url;
	});

export const OcrImportModal = ({ show, onClose, onApply }: Props) => {
	const { t } = useLocale();
	const fileInputRef = useRef<HTMLInputElement>(null);
	const [imageUrl, setImageUrl] = useState('');
	const [progress, setProgress] = useState(0);
	const [statusText, setStatusText] = useState('');
	const [isBusy, setIsBusy] = useState(false);
	const [error, setError] = useState('');
	const [result, setResult] = useState<OcrParseResult | null>(null);
	const [engine, setEngine] = useState('');
	const [editedFields, setEditedFields] = useState<OcrParsedField[]>([]);
	const [mode, setMode] = useState<'fast' | 'paddle' | 'file' | 'ai'>('fast');
	const [vlm, setVlm] = useState({ provider: 'ollama', baseUrl: 'http://127.0.0.1:11434', model: '', apiKey: '' });
	const [showRaw, setShowRaw] = useState(false);
	const [readPersonal, setReadPersonal] = useState(false);
	const [fillPersonal, setFillPersonal] = useState(false);

	useEffect(() => {
		if (!show) {
			setImageUrl('');
			setResult(null);
			setError('');
			setProgress(0);
			setStatusText('');
			setIsBusy(false);
			setShowRaw(false);
			return;
		}
		try {
			const saved = JSON.parse(localStorage.getItem('simticket.ocr.settings') || '{}');
			if (saved.mode === 'ai' || saved.mode === 'paddle' || saved.mode === 'file' || saved.mode === 'fast') setMode(saved.mode);
			else setMode(/Windows/i.test(navigator.userAgent) ? 'fast' : 'paddle');
			if (saved.vlm) setVlm((v) => ({ ...v, ...saved.vlm }));
			setReadPersonal(saved.readPersonal === true);
			setFillPersonal(saved.fillPersonal === true);
		} catch {}
	}, [show]);

	useEffect(() => {
		if (!show) return;
		try {
			localStorage.setItem('simticket.ocr.settings', JSON.stringify({ mode, vlm, readPersonal, fillPersonal }));
		} catch {}
	}, [mode, vlm, readPersonal, fillPersonal, show]);

	const handleFile = async (file: File) => {
		const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
		// 选择 PDF 时自动切到「文件识别」模式
		const effectiveMode = isPdf ? 'file' : mode;
		if (isPdf && mode !== 'file') setMode('file');
		if (!isPdf && !file.type.startsWith('image/')) {
			setError(t('ocr.notImage'));
			return;
		}
		setError('');
		setResult(null);
		setIsBusy(true);
		setProgress(0);
		setStatusText(t('ocr.preparing'));
		setEngine('');
		if (!isPdf) setImageUrl(URL.createObjectURL(file));
		try {
			let canvas: HTMLCanvasElement | null = null;
			let pdfTextUnparsed = false;
			if (isPdf) {
				// PDF：电子发票自带文本层，直接解析；扫描件没有文本层则渲染成图片走 OCR
				setImageUrl('');
				const pdf = await loadPdfForImport(file);
				if (pdf.previewUrl) setImageUrl(pdf.previewUrl);
				if (pdf.hasText) {
					const parsed = parseTicketDocumentText(pdf.text, pdf.lines, pdf.width);
					if (parsed.fields.length >= 3) {
						setResult(parsed);
						setEngine('PDF 文本层');
						return;
					}
					// 有文本层但内容不是车票/发票格式，或字段太少：保留预览并改用 OCR 尝试
					pdfTextUnparsed = true;
				}
				if (!pdf.canvas) throw new Error('PDF 渲染失败');
				canvas = pdf.canvas;
				setStatusText(pdfTextUnparsed ? t('ocr.pdfTextUnparsed') : t('ocr.pdfScanned'));
			} else {
				canvas = await preprocessImage(file);
			}
			const dataUrl = canvas.toDataURL('image/png');

			// 0) 本地/在线 VLM（手写、单据照片、版式差异大的图片）
			if (effectiveMode === 'ai' && !vlm.model) {
				setError(t('ocr.aiNoModel'));
			}
			if (effectiveMode === 'ai' && vlm.model) {
				setStatusText(t('ocr.aiRunning'));
				try {
					const response = await fetch(`${API_PREFIX}/api/ocr/vlm`, {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ imageDataUrl: dataUrl, ...vlm }),
					});
					const data = await response.json().catch(() => null);
					if (data?.ok) {
						const fields: OcrParsedField[] = Object.entries(data.fields ?? {})
							.filter(([, v]) => String(v ?? '') !== '')
							.map(([key, value]) => ({ key: key as OcrFieldKey, value: String(value), confidence: 0.9 }));
						const parsed: OcrParseResult = {
							fields,
							warnings: [],
							rawText: JSON.stringify(data.fields ?? {}, null, 2),
							normalizedText: '',
							purchaseMethods: data.purchaseMethod ? [String(data.purchaseMethod)] : undefined,
						};
						setResult(parsed);
						setEngine(`AI · ${data.model ?? vlm.model}`);
						if (fields.length === 0) setError(t('ocr.noResult'));
						return;
					}
					setError(`${t('ocr.aiFailed')}: ${data?.error ?? ''} ${t('ocr.aiFallback')}`);
				} catch (e: any) {
					setError(`${t('ocr.aiFailed')}: ${e?.message ?? e} ${t('ocr.aiFallback')}`);
				}
			}

			// 0.5) ブラウザ内 PaddleOCR（全 OS・スマホ対応、高精度）
			if (effectiveMode === 'paddle' || (effectiveMode === 'file' && !/Windows/i.test(navigator.userAgent))) {
				setStatusText(t('ocr.paddleLoading'));
				try {
					const { text, lines } = await recognizeWithPaddle(canvas);
					const parsed = parseTicketDocumentText(text, lines, canvas.width);
					setResult(parsed);
					setEngine('PaddleOCR');
					if (parsed.fields.length === 0) setError(t('ocr.noResult'));
					return;
				} catch (e: any) {
					setError(`${t('ocr.paddleFailed')}: ${e?.message ?? e} ${t('ocr.paddleFallback')}`);
				}
			}

			// 1) Windows 本地 OCR（本机服务）——中文截图精度最高
			try {
				const response = await fetch(`${API_PREFIX}/api/ocr`, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ imageDataUrl: dataUrl }),
				});
				const data = await response.json();
				if (data.ok && data.text) {
					const parsed = parseTicketDocumentText(data.text, data.lines, data.width);
					setResult(parsed);
					setEngine(data.engine === 'windows-ocr' ? 'Windows OCR' : String(data.engine ?? 'local'));
					if (parsed.fields.length === 0) setError(t('ocr.noResult'));
					return;
				}
			} catch {
				// 本地服务不可用时继续用 Tesseract
			}

			// 2) 浏览器内 Tesseract.js
			currentProgressHandler = (p, status) => {
				setProgress(p);
				if (status === 'recognizing text') setStatusText(t('ocr.recognizing'));
				else setStatusText(status);
			};
			const worker = await getWorker();
			const { data } = await worker.recognize(canvas);
			const parsed = parseTicketDocumentText(data.text);
			setResult(parsed);
			setEngine('Tesseract.js');
			if (parsed.fields.length === 0) setError(t('ocr.noResult'));
		} catch (e: any) {
			setError(String(e?.message ?? e));
		} finally {
			currentProgressHandler = null;
			setIsBusy(false);
			setProgress(1);
		}
	};

	const handlePaste = async (e: React.ClipboardEvent) => {
		const item = [...e.clipboardData.items].find((i) => i.type.startsWith('image/'));
		if (item) {
			const file = item.getAsFile();
			if (file) await handleFile(file);
		}
	};

	useEffect(() => {
		const list = result ? result.fields.map((f) => ({ ...f })) : [];
		setEditedFields(readPersonal ? list : list.filter((f) => !PERSONAL_KEYS.includes(f.key)));
	}, [result, readPersonal]);

	/** 未允许读取个人信息时，把识别原文里的姓名、证件号也遮盖掉 */
	const redactPersonal = (text: string): string => {
		if (readPersonal || !result) return text;
		let out = text.replace(/\d{6,14}\*{2,12}\d{3,4}[\dXx]?/g, '***').replace(/(?<!\d)\d{17}[\dXx](?!\d)/g, '***');
		for (const f of result.fields) {
			if (!PERSONAL_KEYS.includes(f.key) || !f.value || f.value.length < 2) continue;
			if (f.key === 'idNumber') {
				out = out.split(f.value).join('***');
			} else {
				// OCR 原文可能把姓名拆成「贾 桐 骄」
				const pattern = [...f.value].map((ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*');
				out = out.replace(new RegExp(pattern, 'g'), '***');
			}
		}
		return out;
	};

	const groupedFields = (fields: OcrParsedField[]) => fields.filter((f) => f.key !== 'serialCode');

	return (
		<Modal title={t('ocr.title')} isOpen={show} onClose={onClose} style={{ minWidth: 'min(760px, 94vw)' }} showOkButton={editedFields.length > 0} okText={t('ocr.apply')} onOk={() => { if (!result) return; const fields = editedFields.filter((f) => !PERSONAL_KEYS.includes(f.key) || (readPersonal && fillPersonal)); onApply({ ...result, fields }); }}>
			<div className="flex flex-col gap-3 text-[13px] p-1" onPaste={handlePaste}>
				<div className="flex items-center gap-4 flex-wrap border-b border-[#eee] pb-2">
					<label className="flex items-center gap-1">
						<input type="radio" checked={mode === 'fast'} onChange={() => setMode('fast')} />
						<span>{t('ocr.modeOcr')}</span>
					</label>
					<label className="flex items-center gap-1">
						<input type="radio" checked={mode === 'paddle'} onChange={() => setMode('paddle')} />
						<span>{t('ocr.modePaddle')}</span>
					</label>
					<label className="flex items-center gap-1">
						<input type="radio" checked={mode === 'file'} onChange={() => setMode('file')} />
						<span>{t('ocr.modeFile')}</span>
					</label>
					<label className="flex items-center gap-1">
						<input type="radio" checked={mode === 'ai'} onChange={() => setMode('ai')} />
						<span>{t('ocr.modeAi')}</span>
					</label>
					<span className="text-[12px] text-gray-500">
						{mode === 'fast'
							? t('ocr.modeOcrHint')
							: mode === 'paddle'
								? t('ocr.modePaddleHint')
								: mode === 'file'
									? t('ocr.modeFileHint')
									: t('ocr.modeAiHint')}
					</span>
				</div>

				<div className="flex items-center gap-x-4 gap-y-1 flex-wrap border-b border-[#eee] pb-2 text-[12px]">
					<label className="flex items-center gap-1">
						<input type="checkbox" checked={readPersonal} onChange={(e) => setReadPersonal(e.target.checked)} />
						<span>{t('ocr.readPersonal')}</span>
					</label>
					<label className={`flex items-center gap-1 ${readPersonal ? '' : 'opacity-50'}`}>
						<input type="checkbox" checked={fillPersonal} disabled={!readPersonal} onChange={(e) => setFillPersonal(e.target.checked)} />
						<span>{t('ocr.fillPersonal')}</span>
					</label>
					<span className="text-gray-400">{t('ocr.personalHint')}</span>
				</div>

				{mode === 'ai' && (
					<details className="border border-[#ddd] rounded p-2" open={!vlm.model}>
						<summary className="cursor-pointer font-semibold">{t('ocr.aiSettings')}</summary>
						<div className="grid grid-cols-1 md:grid-cols-2 gap-2 mt-2">
							<label className="flex flex-col gap-1">
								<span>{t('ocr.aiProvider')}</span>
								<select
									className="menu-input"
									value={vlm.provider}
									onChange={(e) => {
										const provider = e.target.value;
										setVlm((v) => ({
											...v,
											provider,
											baseUrl: provider === 'ollama' ? 'http://127.0.0.1:11434' : 'https://api.openai.com/v1',
										}));
									}}
								>
									<option value="ollama">Ollama（本地）</option>
									<option value="openai">OpenAI 兼容 API（在线/局域网）</option>
								</select>
							</label>
							<label className="flex flex-col gap-1">
								<span>{t('ocr.aiModel')}</span>
								<input className="menu-input" list="vlm-model-list" value={vlm.model} placeholder="qwen2.5vl:7b" onChange={(e) => setVlm((v) => ({ ...v, model: e.target.value }))} />
								<datalist id="vlm-model-list">
									<option value="qwen2.5vl:3b" />
									<option value="qwen2.5vl:7b" />
									<option value="qwen3-vl:8b" />
									<option value="minicpm-v:8b" />
									<option value="gemma3:4b" />
								</datalist>
							</label>
							<label className="flex flex-col gap-1 md:col-span-2">
								<span>{t('ocr.aiBaseUrl')}</span>
								<input className="menu-input" value={vlm.baseUrl} onChange={(e) => setVlm((v) => ({ ...v, baseUrl: e.target.value }))} />
							</label>
							{vlm.provider === 'openai' && (
								<label className="flex flex-col gap-1 md:col-span-2">
									<span>{t('ocr.aiApiKey')}</span>
									<input className="menu-input" type="password" value={vlm.apiKey} onChange={(e) => setVlm((v) => ({ ...v, apiKey: e.target.value }))} />
								</label>
							)}
						</div>
						<pre className="text-[11px] text-gray-500 whitespace-pre-wrap mt-2 leading-5">{t('ocr.aiRecommend')}</pre>
					</details>
				)}

				<div
					className="border-2 border-dashed border-[#bbb] rounded p-3 text-center text-gray-500"
					onDragOver={(e) => e.preventDefault()}
					onDrop={async (e) => {
						e.preventDefault();
						const file = e.dataTransfer.files?.[0];
						if (file) await handleFile(file);
					}}
				>
					<div>{t('ocr.dropHint')}</div>
					<button className="mt-2 primary" onClick={() => fileInputRef.current?.click()}>
						{t('ocr.choose')}
					</button>
					<input
						ref={fileInputRef}
						type="file"
						accept="image/*,application/pdf,.pdf"
						className="hidden"
						style={{ display: 'none' }}
						onChange={async (e) => {
							const file = e.target.files?.[0];
							if (file) await handleFile(file);
						}}
					/>
					<div className="text-[12px] mt-1">{t('ocr.pasteHint')}</div>
				</div>

				{imageUrl && (
					<div className="flex justify-center bg-[#f6f6f6] border border-[#ddd] rounded p-2">
						{/* eslint-disable-next-line @next/next/no-img-element */}
						<img src={imageUrl} alt="预览" style={{ maxHeight: 260, maxWidth: '100%' }} />
					</div>
				)}

				{isBusy && (
					<div className="flex flex-col gap-1">
						<div className="text-gray-600">{statusText || t('ocr.recognizing')}</div>
						<div className="w-full h-2 bg-[#eee] rounded overflow-hidden">
							<div className="h-full bg-[#2b7fff]" style={{ width: `${Math.round(progress * 100)}%` }} />
						</div>
					</div>
				)}

				{error && <div className="text-red-600">{error}</div>}

				{result && result.fields.length > 0 && (
					<div className="flex flex-col gap-2">
						<div className="font-semibold">
							{t('ocr.result')} {engine && <span className="text-gray-400 text-[12px] font-normal">({engine})</span>}
						</div>
						<div className="grid grid-cols-2 md:grid-cols-3 gap-1">
							{groupedFields(editedFields).map((f) => {
								const idx = editedFields.indexOf(f);
								return (
									<div key={f.key + idx} className="flex items-center justify-between border-b border-[#eee] py-1 pr-2 gap-2">
										<span className="text-gray-500 w-[72px] shrink-0">{FIELD_LABELS[f.key] ?? f.key}</span>
										<input
											className="font-medium w-full"
											value={f.value}
											onChange={(e) => {
												const value = e.target.value;
												setEditedFields((prev) => prev.map((item, i) => (i === idx ? { ...item, value } : item)));
											}}
										/>
									</div>
								);
							})}
						</div>
						{result.warnings.length > 0 && <div className="text-[12px] text-amber-700">{result.warnings.join(' / ')}</div>}
						<button className="text-[12px] text-blue-700 self-start" onClick={() => setShowRaw(!showRaw)}>
							{showRaw ? t('ocr.hideText') : t('ocr.showText')}
						</button>
						{showRaw && <textarea readOnly value={redactPersonal(result.rawText)} className="w-full h-[140px] text-[12px]" />}
					</div>
				)}

				<div className="text-[12px] text-gray-400">{t('ocr.disclaimer')}</div>
			</div>
		</Modal>
	);
};

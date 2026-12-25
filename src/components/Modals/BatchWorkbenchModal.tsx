'use client';

import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppContext } from '@/app/app';
import CRWideTicket from '@/components/TicketEditors/CRWideTicket';
import { HintProvider } from '@/components/InfrastructureCompo/HintProvider';
import { Modal } from '../InfrastructureCompo/Modal';
import { TicketListItemProperty } from '@/utils/utils';
import { getTicketStandardSize, renderTicketToCanvas } from '@/utils/renderTicket';
import { PrintOptions, PrinterInfo, fetchPrinters, loadPrintSettings, printTicket } from '@/utils/printService';
import { parseTicketDocumentText } from '@/utils/invoiceParse';
import { OcrParseResult, guessPurchaseMethods, ocrFieldsToDrawParameters } from '@/utils/ocrParse';
import { extractPdfTextViaServer, loadPdfForImport } from '@/utils/pdfImport';
import { pinyin } from 'pinyin-pro';
import { buildSerialCode, getAccountingDate, learnTmisFromInvoice, lookupTmisCode } from '@/utils/tmis';
import { API_PREFIX } from '@/utils/api';
import { sleepingCarSeatType } from '@/components/TicketEditors/CRWideTicket/value';
import { fetchTrainGate, pickGateLabel } from '@/utils/trainGate';
import { normalizeRailwayPrice } from '@/utils/railwayPrice';

const toEnglish = (name: string) => {
	if (!name) return '';
	if (['香港西九龍', '香港西九龙'].includes(name)) return 'HKWestKowloon';
	const py = pinyin(name, { toneType: 'none', type: 'array' }).join('');
	return py.substring(0, 1).toUpperCase() + py.substring(1);
};

const isPdfFile = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

const imageFileToDataUrl = (file: File): Promise<string> =>
	new Promise((resolve, reject) => {
		const img = new Image();
		const url = URL.createObjectURL(file);
		img.onload = () => {
			try {
				const maxW = 1900;
				const scale = Math.min(1, maxW / img.width);
				const canvas = document.createElement('canvas');
				canvas.width = Math.round(img.width * scale);
				canvas.height = Math.round(img.height * scale);
				const ctx = canvas.getContext('2d')!;
				ctx.fillStyle = '#fff';
				ctx.fillRect(0, 0, canvas.width, canvas.height);
				ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
				resolve(canvas.toDataURL('image/png'));
			} catch (e) {
				reject(e);
			} finally {
				URL.revokeObjectURL(url);
			}
		};
		img.onerror = () => {
			URL.revokeObjectURL(url);
			reject(new Error('图片无法读取'));
		};
		img.src = url;
	});

const TicketThumb = ({ item, width, onClick }: { item: TicketListItemProperty; width: number; onClick?: () => void }) => {
	const [url, setUrl] = useState('');
	useEffect(() => {
		let alive = true;
		setUrl('');
		(async () => {
			try {
				const std = getTicketStandardSize(item.companyId, item.ticketData as any);
				const h = Math.max(20, Math.round((width * std.height) / std.width));
				const canvas = await renderTicketToCanvas({
					companyId: item.companyId,
					ticketTypeId: item.ticketTypeId,
					ticketData: item.ticketData as any,
					width,
					height: h,
				});
				if (alive) setUrl(canvas.toDataURL('image/png'));
			} catch {
				// 预览失败不影响列表
			}
		})();
		return () => {
			alive = false;
		};
	}, [item, width]);
	return url ? (
		<img src={url} alt="票面预览" style={{ width, cursor: onClick ? 'pointer' : 'default', border: '1px solid #d9e0ea', borderRadius: 4 }} onClick={onClick} />
	) : (
		<div style={{ width, height: Math.round(width * 0.65) }} className="flex items-center justify-center bg-gray-100 text-[11px] text-gray-400 rounded border border-[#d9e0ea]">
			预览渲染中…
		</div>
	);
};

/** 批量列表内嵌的紧凑编辑框（票面主要信息直接修改） */
const InlineField = ({
	label,
	value,
	onChange,
	width = 70,
	placeholder,
	onBlur,
}: {
	label: string;
	value: any;
	onChange: (v: string) => void;
	width?: number;
	placeholder?: string;
	onBlur?: () => void;
}) => (
	<label className="flex flex-col text-[11px] text-gray-500 gap-[1px]">
		{label}
		<input
			className="menu-input"
			style={{ width, padding: '2px 4px', height: 26 }}
			value={value ?? ''}
			placeholder={placeholder}
			onChange={(e) => onChange(e.target.value)}
			onBlur={onBlur}
		/>
	</label>
);

/**
 * 用主界面的 CR 2010 编辑器（CRWideTicket）来编辑列表中的某一票：
 * 它渲染的是与主界面完全相同的全部编辑选项 + 实时票面预览。
 * 用一个独立的 AppContext/HintProvider 包住，编辑内容通过 onDraft 回写，不影响主编辑器。
 */
const FullTicketEditor = ({ initialData, ticketTypeId, onDraft }: { initialData: any; ticketTypeId: number; onDraft: (data: any) => void }) => {
	const [initial] = useState(() => structuredClone(initialData));
	const value = useMemo(
		() => ({
			editingTicketData: initial,
			setEditingTicketData: (data: any) => {
				if (data) onDraft(structuredClone(data));
			},
			copyEditingTicketDataToDrawParameters: true,
			setCopyEditingTicketDataToDrawParameters: () => {},
			selectedCompanyId: 0,
			selectedTicketId: ticketTypeId,
			setSelectedCompanyId: () => {},
			setSelectedTicketId: () => {},
			ticketListItems: [],
			setTicketListItems: () => {},
		}),
		[initial, onDraft, ticketTypeId]
	);
	return (
		<AppContext.Provider value={value}>
			<HintProvider>
				<CRWideTicket />
			</HintProvider>
		</AppContext.Provider>
	);
};

interface Props {
	show: boolean;
	onClose: () => void;
}

const BULK_KEYS = ['station1', 'station2', 'routeIdentifier', 'date', 'seatClass', 'price'] as const;
type BulkKey = (typeof BULK_KEYS)[number];
const BULK_LABELS: Record<BulkKey, string> = {
	station1: '出发站',
	station2: '到达站',
	routeIdentifier: '车次',
	date: '乘车日期',
	seatClass: '席别',
	price: '票价',
};

export const BatchWorkbenchModal = ({ show, onClose }: Props) => {
	const { ticketListItems, setTicketListItems, selectedCompanyId, selectedTicketId, editingTicketData } = useContext(AppContext) as {
		ticketListItems: TicketListItemProperty[];
		setTicketListItems: React.Dispatch<React.SetStateAction<TicketListItemProperty[]>>;
		selectedCompanyId: number;
		selectedTicketId: number;
		editingTicketData: any;
	};

	const uploadRef = useRef<HTMLInputElement>(null);
	const [selected, setSelected] = useState<Record<string, boolean>>({});
	const [unify, setUnify] = useState<Record<string, boolean>>({});
	const [onlySelected, setOnlySelected] = useState(false);
	const [previewId, setPreviewId] = useState<string | null>(null);
	const [fullEditId, setFullEditId] = useState<string | null>(null);
	const draftRef = useRef<any>(null);
	const handleDraft = useCallback((data: any) => {
		draftRef.current = data;
	}, []);
	const [busy, setBusy] = useState(false);
	const [printing, setPrinting] = useState(false);
	const [status, setStatus] = useState('');
	const [log, setLog] = useState<string[]>([]);
	const [newCount, setNewCount] = useState('1');
	const [autoGate, setAutoGate] = useState(true);
	const [gateStatus, setGateStatus] = useState<Record<string, string>>({});
	const [bulk, setBulk] = useState<Record<BulkKey, string>>({ station1: '', station2: '', routeIdentifier: '', date: '', seatClass: '', price: '' });

	// 统一打印格式
	const [printers, setPrinters] = useState<PrinterInfo[]>([]);
	const [printerName, setPrinterName] = useState('');
	const [dpi, setDpi] = useState('305');
	const [mediaWidth, setMediaWidth] = useState('104');
	const [threshold, setThreshold] = useState('150');
	const [copies, setCopies] = useState('1');
	const [blankBg, setBlankBg] = useState(true);
	const [bwNo, setBwNo] = useState(true);
	const [autoRot, setAutoRot] = useState(true);
	const [frame, setFrame] = useState(false);
	const [padTop, setPadTop] = useState('0');
	const [padBottom, setPadBottom] = useState('10');

	useEffect(() => {
		if (!show) return;
		setSelected((prev) => {
			const next: Record<string, boolean> = {};
			for (const it of ticketListItems) next[it.id] = prev[it.id] ?? true;
			return next;
		});
		setUnify((prev) => {
			const next: Record<string, boolean> = {};
			for (const it of ticketListItems) next[it.id] = prev[it.id] ?? true;
			return next;
		});
		const saved = loadPrintSettings();
		if (typeof saved.dpi === 'number') setDpi(String(saved.dpi));
		if (typeof saved.mediaWidthMm === 'number') setMediaWidth(String(saved.mediaWidthMm));
		if (typeof saved.threshold === 'number') setThreshold(String(saved.threshold));
		if (typeof saved.copies === 'number') setCopies(String(saved.copies));
		if (typeof saved.blankBackground === 'boolean') setBlankBg(saved.blankBackground);
		if (typeof saved.blackWhiteTicketNo === 'boolean') setBwNo(saved.blackWhiteTicketNo);
		if (typeof saved.autoRotate === 'boolean') setAutoRot(saved.autoRotate);
		if (typeof saved.frame === 'boolean') setFrame(saved.frame);
		if (typeof saved.padTopMm === 'number') setPadTop(String(saved.padTopMm));
		if (typeof saved.padBottomMm === 'number') setPadBottom(String(saved.padBottomMm));
		if (saved.printerName) setPrinterName(saved.printerName);
		fetchPrinters()
			.then((r) => {
				setPrinters(r.printers);
				setPrinterName((prev) => prev || r.recommended || '');
			})
			.catch(() => setPrinters([]));
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [show]);

	const fullEditItem = ticketListItems.find((it) => it.id === fullEditId) ?? null;
	const openFullEdit = (it: TicketListItemProperty) => {
		if (it.companyId !== 0 || (it.ticketTypeId !== 4 && it.ticketTypeId !== 5)) {
			setStatus('「全部信息编辑」目前只支持 CR 计算机客票（2010 / 2027）票面');
			return;
		}
		draftRef.current = structuredClone(it.ticketData);
		setFullEditId(it.id);
	};
	const saveFullEdit = () => {
		if (!fullEditId) return;
		const data = draftRef.current;
		if (data) {
			setTicketListItems((prev) => prev.map((it) => (it.id === fullEditId ? { ...it, ticketData: structuredClone(data) } : it)));
			setStatus(`已保存「${data.station1 ?? ''} → ${data.station2 ?? ''} ${data.routeIdentifier ?? ''}」的全部信息修改`);
		}
		draftRef.current = null;
		setFullEditId(null);
	};
	const closeFullEdit = () => {
		draftRef.current = null;
		setFullEditId(null);
	};
	const deleteTicket = (id: string) => {
		const it = ticketListItems.find((x) => x.id === id);
		if (!it) return;
		const d = it.ticketData as any;
		if (!window.confirm(`删除这张票？\n${d?.station1 ?? ''} → ${d?.station2 ?? ''} ${d?.routeIdentifier ?? ''}`)) return;
		setTicketListItems((prev) => prev.filter((x) => x.id !== id));
		setSelected((prev) => {
			const next = { ...prev };
			delete next[id];
			return next;
		});
		setUnify((prev) => {
			const next = { ...prev };
			delete next[id];
			return next;
		});
		if (previewId === id) setPreviewId(null);
		setStatus('已删除 1 张票面');
	};
	const deleteSelectedTickets = () => {
		if (chosen.length === 0) {
			setStatus('没有选中的票面可删除');
			return;
		}
		if (!window.confirm(`删除选中的 ${chosen.length} 张票面？此操作不可恢复。`)) return;
		const ids = new Set(chosen.map((it) => it.id));
		setTicketListItems((prev) => prev.filter((it) => !ids.has(it.id)));
		setSelected((prev) => {
			const next = { ...prev };
			ids.forEach((id) => delete next[id]);
			return next;
		});
		setUnify((prev) => {
			const next = { ...prev };
			ids.forEach((id) => delete next[id]);
			return next;
		});
		if (previewId && ids.has(previewId)) setPreviewId(null);
		setFullEditId(null);
		setStatus(`已删除 ${ids.size} 张票面`);
	};

	const isSel = (id: string) => selected[id] !== false;
	const isUni = (id: string) => unify[id] !== false;
	const updateTicketField = (id: string, patch: Record<string, any>) => {
		setTicketListItems((prev) =>
			prev.map((it) => (it.id === id ? { ...it, ticketData: { ...(it.ticketData as any), ...patch } } : it))
		);
	};
	/** 批量列表行内直接改主信息；站名同时更新英文拼写 */
	const updateTicketBasics = (id: string, key: string, value: string) => {
		const patch: Record<string, any> = { [key]: value };
		if (key === 'station1') patch.station1en = toEnglish(value);
		if (key === 'station2') patch.station2en = toEnglish(value);
		updateTicketField(id, patch);
	};
	const chosen = ticketListItems.filter((it) => isSel(it.id));
	const shown = onlySelected ? chosen : ticketListItems;
	const previewItem = ticketListItems.find((it) => it.id === previewId) ?? null;

	const postOcr = async (imageDataUrl: string) => {
		const res = await fetch(`${API_PREFIX}/api/ocr`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ imageDataUrl }),
		});
		const j = await res.json().catch(() => null);
		if (!j?.ok || !j?.text) throw new Error(j?.error || '本地快速 OCR 未返回文字（请确认 Windows OCR 可用）');
		return j as { text: string; lines?: any[]; width?: number };
	};

	const buildTicketFromParsed = async (parsed: OcrParseResult): Promise<TicketListItemProperty> => {
		const base = structuredClone(editingTicketData ?? {}) as any;
		const fields = ocrFieldsToDrawParameters(parsed.fields) as any;
		const map: Record<string, string> = {};
		for (const f of parsed.fields) map[f.key] = f.value;
		if (fields.station1) fields.station1en = toEnglish(fields.station1);
		if (fields.station2) fields.station2en = toEnglish(fields.station2);
		// 铁路电子发票没有购票方式 → 清空票种/售票方式（模板默认带「学」「网」，不能保留）
		if (parsed.isInvoice) fields.purchaseMethod = [];
		else {
			const methods = parsed.purchaseMethods && parsed.purchaseMethods.length > 0 ? parsed.purchaseMethods : guessPurchaseMethods(parsed.rawText);
			if (methods.length > 0) fields.purchaseMethod = methods;
		}
		// 发售站（购票处）默认 = 票面发站，不沿用模板里旧的购票处
		if (fields.station1) fields.soldplace = fields.station1;
		// 检票口不沿用模板旧值：等自动查询写入；查不到保持空并标记「未识别到检票口」
		fields.turnstile = '';
		// 没有车厢号（无座/不对号票）→ noCarriage=true，避免票面只印一个孤立的「车」字；有 04 车 就正常显示「04车」
		fields.noCarriage = !(fields.carriage && String(fields.carriage).trim() !== '');
		// 座票不能带铺位；卧铺不能带 A–F 座位字母（清理模板/解析残留）
		if (fields.seatClass) {
			if (sleepingCarSeatType.includes(fields.seatClass)) {
				if (!fields.seat2 || /^[A-Fa-f]$/.test(fields.seat2)) fields.seat2 = '';
				if (!fields.seat3) fields.seat3 = '下铺';
			} else {
				fields.seat3 = '';
			}
		}
		const data: any = { ...base, ...fields };
		if (parsed.serialParts) {
			const p = parsed.serialParts;
			const ticketNo = p.ticketNo || data.ticketNo || '';
			if (p.ticketNo) data.ticketNo = p.ticketNo;
			// 发售站代码默认 = 票面发站的 TMIS（含自学习）；发站无站码时才退回电子客票号前 5 位
			const tmisForSerial = lookupTmisCode(map.station1) || p.tmis || '';
			data.serialCode = buildSerialCode({
				tmis: tmisForSerial,
				machineNo: p.machineNo ?? '00001',
				accountingDate: p.purchaseDate ?? getAccountingDate(new Date()),
				ticketNo,
				certType: p.certType || 'JM',
			});
			if (map.station1 && p.tmis) await learnTmisFromInvoice(map.station1, p.tmis, map.station2).catch(() => {});
		} else if (map.station1) {
			const code = lookupTmisCode(map.station1);
			if (code) {
				const cert = String(base.serialCode ?? '').split(' ')[1] || 'JM';
				data.serialCode = buildSerialCode({
					tmis: code,
					machineNo: '00001',
					accountingDate: getAccountingDate(new Date()),
					ticketNo: data.ticketNo || '',
					certType: cert,
				});
			}
		}
		// 退票费订单：取消显示检票口（右上角区域改为不显示）
		if (data.info3 === '退票费') {
			data.turnstile = '';
			data.rightUpContentType = 'none';
		}
		return { id: crypto.randomUUID(), companyId: selectedCompanyId, ticketTypeId: selectedTicketId, ticketData: data };
	};

	const handleFiles = async (files: File[]) => {
		const list = files.filter((f) => isPdfFile(f) || f.type.startsWith('image/'));
		if (list.length === 0) {
			setStatus('请选择 PDF 或图片文件');
			return;
		}
		setBusy(true);
		setLog([]);
		setStatus(`正在处理 ${list.length} 个文件…`);
		let ok = 0;
		let fail = 0;
		const logs: string[] = [];
		for (const file of list) {
			try {
				let parsed: OcrParseResult | null = null;
				if (isPdfFile(file)) {
					// 先只请求服务端文本层：不必加载浏览器端 pdf.js 动态 chunk，批量纯文本发票更快、更稳
					const serverText = await extractPdfTextViaServer(file);
					if (serverText?.hasText) {
						const p = parseTicketDocumentText(serverText.text, serverText.lines, serverText.width);
						if (p.fields.length >= 3) parsed = p;
					}
					if (!parsed) {
						// 扫描版 / 文本层解析不足：需要浏览器渲染成图片再 OCR
						let pdf: Awaited<ReturnType<typeof loadPdfForImport>>;
						try {
							pdf = await loadPdfForImport(file);
						} catch (e: any) {
							const msg = String(e?.message ?? e);
							if (/Failed to load chunk|Loading chunk|Cannot find module/i.test(msg)) {
								throw new Error('页面缓存过期导致 PDF 渲染模块加载失败，请按 Ctrl+F5 强制刷新页面后重试');
							}
							throw e;
						}
						if (pdf.hasText) {
							const p = parseTicketDocumentText(pdf.text, pdf.lines, pdf.width);
							if (p.fields.length >= 3) parsed = p;
						}
						if (!parsed) {
							if (!pdf.canvas) throw new Error('PDF 无法渲染成图片');
							const ocr = await postOcr(pdf.canvas.toDataURL('image/png'));
							parsed = parseTicketDocumentText(ocr.text, ocr.lines as any, ocr.width);
						}
					}
				} else {
					const dataUrl = await imageFileToDataUrl(file);
					const ocr = await postOcr(dataUrl);
					parsed = parseTicketDocumentText(ocr.text, ocr.lines as any, ocr.width);
				}
				if (!parsed || parsed.fields.length === 0) throw new Error('未识别到票面字段');
				const ticket = await buildTicketFromParsed(parsed);
				setTicketListItems((prev) => [...prev, ticket]);
				setSelected((prev) => ({ ...prev, [ticket.id]: true }));
				setUnify((prev) => ({ ...prev, [ticket.id]: true }));
				// 识别后自动按 车次/发站/日期(+到达站方向) 查检票口；查不到标记「未识别到检票口」并留空，用户之后仍可手动改
				const fv = (k: string) => parsed.fields.find((f) => f.key === k)?.value?.trim() ?? '';
				const gateTrain = fv('routeIdentifier');
				const gateStation = fv('station1');
				const gateDestination = fv('station2');
				const gateDate = fv('date');
				const gateIsRefund = fv('info3') === '退票费';
				if (autoGate && !gateIsRefund && gateTrain && gateStation && gateDate) {
					setGateStatus((prev) => ({ ...prev, [ticket.id]: '正在查检票口…' }));
					void fetchTrainGate({ train: gateTrain, station: gateStation, date: gateDate, destination: gateDestination }).then((g) => {
						const label = g.ok ? pickGateLabel(g.entrances) : '';
						if (label) {
							setTicketListItems((prev) =>
								prev.map((it) => (it.id === ticket.id ? { ...it, ticketData: { ...(it.ticketData as any), turnstile: label } } : it))
							);
							setGateStatus((prev) => ({
								...prev,
								[ticket.id]: `已识别检票口：${label}${g.source ? `（${g.source}）` : ''}，可手动改`,
							}));
						} else {
							setTicketListItems((prev) =>
								prev.map((it) => (it.id === ticket.id ? { ...it, ticketData: { ...(it.ticketData as any), turnstile: '' } } : it))
							);
							setGateStatus((prev) => ({ ...prev, [ticket.id]: '未识别到检票口（可手动填写）' }));
						}
					});
				} else {
					setGateStatus((prev) => ({
						...prev,
						[ticket.id]: gateIsRefund ? '退票费订单：不显示检票口' : '未查检票口（可手动填写）',
					}));
				}
				ok++;
				logs.push(`✓ ${file.name}`);
			} catch (e: any) {
				fail++;
				logs.push(`✗ ${file.name}：${e?.message ?? e}`);
			}
			setLog([...logs]);
		}
		setStatus(`批量上传完成：成功 ${ok} 张，失败 ${fail} 张`);
		setBusy(false);
	};

	const addCopies = () => {
		const n = Math.max(1, Math.min(100, Math.floor(Number(newCount) || 1)));
		const base = editingTicketData ?? ticketListItems[ticketListItems.length - 1]?.ticketData;
		if (!base) {
			setStatus('当前没有可复制的票面：请先在票面编辑器中打开一张票');
			return;
		}
		const ids: string[] = [];
		const items: TicketListItemProperty[] = Array.from({ length: n }, () => {
			const id = crypto.randomUUID();
			ids.push(id);
			return { id, companyId: selectedCompanyId, ticketTypeId: selectedTicketId, ticketData: structuredClone(base) };
		});
		setTicketListItems((prev) => [...prev, ...items]);
		setSelected((prev) => {
			const next = { ...prev };
			ids.forEach((id) => (next[id] = true));
			return next;
		});
		setUnify((prev) => {
			const next = { ...prev };
			ids.forEach((id) => (next[id] = true));
			return next;
		});
		setStatus(`已批量新建 ${n} 张票面（复制当前编辑器的票面）`);
	};

	const applyBulk = () => {
		const edits: any = {};
		for (const k of BULK_KEYS) {
			const v = bulk[k].trim();
			if (v) edits[k] = k === 'price' ? normalizeRailwayPrice(v) || v : v;
		}
		if (Object.keys(edits).length === 0) {
			setStatus('请先填写至少一个要批量修改的字段');
			return;
		}
		if (edits.station1) edits.station1en = toEnglish(edits.station1);
		if (edits.station2) edits.station2en = toEnglish(edits.station2);
		let changed = 0;
		setTicketListItems((prev) =>
			prev.map((it) => {
				if (!isSel(it.id)) return it;
				changed++;
				return { ...it, ticketData: { ...(it.ticketData as any), ...edits } };
			})
		);
		setStatus(`已把 ${Object.keys(edits).length} 个字段批量应用到 ${chosen.length} 张选中的票面`);
	};

	const setAllSelected = (value: boolean) => {
		setSelected((prev) => {
			const next = { ...prev };
			ticketListItems.forEach((it) => (next[it.id] = value));
			return next;
		});
	};
	const setAllUnify = (value: boolean) => {
		setUnify((prev) => {
			const next = { ...prev };
			ticketListItems.forEach((it) => (next[it.id] = value));
			return next;
		});
	};

	const printLabel = (it: TicketListItemProperty) => {
		const d = it.ticketData as any;
		return `${d?.station1 ?? '—'} → ${d?.station2 ?? '—'} ${d?.routeIdentifier ?? ''}`.trim();
	};

	const doPrint = async () => {
		const targets = chosen;
		if (targets.length === 0) {
			setStatus('没有选中的票面：请先勾选要打印的票');
			return;
		}
		setPrinting(true);
		setLog([]);
		setStatus(`正在打印 ${targets.length} 张…`);
		let ok = 0;
		let fail = 0;
		const logs: string[] = [];
		for (let i = 0; i < targets.length; i++) {
			const it = targets[i];
			const options: PrintOptions = isUni(it.id)
				? {
						printerName: printerName || undefined,
						dpi: Math.max(72, Number(dpi) || 305),
						mediaWidthMm: Math.max(1, Number(mediaWidth) || 104),
						threshold: Math.max(0, Number(threshold) || 150),
						copies: Math.max(1, Math.floor(Number(copies) || 1)),
						blankBackground: blankBg,
						blackWhiteTicketNo: bwNo,
						autoRotate: autoRot,
						frame,
						padTopMm: Math.max(0, Number(padTop) || 0),
						padBottomMm: Math.max(0, Number(padBottom) || 0),
				  }
				: { ...loadPrintSettings() };
			setStatus(`正在打印 ${i + 1}/${targets.length}：${printLabel(it)}…`);
			try {
				await printTicket(it.companyId, it.ticketTypeId, it.ticketData as any, options);
				ok++;
				logs.push(`✓ 第${i + 1}张 ${printLabel(it)}（${isUni(it.id) ? '统一格式' : '单票格式'}）`);
			} catch (e: any) {
				fail++;
				logs.push(`✗ 第${i + 1}张 ${printLabel(it)}：${e?.message ?? e}`);
			}
			setLog([...logs]);
		}
		setStatus(fail === 0 ? `批量打印完成：成功 ${ok} 张` : `批量打印结束：成功 ${ok} 张，失败 ${fail} 张`);
		setPrinting(false);
	};

	const inputCls = 'menu-input w-[110px]';

	return (
		<Modal title="批量工作台（上传 / 新建 / 编辑 / 预览 / 打印）" isOpen={show} onClose={onClose} style={{ width: 'min(1120px, 97vw)', maxWidth: '97vw' }}>
			<div className="flex flex-col gap-3 text-[13px] p-1 max-h-[78vh] overflow-auto">
				{status && <div className="text-blue-700 font-medium sticky top-0 z-10 bg-white/90 dark:bg-neutral-900/90">{status}</div>}

				{/* 1. 批量上传 */}
				<section className="border border-[#dbe3ed] rounded p-2">
					<div className="font-semibold mb-1">1. 批量上传（可多选 PDF / 截图）</div>
					<div className="flex flex-wrap items-center gap-2">
						<button className="primary" disabled={busy || printing} onClick={() => uploadRef.current?.click()}>
							选择多个 PDF / 图片…
						</button>
						<input
							ref={uploadRef}
							type="file"
							multiple
							accept="application/pdf,image/*,.pdf"
							style={{ display: 'none' }}
							onChange={(e) => {
								const files = Array.from(e.target.files ?? []);
								e.target.value = '';
								void handleFiles(files);
							}}
						/>
						<span className="text-[12px] text-gray-500">PDF 优先读文本层，扫描版 PDF / 图片用本地快速 OCR；每份识别成一张票，自动加入列表并勾选。</span>
						<label className="flex items-center gap-1 text-[12px]">
							<input type="checkbox" checked={autoGate} onChange={(e) => setAutoGate(e.target.checked)} />
							识别后自动查检票口（RailGo，按车次/发站/日期）
						</label>
					</div>
				</section>

				{/* 2. 批量新建 */}
				<section className="border border-[#dbe3ed] rounded p-2">
					<div className="font-semibold mb-1">2. 批量新建票面</div>
					<div className="flex flex-wrap items-center gap-2">
						<span>复制当前编辑器票面</span>
						<input className="menu-input w-[70px]" type="number" min={1} max={100} value={newCount} onChange={(e) => setNewCount(e.target.value)} />
						<span>张</span>
						<button onClick={addCopies} disabled={busy || printing}>
							批量新建
						</button>
						<span className="text-[12px] text-gray-500">
							当前编辑器：{editingTicketData?.station1 ?? '—'} → {editingTicketData?.station2 ?? '—'} {editingTicketData?.routeIdentifier ?? ''}
						</span>
					</div>
				</section>

				{/* 3. 批量编辑 */}
				<section className="border border-[#dbe3ed] rounded p-2">
					<div className="font-semibold mb-1">3. 批量编辑（只改已勾选的票；留空 = 保持原值）</div>
					<div className="flex flex-wrap gap-2 items-end">
						{BULK_KEYS.map((k) => (
							<label key={k} className="flex flex-col text-[12px] text-gray-600">
								{BULK_LABELS[k]}
								<input className={inputCls} value={bulk[k]} onChange={(e) => setBulk((prev) => ({ ...prev, [k]: e.target.value }))} placeholder="留空不变" />
							</label>
						))}
						<button className="primary" onClick={applyBulk} disabled={busy || printing}>
							应用到选中（{chosen.length} 张）
						</button>
					</div>
				</section>

				{/* 4. 列表 / 批量预览 */}
				<section className="border border-[#dbe3ed] rounded p-2">
					<div className="flex flex-wrap items-center gap-2 mb-2">
						<div className="font-semibold">4. 批量预览 / 选择（共 {ticketListItems.length} 张，已选 {chosen.length} 张）</div>
						<button onClick={() => setAllSelected(true)}>全选</button>
						<button onClick={() => setAllSelected(false)}>全不选</button>
						<button onClick={() => setAllUnify(true)}>全部统一格式</button>
						<button onClick={() => setAllUnify(false)}>全部不统一</button>
						<label className="flex items-center gap-1">
							<input type="checkbox" checked={onlySelected} onChange={(e) => setOnlySelected(e.target.checked)} />
							只看选中的
						</label>
						<button className="danger text-[12px]" onClick={deleteSelectedTickets} disabled={chosen.length === 0}>
							删除选中（{chosen.length} 张）
						</button>
					</div>
					{ticketListItems.length === 0 ? (
						<div className="text-gray-500 text-[12px] py-3">列表为空：可批量上传或批量新建，也可以在编辑器中点「添加当前编辑结果到列表中」。</div>
					) : (
						<div className="flex flex-col gap-2">
							{shown.map((it) => {
								const d = it.ticketData as any;
								return (
									<div key={it.id} className={`flex items-center gap-2 border rounded p-2 ${isSel(it.id) ? 'border-blue-300 bg-blue-50/40 dark:bg-blue-950/20' : 'border-[#e5e9f0] opacity-70'}`}>
										<label className="flex flex-col items-center gap-1 text-[11px] shrink-0">
											<input type="checkbox" checked={isSel(it.id)} onChange={(e) => setSelected((p) => ({ ...p, [it.id]: e.target.checked }))} />
											选择
										</label>
										<TicketThumb item={it} width={190} onClick={() => setPreviewId(it.id)} />
										<div className="flex-1 min-w-[420px] text-[12px] leading-5">
											<div className="flex flex-wrap gap-x-2 gap-y-1 items-end">
												<InlineField label="出发站" value={d?.station1} width={76} onChange={(v) => updateTicketBasics(it.id, 'station1', v)} />
												<InlineField label="到达站" value={d?.station2} width={76} onChange={(v) => updateTicketBasics(it.id, 'station2', v)} />
												<InlineField label="车次" value={d?.routeIdentifier} width={62} onChange={(v) => updateTicketBasics(it.id, 'routeIdentifier', v)} />
												<InlineField label="乘车日期" value={d?.date} width={94} placeholder="YYYY-MM-DD" onChange={(v) => updateTicketBasics(it.id, 'date', v)} />
												<InlineField label="时间" value={d?.time} width={50} placeholder="HH:MM" onChange={(v) => updateTicketBasics(it.id, 'time', v)} />
												<InlineField label="席别" value={d?.seatClass} width={76} onChange={(v) => updateTicketBasics(it.id, 'seatClass', v)} />
											</div>
											<div className="flex flex-wrap gap-x-2 gap-y-1 items-end mt-1">
												<InlineField label="车厢" value={d?.carriage} width={40} onChange={(v) => updateTicketBasics(it.id, 'carriage', v)} />
												<InlineField label="座位号" value={d?.seat1} width={46} onChange={(v) => updateTicketBasics(it.id, 'seat1', v)} />
												<InlineField label="座位字母" value={d?.seat2} width={36} onChange={(v) => updateTicketBasics(it.id, 'seat2', v)} />
												<InlineField label="铺位" value={d?.seat3} width={46} onChange={(v) => updateTicketBasics(it.id, 'seat3', v)} />
												<InlineField
													label="票价"
													value={d?.price}
													width={56}
													onChange={(v) => updateTicketBasics(it.id, 'price', v)}
													onBlur={() => {
														const p = normalizeRailwayPrice(d?.price);
														if (p && p !== d?.price) updateTicketBasics(it.id, 'price', p);
													}}
												/>
												<InlineField label="票号" value={d?.ticketNo} width={86} onChange={(v) => updateTicketBasics(it.id, 'ticketNo', v)} />
												<InlineField label="发售站" value={d?.soldplace} width={70} onChange={(v) => updateTicketBasics(it.id, 'soldplace', v)} />
												<InlineField label="检票口" value={d?.turnstile} width={92} placeholder="未识别到 / 手填" onChange={(v) => updateTicketField(it.id, { turnstile: v })} />
												{gateStatus[it.id] && (
													<span className={`text-[11px] pb-1 ${gateStatus[it.id].includes('未识别') ? 'text-amber-700' : 'text-gray-500'}`}>{gateStatus[it.id]}</span>
												)}
											</div>
											<div className="flex flex-wrap gap-x-2 gap-y-1 items-end mt-1">
												<InlineField
													label="串号（TMIS+机器号+结账日期+票号+证件类型）"
													value={d?.serialCode}
													width={280}
													onChange={(v) => updateTicketBasics(it.id, 'serialCode', v)}
												/>
												<span className="text-[11px] text-gray-400 pb-1">以上可直接改；更多选项点右侧「编辑全部信息」</span>
											</div>
										</div>
										<div className="flex flex-col gap-1 items-end shrink-0">
											<label className="flex items-center gap-1 text-[12px]">
												<input type="checkbox" checked={isUni(it.id)} onChange={(e) => setUnify((p) => ({ ...p, [it.id]: e.target.checked }))} />
												统一打印格式
											</label>
											<button className="text-[12px]" onClick={() => setPreviewId(it.id)}>
												放大预览
											</button>
											<button className="primary text-[12px]" onClick={() => openFullEdit(it)} title="打开与主界面相同的完整编辑表单（CR 2010）">
												编辑全部信息
											</button>
											<button className="danger text-[12px]" onClick={() => deleteTicket(it.id)}>
												删除
											</button>
										</div>
									</div>
								);
							})}
						</div>
					)}
					{previewItem && (
						<div className="mt-3 border border-[#cfd8e3] rounded p-2 bg-[#f8fafc]">
							<div className="flex items-center gap-2 mb-2 text-[12px]">
								<span className="font-semibold">大图预览：{printLabel(previewItem)}</span>
								<button onClick={() => setPreviewId(null)}>关闭预览</button>
							</div>
							<div className="flex justify-center overflow-auto">
								<TicketThumb item={previewItem} width={760} />
							</div>
						</div>
					)}
				</section>

				{/* 5. 批量打印 */}
				<section className="border border-[#dbe3ed] rounded p-2">
					<div className="font-semibold mb-1">5. 统一打印格式（只作用于勾选了「统一打印格式」的票；取消勾选的票用单票上次打印设置）</div>
					<div className="flex flex-wrap gap-2 items-end text-[12px]">
						<label className="flex flex-col">
							打印机
							<select className="menu-input w-[210px]" value={printerName} onChange={(e) => setPrinterName(e.target.value)}>
								<option value="">自动（推荐）</option>
								{printers.map((p) => (
									<option key={p.name} value={p.name}>
										{p.name}
										{p.isBTP ? '（BTP）' : ''}
									</option>
								))}
							</select>
						</label>
						<label className="flex flex-col">
							DPI
							<input className="menu-input w-[70px]" value={dpi} onChange={(e) => setDpi(e.target.value)} />
						</label>
						<label className="flex flex-col">
							纸带宽度 mm
							<input className="menu-input w-[70px]" value={mediaWidth} onChange={(e) => setMediaWidth(e.target.value)} title="可打印宽度；超过这个宽度的票面会自动旋转 90°" />
						</label>
						<label className="flex flex-col">
							黑白阈值
							<input className="menu-input w-[70px]" value={threshold} onChange={(e) => setThreshold(e.target.value)} />
						</label>
						<label className="flex flex-col">
							份数
							<input className="menu-input w-[60px]" value={copies} onChange={(e) => setCopies(e.target.value)} />
						</label>
						<label className="flex flex-col">
							前留白 mm
							<input className="menu-input w-[70px]" value={padTop} onChange={(e) => setPadTop(e.target.value)} />
						</label>
						<label className="flex flex-col">
							后留白 mm
							<input className="menu-input w-[70px]" value={padBottom} onChange={(e) => setPadBottom(e.target.value)} />
						</label>
						<label className="flex items-center gap-1">
							<input type="checkbox" checked={blankBg} onChange={(e) => setBlankBg(e.target.checked)} />
							空白背景
						</label>
						<label className="flex items-center gap-1">
							<input type="checkbox" checked={bwNo} onChange={(e) => setBwNo(e.target.checked)} />
							票号纯黑
						</label>
						<label className="flex items-center gap-1">
							<input type="checkbox" checked={autoRot} onChange={(e) => setAutoRot(e.target.checked)} />
							超宽自动旋转
						</label>
						<label className="flex items-center gap-1">
							<input type="checkbox" checked={frame} onChange={(e) => setFrame(e.target.checked)} />
							尺寸黑框
						</label>
						<button className="primary" disabled={busy || printing || chosen.length === 0} onClick={() => void doPrint()}>
							{printing ? '打印中…' : `打印选中的 ${chosen.length} 张`}
						</button>
					</div>
					<div className="text-[11px] text-gray-500 mt-1">
						每张票尺寸沿用自身标准尺寸（软纸 90×60 / 磁票 85.6×54 / JR 85×57.5 等）；纸带宽度是实际可打印宽度（默认 104mm），票面宽度超过它且勾选「超宽自动旋转」时会旋转 90°（如 120mm JR 券在 104mm 纸带上自动旋转）；「统一格式」统一的是 DPI、纸带宽度、阈值、份数、背景、黑框、留白和打印机。份数对每张票生效。
					</div>
				</section>

				{log.length > 0 && (
					<pre className="text-[11px] leading-5 whitespace-pre-wrap bg-[#f6f8fa] border border-[#e1e7ef] rounded p-2 max-h-[160px] overflow-auto">{log.join('\n')}</pre>
				)}
				<div className="text-[11px] text-gray-400">批量上传/识别与预览在浏览器本地完成；打印通过本地打印服务（/api/print）。</div>

				{/* 单票「全部信息编辑」：嵌入主界面同一个 CR 2010 编辑器 */}
				{fullEditId && fullEditItem && (
					<div
						className="fixed inset-0 z-[1000] bg-black/50 flex items-center justify-center"
						onClick={closeFullEdit}
					>
						<div
							className="bg-white text-black dark:bg-neutral-900 dark:text-white rounded shadow-2xl w-[98vw] h-[95vh] overflow-auto relative border border-[#cfd8e3]"
							onClick={(e) => e.stopPropagation()}
						>
							<div className="sticky top-0 z-[60] flex flex-wrap items-center gap-2 px-4 py-2 bg-blue-50 dark:bg-neutral-800 border-b border-blue-200 dark:border-neutral-600">
								<span className="font-semibold text-[13px]">
									全部信息编辑（与主界面相同选项）：{printLabel(fullEditItem)}
								</span>
								<span className="text-[11px] text-gray-500">修改只作用于列表里的这一张票；点保存后回写列表</span>
								<button className="primary text-[12px]" onClick={saveFullEdit}>
									保存并返回列表
								</button>
								<button className="text-[12px]" onClick={closeFullEdit}>
									取消
								</button>
							</div>
							<FullTicketEditor key={fullEditItem.id} initialData={fullEditItem.ticketData} ticketTypeId={fullEditItem.ticketTypeId} onDraft={handleDraft} />
						</div>
					</div>
				)}
			</div>
		</Modal>
	);
};

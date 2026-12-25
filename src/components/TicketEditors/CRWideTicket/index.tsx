'use client';

import { useContext, useEffect, useRef, useState } from 'react';
import './index.css';
import TicketEditorTemplate from '../../TicketEditorCompo/TicketEditorTemplate';
import { decodeTicket, fontsLoader, TextAlign } from '@/utils/utils';
import Toggle from '../../InfrastructureCompo/Toggle';
import TitleContainer from '../../InfrastructureCompo/TitleContainer';
import { Divider } from '../../InfrastructureCompo/Divider';
import localFonts from 'next/font/local';
import { CRWideTicketBgSelector } from './CRWideTicketBgSelector';
import PrettyInputRadioGroup from '../../InfrastructureCompo/PrettyInputRadioGroup/PrettyInputRadioGroup';
import { pinyin } from 'pinyin-pro';
import { DescriptionButton } from '@/components/InfrastructureCompo/DescriptionButton';
import {
	CR_TRAIN_TYPE_ARRAY,
	CR_TRAIN_TYPES,
	CR_TRAIN_TYPES_2027,
	CR_TRAIN_TYPE_ARRAY_2027,
	CR_TRAIN_TYPE_NAMES_2027,
	getTrainTypeName2027,
	CRPresetStations,
	CRWideTicketDrawParametersInitialValues,
	info1List,
	info2List,
	info3List,
	MAG_TICKET_CANVAS_SIZE,
	messageList,
	PAPER_TICKET_CANVAS_SIZE,
	PAPER_TICKET_SIZE,
	purchaseCertTypeList,
	purchaseMethodList,
	purchasePassportNationList,
	seatType,
	sleepingCarSeatType,
} from './value';
import { CRTicketBackGround, CRWideTicketDrawParameters, PurchaseMethod, RightUpContentType } from './type';
import { drawCRWideTicket } from './draw';
import { AppContext } from '@/app/app';
import { useLocale } from '@/utils/hooks/useLocale';
import { useSearchParams } from 'next/navigation';
import { getRandomCRTicketNo } from './utils';
import { getAccountingDate, learnTmisFromInvoice, loadTmisOverrides, lookupTmisCode, normalizeStationName } from '@/utils/tmis';
import { API_PREFIX } from '@/utils/api';
import { fetchTrainGate, gateShortLabel, pickGateLabel } from '@/utils/trainGate';
import { normalizeRailwayPrice } from '@/utils/railwayPrice';
import { isJingjinLocalTrain, JINGJIN_ROUTE_INFO2 } from '@/utils/jingjinLocalTrains';
import { OcrImportModal } from '@/components/Modals/OcrImportModal';
import { OcrParseResult, ocrFieldsToDrawParameters, guessPurchaseMethods } from '@/utils/ocrParse';

export const HuawenXinwei = localFonts({
	src: '../../../assets/fonts/STXINWEI.woff2',
});
export const SongTi = localFonts({
	src: '../../../assets/fonts/LXGWNeoZhiSong.woff2',
});
export const SongTiEn = localFonts({
	src: '../../../assets/fonts/NimbusRomNo9L-Regu.woff2',
});
export const HeiTi = localFonts({
	src: '../../../assets/fonts/simhei.woff2',
});
export const TicketNoFont = localFonts({
	src: '../../../assets/fonts/cr_ticketNo.woff2',
});
export const TrainCodeFont = localFonts({
	src: '../../../assets/fonts/traincode.woff2',
});

export default function CRWideTicket() {
	const { t } = useLocale();
	const searchParams = useSearchParams();

	const canvasRef = useRef<HTMLCanvasElement>(null);
	const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
	const scaleXRef = useRef<(x: number) => number>(null);
	const scaleYRef = useRef<(y: number) => number>(null);
	const fontRef = useRef<(size: number, fontName: string) => string>(null);

	const [size, setSize] = useState(PAPER_TICKET_SIZE);
	const [canvasSize, setCanvasSize] = useState(PAPER_TICKET_CANVAS_SIZE);

	const [isBgImageLoading, setIsBgImageLoading] = useState(false);
	const [isFontLoading, setIsFontLoading] = useState(false);
	const [isFlipSide, setIsFlipSide] = useState(false);
	const [showOcrModal, setShowOcrModal] = useState(false);

	const { editingTicketData, setEditingTicketData } = useContext(AppContext);
	const { copyEditingTicketDataToDrawParameters, setCopyEditingTicketDataToDrawParameters } = useContext(AppContext);
	// 2027 版票面（计算机客票（2027），ticketTypeId = 5）
	const { selectedTicketId } = useContext(AppContext);
	const is2027 = selectedTicketId === 5;
	const trainTypeOptions = is2027 ? CR_TRAIN_TYPES_2027 : CR_TRAIN_TYPES;
	const trainTypeArray = is2027 ? CR_TRAIN_TYPE_ARRAY_2027 : CR_TRAIN_TYPE_ARRAY;

	const getInitialValues = () => {
		const comParam = searchParams.get('com');
		const ticketParam = searchParams.get('ticket');
		//const id = searchParams.get('id');
		let companyId = 0,
			ticketTypeId = 0;
		if (comParam !== null && !isNaN(Number(comParam))) {
			companyId = Number(comParam);
		}
		if (ticketParam !== null && !isNaN(Number(ticketParam))) {
			ticketTypeId = Number(ticketParam);
		}
		const ticketDataStr = searchParams.get('data');
		if (ticketDataStr !== null && ticketDataStr !== '' && companyId === 0 && (ticketTypeId === 4 || ticketTypeId === 5)) {
			const comParam = searchParams.get('com');
			const ticketParam = searchParams.get('ticket');
			let companyId = 0,
				ticketTypeId = 4;
			if (comParam !== null && !isNaN(Number(comParam))) {
				companyId = Number(comParam);
			}
			if (ticketParam !== null && !isNaN(Number(ticketParam))) {
				ticketTypeId = Number(ticketParam);
			}
			return decodeTicket(companyId, ticketTypeId, ticketDataStr);
		} else {
			const presetStation = CRPresetStations[Math.floor(Math.random() * CRPresetStations.length)];
			return {
				...CRWideTicketDrawParametersInitialValues,
				...presetStation,
				// 未编辑时默认发售站（购票处）= 发站
				soldplace: presetStation.station1,
			};
		}
	};

	const [drawParameters, setDrawParameters] = useState<CRWideTicketDrawParameters>(copyEditingTicketDataToDrawParameters ? editingTicketData : getInitialValues());
	// 2027 版自动填入的“上一个值”，只在用户没手动改过时跟随车次更新
	const autoInfo3Ref = useRef('');
	const autoRouteRef = useRef('');

	// 2027 版：信息3 按车次编码自动匹配列车类型名称（如 N → 快速列车，X → 新高速动车）
	// 若用户把信息3 改成「退票费/仅供报销使用」等其它内容，则不再自动覆盖。
	useEffect(() => {
		if (!is2027) {
			autoInfo3Ref.current = '';
			return;
		}
		const name = getTrainTypeName2027(drawParameters.routeIdentifier);
		const prevAuto = autoInfo3Ref.current;
		autoInfo3Ref.current = name;
		setDrawParameters((prev) => {
			const cur = prev.info3 ?? '';
			const mayReplace = cur === '' || cur === prevAuto || CR_TRAIN_TYPE_NAMES_2027.includes(cur);
			if (!mayReplace) return prev;
			if (name) return cur === name ? prev : { ...prev, info3: name };
			return prevAuto && cur === prevAuto ? { ...prev, info3: '' } : prev;
		});
	}, [is2027, drawParameters.routeIdentifier]);

	// 2027 版：2026-12-28 起只跑京津城际及滨海新区延长线的本线车 → 信息2 自动加注「经由: 京津城际」
	// 用户手动填写了别的经由线路时保留用户内容；把车次改成非本线车时，只撤回自己自动填的那一条。
	useEffect(() => {
		if (!is2027) {
			autoRouteRef.current = '';
			return;
		}
		const auto = isJingjinLocalTrain(drawParameters.routeIdentifier) ? JINGJIN_ROUTE_INFO2 : '';
		const prevAuto = autoRouteRef.current;
		autoRouteRef.current = auto;
		setDrawParameters((prev) => {
			const cur = (prev.info2 ?? '').trim();
			if (cur !== '' && cur !== prevAuto) return prev;
			if (auto) return cur === auto ? prev : { ...prev, info2: auto };
			return prevAuto && cur === prevAuto ? { ...prev, info2: '' } : prev;
		});
	}, [is2027, drawParameters.routeIdentifier]);

	const [offsetContent, setOffsetContent] = useState([drawParameters.offsetX.toString(), (0 - drawParameters.offsetY).toString()]);
	const [TMIS, setTMIS] = useState(() => lookupTmisCode(drawParameters.station1) ?? drawParameters.serialCode.slice(0, 5));
	const [machineNo, setMachineNo] = useState(drawParameters.serialCode.slice(5, 10));
	const [purchaseDate, setPurchaseDate] = useState(drawParameters.serialCode.slice(10, 14));
	const [purchaseCertType, setPurchaseCertType] = useState(drawParameters.serialCode.split(' ').length > 1 ? drawParameters.serialCode.split(' ')[1] : 'JM');
	const [purchasePassportCode, setPurchasePassportCode] = useState(drawParameters.serialCode.split(' ').length > 2 ? drawParameters.serialCode.split(' ')[2] : '');
	const [tmisHint, setTmisHint] = useState('');
	// 默认跟随发站：未手动改过 TMIS/串号前，自动用发站匹配站码；手动编辑后停止跟随
	const [tmisAuto, setTmisAuto] = useState(true);
	// 默认发售站（购票处）= 发站，手动改过购票处后停止跟随
	const [soldplaceAuto, setSoldplaceAuto] = useState(true);
	const [gateLoading, setGateLoading] = useState(false);
	const [gateHint, setGateHint] = useState('');
	const [gateCandidates, setGateCandidates] = useState<string[]>([]);

	useEffect(() => {
		setDrawParameters((prev) => ({
			...prev,
			offsetX: Number(offsetContent[0]),
			offsetY: 0 - Number(offsetContent[1]),
		}));
	}, [offsetContent]);

	useEffect(() => {
		setDrawParameters((prev) => ({
			...prev,
			serialCode:
				`${TMIS}${machineNo}${purchaseDate}${drawParameters.ticketNo}` +
				(purchaseCertType.length > 0 ? ` ${purchaseCertType}` + (purchasePassportCode.length > 0 ? ` ${purchasePassportCode}` : '') : ''),
		}));
	}, [TMIS, machineNo, purchaseDate, drawParameters.ticketNo, purchaseCertType, purchasePassportCode]);

	// 载入自学习/手工维护的站码覆盖后，按发站自动匹配 TMIS（默认行为）
	useEffect(() => {
		let alive = true;
		loadTmisOverrides().then(() => {
			if (!alive || !tmisAuto) return;
			const name = normalizeStationName(drawParameters.station1);
			const code = lookupTmisCode(drawParameters.station1);
			if (code) {
				setTMIS(code);
				setTmisHint(`已按发站「${name}」自动匹配 TMIS 站码 ${code}`);
			}
		});
		return () => {
			alive = false;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	useEffect(() => {
		if (copyEditingTicketDataToDrawParameters) {
			setDrawParameters(editingTicketData);
			setCopyEditingTicketDataToDrawParameters(false);
		}
	}, [copyEditingTicketDataToDrawParameters]);

	const autoGenerateSerial = (station?: string) => {
		setTmisAuto(true);
		const name = station ?? drawParameters.station1;
		const code = lookupTmisCode(name);
		if (code) {
			setTMIS(code);
			setTmisHint(`已按发站「${normalizeStationName(name)}」匹配 TMIS 站码 ${code}`);
		} else {
			setTmisHint(`未收录「${normalizeStationName(name)}」的 TMIS 站码，请手动填写（可参考 12306 电子发票前 5 位，或打开站码库维护页添加）`);
		}
		setMachineNo((prev) => (prev && prev.trim() !== '' ? prev : '00001'));
		setPurchaseDate(getAccountingDate(new Date()));
	};

	// 按车次 + 发站 + 发车日期查检票口（RailGo 第三方聚合；用户之后仍可手动修改输入框）
	const lookupGate = async (over?: { train?: string; station?: string; date?: string; destination?: string }) => {
		const train = (over?.train ?? drawParameters.routeIdentifier ?? '').trim();
		const station = (over?.station ?? drawParameters.station1 ?? '').trim();
		const destination = (over?.destination ?? drawParameters.station2 ?? '').trim();
		const date = (over?.date ?? drawParameters.date ?? '').trim().replace(/[./]/g, '-');
		setGateCandidates([]);
		if (!train || !station || !date) {
			setGateHint('未识别到检票口：查询需要车次、发站和发车日期（可手动填写）');
			return;
		}
		setGateLoading(true);
		setGateHint('正在按车次、发站、日期查询检票口（RailGo / 固定规则）…');
		try {
			const r = await fetchTrainGate({ train, station, date, destination });
			if (!r.ok) {
				setDrawParameters((prev) => ({ ...prev, turnstile: '' }));
				setGateHint(`未识别到检票口：${r.error ?? '查询失败'}（可手动填写）`);
				return;
			}
			const list = (r.entrances ?? []).filter((e) => !!gateShortLabel(e));
			const label = pickGateLabel(list);
			if (list.length === 0 || !label) {
				setDrawParameters((prev) => ({ ...prev, turnstile: '' }));
				setGateCandidates([]);
				setGateHint(r.note || '未识别到检票口：RailGo 和固定规则都没有该车次的检票口数据（可手动填写）');
				return;
			}
			setGateCandidates(list);
			setDrawParameters((prev) => ({ ...prev, turnstile: label }));
			setGateHint(
				`已按 ${station} · ${train} · ${date} 查得检票口（${r.source || 'RailGo'}），填入「${label}」${r.platform ? `（站台 ${r.platform}）` : ''}；共 ${list.length} 个候选，可点选其它或直接手动改`
			);
		} finally {
			setGateLoading(false);
		}
	};

	const applyOcrResult = (result: OcrParseResult) => {
		const fields = ocrFieldsToDrawParameters(result.fields) as any;
		const toEnglish = (name?: string) => {
			if (!name) return undefined;
			if (['香港西九龍', '香港西九龙'].includes(name)) return 'HKWestKowloon';
			const py = pinyin(name, { toneType: 'none', type: 'array' }).join('');
			return py.substring(0, 1).toUpperCase() + py.substring(1);
		};
		if (fields.station1) fields.station1en = toEnglish(fields.station1);
		if (fields.station2) fields.station2en = toEnglish(fields.station2);
		// 铁路电子发票不写购票方式（票种/售票方式圆圈）→ 一律清空，不能因为页脚「买票请到12306」猜成“网”
		const methods = result.isInvoice ? [] : result.purchaseMethods && result.purchaseMethods.length > 0 ? result.purchaseMethods : guessPurchaseMethods(result.rawText);
		if (result.isInvoice) fields.purchaseMethod = [];
		else if (methods.length > 0) fields.purchaseMethod = methods;

		// 席別と矛盾する铺位・座席記号だけを整理する
		if (fields.seatClass) {
			if (sleepingCarSeatType.includes(fields.seatClass)) {
				// 寝台券に A〜F の座席記号は存在しない。テンプレートに残っている座席記号も消す
				if (!fields.seat2 || /^[A-Fa-f]$/.test(fields.seat2)) fields.seat2 = '';
				if (!fields.seat3) fields.seat3 = '下铺';
			} else {
				// 座席券に铺位は存在しない（前の券面の値が残らないように消す）
				fields.seat3 = '';
			}
		}

		// 默认发售站（购票处）= 票面发站；电子发票 OCR 时不沿用模板里旧的购票处
		if (fields.station1) fields.soldplace = fields.station1;
		if (fields.station1) setSoldplaceAuto(true);
		// 区分「有几号车」和「没有车号」：没有车厢号时勾选 noCarriage（无指定车厢），否则票面会多出一个孤立的「车」字
		fields.noCarriage = !(fields.carriage && String(fields.carriage).trim() !== '');
		// 识别为退票费订单 → 取消显示检票口（右上角检票区改为不显示）
		const invoiceIsRefund = fields.info3 === '退票费';
		if (invoiceIsRefund) {
			fields.turnstile = '';
			fields.rightUpContentType = RightUpContentType.None;
		}

		if (result.serialParts) {
			const parts = result.serialParts;
			// 未编辑时默认「发售站」= 票面发站：优先用发站匹配的 TMIS（含自学习），
			// 只有发站没有站码时才退回电子客票号前 5 位（它偶尔是周边/制票站码）。
			const preferredTmis = lookupTmisCode(fields.station1 || drawParameters.station1);
			if (preferredTmis) setTMIS(preferredTmis);
			else if (parts.tmis) setTMIS(parts.tmis);
			if (parts.machineNo) setMachineNo(parts.machineNo);
			if (parts.purchaseDate) setPurchaseDate(parts.purchaseDate);
			if (parts.certType) setPurchaseCertType(parts.certType);
			if (parts.ticketNo) fields.ticketNo = parts.ticketNo;
			// serialCode は上の state から再構成されるので、直接上書きしない
			delete fields.serialCode;
			if (fields.station1 && parts.tmis) {
				// 电子发票电子客票号前 5 位 = 出发站 TMIS 站码（42 份样例中 15 份内置命中、27 份未收录、0 冲突）
				// 未编辑/默认状态：把发站当作售票起始站，并把该对应关系自学习到站码库
				setTmisAuto(true);
				const stationName = fields.station1;
				const code = parts.tmis;
				learnTmisFromInvoice(stationName, code, fields.station2).then((r) => {
					if (r.learned) {
						setTmisHint(`已自学习：${normalizeStationName(stationName)} → ${code}（来自电子发票前 5 位${r.reason === 'majority' ? '，按出现次数投票更新' : ''}）`);
					} else if (r.ignored) {
						if (r.reason === 'destination-code') {
							setTmisHint(`电子发票前 5 位 ${code} 是到站/周边站码，未写入发站「${normalizeStationName(stationName)}」站码库`);
						} else if (r.reason === 'builtin-diff') {
							setTmisHint(`电子发票前 5 位 ${code} 与内置站码不同（可能为周边/制票站），未覆盖内置值`);
						} else {
							setTmisHint(`已采用票面串号 ${code}；「${normalizeStationName(stationName)}」的手工站码保持不变`);
						}
					}
				});
			}
		} else if (fields.station1) {
			// 串号が読み取れなかった場合は、認識した発駅から TMIS 码を推定する
			const code = lookupTmisCode(fields.station1);
			if (code) {
				setTMIS(code);
				setTmisAuto(true);
				setMachineNo((prev) => (prev && prev.trim() !== '' ? prev : '00001'));
				setPurchaseDate(getAccountingDate(new Date()));
			}
		}

		setDrawParameters((prev) => ({ ...prev, ...fields, turnstile: '' }));
		// 识别后自动按 车次/发站/日期 查检票口并填入；查不到则留空并标记「未识别到」，之后用户可手动改
		const gateTrain = fields.routeIdentifier || drawParameters.routeIdentifier;
		const gateStation = fields.station1 || drawParameters.station1;
		const gateDate = fields.date || drawParameters.date;
		if (!invoiceIsRefund && gateTrain && gateStation && gateDate) void lookupGate({ train: gateTrain, station: gateStation, date: gateDate, destination: fields.station2 || drawParameters.station2 });
		setShowOcrModal(false);
	};

	const drawTicket = () => {
		drawCRWideTicket(
			canvasRef.current,
			canvasRef.current?.width || canvasSize[0],
			canvasRef.current?.height || canvasSize[1],
			ctxRef.current,
			{ ...drawParameters, ticketVersion2027: is2027 },
			undefined,
			isFlipSide,
			() => {},
			() => {
				setIsBgImageLoading(false);
			}
		);
	};

	useEffect(() => {
		setIsBgImageLoading(true);
		switch (drawParameters.background) {
			case CRTicketBackGround.MagRed:
			case CRTicketBackGround.MagBlue:
			case CRTicketBackGround.MagNoneBackground:
				setCanvasSize(MAG_TICKET_CANVAS_SIZE);
				break;
			case CRTicketBackGround.SoftRed:
			case CRTicketBackGround.SoftBlue:
			case CRTicketBackGround.SoftNoneBackground:
				setCanvasSize(PAPER_TICKET_CANVAS_SIZE);
				break;
		}
	}, [drawParameters.background]);

	useEffect(() => {
		// setDrawParameters((prev) => ({
		// 	...prev,
		// 	qrCodeText: getTicketURL(0, 4, drawParameters),
		// }));
		drawTicket();
	}, [drawTicket, size, canvasSize, drawParameters, isFontLoading]);

	// 下のリスト更新
	useEffect(() => {
		setEditingTicketData(drawParameters);
	}, [drawParameters]);

	useEffect(() => {
		setDrawParameters((prev) => ({
			...prev,
			qrCodeText: `${window.location.origin + window.location.pathname}?${drawParameters.station1}-${drawParameters.station2} No.${drawParameters.ticketNo} ${
				typeof drawParameters.date === 'string' && (drawParameters.date.includes('-') || drawParameters.date === '')
					? drawParameters.date
					: new Date(drawParameters.date).toISOString().slice(0, 10)
			} ${drawParameters.time} ${drawParameters.seatClass}车 ${drawParameters.carriage}${drawParameters.seat1}${drawParameters.seat2}号${drawParameters.seat3} ￥${normalizeRailwayPrice(drawParameters.price) || drawParameters.price}元`,
		}));
	}, [
		drawParameters.ticketNo,
		drawParameters.station1,
		drawParameters.station2,
		drawParameters.date,
		drawParameters.time,
		drawParameters.carriage,
		drawParameters.seat1,
		drawParameters.seat2,
		drawParameters.seat3,
		drawParameters.seatClass,
		drawParameters.price,
	]);

	return (
		<TicketEditorTemplate
			onCanvasLoad={function (
				canvas: HTMLCanvasElement,
				ctx: CanvasRenderingContext2D | null,
				scaleX: (x: number) => number,
				scaleY: (y: number) => number,
				font: (size: number, fontName: string, isBold?: boolean) => string
			): void {
				canvasRef.current = canvas;
				ctxRef.current = ctx;
				scaleXRef.current = scaleX;
				scaleYRef.current = scaleY;
				fontRef.current = font;
				drawTicket();
			}}
			canvasWidth={canvasSize[0]}
			canvasHeight={canvasSize[1]}
			canvasBorderRadius={drawParameters.background === CRTicketBackGround.MagBlue || drawParameters.background === CRTicketBackGround.MagRed ? 16 : 0}
			canvasShowShandow={drawParameters.background !== CRTicketBackGround.MagBlue && drawParameters.background !== CRTicketBackGround.MagRed}
			scaleXWidth={size[0]}
			scaleYWidth={size[1]}
			ticketData={drawParameters}
			saveFilename={`ticket_${drawParameters.station1}-${drawParameters.station2}`}
			isBgImageLoading={isBgImageLoading}
			isFontLoading={isFontLoading}
			onFlip={(isFlip: boolean) => {
				setIsFlipSide(isFlip);
			}}
			form={
				<div className="flex flex-col m-4">
					<div className="flex items-center gap-2 mb-2">
						<button
							className="primary flex items-center gap-1"
							onClick={() => {
								setShowOcrModal(true);
							}}
						>
							<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
								<path d="M15 12a1 1 0 0 1-1 1h-1v-1a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v1H2a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h1.5l.5-1h7l.5 1H14a1 1 0 0 1 1 1z" />
								<path d="M8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M4.5 8a3.5 3.5 0 1 1 7 0 3.5 3.5 0 0 1-7 0" />
							</svg>
							{t('ocr.button')}
						</button>
						<span className="text-[12px] text-gray-500">{t('ocr.buttonHint')}</span>
					</div>
					<TitleContainer title={t('editor.common.ticketFace.title')} className="flex flex-wrap gap-1">
						<label className="ticket-form-label">
							{t('editor.common.ticketFace.paper')}
							<CRWideTicketBgSelector value={drawParameters.background} onChange={(value: CRTicketBackGround) => setDrawParameters((prev) => ({ ...prev, background: value }))} />
						</label>
						<label className="ticket-form-label">
							{t('editor.common.ticketFace.offset')}
							<div className="flex grid-cols-3">
								<label className="flex items-center">
									X
									<input className="max-w-[60px]" type="number" value={offsetContent[0]} onChange={(e) => setOffsetContent([e.target.value, offsetContent[1]])} />
								</label>
								<label className="flex items-center">
									Y
									<input className="max-w-[60px]" type="number" value={offsetContent[1]} onChange={(e) => setOffsetContent([offsetContent[0], e.target.value])} />
								</label>
								<button
									className="w-[max-content] text-[12px]"
									style={{ borderRadius: '4px 0 0 4px', padding: '4px 4px', marginRight: 0 }}
									onClick={() => {
										setOffsetContent(['0', '0']);
									}}
								>
									<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
										<path fillRule="evenodd" d="M8 3a5 5 0 1 0 4.546 2.914.5.5 0 0 1 .908-.417A6 6 0 1 1 8 2z" />
										<path d="M8 4.466V.534a.25.25 0 0 1 .41-.192l2.36 1.966c.12.1.12.284 0 .384L8.41 4.658A.25.25 0 0 1 8 4.466" />
									</svg>
								</button>
								<button
									className="w-[max-content] text-[12px]"
									style={{ borderRadius: '0 4px 4px 0', padding: '4px 4px', marginLeft: 0, borderLeft: 'none' }}
									onClick={() => {
										setOffsetContent([(Math.random() * 100 - 50).toFixed(0), (Math.random() * 80 - 40).toFixed(0)]);
									}}
								>
									<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
										<path
											fillRule="evenodd"
											d="M0 3.5A.5.5 0 0 1 .5 3H1c2.202 0 3.827 1.24 4.874 2.418.49.552.865 1.102 1.126 1.532.26-.43.636-.98 1.126-1.532C9.173 4.24 10.798 3 13 3v1c-1.798 0-3.173 1.01-4.126 2.082A9.6 9.6 0 0 0 7.556 8a9.6 9.6 0 0 0 1.317 1.918C9.828 10.99 11.204 12 13 12v1c-2.202 0-3.827-1.24-4.874-2.418A10.6 10.6 0 0 1 7 9.05c-.26.43-.636.98-1.126 1.532C4.827 11.76 3.202 13 1 13H.5a.5.5 0 0 1 0-1H1c1.798 0 3.173-1.01 4.126-2.082A9.6 9.6 0 0 0 6.444 8a9.6 9.6 0 0 0-1.317-1.918C4.172 5.01 2.796 4 1 4H.5a.5.5 0 0 1-.5-.5"
										/>
										<path d="M13 5.466V1.534a.25.25 0 0 1 .41-.192l2.36 1.966c.12.1.12.284 0 .384l-2.36 1.966a.25.25 0 0 1-.41-.192m0 9v-3.932a.25.25 0 0 1 .41-.192l2.36 1.966c.12.1.12.284 0 .384l-2.36 1.966a.25.25 0 0 1-.41-.192" />
									</svg>
								</button>
							</div>
						</label>
						<label className="ticket-form-label">
							{t('editor.common.ticketNoInfo.ticketNo')}
							<div className="flex">
								<input className="text-red-500 w-full" value={drawParameters.ticketNo} onChange={(e) => setDrawParameters((prev) => ({ ...prev, ticketNo: e.target.value }))} />
								<button
									onClick={() => {
										setDrawParameters((prev) => ({ ...prev, ticketNo: getRandomCRTicketNo() }));
									}}
								>
									<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
										<path fillRule="evenodd" d="M8 3a5 5 0 1 0 4.546 2.914.5.5 0 0 1 .908-.417A6 6 0 1 1 8 2z" />
										<path d="M8 4.466V.534a.25.25 0 0 1 .41-.192l2.36 1.966c.12.1.12.284 0 .384L8.41 4.658A.25.25 0 0 1 8 4.466" />
									</svg>
								</button>
							</div>
						</label>
						<label className="ticket-form-label">
							<div className="flex flex-col">
								<span className="flex items-center gap-1">
									{t('editor.cr.jisuanjikepiao2010.ticketFace.ticketNoBlackWhite')}
									<Toggle
										value={drawParameters.ticketNoBlackWhite}
										onChange={(value) => {
											setDrawParameters((prev) => ({ ...prev, ticketNoBlackWhite: value }));
										}}
									/>
								</span>
								<span className="text-[11px] text-gray-500">{t('editor.cr.jisuanjikepiao2010.ticketFace.ticketNoBlackWhiteDesc')}</span>
							</div>
						</label>
						<label className="ticket-form-label">
							<div>
								{t('editor.common.ticketFace.watermark')}
								<Toggle
									value={drawParameters.showWatermark}
									onChange={(value) => {
										setDrawParameters((prev) => ({ ...prev, showWatermark: value }));
									}}
								/>
							</div>
							<input className="text-red-400" value={drawParameters.watermark} onChange={(e) => setDrawParameters((prev) => ({ ...prev, watermark: e.target.value }))} />
						</label>
						<div className="ticket-form-label">
							&nbsp;
							<div className="flex flex-col">
								<label className="flex">
									<div>
										<Toggle
											value={drawParameters.isHKWestKowloonStyle}
											onChange={(value) => {
												if (value) {
													setDrawParameters((prev) => ({ ...prev, seatClass: '一等/First Class' }));
													setDrawParameters((prev) => ({ ...prev, doShowMessage: false }));
													setDrawParameters((prev) => ({ ...prev, showSoldPlaceDown: true }));
												} else {
													setDrawParameters((prev) => ({ ...prev, seatClass: '一等座' }));
													setDrawParameters((prev) => ({ ...prev, doShowMessage: true }));
												}
												setDrawParameters((prev) => ({ ...prev, isHKWestKowloonStyle: value }));
											}}
										/>
										{t('editor.cr.jisuanjikepiao2010.ticketFace.useHKWestKowloonStyle')}
									</div>
								</label>
								<label className="flex">
									<div>
										<Toggle
											value={drawParameters.showBorder}
											onChange={(value) => {
												setDrawParameters((prev) => ({ ...prev, showBorder: value }));
											}}
										/>
										{t('editor.cr.jisuanjikepiao2010.ticketFace.showBorderForNonBorder')}
									</div>
								</label>
							</div>
						</div>
					</TitleContainer>
					<TitleContainer title={t('editor.common.stationInfo.title')} className="flex flex-wrap gap-1">
						<div className="flex flex-col gap-[2px]">
							<label className="ticket-form-label">
								{t('editor.common.stationInfo.departure')}
								<input
									value={drawParameters.station1}
									onChange={(e) => {
										let stationEnglish = pinyin(e.target.value, { toneType: 'none', type: 'array' }).join('');
										if (['香港西九龍', '香港西九龙'].includes(e.target.value)) {
											stationEnglish = 'HKWestKowloon';
										} else {
											stationEnglish = stationEnglish.substring(0, 1).toUpperCase() + stationEnglish.substring(1, stationEnglish.length);
										}
										setDrawParameters((prev) => ({ ...prev, station1en: stationEnglish }));

										setDrawParameters((prev) => ({ ...prev, station1: e.target.value, ...(soldplaceAuto ? { soldplace: e.target.value } : {}) }));
										// 默认跟随发站：未手动编辑 TMIS 时，发站变化即重新匹配 5 位站码
										if (tmisAuto) {
											const stationName = normalizeStationName(e.target.value);
											const code = lookupTmisCode(e.target.value);
											if (code) {
												setTMIS(code);
												setTmisHint(`已按发站「${stationName}」自动匹配 TMIS 站码 ${code}`);
											} else if (stationName.length >= 2) {
												setTmisHint(`未收录「${stationName}」的 TMIS 站码；识别电子发票可自动学习，也可打开站码库维护页添加`);
											}
										}
									}}
								/>
							</label>
							<label className="ticket-form-label">
								{t('editor.common.stationInfo.departureForeign')}
								<input value={drawParameters.station1en} onChange={(e) => setDrawParameters((prev) => ({ ...prev, station1en: e.target.value }))} />
							</label>
							<label>
								<Toggle
									value={drawParameters.doUseHuaWenXinWei1}
									onChange={(value) => {
										setDrawParameters((prev) => ({ ...prev, doUseHuaWenXinWei1: value }));
									}}
								/>
								<span>
									{t('editor.cr.jisuanjikepiao2010.stationInfo.useWeibeiti.useText')}
									<span className={HuawenXinwei.className}>{t('editor.cr.jisuanjikepiao2010.stationInfo.useWeibeiti.weibeitiText')}</span>
									<DescriptionButton modalTitle={t('editor.cr.jisuanjikepiao2010.stationInfo.useWeibeiti.weibeitiText')}>
										<p>{t('editor.cr.jisuanjikepiao2010.stationInfo.useWeibeiti.desc1')}</p>
										<p>{t('editor.cr.jisuanjikepiao2010.stationInfo.useWeibeiti.desc2')}</p>
									</DescriptionButton>
								</span>
							</label>
						</div>
						<div className="flex flex-col gap-[2px]">
							<label className="ticket-form-label">
								{t('editor.common.stationInfo.arrival')}
								<input
									value={drawParameters.station2}
									onChange={(e) => {
										let stationEnglish = pinyin(e.target.value, { toneType: 'none', type: 'array' }).join('');
										if (['香港西九龍', '香港西九龙'].includes(e.target.value)) {
											stationEnglish = 'HKWestKowloon';
										} else {
											stationEnglish = stationEnglish.substring(0, 1).toUpperCase() + stationEnglish.substring(1, stationEnglish.length);
										}
										setDrawParameters((prev) => ({ ...prev, station2en: stationEnglish }));
										setDrawParameters((prev) => ({ ...prev, station2: e.target.value }));
									}}
								/>
							</label>
							<label className="ticket-form-label">
								{t('editor.common.stationInfo.arrivalForeign')}
								<input value={drawParameters.station2en} onChange={(e) => setDrawParameters((prev) => ({ ...prev, station2en: e.target.value }))} />
							</label>
							<label>
								<Toggle
									value={drawParameters.doUseHuaWenXinWei2}
									onChange={(value) => {
										setDrawParameters((prev) => ({ ...prev, doUseHuaWenXinWei2: value }));
									}}
								/>
								<span>
									{t('editor.cr.jisuanjikepiao2010.stationInfo.useWeibeiti.useText')}
									<span className={HuawenXinwei.className}>{t('editor.cr.jisuanjikepiao2010.stationInfo.useWeibeiti.weibeitiText')}</span>
									<DescriptionButton modalTitle={t('editor.cr.jisuanjikepiao2010.stationInfo.useWeibeiti.weibeitiText')}>
										<p>{t('editor.cr.jisuanjikepiao2010.stationInfo.useWeibeiti.desc1')}</p>
										<p>{t('editor.cr.jisuanjikepiao2010.stationInfo.useWeibeiti.desc2')}</p>
									</DescriptionButton>
								</span>
							</label>
						</div>
						<div className="flex flex-wrap gap-2">
							<label>
								<Toggle
									value={drawParameters.doShowZhan}
									onChange={(value) => {
										setDrawParameters((prev) => ({ ...prev, doShowZhan: value }));
									}}
								/>
								<span>{t('editor.common.stationInfo.showTheTextOfStation')}</span>
							</label>
							<label>
								<Toggle
									value={drawParameters.doShowEnglish}
									onChange={(value) => {
										setDrawParameters((prev) => ({ ...prev, doShowEnglish: value }));
									}}
								/>
								<span>{t('editor.common.stationInfo.showForeignLanguageStationName')}</span>
							</label>
						</div>
					</TitleContainer>

					<TitleContainer title={t('editor.common.trainInfo.title')} className="flex flex-wrap gap-2">
						<label className="ticket-form-label">
							{t('editor.cr.jisuanjikepiao2010.trainInfo.routeIdentifier')}
							<div className="flex gap-4 items-center flex-wrap">
								<input value={drawParameters.routeIdentifier} onChange={(e) => setDrawParameters((prev) => ({ ...prev, routeIdentifier: e.target.value }))} />
								<label className="">
									<Toggle
										value={drawParameters.routeIdentifier.substring(0, 1) === '0' ? true : false}
										onChange={(value) => {
											if (value) {
												if (drawParameters.routeIdentifier.substring(0, 1) !== '0') {
													setDrawParameters((prev) => ({ ...prev, routeIdentifier: '0' + prev.routeIdentifier }));
												}
											} else {
												if (drawParameters.routeIdentifier.substring(0, 1) === '0') {
													setDrawParameters((prev) => ({ ...prev, routeIdentifier: prev.routeIdentifier.substring(1, prev.routeIdentifier.length) }));
												}
											}
										}}
									/>
									<span>{t('editor.common.trainInfo.returnTrain')}</span>
								</label>
							</div>
						</label>
						<PrettyInputRadioGroup
							list={trainTypeOptions.map((type) => {
								return {
									value: type.value,
									title: (
										<span>
											{type.value}
											<span className="text-[10px]">{type.desc}</span>
										</span>
									),
								};
							})}
							value={
								trainTypeArray.includes(
									drawParameters.routeIdentifier.substring(
										drawParameters.routeIdentifier.substring(0, 1) === '0' ? 1 : 0,
										drawParameters.routeIdentifier.substring(0, 1) === '0' ? 2 : 1
									)
								)
									? drawParameters.routeIdentifier.substring(
											drawParameters.routeIdentifier.substring(0, 1) === '0' ? 1 : 0,
											drawParameters.routeIdentifier.substring(0, 1) === '0' ? 2 : 1
									  )
									: ''
							}
							onChange={(value: string) => {
								const routeIdentifierFirstChar = drawParameters.routeIdentifier.substring(
									drawParameters.routeIdentifier.substring(0, 1) === '0' ? 1 : 0,
									drawParameters.routeIdentifier.substring(0, 1) === '0' ? 2 : 1
								);
								if (trainTypeArray.includes(routeIdentifierFirstChar)) {
									const routeIdentifierNumbersChar = drawParameters.routeIdentifier.substring(
										drawParameters.routeIdentifier.substring(0, 1) === '0' ? 2 : 1,
										drawParameters.routeIdentifier.length
									);
									setDrawParameters((prev) => ({ ...prev, routeIdentifier: (prev.routeIdentifier.substring(0, 1) === '0' ? '0' : '') + value + routeIdentifierNumbersChar }));
								} else {
									setDrawParameters((prev) => ({ ...prev, routeIdentifier: value + prev.routeIdentifier }));
								}
							}}
							placeholder={t('editor.cr.jisuanjikepiao2010.trainInfo.pukepukuaiOrCustom')}
						/>
						<label className="ticket-form-label">
							{t('editor.common.trainInfo.departureDate')}
							<input
								type="date"
								value={drawParameters.date}
								onChange={(e) => {
									const value = e.target.value;
									setDrawParameters((prev) => ({
										...prev,
										date: value,
									}));
								}}
							/>
						</label>
						<label className="ticket-form-label">
							{t('editor.common.trainInfo.departureTime')}
							<input type="time" value={drawParameters.time} onChange={(e) => setDrawParameters((prev) => ({ ...prev, time: e.target.value }))} />
						</label>
						<Divider />
						<label className="ticket-form-label">
							<div className="flex gap-2">
								{t('editor.common.trainInfo.carriage')}
								<label className="flex items-center text-[12px]">
									<input
										type="checkbox"
										checked={drawParameters.noCarriage}
										onChange={(e) => {
											setDrawParameters((prev) => ({ ...prev, noCarriage: e.target.checked }));
										}}
									/>
									<span>{t('editor.common.trainInfo.noCarriage')}</span>
								</label>
							</div>
							<input value={drawParameters.carriage} onChange={(e) => setDrawParameters((prev) => ({ ...prev, carriage: e.target.value }))} />
						</label>
						<label className="ticket-form-label">
							{t('editor.common.trainInfo.seatNo')}

							<div>
								<input className="w-full" value={drawParameters.seat1} onChange={(e) => setDrawParameters((prev) => ({ ...prev, seat1: e.target.value }))} />

								<PrettyInputRadioGroup
									list={[
										{ value: '无座', title: '无座' },
										{ value: '无号', title: '无号' },
										{ value: '准乘', title: '准乘' },
										{ value: '不对号入座', title: '不对号入座' },
										{ value: '', title: '正常' },
									]}
									value={drawParameters.seatStatus}
									onChange={(value: string) => {
										setDrawParameters((prev) => ({ ...prev, seatStatus: value }));
									}}
									doNotShowInputBox
								/>
							</div>
						</label>
						<label className="ticket-form-label">
							{t('editor.common.trainInfo.seat2')}
							<PrettyInputRadioGroup
								list={[
									{ value: 'A', title: 'A' },
									{ value: 'B', title: 'B' },
									{ value: 'C', title: 'C' },
									{ value: 'D', title: 'D' },
									{ value: 'E', title: 'E' },
									{ value: 'F', title: 'F' },
								]}
								value={drawParameters.seat2}
								onChange={(value: string) => {
									setDrawParameters((prev) => ({ ...prev, seat2: value }));
								}}
							/>
						</label>
						<label className="ticket-form-label">
							{t('editor.cr.jisuanjikepiao2010.trainInfo.seat3')}
							<div className="flex gap-3 flex-wrap">
								<PrettyInputRadioGroup
									list={[
										{ value: '上铺', title: '上铺' },
										{ value: '中铺', title: '中铺' },
										{ value: '下铺', title: '下铺' },
										{ value: '上层', title: '上层' },
										{ value: '下层', title: '下层' },
									]}
									value={drawParameters.seat3}
									onChange={(value: string) => {
										setDrawParameters((prev) => ({ ...prev, seat3: value }));
									}}
								/>
							</div>
						</label>
						<label className="ticket-form-label">
							{t('editor.cr.jisuanjikepiao2010.trainInfo.coolerType')}
							<div className="flex gap-3 flex-wrap">
								<PrettyInputRadioGroup
									list={[
										{ value: '新空调', title: '新空调' },
										{ value: '空调', title: '空调' },
										{ value: '', title: '空' },
									]}
									value={drawParameters.seatClass.startsWith('空调') ? '空调' : drawParameters.seatClass.startsWith('新空调') ? '新空调' : ''}
									onChange={(value: string) => {
										let seatClassMain = '';
										if (drawParameters.seatClass.startsWith('空调')) {
											seatClassMain = drawParameters.seatClass.replace('空调', '').trim();
										} else if (drawParameters.seatClass.startsWith('新空调')) {
											seatClassMain = drawParameters.seatClass.replace('新空调', '').trim();
										} else {
											seatClassMain = drawParameters.seatClass;
										}
										setDrawParameters((prev) => ({ ...prev, seatClass: value + seatClassMain }));
									}}
								/>
							</div>
						</label>
						<label className="ticket-form-label">
							{t('editor.common.trainInfo.seatClass')}
							<PrettyInputRadioGroup
								list={seatType.map((seatTypeItem) => {
									return { value: seatTypeItem, title: seatTypeItem };
								})}
								value={
									drawParameters.seatClass.startsWith('空调')
										? drawParameters.seatClass.replace('空调', '').trim()
										: drawParameters.seatClass.startsWith('新空调')
										? drawParameters.seatClass.replace('新空调', '').trim()
										: drawParameters.seatClass
								}
								onChange={(value: string) => {
									// 席別を変えても、利用者が入力した座席番号・号車などの
									// 他のフィールドは破壊しない（互換性のない値だけを整理する）
									const isSleeperSeat = sleepingCarSeatType.includes(value);
									setDrawParameters((prev) => {
										const next = { ...prev, seatClass: value };
										if (isSleeperSeat) {
											// 寝台券に A〜F の座席記号は存在しない
											if (/^[A-Fa-f]$/.test(prev.seat2)) next.seat2 = '';
											if (prev.seat3 === '') next.seat3 = '下铺';
										} else if (['上铺', '中铺', '下铺', '上层', '下层'].includes(prev.seat3)) {
											next.seat3 = '';
										}
										return next;
									});
								}}
							/>
						</label>
					</TitleContainer>

					<TitleContainer title={t('editor.common.purchaseInfo.title')} className="flex flex-wrap">
						<label className="ticket-form-label">
							{t('editor.common.purchaseInfo.price')} {drawParameters.isHKWestKowloonStyle ? 'HK＄' : '￥'}
							<input
								value={drawParameters.price}
								onChange={(e) => setDrawParameters((prev) => ({ ...prev, price: e.target.value }))}
								onBlur={() =>
									setDrawParameters((prev) => {
										const p = normalizeRailwayPrice(prev.price);
										return p && p !== prev.price ? { ...prev, price: p } : prev;
									})
								}
							/>
						</label>
						<label className="ticket-form-label">
							{t('editor.common.purchaseInfo.soldPlace')}
							<input className="" value={drawParameters.soldplace} onChange={(e) => { setSoldplaceAuto(false); setDrawParameters((prev) => ({ ...prev, soldplace: e.target.value })); }} />
							<span className="text-[11px] text-gray-500 flex items-center gap-1">
								<input
									type="checkbox"
									checked={soldplaceAuto}
									onChange={(e) => {
										const on = e.target.checked;
										setSoldplaceAuto(on);
										if (on) setDrawParameters((prev) => ({ ...prev, soldplace: prev.station1 }));
									}}
								/>
								跟随发站
							</span>
						</label>
						<label className="ticket-form-label">
							{t('editor.common.purchaseInfo.turnstile')}
							<div className="flex items-center gap-1 flex-wrap">
								<input className="" value={drawParameters.turnstile} onChange={(e) => setDrawParameters((prev) => ({ ...prev, turnstile: e.target.value }))} />
								<button
									type="button"
									className="text-[11px] whitespace-nowrap"
									title="按当前车次、发站、发车日期查询 RailGo 检票口并填入；也可以直接手动改输入框"
									disabled={gateLoading}
									onClick={(e) => {
										e.preventDefault();
										e.stopPropagation();
										void lookupGate();
									}}
								>
									{gateLoading ? '查询中…' : '查检票口'}
								</button>
							</div>
							{gateCandidates.length > 0 && (
								<span className="text-[11px] text-gray-500 flex flex-wrap items-center gap-1">
									候选：
									{gateCandidates.map((c) => (
										<button
											type="button"
											key={c}
											className="text-[11px] underline"
											title={`填入「${gateShortLabel(c)}」`}
											onClick={(e) => {
												e.preventDefault();
												e.stopPropagation();
												setDrawParameters((prev) => ({ ...prev, turnstile: gateShortLabel(c) }));
												setGateHint(`已选用检票口「${gateShortLabel(c)}」；之后仍可手动修改`);
											}}
										>
											{gateShortLabel(c)}
										</button>
									))}
								</span>
							)}
							{gateHint && <span className="text-[11px] text-gray-500 whitespace-normal max-w-[260px]">{gateHint}</span>}
							<div className="flex flex-wrap items-center gap-1 text-[11px] text-gray-500">
								<span>检票前缀</span>
								<input
									className="menu-input w-[90px]"
									value={drawParameters.turnstilePrefix ?? '检票:'}
									placeholder="留空只显示检票口"
									onChange={(e) => setDrawParameters((prev) => ({ ...prev, turnstilePrefix: e.target.value }))}
								/>
								<button
									type="button"
									className="text-[11px]"
									title="恢复默认前缀「检票:」"
									onClick={(e) => {
										e.preventDefault();
										e.stopPropagation();
										setDrawParameters((prev) => ({ ...prev, turnstilePrefix: '检票:' }));
									}}
								>
									默认
								</button>
								<span>留空则只显示检票口，也可改成别的文字；检票口留空/退票费时整段不显示</span>
							</div>
						</label>
						<label className="ticket-form-label">
							{t('editor.cr.jisuanjikepiao2010.purchaseInfo.rightUpContentText')}
							<div className="flex items-center flex-wrap">
								<PrettyInputRadioGroup
									list={[
										{ value: RightUpContentType.None, title: t('editor.cr.jisuanjikepiao2010.purchaseInfo.rightUpContentTextNotShow') },
										{ value: RightUpContentType.SoldPlace, title: '售票站' },
										{ value: RightUpContentType.Turnstile, title: '检票口' },
										{ value: RightUpContentType.International, title: '国际联运' },
									]}
									value={drawParameters.rightUpContentType}
									onChange={(value: string) => {
										setDrawParameters((prev) => ({ ...prev, rightUpContentType: value as RightUpContentType }));
									}}
									placeholder={t('SaveImageModal.customizeSizeTab.buttonTitle')}
								/>

								<label>
									<Toggle
										value={drawParameters.showSoldPlaceDown}
										onChange={(value) => {
											setDrawParameters((prev) => ({ ...prev, showSoldPlaceDown: value }));
										}}
									/>
									<span>{t('editor.cr.jisuanjikepiao2010.purchaseInfo.showSoldPlaceDown')}</span>
								</label>
							</div>
						</label>
						<label className="ticket-form-label">
							{t('editor.cr.jisuanjikepiao2010.purchaseInfo.purchaseCertType')}
							<PrettyInputRadioGroup
								list={purchaseCertTypeList}
								value={purchaseCertType}
								onChange={(value: string) => {
									setPurchaseCertType(value);
								}}
								placeholder={t('SaveImageModal.customizeSizeTab.buttonTitle')}
							/>
						</label>
						<label className="ticket-form-label">
							{t('editor.cr.jisuanjikepiao2010.purchaseInfo.purchasePassportCode')}
							<PrettyInputRadioGroup
								list={purchasePassportNationList}
								value={purchasePassportCode}
								onChange={(value: string) => {
									setPurchasePassportCode(value);
								}}
								placeholder={t('SaveImageModal.customizeSizeTab.buttonTitle')}
							/>
						</label>

						<label className="ticket-form-label">
							{t('editor.cr.jisuanjikepiao2010.purchaseInfo.passengerIdNumber')}
							<input value={drawParameters.idNumber} onChange={(e) => setDrawParameters((prev) => ({ ...prev, idNumber: e.target.value }))} />
						</label>
						<label className="ticket-form-label">
							{t('editor.cr.jisuanjikepiao2010.purchaseInfo.passengerName')}
							<div>
								<input value={drawParameters.passenger} onChange={(e) => setDrawParameters((prev) => ({ ...prev, passenger: e.target.value }))} />
								<label>
									<Toggle
										value={drawParameters.doShowPassenger}
										onChange={(value) => {
											setDrawParameters((prev) => ({ ...prev, doShowPassenger: value }));
										}}
									/>
									<span>{t('editor.cr.jisuanjikepiao2010.purchaseInfo.showPassengerInfo')}</span>
								</label>
							</div>
						</label>
						<label className="ticket-form-label">
							<div>
								{t('editor.common.purchaseInfo.purchaseMethod')}
								<DescriptionButton>
									<div className="flex flex-row gap-1 flex-wrap">
										{Object.entries(
											purchaseMethodList.reduce<Record<string, PurchaseMethod[]>>((acc, item) => {
												(acc[item.type] ||= []).push(item);
												return acc;
											}, {})
										).map(([type, items]) => (
											<div key={type} className="w-full">
												<div className="text-sm font-semibold mt-2 mb-1">{t(type)}</div>
												<div className="flex flex-wrap gap-2">
													{items.map((purchaseMethodItem) => {
														return (
															<label key={purchaseMethodItem.type + '_' + purchaseMethodItem.title} className="flex items-center gap-2">
																<span
																	className={
																		purchaseMethodItem.title.length === 1
																			? 'border-black flex justify-center items-center border rounded-[20px] text-[13px] w-[18px] h-[18px]'
																			: ''
																	}
																>
																	{purchaseMethodItem.title}
																</span>
																<span className="text-[12px] text-[#242424]">{t(purchaseMethodItem.desc)}</span>
															</label>
														);
													})}
												</div>
											</div>
										))}
									</div>
								</DescriptionButton>
							</div>
							<div className="flex flex-row gap-1 flex-wrap">
								{Object.entries(
									purchaseMethodList.reduce<Record<string, PurchaseMethod[]>>((acc, item) => {
										(acc[item.type] ||= []).push(item);
										return acc;
									}, {})
								).map(([type, items]) => (
									<div key={type} className="w-full">
										<div className="text-sm font-semibold mt-1">{t(type)}</div>
										<div className="flex flex-wrap gap-1">
											{items.map((purchaseMethodItem) => {
												const isChecked = drawParameters.purchaseMethod.some((pm) => pm === purchaseMethodItem.title);
												return (
													<label title={t(purchaseMethodItem.desc)} key={purchaseMethodItem.type + '_' + purchaseMethodItem.title} className="flex items-center">
														<input
															type="checkbox"
															checked={isChecked}
															onChange={() => {
																if (isChecked) {
																	setDrawParameters((prev) => ({
																		...prev,
																		purchaseMethod: prev.purchaseMethod.filter((j) => !(j === purchaseMethodItem.title)),
																	}));
																} else {
																	setDrawParameters((prev) => ({ ...prev, purchaseMethod: [...prev.purchaseMethod, purchaseMethodItem.title] }));
																}
															}}
														/>
														<span
															className={
																drawParameters.doPurchaseMethodHaveCircle
																	? purchaseMethodItem.title.length === 1
																		? 'border-black flex justify-center items-center border rounded-[20px] text-[13px] w-[18px] h-[18px]'
																		: ''
																	: ''
															}
														>
															{purchaseMethodItem.title}
														</span>
													</label>
												);
											})}
										</div>
									</div>
								))}
								<label>
									<Toggle
										value={drawParameters.doPurchaseMethodHaveCircle}
										onChange={(value) => {
											setDrawParameters((prev) => ({ ...prev, doPurchaseMethodHaveCircle: value }));
										}}
									/>
									<span>{t('editor.cr.jisuanjikepiao2010.purchaseInfo.addCircleToPurchaseMethod')}</span>
								</label>
							</div>
						</label>
						<Divider />
						<label className="ticket-form-label border-t-[solid_1px_#ccc]">
							{t('editor.cr.jisuanjikepiao2010.purchaseInfo.info1.text')}
							<div className="flex gap-3 flex-wrap">
								<PrettyInputRadioGroup
									list={[
										{
											value: `${drawParameters.info1TrainType}经由${drawParameters.info1from}至${drawParameters.info1to}`,
											title: (
												<div>
													<span className="bg-black text-white p-[2px] mr-1">通票</span>
													<input
														type="text"
														value={drawParameters.info1TrainType}
														placeholder={t('editor.cr.jisuanjikepiao2010.purchaseInfo.info1.inputBox1')}
														onChange={(e) => {
															const val = e.target.value;
															setDrawParameters((prev) => ({ ...prev, info1TrainType: val }));
														}}
														className="border w-16"
													/>
													经由
													<input
														type="text"
														value={drawParameters.info1from}
														placeholder={t('editor.cr.jisuanjikepiao2010.purchaseInfo.info1.inputBox2')}
														onChange={(e) => {
															const val = e.target.value;
															setDrawParameters((prev) => ({ ...prev, info1from: val }));
														}}
														className="border w-24"
													/>
													至
													<input
														type="text"
														value={drawParameters.info1to}
														placeholder={t('editor.cr.jisuanjikepiao2010.purchaseInfo.info1.inputBox3')}
														onChange={(e) => {
															const val = e.target.value;
															setDrawParameters((prev) => ({ ...prev, info1to: val }));
														}}
														className="border w-16"
													/>
												</div>
											),
										},
										...info1List.map((info1Title) => {
											return {
												value: info1Title,
												title: info1Title,
											};
										}),
									]}
									value={drawParameters.info1}
									onChange={(value: string) => {
										setDrawParameters((prev) => ({ ...prev, info1: value }));
									}}
								/>
							</div>
						</label>
						<Divider />
						<label className="ticket-form-label border-t-[#ccc_!important]">
							{t('editor.cr.jisuanjikepiao2010.purchaseInfo.info2')}
							{is2027 ? (
								<div className="flex flex-col gap-1 w-full">
									<textarea
										name="info2"
										className="border rounded px-2 py-1 text-[12px] w-[460px] max-w-full"
										rows={3}
										value={drawParameters.info2}
										placeholder="经由: 京津城际 京沪高铁 沪宁城际（支持换行；一行放不下会自动折行）"
										onChange={(e) => setDrawParameters((prev) => ({ ...prev, info2: e.target.value }))}
									/>
									<div className="flex flex-wrap gap-2 text-[11px] items-center">
										<span className="text-gray-500">快捷：</span>
										<button
											type="button"
											className="underline"
											onClick={() =>
												setDrawParameters((prev) => {
													const v = (prev.info2 ?? '').trim();
													return { ...prev, info2: v ? (v.includes('京津城际') ? v : v + ' ' + JINGJIN_ROUTE_INFO2) : JINGJIN_ROUTE_INFO2 };
												})
											}
										>
											加注 经由: 京津城际
										</button>
										{info2List.map((item) => (
											<button
												key={item}
												type="button"
												className="underline"
												onClick={() =>
													setDrawParameters((prev) => {
														const v = (prev.info2 ?? '').trim();
														return { ...prev, info2: v ? (v.includes(item) ? v : v + ' ' + item) : item };
													})
												}
											>
												{item}
											</button>
										))}
									</div>
									<span className="text-[11px] text-gray-500">
										2027：输入京津城际本线车次会自动加注「经由: 京津城际」；换行后从「经由: 」冒号+空格后对齐，信息3 自动下移
									</span>
								</div>
							) : (
								<div className="flex gap-3 flex-wrap">
									<PrettyInputRadioGroup
										name="info2"
										list={info2List.map((item) => ({ title: item, value: item }))}
										value={drawParameters.info2}
										onChange={(value: string) => {
											setDrawParameters((prev) => ({ ...prev, info2: value }));
										}}
									/>
								</div>
							)}
						</label>
						<Divider />
						<label className="ticket-form-label border-t-[solid_1px_#ccc]">
							{t('editor.cr.jisuanjikepiao2010.purchaseInfo.info3')}
							<div className="flex gap-3 flex-wrap">
								<PrettyInputRadioGroup
									name="info3"
									list={(is2027 ? [...CR_TRAIN_TYPE_NAMES_2027, ...info3List] : info3List).map((item) => ({ title: item, value: item }))}
									value={drawParameters.info3}
									onChange={(value: string) => {
										setDrawParameters((prev) => ({ ...prev, info3: value }));
									}}
								/>
							</div>
						</label>
					</TitleContainer>
					<TitleContainer title={t('editor.cr.jisuanjikepiao2010.ticketNoInfo.title')} className="flex flex-wrap">
						<label className="ticket-form-label">
							{t('editor.common.ticketNoInfo.ticketNo')}
							<div className="flex">
								<input className="text-red-500 w-full" value={drawParameters.ticketNo} onChange={(e) => setDrawParameters((prev) => ({ ...prev, ticketNo: e.target.value }))} />
								<button
									onClick={() => {
										setDrawParameters((prev) => ({ ...prev, ticketNo: getRandomCRTicketNo() }));
									}}
								>
									<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
										<path fillRule="evenodd" d="M8 3a5 5 0 1 0 4.546 2.914.5.5 0 0 1 .908-.417A6 6 0 1 1 8 2z" />
										<path d="M8 4.466V.534a.25.25 0 0 1 .41-.192l2.36 1.966c.12.1.12.284 0 .384L8.41 4.658A.25.25 0 0 1 8 4.466" />
									</svg>
								</button>
							</div>
						</label>
						<label className="ticket-form-label">
							{t('editor.cr.jisuanjikepiao2010.ticketNoInfo.ticketSerialCode')}
							<div>
								<input className="w-full" value={drawParameters.serialCode} onChange={(e) => { setTmisAuto(false); setTmisHint('已手动编辑串号：不再自动跟随发站（点「自动生成串号」恢复）'); setDrawParameters((prev) => ({ ...prev, serialCode: e.target.value })); }} />
								<div className="flex flex-col">
									<div className="flex flex-wrap">
										<label className="flex flex-col">
											TMIS
											<input className="w-[80px]" value={TMIS} onChange={(e) => { setTMIS(e.target.value); setTmisAuto(false); setTmisHint('已手动填写 TMIS：不再跟随发站（点「自动生成串号」恢复）'); }} />
											<span className="text-[11px] text-gray-500 flex items-center gap-1">
												<input
													type="checkbox"
													checked={tmisAuto}
													onChange={(e) => {
														const on = e.target.checked;
														setTmisAuto(on);
														if (on) autoGenerateSerial();
														else setTmisHint('已改为手动 TMIS，不再跟随发站');
													}}
												/>
												跟随发站
											</span>
										</label>
										<label className="flex flex-col">
											{t('editor.cr.jisuanjikepiao2010.purchaseInfo.machineNo')}
											<input className="w-[80px]" value={machineNo} onChange={(e) => setMachineNo(e.target.value)} />
										</label>
										<label className="flex flex-col">
											{t('editor.cr.jisuanjikepiao2010.purchaseInfo.purchaseDate')}
											<input className="w-[80px]" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} />
										</label>
										<label className="flex flex-col">
											<div className="flex items-center">
												{t('editor.common.ticketNoInfo.ticketNo')}
												<button
													className="m-0"
													onClick={() => {
														setDrawParameters((prev) => ({ ...prev, ticketNo: getRandomCRTicketNo() }));
													}}
												>
													<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
														<path fillRule="evenodd" d="M8 3a5 5 0 1 0 4.546 2.914.5.5 0 0 1 .908-.417A6 6 0 1 1 8 2z" />
														<path d="M8 4.466V.534a.25.25 0 0 1 .41-.192l2.36 1.966c.12.1.12.284 0 .384L8.41 4.658A.25.25 0 0 1 8 4.466" />
													</svg>
												</button>
											</div>
											<div className="flex">
												<input
													className="text-red-500 w-[130px]"
													value={drawParameters.ticketNo}
													onChange={(e) => setDrawParameters((prev) => ({ ...prev, ticketNo: e.target.value }))}
												/>
											</div>
										</label>
										<label className="flex flex-col">
											{t('editor.cr.jisuanjikepiao2010.purchaseInfo.purchaseCertType')}
											<input className="w-[120px]" value={purchaseCertType} onChange={(e) => setPurchaseCertType(e.target.value)} />
										</label>
										<label className="flex flex-col">
											{t('editor.cr.jisuanjikepiao2010.purchaseInfo.purchasePassportCode')}
											<input className="w-[80px]" value={purchasePassportCode} onChange={(e) => setPurchasePassportCode(e.target.value)} />
										</label>
										<label className="flex flex-col justify-end">
											<button
												className="text-[12px] whitespace-nowrap"
												title="按出发站的 TMIS 站码 + 今日财收日期自动生成串号"
												onClick={() => {
													autoGenerateSerial();
												}}
											>
												自动生成串号
											</button>
										</label>
										{tmisHint && <span className="text-[11px] text-gray-500 w-full">{tmisHint} <a href={`${API_PREFIX}/tmis-editor.html`} target="_blank" rel="noreferrer" className="underline text-blue-600">站码库维护</a></span>}
									</div>
									<div>
										<label className="">
											{t('editor.cr.jisuanjikepiao2010.purchaseInfo.purchaseCertType')}
											<PrettyInputRadioGroup
												list={purchaseCertTypeList}
												value={purchaseCertType}
												onChange={(value: string) => {
													setPurchaseCertType(value);
												}}
												placeholder={t('SaveImageModal.customizeSizeTab.buttonTitle')}
											/>
										</label>
										<label className="">
											{t('editor.cr.jisuanjikepiao2010.purchaseInfo.purchasePassportCode')}
											<PrettyInputRadioGroup
												list={purchasePassportNationList}
												value={purchasePassportCode}
												onChange={(value: string) => {
													setPurchasePassportCode(value);
												}}
												placeholder={t('SaveImageModal.customizeSizeTab.buttonTitle')}
											/>
										</label>
									</div>
								</div>
							</div>
						</label>
						<label className="ticket-form-label">
							<div>
								<label>
									<span>{t('editor.cr.jisuanjikepiao2010.ticketNoInfo.qrCodeText')}</span>
									<Toggle
										value={drawParameters.doShowQRCode}
										onChange={(value) => {
											setDrawParameters((prev) => ({ ...prev, doShowQRCode: value }));
										}}
									/>
								</label>
							</div>
							<textarea className="w-full h-[100px]" value={drawParameters.qrCodeText} onChange={(e) => setDrawParameters((prev) => ({ ...prev, qrCodeText: e.target.value }))} />
						</label>
						<label className="ticket-form-label">
							<div>
								<label>
									<span>{t('editor.cr.jisuanjikepiao2010.ticketNoInfo.message')}</span>
									<Toggle
										value={drawParameters.doShowMessage}
										onChange={(value) => {
											setDrawParameters((prev) => ({ ...prev, doShowMessage: value }));
										}}
									/>
								</label>
							</div>
							<div>
								<textarea className="w-full h-[100px]" value={drawParameters.message} onChange={(e) => setDrawParameters((prev) => ({ ...prev, message: e.target.value }))} />

								<label>
									<span>{t('editor.cr.jisuanjikepiao2010.ticketNoInfo.showMessageBorder')}</span>
									<Toggle
										value={drawParameters.showMessageBorder}
										onChange={(value) => {
											setDrawParameters((prev) => ({ ...prev, showMessageBorder: value }));
										}}
									/>
								</label>
								<PrettyInputRadioGroup
									list={[
										{ value: TextAlign.Left.toString(), title: t('editor.cr.jisuanjikepiao2010.ticketNoInfo.align.left') },
										{ value: TextAlign.Center.toString(), title: t('editor.cr.jisuanjikepiao2010.ticketNoInfo.align.center') },
										{ value: TextAlign.Right.toString(), title: t('editor.cr.jisuanjikepiao2010.ticketNoInfo.align.right') },
										{ value: TextAlign.JustifyBetween.toString(), title: t('editor.cr.jisuanjikepiao2010.ticketNoInfo.align.justifyBetween') },
										{ value: TextAlign.JustifyEvenly.toString(), title: t('editor.cr.jisuanjikepiao2010.ticketNoInfo.align.justifyEvenly') },
										{ value: TextAlign.JustifyAround.toString(), title: t('editor.cr.jisuanjikepiao2010.ticketNoInfo.align.justifyAround') },
									]}
									value={drawParameters.messageAlign.toString()}
									onChange={(value: string) => {
										setDrawParameters((prev) => ({ ...prev, messageAlign: Number(value) as TextAlign }));
									}}
									placeholder={t('SaveImageModal.customizeSizeTab.buttonTitle')}
									doNotShowInputBox
								/>
								<p>{t('editor.cr.jisuanjikepiao2010.ticketNoInfo.presetText')}</p>
								<PrettyInputRadioGroup
									list={messageList.map((messageListItem) => {
										return { value: messageListItem, title: messageListItem.text };
									})}
									value={messageList.find((item) => item.text === drawParameters.message)}
									onChange={(value: (typeof messageList)[0]) => {
										setDrawParameters((prev) => ({ ...prev, message: value.text, messageAlign: value.align, showMessageBorder: value.showBorder }));
									}}
									placeholder={t('SaveImageModal.customizeSizeTab.buttonTitle')}
									doNotShowInputBox
								/>
							</div>
						</label>
					</TitleContainer>
					<OcrImportModal show={showOcrModal} onClose={() => setShowOcrModal(false)} onApply={applyOcrResult} />
				</div>
			}
		/>
	);
}

'use client';

import { useContext, useEffect, useRef, useState } from 'react';
import TicketEditorTemplate from '../../TicketEditorCompo/TicketEditorTemplate';
import TitleContainer from '../../InfrastructureCompo/TitleContainer';
import Toggle from '../../InfrastructureCompo/Toggle';
import { AppContext } from '@/app/app';
import { useLocale } from '@/utils/hooks/useLocale';
import { useSearchParams } from 'next/navigation';
import { drawCRHistoricalTicket } from './draw';
import { CRHistoricalDrawParameters } from './type';
import { decodeCRHistoricalParams } from './utils';
import { getHistoricalInitialValues, getHistoricalStyle, HISTORICAL_MESSAGES } from './value';

const Field = ({ label, value, onChange, type = 'text' }: { label: string; value: string; onChange: (v: string) => void; type?: string }) => (
	<label className="ticket-form-label">
		{label}
		<input type={type} value={value} onChange={(e) => onChange(e.target.value)} />
	</label>
);

export default function CRHistoricalTicket() {
	const { t } = useLocale();
	const searchParams = useSearchParams();
	const { selectedTicketId, editingTicketData, copyEditingTicketDataToDrawParameters, setCopyEditingTicketDataToDrawParameters, setEditingTicketData } = useContext(AppContext);

	const styleId = Math.min(Math.max(Number(selectedTicketId) || 0, 0), 3);
	const style = getHistoricalStyle(styleId);

	const canvasRef = useRef<HTMLCanvasElement>(null);
	const ctxRef = useRef<CanvasRenderingContext2D | null>(null);

	const [drawParameters, setDrawParameters] = useState<CRHistoricalDrawParameters>(() => {
		const dataParam = searchParams.get('data');
		if (dataParam) {
			try {
				const decoded = decodeCRHistoricalParams(dataParam);
				return { ...getHistoricalInitialValues(styleId), ...decoded, style: styleId };
			} catch {}
		}
		return getHistoricalInitialValues(styleId);
	});

	useEffect(() => {
		if (copyEditingTicketDataToDrawParameters && editingTicketData) {
			setDrawParameters({ ...editingTicketData, style: styleId });
			setCopyEditingTicketDataToDrawParameters(false);
		}
	}, [copyEditingTicketDataToDrawParameters]);

	useEffect(() => {
		setEditingTicketData(drawParameters);
	}, [drawParameters]);

	const drawTicket = () => {
		drawCRHistoricalTicket(canvasRef.current, canvasRef.current?.width || style.canvas[0], canvasRef.current?.height || style.canvas[1], ctxRef.current, drawParameters);
	};

	useEffect(() => {
		drawTicket();
	}, [drawParameters]);

	const set = (key: keyof CRHistoricalDrawParameters, value: any) => setDrawParameters((prev) => ({ ...prev, [key]: value }));

	return (
		<TicketEditorTemplate
			onCanvasLoad={(canvas, ctx) => {
				canvasRef.current = canvas;
				ctxRef.current = ctx;
				drawTicket();
			}}
			canvasWidth={style.canvas[0]}
			canvasHeight={style.canvas[1]}
			canvasBorderRadius={style.id === 0 ? 4 : 0}
			canvasShowShandow
			scaleXWidth={style.canvas[0]}
			scaleYWidth={style.canvas[1]}
			ticketData={drawParameters}
			saveFilename={`ticket_${style.name}_${drawParameters.station1}-${drawParameters.station2}`}
			form={
				<div className="flex flex-col m-4">
					<div className="mb-2 p-2 bg-[#f7f7f7] border border-[#e0e0e0] rounded text-[12px] text-gray-600">
						<b>{style.name}</b> — {style.description}（标准尺寸 {style.mm[0]} × {style.mm[1]} mm）
					</div>

					<TitleContainer title={t('editor.common.stationInfo.title')} className="flex flex-wrap gap-1">
						<Field label={t('editor.common.stationInfo.departure')} value={drawParameters.station1} onChange={(v) => set('station1', v)} />
						<Field label={t('editor.common.stationInfo.arrival')} value={drawParameters.station2} onChange={(v) => set('station2', v)} />
						<Field label={t('editor.common.trainInfo.routeIdentifier')} value={drawParameters.routeIdentifier} onChange={(v) => set('routeIdentifier', v)} />
						<Field label={t('editor.common.trainInfo.departureDate')} type="date" value={drawParameters.date} onChange={(v) => set('date', v)} />
						<Field label={t('editor.common.trainInfo.departureTime')} type="time" value={drawParameters.time} onChange={(v) => set('time', v)} />
					</TitleContainer>

					<TitleContainer title={t('editor.common.trainInfo.title')} className="flex flex-wrap gap-1">
						<Field label={t('editor.common.trainInfo.carriage')} value={drawParameters.carriage} onChange={(v) => set('carriage', v)} />
						<Field label={t('editor.common.trainInfo.seatNo')} value={drawParameters.seat1} onChange={(v) => set('seat1', v)} />
						<Field label={t('editor.common.trainInfo.seat2')} value={drawParameters.seat2} onChange={(v) => set('seat2', v)} />
						<Field label={t('editor.common.trainInfo.seat3')} value={drawParameters.seat3} onChange={(v) => set('seat3', v)} />
						<Field label={t('editor.common.trainInfo.seatClass')} value={drawParameters.seatClass} onChange={(v) => set('seatClass', v)} />
						<Field label={t('editor.common.purchaseInfo.price')} value={drawParameters.price} onChange={(v) => set('price', v)} />
					</TitleContainer>

					<TitleContainer title={t('editor.common.purchaseInfo.title')} className="flex flex-wrap gap-1">
						<Field label={t('editor.cr.jisuanjikepiao2010.purchaseInfo.passengerName')} value={drawParameters.passenger} onChange={(v) => set('passenger', v)} />
						<Field label={t('editor.cr.jisuanjikepiao2010.purchaseInfo.passengerIdNumber')} value={drawParameters.idNumber} onChange={(v) => set('idNumber', v)} />
						<Field label={t('editor.common.ticketNoInfo.ticketNo')} value={drawParameters.ticketNo} onChange={(v) => set('ticketNo', v)} />
						<Field label={t('editor.cr.jisuanjikepiao2010.ticketNoInfo.ticketSerialCode')} value={drawParameters.serialCode} onChange={(v) => set('serialCode', v)} />
					</TitleContainer>

					<TitleContainer title={'票面文字与字体'} className="flex flex-wrap gap-1">
						<Field label={'标题'} value={drawParameters.headerTitle} onChange={(v) => set('headerTitle', v)} />
						<Field label={'副标题 / 券种'} value={drawParameters.headerSubtitle} onChange={(v) => set('headerSubtitle', v)} />
						<Field label={'站名后缀'} value={drawParameters.stationSuffix} onChange={(v) => set('stationSuffix', v)} />
						<Field label={'站间分隔符'} value={drawParameters.arrowText} onChange={(v) => set('arrowText', v)} />
						<Field label={'价格单位'} value={drawParameters.priceUnit} onChange={(v) => set('priceUnit', v)} />
						<Field label={'页脚文字'} value={drawParameters.footerNote} onChange={(v) => set('footerNote', v)} />
						<Field label={'二维码说明'} value={drawParameters.qrCaption} onChange={(v) => set('qrCaption', v)} />
						<label className="ticket-form-label">
							{'券面字体'}
							<select value={drawParameters.fontStyle} onChange={(e) => set('fontStyle', e.target.value)}>
								<option value="宋体">宋体（老票常用）</option>
								<option value="黑体">黑体（站名 / 400km 以上）</option>
								<option value="魏碑">魏碑（400km 以内站名）</option>
								<option value="楷体">楷体</option>
								<option value="点阵">点阵 / 等宽（1980 年代制票机）</option>
							</select>
						</label>
					</TitleContainer>

					<TitleContainer title={t('editor.cr.jisuanjikepiao2010.ticketNoInfo.message')} className="flex flex-wrap gap-1">
						<label className="ticket-form-label">
							{t('editor.cr.jisuanjikepiao2010.ticketNoInfo.message')}
							<select value={HISTORICAL_MESSAGES.includes(drawParameters.message) ? drawParameters.message : ''} onChange={(e) => set('message', e.target.value)}>
								<option value="">—</option>
								{HISTORICAL_MESSAGES.map((m) => (
									<option key={m} value={m}>
										{m}
									</option>
								))}
							</select>
						</label>
						<Field label={'自定义备注'} value={drawParameters.message} onChange={(v) => set('message', v)} />
						<div className="ticket-form-label">
							<span>{t('editor.common.ticketFace.watermark')}</span>
							<div className="flex items-center gap-1">
								<Toggle value={drawParameters.showWatermark} onChange={(v) => set('showWatermark', v)} />
								<input value={drawParameters.watermark} onChange={(e) => set('watermark', e.target.value)} />
							</div>
						</div>
						{style.id === 3 && (
							<>
								<Field label={t('editor.cr.jisuanjikepiao2010.ticketNoInfo.qrCodeText')} value={drawParameters.qrCodeText} onChange={(v) => set('qrCodeText', v)} />
								<label className="flex items-center gap-2">
									<Toggle value={drawParameters.doShowQRCode} onChange={(v) => set('doShowQRCode', v)} />
									<span>{t('editor.cr.jisuanjikepiao2010.ticketNoInfo.qrCodeText')}</span>
								</label>
							</>
						)}
					</TitleContainer>
				</div>
			}
		/>
	);
}

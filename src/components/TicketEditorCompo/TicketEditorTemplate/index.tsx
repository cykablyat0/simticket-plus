'use client';

import { JSX, useContext, useEffect, useRef, useState } from 'react';
import './index.css';
import TiltCanvas from '../TiltCanvas';
import Toggle from '../../InfrastructureCompo/Toggle';
import { useIsMobile } from '@/utils/hooks';
import clsx from 'clsx';
import { SaveImageModal } from '@/components/Modals/SaveImageModal';
import { useLocale } from '@/utils/hooks/useLocale';
import { AppContext } from '@/app/app';
import { useHint } from '@/components/InfrastructureCompo/HintProvider';
import { UploadTicketModal } from '@/components/Modals/UploadTicketModal';
import { CopyLinkModal } from '@/components/Modals/CopyLinkModal';
import { PrintModal } from '@/components/Modals/PrintModal';
import { printTicket } from '@/utils/printService';

export const getInitialMethods = (w: number, h: number, scaleXWidth: number, scaleYWidth: number, currentSizeScale: number = 1) => {
	const scaleX = (x: number) => (x / (scaleXWidth * currentSizeScale)) * w;
	const scaleY = (y: number) => (y / (scaleYWidth * currentSizeScale)) * h;
	const font = (size: number, fontName: string, isBold: boolean = false) => `${isBold ? 'bold' : ''} ${(size / (100 * currentSizeScale)) * h}px ${fontName}`;
	return { scaleX, scaleY, font };
};

interface Props {
	onCanvasLoad: (
		canvas: HTMLCanvasElement,
		ctx: CanvasRenderingContext2D | null,
		scaleX: (x: number) => number,
		scaleY: (y: number) => number,
		font: (size: number, fontName: string) => string
	) => void;
	canvasWidth: number;
	canvasHeight: number;
	canvasBorderRadius?: number;
	canvasShowShandow?: boolean;
	scaleXWidth: number;
	scaleYWidth: number;
	// save
	ticketData: any;
	saveFilename: string;
	// form
	form: JSX.Element | null;
	isFontLoading?: boolean;
	isBgImageLoading?: boolean;
	onScaleChange?: (scale: number) => void;
	onFlip?: (isFlip: boolean) => void;
}

// eslint-disable-next-line import/no-anonymous-default-export
export default ({
	onCanvasLoad,
	canvasWidth,
	canvasHeight,
	canvasBorderRadius = 0,
	canvasShowShandow = true,
	scaleXWidth,
	scaleYWidth,
	ticketData,
	saveFilename,
	form,
	isFontLoading,
	isBgImageLoading,
	onScaleChange,
	onFlip,
}: Props) => {
	const isMobile = useIsMobile();
	const { t } = useLocale();
	const hint = useHint();

	const canvasRef = useRef<HTMLCanvasElement | null>(null);

	const [enableCanvasTilt, setEnableCanvasTilt] = useState(true);
	const [currentSizeScale, setCurrentSizeScale] = useState(isMobile ? 1 : 1.4);
	const [showSaveImageModal, setShowSaveImageModal] = useState(false);
	const [showUploadTicketModal, setShowUploadTicketModal] = useState(false);
	const [showCopyLinkModal, setShowCopyLinkModal] = useState(false);
	const [showPrintModal, setShowPrintModal] = useState(false);
	const [isDirectPrinting, setIsDirectPrinting] = useState(false);
	const [isFlipSide, setIsFlipSide] = useState(false);

	const { selectedCompanyId, setSelectedCompanyId } = useContext(AppContext);
	const { selectedTicketId, setSelectedTicketId } = useContext(AppContext);

	const drawTicket = () => {
		const canvas = canvasRef.current;
		if (!canvas) return;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;

		const w = canvasWidth * currentSizeScale ** 2;
		const h = canvasHeight * currentSizeScale ** 2;

		const { scaleX, scaleY, font } = getInitialMethods(w, h, scaleXWidth, scaleYWidth, currentSizeScale);

		ctx.clearRect(0, 0, w, h);

		onCanvasLoad(canvas, ctx, scaleX, scaleY, font);
	};

	useEffect(() => {
		drawTicket();
	}, []);

	useEffect(() => {
		drawTicket();
	}, [currentSizeScale, canvasHeight, canvasWidth, scaleXWidth, scaleYWidth]);

	const increaseScale = () => {
		setCurrentSizeScale((prev) => {
			onScaleChange?.(Number((prev + 0.1).toFixed(1)));
			return Number((prev + 0.1).toFixed(1));
		});
	};

	const reduceScale = () => {
		setCurrentSizeScale((prev) => {
			onScaleChange?.(Number((prev - 0.1).toFixed(1)));
			return Number((prev - 0.1).toFixed(1));
		});
	};

	return (
		<div className={clsx(isMobile ? 'flex-col' : 'flex-row', 'w-[100%] flex items-start justify-start')}>
			<div
				className={clsx(isMobile ? 'w-[100%] border-b border-solid border-gray-300' : 'w-[40%]', 'flex flex-col items-center h-[100%] sticky z-[50] bg-[#ffffff9e] backdrop-blur-[8px] ')}
				style={{ top: isMobile ? '46px' : '56px' }}
			>
				<div className="flex justify-center items-center flex-wrap">
					<div className="ticketEditorTemplateToolBarItem flex items-center">
						<button
							className="text-xs rounded-md px-1 py-1 shadow-sm transition"
							onClick={() => {
								increaseScale();
							}}
						>
							<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
								<path fillRule="evenodd" d="M8 2a.5.5 0 0 1 .5.5v5h5a.5.5 0 0 1 0 1h-5v5a.5.5 0 0 1-1 0v-5h-5a.5.5 0 0 1 0-1h5v-5A.5.5 0 0 1 8 2" />
							</svg>
						</button>
						<span>{currentSizeScale.toFixed(1) + '×'}</span>
						<button
							className="text-xs rounded-md px-1 py-1 shadow-sm transition"
							onClick={() => {
								reduceScale();
							}}
						>
							<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
								<path fillRule="evenodd" d="M2 8a.5.5 0 0 1 .5-.5h11a.5.5 0 0 1 0 1h-11A.5.5 0 0 1 2 8" />
							</svg>
						</button>
					</div>
					<button
						className="text-xs rounded-md px-1 py-1 shadow-sm transition"
						onClick={() => {
							drawTicket();
						}}
					>
						<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
							<path fillRule="evenodd" d="M8 3a5 5 0 1 0 4.546 2.914.5.5 0 0 1 .908-.417A6 6 0 1 1 8 2z" />
							<path d="M8 4.466V.534a.25.25 0 0 1 .41-.192l2.36 1.966c.12.1.12.284 0 .384L8.41 4.658A.25.25 0 0 1 8 4.466" />
						</svg>
						{/* {t('TicketEditorTemplate.updateButton')} */}
					</button>
					<button
						className="ticketEditorTemplateToolBarItem flex items-center gap-1 primary green"
						onClick={() => {
							setShowSaveImageModal(true);
						}}
					>
						<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
							<path d="M0 1.5A1.5 1.5 0 0 1 1.5 0H3v5.5A1.5 1.5 0 0 0 4.5 7h7A1.5 1.5 0 0 0 13 5.5V0h.086a1.5 1.5 0 0 1 1.06.44l1.415 1.414A1.5 1.5 0 0 1 16 2.914V14.5a1.5 1.5 0 0 1-1.5 1.5H14v-5.5A1.5 1.5 0 0 0 12.5 9h-9A1.5 1.5 0 0 0 2 10.5V16h-.5A1.5 1.5 0 0 1 0 14.5z" />
							<path d="M3 16h10v-5.5a.5.5 0 0 0-.5-.5h-9a.5.5 0 0 0-.5.5zm9-16H4v5.5a.5.5 0 0 0 .5.5h7a.5.5 0 0 0 .5-.5zM9 1h2v4H9z" />
						</svg>
						{t('TicketEditorTemplate.saveButton')}
					</button>
					<button
						className="ticketEditorTemplateToolBarItem flex items-center gap-1"
						disabled={isDirectPrinting}
						onClick={async () => {
							if (isDirectPrinting) return;
							setIsDirectPrinting(true);
							hint('top', t('print.printing'), undefined, 1500);
							try {
								const result = await printTicket(selectedCompanyId, selectedTicketId, ticketData, {});
								hint('top', `${t('print.success')} ${result.pageWidthMm?.toFixed(1)} × ${result.pageHeightMm?.toFixed(1)} mm`, 'green', 2500);
							} catch (e: any) {
								hint('top', `${t('print.failed')}: ${e?.message ?? e}`, 'red', 4000);
							} finally {
								setIsDirectPrinting(false);
							}
						}}
					>
						<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
							<path d="M2.5 8a.5.5 0 1 0 0-1 .5.5 0 0 0 0 1" />
							<path d="M5 1a2 2 0 0 0-2 2v2H2a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h1v1a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2v-1h1a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-1V3a2 2 0 0 0-2-2zM4 3a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2H4zm1 5a2 2 0 0 0-2 2v1H2a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-1v-1a2 2 0 0 0-2-2zm7 2v3a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1" />
						</svg>
						{t('print.printButton')}
					</button>
					<button
						title={t('print.settings')}
						className="text-xs rounded-md px-1 py-1 shadow-sm transition"
						onClick={() => {
							setShowPrintModal(true);
						}}
					>
						<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16">
							<path d="M9.405 1.05c-.413-1.4-2.397-1.4-2.81 0l-.1.34a1.464 1.464 0 0 1-2.105.872l-.31-.17c-1.283-.698-2.686.705-1.987 1.987l.169.311c.446.82.023 1.841-.872 2.105l-.34.1c-1.4.413-1.4 2.397 0 2.81l.34.1a1.464 1.464 0 0 1 .872 2.105l-.17.31c-.698 1.283.705 2.686 1.987 1.987l.311-.169a1.464 1.464 0 0 1 2.105.872l.1.34c.413 1.4 2.397 1.4 2.81 0l.1-.34a1.464 1.464 0 0 1 2.105-.872l.31.17c1.283.698 2.686-.705 1.987-1.987l-.169-.311a1.464 1.464 0 0 1 .872-2.105l.34-.1c1.4-.413 1.4-2.397 0-2.81l-.34-.1a1.464 1.464 0 0 1-.872-2.105l.17-.31c.698-1.283-.705-2.686-1.987-1.987l-.311.169a1.464 1.464 0 0 1-2.105-.872zM8 10.93a2.929 2.929 0 1 1 0-5.86 2.929 2.929 0 0 1 0 5.858z" />
						</svg>
					</button>
					<button
						className="ticketEditorTemplateToolBarItem flex items-center gap-1"
						onClick={() => {
							onFlip?.(!isFlipSide);
							setIsFlipSide((prev) => !prev);
						}}
					>
						{isFlipSide ? t('TicketEditorTemplate.reverse2') : t('TicketEditorTemplate.reverse')}
					</button>
					<button
						title={'copy URL'}
						onClick={() => {
							setShowCopyLinkModal(true);
						}}
						className="text-xs rounded-md px-1 py-1 shadow-sm transition"
					>
						<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
							<path d="M11 2.5a2.5 2.5 0 1 1 .603 1.628l-6.718 3.12a2.5 2.5 0 0 1 0 1.504l6.718 3.12a2.5 2.5 0 1 1-.488.876l-6.718-3.12a2.5 2.5 0 1 1 0-3.256l6.718-3.12A2.5 2.5 0 0 1 11 2.5" />
						</svg>
					</button>
					<button
						title={'投稿'}
						className="ticketEditorTemplateToolBarItem flex items-center gap-1"
						onClick={() => {
							setShowUploadTicketModal(true);
						}}
					>
						<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16">
							<path
								fillRule="evenodd"
								d="M8 0a5.53 5.53 0 0 0-3.594 1.342c-.766.66-1.321 1.52-1.464 2.383C1.266 4.095 0 5.555 0 7.318 0 9.366 1.708 11 3.781 11H7.5V5.707L5.354 7.854a.5.5 0 1 1-.708-.708l3-3a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1-.708.708L8.5 5.707V11h4.188C14.502 11 16 9.57 16 7.773c0-1.636-1.242-2.969-2.834-3.194C12.923 1.999 10.69 0 8 0m-.5 14.5V11h1v3.5a.5.5 0 0 1-1 0"
							/>
						</svg>
						投稿
					</button>
					<label className="ticketEditorTemplateToolBarItem">
						<Toggle
							value={enableCanvasTilt}
							onChange={(value) => {
								setEnableCanvasTilt(value);
							}}
						/>
						<span>{t('TicketEditorTemplate.flipEffectButton')}</span>
					</label>
				</div>

				<TiltCanvas
					doTilt={enableCanvasTilt}
					ref={canvasRef}
					width={canvasWidth * currentSizeScale}
					height={canvasHeight * currentSizeScale}
					className={`${isMobile ? 'mt-1 mb-0' : 'm-10'} ${canvasShowShandow ? 'shadow-[0_0_16px_0px_#d1d1d1]' : ''}`}
					borderRadius={`${canvasBorderRadius}px`}
					onWheel={(isZoomIn: boolean) => {
						if (isZoomIn) {
							increaseScale();
						} else {
							reduceScale();
						}
					}}
				/>
				<div>
					<span className="text-sm text-gray-500">
						{isFontLoading && t('TicketEditorTemplate.loadingFontText')}
						{'　'}
						{isBgImageLoading && t('TicketEditorTemplate.loadingImage')}
					</span>
				</div>
			</div>
			<div className={clsx(isMobile ? 'w-[100%]' : 'w-[60%]')}>{form}</div>
			<SaveImageModal				show={showSaveImageModal}
				ticketInfo={{
					companyId: selectedCompanyId,
					ticketTypeId: selectedTicketId,
					ticketData: ticketData,
					id: '',
				}}
				saveFilename={saveFilename}
				onClose={() => {
					setShowSaveImageModal(false);
				}}
				defaultCanvasSize={[canvasWidth, canvasHeight]}
			/>
			<UploadTicketModal
				show={showUploadTicketModal}
				ticketInfo={{
					companyId: selectedCompanyId,
					ticketTypeId: selectedTicketId,
					ticketData: ticketData,
					id: '',
				}}
				onClose={() => {
					setShowUploadTicketModal(false);
				}}
			/>
			<CopyLinkModal
				show={showCopyLinkModal}
				ticketInfo={{
					companyId: selectedCompanyId,
					ticketTypeId: selectedTicketId,
					ticketData: ticketData,
					id: '',
				}}
				onClose={() => {
					setShowCopyLinkModal(false);
				}}
				onSubmitButtonClick={() => setShowUploadTicketModal(true)}
			/>
			<PrintModal
				show={showPrintModal}
				ticketInfo={{
					companyId: selectedCompanyId,
					ticketTypeId: selectedTicketId,
					ticketData: ticketData,
					id: '',
				}}
				onClose={() => {
					setShowPrintModal(false);
				}}
			/>
		</div>
	);
};

import { TextAlign } from '@/utils/utils';

export const enum RightUpContentType {
	None = 'none',
	SoldPlace = 'soldplace',
	Turnstile = 'turnstile',
	International = 'international',
}

export enum CRTicketBackGround {
	SoftRed,
	SoftBlue,
	MagRed,
	MagBlue,
	SoftNoneBackground,
	MagNoneBackground,
}

export type CRWideTicketDrawParameters = {
	background: CRTicketBackGround;
	showBorder: boolean;
	isHKWestKowloonStyle: boolean;
	offsetX: number;
	offsetY: number;
	showWatermark: boolean;
	watermark: string;
	ticketNo: string;
	station1: string;
	station2: string;
	station1en: string;
	station2en: string;
	doShowZhan: boolean;
	doShowEnglish: boolean;
	doUseHuaWenXinWei1: boolean;
	doUseHuaWenXinWei2: boolean;
	routeIdentifier: string;
	date: string;
	time: string;
	carriage: string;
	seat1: string;
	seat2: string;
	seat3: string;
	seatClass: string;
	price: string;
	idNumber: string;
	passenger: string;
	doShowPassenger: boolean;
	soldplace: string;
	turnstile: string;
	/** 检票口前缀文字（默认「检票:」；留空则只显示检票口；可改成任意文字） */
	turnstilePrefix?: string;
	showSoldPlaceDown: boolean;
	rightUpContentType: RightUpContentType;
	serialCode: string;
	qrCodeText: string;
	doShowQRCode: boolean;
	purchaseMethod: string[];
	doPurchaseMethodHaveCircle: boolean;
	noSeat: boolean;
	noCarriage: boolean;
	info1: string;
	info2: string;
	info3: string;
	message: string;
	messageAlign: TextAlign;
	doShowMessage: boolean;
	info1TrainType: string;
	info1from: string;
	info1to: string;
	showMessageBorder: boolean;
	seatStatus: string;
	/** 左上角の票号（串号）を純黒（白黒）で描画する */
	ticketNoBlackWhite: boolean;
	/** true = 计算机客票（2027）票面：信息2 经由线路自动换行、信息3 车次类型映射（仅绘制时使用） */
	ticketVersion2027?: boolean;
};

export interface PurchaseMethod {
	type: string;
	title: string;
	desc: string;
}

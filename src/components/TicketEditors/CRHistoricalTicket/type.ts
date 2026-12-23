export type CRHistoricalDrawParameters = {
	/** 样式索引：0=卡片式 1=II型(1984) 2=1996 3=2000 */
	style: number;
	station1: string;
	station2: string;
	routeIdentifier: string;
	date: string;
	time: string;
	carriage: string;
	seat1: string;
	seat2: string;
	seat3: string;
	seatClass: string;
	price: string;
	passenger: string;
	idNumber: string;
	ticketNo: string;
	serialCode: string;
	message: string;
	watermark: string;
	showWatermark: boolean;
	qrCodeText: string;
	/** 券面に印刷する固定文言（すべて編集可能） */
	headerTitle: string;
	headerSubtitle: string;
	stationSuffix: string;
	arrowText: string;
	footerNote: string;
	qrCaption: string;
	priceUnit: string;
	/** 券面フォント：宋体/黑体/楷体/魏碑/点阵 */
	fontStyle: string;
	doShowQRCode: boolean;
};

export type HistoricalStyleInfo = {
	id: number;
	name: string;
	description: string;
	/** 画布逻辑尺寸（px） */
	canvas: [number, number];
	/** 实物的标准尺寸（mm） */
	mm: [number, number];
};

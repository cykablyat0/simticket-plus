import { CRHistoricalDrawParameters, HistoricalStyleInfo } from './type';

export const HISTORICAL_STYLES: HistoricalStyleInfo[] = [
	{
		id: 0,
		name: '卡片式客票',
		description: '常备客票（硬卡纸），售票时用日期轧机打印日期，撕下交付旅客。',
		canvas: [322, 170],
		mm: [57, 30],
	},
	{
		id: 1,
		name: 'II型客票(1984)',
		description: '第一代计算机售票系统（II型）打印的软纸客票，点阵字体。',
		canvas: [330, 220],
		mm: [90, 60],
	},
	{
		id: 2,
		name: '计算机客票(1996)',
		description: '1996 式计算机客票，一维条码、红色底纹。',
		canvas: [330, 220],
		mm: [90, 60],
	},
	{
		id: 3,
		name: '计算机客票(2000)',
		description: '2000 式计算机客票，二维条码、蓝色底纹。',
		canvas: [330, 220],
		mm: [90, 60],
	},
];

export const getHistoricalStyle = (style: number): HistoricalStyleInfo => HISTORICAL_STYLES[Math.min(Math.max(style | 0, 0), HISTORICAL_STYLES.length - 1)];

export const getHistoricalInitialValues = (style: number): CRHistoricalDrawParameters => {
	const base: CRHistoricalDrawParameters = {
		style,
		station1: '北京',
		station2: '天津',
		routeIdentifier: 'G1234',
		date: new Date().toISOString().slice(0, 10),
		time: '08:00',
		carriage: '05',
		seat1: '12',
		seat2: 'F',
		seat3: '',
		seatClass: '二等座',
		price: '54.5',
		passenger: '',
		idNumber: '',
		ticketNo: 'E123456789',
		serialCode: '45364000010301E123456789 JM',
		message: '限乘当日当次车',
		watermark: '',
		showWatermark: false,
		qrCodeText: 'SIMTICKET-HISTORICAL',
		headerTitle: '中国铁路',
		headerSubtitle: '计算机客票',
		stationSuffix: '站',
		arrowText: '→',
		footerNote: '中国铁路·纪念票样',
		qrCaption: '扫描二维码验证',
		priceUnit: '元',
		fontStyle: '黑体',
		doShowQRCode: true,
	};
	if (style === 0) {
		return { ...base, headerSubtitle: '常备客票', arrowText: '——', priceUnit: '元', fontStyle: '宋体', routeIdentifier: 'K45', seatClass: '硬座', price: '12.5', carriage: '', seat1: '', seat2: '', time: '', ticketNo: 'A0123456', message: '限乘当日当次车 三日内有效' };
	}
	return base;
};

export const HISTORICAL_MESSAGES = ['限乘当日当次车', '限乘当日当次车 三日内有效', '中途下车失效', '儿童票', '学生票', '残疾军人票'];

/**
 * 车站检票口固定规则（人工核对公开资料后整理的兜底）
 *
 * 仅收录「发车方向 / 候车布局固定」的车站，数据来自公开资料（2024–2026），
 * 仅作为 RailGo 实时接口没有返回时的参考，最终仍以车站现场指引为准。
 * 用户可以在票面「检票」输入框或批量工作台的检票口输入框随时手动修改。
 */
export type GateRule = {
	station: string;
	/** 为空表示该站所有出发列车通用（例如只有一处检票区域的小站） */
	destinations?: string[];
	gate: string;
	note: string;
	source: string;
};

export const GATE_RULES: GateRule[] = [
	{
		station: '珠海',
		destinations: ['横琴', '珠海长隆', '珠海机场'],
		gate: 'B2',
		note: '珠海站始发珠机城际列车（开往横琴/珠海长隆/珠海机场方向）由 B2 检票口检票，通向 7/8 站台',
		source: '珠海交通维基「珠海站」站内设施（B2 通向4～8站台）+ 小红书 2024/2025 乘车攻略「珠海站到横琴基本都在B2检票口」',
	},
	{
		station: '珠海长隆',
		gate: '检票口',
		note: '珠海长隆站只有两个站台，两方向共用同一检票区域（站内步行约一两分钟）',
		source: '小红书乘客实测（2024）：站很小，只有1、2号两个站台，都是同一个地方检票',
	},
	{
		station: '明珠',
		gate: '检票口',
		note: '明珠站只有一处检票口（大屏显示为不带编号的「检票口」）',
		source: 'RailGo 车站大屏（明珠站当前大屏 bigScreenPort 为「检票口」）+ 珠海交通维基「明珠站」候车室位于检票区内',
	},
];

export const normalizeGatePlace = (s: string): string =>
	String(s ?? '')
		.replace(/\s+/g, '')
		.replace(/站$/, '')
		.replace(/[（(].*?[）)]/g, '')
		.trim();

export const matchGateRule = (input: { station: string; destination?: string; train?: string }): GateRule | null => {
	const station = normalizeGatePlace(input.station);
	const destination = normalizeGatePlace(input.destination ?? '');
	for (const rule of GATE_RULES) {
		if (normalizeGatePlace(rule.station) !== station) continue;
		if (rule.destinations && rule.destinations.length > 0) {
			if (!destination || !rule.destinations.some((d) => normalizeGatePlace(d) === destination)) continue;
		}
		return rule;
	}
	return null;
};

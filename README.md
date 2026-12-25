# SimTicket Plus

一个带本地 OCR / 批量出票 / 标签打印 / TMIS 与检票口辅助的 **simticket 个人学习向分支**。

- 原项目：[elpwc/simticket](https://github.com/elpwc/simticket)（作者 うに @elpwc）
- 本分支：[cykablyat0/simticket-plus](https://github.com/cykablyat0/simticket-plus)
- 上游基线：`elpwc/simticket` 提交 **4ccbfb6**（2026-05-16）
- 本分支的全部修改只提交到自己的 fork，**不向原作者仓库提交、不推送、不发 PR**，不影响原项目。
- 仅供个人学习/模拟票面/打印测试使用，请勿用于报销、乘车、冒充真实凭证或其它违法用途。原项目版权归原作者所有。

> 说明：本增强版是在 4ccbfb6 代码快照上开发的。fork 的 `master` 此前同步过上游较新的提交（`c693a02`，含上游的 CR 1996 编辑器等改动）；本次发布以本增强版工作树为准，**不包含**那份上游更新里的功能（其提交仍保留在 git 历史中）。

---

## 一键启动（Windows，推荐）

**源码版**：下载/克隆本仓库后，直接双击项目根目录的：

```
start-simticket.bat
```

脚本会自动：

1. 按顺序查找 Node.js：环境变量 `SIMTICKET_NODE_DIR` → 项目自带的 `runtime\nodejs` / `runtime\node` → PATH → `C:\Program Files\nodejs`、`D:`、`E:`、`F:`、`%LOCALAPPDATA%\Programs\nodejs` 等常见位置
   （不需要手动改脚本里的盘符或用户名路径）
2. 如果缺少 `node_modules`，自动执行 `npm install --legacy-peer-deps --no-audit --no-fund`
3. 如果缺少 Prisma 生成物，自动执行 `prisma generate`
4. 在 `3000` 端口启动 `next dev`，等端口就绪后自动打开：
   `http://127.0.0.1:3000/simticket?com=0&ticket=4`
5. 如果 3000 端口已经有服务，直接打开浏览器，不会重复启动

首次启动需要联网下载 npm 依赖；以后直接启动。保持窗口开启，按 Ctrl+C 停止服务。

环境变量（可选）：

- `SIMTICKET_NODE_DIR`：自定义 Node.js 安装目录（包含 `node.exe` / `npm.cmd`）
- `SIMTICKET_PORT`：临时换端口（默认 3000；脚本会按该端口启动并打开页面）

### 自带依赖的便携版

GitHub Release 里提供一个解压即用的版本：

**[下载 simticket-plus-portable.zip](https://github.com/cykablyat0/simticket-plus/releases/latest/download/simticket-plus-portable.zip)**

- 压缩包内含 `node_modules`、`runtime\nodejs`（Node.js 运行时）和本程序全部源码
- 解压到任意目录 → 双击根目录 `start-simticket.bat` → 不需要 `npm install`、不需要系统预先安装 Node.js
- 未解压时不要直接运行压缩包里的脚本

### 手动启动（开发）

```powershell
npm install --legacy-peer-deps
npx prisma generate
npm run dev -- -p 3000
```

浏览器打开 `http://127.0.0.1:3000/simticket?com=0&ticket=4`。
需要 Node.js 20+（本机以 Node 24 测试），Windows 10/11；打印/Windows OCR 只能在 Windows 使用。

---

## 基于原项目改了什么

原项目的票面编辑/渲染/列表/投稿/字体/图片导出等全部保留；新增能力主要集中在 CR 2010 编辑器、列表工作台、OCR 与本地服务端接口：

### 1. OCR 自动填票（图片 / 截图 / PDF）

CR 编辑器顶部「从图片 / PDF 识别填写」，支持拖入、选择文件、Ctrl+V 粘贴。可选模式：

- **快速识别（截图）**：调用本机 Windows.Media.Ocr（zh-Hans），不可用时回退 Tesseract.js
- **高精度识别（PaddleOCR）**：浏览器内 `@paddlejs-models/ocr`，模型文件内置在 `public/paddleocr`（首次加载约 12MB）
- **文件识别（PDF / 电子发票）**：直接读 PDF 文本层，不走 OCR；选择 PDF 时自动切到此模式
- **AI 识别（手写/拍照）**：Ollama 本地视觉模型或任意 OpenAI 兼容视觉 API

识别结果先列在弹窗里，可编辑，再点「填入票面」。

**铁路电子发票格式**解析内容：发票号码、开票日期、出发/到达站、车次、乘车日期、时间、车厢、座位、席别、票价、证件号（保掩码）、乘车人、电子客票号 → 拆为串号字段（TMIS 前 5 位 + 售票机号 + 结账日期 + 票号 + 证件类型）。电子客票号 25 位结构为 `5 位 TMIS + 5 位机号 + 4 位 MMDD + 7 位票号 + 4 位年份`。

**隐私选项**（默认都不勾）：
- ☐ 读取个人信息（乘车人姓名、证件号）→ 不勾时不会把这两项写入结果，识别原文里也会遮成 `***`
- ☐ 填入票面个人信息 → 只有同时勾选「读取」才启用；只读不填时可核对但不会写回票面

**票面规则处理**：
- 普通电子发票：信息1 = `限乘当日当次车`，信息3 留空，票价原值
- 始发改签：信息1 = `限乘当日当次车`，信息3 = `始发改签`，票价原值
- 退票 / 差额退票：信息1 留空，信息3 = `退票费`，票价栏填票面退票费金额并提示没有原票价
- 发票不印购票方式（票种/售票方式圆圈）→ `purchaseMethod=[]`，清掉模板自带的「学」「网」等圆圈，不根据页脚「买票请到12306」猜成「网」
- 「不对号入座」（珠机城际等）：席别 `二等座`、`seatStatus=不对号入座`，车厢/座位号/字母/铺位留空
- 「无座」：席别 `二等座`、`seatStatus=无座`，车厢/座位号等留空；若发票印了车厢号（如 `04车 无座`）则保留
- 没有车厢号时设 `noCarriage=true`（「无指定车厢」），票面不会多出孤立的「车」字；有车厢号正常显示「12车」
- 座票清理卧铺残留铺位；卧铺清理座位字母，无铺位时默认 `下铺`
- 发售站（购票处）默认跟随票面发站；串号 TMIS 优先取发站匹配的站码（含自学习），发站无码才退回电子客票号前 5 位
- 扫描版 PDF（无文本层）自动渲染第一页为图片走 OCR，最多处理 3 页文本

### 票价只精确到角（1 位小数）
- 铁路票价 / 退票费统一保留 1 位小数：54.50 → 54.5、61 → 61.0；电子发票 OCR、通用 OCR、批量行内编辑、票价输入框失焦都会规范化
- 票面绘制时无论当前输入是什么，都按 1 位小数渲染；二维码文本中的票价也使用同样的格式
- 实现：src/utils/railwayPrice.ts（
ormalizeRailwayPrice），CR 2010 / 历史票面 draw、OCR 解析、批量工作台均已接入

### 2. 直接打印到标签打印机（Windows）

- 工具栏「打印」/「打印设置」：打印机、宽度高度（软纸 90×60、磁票 85.6×54、JR 85×57.5、JR 120×57.5mm 等）、**纸带宽度（可打印宽度，默认 104mm，可改）**、DPI、黑白阈值、份数、空白背景、票号纯黑、自动旋转、黑框、前后留白
- 通过 Windows 打印机驱动（`System.Drawing.Printing.PrintDocument`）按自定义纸宽/纸长 1:1 输出；`scripts/print-ticket.ps1` 做 1bpp Floyd-Steinberg / 阈值二值化后调用
- `scripts/list-printers.ps1` 枚举本机打印机，自动推荐 BTP 机器
- 根据设置的**纸带宽度**判断：票面宽度超过纸带宽度且勾选「超宽时自动旋转 90°」→ 自动旋转（如 120mm 长版在 104mm 纸带上旋转）；把纸带宽度改大（如 120mm）则不再旋转；关闭自动旋转后若仍超宽会提示「超过当前纸带宽度」。批量工作台「统一打印格式」也有纸带宽度输入，按该宽度自动旋转。设置保存在浏览器 localStorage（`simticket.print.settings.mediaWidthMm`）
- 默认空白背景 + 后留白 10mm，方便撕纸保护正文
- 实测机器：SNBC 新北洋 BTP-3300E（驱动显示 305dpi，Windows USB 端口）；打印页宽/长度由脚本传给驱动的 PaperSize 决定
- ⚠️ 打印机常见问题：若连续纸被设成间隙标签纸（WEB/MARK），打印机会走纸找纸缝并报红灯/蜂鸣。请把打印机/驱动的「纸张类型」设为 `CONTINUOUS`（连续纸），或实际用间隙纸时做 `PAPER CALIBRATION`/纸张校验，详见 `tools/LabelUtility`（官方 LabelUtility 解压副本，仅本地调试用，未提交）或新北洋手册。

### 3. 批量工作台

编辑器底部列表工具栏紫色按钮「批量工作台（上传 / 新建 / 编辑 / 预览 / 打印）」：

- **批量上传**：一次选多个 PDF / 图片，逐个识别为票面并加入列表。PDF 直接走服务端 `/api/pdf` 文本层（不加载浏览器 pdf.js chunk），扫描版再回退渲染+OCR
- **批量新建**：复制当前编辑器票面 1–100 张
- **行内直接编辑**：每张票都有出发站、到达站、车次、乘车日期、时间、席别、车厢、座位号、座位字母、铺位、票价、票号、发售站、检票口、完整串号的输入框；改站名自动更新拼音英文名
- **编辑全部信息**：每行按钮，在弹层里嵌入与主界面相同的 CR 2010 编辑器（完整全部选项+实时预览）；保存写回该张、取消不保存
- **批量编辑**：对勾选的票统一改出发/到达/车次/日期/席别/票价（留空不变）
- **批量预览**：每行缩略图、大图预览、只看选中
- **批量打印**：每张票独立勾选「选择」和「统一打印格式」；统一的用面板设置（打印机/DPI/阈值/份数/留白/空白背景/纯黑票号/旋转/黑框），不统一的沿用单票上次设置；每张按自身标准尺寸打印
- **删除**：每行「删除」按钮 + 顶部「删除选中（N 张）」，同步清掉选择/预览/打印勾选
- 批量上传可选「识别后自动查检票口」（默认开，退票费票不查）

### 4. TMIS 五位站码：默认跟随发站、自学习、外置维护

- 编辑器默认「跟随发站」：未编辑时发站变化会自动匹配 TMIS 站码；手动改过 TMIS 或完整串号后停止跟随，可点「自动生成串号」或勾回「跟随发站」恢复
- 内置 2832 个站码来自 OpenStreetMap `railway:ref`；运行时覆盖存 `data/tmis-overrides.json`
- 42 份电子发票样本分析：15 份电子客票号前 5 位与内置发站站码一致；其余 27 份发站内置无码；**注意前 5 位偶尔是制票/周边站码**（例：珠海站 65948，但「珠海→明珠」某张票前 5 位是明珠 65942），所以不盲写：
  - 内置站码优先，不覆盖
  - 前 5 位等于到达站已知站码时不写给发站
  - 未收录站按观察次数投票（candidates），最高票生效
  - 手工覆盖（manual）优先且自学习不动它
- 已用 42 份样例预学习 15 个站（杭州东 90041、南京南 16804、合肥南 19423、珠海 65948、明珠 65942、横琴 65976 等）
- **外置维护 UI**：`http://127.0.0.1:3000/simticket/tmis-editor.html`（编辑器 TMIS 提示里也有「站码库维护」链接）——搜索、编辑、新增、恢复默认/删除、导入/导出 JSON；手工项自学习不改
- API：`GET/POST/PUT/DELETE /simticket/api/tmis`

### 5. 检票口自动查询（车次 + 发站 + 日期）

按顺序尝试并返回 `recognized` 标记：

1. RailGo V2 `getExit`（车次 + 电报码 + 日期 + 到达站方向）
2. 日期为**当天**时：RailGo `getStationBigScreen` 车站大屏按车次匹配 `bigScreenPort`
3. 公开资料整理的固定规则 `src/utils/gateRules.ts`：
   - 珠海站 → 横琴/珠海长隆/珠海机场（珠机城际方向）→ `B2`
   - 珠海长隆站 → 单一检票区域 `检票口`
   - 明珠站 → 单一无编号检票口 `检票口`
4. 都没命中 → `recognized:false`，UI 显示「未识别到检票口（可手动填写）」，不保留模板旧字段

- 编辑器「检票」输入框旁「查检票口」按钮，多候选可点选，结果可随时手改
- OCR 填入/批量上传自动查询；查不到或退票费订单不显示
- **检票口显示规则**：检票口为空/未识别/清空 → 连「检票:」都不画；填写后自动补齐；`info3=退票费` 时右上角检票区不显示；有「检票前缀」可留空（只显示检票口）、改任意文字（`turnstilePrefix`）或点「默认」；右上角显示可整体选「不显示 / 售票站 / 检票口 / 国际联运 / 自定义文字」
- 12306 站名表解析的 3423 个「站名→电报码」在 `src/utils/stationTelecodes.json`
- ⚠️ **历史日期检票口没有权威存档**：RailGo 接受 date 参数，但返回的是当前维护的检票安排（实测 G1 在 2026-12-20/23/25 返回相同）；不保证是过去某天真实值，最终以车站当日大屏为准。只发送车次/电报码/日期，不传乘车人信息
- 42 份样例中 33 份可识别检票口；9 份标记未识别：天津 C2214、合肥南 G859、珠海→明珠 C7604/C7704、珠海→深圳北 G6340、横琴 S6629/S6590、珠海机场 S6626、绍兴北 D5668

### 6. 计算机客票（2027）新选项卡

CR 票种菜单新增 **计算机客票（2027）**（`?com=0&ticket=5`）；只改 2027 版的以下规则，纸面尺寸、纸面版式、其他填写功能、2010 版全部照旧。

**2027 车次类型称呼（按用户提供版本；未提及的不动）**

- `X 新高速动车`（新增）、`G 高速动车`、`T 特快动车`、`K 快速动车`、`D 动力集中动车组`、`C 城际动车`、`S 市郊动车`、`Z 准高速列车`、`N 快速列车`、`V 普通列车`、`Y 旅游列车`
- `L 临时`、`A 临时特快`、`I D代用`、`P Z代用`、`Q T代用`、`W K代用`、`青/藏` 保持旧称呼；2010 版完全不改
- 实现：`value.ts` 的 `CR_TRAIN_TYPES_2027` / `CR_TRAIN_TYPE_NAME_2027` / `CR_TRAIN_TYPE_NAMES_2027`

**信息3：车次编码 → 列车类型自动匹配**

- 2027 版信息3 选项加入上述列车类型名称，同时保留自由填空
- 输入/修改车次号时按首字母自动匹配，例如 `N* → 快速列车`、`V* → 普通列车`、`D* → 动力集中动车组`、`X* → 新高速动车`、`G* → 高速动车`、`T* → 特快动车`、`K* → 快速动车`、`C* → 城际动车`、`S* → 市郊动车`、`Z* → 准高速列车`、`Y* → 旅游列车`
- 若信息3 被改成「退票费」「仅供报销使用」等非车次类型内容，自动匹配不会覆盖；改回车次或普通类型名称后继续跟随
- 适用于本 2027 版；旧 2010 版的车次类型/信息3 逻辑不变

**信息2：列车经由线（支持换行）**

- 2027 版信息2 是 textarea，可写 `经由: 京津城际 京沪高铁 沪宁城际` 等；支持手动换行与自动折行
- 第一行 x/y 坐标固定（接在信息1 后）；以 `经由: `（或 `经由：`）开头时，续行从冒号+空格后的位置对齐，不回到行首
- 若一行挤不下自动按空格断到下一行；线路名过多导致纵向空间不够时，剩余内容会水平压缩到最后一行的可用宽度内，并顺延信息3，避免盖住乘客/说明框
- **京津城际本线车自动加注**：2026-12-28 起只行驶京津城际及滨海新区延长线的本线车，输入车次后自动在信息2写 `经由: 京津城际`；把车次改为非本线车时自动撤回（仅撤回自己自动填的内容，不覆盖用户手填）
- 数据：`src/utils/jingjinLocalTrains.ts`，12306 余票查询（2026-12-28 至 2027-01-08 每日并集，起发到站都在 北京南/亦庄/武清/天津/军粮城北/塘沽/滨海 七个站内）得到的 173 个本线车次（G 89 / T 84）；可通过「快捷：加注 经由: 京津城际」手动加注；其他线路请按列车交路手动填写
- 实现：`src/utils/jingjinLocalTrains.ts`；`draw.ts` 的 2027 分支负责信息2 折行/对齐；批量工作台「编辑全部信息」支持 2027 票，编码/解码、保存图片/打印/A4 导出、列表缩略图按 2010 同尺寸处理
### 7. 其它原有增强/修复

- 4 个历史风格 CR 票面（卡片式 57×30、1984 II 型 90×60、1996/2000 90×60），标题/字体/二维码等可编辑
- 修复 CR 车次类型 radio 覆盖铺位的问题
- 复制链接 SSR 兼容、浏览器端解码、白天暗色主题、Google 字体离线回退
- 默认不显示乘车人信息、水印关闭、信息1 默认「限乘当日当次车」、底部默认提示文字等
- 本地设置存在浏览器 localStorage（OCR 模式/隐私勾选/打印设置等）

---

## 内置 API

basePath 为 `/simticket`；下列路径实际都在前面加 `/simticket`。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/print` | 列出本机打印机，推荐 BTP 机器 |
| POST | `/api/print` | 发送打印任务（imageDataUrl、printerName、widthMm、heightMm、dpi、threshold、copies、rotate、padTopMm、padBottomMm、dither 等） |
| POST | `/api/ocr` | Windows 本地 OCR：body `{imageDataUrl}` → text/lines/width/engine |
| POST | `/api/ocr/vlm` | Ollama / OpenAI 兼容视觉模型识别：`{imageDataUrl,provider,baseUrl,model,apiKey}` |
| POST | `/api/pdf` | 服务端 PDF 文本层：body `{dataBase64}` → `{ok,text,lines,width,height,pageCount,hasText}`（Node 端用本地 cmaps，避免浏览器字体加载问题） |
| GET | `/api/tmis` | 读取内置站码 + 覆盖/自学习数据 |
| POST | `/api/tmis` | 学习/手工写入单条：`{station,code,source:'learned'|'manual',destination?}` |
| PUT | `/api/tmis` | 外置维护 UI 整表保存 overrides |
| DELETE | `/api/tmis?station=…` | 删除覆盖/恢复默认 |
| GET | `/api/train-gate` | 查检票口：`?train=G1&station=北京南&date=2026-12-23&destination=…` → `{ok,entrances,platform,recognized,source,note,…}` |
| GET | `/api/ip` | （原项目保留）访客 IP |
| GET/POST | `/api/ticket`、`/api/ticket/[id]/like`、`.../undolike`、`.../views` | （原项目保留）投稿与点赞/浏览 |

数据文件：
- `data/tmis-overrides.json`：自学习/手工 TMIS 覆盖（`{ "站名": {code,source,count,candidates,updatedAt} }`）
- `src/utils/tmisCodes.json`：内置 TMIS 站码；`src/utils/stationTelecodes.json`：12306 站名→电报码
- `src/utils/gateRules.ts`：固定检票口规则（含来源注释）
- `public/pdfjs/`：PDF.js worker + cmaps + standard_fonts（约 3.2MB）
- `public/paddleocr/`：Paddle OCR 模型；`public/ocr/`：Tesseract 离线资源

### 服务端文件/脚本

- `src/app/api/ocr/route.ts` → `scripts/ocr-windows.ps1`（Windows.Media.Ocr）
- `src/app/api/print/route.ts` → `scripts/print-ticket.ps1`、`scripts/list-printers.ps1`
- `src/lib/runPowerShell.ts`：依次尝试 `SIMTICKET_POWERSHELL`、绝对路径 `WindowsPowerShell\v1.0\powershell.exe`、`powershell.exe`、`pwsh.exe`，失败时提示；**请用普通用户终端启动服务**，不要用受限服务/沙箱（否则可能出现 `spawn EPERM`）

---

## 参考的项目 / 数据来源

- **elpwc/simticket**（原项目，基础代码与票面绘制/素材/字体）：https://github.com/elpwc/simticket
- **RailGo V2 数据服务**（检票口/站台/车站大屏）：https://api.railgo.dev/406961130e0 、 https://api.railgo.dev/479337926e0 （第三方聚合，非官方；`rg-api.zenglingkun.cn`）
- **12306 站名表** `station_name.js`：解析站名→电报码（3423 条）
- **OpenStreetMap railway:ref**：内置 2832 个车站 TMIS 站码
- **pdfjs-dist 4.10.38**：PDF 文本层/预览渲染（Apache-2.0）；服务端读取与客户端预览共用
- **PaddleOCR / Paddle.js（@paddlejs-models/ocr）**：浏览器内 OCR（Apache-2.0）
- **Tesseract.js 6**：离线 OCR 回退（Apache-2.0）
- **pinyin-pro**：站名英文拼写（MIT）
- **新北洋 SNBC BTP-3200E/3300E 用户手册 / LabelUtility**：打印机纸张类型、校准、蜂鸣器/指示灯错误说明；BTP-3300E 参数、纸宽、305dpi 驱动等
- **珠海交通维基 / 公开乘车攻略**：珠海站站内 A/B 检票口与站台对应、珠机城际 B2 检票口、珠海长隆/明珠单一检票区域等（详见 `gateRules.ts` 内来源注释）
- 票面、字体与图片素材来自原项目及公开渠道，仅用于个人学习模拟；如涉及版权请联系删除。

## 已知限制

- 检票口/历史数据来自第三方 RailGo，可能缺失、变更或限流，历史日期无权威存档，仅供参考；未命中的 9 类车次会标记未识别
- 电子发票样式中「无座」「不对号入座」、退票/改签的字段规则是基于 42 份样例 + 公开资料整理的近似，不保证覆盖所有路局/运营方格式
- PDF 预览在部分 Edge 环境的中文字体渲染可能缺字，但服务端文本层解析仍工作；批量上传 PDF 已绕开浏览器 pdf.js chunk
- 打印依赖 Windows 打印机驱动，实际走纸/纸张类型/校准属于打印机设置（连续纸需 CONTINUOUS），不同机器请以手册为准
- AI 识别需自备 Ollama 模型或在线视觉 API；默认不上传图片，开启 AI 时图片会发送到所配置的服务
- 本增强版未合并上游 4ccbfb6 之后的新提交（CR 1996 编辑器等），详见顶部说明

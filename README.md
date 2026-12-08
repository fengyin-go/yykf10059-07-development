# 巡检随手记

巡检员在厂区离线记录设备检查、隐患拍照和读数抄表，回到办公区后核对本机留存的巡检日志。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 巡检区域 | `area` | 巡检区域 | 区域编号、区域名称、所属厂区 |
| 巡检路线 | `route` | 巡检路线 | 路线名称、起始点位、终点点位 |
| 设备清册 | `equipment` | 设备 | 设备编号、设备名称、型号规格 |
| 签到记录 | `checkin` | 签到记录 | 签到时间、签到位点、巡检人员 |
| 读数抄表 | `reading` | 读数记录 | 抄表时间、仪表编号、当前读数 |
| 缺陷登记 | `defect` | 缺陷记录 | 发现时间、缺陷部位、严重等级 |
| 现场拍照 | `photo` | 照片索引 | 拍摄时间、拍摄对象、所在区域 |
| 温度记录 | `temp` | 温度记录 | 测量时间、测点位置、温度数值 |
| 振动检测 | `vibration` | 振动检测 | 检测时间、测点编号、振动值 |
| 润滑记录 | `lubrication` | 润滑记录 | 润滑时间、润滑点号、油脂型号 |
| 清洁记录 | `clean` | 清洁记录 | 清洁时间、清洁对象、清洁方式 |
| 备件核对 | `spare` | 备件核对 | 核对时间、备件编号、账面数量 |
| 工具借还 | `tool` | 工具借还 | 工具编号、借出时间、借出人员 |
| 随手笔记 | `note` | 随手笔记 | 记录时间、记录地点、简要描述 |
| 离线草稿 | `draft` | 离线草稿 | 草稿标题、创建时间、关联区域 |
| 日志复核 | `review` | 日志复核 | 记录编号、复核人员、复核意见 |
| 巡检日报 | `report` | 巡检日报 | 日报日期、巡检区域、异常项数 |
| 班次交接 | `handover` | 班次交接 | 交出人员、接班人员、未完成项 |
| 告警推送 | `alert` | 告警推送 | 告警级别、告警内容、涉及设备 |
| 巡检汇总 | `bundle` | 巡检汇总 | 汇总日期、覆盖区域、完成率 |

## T7 工具转借办理

新增独立移动友好页面 `/tool-transfer`（左侧导航“工具转借办理”，工具借还/班次交接页也有入口）。
核心逻辑集中在：

- `frontend/src/domain/tool-transfer-engine.ts`：命令校验、状态机、幂等、保管链查询、柜锁资格核验与不变量检查。
- `frontend/src/domain/tool-transfer-scenario.ts`：题目中 T7、甲、乙、丙、库管的完整时间线剧本。
- `frontend/src/domain/tool-transfer-store.ts`：`localStorage` 台账持久化，并把签收回写共享 `handover` 清单。
- `frontend/src/views/ToolTransferView.vue`：手机/桌面均可操作的交接详情、控制台、柜锁说明和剧本验证面板。

状态流为：`领出 → 转交在途 → 入柜 → 可再借 → 已再借`。引擎强制以下规则：

- T7 在任何可兑现借出中只有一位当前保管人；转交在途或已有待兑现/已交割新借单时，不能向第三人再开可兑现借单。
- 乙离线取得实物与数字签收分开记录；未登记实际接收时，不能把乙记为已归还人。
- 归还重试使用同一 `commandId` 返回原回执；重复提交使用同一 `returnId` 去重，库存回补只产生一条。
- 库管入柜见证是解除丙等待的关键现场证据；借用人签字与库管点验可异步完成，不要求三人同时在线。
- 丙已实际交割后，乙迟到的签收只补全历史转借链，不会撤销或污染丙的凭据。
- 旧窗口携带旧版本/旧凭据提交时返回 `STALE_STATE`/`STALE_CREDENTIAL`；可“交回原凭据”，但不会再次发走工具。
- 再次开同一柜锁时，页面给出库管发放资格、当前保管人以及丙凭据是否仍可兑现。

运行专项检查：

```bash
cd frontend
npm run test:tool-transfer   # 17 组剧本断言 + 幂等/唯一性不变量
npm run test:tool-view        # Vue 页面 SSR 冒烟
npm test                      # 以上两项
npm run build                 # vue-tsc + 生产构建
```

页面右上角“一键重放 T7 规定剧本”会重置并执行完整冲突场景，展示每一步和每条断言结果。
手机静态入口 `/desk/index.html` 也增加了通往 `/tool-transfer` 的链接。

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `patrol-notes:entries` 这一项，或调用 `resetModule(模块)`。

## 工作台使用

移动入口 /desk/index.html。使用 HTTPS 或 localhost 首次在线打开。草稿存于 localStorage，确认的日志存于 IndexedDB。支持定位、离线重开及 JSON 导出，数据按设备及站点保留。

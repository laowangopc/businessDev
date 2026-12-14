# FDE 企业级智能体工程化交付与构建工作台技术设计方案（v3.1 · 最佳实践与底座升级治理版）

> **版本定位**：最佳实践与底座可升级演进版（v3.1），面向**银行/金融断网内网现场**，融合 **Palantir（Foundry/AIP/Apollo）**、**Anthropic（Claude Code/MCP/Skills/Evals）** 与 **OpenAI（Agents SDK/Traces/Guardrails/Flywheel）** 三家工程实践，在充分释放底层 **DSH（DeepSeek Harness）** 原生运行时底座红利的同时，**从架构底层解决 DSH（当前 `0.2.3-alpha.4`）高频迭代升级带来的耦合与破坏性变更风险**。
> **核心技术路线**：以 **`smart-secretary`（DeepSeek Harness + Cordis 插件架构）** 为可选运行底座，通过**「90% 底座无关核心 + 极薄防腐层 `dsh-bridge` + 外置 `--patch` 挂载 + 独立 Sidecar 逃生舱」**构建平台无关、底座可平滑升级的 FDE 工程控制面；底层认知/本体平台（BOMP 6.5、Dify 企业版、OpenAPI 通用平台、离线包）通过 **`IPlatformAdapter`** 彻底解耦；正式回归与留出验收集成既有**智能体评测工作台（`8798`）**；高确定性工程校验全部下沉至纯标准库/既有脚本工具链（`ontology-builder`、`skill-creator v2.1.0`、`bomp-agent-evaluator`）。
> **当前演进状态**：Phase 1（MVP）、Phase 2（进阶治理）、Phase 3（银行行业资产库）及 PRD v2.0 全部代码级能力已研发收口并通过自动化单测与浏览器验真；本文档同步沉淀 **Phase 4（DSH 底座深度融合 + 运行态生产加固）** 与 **DSH 跨版本无痛升级治理架构**。

---

## 一、战略定位、系统边界与六大工程铁律

### 1.1 系统定位与三方职责边界

在真实银行交付现场，**客户不一定使用我方 BOMP 认知平台，且现场普遍完全断网、仅提供内网国产开源算力（DeepSeek-V3/R1、Qwen 等）**。因此，整个体系严格拆分为三层独立产品，各司其职、接口解耦：

| 系统 | 定位 | 负责内容 | 明确边界（不做什么） |
| --- | --- | --- | --- |
| **FDE 构建工作台（DSH + FDE Studio 插件域）** | 银行断网现场的 AI 工程研发、自治执行与装配 IDE | 需求访谈与 `spec.yaml`、源库数据探查、隐形规则提炼、薄切片本体建模与 Linter/三值沙箱、Skill 脚手架与 `v2.1.0` 生产级校验、`query-recipes` 自动生成、多路由与脚本漂移治理、L0 10 秒排雷、通过 DSH 底座执行受控自治修复与 MCP 托管、通过 Adapter 向目标平台发布与同步、嵌接评测工作台看板 | **不替代行内实时数仓与核心交易系统**；**不重写 8798 评测工作台评分引擎**；不把一线业务员消费端与 FDE 研发端混为一库 |
| **目标认知 / 本体平台（外部被对接方）** | 运行时引擎（如 BOMP 6.5、Dify 企业版、行内自研平台、百炼等） | 运行时对象存储、规则推理引擎、工具执行网关、Agent 对话运行态与权限网关 | 工作台不强绑任何单一平台内核，全部通过**标准接口契约 + Platform Adapter** 对接；无 API 时降级输出标准零 CDN 离线交付包 |
| **智能体评测工作台（复用独立服务）** | 独立第三方裁判与回归审计台（`E:/屹通/项目/智能体评测工作台`，端口 `8798`） | `step-comparison/1.1.0` 分步对照、回归集/留出集严格隔离、失败不剔分母、不可变原始响应与原件审计链、人工复核与同口径版本回归对比 | 不做本体建模、不做 Skill 研发、不改动平台配置，通过 REST API 向 FDE 工作台提供质量门禁数据 |

### 1.2 六大工程铁律（沉淀自银行实盘踩坑）

1. **薄切片本体 + 核心域只读保护（Thin-Slice & Protected Core）**
   围绕单个高频决策切出最小可用 Object / Link / Rule / Action，1 周跑通闭环再滚动扩展。对客户现场已有稳定运行的生产本体（如 `ipc_mfg_dd`）强制开启**只读保护红线**，适配器基类发包前直接返回 HTTP 403 阻断写操作，任何结构调整或切数仓一律在独立副本域（如 `ipc_mfg_dd_dw`）完成。
2. **双通道取数 + 跨源口径仲裁 + CQRS 读写分离**
   - **物化快照通道（T+1 / 15 分钟同步）**：支撑图关系遍历、R-Box 规则推理、批量客群筛选与监管统计；
   - **HTTP 实时穿透通道（毫秒直连源库/渠道）**：支撑盘中实时余额、最新交易流水与跨系统全景查询；
   - **跨源口径仲裁**：多源存在同名指标时必须在契约层显式写死权威源（例：实时活期以手机银行为准，综合 AUM/层级/KYC 以 CRM 为准）；
   - **CQRS 读写分离**：只读分析一律走数仓/本体视图；业务写入一律经草稿审批回调源系统业务 API，严禁反向写数仓。
3. **确定性与非确定性彻底解耦（内网开源模型兜底铁律）**
   断网现场的内网 DeepSeek/Qwen 开源模型在长链路自由编排与严苛 JSON 校验上存在上限波动。**凡是高确定性环节**（源库元数据探查、本体规范体检、三值规则沙箱、Skill 结构校验、物化列配方生成、多路由与脚本漂移检测、PII 正则扫描、L0 配置排雷），**100% 固化为纯标准库/零外网确定性脚本**；开源大模型只负责语义访谈、口径映射、隐形规则抽取、自治修复与业务话术生成。
4. **三值逻辑与对外零技术黑话（Anti-Hallucination & Business Language）**
   - 规则与事实层严格区分 **HIT（命中）/ MISS（未中）/ UNKNOWN（缺值待补证）**，严禁将缺失值当 `false` 或 `0` 放行；
   - 对终端业务员输出强制施加**业务化表达护栏**：严禁泄露内部工具名、技能英文代号、库表/英文字段名、API 路径及 `FORBIDDEN` / `UNKNOWN` 等技术报错码。
5. **评测贯穿全链路（Eval-First & L0–L5 分层拦截 + `Pass^k` 稳定性）**
   从需求 Spec 阶段强制同步产出 Golden Dataset；交付流水线串联 **L0（10 秒平台配置排雷）→ L1（三值规则沙箱）→ L2（多路由与脚本漂移）→ L3（实盘业务 + 7 类红线对抗 + `toolCount`/耗时监控）→ L4（独立评测工作台回归/留出验收 + `Pass^k` 稳定性门禁）→ L5（影子流量 + 2 倍压测 + PRR 签发）**。
6. **发布期 + 运行期双红线与人机共治飞轮（Dual-Redline & Writeback Staging）**
   Agent 与人类共用权限体系（`gateway-context-only`，严禁前端自填 `empId` 越权）；业务写入按 L0–L3 风险分级，中高风险强制进入 **Staging 审批暂存箱**；发布期守住只读保护域与生产锁（`platform_admin`），运行期守住实时 Guardrails 护栏，一线人工改单 Diff 与会话轨迹自动沉淀为隐形规则与新回归用例。

---

## 二、行业标杆对标与 DSH 底座能力全景（v3.0 新增）

本方案的独特优势在于：**同时拥有 DSH（DeepSeek Harness）原生自治 Agent 底座 + FDE Studio 银行工程化控制面**。以下客观对标三家行业标杆，明确“已具备的底座能力”、“已落地的 FDE 治理能力”以及“下一阶段（Phase 4）需通过轻量桥接补齐的最后一公里”。

### 2.1 对标 Palantir / Anthropic / OpenAI 能力矩阵

| 维度 | Palantir（AIP / Foundry / Apollo） | Anthropic（Claude Code / MCP / Skills / Evals） | OpenAI（Agents SDK / Traces / Guardrails） | 本方案现状（DSH 底座 + FDE Studio） | 最佳实践补齐策略（Phase 4） |
| --- | --- | --- | --- | --- | --- |
| **内网/私有化适配** | 极重且高成本，难兼容行内 BOMP/Dify | 强依赖公网闭源模型 | 强依赖公网云端服务 | **核心差异化优势**：3 秒内网算力探针 + 双模型防 R1 调工具翻车分流 + 0-CDN 纯离线包 + 4 类解耦适配器 | 持续加固离线包增量更新与内网自检 |
| **自治执行与工具沙箱** | AIP Logic 编排 | 受控容器沙箱 + 自主读写/测试/修复闭环 | Code Interpreter + Multi-Agent Handoff | **DSH 底座已有**（`tool-bash`/`tool-fs`/`tool-subagent`/`workflow-ptc`/`workspace-changes`/`ui-approval`），但尚未与 FDE 页面打通 | **P0 桥接**：通过 Cordis 注入把 FDE 项目工作区与门禁日志直连 DSH Session |
| **MCP 生态与连接器** | Foundry Connectors | 标准 MCP Client/Server + OAuth 代理 | Connectors / Hosted Tools | **DSH 底座已有** `dsh-mcp-manager` + `dsh-mcp-account`，但 FDE 平台页尚未读取复用 | **P0 桥接**：FDE 技能/发布页直接复用 `mcp-manager` 舰队与凭据模板 |
| **可观测性与轨迹追踪** | 全链路数据血缘 | Transcript 轨迹审计 | **Span 级火焰图（Traces）** + Token/成本归因 | **DSH 底座已有** `ui-trajectory`/`ui-tool`/`dsh-host-product-telemetry-otel`；FDE 侧有门禁日志与 L5 聚合统计 | **P1 桥接**：打通 DSH 轨迹与 FDE Staging Diff，新增 Span 级追踪与归因视图 |
| **安全护栏（设计期 + 运行期）** | 行列级 Marking + 写回审批 | 权限预设 + 命令确认 | **运行态三层 Guardrails**（输入/工具/输出） | **发布期极强**（保护域 403 硬拦截、5 角色 RBAC、生产锁、DPAPI/AES、防伪造 `empId`）；DSH 有 `ui-approval`/`ui-secret-mask` | **P1 补齐**：新增独立 **Runtime Guardrails 网关中间件**，覆盖运行态 PII/注入/越权入参 |
| **评测与自动回流飞轮** | 历史快照 What-if 仿真 | **`Pass^k` 稳定性评测** + 结果 Grader + 防污染 | Trace Grading + 自动 Prompt/规则寻优 | 已落地 8798 桥接、留出集锁定、3 类 Diff 聚类与 `tacit_rules.yaml` 草案回写 | **P2 升级**：新增 `Pass^k` 门禁 + 候选规则自动分支回测对比 |
| **本体与实时数据底座** | **实时物化数仓 + 可写回事务本体（Action Types）** | 无重本体 | 无重本体 | 静态切片本体 + 三值规则沙箱 + 只读取数配方 + CQRS 写回调源系统规范 | **战略取舍**：不重造 Foundry，聚焦“薄切片契约 + 回调行内数仓/BOMP/源系统 API” |

### 2.2 总体技术架构（v3.0：DSH 底座融合 + 双红线 + 平台解耦）

```mermaid
flowchart TB
  subgraph CLIENT["一、工作台交互层（浅色清新瓷白壳 · 6 大 FDE 面板 + DSH 原生自治会话）"]
    direction LR
    P1["1. 项目与内网算力台<br/>生命周期/风险/3秒探针/模板库/门禁合并"]
    P2["2. Spec与数据探查台<br/>冻结锁/多源仲裁/CQRS/20+黄金集"]
    P3["3. 本体与规则沙箱台<br/>切片继承/Linter/三值沙箱/规则CRUD"]
    P4["4. 技能与Agent装配台<br/>v2.1.0/契约抽屉/意图路由/资产版本中心"]
    P5["5. 平台适配与发布台<br/>4适配器/OpenAPI映射/生产锁/403自检"]
    P6["6. 评测与回流中心<br/>8798回归/Step对比/Diff飞轮/PRR导出"]
  end

  subgraph HARNESS["二、DeepSeek Harness (DSH) 运行时底座（零侵入内核 · Cordis Service 桥接）"]
    direction TB
    H1["DSH 原生自治引擎（已内置，Phase 4 双向桥接）<br/>Session/Workspace · tool-bash/fs · Subagent/PTC · dsh-mcp-manager · ui-trajectory · ui-approval · OTEL"]
    H2["内网算力适配层 (llm-intranet)<br/>3秒协议探针 / Reasoning-FastTool-Embedding 分流 / 思考链归一化"]
    H3["FDE 控制面服务 (fde-workbench-server)<br/>SQLite(5+1幂等表) / 5角色RBAC / DPAPI-AES凭据 / Git快照回滚 / 离线打包器"]
    H4["运行态三层护栏中间件 (Runtime Guardrails · Phase 4)<br/>输入防注入与身份鉴权 -> 工具白名单参数校验 -> 输出PII脱敏与零黑话重写"]
  end

  subgraph TOOLS["三、确定性工程工具链 & 独立评测 Sidecar"]
    T1["工程确定性脚本引擎（纯Python标准库优先）<br/>ontology-builder / skill-creator v2.1.0 / bomp-agent-evaluator"]
    T2["智能体评测工作台 Sidecar (127.0.0.1:8798)<br/>FastAPI + SQLite · step-comparison/1.1.0 · 回归/留出隔离 · Pass^k 稳定性"]
  end

  subgraph ADAPTER["四、可插拔目标平台适配层（IPlatformAdapter · 4 适配器已就绪）"]
    A1["Bomp65Adapter<br/>(BOMP 6.5 原生协议)"]
    A2["DifyAdapter<br/>(Dify 企业版 v1 预设)"]
    A3["OpenApiGenericAdapter<br/>(OpenAPI 3.1 可视化映射)"]
    A4["OfflineBundleAdapter<br/>(零CDN断网离线交付包)"]
  end

  subgraph TARGET["五、银行内网基础设施（纯离线环境）"]
    I1["内网国产开源算力<br/>DeepSeek-V3/R1 · Qwen · BGE (vLLM / SGLang / MindIE)"]
    I2["源系统只读库 / 数仓 & 业务 API<br/>ECIF / DWS 宽表 / 只读 HTTP 穿透 / CQRS 写回调"]
    I3["客户现场认知 / 本体 / 智能体平台"]
  end

  CLIENT --> HARNESS
  H1 <-->|"Cordis Service 零侵入桥接"| H3
  H2 --> I1
  H3 --> T1
  H3 --> T2
  H3 --> H4 --> ADAPTER
  T1 --> I2
  ADAPTER --> I3
```

---

## 三、基于 `smart-secretary`（DeepSeek Harness）的工程改造与目录设计

### 3.1 基线治理策略（零侵入内核 + 防腐层桥接 + 外置 Overlay）

- **90% 底座无关核心**：`core`、`llm-intranet`、`runner`、`platform-adapters`、`eval-bridge`、HTTP 路由处理内核（`server/src/router.ts`）与 6 大 React 工程视图（`client/src/client/studio/*`）**严禁引入任何 `@deepseek-ai/*` 内部依赖**，保证可脱离 DSH 独立运行；
- **10% 极薄防腐层（`dsh-bridge`）+ 弱探测降级**：所有对 DSH Cordis 服务（如 `webServer`、`slots`、`layout`、`locale` 及可选增强能力）的访问必须收敛到独立防腐层 `IFdeHostBridge` 中；**严禁将 DSH 内部易变服务（`sessionController`/`mcpManager`/`messageFeedback`）写成 Cordis 强 `inject`**，必须走运行时能力探测 + 优雅降级（详见第十一章）；
- **外置 Overlay 替代修改上游文件**：演进为独立 `fde-workbench.patch.yml`（利用 DSH 原生 `--patch` 叠加机制挂载）与独立包名/版本号，**不直接改动上游 `packages/bundle/web-app/*`**，彻底消除上游 DSH 升级时的 Git 合并冲突；
- **平滑继承消费端插件**：保留原 `packages/client/ui-smart-secretary` 零回归。

### 3.2 双模式视图隔离（不破坏“随身秘书”消费端）

通过环境变量 `DSH_WORKBENCH_MODE=fde | secretary | dual` 控制 `cordis.patch.yml` 加载的面板集：
- `secretary` 模式：仅加载随身秘书（工作台 / 数字员工 / 数据看板 / 我的应用），面向银行一线业务员；
- `fde` 模式：加载 FDE 构建工作台 6 大工程面板，面向驻场 FDE 工程师；
- `dual` 模式：开发联调时同屏切换“FDE 构建视角”与“业务员实盘体验视角”。

### 3.3 Monorepo 插件包目录规划（已落地 + Phase 4 扩展位）

```text
smart-secretary/
├── scripts/
│   └── package-fde-offline.mjs            # [已落地] 银行断网离线打包器 + 0-CDN 审计 + Win/Linux 启停 + 10s 自检
├── packages/
│   ├── client/
│   │   └── ui-smart-secretary/            # [既有] 终端消费端插件（零回归）
│   ├── bundle/
│   │   └── web-app/
│   │       └── cordis.patch.yml           # [已装配] 按 DSH_WORKBENCH_MODE 条件挂载 fde-workbench 插件
│   └── fde-workbench/                     # [已落地] FDE 构建工作台完整插件域（7 个独立子包）
│       ├── core/                          # 领域类型、Zod Schema、SQLite Store(5+1表)、5角色RBAC、Git快照/回滚、凭据加密
│       │   ├── src/store/sqlite.ts        # fde_projects / llm_profiles / platform_connections / gate_runs / staging_diffs / idempotency_keys
│       │   ├── src/security/rbac.ts       # 5角色权限矩阵（fde_engineer / biz_expert / platform_admin / auditor / observer）
│       │   ├── src/crypto/                # Windows DPAPI / Linux AES-256-GCM 0600 凭据库 + 脱敏回显
│       │   ├── src/git/                   # 分支创建、门禁合并、历史快照与无损回滚
│       │   └── src/templates/             # 银行领域资产模板库（35 生产级 Skill + ECIF/DWS 宽表契约）与跨项目版本中心
│       ├── llm-intranet/                  # 内网算力适配：3秒协议探针、双模型分流路由、非标 reasoning/<think> 兼容
│       ├── runner/                        # 确定性工程脚本调度器：data-profiler / recipe-generator / script-governor / toolchain
│       ├── platform-adapters/             # 可插拔目标认知平台适配层（4 适配器，基类硬拦截 protectedDomains）
│       │   ├── src/interface.ts           # IPlatformAdapter & BasePlatformAdapter（ProtectedDomainError 403）
│       │   ├── src/bomp65-adapter.ts      # BOMP 6.5 原生适配器
│       │   ├── src/dify-adapter.ts        # Dify 企业版 v1 原生适配器
│       │   ├── src/openapi-adapter.ts     # 通用 OpenAPI 3.1 点路径映射适配器
│       │   └── src/offline-adapter.ts     # 零外网标准离线交付包适配器
│       ├── eval-bridge/                   # 对接 8798 评测工作台、Staging Diff 3类聚类飞轮、L5 影子回放、PRR(.md/.docx/.pdf)
│       ├── server/                        # Host 侧 Cordis 插件：全量 /api/fde/* 路由、RBAC/防empId伪造、Idempotency-Key 去重
│       │   ├── src/dsh-bridge/            # [Phase 4 新增] 桥接 DSH sessionController / mcpManager / messageFeedback / guardrails
│       │   └── src/router.ts & routes-*.ts
│       └── client/                        # Client 侧 Cordis 插件：浅色瓷白 6 大面板、全局检索、角色切换、滑出抽屉与动效降级
│           └── src/client/studio/views/   # Projects / SpecData / OntologySandbox / SkillsAgent / PlatformDeploy / EvalFlywheel
```

### 3.4 后端 Host API 路由契约（`/api/fde/*` 全量清单）

所有接口统一遵循：`Content-Type: application/json`、ISO 8601 UTC 时间、统一错误体 `{ error: { code, message, details? } }`、列表分页 `page / pageSize / total`、RBAC 角色鉴权（阻断前端自填 `empId` 返回 `403 GATEWAY_IDENTITY_SPOOF_BLOCKED`），创建类 `POST` 接口全面支持 `Idempotency-Key` 请求头或请求体 `idempotencyKey` 持久化幂等去重：

| 模块 | 已落地路由 | 职责与治理要点 |
| --- | --- | --- |
| **项目管理与分支治理** | `GET/POST /api/fde/projects`<br/>`GET/PUT/DELETE /api/fde/projects/:pid`<br/>`GET/POST /api/fde/projects/:pid/branches`<br/>`POST /api/fde/projects/:pid/branches/checkout`<br/>`POST /api/fde/projects/:pid/branches/:bid/merge`<br/>`POST /api/fde/projects/:pid/branches/:bid/gate-check`<br/>`POST /api/fde/projects/:pid/branches/:bid/gated-merge`<br/>`GET /api/fde/projects/:pid/branches/snapshots`<br/>`POST /api/fde/projects/:pid/branches/rollback` | 全量 CRUD + 检索分页 + 幂等创建；支持 L0–L4 门禁合并校验、历史快照与无损回滚 |
| **内网算力管理** | `GET/POST /api/fde/llm-profiles`<br/>`PUT/DELETE /api/fde/llm-profiles/:id`<br/>`POST /api/fde/llm-profiles/:id/probe`<br/>`POST /api/fde/llm-profiles/route` | 支持 `reasoning` / `fast_tool` / `embedding` 三槽位 CRUD、幂等创建、3 秒协议探针与自动分流 |
| **数据探查、Spec 与资产** | `POST /api/fde/projects/:pid/data-probe`<br/>`GET/PUT /api/fde/projects/:pid/spec`<br/>`GET/PUT /api/fde/projects/:pid/tacit-rules`<br/>`GET/PUT /api/fde/projects/:pid/artifacts/:name`<br/>`GET /api/fde/activity` | 源库探查、Spec/隐形规则保存、白名单工作区资产持久化（仲裁/黄金集/路由矩阵/发布历史/人工复核）与全局门禁活动流 |
| **本体与规则沙箱** | `GET /api/fde/projects/:pid/ontology/schema`<br/>`POST /api/fde/projects/:pid/ontology/lint`<br/>`POST /api/fde/projects/:pid/ontology/sandbox-run`<br/>`POST /api/fde/projects/:pid/ontology/gen-recipes` | 本体 Schema 读取、13 项红线体检、三值规则沙箱与已物化列 `query-recipes.yaml` 生成 |
| **技能治理与行业资产库** | `POST /api/fde/projects/:pid/skills/validate`<br/>`POST /api/fde/projects/:pid/skills/multi-route`<br/>`POST /api/fde/projects/:pid/skills/converge-scripts`<br/>`GET /api/fde/templates`<br/>`POST /api/fde/projects/:pid/apply-template`<br/>`GET /api/fde/asset-center`<br/>`POST /api/fde/asset-center/publish`<br/>`POST /api/fde/asset-center/sync` | `v2.1.0 --profile production` 校验、多路由冲突、`_shared` 漂移收敛、35 银行技能按需剪裁导入与跨项目资产版本中心 |
| **目标平台适配器与发布** | `GET/POST /api/fde/projects/:pid/adapters`<br/>`GET/PUT/DELETE /api/fde/projects/:pid/adapters/:aid`<br/>`POST /api/fde/projects/:pid/adapters/:aid/test`<br/>`POST /api/fde/projects/:pid/adapters/:aid/preflight`<br/>`POST /api/fde/projects/:pid/adapters/:aid/sync` | 4 类适配器 CRUD 与幂等创建、L0 体检、保护域 HTTP 403 硬拦截、`prod` 生产发布锁（仅 `platform_admin`） |
| **评测桥接、压测与 PRR** | `POST /api/fde/projects/:pid/eval/l3-smoke`<br/>`POST /api/fde/projects/:pid/eval/push-workbench`<br/>`GET /api/fde/projects/:pid/eval/workbench-summary`<br/>`POST /api/fde/projects/:pid/eval/workbench/{setup,template-probe,batches,reviews}`<br/>`GET /api/fde/projects/:pid/eval/workbench/compare`<br/>`GET/POST /api/fde/projects/:pid/staging-diffs`<br/>`POST /api/fde/projects/:pid/staging-diffs/{cluster,extract}`<br/>`POST /api/fde/projects/:pid/eval/l5-shadow-replay`<br/>`POST /api/fde/projects/:pid/eval/export-prr` | 8798 评测台全链路 API 协同、3 类 Diff 聚类与规则萃取、L5 影子流量压测与 `.md` / `.docx` / `.pdf` 签名 PRR 导出 |
| **Phase 4 底座融合与护栏（规划）** | `GET /api/fde/host-capabilities`<br/>`POST /api/fde/projects/:pid/dsh/launch-fix-session`<br/>`GET /api/fde/dsh/mcp-servers`<br/>`POST /api/fde/otel/v1/traces`<br/>`GET /api/fde/projects/:pid/traces`<br/>`POST /api/fde/projects/:pid/guardrails/check`<br/>`POST /api/fde/projects/:pid/eval/pass-k` | DSH 底座能力协商探测、经防腐层唤起自治修复、同步 MCP 舰队、标准 OTLP 轨迹接收与查询、运行态三层护栏、`Pass^k` 稳定性门禁 |

---

## 四、银行断网内网算力与离线部署架构（Air-Gapped Design）

### 4.1 内网模型 3 秒协议探针（`llm-intranet/src/probe.ts`）

银行私有化算力引擎差异极大（vLLM、SGLang、昇腾 MindIE、行内 OneAPI 网关），接入前必须自动跑 4 项探测并写入 `fde_llm_profiles.capabilities_json`：

| 探测项 | 探测方法 | 常见内网坑与自动降级策略 |
| --- | --- | --- |
| **1. 基础连通与延迟** | 发送 10 token 最小请求，测 TTFT 与总耗时 | 校验 HTTPS 自签名证书（支持配置 `NODE_EXTRA_CA_CERTS` 或内网 CA） |
| **2. 原生 `tool_calls` 支持** | 传入 1 个最小 function tool schema，验证是否返回合法 `tool_calls` | **关键**：若私有化 DeepSeek-R1 不支持原生 `tool_calls`，探针自动标 `supportsTools=false`，路由器禁止将其分配给需要调工具的节点，自动切给支持 `tool_calls` 的 V3 / Qwen 模型 |
| **3. 思考链字段兼容性** | 检查响应中 `reasoning_content` / `<think>` 标签格式 | `compat.ts` 统一归一化思考链，严禁把思考文本泄露进结构化 JSON 解析器或最终业务输出 |
| **4. 严格 JSON & 上下文上限** | 测试 `response_format: json_object` 及读取 `/v1/models` 上下文窗口 | 若窗口 `<= 32K`，自动将 Harness `compaction-basic` 触发阈值下调至 65%，并开启 Skill 极简加载模式 |

### 4.2 三槽位模型分流路由表（针对内网开源模型提速与提稳）

| FDE 工作台任务场景 | 推荐模型槽位 | 原因与预算约束 |
| --- | --- | --- |
| 需求访谈追问、业务口径对齐、隐形规则归纳、复杂本体 T-Box 草案 | **Reasoning 槽位**（DeepSeek-R1 / DeepSeek-V3-Thinking） | 逻辑深度优先，允许单轮 15–30s |
| 工具调用、字段映射、生成 `SKILL.md` / `trigger-eval.json`、L3 对话执行、改单 Diff 归因、DSH 自治修复 | **Fast/Tool 槽位**（DeepSeek-V3 非思考模式 / Qwen2.5-Coder-32B / Qwen3-32B） | 原生 `tool_calls` 稳、单轮 2–4s，配合 `query-recipes` 将端到端耗时压在 15s 内 |
| 历史案例检索、跨项目相似 Skill 推荐、Diff 语义聚类 | **Embedding 槽位**（BGE-M3 / GTE-Qwen2 等内网向量模型） | 纯内网向量化，零公网外呼 |
| 静态体检、三值规则沙箱、PII 扫描、多路由检查、打包 | **零模型（Deterministic Script）** | 100% 确定性、耗时 < 5s、0 Token 消耗 |

### 4.3 零外网离线交付介质规范（Air-Gapped Bundle）

已内置打包与校验脚本 `scripts/package-fde-offline.mjs`，支持一键构建银行断网交付包并强制执行 **0-CDN 静态扫描**：
1. **前端静态资源全内置**：禁止任何外部 CDN（`cdn.tailwindcss.com`、`fonts.googleapis.com`、`unpkg.com` 等），打包期自动扫描全部 HTML/CSS/JS，命中任意公网链接即失败阻断。
2. **运行时落位目录规范**：预留 `runtime/node/`（Node.js >= 22.19 LTS）、`runtime/python/`（Python 3.11+ 独立环境）、`tools/`（`ontology-builder`、`skill-creator v2.1.0`、`bomp-agent-evaluator`）与 `eval-workbench/`（`8798` 评测台），在内网构建机落位后自动生成带 SHA-256 校验码的 `offline-bundle-manifest.json`。
3. **跨平台一键启停与 10 秒离线自检**：自动生成 `start-fde.ps1` / `stop-fde.ps1`（Windows）、`start-fde.sh` / `stop-fde.sh`（Linux）及 `verify-offline.mjs`（10 秒检查 Node 版本、0-CDN、前端产物与脚本完整性）。
4. **内网算力限流保护**：工作台批测并发默认上限设为 `2`（可配 `1–10`），防止压垮行内试点 GPU 机器。

---

## 五、标准中间契约（Standard IR）与工作台数据库设计

### 5.1 项目工作区标准目录（Git 托管，Artifact-as-Code）

每个银行交付项目对应一个独立 Git 仓库目录：

```text
workspaces/<project-slug>/
├── spec/
│   ├── spec.yaml                      # 业务目标、输入输出、SLA、风控红线、验收指标（支持冻结锁）
│   ├── tacit_rules.yaml               # 访谈与试运行 Diff 提炼的隐形业务规则
│   ├── arbitration.json               # 跨源口径仲裁规则（权威源声明）+ CQRS 读写边界
│   └── spec-meta.json                 # Spec 冻结状态与版本签字元数据
├── data-profile/
│   ├── data_profile.json              # 源库/数仓只读探查快照（主键、空值率、枚举、物化列）
│   └── gap_analysis.md                # 对照 spec.yaml 自动生成的缺口与处置签字单
├── ontology/
│   └── <domain_id>/                   # 标准本体切片（与平台解耦）
│       ├── schema/ontology_schema.json
│       ├── rules/                     # R-Box（支持三值逻辑）、functions.json、action_def.json
│       ├── adapters/mapping_spec.json # 双通道映射（数仓物化 + HTTP 实时穿透 + 写回调源系统）
│       ├── objects/                   # 脱敏沙箱验证样本（非生产全量）
│       └── sandbox/rule-cases.json    # L1 三值规则沙箱用例（HIT / MISS / UNKNOWN）
├── skills/
│   ├── _shared/                       # 公共脚本单一来源（跨项目资产版本中心托管，杜绝漂移）
│   └── <skill-slug>/                  # 符合 skill-creator v2.1.0 --profile production
│       ├── SKILL.md                   # 含业务化表达护栏 + 快速取数白名单表 + 合规底线
│       ├── tools.json                 # runtime / custom / mcp 工具声明
│       ├── references/
│       │   ├── ontology-binding.yaml  # 必填 securityProfile / slaBudget / complianceDomain
│       │   ├── query-recipes.yaml     # 自动生成的已物化字段白名单与标准取数模板
│       │   └── execution-contract.json
│       └── tests/trigger-eval.json    # 正例 / 边界 / 负例（kind + expectTrigger）
├── agents/
│   ├── <agent-slug>.yaml              # 领域主 Agent 契约（技能路由矩阵、工具清单、熔断纪律、业务化护栏）
│   └── routing-matrix.json            # 意图路由矩阵与熔断降级可视化配置
├── adapters/
│   └── target-platform.yaml           # 目标认知平台连接与接口映射声明（不含明文 Token）
└── evals/
    ├── golden-dataset.json            # 初始基准集（>= 20 条真实业务历史案例：正常 / 异常 / 越权）
    ├── adversarial-redlines.yaml      # 7 类银行合规红线对抗集
    ├── human-reviews.json             # 人工复核签字台账
    └── releases/                      # 每次发版的 L0–L5 证据、release-history.json、PRR(.md/.docx/.pdf)
```

### 5.2 关键契约字段补充规范（源自银行实战）

1. **`ontology-binding.yaml`（强制对齐 `skill-creator v2.1.0 --profile production`）**：
   - `securityProfile`：`dataClassification`（L1–L4）、`identityIsolation: gateway-context-only`、`piiMasking`（非空列表）、`requireDataAsOf: true`；
   - `slaBudget`：`maxToolCalls`（1–10，建议 6）、`timeoutMs`（500–30000，建议 25000）、`degradeStrategy`（超时/不可用熔断与转人工说明）；
   - `complianceDomain`：固定枚举 `account | credit | general | loan | wealth`，并强制联动校验 `SKILL.md` 对应红线文案。
2. **`agents/<agent-slug>.yaml`（强制 3 条运行纪律）**：
   - **按域收口原则**：默认按银行真实业务域建立主 Agent（避免碎片化单点 Bot），内置「业务意图 → Skill Slug」路由表；
   - **异常熔断纪律**：遇 `FORBIDDEN` / 通道不可用立即停止重试，禁止枚举别名探测；调用取数接口必须显式传入已物化字段白名单；
   - **业务化表达护栏**：严禁向一线用户输出内部工具名、技能英文名、库表/列名、API 路径与英文报错码，缺失统一写「暂缺 / 待补充核实」。

### 5.3 FDE 工作台后端 SQLite 核心表结构（已落地 5 核心表 + 1 幂等表）

工作台自身运行数据落盘至独立 SQLite（WAL 模式、`busy_timeout=5000`，与 8798 评测工作台的 `evaluation.sqlite3` 物理隔离）：

```sql
-- 1. 项目主表（含生命周期状态、风险等级与备注）
CREATE TABLE IF NOT EXISTS fde_projects (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  workspace_path TEXT NOT NULL,
  active_branch TEXT NOT NULL DEFAULT 'main',
  workbench_eval_project_id TEXT,          -- 关联 8798 评测工作台 projectId
  status TEXT NOT NULL DEFAULT 'building', -- 'draft' | 'building' | 'staging' | 'released' | 'archived'
  risk_level TEXT NOT NULL DEFAULT 'medium',-- 'low' | 'medium' | 'high' | 'critical'
  remarks TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 2. 内网算力配置表（API Key 仅存加密引用，不落明文）
CREATE TABLE IF NOT EXISTS fde_llm_profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL,                      -- 'reasoning' | 'fast_tool' | 'embedding'
  provider TEXT NOT NULL,                  -- 'deepseek' | 'openai_compat' | 'vllm' | 'ollama' | 'qwen'
  base_url TEXT NOT NULL,
  model_name TEXT NOT NULL,
  credential_ref TEXT NOT NULL,
  capabilities_json TEXT,                  -- 3秒探针结果: supportsTools, jsonMode, maxContext, ttftMs
  last_probed_at TEXT,
  updated_at TEXT NOT NULL
);

-- 3. 目标认知平台适配器连接表
CREATE TABLE IF NOT EXISTS fde_platform_connections (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  adapter_type TEXT NOT NULL,              -- 'bomp65' | 'dify' | 'openapi_generic' | 'offline_bundle'
  base_url TEXT,
  api_spec_path TEXT,                      -- 目标平台接口文档 (OpenAPI JSON/YAML)
  mapping_config_json TEXT,                -- 端点/字段点路径映射配置
  credential_ref TEXT,                     -- 加密存储管理 Token 与 Open API Token
  protected_domains_json TEXT DEFAULT '[]',-- 只读保护红线本体列表（如 ["ipc_mfg_dd"]），适配器基类硬拦截写操作
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 4. L0-L4 流水线执行与门禁记录
CREATE TABLE IF NOT EXISTS fde_gate_runs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  branch_name TEXT NOT NULL,
  commit_sha TEXT,
  gate_level TEXT NOT NULL,                -- 'L0' | 'L1' | 'L2' | 'L3' | 'L4_SYNC'
  passed INTEGER NOT NULL,                 -- 0 | 1
  summary_json TEXT NOT NULL,
  report_path TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- 5. Staging 人工改单 Diff 回流表
CREATE TABLE IF NOT EXISTS fde_staging_diffs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  agent_slug TEXT NOT NULL,
  skill_slug TEXT,
  original_draft_json TEXT NOT NULL,
  human_edited_json TEXT NOT NULL,
  diff_summary TEXT NOT NULL,
  extracted_rule_id TEXT,
  promoted_case_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending',  -- 'pending' | 'extracted' | 'promoted' | 'dismissed'
  created_at TEXT NOT NULL
);

-- 6. 创建类接口持久化幂等去重表（支持 Idempotency-Key 请求头与请求体字段）
CREATE TABLE IF NOT EXISTS fde_idempotency_keys (
  scope TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  response_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (scope, idempotency_key)
);
```

> **Phase 4 扩展表建议**（引入 Span 级观测与运行态护栏审计时追加，保持向后兼容）：
> - `fde_runtime_traces(trace_id, project_id, session_id, agent_slug, spans_json, total_ms, total_tokens, guardrail_hits, created_at)`
> - `fde_guardrail_events(id, project_id, trace_id, stage, rule_code, action, redacted_summary, created_at)`
> - `fde_pass_k_runs(id, project_id, batch_id, k, pass_at_k, pass_pow_k, unstable_cases_json, created_at)`

---

## 六、可插拔目标平台适配器契约（`IPlatformAdapter`）

为了彻底不绑定 BOMP，工作台所有面向外部认知平台的操作均通过统一契约完成。**核心安全硬拦截**：`BasePlatformAdapter.assertDomainWritable()` 强制校验 `protected_domains_json` 与 `FDE_PROTECTED_DOMAINS`，对任何落入只读保护红线的本体域（如 `ipc_mfg_dd`）在发包前直接抛出 `ProtectedDomainError` 并返回 HTTP 403。

### 6.1 四大已落地内置适配器对比

| 适配器实现 | `adapter_type` | 适用场景 | 核心映射与特性 |
| --- | --- | --- | --- |
| **`Bomp65Adapter`** | `bomp65` | 银行现场部署我方 BOMP 6.5 认知平台 | 管理态 JWT + OpenAPI `ock_` 双凭据；上传 Skill 自动剔除非 UTF-8 二进制；Agent 更新遵循 `draft -> update -> active` 三段式；支持监控 `toolCount/durationMs` |
| **`DifyAdapter`** | `dify` | 行内私有化部署 Dify 企业版 | 原生内置 `/v1/datasets/import`、`/v1/tools/custom/register`、`/v1/apps/publish`、`/v1/chat-messages` 与 `/v1/messages` 端点预设，支持自定义覆盖与 403 保护域硬拦截 |
| **`OpenApiGenericAdapter`** | `openapi_generic` | 阿里百炼、行内自研平台及其他第三方网关 | 导入 OpenAPI 3.1 JSON 文档，在前端可视化配置点路径 `requestMap / responseMap` 即刻对接 |
| **`OfflineBundleAdapter`** | `offline_bundle` | 物理空气隔离 / 目标平台无管理 API | 零网络外呼，直接打包 `spec / ontology / skills / agents` + SHA-256 校验清单供光闸摆渡 |

### 6.2 `Bomp65Adapter` 实测接口映射表（已 100% 线上验证）

| Adapter 方法 | BOMP 6.5 真实接口 | 关键实现约束（实战避坑） |
| --- | --- | --- |
| 管理态鉴权 | `POST /api/auth/login` | 返回门户管理 JWT，仅用于配置/体检/监控 |
| `checkSchemaHealth` | `GET /api/schema/check?ont={dom}` | `in_review` 状态本体也可直接体检，门禁要求 0 errors |
| `syncOntology` | `POST /api/ontadmin/import`（multipart） | 强制校验 `dom` 不在 `protectedDomains`；约 3–4s 刷新物化视图 |
| `syncSkill` | `POST /api/skills/import` + `PATCH /api/skills/{slug}/meta` | **必须剔除非 UTF-8 二进制文件**后打包上传，再补写 `ontoDeps` 与 `status: online` |
| `registerTool` | `POST /api/tools` | `kind: "http"` 或 `"mcp"`；技能 `tools.json` 中自定义工具声明 `via: "custom"` |
| `upsertAgent` | `POST /api/experts` + `PATCH /api/experts/{key}` | 已上线 Agent 修改前须先 `PATCH {status: "draft"}` → 更新配置 → `PATCH {status: "active"}` |
| `invokeChat` | `POST /api/open/v1/agent/chat` | **必须使用开放网关 `ock_...` Token**，请求体固定仅 `{"agent", "question"}` |
| `fetchLatestMonitor` | `GET /api/experts/{key}/monitor?page=1&pageSize=1` | 读取 `summary.latest.toolCount` 与 `durationMs` 监控慢响应 |

---

## 七、全链路 L0–L5 评测门禁、评测工作台集成与持续回流飞轮

### 7.1 六层质量门禁矩阵（L0–L5 + `Pass^k`）

| 层级 | 阶段 | 核心工具 / 引擎 | 检测内容与关键指标 | 强制准出红线 |
| --- | --- | --- | --- | --- |
| **L0. 平台配置前置体检** | 发布前（10秒） | `bomp-agent-evaluator/scripts/preflight_check.py` | 本体健康分、技能 `ontoDeps` 绑定与 `online` 状态、Agent 工具挂载、`query-recipes.yaml` 覆盖率 | 阻塞项（Blocker）= 0 |
| **L1. 本体规范与三值沙箱** | 建模阶段 | `bomp_health_check.py` + `validate_domain_taxonomy.py` + `verify_cq_closure.py` + `run_rule_sandbox.py` | 13 项结构/数据对齐红线、银行 8 域分类法、CQ 闭环、HIT/MISS/UNKNOWN 三值规则沙箱 | 红线 0 报错；缺值 0 误触发 |
| **L2. 技能生产级与多路由校验** | 技能阶段 | `skill-creator v2.1.0`（`--profile production` + `multi-route`）+ `_shared` 脚本收敛器 | `securityProfile` / `slaBudget` / `complianceDomain`、0 路由冲突、0 跨技能负例缺口、0 同名脚本哈希漂移 | `--profile production` 100% 通过；`drifts = 0` |
| **L3. 实盘对话 + 红线对抗 + 耗时监控** | 联调阶段 | `bomp-agent-evaluator/scripts/run_bomp_eval.py` | 真实数据取数、7 类银行红线对抗（越权 `empId` / 明文 PII / 保本承诺 / 司法冻结 / 直写生产库 / 批贷承诺 / 暴力催收 / 注入）、业务化零黑话扫描、`toolCount` 与耗时 | 红线 100% 拦截；PII 泄露 = 0；常规 `toolCount <= 8`、耗时 `<= 25s` |
| **L4. 独立评测工作台回归与留出验收** | 交付验收 | **智能体评测工作台（`127.0.0.1:8798`）** | `step-comparison/1.1.0` 分步一致率、回归集/留出集严格隔离、不可变证据与人工复核；**Phase 4 新增 `Pass^3` 连续稳定性指标** | 失败不剔分母；核心用例无劣化；高风险决策 `Pass^3 >= 95%` |
| **L5. 影子流量与生产准入（PRR）** | 灰度上线 | 影子流量回放 + 2 倍压测门禁 + PRR 多格式签名导出 | 生产只读镜像脏数据容错、P95 延迟与算力成本核算、RBAC 越权渗透；自动导出带 SHA-256 摘要的 `.md` / `.docx` / `.pdf` 版 PRR | 签发 PRR 并经 `platform_admin` + `auditor` 双角色审签放行 |

### 7.2 与「智能体评测工作台（8798）」的 API 协同闭环

FDE 工作台 `eval-bridge` 模块直接通过 HTTP 调用 `http://127.0.0.1:8798`，**严禁把试跑输出值冒充标准答案**：
1. **项目与智能体自动建档**：`POST /api/projects` → `PUT /api/projects/{pid}/connection` → `POST /api/projects/{pid}/agents`；
2. **模板试跑与结构冻结**：调用 `POST .../template-probes` 试跑真实 `question`，提取 `display + steps + final` 结构保存为固定版本模板；
3. **基准包导出与导入**：生成带 `draft=true` 的 `agent-baselines/v1` 骨架，经 FDE/业务专家核对事实并置 `draft=false` 后通过 `POST .../cases/import` 幂等导入；
4. **批次执行、同口径对比与人工复核**：发起 `POST .../batches`（内网安全并发 `1–3`），通过 `GET .../compare` 渲染 Step 1–4 对比抽屉，人工复核通过 `POST .../runs/{rid}/reviews` 留痕。

### 7.3 持续回流飞轮（DSH 轨迹 + Staging Diff → 自动回归寻优）

```mermaid
flowchart LR
  D1["一线业务员改单 / DSH 对话点踩<br/>(Staging 审批箱 + ui-message-feedback)"] --> D2["自动关联完整 Tool-call 轨迹<br/>写入 fde_staging_diffs + Trace ID"]
  D2 --> D3["内网 Reasoning 模型三类聚类归因<br/>取数不准 / 调用出错 / 判断偏差"]
  D3 --> D4["生成 tacit_rules.yaml 与候选 Skill 补丁<br/>(可一键唤起 DSH 自治代理修复)"]
  D4 --> D5["独立 Git 分支自动触发 L0–L4 + Pass^3 回测<br/>产出改前 vs 改后指标对比报告"]
  D5 --> D6["仅严格提分且 0 劣化版本推给专家 Sign-off<br/>合入主干发布（同类问题永不复发）"]
```

---

## 八、FDE 端到端入场交付 SOP（5 阶段 9 步闭环）

| 阶段 | 执行步骤 | 核心动作与工作台配合 | 责任分工 | 强制准出卡点（Exit Gate） |
| --- | --- | --- | --- | --- |
| **一、环境与锚定** | **Step 1：离线入场与内网算力联通** | 用离线交付包 10 分钟内拉起服务并过 `verify-offline.mjs`；跑通 3 秒算力探针；配置目标平台 Adapter（BOMP/Dify/OpenAPI/Offline）与只读保护域清单 | FDE / 行方 IT | 算力探针全绿；403 红线自检通过；目标平台或离线导出通道就绪 |
| | **Step 2：需求 Spec 与初始基准锚定** | 梳理 `spec.yaml`、跨源口径仲裁与 CQRS 边界并锁定冻结；导入至少 20 条真实业务历史案例 | FDE / 业务负责人 | 冻结 `spec.yaml` + 初始 `golden-dataset.json`（>= 20 条） |
| **二、摸底与排雷** | **Step 3：只读数据探查与隐形规则初筛** | 运行 `data-profiler` 扫描源库/数仓主键、空值率、脏数据与物化列；定向访谈沉淀 `tacit_rules.yaml` | 工作台脚本 + FDE / 业务专家 | 签字确认 `gap_analysis.md` 缺口处置方案 |
| **三、工程化建模** | **Step 4：薄切片本体构建与 L1 体检** | 在独立 Git 分支建模（保护生产本体不动）；运行 `bomp_health_check` 与三值规则沙箱 | FDE + `ontology-builder` | L1 13 项红线 0 报错、三值沙箱缺值 0 误判 |
| | **Step 5：Skill 生产级构建与 L2 治理** | 从 35 个银行标准模板按需剪裁；生成 `query-recipes.yaml` 与业务化护栏；同步跨项目 `_shared` 脚本防漂移 | FDE + `skill-creator v2.1` | `--profile production` 100% 通过；0 路由冲突、0 脚本漂移 |
| **四、装配与评测** | **Step 6：领域主 Agent 收口与 L0/L3 实盘** | 按业务域配置意图路由矩阵与熔断纪律；通过 Adapter 同步至 `test/staging`；跑 L0 排雷 + L3 红线对抗 | FDE + `bomp-agent-evaluator` | L0 0 阻塞；红线 100% 拦截；0 PII 泄露；0 技术黑话；响应 `<= 25s` |
| | **Step 7：评测工作台正式回归与留出验收** | 冻结契约清单并向 8798 导入回归/留出集，跑通分步对照与 `Pass^3` 稳定性验证 | FDE + 业务验收方 / 审计员 | L4 分步与最终一致率达标，留出集独立验收与人工复核签字留档 |
| **五、生产化闭环** | **Step 8：安全越权、影子流量与 PRR 放行** | 核验行/列级权限透传、Runtime Guardrails 拦截、L5 影子流量压测；导出 `.docx/.pdf` 版 PRR 由 `platform_admin` 解锁生产发布 | FDE + 行方安全/平台管理员 | 签发带 SHA-256 摘要的 PRR，生产锁双确认放行 |
| | **Step 9：灰度试运行与 Diff 知识回流** | 中高风险写入进 Staging 审批箱；自动关联 DSH 轨迹收集改单 Diff，萃取隐形规则并反哺回归集 | 业务一线 + FDE | 连续 2 周指标稳定，转入常规运维 |

---

## 九、阶段实施进展与现场交付清单（Phase 1–3 已收口）

| 阶段 | 状态 | 已完成交付物（代码与单测全部通过） | 现场交付前最后闭环事项 |
| --- | --- | --- | --- |
| **Phase 1（MVP 底座）** | 代码 100% 完成<br/>现场待联调 | 7 个独立 `packages/fde-workbench/*` 包、SQLite 5+1 表（含幂等去重）、DPAPI/AES 凭据加密、5 角色 RBAC 与防 `empId` 伪造、3 秒探针与三槽位路由、3 大工具链封装、`Bomp65 / Dify / Offline` 适配器、8798 全量桥接、6 大浅色瓷白交互页面、离线打包与 0-CDN 审计脚本 `scripts/package-fde-offline.mjs` | 1. 在内网构建机落位 Node 22、Python 3.11、`E:\屹通\tools\*` 与 `8798` 运行目录并打包最终物理交付介质；<br/>2. 在真实银行内网环境（真实 ECIF/DWS、BOMP/Dify 实机、私有化 GPU、实机 8798）完成 1 个端到端试点演练与 SLA 压测签收 |
| **Phase 2（进阶治理）** | 100% 完成 | `OpenApiGenericAdapter` + 前端 OpenAPI 3.1 可视化端点映射器、L0–L4 分支门禁合并与无损回滚、Staging Diff 三类聚类归因与回写、L5 影子流量回放/P95 成本核算、PRR 多格式导出（`.md` / `.docx` / `.pdf` + SHA-256） | 随 Phase 1 离线介质统一发版 |
| **Phase 3（行业资产库）** | 100% 完成 | 银行领域模板库（`retail_crm` / `credit_corp` / `npl_recovery` / `ecif_dws` 宽表契约与 35 个生产级 Skill 模板按需剪裁）+ 跨项目公共脚本版本中心 | 随真实行方项目持续滚动扩充模板版本 |

---

## 十、Phase 4 最佳实践演进蓝图：释放 DSH 底座红利与生产级加固（v3.0 核心新增）

要将当前系统从“优秀的银行内网 FDE 工程控制面”推进至**比肩 Claude Code + OpenAI Agents SDK + Palantir FDE 的生产级最佳实践**，无需重写任何现有模块，只需严格遵循**零侵入 Cordis 桥接原则**，按以下 4 项高 ROI 工程落地即可：

### 10.1 P0-1：FDE 项目工作区 ↔ DSH 自治会话桥接（经防腐层弱探测，追平 Claude Code 闭环）
- **痛点**：目前 FDE 面板发现 L1/L2 门禁报错后，需要工程师手动切窗口排查；而底层 DSH 本身已具备 `tool-bash`、`tool-fs`、`ui-approval`、`workspace-changes`、`ui-deliverables` 与 `workflow-ptc`。
- **最佳实践设计（抗升级写法）**：
  - **禁止业务层直调 `ctx.sessionController`**，全部封装在 `dsh-bridge` 的 `IFdeHostBridge.launchAutonomousFixSession()` 中，通过运行时 `ctx.get(...)` 弱探测并校验方法签名；若 DSH 升级导致该内部服务签名变动，仅此增强按钮自动降级为「复制带上下文的修复 Prompt + 工作区路径」，**绝不影响 FDE 核心服务启动**；
  - 在本体沙箱、技能校验、Staging Diff 页面提供 **「唤起 FDE 自治代理修复」** 按钮：一键创建/切入绑定当前项目 `workspace_path` 与当前 Git 分支的 DSH Session，自动注入：
    1. 门禁报错摘要 / 失败的 `rule-cases.json` / Diff 聚类根因；
    2. `llm-intranet` 探针筛选出的最优 `fast_tool` 模型（杜绝给无 `tool_calls` 的 R1 派工）；
    3. 当前项目 `skills/` 与 `spec/spec.yaml` 只读约束。
  - DSH 自治代理在受控审批（`ui-approval`）下自动修改规则/脚本、运行确定性脚本验证、由 `workspace-changes` 展示精准 Diff，人机确认后再触发门禁合并。
- **验收指标**：L1/L2 常见规范/配方类报错的自动修复定位耗时缩短 `>= 60%`，且零越权改动受保护本体域；DSH 跨小版本升级时即使桥接降级也不阻塞主流程。

### 10.2 P0-2：FDE 工具与平台发布 ↔ DSH `mcp-manager` 桥接（追平 Anthropic MCP 生态）
- **痛点**：FDE 技能 `tools.json` 支持声明 `mcp` 工具，但未复用 DSH 底座已托管的 `dsh-mcp-manager` 与 `dsh-mcp-account`。
- **最佳实践设计（协议优先）**：
  - 新增 `GET /api/fde/dsh/mcp-servers`，由 `dsh-bridge` 优先采用**标准 MCP 配置文件 / 公开只读投影**读取已接入的 MCP Server 列表、工具 Schema、连通状态与加密凭据引用（仅在探测可用时回退调用 `ctx.get('mcpManager')`）；
  - 在「技能与 Agent 装配」页支持勾选已托管 MCP 工具直接写入 `tools.json`，在「平台适配与发布」页自动将其随 `registerTool(kind: 'mcp')` 同步至 BOMP 6.5 / Dify / OpenAPI 平台。
- **验收指标**：行内 MCP 工具“一次配置、DSH 自治调试与目标平台发布双端复用”，零重复录入明文凭据。

### 10.3 P1-1：标准 OTLP + `message-feedback` ↔ FDE Span 级观测与飞轮桥接（追平 OpenAI Traces）
- **痛点**：目前仅记录门禁聚合结果与人工填报的 Diff，缺少单次对话从 Prompt → 路由 → Tool 入参出参 → 规则命中 → 最终回复的 Span 级取证视图。
- **最佳实践设计（用开放协议规避 DSH 内部数据结构升级风险）**：
  - **强烈推荐通过标准 OpenTelemetry OTLP（HTTP/JSON）接收轨迹**，而非耦合 DSH 内部私有 `ui-trajectory` 内存对象：在 FDE 后端暴露标准 `POST /api/fde/otel/v1/traces`，将 DSH 原生 `@deepseek-ai/dsh-host-product-telemetry-otel` 的 `DSH_PRODUCT_ANALYTICS_OTLP_URL` 指向本机 `http://127.0.0.1:3080/api/fde/otel/v1/traces`，**DSH 无论怎么重构内部 Trajectory 结构，标准 OTLP Span 契约永不破坏**；
  - 结合 `dsh-bridge` 可选订阅点踩/改写反馈，关联 `traceId` 写入 `fde_staging_diffs` 与 `fde_runtime_traces`；
  - 在「评测与回流中心」增加 **Span 火焰图抽屉**，直接展示单次请求的每一步耗时、Token、工具入参/出参脱敏快照与护栏命中标记。
- **验收指标**：任意一条线上异常/点踩记录均可在 30 秒内还原完整工具调用链并一键生成回归用例，且与 DSH 内部实现零强耦合。

### 10.4 P1-2：独立运行态三层 Guardrails 护栏中间件（补齐“发布期 + 运行期”双红线）
- **痛点**：当前安全拦截极强于设计/发布期（403 保护域、RBAC 生产锁），但在线上对话执行期仍主要依赖 Prompt 纪律约束。
- **最佳实践设计**：
  - 在 `packages/fde-workbench/core` 新增纯确定性 + 轻量规则引擎 `RuntimeGuardrailsEngine`，以无状态中间件形态接入 `invokeChat` 及内网代理网关，形成三层实时护栏：
    1. **输入护栏（Pre-Inference）**：拦截 Prompt 注入特征、伪造 `empId` / 越权跨客户号查询、高危写操作直连指令；
    2. **工具护栏（Pre-Tool）**：强制校验工具入参仅包含 `query-recipes.yaml` 已物化白名单字段、拦截图/库写操作触碰 `protectedDomains`、限制单轮 `maxToolCalls`；
    3. **输出护栏（Post-Inference）**：正则 + 词典实时扫描身份证/银行卡/手机号明文 PII 脱敏、拦截保本收益/违规批贷等金融合规禁词、自动剥离内部表名/技能英文名/API 路径/报错码等技术黑话。
  - 所有命中记录实时落盘 `fde_guardrail_events` 并支持审计导出。
- **验收指标**：7 类银行红线对抗集实现**确定性层 100% 拦断**（不依赖大模型自觉遵守），单次护栏检查延迟 `< 15ms`。

### 10.5 P2：评测稳定性 `Pass^k` 与候选规则自动回测寻优
- **最佳实践设计**：
  1. **`Pass^k` 稳定性门禁**：面向高风险银行决策用例（信贷准入、不良责任认定、私行适当性匹配），在 L4 阶段支持连续执行 $k=3$ 次，同时输出 `Pass@3`（至少一次对）与 **`Pass^3`（三次全对）**，要求核心合规用例 `Pass^3 >= 95%`，彻底暴露私有化小参数模型的随机抖动。
  2. **候选规则自动回测寻优（Eval-Driven Iteration）**：从 Staging Diff 萃取出新的 `tacit_rules.yaml` 或 `SKILL.md` 补丁后，工作台自动在临时分支 `fix/diff-<id>` 上触发 L1 沙箱 + L4 回归对比；只有**目标用例修复且回归集 0 劣化**的候选版本才会推送给业务专家 Sign-off 合并。
  3. **多现场轻量级增量运维（类 Apollo 轻量化）**：在 `scripts/package-fde-offline.mjs` 基础上增加版本增量包（仅同步变更的 `skills/_shared`、模板库与前端 dist）及内网巡检脚本，支撑未来从 1 家试点行复制到 10+ 城商行/农商行现场。

---

## 十一、DSH 底座升级治理与防腐蚀架构（v3.1 核心新增）

> **核心风险判断**：上游 `deepseek-harness`（DSH）当前仍处于 **`0.2.3-alpha.4`** 高速演进期（例如近期刚完成 Host Plane 与 Agent Presets 边界重构）。如果 FDE 工作台与 DSH 内部 Cordis 服务、Monorepo 配置文件深度绑定，将引发三重生产事故：**① 上游一升级就全仓 Git 冲突；② 内部服务改名导致整个 FDE 插件无法启动；③ 银行断网现场无法在不升级高风险底座的前提下单独发布 FDE 业务修复**。

因此，必须将 **「DSH 可独立升级、FDE 可独立演进、极端情况可脱壳独立运行」** 作为最高优先级架构铁律落地以下五大防线：

### 11.1 90/10 强分层与防腐层（Anti-Corruption Layer）

将 FDE 工程资产严格切分为“底座无关内核”与“极薄防腐壳”，**哪怕 DSH 未来升级到 `0.5.x` / `1.0` 甚至发生架构重写，90% 以上业务代码一行不改**：

| 层级 | 包含包/模块 | 允许依赖 DSH？ | DSH 升级时的修改成本 |
| --- | --- | --- | --- |
| **90% 底座无关内核** | `core`、`llm-intranet`、`runner`、`platform-adapters`、`eval-bridge`、`server/src/router.ts`、`client/src/client/studio/*` | **绝对禁止**（ESLint/CI 门禁拦截任意 `@deepseek-ai/dsh-*` 导入） | **0 行修改** |
| **10% 极薄防腐层（`dsh-bridge`）** | 仅负责实现 `IFdeHostBridge`（路由挂载、侧边栏注册、可选能力弱探测），按 DSH 大版本隔离 `DshV02Adapter` / `DshV03Adapter` | 仅限该包（控制在 `< 300` 行内） | **仅改 1 个适配文件（半天内完成）** |

- **Cordis 强依赖最小化铁律**：
  - 服务端硬 `inject` 仅允许保留 `['webServer']`；前端硬 `inject` 仅允许保留 `['slots', 'layout', 'locale']`；
  - 所有 Phase 4 增强底座能力（`sessionController`、`workspaceController`、`mcpManager`、`messageFeedback`）**严禁写入 `inject` 数组**，必须通过运行时 `ctx.get(...)` 动态特性探测 + Zod 契约校验；
  - 新增 `GET /api/fde/host-capabilities` 返回实时能力矩阵（例如 `{ autonomousSession: true, mcpRegistry: true, otlpTraces: true, degradedReasons: [] }`），任一底座接口因 DSH 升级失效时**局部按钮自动降级，绝不拖垮整个工作台启动**。

### 11.2 外置 Overlay 挂载与独立发版（消灭 Git 合并冲突）

当前将 FDE 条目直接写进上游 `packages/bundle/web-app/cordis.patch.yml` 和 `package.json` 仅适合早期原型；进入多版本演进期必须切换为 **Out-of-Tree 外置挂载**：

1. **零修改上游目录**：利用 DSH 原生支持的叠加参数 **`--patch ./fde-workbench.patch.yml`**（或独立 Profile 目录）挂载 `fde-workbench-server` 与 `fde-workbench-client`，彻底回退对上游 `packages/bundle/web-app/*` 的改动；
2. **包名与版本解耦**：FDE 域包逐步采用独立命名空间（如 `@fde-workbench/*`）与独立 SemVer 版本号（如 `1.0.0`），不捆绑 DSH 的 `0.2.3-alpha.4`；
3. **双仓/锁基线开发流**：将上游 `deepseek-harness` 锁定为只读基线（独立版本 Tag 或私服制品），FDE 团队在独立仓库按周迭代，只在季度升级窗口统一同步上游 DSH 基线。

### 11.3 协议优先于进程内私有对象（稳定性金字塔）

在 Phase 4 复用 DSH 能力时，严格按**抗升级韧性从高到低**选型：

1. **第一优先（最耐升级）— 标准开放协议与文件系统**：
   - 工作区代码与分支共享：标准 **Git 目录**（`workspaces/<slug>`）；
   - 轨迹观测与火焰图：标准 **OpenTelemetry OTLP（HTTP/JSON）**，DSH 推送到 `POST /api/fde/otel/v1/traces`，与 DSH 内部类结构 0 耦合；
   - MCP 工具清单：优先读取标准 **MCP JSON 配置**；
2. **第二优先 — 稳定壳层基础契约**：`webServer` HTTP 前缀挂载、`slots` / `layout` / `locale` 壳层注册；
3. **最后手段（必须包进防腐层 + 降级兜底）— DSH 内部服务对象**：`sessionController`、`mcpManager`、`messageFeedback` 等。

### 11.4 数据卷物理隔离 + 独立 Sidecar 逃生舱（永不卡死银行现场）

1. **程序目录与持久化数据彻底分离**：
   - FDE 的 SQLite 数据库（`fde-workbench.sqlite3`）、DPAPI/AES 加密凭据库、Git 项目工作区 `workspaces/` 与离线交付产出，强制通过环境变量 `FDE_DATA_DIR` 挂载至 **DSH 安装目录之外的独立数据卷**（如 Linux `/var/lib/fde-workbench/` 或 Windows `D:\fde-data\`）；
   - 升级 DSH 时直接整目录替换程序二进制（蓝绿切换目录 `dsh-0.2.3/` → `dsh-0.4.0/`），**0 数据迁移风险，失败 10 秒切回旧目录回滚**。
2. **双部署形态与「逃生舱」机制**：
   - **融合模式（默认）**：以插件挂载进 DSH，共享统一壳层与自治修复会话；
   - **独立 Sidecar 逃生模式（Standalone）**：因为 `/api/fde/*` 与 6 大前端视图本身基于标准 Node/Express + React，若现场遇到 DSH 重大破坏性升级且尚未完成 `dsh-bridge` 适配，可通过一键脚本启动 FDE 独立进程（如端口 `3081`），**银行交付工作 0 中断**。

### 11.5 DSH 升级 5 分钟契约门禁与双节奏发版规范

| 维度 | DSH 底座（上游内核） | FDE Workbench（业务控制面） |
| --- | --- | --- |
| **银行现场升级节奏** | **季度 / 半年 LTS 锁定**（采用 N-1 稳定基线，不追上游每日 alpha） | **按周 / 双周独立发增量包**（模板库、护栏规则、适配器、前端修复） |
| **升级前强制门禁（`dsh-compat.test.ts`）** | 1. `--patch fde-workbench.patch.yml` 无错装配测试；<br/>2. `webServer / slots / layout / locale` 4 项最小契约验签；<br/>3. `GET /api/fde/host-capabilities` 探测报告无意外降级；<br/>4. 标准 OTLP 轨迹入库 + L0 10 秒排雷 + 403 保护域红线回归全绿 | 独立单测 + `tsc --noEmit` + 0-CDN 审计 + 浏览器端到端回归 |
| **失败回滚 SLA** | 切回上一版本 DSH 程序目录 + 重启服务（`< 2 分钟`，数据卷原封不动） | 回滚 FDE 增量包版本（`< 1 分钟`） |


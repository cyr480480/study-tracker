# Study Tracker（学习打卡）

面向考研、计算机专业课与算法刷题的一体化个人学习追踪系统。基于 **Cloudflare Worker + D1 SQLite + 零框架原生 ESM 前端** 构建，所有前端静态依赖全部自托管（零外部 CDN），支持离线 PWA、增量云端同步、加密备份容灾以及多生态双向集成。

---

## 核心功能

- **今日学习与智能计划**：番茄 / 正计时专注胶囊（支持跨午夜拆分、白噪音与打断记录）、周计划与可拖拽时间轴、基于近 14 天实际效率的燃尽预测、结合佳明健康数据的轻量日自适应建议。
- **课程管理与 B 站导入**：通过 Worker 同源只读代理 `/api/bili` 直接解析 B 站多 P 视频与合集真实时长，支持倍速折算、课时进度追踪与笔记时间戳跳转。
- **错题本与科学复习（FSRS + Cloze）**：内置 `ts-fsrs` 调度、休息日与负荷均衡、挖空主动回忆（`{{c1::答案::提示}}` / `==答案==`）、图片压缩上传（WebP 离线缓存 + D1 附件表）以及本地/增量 `.apkg` 导出。
- **算法刷题（LeetCode Hot 100）**：内置 Hot 100 题库与思路/代码/错因复盘，支持一键生成 Anki 错题卡片。
- **数据可视化与全局检索**：自研零依赖原生 SVG 图表库（折线、散点、堆叠柱状、环形、年度/52 周热力图，支持键盘无障碍提示）、`Ctrl/Cmd + K` 命令面板与快速录入（Quick Capture）、深浅双主题（对比度 ≥ 4.5:1）与 `320px–1920px` 全宽响应式布局。
- **多生态集成**：
  - **AnkiWeb 云端只读同步**：配合 `tools/anki-cloud-sync` 的 GitHub Actions 定时/网页一键触发拉取，支持每日作答堆叠评分图与水蛭卡（Leeches）预警。
  - **佳明健康联动**：配合 `tools/garmin-cloud-sync` 同步睡眠、HRV、身体电量与训练负荷。
  - **微信读书**：通过官方 API Key 同步书架、划线与想法，支持一键转入复习与双向关联。
  - **百度网盘**：支持网盘网课目录导入、讲义挂载以及端到端加密（PBKDF2-SHA256 + AES-256-GCM）的完整备份云端容灾。
  - **Obsidian 双向同步**：支持目录授权增量写入、冲突预览与 `STUDY-TRACKER:END` 后的手写笔记回流。

---

## 技术架构与安全设计

- **单 Worker + D1 架构**：构建产物为单个 Cloudflare Worker（`dist/server/index.js`），内嵌全部压缩后的静态资源与前端代码，无需 R2 对象存储或外部 CDN。
- **离线优先与三方合并**：前端采用 IndexedDB 主存储（`study-store-v2`）+ Service Worker 离线缓存，联网后通过共享合并引擎（`shared/merge-engine.js`）完成跨设备冲突归并；支持年度冷热归档以规避单行存储上限。
- **凭据加密与隐私隔离**：
  - 微信读书 API Key、百度网盘 OAuth 令牌、GitHub Fine-grained PAT、佳明会话均使用 `server/crypto.js`（AES-256-GCM + AAD 绑定账号，`v1:` 前缀）加密落盘。
  - 所有服务端凭据表严禁进入 `/api/backup` 导出的业务 ZIP、前端 DOM 或日志；所有密钥比对使用常量时间校验。
  - 严格 CSP 响应头、用户输入统一 `esc()` 转义、禁用 `window.alert / prompt / confirm`。

---

## 目录结构

```text
.
├── worker.js                 # Cloudflare Worker 入口与路由分发
├── anki.js / health.js / weread.js / bili.js  # 各生态服务端模块
├── server/                   # 后端核心模块（crypto, archive, attachments, baidu, backup/）
├── shared/                   # 前后端共享合并引擎（merge-engine.js）
├── web/                      # 零框架原生 ESM 前端（css/, js/core/, js/features/, js/views/, vendor/）
├── drizzle/                  # D1 数据库迁移脚本（0000_study.sql ～ 0018_anki_dispatch.sql）
├── tests/                    # 单元、API、安全、性能与 Playwright E2E 回归测试
├── tools/                    # 配套工具（AnkiWeb/佳明云任务模板、本机 Anki 脚本、B 站目录脚本）
├── docs/                     # 分阶段功能与验收说明（V21 / V22 / V23）
├── build.mjs                 # esbuild 压缩构建与 --raw 零依赖构建脚本
└── .github/workflows/ci.yml  # GitHub Actions 持续集成
```

---

## 本地开发与验证

需安装 **Node.js 24**（单元/集成测试依赖内置 `node:sqlite`）：

```bash
npm ci
npm run lint:strict   # Biome 严格静态检查
npm run typecheck     # TypeScript JSDoc 类型检查
npm run build:raw     # 零依赖原始构建
npm run build         # esbuild 生产压缩构建
npm test              # 运行单元、接口、安全与性能测试
```

- 完整 CI 回归（含 Playwright 浏览器测试，需本机 Chrome/Edge）：`npm run ci`
- Python 配套脚本单测：`npm run test:helpers`
- 独立部署包打包与校验：`npm run test:package && npm run test:deploy`

---

## 部署指南

### 1. 数据库初始化（D1）

按编号顺序执行 `drizzle/` 目录下的 `0000_study.sql` 至 `0018_anki_dispatch.sql`。后续迭代请勿修改已有迁移文件，新增表结构从 `0019_*.sql` 顺延。

### 2. 配置托管文件与环境变量

1. 将 `.openai/hosting.json` 中的 `project_id` 替换为你自己的托管项目 ID（或按 Cloudflare Wrangler 配置绑定名为 `DB` 的 D1 数据库）。
2. 在 Worker 环境中配置以下 Secrets / 环境变量（切勿写入代码仓库）：

| 变量名 | 是否必填 | 说明 |
| --- | --- | --- |
| `GARMIN_CONFIG_KEY` | 推荐必填 | 32 字节随机密钥的 Base64 编码，用于加密服务端凭据（未单配时自动复用于 Anki / 微信读书 / 百度网盘） |
| `ANKI_CONFIG_KEY` / `WEREAD_CONFIG_KEY` / `BAIDU_CONFIG_KEY` | 可选 | 如需为各集成单独隔离加密密钥，可分别配置 32 字节 Base64 密钥 |
| `ANKI_WRITER_HASH` | 使用 Anki 同步时必填 | `X-Anki-Key` 写入密钥的 SHA-256 十六进制摘要 |
| `HEALTH_WRITER` / 佳明写入密钥 | 使用佳明同步时必填 | 校验 `POST /api/health` 写入权限 |
| `ANKI_REPO` | 使用网页一键同步时必填 | 你的私有 AnkiWeb 云同步仓库，格式 `owner/anki-cloud-sync` |
| `GARMIN_REPO` | 使用佳明一键同步时必填 | 你的私有佳明云同步仓库，格式 `owner/garmin-health-daily` |
| `OWNER_ACCOUNT` | 可选 | 指定单写者账号标识；未配置时回退单账号判定 |
| `BAIDU_CLIENT_ID` / `BAIDU_CLIENT_SECRET` / `BAIDU_APP_NAME` | 可选 | 百度网盘统一应用凭据（未配置时也可在设置页填写个人应用信息） |

### 3. 构建并部署

```bash
npm run build
```

部署生成的 `dist/server/index.js`（以及 D1 迁移脚本）至你的 Cloudflare Worker / 托管平台即可。

---

## 配套工具与更多文档

- 配套云任务与本机脚本说明：[tools/README.md](tools/README.md)
- AnkiWeb 云端只读同步模板：[tools/anki-cloud-sync/README.md](tools/anki-cloud-sync/README.md)
- 佳明健康云端同步模板：[tools/garmin-cloud-sync/README.md](tools/garmin-cloud-sync/README.md)
- 详细功能与升级说明：[docs/V21.md](docs/V21.md) · [docs/V22.md](docs/V22.md) · [docs/V23.md](docs/V23.md)

---

## 隐私与开源声明

本仓库为公开脱敏版本，不包含任何个人学习记录、私有站点地址、项目 ID、API 密钥或备份文件。自行部署时请务必配置独立的加密密钥与访问权限控制。

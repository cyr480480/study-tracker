# 配套工具说明

本目录存放学习打卡站点的云端同步模板与本机辅助脚本。所有脚本均已脱敏，使用前需配置你自己的站点地址与密钥。

## 目录概览

| 目录 | 用途 |
| --- | --- |
| [anki-cloud-sync/](anki-cloud-sync/README.md) | 基于 GitHub Actions 的官方 AnkiWeb 只读云端同步模板（推荐，不依赖电脑开机） |
| [garmin-cloud-sync/](garmin-cloud-sync/README.md) | 基于 GitHub Actions 的佳明中国区每日健康数据同步模板 |
| `anki-local/` | 本机 Anki 兜底同步（`sync.py`）、错题 JSON 导出 `.apkg`（`export_wrong.py`）、AnkiConnect 增量推送（`push_ankiconnect.py`） |
| `bilibili/` | 当 B 站选集在线代理不可用时，本机获取 B 站视频目录 JSON 的离线脚本（需 Node.js 18+） |

## 常用本机脚本用法

### 1. B 站选集离线导出
在 `tools/bilibili/` 下运行 `获取B站选集.bat`（或 `node bili-catalog.mjs`），输入视频链接后，将生成的 JSON 在站点「课程库 → 导入」中选择导入。

### 2. Anki 错题导出 `.apkg` / AnkiConnect 推送
- **生成 `.apkg`**：安装 Python 3 与 `genanki` 后，在站点「算法刷题」导出错题 JSON，运行 `python tools/anki-local/export_wrong.py <错题.json>`（或拖拽到 `导出错题到Anki.bat`）。
- **AnkiConnect 增量更新**：启动桌面 Anki 并安装 AnkiConnect 插件后，运行 `python tools/anki-local/push_ankiconnect.py <错题.json>`（仅连接本机 `127.0.0.1:8765`，按稳定标签更新字段并保留复习调度）。
- **本机兜底上传统计**：通过环境变量 `ANKI_SITE_URL` 指定你的站点 `/api/anki` 接口地址后运行 `python tools/anki-local/sync.py`（加 `--check` 可仅本地校验不上传）。

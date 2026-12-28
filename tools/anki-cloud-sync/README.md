# anki-cloud-sync（官方 AnkiWeb 云端只读同步模板）

通过 GitHub Actions 定时直接从 **官方 AnkiWeb 服务器** 只读拉取最新学习数据，聚合后上传到学习打卡站点。无需电脑开机或桌面 Anki 手动同步——手机端（AnkiDroid / AnkiMobile）学完并同步到 AnkiWeb 后，云任务即可自动更新站点统计。

## 工作原理与安全设计

- **严格只读**：使用官方无头 Python 包 `anki`（`sync_media=False`），遇到全量同步强制 `upload=False`，遇到 `FULL_UPLOAD` 直接中止，绝不反向写入或覆盖 AnkiWeb 数据。
- **加密增量缓存**：首次同步后将不含媒体的 `collection.anki2` 用 AES-256-GCM（HKDF 派生密钥）加密保存在 GitHub Actions Cache（`.cache/anki-state.enc`），后续仅做轻量增量同步。
- **双版本兼容与回读校验**：兼容含 `leeches`（水蛭卡）的新版与仅含 `collected` + `decks` 的旧版服务端，每次上传均做 SHA-256 回读校验。
- **定时计划**：默认北京时间 `08:00 ～ 00:00` 每 2 小时自动同步一次，也支持手动 `workflow_dispatch` 或由站点页面一键触发。

---

## 配置步骤

### 1. 创建私有仓库并推送本目录

新建一个 **Private（私有）** GitHub 仓库（例如 `anki-cloud-sync`），将本目录（含 `.github/workflows/anki.yml`）推送到 `main` 分支：

```bash
cd tools/anki-cloud-sync
git init -b main
git add .
git commit -m "init anki cloud sync"
git remote add origin https://github.com/<你的GitHub用户名>/anki-cloud-sync.git
git push -u origin main
```

### 2. 配置 GitHub Actions Secrets

在私有仓库 `Settings → Secrets and variables → Actions` 中添加：

| Secret 名称 | 必填 | 说明 |
| --- | --- | --- |
| `ANKI_SITE_URL` | 必填 | 你的站点 Anki 接口地址，例如 `https://your-site.example.com/api/anki` |
| `SITE_SERVICE_TOKEN` | 必填 | 站点服务访问令牌（`OAI-Sites-Authorization`） |
| `ANKI_WRITER` | 必填 | 站点 Anki 写入密钥（其 SHA-256 须与 Worker 的 `ANKI_WRITER_HASH` 一致） |
| `ANKI_SYNC_KEY` | 二选一（推荐） | 通过 `python get_sync_key.py` 换取的 AnkiWeb `hkey`，无需存储明文密码 |
| `ANKI_SYNC_ENDPOINT` | 可选 | `get_sync_key.py` 输出的同步节点地址（如 `https://sync21.ankiweb.net/`），留空自动发现 |
| `ANKI_USERNAME` + `ANKI_PASSWORD` | 二选一 | 若不使用 `ANKI_SYNC_KEY`，可直接填写官方 AnkiWeb 邮箱与密码 |

### 3. 运行验证与本地单测

1. 在私有仓库 **Actions → AnkiWeb cloud sync** 点击 **Run workflow** 验证运行成功。
2. 如需在站点网页一键触发，请在站点 Worker 环境变量配置 `ANKI_REPO=<你的GitHub用户名>/anki-cloud-sync`，并在网页「Anki 学习 → 同步设置」中填入仅授权该仓库 `Actions: Read and write` 的 Fine-grained PAT。

本地单测：

```bash
cd tools/anki-cloud-sync
python -m unittest test_cloud_sync.py -v
```

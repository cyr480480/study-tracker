# garmin-health-daily（佳明健康云端同步模板）

通过 GitHub Actions 定时或手动从佳明中国区采集睡眠、HRV、身体电量与训练负荷并上传至学习打卡站点。

## 工作原理

定时与手动采集共用会话：每次登录由 `garminconnect` 检查到期时间，认证被拒后额外刷新一次。刷新结果使用由初始 `GARMIN_SESSION` 派生的密钥加密保存，仅在登录后和采集期间令牌变化时更新。任务串行执行。

## 配置步骤

1. 新建私有仓库（例如 `garmin-health-daily`），将本目录（含 `.github/workflows/garmin.yml`）推送到 `main` 分支。
2. 在仓库 `Settings → Secrets and variables → Actions` 配置：
   - `HEALTH_SITE_URL`：站点健康接口地址（如 `https://your-site.example.com/api/health`）
   - `SITE_SERVICE_TOKEN`：站点服务访问令牌
   - `HEALTH_WRITER`：站点健康写入密钥
   - `GARMIN_SESSION`：佳明客户端序列化的 JSON 会话（切勿写入仓库、控制台或任务摘要）
3. 在站点 Worker 环境变量配置 `GARMIN_REPO=<你的GitHub用户名>/garmin-health-daily` 即可支持网页一键触发。

## 排障与测试

- 若健康页提示佳明认证失败，先重试一次；仍失败时重新授权佳明中国区，更新 `GARMIN_SESSION` Secret 后重新运行工作流，新会话会自动替换旧密文。
- 升级 `garminconnect` 时请核对 `client._refresh_di_token` 接口并运行本地单测：

```bash
python -m unittest test_session.py -v
```

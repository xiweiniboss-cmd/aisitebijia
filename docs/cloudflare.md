# Cloudflare Workers 部署（vinext）

本 fork 通过 [vinext](https://github.com/cloudflare/vinext) 部署到 Cloudflare Workers，Worker 名 `aisitebijia`。

- 构建：`npm run build:vinext`（输出到 `.cloudflare/`，已 gitignore）
- 本地预览：`npm run start:vinext`
- 部署：先 `npx cf auth login`（或设置 `CLOUDFLARE_API_TOKEN`），再 `npm run deploy:vinext`
- 配置：`cloudflare.config.ts`（nodejs_compat、静态资源、Cron Trigger）；入口 `worker/index.ts`

## 定时采集

原 `vercel.json` 的 cron（每天 02:00 UTC 调 `/api/cron/collect-prices`）改为 Cloudflare Cron Trigger `0 2 * * *`，
由 `worker/index.ts` 的 `scheduled()` 带 `Authorization: Bearer $CRON_SECRET` 调用同一路由。未设置 `CRON_SECRET` 时跳过。

## 环境变量 / Secrets（在 Worker 设置里添加）

未配置 Supabase 时前台使用内置演示数据。完整功能需要：

| 变量 | 用途 |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase 项目 URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | 服务端读写（secret） |
| `ADMIN_PASSWORD` | /admin 后台登录密码（secret） |
| `CRON_SECRET` | 定时采集鉴权（secret） |
| `CRON_PUBLIC_BASE_URL` | 定时采集回写地址，如 https://aisitebijia.xiweiniboss.workers.dev |
| `NEXT_PUBLIC_GA_MEASUREMENT_ID` | 可选，GA4 |

`NEXT_PUBLIC_*` 变量在构建时内联，需在构建环境中设置后重新构建部署。

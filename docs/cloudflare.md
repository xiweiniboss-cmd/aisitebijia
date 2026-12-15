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

## 「祀的画」上线验证

在 GitHub 上确认目标提交的 `Workers Builds: aisitebijia` 检查成功。访问正式站，打开「设置」并选择「祀的画」，检查首页是否同时展示三张订阅卡，商品列表是否显示湖畔背景。刷新页面、进入商品详情页，确认皮肤选择仍然保留。启用系统的「减少动态效果」后，飘枫动效应停止。

如果页面没有更新，可将线上 `/si-lake.webp` 和 `/si-maple.svg` 的 SHA-256 与目标提交中 `public/` 下的同名文件对比。

# Cloudflare Workers 部署（vinext）

本 fork 通过 [vinext](https://github.com/cloudflare/vinext) 部署到 Cloudflare Workers，Worker 名 `aisitebijia`。

- 构建：`npm run build:vinext`（输出到 `.cloudflare/`，已 gitignore）
- 本地预览：`npm run start:vinext`
- 部署：先 `npx cf auth login`（或设置 `CLOUDFLARE_API_TOKEN`），再 `npm run deploy:vinext`
- 配置：`cloudflare.config.ts`（nodejs_compat、静态资源、Cron Trigger）；入口 `worker/index.ts`

## 后台登录和本地验证

`/admin` 先在服务端验证会话，再读取渠道、提交记录和采集日志。浏览器登录后使用有效期 8 小时的 HttpOnly Cookie，生产环境仅通过 HTTPS 发送。点击「退出」会清除当前浏览器的 Cookie。修改 `ADMIN_PASSWORD` 会使之前签发的会话失效。原有采集脚本可继续通过请求头提交凭据。

在本地演示环境中运行以下检查。只使用测试值，避免连接生产数据库。

1. 执行 `npm ci`、`npm run lint` 和 `npm test`。离线测试会模拟数据库异常，最后应看到三个测试组通过。
2. 在已被 Git 忽略的 `.dev.vars` 中填写 `ADMIN_PASSWORD=local-fixture` 和独立的测试用 `CRON_SECRET`。执行 `npm run build:vinext`，再用 `npm run start:vinext -- --host 127.0.0.1` 启动本地预览。
3. 在另一个终端执行 `node scripts/test-market.mjs http://127.0.0.1:4173 /usr/bin/chromium`，按实际安装位置替换 Chromium 路径。此测试调用本地登录、退出和只读接口，模拟渠道写入。可用相同参数运行 `scripts/test-search.mjs` 和 `scripts/test-showcase.mjs`。
4. 切换构建工具后执行 `npm run typecheck`，它会重新生成 Next.js 路由类型。Next.js 和 vinext 会写入相同的 `.next/types/routes.d.ts`，请顺序执行构建。使用 `npm run build` 检查 Next.js 构建。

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

## 首页报价缓存

`EXPLORER_KV` 由 `cloudflare.config.ts` 的 `bindings.kv()` 声明，首次部署需要创建 KV 命名空间的权限。每 10 分钟执行的 `/api/cron/sync-prices` 在同步成功后将公开首页汇总写入 `explorer:v5`。正常定时运行每天约写入 144 次，另有每次生成汇总的 Supabase 查询和各节点按需读取 KV 的用量。这里不存搜索词、完整报价列表或管理数据。

首次部署后检查定时任务日志和 KV 中的 `generatedAt`。同步失败不会覆盖上一份快照。首页优先读本地或边缘缓存，缺失或超过 5 分钟时再尝试共享快照。快照超过 1 分钟会在访问时触发后台刷新，超过 5 分钟显示提示，达到 15 分钟后改为等待实时查询。数据库出错时仍允许显示 6 小时内的上次成功结果并标注数据可能过期。未配置 KV 时仍可直接查询数据库。

复测时记录首个报价可见时间和 LCP。首页会提前传输加载提示，单看 HTML 首字节不能判断报价是否就绪。

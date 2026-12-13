import { bindings, defineConfig, defineWorker, triggers } from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: "aisitebijia",
    entrypoint: "./worker/index.ts",
    compatibilityDate: "2026-12-12",
    compatibilityFlags: ["nodejs_compat"],
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    // Was vercel.json "crons": /api/cron/collect-prices at 02:00 UTC daily
    // plus hourly PriceAI snapshot sync (/api/cron/sync-prices)
    triggers: [triggers.scheduled({ schedule: "0 2 * * *" }), triggers.scheduled({ schedule: "17 * * * *" })],
    env: {
      ASSETS: bindings.assets(),
    },
    // Keep the site on its single workers.dev URL (cf deploy otherwise enables per-version Preview URLs).
    previewUrls: false,
  }),
});

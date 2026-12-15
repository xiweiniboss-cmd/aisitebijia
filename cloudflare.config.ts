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
    triggers: [
      triggers.scheduled({ schedule: "0 2 * * *" }),
      triggers.scheduled({ schedule: "17 * * * *" }),
      // Extra import window on Dec 15 UTC. Remove once the verified snapshot is live.
      triggers.scheduled({ schedule: "3,8,13 15 15 12 *" }),
    ],
    env: {
      ASSETS: bindings.assets(),
      // Shared with the parse sites (live chat + rate counters). Schema lives in
      // xiweiniboss-cmd/allfeedback shared/migrations; this Worker never migrates it.
      PARSE_DB: bindings.d1({ id: "70f93ce3-4631-4987-ab6b-54188a73a134", name: "parse_log" }),
      // Chat attachments are stored under chat/<sessionId>/ like the parse sites.
      FEEDBACK_BUCKET: bindings.r2({ name: "xhs-feedback-files" }),
    },
    // Keep the site on its single workers.dev URL (cf deploy otherwise enables per-version Preview URLs).
    previewUrls: false,
  }),
});

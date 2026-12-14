import { defineConfig } from "vite";
import vinext from "vinext";
import { cloudflare } from "@cloudflare/vite-plugin";

// Safari on one iPhone gets an empty 404 for the tiny shared icon chunk
// (CN2NmRHV.js, 261 bytes); the price explorer imports it statically, so the
// whole page falls into global-error. Inline small shared chunks into their
// consumers so fewer, larger static chunks are fetched. Only browser bundles
// are affected. Lazy boundaries (feedback, pet, floater, conversation) are
// dynamic entries, not common chunks, so their isolation is kept.
export default defineConfig({
  plugins: [
    vinext(),
    cloudflare({
      viteEnvironment: {
        name: "rsc",
        childEnvironments: ["ssr"],
      },
    }),
  ],
  environments: {
    client: {
      build: {
        rollupOptions: {
          preserveEntrySignatures: false,
          output: {
            codeSplitting: {
              experimentalInlineCommonChunks: { maxSize: 4096 },
            },
          },
        },
      },
    },
  },
});

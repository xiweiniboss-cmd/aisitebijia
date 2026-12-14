import { upsertRawOffer } from "@/lib/admin";
import { adminAction } from "@/lib/admin-action";
import { z } from "zod";
import { offerSchema } from "@/lib/crawl-log";

const schema = offerSchema.omit({ sourceId: true }).extend({
  price: z.coerce.number().nonnegative().nullable().optional(),
  currency: z.string().default("CNY"),
  status: z.enum(["in_stock", "low_stock", "out_of_stock", "unknown"]).default("unknown"),
  stockCount: z.coerce.number().int().nullable().optional(),
});

export const POST = adminAction(schema, "保存失败。", async (payload) => ({
  offer: await upsertRawOffer(payload),
}));

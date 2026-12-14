import { collectorKinds } from "../../../../../scripts/lib/collectors.mjs";
import { deleteSource, updateSourceState, upsertSource } from "@/lib/admin";
import { adminAction } from "@/lib/admin-action";
import { z } from "zod";

const createSchema = z.object({
  name: z.string().min(1),
  entryUrl: z.string().url(),
  baseUrl: z.string().url().nullable().optional(),
  collectionMethod: z.enum(["public_json", "browser", "http", "manual"]).default("manual"),
  collectorKind: z.enum(collectorKinds).nullable().optional(),
  enabled: z.boolean().default(true),
  notes: z.string().nullable().optional(),
});

const patchSchema = z.object({
  id: z.string().min(1),
  enabled: z.boolean().optional(),
  collectionMethod: z.enum(["public_json", "browser", "http", "manual"]).optional(),
  collectorKind: z.enum(collectorKinds).nullable().optional(),
  notes: z.string().nullable().optional(),
});

const deleteSchema = z.object({
  id: z.string().min(1),
  deleteOffers: z.boolean().default(false),
});

export const POST = adminAction(createSchema, "保存来源失败。", async (payload) => ({
  source: await upsertSource(payload),
}));

export const PATCH = adminAction(patchSchema, "更新来源失败。", async (payload) => ({
  source: await updateSourceState(payload),
}));

export const DELETE = adminAction(deleteSchema, "删除来源失败。", deleteSource);

import { collectorKinds } from "../../../../../../scripts/lib/collectors.mjs";
import { z } from "zod";
import { approveSubmission } from "@/lib/submissions";
import { reviewAction } from "@/lib/admin-action";

const schema = z.object({
  id: z.string().min(1),
  name: z.string().trim().max(200).optional().nullable(),
  collectionMethod: z.enum(["public_json", "browser", "http", "manual"]).optional(),
  collectorKind: z.enum(collectorKinds).nullable().optional(),
});

export const POST = reviewAction(schema, "审核失败。", ({ id, name, collectionMethod, collectorKind }) =>
  approveSubmission(id, { name: name ?? null, collectionMethod, collectorKind }),
);

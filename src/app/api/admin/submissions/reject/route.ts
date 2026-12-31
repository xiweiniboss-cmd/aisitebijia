import { z } from "zod";
import { rejectSubmission } from "@/lib/submissions";
import { reviewAction } from "@/lib/admin-action";

const schema = z.object({
  id: z.string().min(1),
  reviewerNote: z.string().trim().max(500).optional().nullable(),
});

export const POST = reviewAction(schema, "操作失败。", async (payload) => ({
  submission: await rejectSubmission(payload.id, payload.reviewerNote ?? null),
}));

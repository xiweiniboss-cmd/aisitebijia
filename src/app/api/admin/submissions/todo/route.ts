import { z } from "zod";
import { markSubmissionCollectorTodo } from "@/lib/submissions";
import { reviewAction } from "@/lib/admin-action";

const schema = z.object({
  id: z.string().min(1),
  note: z.string().trim().max(500).optional().nullable(),
});

export const POST = reviewAction(schema, "加入待办失败。", async (payload) => ({
  submission: await markSubmissionCollectorTodo(payload.id, payload.note ?? null),
}));

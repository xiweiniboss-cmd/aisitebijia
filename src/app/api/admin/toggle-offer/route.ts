import { adminAction } from "@/lib/admin-action";
import { getSupabaseServerClient } from "@/lib/supabase";
import { z } from "zod";

const schema = z.object({
  id: z.string().min(1),
  hidden: z.boolean(),
});

export const POST = adminAction(schema, "更新失败。", async ({ id, hidden }) => {
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase 尚未配置，无法更新报价。");
  const { error } = await supabase
    .from("raw_offers")
    .update({ hidden, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw error;
  return {};
});

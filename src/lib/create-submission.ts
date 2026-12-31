import "server-only";
import { parseSubmissionMetadata } from "./submission-metadata";
import { getSupabaseServerClient } from "./supabase";
import { stableId } from "./utils";

export class SubmissionError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function createSubmission(input: {
  url: string;
  name?: string | null;
  contact?: string | null;
  notes?: string | null;
  submitterIp?: string | null;
  rateLimitPerHour?: number;
}): Promise<{ id: string; status: "pending" }> {
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new SubmissionError(500, "Supabase 尚未配置，无法接受提交。");

  let url: URL;
  try {
    url = new URL(input.url);
  } catch {
    throw new SubmissionError(400, "URL 格式不正确。");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new SubmissionError(400, "仅支持 http/https。");
  const normalizedUrl = url.href;

  const ip = input.submitterIp || null;
  const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();

  const { data: dupRows, error: duplicateError } = await supabase
    .from("channel_submissions")
    .select("id")
    .eq("url", normalizedUrl)
    .gte("created_at", fiveMinAgo)
    .limit(1);
  if (duplicateError) throw duplicateError;
  if (dupRows?.length) {
    throw new SubmissionError(409, "该链接刚刚被提交过，请稍后再试。");
  }

  if (ip) {
    const rateLimitPerHour = input.rateLimitPerHour ?? 5;
    const { count, error: countError } = await supabase
      .from("channel_submissions")
      .select("id", { count: "exact", head: true })
      .eq("submitter_ip", ip)
      .gte("created_at", oneHourAgo);
    if (countError) throw countError;
    if ((count || 0) >= rateLimitPerHour) {
      throw new SubmissionError(429, "提交过于频繁，请稍后再试。");
    }
  }

  const { parsedTitle, parsedMeta } = await parseSubmissionMetadata(url);
  const id = stableId("submission", normalizedUrl, ip || "", Date.now().toString());
  const { error } = await supabase.from("channel_submissions").insert({
    id,
    url: normalizedUrl,
    name: input.name?.trim() || null,
    contact: input.contact?.trim() || null,
    notes: input.notes?.trim() || null,
    parsed_title: parsedTitle,
    parsed_meta: parsedMeta,
    status: "pending",
    submitter_ip: ip,
  });
  if (error) throw error;

  return { id, status: "pending" };
}

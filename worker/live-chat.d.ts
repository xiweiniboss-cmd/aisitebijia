export type LiveChatEnv = {
  PARSE_DB?: unknown;
  FEEDBACK_BUCKET?: unknown;
  TURNSTILE_SECRET_KEY?: string;
  TURNSTILE_DISABLED?: string;
};

export function createLiveChat(
  site: string,
  opts?: { now?: () => number },
): { handle(request: Request, env: LiveChatEnv): Promise<Response | null> };

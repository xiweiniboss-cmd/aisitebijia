// Keep these tiers identical in the public catalog and in the database used by the sync.
export const priceAiProducts = [
  ["chatgpt-plus-trial", "ChatGPT Plus 试用订阅", "ChatGPT", "试用成品号", "试用或短期 Plus 成品号，时长及质保以商家说明为准。"],
  ["chatgpt-pro-10x", "ChatGPT Pro 10x", "ChatGPT", "Pro / 10x", "商家明确标注为 10x 的 Pro 充值或成品号。"],
  ["chatgpt-codex-credits", "Codex 额度充值", "ChatGPT", "Codex 点数", "个人账号的 Codex 额外使用点数，不含通用 API 余额。", "API额度"],
  ["claude-team-standard", "Claude Team Standard", "Claude", "Standard / 1.25x", "Claude Team 标准席位，混合选项按基础档计价。"],
  ["claude-team-premium", "Claude Team Premium", "Claude", "Premium / 6.25x", "Claude Team 高级席位，按商家标注的 6.25x 档比价。"],
  ["gemini-ultra-5x", "Google AI Ultra 5x", "Gemini", "Ultra / 5x", "Gemini Ultra 5x 档会员或家庭组席位。"],
  ["grok-premium", "Grok Premium", "Grok", "Premium", "Grok Premium 订阅或组合套餐，可能包含半月权益。"],
].map(([id, displayName, platform, spec, summary, productType = "订阅/会员"]) =>
  ({ id, displayName, platform, spec, summary, productType, aliases: [displayName.toLowerCase()] }));

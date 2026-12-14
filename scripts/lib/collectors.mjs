const KAMI_HOSTS = new Set([
  "ai666.dnxb.cc",
  "aisou.pro",
  "caowo.store",
  "faka.redeemgpt.com",
  "feifei.shop",
  "talkai.cyou",
  "yh-mo.xyz",
  "zzshu.com",
]);

const DUJIAO_HOSTS = new Set([
  "burstpro-ai.online",
  "card.kxandyou.com",
  "kapay.shop",
  "shop.aitonse.com",
  "shop.auto-subscribe.com",
  "ultra.makelove.cloud",
]);

// Callers provide their own fallback text and policy for unrecognized shops.
export function inferCollectorKind(host, text = "") {
  if (KAMI_HOSTS.has(host)) return "kami";
  if (DUJIAO_HOSTS.has(host)) return "dujiao";
  if (host === "pay.qxvx.cn" || host === "pay.ldxp.cn") return "shopApi";
  if (host === "upgrade.xiaoheiwan.com") return "xiaoheiwan";
  if (host === "aifk.opensora.de") return "opensoraHtml";
  if (host === "makerich.club") return "makerichHtml";
  if (host === "bei-bei.shop") return "beibeiHtml";
  if (text.includes("burstpro")) return "dujiao";
  return null;
}

export const collectorKinds = /** @type {const} */ ([
  "auto", "kami", "dujiao", "shopApi", "xiaoheiwan", "opensoraHtml",
  "makerichHtml", "beibeiHtml", "browser", "unsupported",
]);

/** @param {unknown} value */
export function collectorKind(value) {
  return collectorKinds.find((kind) => kind === value) ?? null;
}

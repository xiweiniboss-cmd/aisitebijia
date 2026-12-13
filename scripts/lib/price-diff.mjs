// 补差价 / 补拍 / 补运费 style listings are payment helpers ("pay the difference"), not real products.
// Their price is meaningless (¥1 per unit, or a ¥10 deposit with "下单后找客服补差价"), so they must
// never be stored as offers. Normal products that merely say "可补差价升级 / 支持差价升级" are kept.
const ALWAYS = /差价链接|补拍|补款|补运费|补邮费|补邮/;
const PAY_DIFF = /(专用|专拍|订单|升级|拍此|拍这个)\s*补差价|补差价\s*(用|专用|专拍|链接|拍这|拍此)|^\s*[【\[(（]?\s*补差价/;
const DEPOSIT = /下单后[^，。,.；;]{0,8}补差价/;

export function isPriceDiffListing(title) {
  const value = String(title || "");
  if (!value.includes("补") && !value.includes("差价")) return false;
  return ALWAYS.test(value) || PAY_DIFF.test(value) || DEPOSIT.test(value);
}

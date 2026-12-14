import { isPlaceholderPrice } from "../../scripts/lib/offer-rules.mjs";
import { isImportedSourceId } from "./import-sources";
import type { CanonicalProduct, ProductGroup, RawOffer } from "./types";

export const platformOptions = [
  "ChatGPT",
  "Claude",
  "Gemini",
  "Grok",
  "API/CDK",
  "邮箱",
  "其他",
] as const;

export const productTypeOptions = [
  "订阅/会员",
  "成品账号",
  "邮箱/账号",
  "API额度",
  "接码/验证",
  "虚拟卡",
  "工具账号",
  "其他",
] as const;

export const canonicalCatalog: CanonicalProduct[] = [
  {
    id: "chatgpt-free-account",
    slug: "chatgpt-free-account",
    displayName: "ChatGPT 普号",
    platform: "ChatGPT",
    productType: "成品账号",
    spec: "普通账号",
    summary: "ChatGPT 普号、Free 号、白号或 OpenAI 普通账号。",
    aliases: ["chatgpt free", "gpt 普号", "openai 普号", "白号", "普通号", "普通账号"],
  },
  {
    id: "chatgpt-plus",
    slug: "chatgpt-plus",
    displayName: "ChatGPT Plus",
    platform: "ChatGPT",
    productType: "订阅/会员",
    spec: "Plus",
    summary: "ChatGPT Plus 月卡、成品号、直充、代充、卡密、CDK 或自助开通。",
    aliases: [
      "gpt plus",
      "增强版",
      "chatgpt plus",
      "plus 月卡",
      "plus 一个月",
      "plus 卡密",
      "plus 直充",
      "plus 成品号",
      "plus 独享账号",
      "plus 账号",
      "plus 日抛",
      "puls",
      "pulus",
    ],
  },
  {
    id: "chatgpt-team-business",
    slug: "chatgpt-team-business",
    displayName: "ChatGPT Team / Business",
    platform: "ChatGPT",
    productType: "订阅/会员",
    spec: "Team / Business",
    summary: "Team、Business、团队号、母号、邀请或自动拉。",
    aliases: ["team", "团队", "商业版", "business", "t5", "t5倍", "母号", "自动拉", "直拉", "邀请", "团队号"],
  },
  {
    id: "chatgpt-pro-5x",
    slug: "chatgpt-pro-5x",
    displayName: "ChatGPT Pro 5x",
    platform: "ChatGPT",
    productType: "订阅/会员",
    spec: "Pro / 5x",
    summary: "ChatGPT Pro 5x 充值、代开或卡密。",
    aliases: ["pro 5x", "专业版", "pro x5", "5倍", "100刀", "100 美元", "100美元"],
  },
  {
    id: "chatgpt-pro-20x",
    slug: "chatgpt-pro-20x",
    displayName: "ChatGPT Pro 20x",
    platform: "ChatGPT",
    productType: "订阅/会员",
    spec: "Pro / 20x",
    summary: "ChatGPT Pro 20x 充值、代开或卡密。",
    aliases: ["pro 20x", "专业版", "pro x20", "20倍", "200刀", "200 美元", "200美元"],
  },
  {
    id: "chatgpt-pro-500",
    slug: "chatgpt-pro-500",
    displayName: "ChatGPT Pro 500刀档",
    platform: "ChatGPT",
    productType: "订阅/会员",
    spec: "Pro / 500 刀 · Pro Max",
    summary: "ChatGPT Pro 500 刀档代充、卡密或成品号。",
    aliases: ["pro 500", "专业版", "500刀", "pro max"],
  },
  {
    id: "chatgpt-pro-unspecified",
    slug: "chatgpt-pro-unspecified",
    displayName: "ChatGPT Pro（未注明档位）",
    platform: "ChatGPT",
    productType: "订阅/会员",
    spec: "Pro",
    summary: "标题里看不出 100/200/500 刀档位的 ChatGPT Pro 商品，下单前请到商家页确认档位。",
    aliases: ["chatgpt pro", "专业版", "gpt pro", "25x", "50x"],
  },
  {
    id: "chatgpt-go",
    slug: "chatgpt-go",
    displayName: "ChatGPT Go",
    platform: "ChatGPT",
    productType: "订阅/会员",
    spec: "Go",
    summary: "ChatGPT Go 月卡、年卡、代充、卡密或成品权益。",
    aliases: ["chatgpt go", "gpt go"],
  },
  {
    id: "chatgpt-misc",
    slug: "chatgpt-misc",
    displayName: "ChatGPT 其他 / 未细分",
    platform: "ChatGPT",
    productType: "其他",
    spec: "未细分",
    summary: "归在 ChatGPT 大类、标题里看不出具体档位的商品，例如教程、提链、组合包或周边服务。",
    aliases: ["chatgpt 其他", "gpt 其他"],
  },
  {
    id: "openai-api-cdk",
    slug: "openai-api-cdk",
    displayName: "API / CDK / 额度",
    platform: "API/CDK",
    productType: "API额度",
    spec: "API 额度 / CDK",
    summary: "通用 API、中转、余额、额度、Codex API 或 OpenAI API 商品。",
    aliases: ["api cdk", "codexapi", "codex api", "token", "中转", "余额", "额度"],
  },
  {
    id: "claude-pro-month",
    slug: "claude-pro-month",
    displayName: "Claude Pro",
    platform: "Claude",
    productType: "订阅/会员",
    spec: "Pro",
    summary: "Claude Pro 订阅、直充或卡密。",
    aliases: ["claude pro", "克劳德", "专业版", "pro 尼区", "claude 月卡"],
  },
  {
    id: "claude-max-5x",
    slug: "claude-max-5x",
    displayName: "Claude Max 5x",
    platform: "Claude",
    productType: "订阅/会员",
    spec: "Max / 5x",
    summary: "Claude Max 5x 官方套餐、账号或代开。",
    aliases: ["claude max x5", "克劳德", "旗舰版", "max 5x"],
  },
  {
    id: "claude-max-20x",
    slug: "claude-max-20x",
    displayName: "Claude Max 20x",
    platform: "Claude",
    productType: "订阅/会员",
    spec: "Max / 20x",
    summary: "Claude Max 20x 官方套餐、账号或代开。",
    aliases: ["claude max x20", "克劳德", "旗舰版", "max 20x"],
  },
  {
    id: "claude-account",
    slug: "claude-account",
    displayName: "Claude 普号 / 兑换号",
    platform: "Claude",
    productType: "成品账号",
    spec: "普通账号",
    summary: "Claude 普号、free 号、礼品卡兑换专用号。",
    aliases: ["claude free", "克劳德", "claude 普通账号", "claude 普号"],
  },
  {
    id: "gemini-pro-year",
    slug: "gemini-pro-year",
    displayName: "Gemini Pro",
    platform: "Gemini",
    productType: "订阅/会员",
    spec: "Pro",
    summary: "Gemini Pro 年卡、成品号、CDK、优惠链接或自助充值。",
    aliases: ["gemini pro", "双子座", "专业版", "gemini 一年", "gemini 12个月", "gemini cdk"],
  },
  {
    id: "gemini-ultra",
    slug: "gemini-ultra",
    displayName: "Google AI Ultra / Gemini Ultra",
    platform: "Gemini",
    productType: "订阅/会员",
    spec: "Ultra",
    summary: "Gemini Ultra、Google AI Ultra、企业 Ultra、反重力或 Flow 积分。",
    aliases: ["ai ultra", "双子座", "gemini ultra", "250美元", "反重力", "flow"],
  },
  {
    id: "super-grok",
    slug: "super-grok",
    displayName: "Super Grok",
    platform: "Grok",
    productType: "订阅/会员",
    spec: "Super",
    summary: "Super Grok 成品号、卡密、直充、激活码、月卡或年卡。",
    aliases: ["super grok", "格罗克", "supergrok", "grok super", "grok 激活码"],
  },
  {
    id: "grok-account",
    slug: "grok-account",
    displayName: "Grok 普号 / 体验号",
    platform: "Grok",
    productType: "成品账号",
    spec: "普通账号 / 体验",
    summary: "Grok 普号、体验卡、短期成品号。",
    aliases: ["grok 普号", "格罗克", "grok 体验", "直登成品"],
  },
  {
    id: "gemini-plus",
    slug: "gemini-plus",
    displayName: "Gemini Plus",
    platform: "Gemini",
    productType: "订阅/会员",
    spec: "Plus",
    summary: "Google AI Plus / Gemini Plus 月卡、6 个月激活链接、充值或 CDK（比 Gemini Pro 低一档）。",
    aliases: ["gemini plus", "双子座", "增强版", "google ai plus", "gemini 6个月"],
  },
  {
    id: "grok-plus",
    slug: "grok-plus",
    displayName: "Grok Plus",
    platform: "Grok",
    productType: "订阅/会员",
    spec: "Plus",
    summary: "Grok Plus 月卡、成品号、直充或卡密（比 Super Grok 低一档）。",
    aliases: ["grok plus", "格罗克", "增强版", "gro plus", "gr0k plus"],
  },
  {
    id: "grok-ultra",
    slug: "grok-ultra",
    displayName: "Grok Ultra / Heavy",
    platform: "Grok",
    productType: "订阅/会员",
    spec: "Ultra / Heavy",
    summary: "Grok Ultra（200 刀档）、SuperGrok Heavy 成品号、月卡或直充（高于 Super Grok 的顶档）。",
    aliases: ["grok ultra", "格罗克", "grok heavy", "supergrok heavy", "50x"],
  },
  {
    id: "email-account",
    slug: "email-account",
    displayName: "邮箱账号",
    platform: "邮箱",
    productType: "邮箱/账号",
    spec: "邮箱",
    summary: "纯邮箱商品，包括 Gmail、Google 邮箱、Outlook、Hotmail 或 Microsoft 邮箱。",
    aliases: ["gmail", "google 邮箱", "outlook", "hotmail", "微软邮箱", "域名邮箱"],
  },
  {
    id: "virtual-card",
    slug: "virtual-card",
    displayName: "虚拟卡",
    platform: "其他",
    productType: "虚拟卡",
    spec: "VISA / MasterCard",
    summary: "VISA、MasterCard、0刀卡、1刀卡、BIN 卡或虚拟信用卡。",
    aliases: ["visa", "mastercard", "虚拟卡", "虚拟信用卡", "0刀卡", "1刀卡", "bin 卡", "485954", "paypal 虚拟卡"],
  },
  {
    id: "phone-verification",
    slug: "phone-verification",
    displayName: "接码 / 验证服务",
    platform: "其他",
    productType: "接码/验证",
    spec: "短信 / 手机号验证",
    summary: "手机接码、短信验证码、一次性验证、注册辅助验证等服务。",
    aliases: ["接码", "手机接码", "短信验证", "验证码", "一次性接码", "手机号验证"],
  },
  {
    id: "other-tool-account",
    slug: "other-tool-account",
    displayName: "其他工具账号",
    platform: "其他",
    productType: "工具账号",
    spec: "AI / SaaS 工具账号",
    summary: "Windsurf、Kiro、Cursor、Suno、OpenClaw 等非主平台工具账号或权益。",
    aliases: ["cursor", "kiro", "windsurf", "suno", "openclaw", "工具账号"],
  },
  {
    id: "other-product",
    slug: "other-product",
    displayName: "其他商品",
    platform: "其他",
    productType: "其他",
    spec: "其他",
    summary: "教程、代理、社交账号、流量服务、资料、无法识别商品等。",
    aliases: ["other", "教程", "代理", "社交账号", "资料"],
  },
];

const catalogById = new Map(canonicalCatalog.map((item) => [item.id, item]));
const legacyCanonicalIdMap: Record<string, string> = {
  "chatgpt-plus-month": "chatgpt-plus",
  "chatgpt-plus-account": "chatgpt-plus",
};

export function getCanonicalProduct(id: string): CanonicalProduct {
  return catalogById.get(legacyCanonicalIdMap[id] || id) ?? catalogById.get("other-product")!;
}

export function resolveOfferProduct(
  offer: RawOffer,
  canonicalProducts: CanonicalProduct[] = canonicalCatalog,
): CanonicalProduct {
  const mappedId = offer.canonicalProductId ? legacyCanonicalIdMap[offer.canonicalProductId] || offer.canonicalProductId : null;

  const override = titleProductOverride(offer.sourceTitle, mappedId || "");
  if (override) return getCanonicalProduct(override);
  // Imports have authoritative source tiers unless a narrow title rule contradicts them.
  if (mappedId && isImportedSourceId(offer.sourceId)) return getCanonicalProduct(mappedId);

  const classified = classifyByKeywords(offer.sourceTitle, { tags: offer.tags, categorySlug: offer.categorySlug });
  if (classified.id !== "other-product") return classified;
  if (mappedId && catalogById.has(mappedId)) return getCanonicalProduct(mappedId);
  if (mappedId) return canonicalProducts.find((product) => product.id === mappedId) ?? classified;

  return classified;
}


// null leaves the original classification intact. An explicit "other-product"
// must win over the stored tier, including when reading an old snapshot.
function titleProductOverride(title: string, productId: string) {
  const t = String(title || "").toLowerCase().replace(/×/g, "x").replace(/\s+/g, " ").trim();
  if (/office\s*365/.test(t)) return "other-product";
  if (/notion/.test(t)) return "other-tool-account";
  if (/专用/.test(t) && /邮箱|gmail|hotmail|outlook/.test(t)) return "email-account";

  // A completed verification or an account/top-up is not a verification service.
  if (!/已过\s*kyc|成品号|直充/.test(t) && /kyc(?:\s*[一-龥]{0,4}认证|\s*(?:连接提取|✅\s*主动触发))|代认证|代过|门户验证/.test(t)) return "other-product";

  const gemini = productId.startsWith("gemini-") || /gemini|google\s*ai/.test(t);
  const claude = productId.startsWith("claude-") || /claude|克劳德/.test(t);
  const gpt = productId.startsWith("chatgpt-") ||
    (!/gemini|google\s*ai|claude|克劳德|grok/.test(t) && /gpt|openai|codex\s*pro|\b(?:plus|team|business)\b/.test(t));

  // Don't match 非零元购, 100元 or decimal prices ending in zero.
  const offer = t
    .replace(/(?:非|不是|并非)\s*(?:(?:0|零)\s*元)?\s*(?:试用资格号?|试用号?|资格号|免费版|免费账号)/g, "")
    .replace(/免费版\s*才(?:能|可以)(?:充值|充)/g, "");
  const trial = /试用资格|试用(?:母号|号|装)|体验号|体验卡|白嫖|免费领|免费版|免费账[户号]|free\s+trial/.test(offer) ||
    /(?:^|[^\d.非\s])\s*(?:0|零)\s*元/.test(offer);
  // A top-up that requires an eligible buyer is not selling the account.
  const account = /资格(?:老)?号/.test(offer) &&
    !/(?:需|须|自备|自带)[^，。|｜]{0,8}资格号|资格号\s*(?:代充|直充)/.test(offer);
  if (trial || account) {
    return gpt || (account && !gemini && !claude && !/grok|反重力|antigravity/.test(t)) ? "chatgpt-free-account" : "other-product";
  }

  if (gemini) {
    // Exclude negated card requirements, e.g. 无需绑卡 and 免绑卡.
    if (/随机包|试用|绑卡|不带\s*pro|资格普号/.test(offer.replace(/(?:无需|不需(?:要)?|不用|免)\s*绑卡/g, ""))) return "other-product";
    if (/ultra|ulrta/.test(t)) return "gemini-ultra";
    if (/pro(?![a-z])/.test(t)) return "gemini-pro-year";
  }
  if (claude && /(?:^|\D)5\s*x|x\s*5(?!\d)/.test(t) && /(?:^|\D)20\s*x|x\s*20(?!\d)/.test(t)) {
    return "other-product";
  }

  // API credit packs and other platforms can also quote dollars or multipliers.
  if (productId === "openai-api-cdk" || /api\s*(?:额度|中转)|中转站/.test(t)) return null;
  if (gpt || /^(?:pro\s*500(?!\d)|500\s*刀$)/.test(t)) {
    if (/pro\s*500(?!\d)|\$\s*500(?!\d)|(?:^|\D)500\s*刀/.test(t)) return "chatgpt-pro-500";
    // Do not read "10x 25号" as x25, or "25x" as a 5x subscription.
    if (/(?:^|\D)(?:25|50)\s*x|(?:^|\D)x\s*(?:25|50)(?!\d|号|日)/.test(t)) return "chatgpt-pro-unspecified";
    if (/gpt[\s-]*go(?![a-z])/.test(t)) return "chatgpt-go";
    if (/plus/.test(t) && /半价资格/.test(t) && /直充/.test(t)) return "chatgpt-plus";
  }
  return null;
}

type OfferContext = {
  tags?: string[] | string | null;
  categorySlug?: string | null;
};

export function classifyOffer(title: string, context: OfferContext = {}): CanonicalProduct {
  const override = titleProductOverride(title, "");
  return override ? getCanonicalProduct(override) : classifyByKeywords(title, context);
}

function classifyByKeywords(title: string, context: OfferContext): CanonicalProduct {
  const value = normalizeTitle(title);
  const contextValue = normalizeTitle([normalizeTags(context.tags), context.categorySlug].filter(Boolean).join(" "));

  if (isVerificationService(value)) {
    return getCanonicalProduct("phone-verification");
  }

  if (isVirtualCardProduct(value)) {
    return getCanonicalProduct("virtual-card");
  }

  if (isSupportService(value)) {
    return getCanonicalProduct("other-product");
  }

  if (isOtherTool(value)) {
    return getCanonicalProduct("other-tool-account");
  }

  if (isApiProduct(value)) {
    return getCanonicalProduct("openai-api-cdk");
  }

  if (isPureEmail(value)) {
    return getCanonicalProduct("email-account");
  }

  if (isClaudeProduct(value)) {
    if (matches(value, ["20x", "x20", "20×", "max 20", "max x20"])) {
      return getCanonicalProduct("claude-max-20x");
    }

    if (matches(value, ["5x", "x5", "5×", "max 5", "max x5"])) {
      return getCanonicalProduct("claude-max-5x");
    }

    if (matches(value, ["pro", "尼区", "月卡", "直充", "代充", "激活码", "卡密"])) {
      return getCanonicalProduct("claude-pro-month");
    }

    return getCanonicalProduct("claude-account");
  }

  if (isGeminiProduct(value)) {
    if (matches(value, ["ultra", "250美元", "250 美元", "反重力", "flow", "45k", "25k", "企业"])) {
      return getCanonicalProduct("gemini-ultra");
    }

    return getCanonicalProduct("gemini-pro-year");
  }

  if (isGrokProduct(value)) {
    if (matches(value, ["super", "supergrok", "heavy", "月卡", "年卡", "激活码", "卡密", "直充", "充值"])) {
      return getCanonicalProduct("super-grok");
    }

    return getCanonicalProduct("grok-account");
  }

  if (isAmbiguousPlusPackage(value)) {
    return getCanonicalProduct("other-product");
  }

  if (isChatGptProduct(value)) {
    if (isChatGptPro20(value)) {
      return getCanonicalProduct("chatgpt-pro-20x");
    }

    if (isChatGptPro5(value)) {
      return getCanonicalProduct("chatgpt-pro-5x");
    }

    if (isChatGptFreeAccount(value) || isNegatedPlus(value)) {
      return getCanonicalProduct("chatgpt-free-account");
    }

    if (isChatGptTeam(value)) {
      return getCanonicalProduct("chatgpt-team-business");
    }

    if (matches(value, ["plus"])) {
      return getCanonicalProduct("chatgpt-plus");
    }
  }

  if (matches(value, ["codex", "api", "cdk", "token", "额度", "中转", "余额"])) {
    return getCanonicalProduct("openai-api-cdk");
  }

  if (matches(value, ["gmail", "google 邮箱", "谷歌邮箱", "hotmail", "outlook", "微软邮箱", "邮箱"])) {
    return getCanonicalProduct("email-account");
  }

  if (contextValue && matches(contextValue, ["chatgpt", "openai"]) && matches(value, ["plus"])) {
    return getCanonicalProduct("chatgpt-plus");
  }

  return getCanonicalProduct("other-product");
}

export function buildProductGroups(
  offers: RawOffer[],
  canonicalProducts: CanonicalProduct[] = canonicalCatalog,
): ProductGroup[] {
  const map = new Map<string, ProductGroup>();
  const outOfStock = new Map<string, number>();

  for (const offer of offers.filter((item) => !item.hidden)) {
    const product = resolveOfferProduct(offer, canonicalProducts);
    const available = isAvailable(offer);
    // Invalid / stale offers are not listed at all; out-of-stock ones are only counted (they live in the 缺货 section).
    if (!available && !isOutOfStockListing(offer)) continue;

    const current =
      map.get(product.id) ||
      ({
        ...product,
        offers: [],
        offerCount: 0,
        inStockCount: 0,
        outOfStockCount: 0,
        lowestPrice: null,
        lowestPriceLabel: "暂无价格",
        lowestPriceTone: "muted",
        lowestOffer: null,
        latestSeenAt: null,
        anomalyFlags: [],
      } satisfies ProductGroup);

    if (available) current.offers.push(offer);
    else outOfStock.set(product.id, (outOfStock.get(product.id) || 0) + 1);
    map.set(product.id, current);
  }

  for (const product of map.values()) {
    product.offers.sort(compareOffers);
    product.offerCount = product.offers.length;
    product.inStockCount = product.offers.length;
    product.outOfStockCount = outOfStock.get(product.id) || 0;
    const displayLowestOffer = getDisplayLowestOffer(product.offers);
    const priceMeta = getOfferPriceMeta(displayLowestOffer);

    product.lowestOffer = displayLowestOffer;
    product.lowestPrice = displayLowestOffer?.price ?? null;
    product.lowestPriceLabel = priceMeta.label;
    product.lowestPriceTone = priceMeta.tone;
    product.latestSeenAt = latestDate(
      product.offers.map((offer) => offer.verifiedAt || offer.lastSeenAt || offer.capturedAt || offer.sourceUpdatedAt),
    );
    product.anomalyFlags = collectProductFlags(product);
  }

  return Array.from(map.values()).sort((a, b) => {
    const stockDelta = Number(b.inStockCount > 0) - Number(a.inStockCount > 0);
    if (stockDelta !== 0) return stockDelta;

    return (a.lowestPrice ?? Number.MAX_SAFE_INTEGER) - (b.lowestPrice ?? Number.MAX_SAFE_INTEGER);
  });
}

export function compareOffers(a: RawOffer, b: RawOffer): number {
  const availableDelta = Number(isAvailable(b)) - Number(isAvailable(a));
  if (availableDelta !== 0) return availableDelta;

  const priceDelta =
    (a.price ?? Number.MAX_SAFE_INTEGER) - (b.price ?? Number.MAX_SAFE_INTEGER);
  if (priceDelta !== 0) return priceDelta;

  const seenB = b.verifiedAt || b.lastSeenAt || b.capturedAt || b.sourceUpdatedAt || "";
  const seenA = a.verifiedAt || a.lastSeenAt || a.capturedAt || a.sourceUpdatedAt || "";
  return seenB.localeCompare(seenA);
}

export function isAvailable(offer: RawOffer): boolean {
  if (offer.status === "out_of_stock") return false;
  if (!hasUsablePrice(offer)) return false;
  if (!offer.url) return false;
  if (offer.effectiveStatus && ["unavailable", "stale", "failed"].includes(offer.effectiveStatus)) return false;
  if (offer.freshnessStatus && ["expired", "failed"].includes(offer.freshnessStatus)) return false;
  if (isExpired(offer.expiresAt)) return false;

  return true;
}

/**
 * A valid offer the source marks out of stock: shown only in the collapsed 缺货 section, never in the main list,
 * lowest price or in-stock stats. Expired / stale / failed or unusable rows are invalid, not out of stock.
 */
export function isOutOfStockListing(offer: RawOffer): boolean {
  if (offer.hidden || offer.status !== "out_of_stock") return false;
  if (!hasUsablePrice(offer) || !offer.url) return false;
  if (offer.effectiveStatus && ["stale", "failed"].includes(offer.effectiveStatus)) return false;
  if (offer.freshnessStatus && ["expired", "failed"].includes(offer.freshnessStatus)) return false;
  return !isExpired(offer.expiresAt);
}

export function getOfferPriceMeta(
  offer: RawOffer | null | undefined,
): { label: string; tone: ProductGroup["lowestPriceTone"] } {
  if (!offer || !hasUsablePrice(offer)) return { label: "暂无有货价", tone: "muted" };

  if (!isAvailable(offer)) {
    return { label: "缺货", tone: "danger" };
  }

  return { label: "有货", tone: "good" };
}

function getDisplayLowestOffer(offers: RawOffer[]): RawOffer | null {
  const displayPool = offers.filter((offer) => hasUsablePrice(offer) && isAvailable(offer));
  if (!displayPool.length) return null;

  return [...displayPool].sort((a, b) => {
    const priceDelta = (a.price ?? Number.MAX_SAFE_INTEGER) - (b.price ?? Number.MAX_SAFE_INTEGER);
    if (priceDelta !== 0) return priceDelta;

    return compareOffers(a, b);
  })[0] ?? null;
}

function hasUsablePrice(offer: RawOffer): offer is RawOffer & { price: number } {
  return typeof offer.price === "number" && Number.isFinite(offer.price) && !isPlaceholderPrice(offer.price);
}

export function collectOfferFlags(offer: RawOffer): string[] {
  const flags = new Set<string>();

  if (!isAvailable(offer)) flags.add("缺货");
  if (offer.tags.some((tag) => tag.includes("无质保"))) flags.add("无质保");

  return Array.from(flags);
}

function collectProductFlags(product: ProductGroup): string[] {
  const flags = new Set<string>();
  for (const offer of product.offers) {
    collectOfferFlags(offer).forEach((flag) => flags.add(flag));
  }

  if (product.inStockCount === 0) flags.add("全部缺货");

  return Array.from(flags);
}

function latestDate(values: Array<string | null | undefined>): string | null {
  const timestamps = values
    .filter((value): value is string => Boolean(value))
    .map((value) => new Date(value).getTime())
    .filter(Number.isFinite);

  if (!timestamps.length) return null;
  return new Date(Math.max(...timestamps)).toISOString();
}

function matches(value: string, needles: string[]): boolean {
  return needles.some((needle) => value.includes(needle.toLowerCase()));
}

function isExpired(value: string | null | undefined): boolean {
  if (!value) return false;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) && timestamp <= Date.now();
}

function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[×]/g, "x")
    .replace(/[｜|/【】[\]()（）,，:：\-_/]+/g, " ")
    .replace(/\bpuls\b/g, "plus")
    .replace(/\bpulus\b/g, "plus")
    .replace(/chat\s*gpt/g, "chatgpt")
    .replace(/supergrok/g, "super grok")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeTags(tags: string[] | string | null | undefined): string {
  if (!tags) return "";
  if (Array.isArray(tags)) return tags.join(" ");
  return tags;
}

function isSupportService(value: string): boolean {
  if (matches(value, ["教程", "电话卡", "手机套餐", "代理服务", "并发数", "安装版", "安装教程", "登陆教程", "登录教程"])) {
    return true;
  }

  return false;
}

function isVerificationService(value: string): boolean {
  if (isAiSubscriptionOrAccountTitle(value)) {
    return false;
  }

  if (matches(value, ["已接码", "已手机接码", "已接码验证", "已手机接码验证"])) {
    return false;
  }

  if (matches(value, ["接码", "收码", "短信验证", "验证码", "手机号验证", "手机验证", "一次性验证", "单次接码"])) {
    return true;
  }

  return matches(value, ["验证"]) && matches(value, ["手机号", "手机号码", "短信", "接码"]);
}

function isOtherTool(value: string): boolean {
  return matches(value, [
    "suno",
    "cursor",
    "kiro",
    "windsurf",
    "wind surf",
    "openclaw",
    "open claw",
    "x premium",
    "twitter premium",
    "telegram",
    "facebook",
    "苹果 id",
    "apple id",
  ]);
}

function isNegatedPlus(value: string): boolean {
  if (/不是\s*plus\s*的/.test(value)) return false;
  return matches(value, ["非plus", "非 plus", "不是plus", "不是 plus", "不含plus", "不含 plus", "无plus", "无 plus"]);
}

function isApiProduct(value: string): boolean {
  if (matches(value, ["claude/gpt/gemini中转站", "中转站", "中转余额", "中转 gpt", "api中转", "api 中转"])) return true;
  if (matches(value, ["codexapi", "codex api", "codex 授权", "codex 授權"])) return true;
  if (matches(value, ["gpt api", "openai api", "geminiapi", "gemini api"])) return true;
  if (matches(value, ["api 额度", "api额度", "api 100刀", "api 50刀", "api 300刀"])) return true;
  if (matches(value, ["余额兑换", "余额 兑换", "倍率"])) return true;

  return false;
}

function isVirtualCardProduct(value: string): boolean {
  if (matches(value, ["paypal接码", "paypal 接码"])) return false;

  if (matches(value, ["visa", "mastercard", "虚拟卡", "虚拟信用卡", "0刀卡", "1刀卡", "bin 卡", "485954", "美国虚拟卡", "paypal 美国虚拟卡"])) {
    return true;
  }

  return matches(value, ["美国卡", "卡头"]) && !matches(value, ["chatgpt", "claude", "gemini", "grok"]);
}

function isPureEmail(value: string): boolean {
  const explicitEmail = matches(value, ["gmail", "谷歌邮箱", "google 邮箱", "hotmail", "outlook", "微软邮箱"]);
  if (!explicitEmail) return false;
  if (matches(value, ["跑gemini", "跑 gemini", "失败的号", "包gcp", "带gcp"])) return true;

  return !matches(value, [
    "chatgpt",
    "gpt free",
    "gpt 普号",
    "gpt 白号",
    "gpt 普通",
    "gpt plus",
    "openai 普号",
    "claude",
    "gemini pro",
    "gemini ultra",
    "grok",
  ]);
}

function isClaudeProduct(value: string): boolean {
  return matches(value, ["claude", "克劳德"]);
}

function isGeminiProduct(value: string): boolean {
  return matches(value, ["gemini", "google ai", "ai ultra"]) || (matches(value, ["pixel"]) && matches(value, ["pro", "订阅"]));
}

function isGrokProduct(value: string): boolean {
  return matches(value, ["grok", "supergrok"]);
}

function isChatGptProduct(value: string): boolean {
  if (matches(value, ["gemini", "claude", "grok"])) return false;
  return matches(value, ["chatgpt", "gpt", "openai", "plus", "team", "business", "t5"]);
}

function isAiSubscriptionOrAccountTitle(value: string): boolean {
  if (!matches(value, ["chatgpt", "gpt", "openai", "claude", "gemini", "grok", "plus", "team", "business"])) {
    return false;
  }

  return matches(value, [
    "plus",
    "pro",
    "team",
    "business",
    "free",
    "普号",
    "白号",
    "普通号",
    "普通账号",
    "成品号",
    "账号",
    "兑换号",
    "cdk",
    "直充",
    "充值",
    "卡密",
    "月卡",
    "会员",
  ]);
}

function isChatGptFreeAccount(value: string): boolean {
  if (matches(value, ["free", "普号", "白号", "普通号", "普通账号", "空白账号"])) {
    return true;
  }

  return matches(value, ["长效"]) && !matches(value, ["plus", "pro", "team", "business"]);
}

function isAmbiguousPlusPackage(value: string): boolean {
  if (!matches(value, ["plus"])) return false;
  if (matches(value, [
    "chatgpt plus",
    "gpt plus",
    "plus 月卡",
    "plus 一个月",
    "plus 账号",
    "plus 成品号",
    "plus 日抛",
    "plus 直充",
    "plus 代充",
    "plus 卡密",
    "plus 自助",
    "网页版plus",
    "网页端",
    "icloud邮箱plus",
    "保首登",
    "福利号",
    "特价plus",
  ])) {
    return false;
  }

  if (/plus\s*\d+\s*(刀|美元|美金|万)/.test(value)) return true;
  if (/纯\s*plus/.test(value) && /\d+\s*(刀|美元|美金|万)/.test(value)) return true;
  if (matches(value, ["限时体验版本", "不限时"]) && value.includes("plus")) return true;

  return false;
}

function isChatGptPro20(value: string): boolean {
  if (matches(value, ["gemini", "claude"])) return false;
  return matches(value, ["pro", "gpt pro", "chatgpt pro"]) && matches(value, ["20x", "x20", "20倍", "200刀", "200 美元", "200美元"]);
}

function isChatGptPro5(value: string): boolean {
  if (matches(value, ["gemini", "claude"])) return false;
  return matches(value, ["pro", "gpt pro", "chatgpt pro"]) && matches(value, ["5x", "x5", "5倍", "100刀", "100 美元", "100美元"]);
}

function isChatGptTeam(value: string): boolean {
  if (matches(value, ["gemini", "claude", "grok"])) return false;
  return matches(value, ["team", "business", "t5", "t5倍", "母号", "自动拉", "直拉", "拼车位", "邀请", "团队号", "团队席位"]);
}

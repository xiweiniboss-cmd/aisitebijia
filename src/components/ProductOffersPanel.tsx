"use client";

import { ArrowUpRight, ArrowUpDown, ChevronDown, CircleOff, ListFilter } from "lucide-react";
import { useEffect, useState } from "react";
import { sourceLabel, sourceSecondaryLabel } from "@/components/offerLabels";
import { isAvailable } from "@/lib/catalog";
import type { RawOffer } from "@/lib/types";
import { formatCurrency, formatRelativeTime } from "@/lib/utils";

type ProductOffersResponse = {
  offers: RawOffer[];
  total: number;
  generatedAt: string;
};

function useOffers(productId: string, section: "available" | "out_of_stock", enabled: boolean) {
  const [data, setData] = useState<ProductOffersResponse | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();

    async function loadOffers() {
      setLoading(true);
      setError(null);

      try {
        const response = await fetch(`/api/products/${encodeURIComponent(productId)}/offers?stock=${section}`, {
          signal: controller.signal,
        });

        if (!response.ok) throw new Error("报价加载失败");

        setData((await response.json()) as ProductOffersResponse);
      } catch (currentError) {
        if (controller.signal.aborted) return;
        setError(currentError instanceof Error ? currentError.message : "报价加载失败");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    loadOffers();

    return () => controller.abort();
  }, [productId, section, enabled, retry]);

  return { data, loading, error, reload: () => setRetry((value) => value + 1) };
}

export function ProductOffersPanel({
  productId,
  initialCount,
  outOfStockCount = 0,
}: {
  productId: string;
  initialCount: number;
  outOfStockCount?: number;
}) {
  const [sort, setSort] = useState("default");
  const [showOutOfStock, setShowOutOfStock] = useState(false);
  const main = useOffers(productId, "available", true);
  const oos = useOffers(productId, "out_of_stock", showOutOfStock);
  const { data, loading, error } = main;

  const offers = data?.offers ?? [];
  const visible = [...offers];
  if (sort !== "default") {
    visible.sort((a, b) => {
      if (a.price === null || b.price === null) return Number(a.price === null) - Number(b.price === null);
      return sort === "asc" ? a.price - b.price : b.price - a.price;
    });
  }

  return (
    <section className="quotes" aria-labelledby="quotes-title">
      <div className="quote-controls">
        <h2 id="quotes-title">有货报价 <span>{initialCount.toLocaleString("zh-CN")} 条</span></h2>
        <div className="quote-actions">
          <label>
            <ArrowUpDown size={15} />
            <select aria-label="报价排序" value={sort} onChange={(event) => setSort(event.target.value)}>
              <option value="default">默认排序</option>
              <option value="asc">价格升序</option>
              <option value="desc">价格降序</option>
            </select>
            <ChevronDown size={14} />
          </label>
        </div>
      </div>

      {loading ? (
        <div role="status">
          <span className="sr-only">正在加载报价</span>
          {Array.from({ length: Math.min(Math.max(initialCount, 3), 6) }, (_, index) => (
            <div key={index} className="detail-placeholder mb-2 h-16" />
          ))}
        </div>
      ) : error ? (
        <div className="quote-message" role="alert">
          报价加载失败，请检查网络后重试。
          <button onClick={main.reload}>重新加载</button>
        </div>
      ) : (
        <>
          {data && data.total > offers.length && (
            <p className="quote-limit">筛选和排序仅适用于已加载的 {offers.length} 条报价。</p>
          )}
          {visible.length ? <OfferTable offers={visible} /> : (
            <div className="quote-message" role="status">
              <ListFilter size={20} />
              暂无有货报价，请稍后再查看。
            </div>
          )}
        </>
      )}

      {outOfStockCount > 0 && (
        <details
          className="oos-section"
          onToggle={(event) => {
            if (event.currentTarget.open) setShowOutOfStock(true);
          }}
        >
          <summary>
            <CircleOff size={18} />
            缺货 <span>{outOfStockCount.toLocaleString("zh-CN")} 条</span>
            <ChevronDown size={16} aria-hidden="true" />
          </summary>
          <p className="quote-limit">以下渠道当前显示缺货，不计入最低价和有货数量。</p>
          {oos.loading ? (
            <div role="status">
              <span className="sr-only">正在加载缺货报价</span>
              <div className="detail-placeholder mb-2 h-16" />
            </div>
          ) : oos.error ? (
            <div className="quote-message" role="alert">
              缺货报价加载失败。
              <button onClick={oos.reload}>重新加载</button>
            </div>
          ) : oos.data?.offers.length ? (
            <OfferTable offers={oos.data.offers} />
          ) : (
            <div className="quote-message" role="status">暂无缺货报价。</div>
          )}
        </details>
      )}
    </section>
  );
}

function OfferTable({ offers }: { offers: RawOffer[] }) {
  return (
    <table className="offer-table" aria-label="渠道报价明细">
      <thead>
        <tr>
          {["渠道", "原始商品名", "状态", "价格", "更新时间", "操作"].map((label) => (
            <th scope="col" key={label}>{label}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {offers.map((offer) => {
          const available = isAvailable(offer);
          const source = sourceLabel(offer);
          const secondary = sourceSecondaryLabel(offer);
          const timestamp = offer.verifiedAt || offer.lastSeenAt || offer.capturedAt || offer.sourceUpdatedAt;
          return (
            <tr key={offer.id} className={available ? "available" : "unavailable"}>
              <td className="offer-source">
                <div>
                  <span aria-hidden="true">{Array.from(source)[0]}</span>
                  <div>{source}{secondary && <small>{secondary}</small>}</div>
                </div>
              </td>
              <td className="offer-title">{offer.sourceTitle}</td>
              <td className="offer-status"><span>{available ? "有货" : "缺货"}</span></td>
              <td className="offer-price">{formatCurrency(offer.price, offer.currency)}</td>
              <td className="offer-time">
                <time dateTime={timestamp ?? undefined} title={timestamp ?? undefined}>{formatRelativeTime(timestamp)}</time>
              </td>
              <td className="offer-action">
                {offer.url ? (
                  <a href={offer.url} target="_blank" rel="noopener noreferrer">
                    {available ? "前往购买" : "查看"}
                    <span className="sr-only">（{source}，新窗口打开）</span>
                    <ArrowUpRight size={16} />
                  </a>
                ) : "暂无链接"}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

"use client";

import { ArrowUpRight, ArrowUpDown, ChevronDown, ListFilter } from "lucide-react";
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

export function ProductOffersPanel({
  productId,
  initialCount,
}: {
  productId: string;
  initialCount: number;
}) {
  const [data, setData] = useState<ProductOffersResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [retry, setRetry] = useState(0);
  const [stock, setStock] = useState("全部");
  const [sort, setSort] = useState("default");

  useEffect(() => {
    const controller = new AbortController();

    async function loadOffers() {
      setLoading(true);
      setError(null);

      try {
        const response = await fetch(`/api/products/${encodeURIComponent(productId)}/offers`, {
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
  }, [productId, retry]);

  const offers = data?.offers ?? [];
  const visible = offers.filter((offer) => stock === "全部" || isAvailable(offer) === (stock === "有货"));
  if (sort !== "default") {
    visible.sort((a, b) => {
      if (a.price === null || b.price === null) return Number(a.price === null) - Number(b.price === null);
      return sort === "asc" ? a.price - b.price : b.price - a.price;
    });
  }

  return (
    <section className="quotes" aria-labelledby="quotes-title">
      <div className="quote-controls">
        <h2 id="quotes-title">渠道报价 <span>{initialCount.toLocaleString("zh-CN")} 条</span></h2>
        <div className="quote-actions">
          <div role="group" aria-label="按库存筛选">
            {["全部", "有货", "缺货"].map((option) => (
              <button key={option} aria-pressed={stock === option} onClick={() => setStock(option)}>
                {option}
              </button>
            ))}
          </div>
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
          <button onClick={() => setRetry(retry + 1)}>重新加载</button>
        </div>
      ) : (
        <>
          {data && data.total > offers.length && (
            <p className="quote-limit">筛选和排序仅适用于已加载的 {offers.length} 条报价。</p>
          )}
          {visible.length ? <OfferTable offers={visible} /> : (
            <div className="quote-message" role="status">
              <ListFilter size={20} />
              {offers.length ? (
                <>当前列表没有匹配的报价。<button onClick={() => setStock("全部")}>查看全部</button></>
              ) : "暂无渠道报价，请稍后再查看。"}
            </div>
          )}
        </>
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

import { productTypeLabel } from "@/lib/offers";
import { BadgeCheck, CircleOff, Clock3, Store, Tags, type LucideIcon } from "lucide-react";
import { cache } from "react";
import { ProductCard } from "@/components/ProductCard";
import { SiBreeze } from "@/components/SiBreeze";
import { cardData } from "@/components/cardData";
import "./detail.css";
import { notFound } from "next/navigation";
import { BrandIcon } from "@/components/BrandIcon";
import { ProductDetailHeader } from "@/components/ProductDetailHeader";
import { ProductOffersPanel, ProductStaleNotice } from "@/components/ProductOffersPanel";
import { getPublicProductSummary } from "@/lib/data";
import { formatCurrency, formatRelativeTime } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const dynamicParams = true;

type DetailProps = { params: Promise<{ id: string }> };

// Share one summary read between metadata and rendering within this request.
const getSummary = cache(getPublicProductSummary);

export async function generateMetadata({ params }: DetailProps) {
  const summary = await getSummary((await params).id);
  return summary?.product ? { title: summary.product.displayName } : {};
}

export default async function ProductDetail({ params }: DetailProps) {
  const summary = await getSummary((await params).id);
  if (!summary) return <main role="alert">报价数据暂时无法加载，请稍后刷新</main>;
  const { product } = summary;
  if (!product) notFound();

  return (
    <main className="product-detail">
      <ProductDetailHeader />
      <div className="detail-width detail-body">
        <ProductOffersPanel
          key={product.id}
          productId={product.id}
          initialCount={product.offerCount}
          outOfStockCount={product.outOfStockCount}
          stale={summary.stale}
        >
          <section className="product-stage" aria-labelledby="product-name">
            <SiBreeze />
            <div className="product-copy">
              <div className="product-labels">
                <span><BrandIcon platform={product.platform} />{product.platform}</span>
                <span>{productTypeLabel(product.productType)}</span>
                {product.spec && <span>{product.spec}</span>}
              </div>
              <h1 id="product-name">{product.displayName}</h1>
              <p>{product.summary}</p>
              <div className="product-time">
                <Clock3 size={15} />
                {!summary.configured && "内置演示数据 · "}最近更新
                <time dateTime={product.latestSeenAt ?? undefined}>{formatRelativeTime(product.latestSeenAt)}</time>
                <ProductStaleNotice />
              </div>
            </div>
            <ProductCard product={cardData(product)} />
            <dl className="product-stats" aria-label="报价概览">
              <Metric icon={Tags} label="有货最低价" value={formatCurrency(product.lowestPrice, product.lowestOffer?.currency)} />
              <Metric icon={BadgeCheck} label="有货" value={product.inStockCount} />
              <Metric icon={CircleOff} label="缺货" value={product.outOfStockCount} />
              <Metric icon={Store} label="本站报价" value={product.offerCount + product.outOfStockCount} />
            </dl>
          </section>
        </ProductOffersPanel>

        <p className="detail-note">
          免责声明：本站仅聚合公开采集或审核通过的报价信息，不参与交易，实际价格、库存、质保和售后规则以原平台为准。
        </p>
      </div>
    </main>
  );
}

function Metric({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: string | number }) {
  return (
    <div>
      <dt><Icon size={23} strokeWidth={1.8} />{label}</dt>
      <dd>{typeof value === "number" ? value.toLocaleString("zh-CN") : value}</dd>
    </div>
  );
}

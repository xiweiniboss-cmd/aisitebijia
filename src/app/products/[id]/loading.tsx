import { ProductDetailHeader } from "@/components/ProductDetailHeader";
import "./detail.css";

export default function ProductDetailLoading() {
  return (
    <main className="product-detail">
      <ProductDetailHeader />
      <div className="detail-width detail-body" role="status">
        <span className="sr-only">正在加载商品详情</span>
        <div className="product-stage detail-placeholder" />
        <div className="detail-placeholder h-64" />
      </div>
    </main>
  );
}

import { ProductDetailHeader } from "@/components/ProductDetailHeader";
import "./detail.css";

export default function ProductDetailLoading() {
  return (
    <main className="product-detail">
      <ProductDetailHeader />
      <div className="detail-width detail-body" role="status">
        <div className="product-stage detail-placeholder">
          <span>正在加载商品详情…</span>
        </div>
        <div className="detail-placeholder h-64" />
      </div>
    </main>
  );
}

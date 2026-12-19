import { createRoot } from "react-dom/client";
import Home from "@/app/page";
import { ProductCard } from "@/components/ProductCard";
import { cardData, orderShowcase } from "@/components/cardData";

// Vite aliases only for the offline test. Count reads at the page's data
// boundary and leave the shared snapshot pending until the test releases it.
const Image = "img";
export default Image;
const quotes = Promise.withResolvers();
window.reads = 0;
export function getExplorerData() {
  window.reads++;
  return quotes.promise;
}

export function PriceExplorer({ data }) {
  const first = orderShowcase(data.products)[0];
  return (
    <main data-home-ready={window.block !== "home"}>
      {window.block === "pet" && <div data-pet-pending="" />}
      {first && <div className="exhibit"><ProductCard product={cardData(first)} /></div>}
    </main>
  );
}

// Run the two server components directly. Separate roots let us unmount
// the intro while the original HomeQuotes promise is still pending.
const [opening, suspense] = Home().props.children;
const intro = createRoot(document.getElementById("intro"));
const home = createRoot(document.getElementById("home"));
intro.render(opening);
home.render(suspense.props.fallback);
const stream = suspense.props.children;
stream.type(stream.props).then(content => home.render(content), () => home.render(<main role="alert">报价失败</main>));

window.unmount = () => intro.unmount();
window.quote = (mode) => {
  if (mode === "reject") return quotes.reject(new Error("quote rejected"));
  if (mode === "failed") return quotes.resolve(null);
  const out = mode === "out";
  quotes.resolve({ products: mode === "empty" ? [] : [{
    id: "chatgpt-plus", platform: "ChatGPT", displayName: "ChatGPT Plus",
    lowestPrice: out ? null : 23.45, lowestOffer: out ? null : { currency: "USD" },
    inStockCount: out ? 0 : 3, offerCount: 7, latestSeenAt: new Date(Date.now() - 300000).toISOString(),
  }] });
};

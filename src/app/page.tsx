import { Suspense } from "react";
import { ShowcaseIntro } from "@/components/ShowcaseIntro";
import { cardData, orderShowcase } from "@/components/cardData";
import { AppLogo } from "@/components/AppLogo";
import "@/components/explorer.css";
import { PriceExplorer } from "@/components/PriceExplorer";
import { getExplorerData } from "@/lib/data";

export const dynamic = "force-dynamic";

export default function Home() {
  // Share one snapshot between the streamed catalog and the opening card.
  const quotes = getExplorerData();
  const firstCard = quotes.then((data) => {
    const first = data && orderShowcase(data.products)[0];
    return first ? cardData(first) : null;
  });

  return (
    <>
      <ShowcaseIntro firstCard={firstCard} />
      <Suspense fallback={
        <div className="explorer min-h-screen">
          <header className="explorer-nav"><div className="explorer-width"><AppLogo /></div></header>
          <main className="explorer-width py-16 hero-copy">
            <h1>AI 订阅，一站比价</h1>
            <p role="status">正在加载最新报价…</p>
          </main>
        </div>
      }>
        <HomeQuotes quotes={quotes} />
      </Suspense>
    </>
  );
}

async function HomeQuotes({ quotes }: { quotes: ReturnType<typeof getExplorerData> }) {
  const data = await quotes;
  if (!data) return <main role="alert" data-home-error="">报价数据暂时无法加载，请稍后刷新</main>;

  return <PriceExplorer data={data} />;
}

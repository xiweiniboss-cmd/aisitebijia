import { Suspense } from "react";
import { ShowcaseIntro } from "@/components/ShowcaseIntro";
import { AppLogo } from "@/components/AppLogo";
import "@/components/explorer.css";
import { PriceExplorer } from "@/components/PriceExplorer";
import { getExplorerData } from "@/lib/data";

export const dynamic = "force-dynamic";

export default function Home() {
  return (
    <>
      <ShowcaseIntro />
      <Suspense fallback={
        <div className="explorer min-h-screen">
          <header className="explorer-nav"><div className="explorer-width"><AppLogo /></div></header>
          <main className="explorer-width py-16 hero-copy">
            <h1>AI 订阅，一站比价</h1>
            <p role="status">正在加载最新报价…</p>
          </main>
        </div>
      }>
        <HomeQuotes />
      </Suspense>
    </>
  );
}

async function HomeQuotes() {
  const data = await getExplorerData();
  if (!data) return <main role="alert" data-home-error="">报价数据暂时无法加载，请稍后刷新</main>;

  return <PriceExplorer data={data} />;
}

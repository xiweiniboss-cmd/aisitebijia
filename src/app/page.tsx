import { SiPet } from "@/components/SiPet";
import { PriceExplorer } from "@/components/PriceExplorer";
import { SubmissionFloater } from "@/components/SubmissionFloater";
import { getExplorerData } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function Home() {
  const data = await getExplorerData();
  if (!data) return <main role="alert">报价数据暂时无法加载，请稍后刷新</main>;

  return (
    <>
      <PriceExplorer data={data} />
      <SubmissionFloater />
      <SiPet />
    </>
  );
}

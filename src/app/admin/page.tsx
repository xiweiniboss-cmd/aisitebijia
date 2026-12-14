import { AdminConsole } from "@/components/AdminConsole";
import { getAdminSummary } from "@/lib/data";
import "./admin.css";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const data = await getAdminSummary().catch((error) => {
    console.warn("Admin summary read failed:", error);
    return null;
  });
  if (!data) return <main role="alert">报价数据暂时无法加载，请稍后刷新</main>;

  return <AdminConsole data={data} />;
}

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { AdminConsole } from "@/components/admin/AdminConsole";
import { AdminLogin, AdminLogout } from "@/components/admin/AdminLogin";
import { AppLogo } from "@/components/AppLogo";
import { hasAdminSession } from "@/lib/admin-session";
import { getAdminSummary } from "@/lib/data";
import "./admin.css";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  // Client components serialize their props even when the login screen is visible.
  const authenticated = await hasAdminSession();
  return (
    <main className="admin-console" data-locked={!authenticated}>
      <header className="admin-header">
        <div className="admin-width">
          <Link href="/" aria-label="可乐AI比价 首页"><AppLogo compact /></Link>
          <h1>后台管理</h1>
          <Link className="admin-back" href="/"><ArrowLeft size={15} />返回首页</Link>
          {authenticated && <AdminLogout />}
        </div>
      </header>
      <div className="admin-width admin-main">
        {authenticated ? <Dashboard /> : <AdminLogin />}
      </div>
    </main>
  );
}

async function Dashboard() {
  const data = await getAdminSummary().catch((error) => {
    console.warn("Admin summary read failed:", error);
    return null;
  });
  if (!data) return <p role="alert">报价数据暂时无法加载，请稍后刷新</p>;
  return <AdminConsole data={data} />;
}

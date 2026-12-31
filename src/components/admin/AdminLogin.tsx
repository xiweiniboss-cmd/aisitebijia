"use client";

import { Eye, EyeOff, KeyRound, Loader2, LockKeyhole } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { request } from "./request";

export function AdminLogin() {
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    // Remove credentials left by the previous console.
    try { sessionStorage.removeItem("ai-price-hub-admin"); } catch {}
  }, []);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError("");
    const result = await request("/api/admin/login", { password });
    if (result.ok) return window.location.reload();
    setBusy(false);
    setError(result.message || "登录失败。");
  }

  return (
    <section className="admin-signin" aria-labelledby="signin-heading">
      <div className="admin-key"><LockKeyhole size={25} /></div>
      <h2 id="signin-heading">管理员登录</h2>
      <p>登录后可审核渠道、维护商品和查看采集记录。</p>
      {error && <p role="alert">{error}</p>}
      <form method="post" onSubmit={login}>
        <label htmlFor="admin-password">后台密码</label>
        <div className="admin-field">
          <KeyRound size={17} />
          <input
            id="admin-password" name="password" autoComplete="current-password" required
            value={password} onChange={(e) => setPassword(e.target.value)}
            type={showPassword ? "text" : "password"} placeholder="输入后台密码"
          />
          <button type="button" aria-label={showPassword ? "隐藏密码" : "显示密码"}
            onClick={() => setShowPassword(!showPassword)}>
            {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
        <button type="submit" disabled={!password || busy}>
          {busy ? <Loader2 size={17} className="animate-spin" /> : <KeyRound size={17} />}
          {busy ? "验证中…" : "解锁后台"}
        </button>
      </form>
    </section>
  );
}

export function AdminLogout() {
  const [failed, setFailed] = useState(false);
  async function logout() {
    const result = await request("/api/admin/login", undefined, "DELETE");
    if (result.ok) window.location.replace("/admin");
    else setFailed(true);
  }
  return <button type="button" onClick={logout}>{failed ? "退出失败，重试" : "退出"}</button>;
}

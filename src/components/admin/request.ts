// Convert network and malformed response failures into the same result used by
// single-row and batch actions, so a failed request never leaves a button busy.
export async function request(path: string, body?: unknown, method = "POST") {
  try {
    const response = await fetch(path, {
      method,
      headers: { "Content-Type": "application/json", "x-admin-client": "console" },
      body: JSON.stringify(body),
    });
    if (response.status === 401 && path !== "/api/admin/login") {
      window.location.reload();
      return { ok: false, message: "登录已过期，请重新登录。" };
    }
    const result = await response.json();
    if (!response.ok || !result?.ok) {
      return { ok: false, message: result?.message || `请求失败（${response.status}）` };
    }
    return result;
  } catch {
    return { ok: false, message: "无法获取有效响应，请检查网络后重试。" };
  }
}

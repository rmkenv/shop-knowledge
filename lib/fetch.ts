// Client-side POST that never throws on non-JSON or network errors.
export async function post(url: string, body: unknown): Promise<{ ok: boolean; data: any }> {
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    return { ok: r.ok, data };
  } catch { return { ok: false, data: { error: "No connection. Check the network and try again." } }; }
}

// Wraps a route so failures return JSON the UI can show, instead of an HTML 500 page.
export const handle = (fn: (req: Request) => Promise<Response>) => async (req: Request) => {
  try { return await fn(req); }
  catch (e: any) { console.error(e); return Response.json({ error: e?.message ?? "Server error" }, { status: 500 }); }
};
export const isUuid = (s: unknown) => typeof s === "string" && /^[0-9a-f-]{36}$/i.test(s);

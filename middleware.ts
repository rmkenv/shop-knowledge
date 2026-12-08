import { NextResponse, type NextRequest } from "next/server";

// Maps the host name to an org slug:
//   springfield.<ROOT_DOMAIN>  ->  "springfield"      (also *.localhost for local testing)
//   any other host (e.g. the *.vercel.app URL) -> DEFAULT_ORG_SLUG, or "default"
export function middleware(req: NextRequest) {
  const host = (req.headers.get("host") ?? "").split(":")[0].toLowerCase();
  const roots = [(process.env.ROOT_DOMAIN ?? "").toLowerCase().trim(), "localhost"].filter(Boolean);
  let slug = "";
  for (const r of roots) if (host.endsWith("." + r)) { slug = host.slice(0, -(r.length + 1)); break; }
  if (!slug) slug = (process.env.DEFAULT_ORG_SLUG || "default").toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(slug)) return new NextResponse("This workspace doesn't exist.", { status: 404 });
  const h = new Headers(req.headers);
  h.set("x-org-slug", slug); // set() replaces any value a client tried to send
  return NextResponse.next({ request: { headers: h } });
}
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };

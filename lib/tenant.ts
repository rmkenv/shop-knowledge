import { cache } from "react";
import { headers } from "next/headers";
import { unscoped } from "./db";
import { HttpError } from "./api";

export type Org = { id: string; slug: string; name: string; status: string; settings: Record<string, any> };

// middleware.ts sets x-org-slug from the host name (and overwrites anything the client sent).
export const getOrg = cache(async (): Promise<Org | null> => {
  const slug = (await headers()).get("x-org-slug");
  if (!slug) return null;
  const [o] = await unscoped`select id, slug, name, status, settings from orgs where slug = ${slug}`;
  return o ?? null;
});

export async function requireOrg(): Promise<Org> {
  const o = await getOrg();
  if (!o) throw new HttpError(404, "This workspace doesn't exist.");
  if (o.status !== "active") throw new HttpError(403, "This workspace is suspended. Contact your administrator.");
  return o;
}

// Matches what an employee said ("the old Trane chiller in B-12") to a registry entry.
// Deliberately conservative: an unsure match is left unlinked rather than guessed.
export type Asset = { id: string; tag: string; name?: string | null; aliases?: string[] | null };

const ABBR: Record<string, string> = {
  pmp: "pump", pump: "pump", mtr: "motor", motor: "motor", cmpr: "compressor", comp: "compressor", compressor: "compressor",
  chlr: "chiller", chiller: "chiller", blr: "boiler", boiler: "boiler", ahu: "air handler", "air handling unit": "air handler",
  vfd: "drive", fan: "fan", tank: "tank", valve: "valve", vlv: "valve", gen: "generator", generator: "generator", xfmr: "transformer",
  transformer: "transformer", bldg: "building", building: "building", rm: "room", room: "room", hx: "exchanger",
};
const STOP = new Set(["the", "a", "an", "of", "in", "at", "on", "old", "new", "main", "unit", "number", "no", "num"]);

export const norm = (s: string) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
// Tags compare with punctuation, spacing and leading zeros removed: "AHU-03" = "ahu 3" = "AHU3".
export const tagKey = (s: string) => norm(s).replace(/ /g, "").replace(/([a-z])0+(\d)/g, "$1$2");
const tokens = (s: string) => {
  const t = norm(s).replace(/([a-z])(\d)/g, "$1 $2").replace(/(\d)([a-z])/g, "$1 $2").split(" ")
    .map((w) => (ABBR[w] ?? w).replace(/^0+(\d)/, "$1")).join(" ").split(" ").filter((w) => w && !STOP.has(w));
  return new Set(t);
};
const jac = (a: Set<string>, b: Set<string>) => {
  if (!a.size || !b.size) return 0;
  let i = 0; for (const x of a) if (b.has(x)) i++;
  return i / (a.size + b.size - i);
};

export function matchAsset(text: string, registry: Asset[]): Asset | null {
  const q = String(text ?? "").trim();
  if (!q) return null;
  const key = tagKey(q);
  // 1. Exact tag or alias, ignoring punctuation and leading zeros.
  const exact = registry.filter((a) => tagKey(a.tag) === key || (a.aliases ?? []).some((x) => tagKey(x) === key));
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;
  // 2. A registered tag appears inside what was said ("chiller CH-2 in the basement").
  const qn = " " + norm(q).replace(/([a-z])(\d)/g, "$1 $2") + " ";
  const inside = registry.filter((a) => {
    const t = " " + norm(a.tag).replace(/([a-z])(\d)/g, "$1 $2") + " ";
    return t.trim().length >= 3 && qn.includes(t);
  });
  if (inside.length === 1) return inside[0];
  // 3. Similar names: best token overlap, and clearly better than the runner-up.
  const qt = tokens(q);
  const scored = registry.map((a) => ({ a, s: Math.max(jac(qt, tokens(a.name ?? "")), ...(a.aliases ?? []).map((x) => jac(qt, tokens(x)))) }))
    .sort((x, y) => y.s - x.s);
  if (scored[0] && scored[0].s >= 0.75 && (!scored[1] || scored[0].s - scored[1].s >= 0.1)) return scored[0].a;
  return null;
}

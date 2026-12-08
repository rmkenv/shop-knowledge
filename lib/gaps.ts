// Pulls "[ask employee: ...]" markers out of SOP drafts so the next session can start from them.
export const gapsFrom = (markdowns: string[]) => {
  const seen = new Set<string>();
  for (const m of markdowns) for (const g of m.matchAll(/\[ask employee:?\s*([^\]]+)\]/gi)) seen.add(g[1].trim());
  return [...seen].slice(0, 12);
};

const clean = (s: string) => s.replace(/^[\s•●▪◦*–—-]+/, "").replace(/\s+/g, " ").trim();
const rows = (s: string) => s.split(/\r?\n/).map(clean).filter(l => /[\p{L}\p{N}]/u.test(l));
const isHeading = (s: string) => s.length <= 60 && s === s.toUpperCase() && /\p{Lu}/u.test(s) && !/[\d@]/.test(s);
const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}+#]+/gu) ?? []);
function similarity(a: string, b: string): number {
  const x = words(a), y = words(b), shared = [...x].filter(w => y.has(w)).length;
  return x.size + y.size ? 2 * shared / (x.size + y.size) : 0;
}

/**
 * What really differs between two resumes, line by line. An empty list means the wording is the same.
 * Layout is not a change: bullet marks, spacing, headings put in capitals, or a wrapped line joined up again.
 */
export function resumeDiff(before: string, after: string): string[] {
  const old = rows(before), next = rows(after);
  const used = new Set<number>();
  const kept = new Map<number, number>(); // new line -> the old line it came from, word for word
  next.forEach((line, i) => {
    const same = (o: string) => o === line || (isHeading(line) && o.replace(/:$/, "").toUpperCase() === line);
    const j = old.findIndex((o, n) => !used.has(n) && same(o));
    if (j >= 0) { used.add(j); kept.set(i, j); }
  });
  next.forEach((line, i) => {
    if (kept.has(i)) return;
    for (let start = 0; start < old.length; start++) {
      let joined = "", end = start;
      while (end < old.length && !used.has(end) && joined.length < line.length) joined = `${joined} ${old[end++]}`.trim();
      if (joined !== line) continue;
      for (let n = start; n < end; n++) used.add(n);
      kept.set(i, start); return;
    }
  });
  // Pair each remaining new line with the most similar remaining old one.
  const pairs = next.flatMap((line, i) => kept.has(i) ? [] : old.flatMap((o, j) => used.has(j) ? [] : [{ i, j, score: similarity(o, line) }]))
    .filter(p => p.score >= 0.4).sort((a, b) => b.score - a.score);
  const rewritten = new Map<number, number>();
  for (const { i, j } of pairs) if (!rewritten.has(i) && !used.has(j)) { rewritten.set(i, j); used.add(j); }

  // The longest run of kept lines still in their old order stayed put. The others were moved.
  const order = [...kept.keys()].sort((a, b) => a - b), best: number[][] = [];
  order.forEach((i, n) => {
    best[n] = [...best.slice(0, n).filter((run, m) => run.length && kept.get(order[m])! < kept.get(i)!).reduce<number[]>((a, b) => b.length > a.length ? b : a, []), i];
  });
  const stayed = new Set(best.reduce<number[]>((a, b) => b.length > a.length ? b : a, []));
  const moved = order.filter(i => !stayed.has(i));
  return [
    ...next.flatMap((line, i) => kept.has(i) ? [] : [rewritten.has(i) ? `“${old[rewritten.get(i)!]}” → “${line}”` : `Added: “${line}”`]),
    ...old.flatMap((line, j) => used.has(j) ? [] : [`Removed: “${line}”`]),
    ...(moved.length ? [`Moved: ${moved.map(i => `“${next[i]}”`).join(", ")}`] : [])
  ];
}

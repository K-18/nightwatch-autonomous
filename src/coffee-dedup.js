export function dedupeCoffeeItems(items = []) {
  const groups = new Map();
  for (const item of items) {
    const key = JSON.stringify([item.bucket, item.targetFile, item.rule, item.reason ?? null]);
    const g = groups.get(key);
    if (g) g.count += 1; else groups.set(key, { item, count: 1 });
  }
  return [...groups.values()].map(({ item, count }) =>
    count > 1
      ? { ...item, count, reason: `${item.reason ?? 'repeated'} (x${count})` }
      : { ...item });
}
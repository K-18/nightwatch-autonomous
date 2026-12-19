export function sortLatencies(msList) {
  return [...msList].sort((a, b) => a - b);
}

export function medianLatency(msList) {
  if (!msList.length) return 0;
  const ordered = sortLatencies(msList);
  return ordered[Math.floor(ordered.length / 2)];
}

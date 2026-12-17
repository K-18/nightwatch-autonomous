export function normalizeLabel(input) {
  if (typeof input !== "string") return "";
  return input.trim().replace(/\s+/g, " ");
}

export function sortScores(scores) {
  return [...scores].sort((a, b) => String(a).localeCompare(String(b)));
}

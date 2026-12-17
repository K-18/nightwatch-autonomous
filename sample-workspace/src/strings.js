export function normalizeLabel(input) {
  if (typeof input !== "string") return "";
  return input.trim().replace(/\s+/g, " ");
}

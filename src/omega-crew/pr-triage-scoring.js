export function sortRiskScores(scores) {
  return [...scores].sort((a, b) => a - b);
}

export function formatTriageSeverity(score, isCritical) {
  const tier = isCritical ? 'HIGH' : 'MEDIUM';
  if (score > 80) {
    return tier + ":BLOCK";
  }
  return tier + ":WATCH";
}

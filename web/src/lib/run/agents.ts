/**
 * Each subagent keeps one series color everywhere (color follows the
 * entity). The three that run in parallel on the hero question take the
 * first three slots, the ones validated for use side by side.
 */
const SLOTS: Record<string, number> = {
  epidemiologist: 1,
  "hcp-scout": 2,
  "access-analyst": 3,
  "outcomes-analyst": 4,
  "insights-miner": 5,
  "data-steward": 6,
  writer: 7,
  "region-scanner": 8,
};

export function agentColor(subagentType: string): string {
  const slot = SLOTS[subagentType];
  return slot ? `var(--rs-series-${slot})` : "var(--rs-text-subtle)";
}

export function agentName(subagentType: string): string {
  return subagentType
    .split(/[-_]/)
    .map((w) => (w === "hcp" ? "HCP" : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

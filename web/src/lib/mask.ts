/**
 * Demo mode's mask: prescriber names become NPI labels on screen. The names
 * are public (CMS), but a demo or a screenshot shouldn't feature real doctors.
 * The agent is told too (app context), so its replies follow suit.
 */

/** "Dr. Ana Smith" → "NPI ···4821" while masked. */
export function maskName(name: string | null | undefined, npi: string | number | null | undefined, mask: boolean) {
  const id = npi === null || npi === undefined ? "" : String(npi);
  if (!mask) return name || (id ? `NPI ${id}` : "Unnamed prescriber");
  return id ? `NPI ···${id.slice(-4)}` : "Prescriber";
}

const DOCTOR = /\b(Dr\.?|Doctor)\s+[A-Z][A-Za-z'’-]+(?:\s+[A-Z][A-Za-z'’-]+)?/g;

/** Free text (quotes, notes) with "Dr. Name" hidden while masked. */
export function maskText(text: string, mask: boolean): string {
  return mask ? text.replace(DOCTOR, (_, title: string) => `${title.startsWith("Doc") ? "Doctor" : "Dr."} ▒▒▒▒`) : text;
}

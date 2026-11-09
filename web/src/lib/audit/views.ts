/** The Audit page's filters: action families (a trailing dot) or exact actions. */
export const AUDIT_VIEWS: { id: string; label: string; prefixes?: string[] }[] = [
  { id: "all", label: "Everything" },
  {
    id: "agent",
    label: "Agent runs and tools",
    prefixes: ["thread.", "agent.", "artifact.", "dashboard.", "focus.", "report.save", "report.restore", "browser."],
  },
  {
    id: "data",
    label: "Data and exports",
    prefixes: ["dataset.", "workspace.", "export.", "report.export", "report.delete"],
  },
  { id: "compliance", label: "Compliance", prefixes: ["compliance.", "material.", "dataset.blocked", "thread.denied"] },
  { id: "memory", label: "Memories and ratings", prefixes: ["memory.", "feedback."] },
  { id: "account", label: "Sign-ins and passkeys", prefixes: ["auth.", "passkey."] },
];

export function auditView(id: string | null | undefined) {
  return AUDIT_VIEWS.find((v) => v.id === id) ?? AUDIT_VIEWS[0];
}

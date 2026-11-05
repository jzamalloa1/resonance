import { auditView } from "@/lib/audit/views";
import { listAudit } from "@/lib/server/audit";
import { currentUser } from "@/lib/server/identity";

const cell = (v: unknown) => {
  const text = v === null || v === undefined ? "" : typeof v === "string" ? v : JSON.stringify(v);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

/** The user's audit log as CSV (newest first, up to 10,000 rows), with the page's filter. */
export async function GET(request: Request) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const view = auditView(new URL(request.url).searchParams.get("view"));
  const rows = listAudit(user.id, { limit: 10_000, prefixes: view.prefixes });
  const lines = [
    "id,at,action,target,detail,ip",
    ...rows.map((r) => [r.id, new Date(r.at).toISOString(), r.action, r.target, r.detail, r.ip].map(cell).join(",")),
  ];
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(`${lines.join("\n")}\n`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="resonance-audit-${view.id}-${stamp}.csv"`,
    },
  });
}

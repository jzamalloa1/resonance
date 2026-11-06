import { ExportError, MAX_EXPORT_BYTES, saveExport } from "@/lib/server/exports";
import { internalUser, unauthorized } from "@/lib/server/internal";

/** The agent stores a file for the user to download: `{kind, title, filename, threadId, meta, content}`. */
export async function POST(request: Request) {
  const userId = internalUser(request);
  if (!userId) return unauthorized();
  // Base64 grows the bytes by a third.
  if (Number(request.headers.get("content-length") ?? 0) > MAX_EXPORT_BYTES * 1.4 + 100_000) {
    return Response.json({ error: "export is too large" }, { status: 413 });
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return Response.json({ error: "expected JSON" }, { status: 400 });
  try {
    return Response.json({ export: await saveExport(userId, body) }, { status: 201 });
  } catch (error) {
    if (error instanceof ExportError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}

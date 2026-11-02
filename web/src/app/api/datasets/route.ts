import { clientIp } from "@/lib/server/audit";
import { type Dataset, ingest, listDatasets, UploadError } from "@/lib/server/datasets";
import { currentUser } from "@/lib/server/identity";

/** Your data room: every upload, newest first, with its PHI shield report. */
export async function GET(request: Request) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  return Response.json({ datasets: listDatasets(user.id) });
}

/**
 * Upload files (multipart, field `files`). Each one is scanned by the PHI
 * shield before it is stored; the reply has one result per file, in order.
 */
export async function POST(request: Request) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const form = await request.formData().catch(() => null);
  const files = (form?.getAll("files") ?? []).filter((f): f is File => f instanceof File);
  if (!files.length) return Response.json({ error: "No files" }, { status: 400 });

  const results: ({ dataset: Dataset } | { name: string; error: string })[] = [];
  for (const file of files) {
    try {
      const bytes = Buffer.from(await file.arrayBuffer());
      results.push({ dataset: await ingest(user.id, file.name, bytes, "upload", clientIp(request.headers)) });
    } catch (error) {
      if (!(error instanceof UploadError)) throw error;
      results.push({ name: file.name, error: error.message });
    }
  }
  return Response.json({ results });
}

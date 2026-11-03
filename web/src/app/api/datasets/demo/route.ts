import { clientIp } from "@/lib/server/audit";
import { type Dataset, demoPackFiles, ingest, UploadError } from "@/lib/server/datasets";
import { currentUser } from "@/lib/server/identity";

/**
 * Load the synthetic Velarin pack into your data room, through the same PHI
 * shield as any upload (so its patient-level trap file is blocked).
 */
export async function POST(request: Request) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const results: ({ dataset: Dataset } | { name: string; error: string })[] = [];
  for (const { name, bytes } of await demoPackFiles()) {
    try {
      results.push({ dataset: await ingest(user.id, name, bytes, "demo", clientIp(request.headers)) });
    } catch (error) {
      if (!(error instanceof UploadError)) throw error;
      results.push({ name, error: error.message });
    }
  }
  return Response.json({ results });
}

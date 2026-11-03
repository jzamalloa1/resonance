import { listDatasets } from "@/lib/server/datasets";
import { internalUser, unauthorized } from "@/lib/server/internal";

/** For the agent: the run's user's datasets (token + stamped user id). */
export async function GET(request: Request) {
  const userId = internalUser(request);
  if (!userId) return unauthorized();
  return Response.json({ datasets: listDatasets(userId) });
}

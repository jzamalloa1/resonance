import { geo, geoError, relay } from "@/lib/server/geo";
import { currentUser } from "@/lib/server/identity";

/** Every US county with its diabetes prevalence: the map's backdrop. */
export async function GET(request: Request) {
  if (!(await currentUser(request.headers))) return Response.json({ error: "Not signed in" }, { status: 401 });
  try {
    return relay(await geo("counties"), 7 * 86_400);
  } catch (error) {
    return geoError(error);
  }
}

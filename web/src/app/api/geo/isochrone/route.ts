import { geo, geoError, relay } from "@/lib/server/geo";
import { currentUser } from "@/lib/server/identity";

/** Areas reachable by car within 15-60 minutes of `?lat=&lon=`. */
export async function GET(request: Request) {
  if (!(await currentUser(request.headers))) return Response.json({ error: "Not signed in" }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const lat = Number(params.get("lat"));
  const lon = Number(params.get("lon"));
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return Response.json({ error: "lat and lon are required" }, { status: 400 });
  }
  try {
    return relay(await geo(`isochrone?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`), 7 * 86_400);
  } catch (error) {
    return geoError(error);
  }
}

import { geo, geoError } from "@/lib/server/geo";
import { currentUser } from "@/lib/server/identity";

/** Minutes by car from `origin` to up to 25 `targets` ({id, lat, lon}). */
export async function POST(request: Request) {
  if (!(await currentUser(request.headers))) return Response.json({ error: "Not signed in" }, { status: 401 });
  const body = await request.text();
  if (body.length > 20_000) return Response.json({ error: "too many targets" }, { status: 413 });
  try {
    const res = await geo("drive-times", { method: "POST", body, headers: { "content-type": "application/json" } });
    return Response.json(await res.json());
  } catch (error) {
    return geoError(error);
  }
}

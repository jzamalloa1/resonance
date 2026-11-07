import { geo, geoError, relay } from "@/lib/server/geo";
import { currentUser } from "@/lib/server/identity";
import { printUser } from "@/lib/server/print-token";

const DAY = 86_400;

/** A state's ZIP-area shapes (GeoJSON; feature id = ZCTA). */
export async function GET(request: Request, ctx: RouteContext<"/api/geo/zcta/[state]">) {
  if (!(await currentUser(request.headers)) && !printUser(request)) {
    return Response.json({ error: "Not signed in" }, { status: 401 });
  }
  const { state } = await ctx.params;
  if (!/^[A-Za-z]{2}$/.test(state)) return Response.json({ error: "Use a two-letter state" }, { status: 400 });
  try {
    return relay(await geo(`zcta/${state.toUpperCase()}`), 7 * DAY);
  } catch (error) {
    return geoError(error);
  }
}

import { clientIp, recordAudit } from "@/lib/server/audit";
import { sessionFile } from "@/lib/server/browser";
import { currentUser } from "@/lib/server/identity";

/** The recording of one of your browser sessions (WebM), with byte ranges for seeking. */
export async function GET(request: Request, ctx: RouteContext<"/api/browser/[id]/recording">) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const { id } = await ctx.params;
  const file = await sessionFile(id, user.id, "recording");
  if (!file) return Response.json({ error: "Not found" }, { status: 404 });
  const size = file.bytes.length;
  const range = request.headers.get("range")?.match(/^bytes=(\d*)-(\d*)$/);
  const headers = { "content-type": file.type, "accept-ranges": "bytes", "cache-control": "private, no-store" };
  if (!range) {
    recordAudit({
      userId: user.id,
      action: "browser.session",
      target: id,
      detail: { event: "watch" },
      ip: clientIp(request.headers),
    });
    return new Response(new Uint8Array(file.bytes), { headers: { ...headers, "content-length": String(size) } });
  }
  const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
  const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
  }
  return new Response(new Uint8Array(file.bytes.subarray(start, end + 1)), {
    status: 206,
    headers: {
      ...headers,
      "content-range": `bytes ${start}-${end}/${size}`,
      "content-length": String(end - start + 1),
    },
  });
}

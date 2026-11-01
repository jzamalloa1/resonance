import { currentUser } from "@/lib/server/identity";
import { listThreads } from "@/lib/server/threads";

/** The signed-in user's conversations, newest first. */
export async function GET(request: Request) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  return Response.json({ threads: listThreads(user.id) });
}

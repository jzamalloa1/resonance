import { FeedbackError, listRatings, rate } from "@/lib/server/feedback";
import { currentUser } from "@/lib/server/identity";

/** The user's ratings, newest first; with `?threadId=`, that conversation's. */
export async function GET(request: Request) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const threadId = new URL(request.url).searchParams.get("threadId") ?? undefined;
  return Response.json({ ratings: listRatings(user.id, { threadId }) });
}

/**
 * Rate something: `{targetKind, targetId, score: 1 | -1 | 0, threadId?, messageId?,
 * targetLabel?, reason?, comment?}`. Score 0 takes a rating back.
 */
export async function POST(request: Request) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return Response.json({ error: "expected JSON" }, { status: 400 });
  try {
    return Response.json({ rating: rate(user.id, body) });
  } catch (error) {
    if (error instanceof FeedbackError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}

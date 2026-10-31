import { Suspense } from "react";
import { ChatShell } from "./chat-shell";

/**
 * With Cache Components (Next 16 default), a client component that reads a
 * per-visit value while prerendering — CopilotChat mints ids with
 * `crypto.randomUUID()` — must sit under a Suspense boundary so it renders per
 * request rather than once at build time.
 */
export default function Home() {
  return (
    <Suspense fallback={null}>
      <ChatShell />
    </Suspense>
  );
}

"use client";

import { useEffect } from "react";
import { useGenerativeUIRuntime } from "./genui";

type Manager = NonNullable<ReturnType<typeof useGenerativeUIRuntime>>["manager"];
type Content = Parameters<Manager["ingest"]>[2];

/**
 * What the markdown source sends for a chat surface whose fence is no longer
 * in the messages: an empty createSurface, then deleteSurface. A model's own
 * fence always gives its createSurface components.
 */
function isVanishedFence(content: Content): boolean {
  const [create, remove, ...more] = content.operations ?? [];
  return (
    content.target === "chat" &&
    !more.length &&
    !!create &&
    "createSurface" in create &&
    !create.createSurface.components &&
    !create.createSurface.dataModel &&
    !!remove &&
    "deleteSurface" in remove
  );
}

/**
 * Reopening a thread (back from another page, or A → B → A in the threads
 * drawer) first empties the agent's messages, then restores them. The
 * markdown source syncs the empty list and deletes every chat surface of the
 * thread; the restore builds them again, and the manager rejects each as a
 * surface id used twice ("Part of this UI couldn't be shown."). A chat surface
 * renders only in its own reply's fence, so keeping it costs nothing: this
 * drops those deletes on this provider's manager. Still needed in 1.89.0.
 */
export function KeepChatSurfaces() {
  const manager = useGenerativeUIRuntime()?.manager;
  useEffect(() => {
    if (!manager) return;
    const ingest = manager.ingest.bind(manager);
    manager.ingest = (threadId, agentId, content) => {
      if (!isVanishedFence(content)) ingest(threadId, agentId, content);
    };
    return () => {
      delete (manager as { ingest?: unknown }).ingest;
    };
  }, [manager]);
  return null;
}

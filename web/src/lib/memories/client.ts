"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { Rule } from "./rules";
import type { Memory } from "./types";

/**
 * The user's memories in the browser: one shared list, so a "Remember this?"
 * card, the map (which enforces constraints at once) and the Memories page
 * agree without reloading.
 */

let list: Memory[] | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit(next: Memory[]) {
  list = next;
  for (const l of listeners) l();
}

export function reloadMemories(): Promise<void> {
  loading = fetch("/api/memories", { credentials: "same-origin" })
    .then((r) => (r.ok ? r.json() : { memories: [] }))
    .then((b: { memories: Memory[] }) => emit(b.memories))
    .catch(() => emit(list ?? []));
  return loading;
}

/** All of the user's memories (null until loaded). */
export function useMemories(): Memory[] | null {
  useEffect(() => {
    if (!list && !loading) void reloadMemories();
  }, []);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => list,
    () => null,
  );
}

/** The enabled constraints' rules: what the map and the scorer enforce. */
export function useConstraintRules(): Rule[] {
  const memories = useMemories();
  return useMemo(
    () => (memories ?? []).filter((m) => m.enabled && m.kind === "constraint" && m.rule).map((m) => m.rule as Rule),
    [memories],
  );
}

async function send(url: string, method: string, body?: unknown): Promise<Memory | null> {
  const res = await fetch(url, {
    method,
    credentials: "same-origin",
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const json = (await res.json().catch(() => ({}))) as { memory?: Memory; error?: string };
  if (!res.ok) throw new Error(json.error ?? res.statusText);
  return json.memory ?? null;
}

export interface NewMemory {
  kind: Memory["kind"];
  text: string;
  rule?: Rule | null;
  source?: Memory["source"];
  threadId?: string | null;
  toolCallId?: string | null;
}

export async function saveMemory(input: NewMemory): Promise<Memory> {
  const memory = (await send("/api/memories", "POST", input)) as Memory;
  emit([...(list ?? []).filter((m) => m.id !== memory.id), memory]);
  return memory;
}

export async function updateMemory(id: string, patch: Partial<Pick<Memory, "kind" | "text" | "rule" | "enabled">>) {
  const memory = (await send(`/api/memories/${id}`, "PATCH", patch)) as Memory;
  emit((list ?? []).map((m) => (m.id === id ? memory : m)));
  return memory;
}

export async function deleteMemory(id: string): Promise<void> {
  await send(`/api/memories/${id}`, "DELETE");
  emit((list ?? []).filter((m) => m.id !== id));
}

/** The memory saved from one `remember` call, if any. */
export function useMemoryForCall(toolCallId: string): Memory | undefined {
  const memories = useMemories();
  return memories?.find((m) => m.toolCallId === toolCallId);
}

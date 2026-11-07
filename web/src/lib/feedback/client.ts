"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { Rating, TargetKind } from "./types";

/**
 * Ratings in the browser: one shared store per conversation, so a thumb on a
 * reply, an area or a tile shows the same state everywhere it appears.
 */

type Store = { ratings: Map<string, Rating>; loaded: boolean; listeners: Set<() => void> };
const stores = new Map<string, Store>();
const EMPTY = new Map<string, Rating>();

const keyOf = (kind: TargetKind, id: string) => `${kind}:${id}`;

function store(threadId: string): Store {
  let s = stores.get(threadId);
  if (!s) {
    s = { ratings: new Map(), loaded: false, listeners: new Set() };
    stores.set(threadId, s);
  }
  return s;
}

function emit(s: Store) {
  s.ratings = new Map(s.ratings);
  for (const l of s.listeners) l();
}

async function load(threadId: string) {
  const s = store(threadId);
  if (s.loaded) return;
  s.loaded = true;
  const res = await fetch(`/api/feedback?threadId=${encodeURIComponent(threadId)}`, { credentials: "same-origin" });
  if (!res.ok) return;
  const { ratings } = (await res.json()) as { ratings: Rating[] };
  for (const r of ratings) s.ratings.set(keyOf(r.targetKind, r.targetId), r);
  emit(s);
}

/** The conversation's ratings by `kind:id` (empty outside a conversation). */
export function useRatings(threadId: string | null | undefined): Map<string, Rating> {
  useEffect(() => {
    if (threadId) void load(threadId);
  }, [threadId]);
  return useSyncExternalStore(
    (l) => {
      if (!threadId) return () => {};
      const s = store(threadId);
      s.listeners.add(l);
      return () => s.listeners.delete(l);
    },
    () => (threadId ? store(threadId).ratings : EMPTY),
    () => EMPTY,
  );
}

export function ratingOf(ratings: Map<string, Rating>, kind: TargetKind, id: string): Rating | undefined {
  return ratings.get(keyOf(kind, id));
}

export interface RateInput {
  threadId: string | null;
  targetKind: TargetKind;
  targetId: string;
  targetLabel?: string;
  messageId?: string;
  /** The run that wrote the target, when known (a report section). */
  runId?: string;
  /** 1, -1, or 0 to take it back. */
  score: 1 | -1 | 0;
  reason?: string | null;
  comment?: string | null;
}

export async function rate(input: RateInput): Promise<Rating | null> {
  const res = await fetch("/api/feedback", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  const body = (await res.json().catch(() => ({}))) as { rating?: Rating | null; error?: string };
  if (!res.ok) throw new Error(body.error ?? res.statusText);
  if (input.threadId) {
    const s = store(input.threadId);
    const key = keyOf(input.targetKind, input.targetId);
    if (body.rating) s.ratings.set(key, body.rating);
    else s.ratings.delete(key);
    emit(s);
  }
  return body.rating ?? null;
}

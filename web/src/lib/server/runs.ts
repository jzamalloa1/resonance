import "server-only";

import { EventType } from "@ag-ui/client";
import { and, desc, eq, sql } from "drizzle-orm";
import { callCost } from "@/lib/agent/pricing";
import type { RunMeta, RunObserver } from "@/lib/agent/resonance-agent";
import { usageRecord } from "@/lib/agent/usage-tracker";
import { recordAudit } from "./audit";
import { db } from "./db";
import { agentRuns } from "./db/schema";

/**
 * Every agent run, recorded as its events pass through the web server
 * (ResonanceAgent hands each one to an observer). Both runners go through it,
 * so this is the one place that sees every run:
 *
 * - the LangGraph run id, which RUN_FINISHED names (the adapter learns it from
 *   the stream's metadata); LangSmith traces the run under that id, so a rating
 *   on a reply finds its trace here;
 * - the messages the run added (a rating names the message);
 * - each tool call, as an audit row ("agent.tool");
 * - its cost, from each model call's usage.
 */

type AnyEvent = { type: string; [key: string]: unknown };

class Recorder implements RunObserver {
  private row: number;
  private runId: string | null = null;
  private messages = new Set<string>();
  private tools = new Set<string>();
  private cost = 0;
  private closed = false;

  constructor(private readonly meta: RunMeta) {
    this.row = db()
      .insert(agentRuns)
      .values({
        userId: meta.userId,
        threadId: meta.threadId,
        depth: meta.depth,
        provider: meta.provider ?? null,
        status: "running",
        messageIds: [],
      })
      .returning({ id: agentRuns.id })
      .get().id;
  }

  event(e: AnyEvent): void {
    switch (e.type) {
      case EventType.TEXT_MESSAGE_START:
        if (typeof e.messageId === "string") this.messages.add(e.messageId);
        break;
      case EventType.MESSAGES_SNAPSHOT:
        for (const m of (e.messages as { id?: string; role?: string }[]) ?? []) {
          if (m.id && m.role !== "user" && !this.meta.inputIds.has(m.id)) this.messages.add(m.id);
        }
        break;
      case EventType.TOOL_CALL_START: {
        const id = String(e.toolCallId ?? "");
        if (!id || this.tools.has(id)) break;
        this.tools.add(id);
        recordAudit({
          userId: this.meta.userId,
          action: "agent.tool",
          target: this.meta.threadId,
          detail: { tool: String(e.toolCallName ?? "") || "(unnamed)", call: id },
        });
        break;
      }
      case EventType.RAW: {
        const record = usageRecord(e.event);
        if (record) this.cost += callCost(record) ?? 0;
        break;
      }
      case EventType.RUN_FINISHED: {
        if (typeof e.runId === "string" && e.runId) this.runId = e.runId;
        const outcome = (e.outcome as { type?: string } | undefined)?.type;
        this.close(outcome === "interrupt" ? "interrupted" : "done");
        break;
      }
      case EventType.RUN_ERROR:
        this.close("error");
        break;
    }
  }

  end(): void {
    this.close("stopped");
  }

  private close(status: string): void {
    if (this.closed) return;
    this.closed = true;
    try {
      db()
        .update(agentRuns)
        .set({
          runId: this.runId,
          status,
          messageIds: [...this.messages],
          toolCalls: this.tools.size,
          costMicroUsd: Math.round(this.cost * 1_000_000),
          finishedAt: new Date(),
        })
        .where(eq(agentRuns.id, this.row))
        .run();
    } catch (error) {
      console.error("[runs] could not record the run", error);
    }
  }
}

export function observeRun(meta: RunMeta): RunObserver | undefined {
  try {
    return new Recorder(meta);
  } catch (error) {
    console.error("[runs] could not start recording", error);
    return undefined;
  }
}

export interface RunRef {
  runId: string | null;
  depth: string;
}

/** A run by its LangGraph id, if it is one of this user's in this conversation. */
export function runById(userId: string, threadId: string, runId: string | null): RunRef | null {
  if (!runId) return null;
  return (
    db()
      .select({ runId: agentRuns.runId, depth: agentRuns.depth })
      .from(agentRuns)
      .where(and(eq(agentRuns.userId, userId), eq(agentRuns.threadId, threadId), eq(agentRuns.runId, runId)))
      .get() ?? null
  );
}

/** The run that produced a message, else the conversation's latest run with a run id. */
export function runFor(userId: string, threadId: string, messageId?: string | null): RunRef | null {
  const mine = and(eq(agentRuns.userId, userId), eq(agentRuns.threadId, threadId));
  if (messageId) {
    const hit = db()
      .select({ runId: agentRuns.runId, depth: agentRuns.depth })
      .from(agentRuns)
      .where(
        and(mine, sql`exists (select 1 from json_each(${agentRuns.messageIds}) where json_each.value = ${messageId})`),
      )
      .orderBy(desc(agentRuns.startedAt))
      .get();
    if (hit) return hit;
  }
  return (
    db()
      .select({ runId: agentRuns.runId, depth: agentRuns.depth })
      .from(agentRuns)
      .where(and(mine, sql`${agentRuns.runId} is not null`))
      .orderBy(desc(agentRuns.startedAt))
      .get() ?? null
  );
}

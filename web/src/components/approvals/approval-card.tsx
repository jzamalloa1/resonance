"use client";

import { Check, FileCheck2, ShieldQuestion, SquareTerminal, TableProperties, Undo2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { MaterialReview } from "@/components/compliance/material";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { Finding, MaterialArgs } from "@/lib/compliance/types";
import { useShell } from "@/lib/shell";
import { cn } from "@/lib/utils";

/**
 * An approval the agent is waiting on: deepagents' human-in-the-loop
 * interrupt (`{action_requests, review_configs}`), one decision per action.
 * `confirm_schema_mapping` gets the schema mapper — each file's columns with
 * an editable role —, `draft_outreach_material` the MLR gate — the draft with
 * LabelGuard's findings, editable —, `execute` the code it would run (the
 * script read from the sandbox) and everything else a plain approve/reject.
 * Focus proposals render on the Focus board (lib/plan/stage.tsx).
 *
 * Decisions go back as `{decisions: [...]}` (approve, edit with the changed
 * arguments, or reject with a reason); ResonanceAgent addresses them to this
 * interrupt by id.
 */

export interface ActionRequest {
  name: string;
  args: Record<string, unknown>;
  description?: string;
}

interface ReviewConfig {
  action_name: string;
  allowed_decisions?: string[];
}

export type Decision =
  | { type: "approve" }
  | { type: "edit"; edited_action: { name: string; args: Record<string, unknown> } }
  | { type: "reject"; message: string };

/** An interrupt's raw LangGraph value: the AG-UI interrupt's `metadata.langgraph.raw`, or the value itself. */
export function approvalValue(value: unknown): unknown {
  const raw = (value as { metadata?: { langgraph?: { raw?: unknown } } } | null)?.metadata?.langgraph?.raw;
  return raw ?? value;
}

export function readApproval(raw: unknown): { actions: ActionRequest[]; reviews: ReviewConfig[] } | null {
  const value = typeof raw === "string" ? safeParse(raw) : raw;
  const v = value as { action_requests?: ActionRequest[]; review_configs?: ReviewConfig[] } | undefined;
  if (!v || !Array.isArray(v.action_requests)) return null;
  return { actions: v.action_requests, reviews: v.review_configs ?? [] };
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function ApprovalCard({
  actions,
  reviews,
  onDecide,
}: {
  actions: ActionRequest[];
  reviews: ReviewConfig[];
  onDecide: (decisions: Decision[]) => void;
}) {
  const [edited, setEdited] = useState<(Record<string, unknown> | null)[]>(() => actions.map(() => null));
  const [rejected, setRejected] = useState<boolean[]>(() => actions.map(() => false));
  const [sent, setSent] = useState(false);
  const [blocked, setBlocked] = useState<Finding[][]>(() => actions.map(() => []));
  const shell = useShell();
  const mapping = actions.every((a) => a.name === "confirm_schema_mapping");
  const mlr = actions.every((a) => a.name === "draft_outreach_material");
  const code = actions.every((a) => a.name === "execute");
  const onBlocked = useCallback(
    (i: number) => (findings: Finding[]) =>
      setBlocked((b) => (b[i] === findings ? b : b.map((v, j) => (j === i ? findings : v)))),
    [],
  );
  const blockers = blocked.filter((b, i) => b.length && !rejected[i]).length;
  const canEdit = (i: number) =>
    (reviews.find((r) => r.action_name === actions[i].name)?.allowed_decisions ?? ["approve", "reject"]).includes(
      "edit",
    );

  function submit(all?: "reject") {
    setSent(true);
    const decisions = actions.map((a, i): Decision => {
      if (all === "reject" || rejected[i]) return { type: "reject", message: rejection(a.name, blocked[i]) };
      const args = edited[i];
      return args ? { type: "edit", edited_action: { name: a.name, args } } : { type: "approve" };
    });
    onDecide(decisions);
    if (mlr) {
      decisions.forEach((d, i) => {
        void fetch("/api/compliance/decision", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            threadId: shell.threadId,
            decision: d.type,
            title: (actions[i].args.material as MaterialArgs | undefined)?.title,
            findings: blocked[i].length,
          }),
        });
      });
    }
  }

  const changed = edited.filter(Boolean).length;
  return (
    <div className="my-2 overflow-hidden rounded-xl border border-accent/30 bg-accent-soft/40">
      <header className="flex items-center gap-2 border-b border-accent/20 px-3 py-2.5">
        <span className="grid size-6 place-items-center rounded-md bg-aurora text-white">
          {mapping ? (
            <TableProperties className="size-3.5" />
          ) : mlr ? (
            <FileCheck2 className="size-3.5" />
          ) : code ? (
            <SquareTerminal className="size-3.5" />
          ) : (
            <ShieldQuestion className="size-3.5" />
          )}
        </span>
        <span className="text-[13px] font-semibold text-ink">
          {mapping
            ? `Review ${actions.length === 1 ? "the column mapping" : `${actions.length} column mappings`}`
            : mlr
              ? `MLR gate: review ${actions.length === 1 ? "the draft" : `${actions.length} drafts`}`
              : code
                ? "Run this code in your sandbox?"
                : "Approval needed"}
        </span>
        <Badge tone="accent" className="ml-auto">
          waiting for you
        </Badge>
      </header>
      {mlr ? (
        <p className="border-b border-accent/20 px-3 py-2 text-[12px] leading-snug text-muted">
          Approving saves it as a watermarked <span className="font-medium text-ink">DRAFT for MLR review</span>, not as
          approved for use. Edit the copy here, or reject it with LabelGuard’s findings for the agent to revise.
        </p>
      ) : null}
      <div className={cn("space-y-3 overflow-y-auto p-3", mlr ? "max-h-[560px]" : "max-h-[440px]")}>
        {actions.map((action, i) =>
          action.name === "draft_outreach_material" ? (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: actions are positional in the interrupt
              key={i}
              className={cn(rejected[i] && "opacity-55")}
            >
              <MaterialReview
                material={((edited[i] ?? action.args).material ?? {}) as MaterialArgs}
                editable={canEdit(i) && !sent}
                onChange={(m) => setEdited((e) => e.map((v, j) => (j === i ? { ...action.args, material: m } : v)))}
                onBlocked={onBlocked(i)}
              />
            </div>
          ) : action.name === "confirm_schema_mapping" ? (
            <MappingEditor
              // biome-ignore lint/suspicious/noArrayIndexKey: actions are positional in the interrupt
              key={i}
              args={edited[i] ?? action.args}
              editable={canEdit(i) && !sent}
              rejected={rejected[i]}
              onChange={(args) => setEdited((e) => e.map((v, j) => (j === i ? args : v)))}
              onReset={() => setEdited((e) => e.map((v, j) => (j === i ? null : v)))}
              isEdited={Boolean(edited[i])}
              onToggleReject={() => setRejected((r) => r.map((v, j) => (j === i ? !v : v)))}
            />
          ) : action.name === "execute" ? (
            <CodeReview
              // biome-ignore lint/suspicious/noArrayIndexKey: actions are positional in the interrupt
              key={i}
              command={String(action.args.command ?? "")}
              threadId={shell.threadId}
            />
          ) : (
            // biome-ignore lint/suspicious/noArrayIndexKey: actions are positional in the interrupt
            <div key={i} className="rounded-lg border border-line bg-panel-solid p-2.5">
              <p className="text-[12.5px] font-medium text-ink">{action.description ?? action.name}</p>
              <pre className="mt-1.5 max-h-40 overflow-auto font-mono text-[11px] whitespace-pre-wrap text-muted">
                {JSON.stringify(action.args, null, 2)}
              </pre>
            </div>
          ),
        )}
      </div>
      <footer className="flex flex-wrap items-center gap-2 border-t border-accent/20 px-3 py-2.5">
        <Button size="sm" variant="primary" disabled={sent || blockers > 0} onClick={() => submit()}>
          <Check />
          {mlr
            ? changed
              ? "Save edited draft for MLR"
              : "Save draft for MLR"
            : changed
              ? `Approve with ${changed} edit${changed === 1 ? "" : "s"}`
              : "Approve"}
        </Button>
        <Button size="sm" variant="ghost" disabled={sent} onClick={() => submit("reject")}>
          <X />
          {mlr ? "Reject and revise" : "Reject all"}
        </Button>
        {sent ? (
          <span className="text-[12px] text-subtle">Sent. The agent continues…</span>
        ) : blockers ? (
          <span className="text-[12px] text-danger">Off-label copy can’t be saved: edit it or reject.</span>
        ) : null}
      </footer>
    </div>
  );
}

function rejection(tool: string, findings: Finding[]): string {
  if (tool === "execute") return "The user chose not to run this code. Ask what they'd like instead, or explain it.";
  if (tool !== "draft_outreach_material") return "The user rejected this mapping.";
  const why = findings.map((f) => `“${f.term}” (${f.reason})`).join("; ");
  return `The user rejected this draft at the MLR gate.${why ? ` LabelGuard found: ${why}.` : ""} Revise it to the label and draft again, or ask what to change.`;
}

/** The scripts a command runs: `python3 /workspace/scripts/x.py …`. */
export function scriptsIn(command: string): string[] {
  // Once each: a command can name a script twice (`cat x.py && python x.py`).
  return [...new Set([...command.matchAll(/(\/workspace\/[\w./-]+\.(?:py|sql|sh))/g)].map((m) => m[1]))];
}

/** Model-written code, as the user approves it: the command, and each script it runs, read from the sandbox. */
function CodeReview({ command, threadId }: { command: string; threadId: string }) {
  const scripts = useMemo(() => scriptsIn(command), [command]);
  const [sources, setSources] = useState<Record<string, string | null>>({});
  useEffect(() => {
    let live = true;
    for (const path of scripts) {
      fetch(`/api/workspace/${threadId}/file?mode=raw&path=${encodeURIComponent(path)}`, { credentials: "same-origin" })
        .then((r) => (r.ok ? r.text() : null))
        .then((text) => live && setSources((s) => ({ ...s, [path]: text })))
        .catch(() => live && setSources((s) => ({ ...s, [path]: null })));
    }
    return () => {
      live = false;
    };
  }, [scripts, threadId]);
  return (
    <div className="space-y-2">
      <pre className="overflow-x-auto rounded-lg border border-line bg-panel-solid px-2.5 py-2 font-mono text-[11.5px] text-ink">
        <span className="text-subtle select-none">$ </span>
        {command}
      </pre>
      {scripts.map((path) => (
        <figure key={path} className="overflow-hidden rounded-lg border border-line bg-panel-solid">
          <figcaption className="border-b border-line px-2.5 py-1 font-mono text-[11px] text-muted">{path}</figcaption>
          {sources[path] === undefined ? (
            <p className="px-2.5 py-2 text-[11.5px] text-subtle">Reading the script…</p>
          ) : sources[path] === null ? (
            <p className="px-2.5 py-2 text-[11.5px] text-subtle">Couldn’t read it from the sandbox.</p>
          ) : (
            <pre className="max-h-72 overflow-auto px-2.5 py-2 font-mono text-[11px] leading-[1.55] text-ink">
              {(sources[path] ?? "").split("\n").map((line, n) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: lines are positional
                <div key={n} className="flex gap-3">
                  <span className="w-6 shrink-0 text-right text-subtle select-none">{n + 1}</span>
                  <span className="whitespace-pre-wrap">{line || " "}</span>
                </div>
              ))}
            </pre>
          )}
        </figure>
      ))}
    </div>
  );
}

const ROLES = ["geography", "time", "entity", "metric", "attribute", "ignore"] as const;
const ROLE_TONE: Record<string, string> = {
  geography: "text-[var(--rs-series-1)]",
  time: "text-[var(--rs-series-3)]",
  entity: "text-[var(--rs-series-2)]",
  metric: "text-[var(--rs-series-4)]",
  attribute: "text-muted",
  ignore: "text-subtle line-through",
};

type Column = { column: string; role: string; type: string; meaning: string };

function MappingEditor({
  args,
  editable,
  rejected,
  isEdited,
  onChange,
  onReset,
  onToggleReject,
}: {
  args: Record<string, unknown>;
  editable: boolean;
  rejected: boolean;
  isEdited: boolean;
  onChange: (args: Record<string, unknown>) => void;
  onReset: () => void;
  onToggleReject: () => void;
}) {
  const columns = useMemo(() => (Array.isArray(args.columns) ? (args.columns as Column[]) : []), [args.columns]);
  const setColumn = (i: number, patch: Partial<Column>) =>
    onChange({ ...args, columns: columns.map((c, j) => (j === i ? { ...c, ...patch } : c)) });

  return (
    <section className={cn("rounded-lg border border-line bg-panel-solid", rejected && "opacity-55")}>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-2.5 py-2">
        <span className="font-mono text-[12px] font-medium text-ink">{String(args.dataset_name ?? "file")}</span>
        <span className="text-[11.5px] text-subtle">one row per</span>
        {editable ? (
          <input
            aria-label="Grain"
            value={String(args.grain ?? "")}
            onChange={(e) => onChange({ ...args, grain: e.target.value })}
            className="h-6 min-w-0 flex-1 rounded-md border border-line bg-transparent px-1.5 text-[11.5px] text-ink outline-none focus:border-accent"
          />
        ) : (
          <span className="text-[11.5px] text-muted">{String(args.grain ?? "")}</span>
        )}
        {isEdited ? (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1 text-[11px] text-accent hover:underline"
          >
            <Undo2 className="size-3" />
            Undo edits
          </button>
        ) : null}
        <button
          type="button"
          onClick={onToggleReject}
          disabled={!editable}
          className="ml-auto text-[11px] text-subtle hover:text-danger disabled:pointer-events-none"
        >
          {rejected ? "Keep" : "Reject"}
        </button>
      </div>
      <table className="w-full text-[11.5px]">
        <thead>
          <tr className="text-left text-[10.5px] text-subtle">
            <th className="px-2.5 py-1 font-medium">Column</th>
            <th className="px-2 py-1 font-medium">Role</th>
            <th className="px-2 py-1 font-medium">Type</th>
          </tr>
        </thead>
        <tbody>
          {columns.map((c, i) => (
            <tr key={c.column} className="border-t border-line/60">
              <td className="px-2.5 py-1">
                <span className="block font-mono text-ink">{c.column}</span>
                {c.meaning ? <span className="block text-[10.5px] leading-snug text-subtle">{c.meaning}</span> : null}
              </td>
              <td className="px-2 py-1">
                {editable ? (
                  <select
                    aria-label={`Role of ${c.column}`}
                    value={c.role}
                    onChange={(e) => setColumn(i, { role: e.target.value })}
                    className={cn(
                      "h-6 rounded-md border border-line bg-panel-solid px-1 text-[11.5px] font-medium outline-none focus:border-accent",
                      ROLE_TONE[c.role],
                    )}
                  >
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className={cn("font-medium", ROLE_TONE[c.role])}>{c.role}</span>
                )}
              </td>
              <td className="px-2 py-1 font-mono text-muted">{c.type}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {args.notes ? (
        <p className="border-t border-line px-2.5 py-1.5 text-[11.5px] text-warning">{String(args.notes)}</p>
      ) : null}
    </section>
  );
}

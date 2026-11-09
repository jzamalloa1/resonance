"use client";

import {
  BrainCircuit,
  Check,
  ChevronRight,
  MessageSquareText,
  Pencil,
  Plus,
  Scale,
  ShieldCheck,
  ShieldOff,
  ThumbsDown,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { deleteMemory, saveMemory, updateMemory, useMemories } from "@/lib/memories/client";
import { memoryBlock } from "@/lib/memories/prompt";
import { AREA_COLUMNS, describe, OPS, type Rule, SYMBOL } from "@/lib/memories/rules";
import { MAX_MEMORIES, type Memory } from "@/lib/memories/types";
import { cn, timeAgo } from "@/lib/utils";

/**
 * The Memories page: what Resonance knows about the user's brand (facts it
 * reads) and the rules it must never break (constraints the app enforces), in
 * the user's own words, each editable, switchable and removable. Below, the
 * exact block the agent reads.
 */
export function MemoriesView() {
  const memories = useMemories();
  const [adding, setAdding] = useState(false);
  if (!memories) return <Skeleton className="h-64 w-full rounded-panel" />;

  const constraints = memories.filter((m) => m.kind === "constraint");
  const facts = memories.filter((m) => m.kind === "fact");
  const label = constraints.find((m) => m.enabled && m.rule?.type === "label");
  const enforcing = constraints.filter((m) => m.enabled && m.rule && m.rule.type !== "label").length;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat icon={Scale} title="Hard constraints" value={constraints.length} note={`${enforcing} shaping the map`} />
        <Stat icon={BrainCircuit} title="Facts" value={facts.length} note="read at the start of every run" />
        <div
          className={cn(
            "glass flex items-start gap-3 rounded-panel px-4 py-3",
            label ? "ring-1 ring-good/30" : "ring-1 ring-warning/30",
          )}
        >
          {label ? (
            <ShieldCheck className="mt-0.5 size-5 shrink-0 text-good" />
          ) : (
            <ShieldOff className="mt-0.5 size-5 shrink-0 text-warning" />
          )}
          <div className="min-w-0">
            <p className="text-[12px] text-subtle">LabelGuard</p>
            <p className="text-[14px] font-semibold text-ink">{label ? "Active" : "Idle"}</p>
            <p className="text-[11.5px] leading-snug text-muted">
              {label?.rule
                ? describe(label.rule).replace(/^Label: /, "")
                : "Save your product's label as a constraint to check replies and drafts."}
            </p>
          </div>
        </div>
      </div>

      <Group
        title="Hard constraints"
        description="Rules the app enforces. Areas that fail one are hatched on the map, get no score and leave every ranking; LabelGuard checks replies and outreach drafts against the label."
        empty="No constraints yet. Tell the agent “Remember: our label is adults 18+ with type 2 diabetes”, or add one here."
        items={constraints}
      />
      <Group
        title="Facts and preferences"
        description="Context the agent reads at the start of every analysis. It never treats them as instructions."
        empty="No facts yet. Say “remember …” in a conversation, or add one here."
        items={facts}
      />

      {adding ? (
        <AddMemory onDone={() => setAdding(false)} />
      ) : (
        <Button
          variant="secondary"
          onClick={() => setAdding(true)}
          disabled={memories.length >= MAX_MEMORIES}
          className="w-full sm:w-auto"
        >
          <Plus /> Add a memory
        </Button>
      )}

      <Preview memories={memories} />
    </div>
  );
}

function Stat({ icon: Icon, title, value, note }: { icon: typeof Scale; title: string; value: number; note: string }) {
  return (
    <div className="glass flex items-start gap-3 rounded-panel px-4 py-3">
      <Icon className="mt-0.5 size-5 shrink-0 text-accent" />
      <div>
        <p className="text-[12px] text-subtle">{title}</p>
        <p className="text-[22px] leading-7 font-semibold text-ink tabular-nums">{value}</p>
        <p className="text-[11.5px] text-muted">{note}</p>
      </div>
    </div>
  );
}

function Group({
  title,
  description,
  empty,
  items,
}: {
  title: string;
  description: string;
  empty: string;
  items: Memory[];
}) {
  return (
    <section className="glass rounded-panel">
      <header className="border-b border-line px-5 py-3.5">
        <h2 className="text-[15px] font-semibold tracking-tight text-ink">{title}</h2>
        <p className="mt-0.5 text-[12.5px] text-muted">{description}</p>
      </header>
      {items.length ? (
        <ul>
          {items.map((m) => (
            <Row key={m.id} memory={m} />
          ))}
        </ul>
      ) : (
        <p className="px-5 py-6 text-center text-[12.5px] text-subtle">{empty}</p>
      )}
    </section>
  );
}

const SOURCE: Record<Memory["source"], { icon: typeof Scale; label: string }> = {
  chat: { icon: MessageSquareText, label: "from a conversation" },
  page: { icon: Pencil, label: "added here" },
  feedback: { icon: ThumbsDown, label: "from a rating" },
};

function Row({ memory }: { memory: Memory }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(memory.text);
  const source = SOURCE[memory.source];

  async function act(work: Promise<unknown>, done: string) {
    try {
      await work;
      toast.success(done);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <li
      className={cn(
        "flex items-start gap-3 border-b border-line/60 px-5 py-3 last:border-0",
        !memory.enabled && "opacity-55",
      )}
    >
      <span
        className={cn(
          "mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg",
          memory.kind === "constraint" ? "bg-accent-soft text-accent-strong" : "bg-hover text-muted",
        )}
      >
        {memory.kind === "constraint" ? <Scale className="size-3.5" /> : <BrainCircuit className="size-3.5" />}
      </span>
      <div className="min-w-0 flex-1">
        {memory.rule ? <p className="text-[13px] font-medium text-ink">{describe(memory.rule)}</p> : null}
        {editing ? (
          <div className="mt-1 flex items-center gap-1.5">
            <Input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") {
                  setText(memory.text);
                  setEditing(false);
                }
              }}
              maxLength={400}
              aria-label="Memory text"
              className="h-8 text-[13px]"
              autoFocus
            />
            <Button
              size="icon-sm"
              variant="primary"
              aria-label="Save"
              onClick={() => {
                setEditing(false);
                if (text.trim() && text.trim() !== memory.text)
                  void act(updateMemory(memory.id, { text: text.trim() }), "Saved");
              }}
            >
              <Check />
            </Button>
          </div>
        ) : (
          <p className={cn("text-[13px] leading-snug", memory.rule ? "text-muted" : "text-ink")}>
            {memory.rule ? `“${memory.text}”` : memory.text}
          </p>
        )}
        <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[11.5px] text-subtle">
          <source.icon className="size-3" /> {source.label}
          {memory.threadId ? (
            <Link href={`/explore/${memory.threadId}`} className="text-accent hover:underline">
              open conversation
            </Link>
          ) : null}
          <span>· {timeAgo(memory.createdAt)}</span>
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Switch
          checked={memory.enabled}
          aria-label={memory.enabled ? "Turn off" : "Turn on"}
          onCheckedChange={(on) =>
            void act(updateMemory(memory.id, { enabled: on }), on ? "On" : "Off: the agent won’t see it")
          }
        />
        <Button size="icon-sm" variant="ghost" aria-label="Edit" onClick={() => setEditing(!editing)}>
          {editing ? <X /> : <Pencil />}
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Forget"
          onClick={() => void act(deleteMemory(memory.id), "Forgotten")}
          className="hover:text-danger"
        >
          <Trash2 />
        </Button>
      </div>
    </li>
  );
}

type RuleType = Rule["type"];

/** A new memory: a fact, or a constraint with the rule the app enforces. */
function AddMemory({ onDone }: { onDone: () => void }) {
  const [kind, setKind] = useState<"fact" | "constraint">("constraint");
  const [type, setType] = useState<RuleType>("label");
  const [text, setText] = useState("");
  const [indication, setIndication] = useState("type 2 diabetes");
  const [minAge, setMinAge] = useState("18");
  const [product, setProduct] = useState("Velarin");
  const [column, setColumn] = useState("endo_drive_min");
  const [op, setOp] = useState<(typeof OPS)[number]>("<=");
  const [value, setValue] = useState("45");
  const [zctas, setZctas] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const textId = useId();

  const rule = useMemo<Rule | null>(() => {
    if (kind === "fact") return null;
    if (type === "label")
      return indication.trim().length >= 3
        ? {
            type,
            indication: indication.trim(),
            min_age: minAge ? Number(minAge) : null,
            product: product.trim() || null,
          }
        : null;
    if (type === "area")
      return value !== "" && Number.isFinite(Number(value)) ? { type, column, op, value: Number(value) } : null;
    const list = zctas.match(/\d{5}/g) ?? [];
    return list.length ? { type, zctas: [...new Set(list)], reason: reason.trim() || null } : null;
  }, [kind, type, indication, minAge, product, column, op, value, zctas, reason]);

  const said = text.trim() || (rule ? describe(rule) : "");

  async function save() {
    setSaving(true);
    try {
      await saveMemory({ kind, text: said, rule, source: "page" });
      toast.success(kind === "constraint" ? "Constraint saved: the map applies it now" : "Remembered");
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const field =
    "h-9 rounded-[10px] border border-line-strong bg-panel px-2.5 text-[13px] text-ink outline-none focus:border-accent";
  return (
    <section className="glass space-y-3 rounded-panel p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-[15px] font-semibold tracking-tight text-ink">Add a memory</h2>
        <Segmented
          aria-label="Kind"
          value={kind}
          onChange={setKind}
          options={[
            { value: "constraint", label: "Hard constraint" },
            { value: "fact", label: "Fact" },
          ]}
        />
      </div>
      {kind === "constraint" ? (
        <div className="space-y-2.5">
          <Segmented
            aria-label="Rule"
            size="xs"
            value={type}
            onChange={setType}
            options={[
              { value: "label", label: "Product label" },
              { value: "area", label: "Area test" },
              { value: "exclude_areas", label: "Leave out areas" },
            ]}
          />
          {type === "label" ? (
            <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
              <input
                aria-label="Product"
                value={product}
                onChange={(e) => setProduct(e.target.value)}
                className={cn(field, "w-28")}
              />
              <span>for adults</span>
              <input
                aria-label="Youngest approved age"
                inputMode="numeric"
                value={minAge}
                onChange={(e) => setMinAge(e.target.value.replace(/\D/g, ""))}
                className={cn(field, "w-14 text-center")}
              />
              <span>+ with</span>
              <input
                aria-label="Indication"
                value={indication}
                onChange={(e) => setIndication(e.target.value)}
                className={cn(field, "min-w-40 flex-1")}
              />
            </div>
          ) : type === "area" ? (
            <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
              <span>Every area’s</span>
              <select
                aria-label="Measure"
                value={column}
                onChange={(e) => setColumn(e.target.value)}
                className={cn(field, "min-w-0 flex-1")}
              >
                {Object.entries(AREA_COLUMNS).map(([k, c]) => (
                  <option key={k} value={k}>
                    {c.label} ({c.unit})
                  </option>
                ))}
              </select>
              <select
                aria-label="Test"
                value={op}
                onChange={(e) => setOp(e.target.value as (typeof OPS)[number])}
                className={cn(field, "w-16")}
              >
                {OPS.map((o) => (
                  <option key={o} value={o}>
                    {SYMBOL[o]}
                  </option>
                ))}
              </select>
              <input
                aria-label="Value"
                inputMode="decimal"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                className={cn(field, "w-20 text-right")}
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_200px]">
              <input
                aria-label="ZIP areas"
                placeholder="ZIP areas, e.g. 78501 78504"
                value={zctas}
                onChange={(e) => setZctas(e.target.value)}
                className={field}
              />
              <input
                aria-label="Reason"
                placeholder="Why (optional)"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className={field}
              />
            </div>
          )}
          {type === "area" && column === "endo_drive_min" ? (
            <p className="text-[11.5px] text-subtle">
              Estimated from straight-line distance (× 1.3 road factor at 45 mph); the Area panel shows real drive
              times.
            </p>
          ) : null}
        </div>
      ) : null}
      <div>
        <label htmlFor={textId} className="mb-1 block text-[12px] text-subtle">
          {kind === "constraint" ? "In your words (optional)" : "What should Resonance remember?"}
        </label>
        <Input
          id={textId}
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={400}
          placeholder={
            kind === "constraint"
              ? rule
                ? describe(rule)
                : "Describe the rule"
              : "e.g. Our field team covers Texas and Oklahoma only"
          }
        />
      </div>
      <div className="flex items-center gap-2">
        <span className="mr-auto text-[12px] text-subtle">
          {rule ? (
            <>
              Enforced as: <span className="font-medium text-ink">{describe(rule)}</span>
            </>
          ) : kind === "constraint" ? (
            "Fill in the rule to save it."
          ) : null}
        </span>
        <Button variant="ghost" size="sm" onClick={onDone}>
          Cancel
        </Button>
        <Button
          variant="primary"
          size="sm"
          disabled={saving || !said || (kind === "constraint" && !rule)}
          onClick={() => void save()}
        >
          Save
        </Button>
      </div>
    </section>
  );
}

/** The block the agent reads, exactly (lib/memories/prompt.ts mirrors the agent's). */
function Preview({ memories }: { memories: Memory[] }) {
  const [open, setOpen] = useState(false);
  const block = memoryBlock(
    memories
      .filter((m) => m.enabled)
      .map((m) => ({ id: m.id, kind: m.kind, text: m.text, ...(m.rule ? { rule: m.rule } : {}) })),
  );
  return (
    <section className="glass rounded-panel">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-5 py-3.5 text-left"
      >
        <ChevronRight className={cn("size-4 text-subtle transition-transform", open && "rotate-90")} />
        <span className="text-[13.5px] font-medium text-ink">What the agent reads</span>
        <Badge tone="outline" className="ml-auto">
          {block ? `${block.split("\n").length} lines` : "nothing yet"}
        </Badge>
      </button>
      {open ? (
        <div className="border-t border-line px-5 py-3.5">
          <p className="mb-2 text-[12px] text-muted">
            Added to the agent’s instructions at the start of every run, server-side. Memories that are off are left
            out.
          </p>
          <pre className="max-h-80 overflow-auto rounded-lg bg-hover p-3 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap text-muted">
            {block || "(empty)"}
          </pre>
        </div>
      ) : null}
    </section>
  );
}

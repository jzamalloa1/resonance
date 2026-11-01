"use client";

import { Check, ChevronDown, MessageSquare, Pencil, Plus, Trash2, X } from "lucide-react";
import { Popover } from "radix-ui";
import { useState } from "react";
import { toast } from "@/components/ui/toaster";
import { useShell } from "@/lib/shell";
import { cn, timeAgo } from "@/lib/utils";

/** The open conversation's title; opens the history list (open, rename, delete, new). */
export function ThreadSwitcher() {
  const shell = useShell();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<{ id: string; title: string } | null>(null);
  const current = shell.threads.find((t) => t.id === shell.threadId);

  async function rename() {
    if (!editing) return;
    const res = await fetch(`/api/threads/${editing.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: editing.title }),
    });
    setEditing(null);
    if (res.ok) shell.refreshThreads();
    else toast.error("Couldn't rename that conversation.");
  }

  async function remove(id: string) {
    const res = await fetch(`/api/threads/${id}`, { method: "DELETE" });
    if (!res.ok) return toast.error("Couldn't delete that conversation.");
    shell.refreshThreads();
    if (id === shell.threadId) shell.newThread();
    toast.success("Conversation deleted");
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className="flex h-8 min-w-0 max-w-[38vw] items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-ink outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent lg:max-w-[280px]">
        <span className="truncate">{current?.title ?? "New analysis"}</span>
        <ChevronDown className="size-3.5 shrink-0 text-subtle" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={8}
          className="z-50 w-[340px] overflow-hidden rounded-xl border border-line bg-panel-solid text-ink shadow-float outline-none"
        >
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              shell.newThread();
            }}
            className="flex w-full items-center gap-2 border-b border-line px-3 py-2.5 text-[13px] font-medium hover:bg-hover"
          >
            <span className="bg-aurora grid size-6 place-items-center rounded-md text-white">
              <Plus className="size-3.5" />
            </span>
            New analysis
          </button>
          <div className="max-h-[50vh] overflow-y-auto p-1">
            {shell.threads.length === 0 ? (
              <p className="px-3 py-6 text-center text-[12.5px] text-subtle">Your analyses will show up here.</p>
            ) : null}
            {shell.threads.map((t) => (
              <div
                key={t.id}
                className={cn(
                  "group flex items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-hover",
                  t.id === shell.threadId && "bg-active",
                )}
              >
                <MessageSquare className="size-3.5 shrink-0 text-subtle" />
                {editing?.id === t.id ? (
                  <form
                    className="flex min-w-0 flex-1 items-center gap-1"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void rename();
                    }}
                  >
                    <input
                      // biome-ignore lint/a11y/noAutofocus: the user just asked to rename
                      autoFocus
                      value={editing.title}
                      onChange={(e) => setEditing({ id: t.id, title: e.target.value })}
                      className="min-w-0 flex-1 rounded border border-accent bg-transparent px-1.5 py-0.5 text-[13px] outline-none"
                    />
                    <button type="submit" aria-label="Save" className="text-good">
                      <Check className="size-3.5" />
                    </button>
                    <button type="button" aria-label="Cancel" onClick={() => setEditing(null)} className="text-subtle">
                      <X className="size-3.5" />
                    </button>
                  </form>
                ) : (
                  <>
                    <button
                      type="button"
                      className="min-w-0 flex-1 text-left"
                      onClick={() => {
                        setOpen(false);
                        shell.openThread(t.id);
                      }}
                    >
                      <span className="block truncate text-[13px]">{t.title}</span>
                      <span className="text-[11px] text-subtle">
                        {timeAgo(t.updatedAt)}
                        {t.runner === "intelligence" ? " · Intelligence" : ""}
                      </span>
                    </button>
                    <span className="flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                      <button
                        type="button"
                        aria-label={`Rename ${t.title}`}
                        onClick={() => setEditing({ id: t.id, title: t.title })}
                        className="grid size-6 place-items-center rounded text-subtle hover:bg-active hover:text-ink"
                      >
                        <Pencil className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${t.title}`}
                        onClick={() => void remove(t.id)}
                        className="grid size-6 place-items-center rounded text-subtle hover:bg-danger-soft hover:text-danger"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </span>
                  </>
                )}
              </div>
            ))}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

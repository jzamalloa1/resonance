"use client";

import { Radar } from "lucide-react";
import type { ComponentProps } from "react";
import { CopilotChatUserMessage } from "@/lib/copilotkit/react";
import { isDone, jobTitle, readJobNotice, useJobs } from "@/lib/jobs/jobs";
import { cn } from "@/lib/utils";

const SAID: Record<string, string> = {
  success: "finished",
  error: "failed",
  timeout: "ran out of time",
  cancelled: "was cancelled",
  waiting: "is waiting for input",
  lost: "was lost when the agent server restarted",
};

/**
 * The chat's user messages. A finished background job reaches the lead as a
 * user-role notification; it shows as a chip that opens the job in the tray,
 * not as words the user typed.
 */
function UserMessageView(props: ComponentProps<typeof CopilotChatUserMessage>) {
  const notice = readJobNotice(props.message.content);
  const { jobs, open } = useJobs();
  if (!notice) return <CopilotChatUserMessage {...props} />;
  const job = jobs.find((j) => j.id === notice.taskId);
  const name = job ? jobTitle(job) : notice.agent === "region-scanner" ? "A region scan" : "A background job";
  return (
    <div className="flex justify-center py-1">
      <button
        type="button"
        onClick={() => open(notice.taskId)}
        className={cn(
          "flex items-center gap-1.5 rounded-full border border-line bg-hover px-3 py-1 text-[12px] text-muted transition-colors hover:border-line-strong hover:text-ink",
          notice.status === "success" ? "" : "border-warning/40 text-warning",
        )}
      >
        <Radar className="size-3.5 text-accent-2" />
        {name} {SAID[notice.status] ?? notice.status}
      </button>
    </div>
  );
}

/** Typed as CopilotKit's slot, sub-parts included, to fit `messageView.userMessage`. */
export const UserMessage = Object.assign(UserMessageView, CopilotChatUserMessage);

/**
 * The lead starting a background job (`start_async_task`): one line naming
 * the job and its status, which opens it in the jobs tray.
 */
export function JobCall({ args, result }: { args?: unknown; result?: unknown }) {
  const { jobs, open } = useJobs();
  const text = typeof result === "string" ? result : result == null ? "" : JSON.stringify(result);
  const taskId = text.match(/task_id:\s*([\w-]+)/)?.[1];
  const job = taskId ? jobs.find((j) => j.id === taskId) : undefined;
  const asked = (args as { description?: string } | undefined)?.description ?? "";
  const name = job ? jobTitle(job) : "Background job";
  const status = !taskId ? "starting…" : !job || !isDone(job) ? "running in the background" : SAID[job.status];
  return (
    <button
      type="button"
      disabled={!taskId}
      onClick={() => taskId && open(taskId)}
      title={asked}
      className="my-1 flex w-full items-center gap-2 rounded-lg border border-line bg-hover/60 px-3 py-2 text-left text-[12.5px] transition-colors hover:border-line-strong disabled:opacity-70"
    >
      <Radar
        className={cn("size-3.5 shrink-0 text-accent-2", job && !isDone(job) && "animate-[spin_3s_linear_infinite]")}
      />
      <span className="font-medium text-ink">{name}</span>
      <span className="min-w-0 flex-1 truncate text-muted">{status}</span>
    </button>
  );
}

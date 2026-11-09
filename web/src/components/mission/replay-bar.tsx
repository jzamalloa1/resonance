"use client";

import { Pause, Play, SkipBack, SkipForward, X } from "lucide-react";
import { useEffect } from "react";
import { describeStep, type Turn } from "@/lib/run/replay";

export interface ReplayState {
  turn: number;
  /** Messages of the turn shown after its question: 0 is the question alone. */
  step: number;
  playing: boolean;
}

const STEP_MS = 700;

/**
 * Replay a turn: Mission Control's tabs show the run as it stood after each
 * message, scrubbed or played back.
 */
export function ReplayBar({
  turns,
  all,
  replay,
  onChange,
  onClose,
}: {
  turns: Turn[];
  all: Parameters<typeof describeStep>[0];
  replay: ReplayState;
  onChange: (next: ReplayState) => void;
  onClose: () => void;
}) {
  const turn = turns[replay.turn] ?? turns.at(-1);
  const last = turn ? turn.end - turn.start - 1 : 0;

  useEffect(() => {
    if (!replay.playing) return;
    if (replay.step >= last) {
      onChange({ ...replay, playing: false });
      return;
    }
    const t = setTimeout(() => onChange({ ...replay, step: replay.step + 1 }), STEP_MS);
    return () => clearTimeout(t);
  }, [replay, last, onChange]);

  if (!turn) return null;
  const go = (step: number) => onChange({ ...replay, step: Math.max(0, Math.min(last, step)), playing: false });
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-accent-soft/30 px-3 py-1.5">
      <select
        aria-label="Turn to replay"
        value={replay.turn}
        onChange={(e) => onChange({ turn: Number(e.target.value), step: 0, playing: false })}
        className="h-7 max-w-[220px] truncate rounded-md border border-line bg-panel-solid px-1.5 text-[12px]"
      >
        {turns.map((t, i) => (
          <option key={t.start} value={i}>
            {i + 1}. {t.question.slice(0, 60)}
          </option>
        ))}
      </select>
      <div className="flex items-center">
        <IconButton label="Back a step" onClick={() => go(replay.step - 1)}>
          <SkipBack />
        </IconButton>
        <IconButton
          label={replay.playing ? "Pause" : "Play"}
          onClick={() => onChange({ ...replay, step: replay.step >= last ? 0 : replay.step, playing: !replay.playing })}
        >
          {replay.playing ? <Pause /> : <Play />}
        </IconButton>
        <IconButton label="Forward a step" onClick={() => go(replay.step + 1)}>
          <SkipForward />
        </IconButton>
      </div>
      <input
        type="range"
        aria-label="Replay position"
        min={0}
        max={last}
        value={replay.step}
        onChange={(e) => go(Number(e.target.value))}
        className="min-w-[120px] flex-1 accent-[var(--rs-accent)]"
      />
      <span className="w-[min(260px,40%)] truncate text-[11.5px] text-muted">
        <span className="tabular-nums text-subtle">
          {replay.step}/{last}
        </span>{" "}
        {describeStep(all, turn.start + replay.step)}
      </span>
      <IconButton label="Back to live" onClick={onClose}>
        <X />
      </IconButton>
    </div>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="grid size-7 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink [&_svg]:size-3.5"
    >
      {children}
    </button>
  );
}

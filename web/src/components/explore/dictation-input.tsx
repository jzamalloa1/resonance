"use client";

import { type ComponentProps, useEffect, useRef, useState } from "react";
import { CopilotChatInput } from "@/lib/copilotkit/react";
import { HeldPills, useHold } from "./held-messages";

/** The browser's speech recognition (Chrome, Edge, Safari), if it has one. */
type Recognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

function recognition(): (new () => Recognition) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => Recognition;
    webkitSpeechRecognition?: new () => Recognition;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/**
 * The chat's input with voice dictation. CopilotKit's own voice button sends
 * a recording to a transcription service on the runtime (OpenAI's, here
 * switched off); this supplies the same button's handlers with the browser's
 * speech recognition instead, so the waveform shows while the user speaks and
 * the words land in the input when they finish, to edit before sending.
 * While the agent waits on the user, a send is held by the dock instead
 * (held-messages.tsx).
 */
function DictationInputView({ onSubmitMessage: submit, ...rest }: ComponentProps<typeof CopilotChatInput>) {
  const hold = useHold();
  const onSubmitMessage =
    submit && hold ? (value: string) => (hold.blocked() ? hold.hold(value) : submit(value)) : submit;
  const props = { ...rest, onSubmitMessage };
  const pills = hold ? <HeldPills items={hold.items} onDrop={hold.drop} /> : null;
  const [Engine, setEngine] = useState<(new () => Recognition) | null>(null);
  const [listening, setListening] = useState(false);
  const current = useRef<Recognition | null>(null);
  const heard = useRef("");
  useEffect(() => setEngine(() => recognition()), []);
  useEffect(() => () => current.current?.abort(), []);
  if (!Engine)
    return (
      <>
        {pills}
        <CopilotChatInput {...props} />
      </>
    );

  const start = () => {
    const r = new Engine();
    r.continuous = true;
    r.interimResults = true;
    r.lang = navigator.language || "en-US";
    heard.current = "";
    r.onresult = (e) => {
      heard.current = Array.from(e.results, (result) => result[0]?.transcript ?? "").join(" ");
    };
    r.onerror = () => {
      current.current = null;
      setListening(false);
    };
    current.current = r;
    r.start();
    setListening(true);
  };
  const stop = (keep: boolean) => {
    const r = current.current;
    current.current = null;
    setListening(false);
    if (!r) return;
    if (!keep) return r.abort();
    r.onend = () => {
      const words = heard.current.replace(/\s+/g, " ").trim();
      if (words) props.onChange?.([props.value?.trim(), words].filter(Boolean).join(" "));
    };
    r.stop();
  };
  return (
    <>
      {pills}
      <CopilotChatInput
        {...props}
        mode={listening ? "transcribe" : props.mode}
        onStartTranscribe={start}
        onCancelTranscribe={() => stop(false)}
        onFinishTranscribe={() => stop(true)}
        onFinishTranscribeWithAudio={undefined}
      />
    </>
  );
}

/** Typed as CopilotKit's slot, sub-parts included, to fit CopilotChat's `input`. */
export const DictationInput = Object.assign(DictationInputView, CopilotChatInput);

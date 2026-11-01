"use client";

import { Toaster as Sonner } from "sonner";

export { toast } from "sonner";

export function Toaster() {
  return (
    <Sonner
      position="bottom-center"
      toastOptions={{
        classNames: {
          toast: "!rounded-xl !border !border-line !bg-panel-solid !text-ink !shadow-float !font-sans",
          description: "!text-muted",
        },
      }}
    />
  );
}

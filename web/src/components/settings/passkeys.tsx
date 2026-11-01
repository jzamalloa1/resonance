"use client";

import { Fingerprint, KeyRound, Loader2, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toaster";
import { authClient } from "@/lib/auth-client";
import { timeAgo } from "@/lib/utils";

interface PasskeyRow {
  id: string;
  name?: string | null;
  createdAt: string | Date;
  deviceType: string;
  backedUp: boolean;
}

/** The user's passkeys: add one on this device, or remove an old one. */
export function Passkeys() {
  const [keys, setKeys] = useState<PasskeyRow[] | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await authClient.passkey.listUserPasskeys();
    setKeys((res.data as PasskeyRow[] | null) ?? []);
  }, []);
  useEffect(() => void load(), [load]);

  async function add() {
    setBusy(true);
    const res = await authClient.passkey.addPasskey({ name: deviceName() });
    setBusy(false);
    if (res?.error) toast.error(res.error.message || "The passkey wasn't saved.");
    else {
      toast.success("Passkey added");
      void load();
    }
  }

  async function remove(id: string) {
    const res = await authClient.passkey.deletePasskey({ id });
    if (res.error) toast.error(res.error.message || "Couldn't remove that passkey.");
    else {
      toast.success("Passkey removed");
      void load();
    }
  }

  return (
    <div>
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
        {keys === null ? (
          <li className="flex items-center gap-2 px-4 py-3.5 text-[13px] text-subtle">
            <Loader2 className="size-4 animate-spin" /> Loading…
          </li>
        ) : keys.length === 0 ? (
          <li className="px-4 py-3.5 text-[13px] text-muted">No passkeys yet. Add one to sign in with a touch.</li>
        ) : (
          keys.map((k) => (
            <li key={k.id} className="flex items-center gap-3 px-4 py-3">
              <span className="grid size-8 place-items-center rounded-lg bg-accent-soft text-accent-strong">
                <KeyRound className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-medium text-ink">{k.name || "Passkey"}</p>
                <p className="text-[12px] text-subtle">
                  Added {timeAgo(new Date(k.createdAt).getTime())} ·{" "}
                  {k.backedUp
                    ? "synced across devices"
                    : k.deviceType === "singleDevice"
                      ? "this device only"
                      : k.deviceType}
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove ${k.name || "passkey"}`}
                onClick={() => void remove(k.id)}
              >
                <Trash2 />
              </Button>
            </li>
          ))
        )}
      </ul>
      <Button variant="outline" className="mt-3" onClick={add} disabled={busy}>
        {busy ? <Loader2 className="animate-spin" /> : <Plus />}
        <Fingerprint />
        Add a passkey on this device
      </Button>
    </div>
  );
}

function deviceName(): string {
  const ua = navigator.userAgent;
  if (/iPhone|iPad/.test(ua)) return "iPhone or iPad";
  if (/Mac/.test(ua)) return "Mac";
  if (/Android/.test(ua)) return "Android";
  if (/Windows/.test(ua)) return "Windows PC";
  return "This device";
}

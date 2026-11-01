import { type ReactNode, Suspense } from "react";
import { LogoMark } from "@/components/brand/logo";
import { AppShell } from "@/components/shell/app-shell";
import { enabledProviders } from "@/lib/agent/run-context";
import { requireUser } from "@/lib/server/identity";

/**
 * Every signed-in page. The session is read inside the Suspense boundary
 * (Cache Components), so the fallback is the static shell.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<ShellFallback />}>
      <SignedIn>{children}</SignedIn>
    </Suspense>
  );
}

async function SignedIn({ children }: { children: ReactNode }) {
  const user = await requireUser();
  return (
    <AppShell
      user={user}
      initialThreadId={crypto.randomUUID()}
      intelligenceAvailable={Boolean(process.env.INTELLIGENCE_API_KEY)}
      providers={enabledProviders()}
    >
      {children}
    </AppShell>
  );
}

function ShellFallback() {
  return (
    <div className="flex h-dvh bg-bg">
      <div className="hidden w-[60px] border-r border-line bg-bg-elevated/80 md:block" />
      <div className="grid flex-1 place-items-center">
        <LogoMark className="size-10 animate-pulse" />
      </div>
    </div>
  );
}

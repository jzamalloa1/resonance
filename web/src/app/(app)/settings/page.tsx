import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageFrame, Section } from "@/components/page/page-frame";
import { Passkeys } from "@/components/settings/passkeys";
import { Preferences } from "@/components/settings/preferences";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/server/identity";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <PageFrame title="Settings" description="Your account, how you sign in, and how Resonance runs for you.">
      <Section title="Account">
        <Suspense fallback={<Skeleton className="h-12 w-72" />}>
          <Account />
        </Suspense>
      </Section>
      <Section
        title="Passkeys"
        description="Sign in with Touch ID, Face ID, Windows Hello or a security key. No password to type or leak."
      >
        <Passkeys />
      </Section>
      <Section
        title="Preferences"
        description={
          <>
            The design system behind all of this is on the{" "}
            <Link href="/styleboard" className="font-medium text-accent-strong hover:underline">
              style board
            </Link>
            .
          </>
        }
      >
        <Preferences />
      </Section>
    </PageFrame>
  );
}

async function Account() {
  const user = await requireUser();
  return (
    <dl className="grid gap-x-8 gap-y-3 text-[13.5px] sm:grid-cols-[120px_1fr]">
      <dt className="text-subtle">Name</dt>
      <dd className="text-ink">{user.name}</dd>
      <dt className="text-subtle">Email</dt>
      <dd className="text-ink">{user.email}</dd>
    </dl>
  );
}

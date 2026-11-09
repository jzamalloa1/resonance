import type { Metadata } from "next";
import { Suspense } from "react";
import { AboutTabs } from "@/components/docs/about-tabs";
import { PageFrame } from "@/components/page/page-frame";
import { SkillsView } from "@/components/skills/skills-view";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/server/identity";
import { listSkills, skillUsage } from "@/lib/server/skills";

export const metadata: Metadata = { title: "Skills" };

export default function SkillsPage() {
  return (
    <PageFrame
      wide
      title="Skills"
      description="The method the agent works by. Resonance and every specialist see this list in their prompt and read a skill when a task needs it: the data dictionary before a pull, the rules before a draft. Edited in the repo (agent/skills/)."
      actions={<AboutTabs current="/skills" />}
    >
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-panel" />}>
        <Skills />
      </Suspense>
    </PageFrame>
  );
}

async function Skills() {
  const user = await requireUser();
  const [skills, usage] = [await listSkills(), skillUsage(user.id)];
  return (
    <SkillsView
      skills={skills.map((s) => ({
        ...s,
        reads: usage.get(s.name)?.reads ?? 0,
        conversations: usage.get(s.name)?.conversations ?? 0,
      }))}
    />
  );
}

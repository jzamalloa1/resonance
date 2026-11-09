import "server-only";

import fs from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { db } from "./db";
import { threads } from "./db/schema";

/**
 * The agent's skills (agent/skills/<name>/SKILL.md), read from the repo as
 * the agent loads them: a name and a description in the front matter, the
 * method in the body. The lead and every specialist see the list in their
 * prompt and read a skill's file when a task needs it, so how often a skill
 * was read comes from the user's saved conversations: `read_file` calls on
 * /skills/<name>/SKILL.md.
 */

const ROOT = process.env.RESONANCE_SKILLS ?? path.resolve(process.cwd(), "..", "agent", "skills");

export interface Skill {
  name: string;
  description: string;
  body: string;
  /** Other files in the skill's folder. */
  files: string[];
}

export interface SkillUse {
  reads: number;
  conversations: number;
}

function frontMatter(raw: string): { meta: Record<string, string>; body: string } {
  const match = raw.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!match) return { meta: {}, body: raw };
  const meta: Record<string, string> = {};
  for (const line of match[1].split("\n")) {
    const at = line.indexOf(":");
    if (at > 0) meta[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return { meta, body: raw.slice(match[0].length) };
}

export async function listSkills(): Promise<Skill[]> {
  let names: string[];
  try {
    names = (await fs.readdir(/*turbopackIgnore: true*/ ROOT, { withFileTypes: true }))
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
  } catch {
    return [];
  }
  const skills = await Promise.all(
    names.map(async (name): Promise<Skill | null> => {
      const dir = path.join(/*turbopackIgnore: true*/ ROOT, name);
      try {
        const raw = await fs.readFile(/*turbopackIgnore: true*/ path.join(dir, "SKILL.md"), "utf8");
        const { meta, body } = frontMatter(raw);
        const files = (await fs.readdir(/*turbopackIgnore: true*/ dir)).filter((f) => f !== "SKILL.md").sort();
        return { name: meta.name || name, description: meta.description ?? "", body: body.trim(), files };
      } catch {
        return null;
      }
    }),
  );
  return skills.filter((s): s is Skill => s !== null);
}

/** How often each skill was read, across the user's saved conversations. */
export function skillUsage(userId: string): Map<string, SkillUse> {
  const usage = new Map<string, SkillUse>();
  const rows = db().select({ messages: threads.messages }).from(threads).where(eq(threads.userId, userId)).all();
  for (const row of rows) {
    const seen = new Set<string>();
    for (const m of (row.messages ?? []) as { toolCalls?: { function?: { name?: string; arguments?: string } }[] }[]) {
      for (const call of m.toolCalls ?? []) {
        if (call.function?.name !== "read_file") continue;
        const name = call.function.arguments?.match(/\/skills\/([\w-]+)\/SKILL\.md/)?.[1];
        if (!name) continue;
        const use = usage.get(name) ?? { reads: 0, conversations: 0 };
        use.reads += 1;
        if (!seen.has(name)) {
          seen.add(name);
          use.conversations += 1;
        }
        usage.set(name, use);
      }
    }
  }
  return usage;
}

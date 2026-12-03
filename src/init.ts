import { cp, mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";

const SKILLS = ["linkedin-voice", "linkedin-harvest", "linkedin-profile", "linkedin-engage"];

export async function initDataRepo(engineRoot: string, target: string): Promise<void> {
  await mkdir(target, { recursive: true });
  const existing = (await readdir(target)).filter((name) => name !== ".git");
  if (existing.length) throw new Error(`${target} is not empty (${existing.join(", ")})`);
  await cp(join(engineRoot, "template"), target, { recursive: true });
  for (const skill of SKILLS) {
    await cp(join(engineRoot, "skills", skill), join(target, ".claude", "skills", skill), { recursive: true });
  }
}

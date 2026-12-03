import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

export const CONFIG_FILE = "agent.config.json";

function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const SettingsSchema = z.object({
  timezone: z.string().refine(isTimeZone, "must be an IANA time zone such as Europe/Istanbul"),
  languageRotation: z.array(z.enum(["en", "tr"])).min(1),
  sources: z.object({
    github: z
      .object({
        user: z.string().min(1),
        repos: z.array(z.string().min(1)).min(1).default(["*"]),
        lookbackDays: z.number().int().positive().default(7),
      })
      .optional(),
    rss: z.array(z.url()).default([]),
    ideasFile: z.string().min(1).default("ideas/inbox.md"),
  }),
  guard: z.object({
    forbiddenTerms: z.array(z.string().min(1)).default([]),
    maxChars: z.number().int().min(300).max(3000).default(2200),
    dedupeDays: z.number().int().positive().default(30),
  }),
});

export type Settings = z.infer<typeof SettingsSchema>;
export type GuardSettings = Settings["guard"];

export async function loadSettings(dataDir: string): Promise<Settings> {
  let raw: string;
  try {
    raw = await readFile(join(dataDir, CONFIG_FILE), "utf8");
  } catch {
    throw new Error(`${CONFIG_FILE} not found in ${dataDir}`);
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (err) {
    throw new Error(`${CONFIG_FILE} is not valid JSON: ${(err as Error).message}`);
  }
  const parsed = SettingsSchema.safeParse(json);
  if (!parsed.success) throw new Error(`Invalid ${CONFIG_FILE}:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

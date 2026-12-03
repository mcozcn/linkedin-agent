import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { CLAUDE_MODEL } from "./config.js";

export type AskJson = <S extends z.ZodType>(args: { schema: S; system: string; user: string }) => Promise<z.infer<S>>;

/** Runs the Claude Code CLI with the given args, writes `input` to stdin, resolves with stdout. */
export type RunClaude = (args: string[], input: string) => Promise<string>;

const CLAUDE_BIN = fileURLToPath(new URL("../node_modules/.bin/claude", import.meta.url));
const TIMEOUT_MS = 5 * 60 * 1000;

// GitHub Actions sets an unset secret to "", so drop empty auth variables and let the CLI use whichever one is set.
export function claudeEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out = { ...env };
  for (const key of ["ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN"]) if (!out[key]) delete out[key];
  return out;
}

// Runs in an empty temp folder so no CLAUDE.md, skills or settings from the repos are picked up.
export const runClaudeCli: RunClaude = async (args, input) => {
  const cwd = await mkdtemp(join(tmpdir(), "linkedin-agent-claude-"));
  try {
    return await new Promise<string>((resolve, reject) => {
      const child = spawn(CLAUDE_BIN, args, { cwd, env: claudeEnv(process.env), stdio: ["pipe", "pipe", "pipe"] });
      let stdout = "";
      let stderr = "";
      const timer = setTimeout(() => child.kill("SIGKILL"), TIMEOUT_MS);
      child.stdout.on("data", (d) => (stdout += d));
      child.stderr.on("data", (d) => (stderr += d));
      child.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on("close", (code, signal) => {
        clearTimeout(timer);
        // The CLI prints a JSON result (with is_error) even on auth or API errors, so hand stdout back when there is any.
        if (stdout.trim()) resolve(stdout);
        else reject(new Error(`claude exited with ${signal ?? code}: ${stderr.trim().slice(0, 500)}`));
      });
      child.stdin.end(input);
    });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
};

const CliResult = z.object({
  is_error: z.boolean().optional(),
  subtype: z.string().optional(),
  result: z.string().optional(),
  structured_output: z.unknown().optional(),
});

// The CLI's validator rejects zod's draft 2020-12 "$schema" meta-schema URL, so it is left out.
function cliJsonSchema(schema: z.ZodType): string {
  const { $schema: _metaSchema, ...rest } = z.toJSONSchema(schema);
  return JSON.stringify(rest);
}

export function createAskJson(run: RunClaude = runClaudeCli): AskJson {
  return async ({ schema, system, user }) => {
    const args = [
      "-p",
      "--output-format", "json",
      "--json-schema", cliJsonSchema(schema),
      "--system-prompt", system,
      "--model", CLAUDE_MODEL,
      "--tools", "",
      "--strict-mcp-config",
      "--setting-sources", "",
      "--no-session-persistence",
    ];
    const stdout = await run(args, user);
    let parsed: z.infer<typeof CliResult>;
    try {
      parsed = CliResult.parse(JSON.parse(stdout));
    } catch {
      throw new Error(`Claude CLI returned unreadable output: ${stdout.slice(0, 300)}`);
    }
    if (parsed.is_error) throw new Error(`Claude CLI error (${parsed.subtype ?? "unknown"}): ${(parsed.result ?? "").slice(0, 300)}`);
    if (parsed.structured_output == null) throw new Error("Claude returned no structured output");
    const out = schema.safeParse(parsed.structured_output);
    if (!out.success) throw new Error(`Claude output did not match the schema: ${out.error.message.slice(0, 300)}`);
    return out.data;
  };
}

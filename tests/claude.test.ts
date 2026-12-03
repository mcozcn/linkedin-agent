import { describe, it, expect, vi } from "vitest";
import { claudeEnv, createAskJson, type RunClaude } from "../src/claude.js";
import { ReviewSchema } from "../src/schemas.js";

function fakeRun(stdout: string) {
  return vi.fn<RunClaude>(async () => stdout);
}
const ask = (run: RunClaude) => createAskJson(run)({ schema: ReviewSchema, system: "S", user: "U" });

describe("createAskJson", () => {
  it("passes model, system, schema and no tools, sends user on stdin, and returns parsed output", async () => {
    const run = fakeRun(JSON.stringify({ type: "result", is_error: false, structured_output: { pass: true, reasons: [] } }));
    await expect(ask(run)).resolves.toEqual({ pass: true, reasons: [] });
    const [args, input] = run.mock.calls[0];
    expect(input).toBe("U");
    const flag = (name: string) => args[args.indexOf(name) + 1];
    expect(args[0]).toBe("-p");
    expect(flag("--model")).toBe("claude-opus-5-5");
    expect(flag("--system-prompt")).toBe("S");
    expect(flag("--tools")).toBe("");
    expect(flag("--output-format")).toBe("json");
    const jsonSchema = JSON.parse(flag("--json-schema"));
    expect(jsonSchema.type).toBe("object");
    expect(jsonSchema.$schema).toBeUndefined();
    expect(args).toContain("--strict-mcp-config");
  });

  it("throws on CLI errors, missing output, schema mismatch and unreadable output", async () => {
    await expect(ask(fakeRun(JSON.stringify({ is_error: true, subtype: "success", result: "Failed to authenticate" })))).rejects.toThrow("Failed to authenticate");
    await expect(ask(fakeRun(JSON.stringify({ is_error: false })))).rejects.toThrow("no structured output");
    await expect(ask(fakeRun(JSON.stringify({ is_error: false, structured_output: { pass: "yes" } })))).rejects.toThrow("did not match");
    await expect(ask(fakeRun("not json"))).rejects.toThrow("unreadable");
  });
});

describe("claudeEnv", () => {
  it("drops empty auth variables and keeps set ones", () => {
    const env = claudeEnv({ ANTHROPIC_API_KEY: "", CLAUDE_CODE_OAUTH_TOKEN: "t", PATH: "/bin" });
    expect("ANTHROPIC_API_KEY" in env).toBe(false);
    expect(env.CLAUDE_CODE_OAUTH_TOKEN).toBe("t");
    expect(env.PATH).toBe("/bin");
  });
});

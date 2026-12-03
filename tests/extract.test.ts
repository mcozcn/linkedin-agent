import { describe, it, expect } from "vitest";
import { condenseSession } from "../skills/linkedin-harvest/extract.mjs";

const lines = [
  { type: "summary", summary: "x" },
  { type: "user", cwd: "/Users/me/proj", message: { role: "user", content: "Why is   the build\nslow?" } },
  { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "Because of X." }, { type: "tool_use", name: "Bash" }] } },
  { type: "user", message: { role: "user", content: [{ type: "tool_result", content: "secret output" }] } },
  { type: "user", message: { role: "user", content: "<system-reminder>ignore</system-reminder>" } },
  { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "y".repeat(1000) }] } },
].map((l) => JSON.stringify(l)).join("\n") + "\nnot json\n";

describe("condenseSession", () => {
  it("keeps user and assistant text only, with cwd", () => {
    const { cwd, text } = condenseSession(lines);
    expect(cwd).toBe("/Users/me/proj");
    const out = text.split("\n");
    expect(out[0]).toBe("USER: Why is the build slow?");
    expect(out[1]).toBe("CLAUDE: Because of X.");
    expect(out[2]).toBe(`CLAUDE: ${"y".repeat(400)}`);
    expect(out).toHaveLength(3);
    expect(text).not.toContain("secret output");
    expect(text).not.toContain("system-reminder");
  });

  it("caps the session length", () => {
    const many = Array.from({ length: 50 }, () => JSON.stringify({ type: "user", message: { content: "z".repeat(400) } })).join("\n");
    expect(condenseSession(many).text.length).toBe(6000);
  });
});

import { describe, it, expect } from "vitest";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const read = (rel: string) => readFile(join(process.cwd(), "template", rel), "utf8");

describe("data repo template", () => {
  it("pins every workflow to engine v0.4.0", async () => {
    for (const wf of ["post.yml", "engage.yml", "engage-weekly.yml"]) {
      expect(await read(`.github/workflows/${wf}`), wf).toContain("ref: ${{ vars.ENGINE_REF || 'v0.4.0' }}");
    }
  });

  it("gives the engage workflows issue access only, no LinkedIn secrets, and the right triggers", async () => {
    const engage = await read(".github/workflows/engage.yml");
    const weekly = await read(".github/workflows/engage-weekly.yml");
    for (const wf of [engage, weekly]) {
      expect(wf).toContain("permissions:\n  contents: read\n  issues: write\n");
      expect(wf).not.toContain("LINKEDIN_");
      expect(wf).not.toContain("contents: write");
    }
    expect(engage).toContain("types: [opened, labeled]");
    expect(engage).toContain("github.event.issue.user.login == github.repository_owner");
    expect(engage).toContain("github.event.label.name == 'engage'");
    expect(engage).toContain("npm run engage");
    expect(weekly).toContain('cron: "0 6 * * 1"');
    expect(weekly).toContain("workflow_dispatch:");
    expect(weekly).toContain("vars.ENABLE_SCHEDULE == 'true'");
    expect(weekly).toContain("npm run weekly");
  });

  it("ships an issue form whose fields match the parser", async () => {
    const form = await read(".github/ISSUE_TEMPLATE/engage.yml");
    expect(form).toContain("labels: [engage]");
    for (const s of ["label: Type", "- reply", "- comment", "- dm", "label: Text", "label: Context"]) expect(form).toContain(s);
    expect(form).toMatch(/id: text[\s\S]*?required: true/);
    expect(form).toMatch(/id: context[\s\S]*?required: false/);
  });
});

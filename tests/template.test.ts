import { describe, it, expect } from "vitest";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const read = (rel: string) => readFile(join(process.cwd(), "template", rel), "utf8");

describe("data repo template", () => {
  it("pins every workflow to engine v0.5.0", async () => {
    for (const wf of ["post.yml", "engage.yml", "engage-weekly.yml", "analytics-report.yml"]) {
      const text = await read(`.github/workflows/${wf}`);
      expect(text, wf).toContain("ref: ${{ vars.ENGINE_REF || 'v0.5.0' }}");
      expect(text, wf).not.toMatch(/ENGINE_REF \|\| 'v0\.4/);
    }
  });

  it("ships no ingest workflow and no upload folder: the export never reaches GitHub", async () => {
    await expect(read(".github/workflows/analytics-ingest.yml")).rejects.toThrow("ENOENT");
    await expect(readdir(join(process.cwd(), "template", "analytics"))).rejects.toThrow("ENOENT");
    for (const wf of await readdir(join(process.cwd(), "template", ".github", "workflows"))) {
      expect(await read(`.github/workflows/${wf}`), wf).not.toContain("npm run ingest");
    }
  });

  it("runs the analytics report every Monday behind ENABLE_SCHEDULE, read-only, and always on a manual run", async () => {
    const report = await read(".github/workflows/analytics-report.yml");
    expect(report).toContain('cron: "0 6 * * 1"');
    expect(report).toContain("workflow_dispatch:");
    expect(report).toContain("permissions:\n  contents: read\n  issues: write\n");
    expect(report).not.toContain("contents: write");
    expect(report).toContain("if: github.event_name != 'schedule' || vars.ENABLE_SCHEDULE == 'true'");
    expect(report).toContain("REPORT_ANY_DAY: ${{ github.event_name == 'workflow_dispatch' }}");
    expect(report).toContain("npm run report");
    expect(report).not.toContain("LINKEDIN_");
  });

  it("gives the engage workflows issue access only, no LinkedIn secrets, and the right triggers", async () => {
    const engage = await read(".github/workflows/engage.yml");
    const weekly = await read(".github/workflows/engage-weekly.yml");
    for (const wf of [engage, weekly]) {
      expect(wf).toContain("permissions:\n  contents: read\n  issues: write\n");
      expect(wf).not.toContain("LINKEDIN_");
      expect(wf).not.toContain("contents: write");
    }
    expect(engage).toContain("types: [labeled]");
    expect(engage).not.toContain("github.event.action");
    expect(engage).toContain("github.event.label.name == 'engage'");
    expect(engage).toContain("github.event.issue.user.login == github.repository_owner");
    expect(engage).toContain("github.event.sender.login == github.repository_owner");
    expect(engage).toContain("npm run engage");
    expect(weekly).toContain('cron: "0 6 * * 1"');
    expect(weekly).toContain("workflow_dispatch:");
  });

  it("keys engage concurrency per issue on the job, not the workflow", async () => {
    const engage = await read(".github/workflows/engage.yml");
    expect(engage).not.toMatch(/^concurrency:/m);
    expect(engage).toContain("    concurrency:\n      group: linkedin-engage-${{ github.event.issue.number }}\n      cancel-in-progress: false\n");
  });

  it("runs weekly cleanup without the ENABLE_SCHEDULE gate and keeps the gate on the suggestion list", async () => {
    const weekly = await read(".github/workflows/engage-weekly.yml");
    const cleanup = weekly.slice(weekly.indexOf("  cleanup:\n"), weekly.indexOf("  suggest:\n"));
    const suggest = weekly.slice(weekly.indexOf("  suggest:\n"));
    expect(cleanup).toContain("npm run cleanup");
    expect(cleanup).not.toContain("ENABLE_SCHEDULE ==");
    expect(cleanup).not.toMatch(/^\s+if:/m);
    expect(cleanup).not.toContain("CLAUDE_CODE_OAUTH_TOKEN");
    expect(suggest).toContain("if: github.event_name != 'schedule' || vars.ENABLE_SCHEDULE == 'true'");
    expect(suggest).toContain("npm run weekly");
    for (const job of [cleanup, suggest]) expect(job).toContain("    permissions:\n      contents: read\n      issues: write\n");
  });

  it("ships an issue form whose fields match the parser", async () => {
    const form = await read(".github/ISSUE_TEMPLATE/engage.yml");
    expect(form).toContain("labels: [engage]");
    for (const s of ["label: Type", "- reply", "- comment", "- dm", "- debate", "label: Text", "label: Context"]) expect(form).toContain(s);
    expect(form).toMatch(/id: text[\s\S]*?required: true/);
    expect(form).toMatch(/id: context[\s\S]*?required: false/);
  });
});

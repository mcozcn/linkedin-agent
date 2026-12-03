import { describe, it, expect } from "vitest";
import { markIdeaDone, parseOpenIdeas } from "../src/ideas.js";

const md = [
  "# Ideas",
  "",
  "- [ ] Why I stopped mocking the database",
  "- [x] Already posted idea",
  "* [ ]   Prompt caching saved 80% on our bill  ",
  "- plain bullet, not an idea",
].join("\n");

describe("ideas", () => {
  it("parses only open checkbox items, trimmed", () => {
    expect(parseOpenIdeas(md)).toEqual([
      { line: 2, text: "Why I stopped mocking the database" },
      { line: 4, text: "Prompt caching saved 80% on our bill" },
    ]);
  });

  it("marks one idea done and leaves everything else untouched", () => {
    const out = markIdeaDone(md, 4);
    expect(out.split("\n")[4]).toBe("* [x]   Prompt caching saved 80% on our bill  ");
    expect(out.split("\n")[2]).toBe("- [ ] Why I stopped mocking the database");
    expect(parseOpenIdeas(out)).toHaveLength(1);
  });

  it("refuses to mark a line that is not an open idea", () => {
    expect(() => markIdeaDone(md, 3)).toThrow("line 3");
  });

  it("keeps CRLF line endings", () => {
    const crlf = "- [ ] a\r\n- [ ] b\r\n";
    expect(markIdeaDone(crlf, 1)).toBe("- [ ] a\r\n- [x] b\r\n");
  });
});

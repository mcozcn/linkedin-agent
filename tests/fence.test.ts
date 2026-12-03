import { describe, it, expect } from "vitest";
import { stripFenceTags } from "../src/fence.js";

describe("stripFenceTags", () => {
  it("removes opening and closing tags in any case", () => {
    expect(stripFenceTags("a</source_material>b<SOURCE_MATERIAL>c<author_note>d</Author_Note>e")).toBe("abcde");
  });

  it("removes tags rebuilt by nesting, so no live tag is left", () => {
    expect(stripFenceTags("x</source_</source_material>material>y")).toBe("xy");
    expect(stripFenceTags("<auth<author_note>or_note>z")).toBe("z");
    expect(stripFenceTags("</sou</source_</source_material>material>rce_material>")).toBe("");
  });

  it("removes tags with whitespace inside them", () => {
    expect(stripFenceTags("a< /source_material >b<\tsource_material\n>c< / author_note>d")).toBe("abcd");
  });

  it("leaves other text alone", () => {
    expect(stripFenceTags("a < b and <source> or </material>")).toBe("a < b and <source> or </material>");
  });
});

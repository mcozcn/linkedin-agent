export interface Idea {
  line: number; // 0-based line index in the file
  text: string;
}

const OPEN = /^(\s*[-*]\s+)\[ \](\s+)(.*?)\s*$/;

export function parseOpenIdeas(md: string): Idea[] {
  const ideas: Idea[] = [];
  md.split("\n").forEach((raw, line) => {
    const m = OPEN.exec(raw.replace(/\r$/, ""));
    if (m && m[3]) ideas.push({ line, text: m[3] });
  });
  return ideas;
}

export function markIdeaDone(md: string, line: number): string {
  const lines = md.split("\n");
  const target = lines[line];
  if (target === undefined || !OPEN.test(target.replace(/\r$/, ""))) {
    throw new Error(`Idea inbox line ${line} is not an open idea`);
  }
  lines[line] = target.replace("[ ]", "[x]");
  return lines.join("\n");
}

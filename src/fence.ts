// Matches an opening or closing prompt fence tag, tolerating whitespace inside it ("< /source_material >").
const FENCE_TAG = /<\s*\/?\s*(?:source_material|author_note)\s*>/gi;

/** Removes every prompt fence tag from untrusted text, repeating until none is left, so "</source_</source_material>material>" cannot leave a live tag behind. */
export function stripFenceTags(text: string): string {
  let out = text;
  for (;;) {
    const next = out.replace(FENCE_TAG, "");
    if (next === out) return out;
    out = next;
  }
}

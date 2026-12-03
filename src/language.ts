import { weekStart } from "./config.js";
import type { PostRecord } from "./posts.js";
import type { Language } from "./types.js";

/** The n-th post of the week uses rotation[n % length]; each week restarts the rotation. */
export function pickLanguage(rotation: Language[], posts: PostRecord[], today: string): Language {
  const start = weekStart(today);
  const n = posts.filter((p) => p.status === "published" && p.date >= start && p.date < today).length;
  return rotation[n % rotation.length];
}

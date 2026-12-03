import type { Candidate } from "../types.js";

interface CommitItem { commit: { message: string }; repository: { full_name: string } }
interface PrItem { title: string; body: string | null }

export async function fetchGithubCandidates(
  cfg: { user: string; repos: string[]; lookbackDays: number },
  opts: { token: string; now: Date; fetchFn?: typeof fetch },
): Promise<Candidate[]> {
  const fetchFn = opts.fetchFn ?? fetch;
  const since = new Date(opts.now.getTime() - cfg.lookbackDays * 86_400_000).toISOString().slice(0, 10);
  const repoQ = cfg.repos.includes("*") ? "" : cfg.repos.map((r) => ` repo:${r}`).join("");

  async function search<T>(path: "commits" | "issues", q: string, extra = ""): Promise<T[]> {
    const url = `https://api.github.com/search/${path}?q=${encodeURIComponent(q)}&per_page=100${extra}`;
    const res = await fetchFn(url, {
      headers: {
        Authorization: `Bearer ${opts.token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`GitHub search/${path} failed (${res.status})`);
    return ((await res.json()) as { items: T[] }).items;
  }

  const commits = await search<CommitItem>("commits", `author:${cfg.user} author-date:>=${since}${repoQ}`, "&sort=author-date&order=desc");
  const prs = await search<PrItem>("issues", `type:pr author:${cfg.user} is:merged merged:>=${since}${repoQ}`);

  const byRepo = new Map<string, string[]>();
  for (const c of commits) {
    const firstLine = c.commit.message.split("\n")[0].trim();
    if (!firstLine || firstLine.startsWith("Merge ")) continue;
    const list = byRepo.get(c.repository.full_name) ?? [];
    if (list.length < 20) list.push(firstLine);
    byRepo.set(c.repository.full_name, list);
  }

  // Repo names and URLs never leave this function: they would reach the prompts and could end up in a public post.
  const commitCandidates: Candidate[] = [...byRepo.values()].map((messages, i) => ({
    id: `github:commits:${i + 1}`,
    kind: "github",
    title: "Recent commits in one of my projects",
    detail: messages.map((m) => `- ${m}`).join("\n"),
  }));
  const prCandidates: Candidate[] = prs.map((pr, i) => ({
    id: `github:pr:${i + 1}`,
    kind: "github",
    title: pr.title,
    detail: (pr.body ?? "").slice(0, 1500),
  }));
  return [...commitCandidates, ...prCandidates];
}

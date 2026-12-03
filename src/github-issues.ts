export interface GithubIssue {
  number: number;
  title: string;
  body: string | null;
  state: "open" | "closed";
  user: { login: string } | null;
  labels: { name: string }[];
  closed_at: string | null;
  pull_request?: object;
}

export interface GithubComment {
  id: number;
  user: { login: string } | null;
}

export interface IssuesClient {
  get(number: number): Promise<GithubIssue>;
  comment(number: number, body: string): Promise<void>;
  close(number: number): Promise<void>;
  updateBody(number: number, body: string): Promise<void>;
  listClosedByLabel(label: string): Promise<GithubIssue[]>;
  listComments(number: number): Promise<GithubComment[]>;
  deleteComment(id: number): Promise<void>;
}

const PER_PAGE = 100;
const MAX_PAGES = 10;

export function createIssuesClient(opts: { token: string; repo: string; fetchFn?: typeof fetch }): IssuesClient {
  const fetchFn = opts.fetchFn ?? fetch;
  const base = `https://api.github.com/repos/${opts.repo}/issues`;

  async function call(url: string, method: "GET" | "POST" | "PATCH" | "DELETE", body?: unknown): Promise<unknown> {
    const res = await fetchFn(url, {
      method,
      headers: {
        Authorization: `Bearer ${opts.token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`GitHub issues ${method} failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
    return res.status === 204 ? null : res.json();
  }

  async function paginate<T>(url: string): Promise<T[]> {
    const all: T[] = [];
    const sep = url.includes("?") ? "&" : "?";
    for (let page = 1; page <= MAX_PAGES; page++) {
      const batch = (await call(`${url}${sep}per_page=${PER_PAGE}&page=${page}`, "GET")) as T[];
      all.push(...batch);
      if (batch.length < PER_PAGE) break;
    }
    return all;
  }

  return {
    get: async (number) => (await call(`${base}/${number}`, "GET")) as GithubIssue,
    comment: async (number, body) => {
      await call(`${base}/${number}/comments`, "POST", { body });
    },
    close: async (number) => {
      await call(`${base}/${number}`, "PATCH", { state: "closed", state_reason: "completed" });
    },
    updateBody: async (number, body) => {
      await call(`${base}/${number}`, "PATCH", { body });
    },
    // Oldest first, so the issues due for redaction come before the page cap.
    listClosedByLabel: (label) => paginate<GithubIssue>(`${base}?state=closed&labels=${encodeURIComponent(label)}&sort=created&direction=asc`),
    listComments: (number) => paginate<GithubComment>(`${base}/${number}/comments`),
    deleteComment: async (id) => {
      await call(`${base}/comments/${id}`, "DELETE");
    },
  };
}

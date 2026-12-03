export interface Notification {
  title: string;
  body: string;
  close?: boolean;
  dedupe?: boolean;
}

export interface Notifier {
  notify(n: Notification): Promise<void>;
}

export function createGithubNotifier(opts: { token: string; repo: string; fetchFn?: typeof fetch }): Notifier {
  const fetchFn = opts.fetchFn ?? fetch;
  const base = `https://api.github.com/repos/${opts.repo}/issues`;

  async function call<T>(url: string, method: "GET" | "POST" | "PATCH", body?: unknown): Promise<T> {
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
    return (await res.json()) as T;
  }

  return {
    async notify(n) {
      if (n.dedupe) {
        const open = await call<{ title: string; pull_request?: object }[]>(`${base}?state=open&per_page=100`, "GET");
        if (open.some((i) => !i.pull_request && i.title === n.title)) return;
      }
      const issue = await call<{ number: number }>(base, "POST", { title: n.title, body: n.body });
      if (n.close) await call(`${base}/${issue.number}`, "PATCH", { state: "closed", state_reason: "completed" });
    },
  };
}

export function createConsoleNotifier(log: (line: string) => void = console.log): Notifier {
  return {
    async notify(n) {
      log(`[notify] ${n.title}\n${n.body}`);
    },
  };
}

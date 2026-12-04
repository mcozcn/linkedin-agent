# Setup

Replace `<you>` with your GitHub user name in the commands below.

1. Clone the engine and install it:

   ```bash
   git clone https://github.com/mcozcn/linkedin-agent && cd linkedin-agent && npm ci
   ```

2. Create the private data repo:

   ```bash
   npm run init -- ../linkedin-data
   cd ../linkedin-data && git init -b main && git add -A && git commit -m "init"
   gh repo create <you>/linkedin-data --private --source . --push
   gh label create engage --repo <you>/linkedin-data --description "Draft a LinkedIn reply, comment or DM" --color 0E8A16
   ```

3. Edit `agent.config.json`: your GitHub user, repos, RSS feeds, and `guard.forbiddenTerms` (employer, clients, internal names). Commit and push.

4. Create the LinkedIn app. At https://www.linkedin.com/developers/apps create an app linked to a Company Page. Under **Products**, add "Share on LinkedIn" and "Sign In with LinkedIn using OpenID Connect". Under **Auth**, add the redirect URL `http://localhost:8765/callback`. Put the client id and secret in the engine's `.env` as `LINKEDIN_CLIENT_ID=` and `LINKEDIN_CLIENT_SECRET=`. `.env` is git-ignored.

5. Get a token. From the engine folder run:

   ```bash
   npm run auth -- --repo <you>/linkedin-data
   ```

   It saves three secrets with `gh`. Repeat every 60 days; the agent opens an issue 7 days before the token expires.

6. Give the agent access to Claude. Set one of these two secrets on the data repo.

   With a Claude Pro or Max subscription, create a long-lived token (it opens a browser sign-in and prints the token), then paste it when `gh` asks:

   ```bash
   npx @anthropic-ai/claude-code setup-token
   ```

   ```bash
   gh secret set CLAUDE_CODE_OAUTH_TOKEN --repo <you>/linkedin-data
   ```

   Or, with an Anthropic API key:

   ```bash
   gh secret set ANTHROPIC_API_KEY --repo <you>/linkedin-data
   ```

   Optionally set `GH_READ_TOKEN`: a fine-grained personal access token with read-only access to the repos the agent should learn from (Contents, Pull requests and Metadata: read). Without it the agent still finds your commits and merged PRs in public repos, using the workflow's own token.

7. Optional variables: `ENGINE_REPO` (if you use a fork) and `ENGINE_REF` (the engine tag; default `v0.5.0`).

8. Write your voice. Open Claude Code in the data repo and run `/linkedin-voice`. Commit and push the style guide.

9. Dry run, then read the job summary:

   ```bash
   gh workflow run linkedin-post --repo <you>/linkedin-data -f dry_run=true
   ```

10. First real post, then check LinkedIn and the closed issue:

    ```bash
    gh workflow run linkedin-post --repo <you>/linkedin-data -f dry_run=false
    ```

11. Turn on the schedule (posts, the Monday engage list and the monthly analytics report). Set the variable to `false` to stop everything:

    ```bash
    gh variable set ENABLE_SCHEDULE --body true --repo <you>/linkedin-data
    ```

12. Weekly: run `/linkedin-harvest` in the data repo, and add ideas to `ideas/inbox.md` whenever you have one.

13. Optional: improve your profile. On your LinkedIn profile page choose **More > Save to PDF**, put the file in the data repo's `profile/input/` folder (git ignores it), then run `/linkedin-profile` in Claude Code there. The skill scans a projects folder you choose (default `~/Documents/GitHub`). Data repos created before v0.3.0 need the skill copied from the engine's `skills/linkedin-profile/` into `.claude/skills/linkedin-profile/` and the line `profile/input/` added to `.gitignore`.

14. Engagement drafts. LinkedIn does not let the agent read comments or messages, so you paste them in.

    - On the phone: in the data repo on GitHub, open a new issue with the **Engage** form. Pick the type (`reply`, `comment`, `dm` or `debate`), paste the text and, if you like, add context. For `debate`, paste the post with its comments and say in the context whom you answer and what you want to correct; you get three tones (a leading question, a clear correction, a short "actually"), and any claim the drafts add from outside the thread is marked `[kontrol et: ...]` for you to verify. A few minutes later the drafts arrive as a comment and the issue closes. Send the one you like yourself. If a field was missing or every draft broke a rule, the issue stays open: fix it, then remove the `engage` label and add it again. For new drafts on a closed issue, reopen it first.
    - On the computer: run `/linkedin-engage` in Claude Code in the data repo and paste the text.
    - Every Monday at 09:00 Istanbul time (once `ENABLE_SCHEDULE` is `true`) an issue lists topics, articles worth a comment and reminders from `engage/watchlist.md`. Run it any time with `gh workflow run linkedin-engage-weekly --repo <you>/linkedin-data`. The same workflow has a separate cleanup job that runs every Monday whether or not `ENABLE_SCHEDULE` is set: it replaces the text of closed engage issues older than 30 days with `[silindi]` and deletes the agent's comments on them. GitHub keeps the edit history, which only you can see in a private repo; delete an issue yourself to remove it completely.

    Data repos on v0.4.0: to get `debate`, copy `template/.github/ISSUE_TEMPLATE/engage.yml` and `skills/linkedin-engage/` again and change the `ENGINE_REF` default in all three workflows to `v0.4.1`.

    Data repos created before v0.4.0: copy `template/.github/ISSUE_TEMPLATE/engage.yml`, `template/.github/workflows/engage.yml`, `template/.github/workflows/engage-weekly.yml` and `template/engage/watchlist.md` from the engine to the same paths, copy `skills/linkedin-engage/` to `.claude/skills/linkedin-engage/`, change the `ENGINE_REF` default in `.github/workflows/post.yml` to `v0.4.0`, and create the label with the `gh label create engage ...` command from step 2.

15. Analytics. LinkedIn does not give the agent post statistics, so you export them and read them in on your computer. The export also holds follower demographics, so it is never uploaded anywhere.

    - Export, on a computer: on LinkedIn, open your profile, then **Analytics** (Turkish UI: **Analiz**), open the post impressions / content view, pick a date range that covers the posts you want (for example the past 365 days) and choose **Export** (**Dışa aktar**). You get a file like `AggregateAnalytics_<Name>_<start>_<end>.xlsx` in your downloads.
    - Read it in, from the engine folder (needs `gh auth login` once, or a `GITHUB_TOKEN`):

      ```bash
      npm run ingest -- ~/Downloads/AggregateAnalytics_<Name>_<start>_<end>.xlsx
      ```

      The data repo is `../linkedin-data` next to the engine; set `DATA_DIR=/path/to/linkedin-data` if yours is elsewhere. The command pulls the data repo, adds the per-post numbers to `analytics/metrics.json`, commits and pushes only that file, prints a short note and opens it as a closed issue: impressions and engagement rate per post against the 8-week average, with posts younger than 7 days marked `henüz erken`. Reading the same export twice changes nothing. Without GitHub auth the note is only printed.
    - The command never copies, moves or deletes the Excel file. Delete it yourself when you no longer need it, and never put it in the data repo.
    - If the file cannot be read (for example LinkedIn changed the format), the command prints the missing columns, exits with an error and changes nothing.
    - On the first Monday of each month at 09:00 Istanbul time (once `ENABLE_SCHEDULE` is `true`) a report issue covers the previous month. Run it any time with `gh workflow run linkedin-analytics-report --repo <you>/linkedin-data`. With too little data it says `Öneri için veri yetersiz` and shows only the tables.

    Data repos created before v0.5.0: copy `template/.github/workflows/analytics-report.yml` from the engine to the same path, and change the `ENGINE_REF` default in `post.yml`, `engage.yml` and `engage-weekly.yml` to `v0.5.0`, and append `*.xlsx` to `.gitignore`.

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

7. Optional variables: `ENGINE_REPO` (if you use a fork) and `ENGINE_REF` (the engine tag; default `v0.2.1`).

8. Write your voice. Open Claude Code in the data repo and run `/linkedin-voice`. Commit and push the style guide.

9. Dry run, then read the job summary:

   ```bash
   gh workflow run linkedin-post --repo <you>/linkedin-data -f dry_run=true
   ```

10. First real post, then check LinkedIn and the closed issue:

    ```bash
    gh workflow run linkedin-post --repo <you>/linkedin-data -f dry_run=false
    ```

11. Turn on the schedule. Set the variable to `false` to stop everything:

    ```bash
    gh variable set ENABLE_SCHEDULE --body true --repo <you>/linkedin-data
    ```

12. Weekly: run `/linkedin-harvest` in the data repo, and add ideas to `ideas/inbox.md` whenever you have one.

13. Optional: improve your profile. On your LinkedIn profile page choose **More > Save to PDF**, put the file in the data repo's `profile/input/` folder (git ignores it), then run `/linkedin-profile` in Claude Code there. The skill scans a projects folder you choose (default `~/Documents/GitHub`). Data repos created before v0.3.0 need the skill copied from the engine's `skills/linkedin-profile/` into `.claude/skills/linkedin-profile/` and the line `profile/input/` added to `.gitignore`.

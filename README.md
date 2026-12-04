# linkedin-agent

## What it is

An agent that writes and publishes LinkedIn posts in your voice, three times a week. It draws on your GitHub work, AI news and your own idea inbox. It runs on GitHub Actions, so there is no server to maintain.

It also drafts replies to comments, comments on other people's posts and replies to messages, from text you paste in. You send them yourself.

## How it works

```
collect -> select -> write -> review (model + hard rules) -> publish -> record -> notify
```

The design uses two repositories. This public repo is the engine: the code, the prompts and the skills. A private data repo, created from this engine's template, holds everything that is yours: your config, style guide, idea inbox, post log and notifications. The data repo's workflow checks out a pinned version of the engine and runs it against your data.

Engagement uses the same data repo. Open an issue with the Engage form and paste a comment, post, message or a whole discussion; a workflow writes 2 or 3 drafts (3 tones for a discussion you want to join) as a comment and closes the issue. Every Monday an issue suggests topics, articles worth a comment and reminders from your watchlist.

Analytics works from your computer. LinkedIn only gives post statistics through an API product it approves case by case, so you export them from LinkedIn's analytics page and run `npm run ingest -- <file.xlsx>` in the engine folder. The command reads the file, adds only the per-post numbers to `analytics/metrics.json` in your data repo, commits and pushes that one file, and opens a short note issue. The Excel file never leaves your computer. On the first Monday of each month a workflow opens a report that compares topics, sources, languages and weekdays against the last 8 weeks. The code computes every number; Claude only writes up to 5 learnings, and a learning with a number the code did not produce is dropped. Topic selection gets a short hint from groups that clearly did better or worse, as a hint, not a rule.

## Safety

- At most one post a day.
- The record of a post is committed before publishing, so a retry never double-posts.
- A forbidden-terms list and secret patterns block a draft no matter what the model says.
- Manual runs default to dry run. Scheduled runs publish once the `ENABLE_SCHEDULE` repository variable is `true`.
- The kill switch is the `ENABLE_SCHEDULE` repository variable. Set it to `false` and scheduled posting and the weekly suggestion list stop. The weekly redaction of old engage issues keeps running.
- The agent never comments, sends DMs or sends connection requests, and it never reads LinkedIn. LinkedIn's terms forbid automating them. For engagement it only drafts from text you paste, and you send the draft yourself.
- The analytics export holds follower demographics, so it is never uploaded: it is read on your computer and only per-post counts go to the data repo. The monthly report workflow gets no LinkedIn token and can only read the repo. Posting days and the language order never change on their own: the report only suggests.
- Engagement drafts run only on issues you opened with the `engage` label. The pasted text and the drafts never go into the Actions log or a commit, and closed engage issues are redacted after 30 days by a weekly job that runs whether or not `ENABLE_SCHEDULE` is set.

## Requirements

- A GitHub account.
- Access to Claude: a Claude Pro or Max subscription (a token from `claude setup-token`), or an Anthropic API key. The agent runs Claude Code in headless mode with no tools.
- A LinkedIn Developer app. It must be linked to a Company Page; an empty page works.
- Node 24 on your machine, for the one-time setup.

## Setup

See [SETUP.md](SETUP.md).

## Skills

- `/linkedin-voice`: interviews you and writes the style guide the agent posts with, or updates it when a post missed.
- `/linkedin-harvest`: reads your recent Claude Code sessions and proposes post ideas for your inbox, which you approve one by one.
- `/linkedin-profile`: audits your LinkedIn profile from its PDF export and writes English and Turkish text for the headline, About, experience, skills and projects, with a source for every claim. You paste the result into LinkedIn; the API can't edit profiles.
- `/linkedin-engage`: drafts replies, comments, message replies and calm, well-argued answers in a discussion, from text you paste, in your voice, on your computer. Claims it adds from outside the thread are marked `[kontrol et: ...]` for you to verify. Nothing is saved.

## Disclaimer

This is an independent project. It is not affiliated with, endorsed by or sponsored by LinkedIn, Microsoft or Anthropic. LinkedIn is a trademark of LinkedIn Corporation; Claude is a trademark of Anthropic.

The software is provided "as is", without warranty of any kind. You run it on your own account and are responsible for what it posts, for following LinkedIn's User Agreement and API Terms, and for keeping your tokens and keys safe. See [LICENSE](LICENSE) for the full terms.

## License

MIT, Copyright (c) 2026 mcozcn. See [LICENSE](LICENSE).

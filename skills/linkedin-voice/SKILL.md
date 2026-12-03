---
name: linkedin-voice
description: Create or update the LinkedIn style guide (voice/style-guide.md) that the posting agent writes with. Use when the user wants to set up their LinkedIn voice, when the style guide still contains the pending marker, or when the user says a post did not sound like them.
---

# LinkedIn voice

Run this in the root of the user's private LinkedIn data repo (the folder with `agent.config.json`). The posting agent reads `voice/style-guide.md` before every post, and it refuses to post while that file contains `<!-- linkedin-voice:pending -->`.

Talk to the user in the language they use with you.

## Create mode

Use this when the file is missing, empty or still has the pending marker.

1. Ask these questions **one at a time**, offering choices where they fit:
   - Who reads your posts: which developers, at what level?
   - Which one or two topics should people associate with you?
   - How do you sound: dry and precise, warm and story-driven, opinionated and punchy, or something else?
   - First person and personal stories, or mostly ideas and lessons?
   - Which LinkedIn habits do you dislike? (Offer examples: "Agree?" endings, one-line-per-paragraph broetry, emoji bullets, humblebrags, "I'm thrilled to announce".)
   - Name two or three writers whose style you like, on LinkedIn or elsewhere.
   - Emojis: none, rare, or fine?
   - Hashtags: none, up to three at the end, or more?
   - Typical length: short (under 600 characters), medium (600 to 1300), or long (up to 2200)?
   - Anything you never want to mention (employer, clients, a topic)? Add these names to `guard.forbiddenTerms` in `agent.config.json` too, and tell the user you did.
2. Take one idea from `ideas/inbox.md` (or a topic the user names). Write **three sample posts** on it in clearly different tones, labelled A, B and C. Ask which is closest and what to change.
3. Rewrite with their edits and show two new samples. Do two or three rounds, alternating English and Turkish samples so both languages get calibrated.
4. Write `voice/style-guide.md` in this structure and remove the pending marker:

   ```markdown
   # Style guide

   ## Audience
   ## Voice
   ## Structure
   (opening line, paragraph length, ending, length range)
   ## Do
   ## Don't
   ## English specifics
   ## Turkish specifics
   (e.g. "sen" or "siz", how to handle English technical terms)
   ## Approved examples
   ### English
   ### Turkish
   ```

   Each rule is one concrete, checkable line ("Open with the result, not with context"), not a vague adjective ("be engaging"). The approved examples are the samples the user accepted, verbatim.
5. Show the file and ask for approval. Then commit with `voice: create style guide`. Ask before pushing.

## Update mode

Use this when the user points at a post that missed.

1. Ask what felt wrong, unless they already said.
2. Turn the feedback into one or more concrete rules. Add them under **Do** or **Don't**, or change the rule that caused the problem.
3. Show the diff and get approval. Commit with `voice: <short description>`. Ask before pushing.

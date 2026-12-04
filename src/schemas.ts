import { z } from "zod";

export const SelectionSchema = z.object({
  candidateId: z.string().describe("The id of exactly one candidate, copied verbatim from the list"),
  angle: z.string().describe("One or two sentences: the specific point the post should make"),
  topicSummary: z.string().describe("One-line English summary of the topic, used to avoid repeats later"),
  // Lenient on purpose: a bad tag answer must never stop a post; normalizeTopicTags cleans and caps it.
  topicTags: z
    .array(z.unknown())
    .optional()
    .catch(undefined)
    .describe('1 or 2 short lowercase English topic tags of one to three words, such as "testing" or "ai agents"; reuse a known tag when one fits'),
});

export const DraftSchema = z.object({
  text: z.string().describe("The full post text, plain text, no links"),
  topicSummary: z.string().describe("One-line English summary of the topic"),
});

export const ReviewSchema = z.object({
  pass: z.boolean(),
  reasons: z.array(z.string()).describe("One short reason per problem; empty when pass is true"),
});

export const EngageDraftsSchema = z.object({
  drafts: z
    .array(
      z.object({
        text: z.string().describe("The full draft, plain text, ready to paste into LinkedIn"),
        note: z.string().describe("One short sentence on the approach this draft takes"),
      }),
    )
    .describe("The drafts, each taking a clearly different approach"),
});

export const WeeklySuggestionsSchema = z.object({
  topics: z.array(z.string()).describe("2 or 3 topics to engage around this week, one line each"),
  articles: z
    .array(
      z.object({
        id: z.string().describe("The id of an article, copied verbatim from the list"),
        idea: z.string().describe("One sentence: what the author could add in a comment"),
      }),
    )
    .describe("3 to 5 articles worth commenting on, best first"),
});

export const LearningsSchema = z.object({
  learnings: z
    .array(z.string())
    .describe("At most 5 bullets, one or two plain sentences each; every bullet cites at least one number copied exactly from the facts"),
});

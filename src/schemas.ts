import { z } from "zod";

export const SelectionSchema = z.object({
  candidateId: z.string().describe("The id of exactly one candidate, copied verbatim from the list"),
  angle: z.string().describe("One or two sentences: the specific point the post should make"),
  topicSummary: z.string().describe("One-line English summary of the topic, used to avoid repeats later"),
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
    .describe("2 or 3 drafts that take clearly different approaches"),
});

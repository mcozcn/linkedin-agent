export type Language = "en" | "tr";
export type CandidateKind = "github" | "rss" | "idea";
export interface Candidate { id: string; kind: CandidateKind; title: string; detail: string; url?: string; ideaLine?: number }
export interface Selection { candidateId: string; angle: string; topicSummary: string }
export interface Draft { text: string; topicSummary: string }
export interface ReviewResult { pass: boolean; reasons: string[] }

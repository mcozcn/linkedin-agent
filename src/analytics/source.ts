/** Counts for one post as one source reported them. A count the source does not give is left out. */
export interface MetricsRow {
  /** The numeric id shared by the post URL and the agent's urn (urn:li:share:<id>). */
  postId: string;
  url: string;
  /** YYYY-MM-DD, or null when the source gave no readable date. */
  publishedOn: string | null;
  impressions: number;
  membersReached?: number;
  reactions?: number;
  comments?: number;
  reposts?: number;
  /** A total, used only when the source gives no reactions/comments/reposts breakdown. */
  engagements?: number;
  saves?: number;
  sends?: number;
}

export interface MetricsBatch {
  /** YYYY-MM-DD: the day these counts were true. */
  measuredOn: string;
  rows: MetricsRow[];
  /** Rows that had no post link or no impression count. */
  skippedRows: number;
}

/** One unit of input, such as one export file. `load` may throw; nothing is stored until every batch has loaded. */
export interface PendingBatch {
  /** Shown to the user: a file name, never file content. */
  label: string;
  load(): Promise<MetricsBatch>;
}

/** Where post metrics come from. Today: export files the user names on the command line. Later, if LinkedIn approves it: the API. */
export interface MetricsSource {
  pending(today: string): Promise<PendingBatch[]>;
}

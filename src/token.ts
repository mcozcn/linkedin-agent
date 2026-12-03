export interface TokenStatus {
  state: "ok" | "expiring" | "expired";
  daysLeft: number;
  expiresOn: string; // YYYY-MM-DD (UTC)
}

const DAY_MS = 86_400_000;

export function tokenStatus(expiresAtIso: string, now: Date, warnDays = 7): TokenStatus {
  const expiresAt = Date.parse(expiresAtIso);
  if (Number.isNaN(expiresAt)) throw new Error(`LINKEDIN_TOKEN_EXPIRES_AT is not a valid date: ${expiresAtIso}`);
  const daysLeft = Math.floor((expiresAt - now.getTime()) / DAY_MS);
  const state = expiresAt <= now.getTime() ? "expired" : daysLeft <= warnDays ? "expiring" : "ok";
  return { state, daysLeft, expiresOn: new Date(expiresAt).toISOString().slice(0, 10) };
}

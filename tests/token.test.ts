import { describe, it, expect } from "vitest";
import { tokenStatus } from "../src/token.js";

const now = new Date("2026-12-03T06:00:00Z");

describe("tokenStatus", () => {
  it("is ok with more than 7 days left", () => {
    expect(tokenStatus("2026-12-20T06:00:00Z", now)).toEqual({ state: "ok", daysLeft: 17, expiresOn: "2026-12-20" });
  });
  it("is expiring with 7 days or fewer left", () => {
    expect(tokenStatus("2026-12-10T06:00:00Z", now).state).toBe("expiring");
    expect(tokenStatus("2026-12-03T07:00:00Z", now)).toEqual({ state: "expiring", daysLeft: 0, expiresOn: "2026-12-03" });
  });
  it("is expired at or after the expiry time", () => {
    expect(tokenStatus("2026-12-03T06:00:00Z", now).state).toBe("expired");
    expect(tokenStatus("2026-11-01T00:00:00Z", now).state).toBe("expired");
  });
  it("rejects a value that is not a date", () => {
    expect(() => tokenStatus("soon", now)).toThrow("LINKEDIN_TOKEN_EXPIRES_AT");
  });
});

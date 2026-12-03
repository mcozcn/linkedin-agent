import { describe, it, expect, afterEach } from "vitest";
import { addDays, isDryRun, localDate, requireEnv, weekStart } from "../src/config.js";

afterEach(() => {
  delete process.env.DRY_RUN;
  delete process.env.SOME_VAR;
});

describe("localDate", () => {
  it("uses the given time zone", () => {
    expect(localDate(new Date("2026-12-01T22:30:00Z"), "Europe/Istanbul")).toBe("2026-12-02");
    expect(localDate(new Date("2026-12-01T20:30:00Z"), "Europe/Istanbul")).toBe("2026-12-01");
  });
});

describe("weekStart", () => {
  it("returns the Monday of the week", () => {
    expect(weekStart("2026-12-03")).toBe("2026-11-30"); // Thursday
    expect(weekStart("2026-11-30")).toBe("2026-11-30"); // Monday
    expect(weekStart("2026-12-06")).toBe("2026-11-30"); // Sunday
  });
});

describe("addDays", () => {
  it("adds and subtracts across month ends", () => {
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2026-12-03", -30)).toBe("2026-11-03");
  });
});

describe("env helpers", () => {
  it("treats anything but the literal 'false' as a dry run", () => {
    expect(isDryRun()).toBe(true);
    process.env.DRY_RUN = "0";
    expect(isDryRun()).toBe(true);
    process.env.DRY_RUN = "false";
    expect(isDryRun()).toBe(false);
  });

  it("requireEnv throws with the variable name", () => {
    expect(() => requireEnv("SOME_VAR")).toThrow("SOME_VAR");
    process.env.SOME_VAR = "x";
    expect(requireEnv("SOME_VAR")).toBe("x");
  });
});

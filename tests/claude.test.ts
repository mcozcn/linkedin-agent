import { describe, it, expect, vi } from "vitest";
import { createAskJson } from "../src/claude.js";
import { ReviewSchema } from "../src/schemas.js";

function fakeClient(res: Record<string, unknown>) {
  const parse = vi.fn(async (_req: any) => res);
  return { client: { beta: { messages: { parse } } } as any, parse };
}

describe("createAskJson", () => {
  it("sends model, system and user, and returns parsed output", async () => {
    const { client, parse } = fakeClient({ stop_reason: "end_turn", parsed_output: { pass: true, reasons: [] } });
    const ask = createAskJson(client);
    await expect(ask({ schema: ReviewSchema, system: "S", user: "U" })).resolves.toEqual({ pass: true, reasons: [] });
    const req = parse.mock.calls[0][0];
    expect(req.model).toBe("claude-opus-5-5");
    expect(req.system).toBe("S");
    expect(req.messages).toEqual([{ role: "user", content: "U" }]);
  });

  it("throws on refusal, max_tokens and missing output", async () => {
    await expect(createAskJson(fakeClient({ stop_reason: "refusal", stop_details: { category: "x" } }).client)({ schema: ReviewSchema, system: "", user: "" })).rejects.toThrow("refused");
    await expect(createAskJson(fakeClient({ stop_reason: "max_tokens" }).client)({ schema: ReviewSchema, system: "", user: "" })).rejects.toThrow("max_tokens");
    await expect(createAskJson(fakeClient({ stop_reason: "end_turn", parsed_output: null }).client)({ schema: ReviewSchema, system: "", user: "" })).rejects.toThrow("no parseable output");
  });
});

import { execFile, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { requireEnv } from "./config.js";
import { buildAuthUrl, exchangeCode, expiresAt, fetchPersonUrn, parseRepoArg } from "./linkedin-auth.js";

const repo = parseRepoArg(process.argv.slice(2));
const clientId = requireEnv("LINKEDIN_CLIENT_ID");
const clientSecret = requireEnv("LINKEDIN_CLIENT_SECRET");
const state = randomBytes(16).toString("hex");

/** Pipe the value on stdin so the token never appears on screen or in shell history. */
function setSecret(name: string, value: string): void {
  execFileSync("gh", ["secret", "set", name, "--repo", repo], { input: value, stdio: ["pipe", "inherit", "inherit"] });
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost:8765");
  if (url.pathname !== "/callback") {
    res.writeHead(404).end();
    return;
  }
  try {
    if (url.searchParams.get("state") !== state) throw new Error("State mismatch; start again.");
    const error = url.searchParams.get("error");
    if (error) throw new Error(`LinkedIn returned ${error}: ${url.searchParams.get("error_description") ?? ""}`);
    const code = url.searchParams.get("code");
    if (!code) throw new Error("No authorization code in the callback.");

    const { accessToken, expiresIn } = await exchangeCode({ code, clientId, clientSecret });
    const personUrn = await fetchPersonUrn(accessToken);
    const expiry = expiresAt(new Date(), expiresIn);
    setSecret("LINKEDIN_ACCESS_TOKEN", accessToken);
    setSecret("LINKEDIN_PERSON_URN", personUrn);
    setSecret("LINKEDIN_TOKEN_EXPIRES_AT", expiry);

    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" }).end("Done. You can close this tab.");
    console.log(`Saved LINKEDIN_ACCESS_TOKEN, LINKEDIN_PERSON_URN and LINKEDIN_TOKEN_EXPIRES_AT to ${repo}. The token expires on ${expiry.slice(0, 10)}.`);
  } catch (err) {
    res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" }).end(`Failed: ${(err as Error).message}`);
    console.error((err as Error).message);
    process.exitCode = 1;
  } finally {
    server.close();
  }
});

server.listen(8765, "localhost", () => {
  const authUrl = buildAuthUrl(clientId, state);
  console.log(`Opening LinkedIn sign-in. If no browser opens, visit:\n${authUrl}`);
  const opener = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open";
  execFile(opener, [authUrl], () => {});
});

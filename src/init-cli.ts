import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { initDataRepo } from "./init.js";

const target = process.argv[2];
if (!target) {
  console.error("Usage: npm run init -- <path to a new, empty folder>");
  process.exit(1);
}
const engineRoot = fileURLToPath(new URL("..", import.meta.url));
await initDataRepo(engineRoot, resolve(target));
console.log(`Data repo created at ${resolve(target)}. Continue with SETUP.md: finish step 2 (git init, gh repo create), then step 3.`);

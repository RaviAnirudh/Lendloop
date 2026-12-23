/**
 * Import the LendLoop credentials and workflows into n8n from environment
 * variables. Secrets go into n8n's encrypted credential store, never into the
 * workflow files. Safe to re-run: everything has a fixed id and is overwritten.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

function required(name) {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing environment variable ${name}. See .env.example.`);
    process.exit(1);
  }
  return value;
}

const siteUrl = required("CONVEX_SITE_URL_FOR_N8N").replace(/\/$/, "");
const credentials = [
  ["llHmacFromConvex", "LendLoop HMAC (Convex to n8n)", required("CONVEX_TO_N8N_SECRET")],
  ["llHmacToConvex01", "LendLoop HMAC (n8n to Convex)", required("N8N_TO_CONVEX_SECRET")],
].map(([id, name, hmacSecret]) => ({ id, name, type: "crypto", data: { hmacSecret } }));

const source = process.env.WORKFLOW_DIR ?? fileURLToPath(new URL("../workflows", import.meta.url));

// N8N_BIN lets this run against an npm-installed n8n instead of the image.
function n8n(...args) {
  const bin = process.env.N8N_BIN;
  execFileSync(bin ? process.execPath : "n8n", bin ? [bin, ...args] : args, { stdio: "inherit" });
}

const temp = mkdtempSync(join(tmpdir(), "lendloop-"));
try {
  const credentialFile = join(temp, "credentials.json");
  writeFileSync(credentialFile, JSON.stringify(credentials), { mode: 0o600 });
  n8n("import:credentials", `--input=${credentialFile}`);

  const ids = [];
  for (const file of readdirSync(source).filter((f) => f.endsWith(".json"))) {
    const text = readFileSync(join(source, file), "utf8").replaceAll("__CONVEX_SITE_URL__", siteUrl);
    const target = join(temp, file);
    writeFileSync(target, text);
    n8n("import:workflow", `--input=${target}`);
    ids.push(JSON.parse(text).id);
  }
  // Publish the sub-workflow and error handler before the ones that use them.
  const rank = (id) => ["llSignedConvex01", "llErrorHandler01"].indexOf(id) >>> 0;
  ids.sort((a, b) => rank(a) - rank(b));
  for (const id of ids) n8n("publish:workflow", `--id=${id}`);
  console.log("LendLoop workflows imported and published.");
} finally {
  rmSync(temp, { recursive: true, force: true });
}

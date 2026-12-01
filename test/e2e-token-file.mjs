/**
 * End-to-end test for GITHUB_TOKEN_FILE.
 *
 * mcp-github-token-file reads its GitHub token from the Docker secret
 * /run/secrets/github_token, whose value ends with a line break; the simulated
 * GitHub answers only a request that carries exactly that token without the
 * line break. mcp-github-no-token runs without any token, and the simulation
 * answers it with GitHub's own 401, recorded from GET /user without a token.
 * Exits with code 0 on success, 1 on failure.
 *
 * Required environment variables:
 *   MCP_GITHUB_TOKEN_FILE_URL  the server with GITHUB_TOKEN_FILE
 *   MCP_GITHUB_NO_TOKEN_URL    the server without a token
 */

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { readFileSync } from "node:fs";

// the package.json the server image was built from
const VERSION = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")).version;

const WITH_FILE = process.env.MCP_GITHUB_TOKEN_FILE_URL;
const WITHOUT = process.env.MCP_GITHUB_NO_TOKEN_URL;
if (!WITH_FILE || !WITHOUT) {
  console.error("MCP_GITHUB_TOKEN_FILE_URL and MCP_GITHUB_NO_TOKEN_URL must be set — run via: npm run test:e2e:token-file");
  process.exit(1);
}

let passed = 0;
let failed = 0;

function check(ok, name, detail = "") {
  if (ok) {
    console.log(`PASS  ${name}`);
    passed++;
  } else {
    console.error(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
    failed++;
  }
}

async function health(url) {
  const response = await fetch(new URL("/healthz", url));
  return response.json();
}

async function withClient(url, work) {
  const client = new Client({ name: "mcp-github-e2e-token-file", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(url)));
  try {
    return await work(client);
  } finally {
    await client.close().catch(() => {});
  }
}

function text(result) {
  return result.content?.find((c) => c.type === "text")?.text ?? "";
}

async function main() {
  console.log("=== MCP GitHub — GITHUB_TOKEN_FILE ===");

  const ready = await health(WITH_FILE);
  check(ready.status === "ready" && ready.githubTokenConfigured === true, "token file → /healthz reports ready", JSON.stringify(ready));

  await withClient(WITH_FILE, async (client) => {
    const server = client.getServerVersion();
    check(server?.name === "mcp-github" && server?.version === VERSION, `initialize → the server reports mcp-github ${VERSION} from package.json`, JSON.stringify(server));

    const user = await client.callTool({ name: "github_users_orgs_teams_rest", arguments: { operationId: "users/get-authenticated", parameters: {} } });
    const login = user.isError ? undefined : JSON.parse(text(user)).data?.login;
    check(login === "octocat", "token file → users/get-authenticated reaches GitHub with the token", text(user).slice(0, 200));

    const viewer = await client.callTool({
      name: "github_graphql",
      arguments: { operationName: "ViewerLogin", query: "query ViewerLogin { viewer { login } }", variables: {} }
    });
    const viewerLogin = viewer.isError ? undefined : JSON.parse(text(viewer)).data?.viewer?.login;
    check(viewerLogin === "octocat", "token file → GraphQL viewer reaches GitHub with the token", text(viewer).slice(0, 200));
  });

  const degraded = await health(WITHOUT);
  check(degraded.status === "degraded" && degraded.githubTokenConfigured === false, "no token → /healthz reports degraded", JSON.stringify(degraded));

  await withClient(WITHOUT, async (client) => {
    const user = await client.callTool({ name: "github_users_orgs_teams_rest", arguments: { operationId: "users/get-authenticated", parameters: {} } });
    check(
      user.isError === true && /authentication or permission error \(401\)/.test(text(user)),
      "no token → users/get-authenticated gets GitHub's 401",
      text(user).slice(0, 200)
    );
  });

  console.log(`\n==> ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error("Fatal:", e.message ?? String(e));
  process.exit(1);
});

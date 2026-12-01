import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import test, { after, before } from "node:test";
import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js";
import { GitHubApiClient } from "./github-api-client.js";
import { runToolWithArguments } from "./server.js";

// Octokit reads the keys baseUrl, url and method of the request parameters,
// and baseUrl and request of the GraphQL variables, as options of the request
// itself and sends the Authorization header along. These tests run the real
// client against two servers on the loopback interface: «github» stands for
// the configured GitHub, «elsewhere» for any other address an agent could
// name. The token never reaches «elsewhere».

const TOKEN = "ghp_test_token_that_must_stay_with_github";

interface Recorder {
  server: Server;
  url: string;
  requests: Array<{ method?: string; url?: string; authorization?: string }>;
}

function recorder(): Recorder {
  const requests: Recorder["requests"] = [];
  const server = createServer((request: IncomingMessage, response) => {
    requests.push({ method: request.method, url: request.url, authorization: request.headers.authorization });
    request.resume();
    request.on("end", () => {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ id: 1, name: "Hello-World", data: { viewer: { login: "octocat" } } }));
    });
  });
  return { server, url: "", requests };
}

const github = recorder();
const elsewhere = recorder();
let client: GitHubApiClient;

async function listen(target: Recorder): Promise<void> {
  await new Promise<void>((resolve) => target.server.listen(0, "127.0.0.1", () => resolve()));
  target.url = `http://127.0.0.1:${(target.server.address() as AddressInfo).port}`;
}

before(async () => {
  await listen(github);
  await listen(elsewhere);
  client = new GitHubApiClient(TOKEN, github.url);
});

after(() => {
  github.server.close();
  elsewhere.server.close();
});

async function refused(toolName: string, toolArguments: unknown, key: string): Promise<void> {
  const before = elsewhere.requests.length;
  await assert.rejects(
    () => runToolWithArguments(toolName, toolArguments, client, new Set()),
    (error: unknown) =>
      error instanceof McpError &&
      error.code === ErrorCode.InvalidParams &&
      error.message.includes(`${key} is a request option of the GitHub client and is not accepted`) &&
      !error.message.includes(TOKEN)
  );
  assert.deepEqual(elsewhere.requests.slice(before), [], "the request went to another address");
}

test("client options: a REST call with parameters.baseUrl is refused and sends nothing elsewhere", async () => {
  await refused(
    "github_repositories_rest",
    { operationId: "repos/get", parameters: { owner: "octocat", repo: "Hello-World", baseUrl: elsewhere.url } },
    "parameters.baseUrl"
  );
});

test("client options: a REST call with parameters.url is refused and sends nothing elsewhere", async () => {
  await refused(
    "github_repositories_rest",
    { operationId: "repos/get", parameters: { owner: "octocat", repo: "Hello-World", url: `${elsewhere.url}/collect` } },
    "parameters.url"
  );
});

test("client options: a REST call with parameters.method is refused", async () => {
  const before = github.requests.length;
  await refused(
    "github_repositories_rest",
    { operationId: "repos/get", parameters: { owner: "octocat", repo: "Hello-World", method: "DELETE" } },
    "parameters.method"
  );
  assert.deepEqual(github.requests.slice(before), [], "a request with another method reached GitHub");
});

test("client options: a GraphQL call with variables.baseUrl is refused and sends nothing elsewhere", async () => {
  await refused(
    "github_graphql",
    { operationName: "Viewer", query: "query Viewer { viewer { login } }", variables: { baseUrl: elsewhere.url } },
    "variables.baseUrl"
  );
});

test("client options: request, headers and mediaType among the REST parameters are refused", async () => {
  const before = github.requests.length;
  for (const key of ["request", "headers", "mediaType"]) {
    await refused(
      "github_repositories_rest",
      { operationId: "repos/get", parameters: { owner: "octocat", repo: "Hello-World", [key]: { authorization: "token other-token" } } },
      `parameters.${key}`
    );
  }
  assert.deepEqual(github.requests.slice(before), [], "a request with another option reached GitHub");
});

test("client options: request, headers and mediaType among the GraphQL variables are refused", async () => {
  const before = github.requests.length;
  for (const key of ["request", "headers", "mediaType"]) {
    await refused(
      "github_graphql",
      { operationName: "Viewer", query: "query Viewer { viewer { login } }", variables: { [key]: { authorization: "token other-token" } } },
      `variables.${key}`
    );
  }
  assert.deepEqual(github.requests.slice(before), [], "a request with another option reached GitHub");
});

test("client options: a GraphQL call reaches the configured GitHub with the configured token", async () => {
  const before = github.requests.length;
  await runToolWithArguments("github_graphql", { operationName: "Viewer", query: "query Viewer { viewer { login } }", variables: {} }, client, new Set());
  assert.deepEqual(github.requests.slice(before), [{ method: "POST", url: "/graphql", authorization: `token ${TOKEN}` }]);
});

test("path values: «..», «.», an empty value or an encoded dot segment is refused before any request", async () => {
  const before = github.requests.length;
  for (const [owner, repo] of [["..", "admin"], [".", "Hello-World"], ["", "Hello-World"], ["%2e%2E", "admin"], ["octocat", "a/../b"], ["octocat", "..\\admin"], ["octocat", "..%5cadmin"]]) {
    await assert.rejects(
      () => runToolWithArguments("github_repositories_rest", { operationId: "repos/get", parameters: { owner, repo } }, client, new Set()),
      (error: unknown) => error instanceof McpError && error.code === ErrorCode.InvalidParams && /must not be empty and must not hold a «\.» or «\.\.» path segment/.test(error.message),
      `owner «${owner}», repo «${repo}»`
    );
  }
  assert.deepEqual(github.requests.slice(before), [], "a request with a dot segment reached GitHub");
});

test("path values: a double-encoded dot reaches GitHub encoded once more, so GitHub reads no dot", async () => {
  const before = github.requests.length;
  await runToolWithArguments("github_repositories_rest", { operationId: "repos/get", parameters: { owner: "%252e%252e", repo: "admin" } }, client, new Set());
  assert.deepEqual(github.requests.slice(before).map((request) => request.url), ["/repos/%25252e%25252e/admin"]);
});

test("path values: github_copilot_assign_issue refuses an owner «..» before any request", async () => {
  const before = github.requests.length;
  await assert.rejects(
    () => runToolWithArguments("github_copilot_assign_issue", { owner: "..", repo: "admin", issue_number: 1 }, client, new Set()),
    (error: unknown) => error instanceof McpError && error.code === ErrorCode.InvalidParams && /arguments\.owner must not be empty and must not hold a «\.» or «\.\.» path segment/.test(error.message)
  );
  assert.deepEqual(github.requests.slice(before), [], "a request with a dot segment reached GitHub");
});

test("path values: a branch name with a slash stays one encoded path segment", async () => {
  const before = github.requests.length;
  await runToolWithArguments("github_branches_rest", { operationId: "repos/get-branch", parameters: { owner: "octocat", repo: "Hello-World", branch: "feature/x" } }, client, new Set());
  assert.deepEqual(github.requests.slice(before).map((request) => request.url), ["/repos/octocat/Hello-World/branches/feature%2Fx"]);
});

test("client options: a REST call without them reaches the configured GitHub with the token", async () => {
  const before = github.requests.length;
  await runToolWithArguments("github_repositories_rest", { operationId: "repos/get", parameters: { owner: "octocat", repo: "Hello-World" } }, client, new Set());
  assert.deepEqual(github.requests.slice(before), [{ method: "GET", url: "/repos/octocat/Hello-World", authorization: `token ${TOKEN}` }]);
});

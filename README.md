# MCP GitHub

Use GitHub from a sandbox while its access token stays on the server.

MCP GitHub lets agents read repositories, manage issues and pull requests, run GraphQL operations and assign Copilot to an issue. REST operations are grouped into tool families with argument validation and bounded pagination. The administrator controls the GitHub token, API address and available tools in one service outside the sandbox.

[Usage](#usage) · [Administration](#administration) · [Development](#development) · [Architecture](ARCHITECTURE.md) · [Features](FEATURES.md) · [Tests](TESTS.md)

## Usage

### Connection

| Variable | Required | Description |
|---|---|---|
| `MCP_GITHUB_URL` | yes | URL where the sandbox MCP client reaches this server (for example `http://mcp-github:4000`) |
| `MCP_AUTH_TOKEN` | no | Shared secret to present in MCP requests when the server requires authentication |

The deployment supplies these variables in the sandbox user's environment. [SKILL.md](SKILL.md) provides agent instructions and local OpenClaw installation steps; the image carries the same file at `/app/skills/mcp-github/SKILL.md`.

MCP HTTP requests need an `Accept` header that allows both `application/json` and `text/event-stream`. Send the shared MCP token in `Authorization: Bearer <token>` when the server requires it.

### Tools

#### Discovery

- `github_rest_list_operations`: lists allowlisted GitHub OpenAPI operation IDs and their mapped family.

#### REST tool families

All GitHub REST operations from `@octokit/openapi` are mapped into one of these families:

- `github_repositories_rest`
- `github_branches_rest`
- `github_commits_rest`
- `github_git_data_rest`
- `github_pull_requests_rest`
- `github_issues_rest`
- `github_labels_milestones_rest`
- `github_releases_tags_rest`
- `github_actions_workflows_rest`
- `github_checks_status_rest`
- `github_discussions_projects_rest`
- `github_users_orgs_teams_rest`
- `github_search_rest`
- `github_notifications_reactions_rest`
- `github_webhooks_deployments_rest`
- `github_codespaces_rest`
- `github_rest_misc`

Each REST family tool takes:

- `operationId` (required, must belong to that family)
- `parameters` (validated object; pagination bounded)

#### GraphQL

- `github_graphql`: validated GraphQL operation execution (`operationName`, `query`, optional `variables`) for gaps where GraphQL is needed.

#### Copilot cloud agent

- `github_copilot_assign_issue`: assign GitHub Copilot cloud agent to an existing issue. Copilot researches the issue, creates an implementation plan, and opens a pull request. Accepts optional `agent_assignment` for `target_repo`, `base_branch`, `custom_instructions`, `custom_agent`, and `model`. Requires a Copilot plan with cloud agent enabled (public preview).

### Arguments

#### `github_rest_list_operations`

```json
{ "family": "github_pull_requests_rest", "limit": 50, "offset": 0 }
```

#### Any `*_rest` family tool

```json
{
  "operationId": "pulls/list",
  "parameters": {
    "owner": "mwaeckerlin",
    "repo": "mcp-github",
    "state": "open",
    "per_page": 30
  }
}
```

#### `github_graphql`

```json
{
  "operationName": "Viewer",
  "query": "query Viewer { viewer { login } }",
  "variables": {}
}
```

### Readiness

- Call `GET /healthz`.
- If `status` is `degraded`, continue in read-only mode: only public read calls are expected to work.

### Operation discovery

Call tool `github_rest_list_operations` with:

```json
{
  "family": "github_issues_rest",
  "limit": 100,
  "offset": 0
}
```

Choose the operation ID from `operations[]`. For issue creation, use `issues/create`. Each entry includes `method`, `path` and the path or query names in `parameterNames`. Request-body fields, such as an issue's title and body, come from the corresponding GitHub REST endpoint documentation.

### Parameter sources

For each REST call, parameters are discovered and validated using this chain:

1. `github_rest_list_operations` gives the exact `operationId` plus `method`, `path`, and `parameterNames`.
2. `parameterNames` comes from the operation's path and query parameters in `@octokit/openapi`; it does not list request-body fields.
3. Pass the path, query and request-body fields under `parameters` in the matching `*_rest` family tool.
4. The server enforces family allowlisting (`operationId` must belong to that tool family).

Practical guidance:

- Start with `github_rest_list_operations` and filter by family.
- Pick the target operation (`issues/create`, `issues/create-comment`, `pulls/create`, and so on).
- Use the returned `parameterNames` as your parameter checklist.
- If unsure about optional vs required fields for that operation, verify against the GitHub REST endpoint docs for the same operation ID and path.

### Issue creation

To create a new issue in `mwaeckerlin/mcp-github`, call tool `github_issues_rest`:

```json
{
  "operationId": "issues/create",
  "parameters": {
    "owner": "mwaeckerlin",
    "repo": "mcp-github",
    "title": "Example issue via MCP",
    "body": "Created through mcp-github using github_issues_rest.",
    "labels": ["bug"]
  }
}
```

Expected behavior:

- Success returns JSON containing GitHub API response data for the created issue.
- GitHub authentication or permission failures with status 401 or 403 return `GitHub authentication or permission error (<status>)`.
- If operation/family mismatch occurs, you get an allowlist validation error.

### Verification

Call tool `github_issues_rest`:

```json
{
  "operationId": "issues/list-for-repo",
  "parameters": {
    "owner": "mwaeckerlin",
    "repo": "mcp-github",
    "state": "open",
    "per_page": 30
  }
}
```

### Recipes

#### Account

Tool: `github_users_orgs_teams_rest`

```json
{
  "operationId": "users/get-authenticated",
  "parameters": {}
}
```

#### Issue comment

Tool: `github_issues_rest`

```json
{
  "operationId": "issues/create-comment",
  "parameters": {
    "owner": "mwaeckerlin",
    "repo": "mcp-github",
    "issue_number": 1,
    "body": "Comment added via MCP"
  }
}
```

#### Pull request

Tool: `github_pull_requests_rest`

```json
{
  "operationId": "pulls/create",
  "parameters": {
    "owner": "mwaeckerlin",
    "repo": "mcp-github",
    "title": "Example PR via MCP",
    "head": "feature-branch",
    "base": "master",
    "body": "Created through mcp-github"
  }
}
```

### Copilot cloud agent

Use the dedicated `github_copilot_assign_issue` tool to assign GitHub Copilot cloud agent to an existing issue. Copilot will research the issue, create an implementation plan, make code changes on a branch, and open a pull request.

Requires a paid Copilot plan with cloud agent enabled in the repository. Issue assignment through the API is in public preview; [GitHub's API guide](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/cloud-agent/use-cloud-agent-via-the-api) describes availability and the supported assignment fields.

Copilot's REST assignee name is `copilot-swe-agent[bot]`, including the `[bot]` suffix. The `github_copilot_assign_issue` tool supplies that name and an `agent_assignment` object with `target_repo`; its other assignment settings are optional.

Minimal call:

```json
{
  "owner": "octo-org",
  "repo": "octo-repo",
  "issue_number": 42
}
```

With optional configuration:

```json
{
  "owner": "octo-org",
  "repo": "octo-repo",
  "issue_number": 42,
  "agent_assignment": {
    "base_branch": "main",
    "custom_instructions": "Add unit tests only. Do not modify existing logic."
  }
}
```

### Operating rules

- Always choose a scoped family tool; do not try to emulate arbitrary HTTP.
- Use `github_rest_list_operations` to discover valid operation IDs.
- Keep pagination bounded and intentional.
- Do not put secrets into tool arguments.
- Prefer REST operation IDs first; use GraphQL only when needed.

## Administration

### Access model

The GitHub token stays on the server:

1. The sandboxed client calls this MCP server.
2. This MCP server (running outside the sandbox) uses the server-side token from `GITHUB_TOKEN` or from the file `GITHUB_TOKEN_FILE` names.
3. Calls are limited to validated MCP tools and validated arguments. The REST tools accept only the operations of their family; `github_graphql` accepts any query or mutation the token permits, so the scopes of the token are the limit there.


- no GitHub token in sandbox/client
- no arbitrary GitHub URL passthrough
- no freeform HTTP proxy tool
- schema-validated tool arguments
- bounded pagination (`per_page`, `first`, `last`, `limit`, `pageSize` are clamped to `1..100`)
- safe error shaping with token redaction

#### Dependency audit

`npm run test:audit` fails on every finding of `npm audit`. A fixed version enters `package-lock.json` once it is two weeks old.

### Configuration

> Production rule: keep the token, `GITHUB_TOKEN` or the file `GITHUB_TOKEN_FILE` names, server-side only.

#### Server configuration

| Variable | Required | Description |
|---|---|---|
| `GITHUB_TOKEN` | no | GitHub token used by the server (never passed to sandbox); if neither it nor `GITHUB_TOKEN_FILE` is set, server starts in degraded mode: public read calls can work, while private and write operations fail |
| `GITHUB_TOKEN_FILE` | no | Path of a file that holds the GitHub token, typically a Docker secret such as `/run/secrets/github_token` (default empty: off); the server removes the spaces and line breaks around the token; a missing, unreadable or empty file, or a line break or another control character inside the token, prevents the server from starting, with a message that names the variable and the path; `GITHUB_TOKEN` and `GITHUB_TOKEN_FILE` together prevent the server from starting |
| `MCP_AUTH_TOKEN` | no | Shared secret token for MCP endpoint authentication; if set, all MCP requests must supply this token via `Authorization: Bearer <token>` header or `?token=<token>` query parameter; `/healthz` is exempt |
| `MCP_AUTH_TOKEN_FILE` | no | Path of a file that holds `MCP_AUTH_TOKEN`, typically a Docker secret such as `/run/secrets/mcp_auth_token` (default empty: off); the same rules as `GITHUB_TOKEN_FILE`; `MCP_AUTH_TOKEN` and `MCP_AUTH_TOKEN_FILE` together prevent the server from starting |
| `GITHUB_API_URL` | no | Base URL of the GitHub API for REST and GraphQL (default `https://api.github.com`); set it for a GitHub Enterprise Server, for example `https://github.example.com/api/v3`; an address without `http://` or `https://` prevents the server from starting, with an error; an `http://` address sends the token unencrypted and belongs on a closed network only, like the test stack |
| `MCP_GITHUB_HOST` | no | Bind host (default `0.0.0.0`) |
| `MCP_GITHUB_PORT` | no | Bind port (default `4000`) |
| `DISABLE_TOOLS` | no | Comma-separated MCP tool names to disable |

These are server-container variables. The sample Compose file forwards the GitHub API URL and token variables from its environment. To customize the listen host, port or disabled tools, add the corresponding variable to the service's `environment` section; adjust the published container port if its listen port changes.

#### Docker secrets

A token in the environment shows in `docker inspect` and in the environment of every process of the container. A Docker secret keeps it in a file under `/run/secrets`, which `GITHUB_TOKEN_FILE` names:

```yaml
services:
  mcp-github:
    image: mwaeckerlin/mcp-github
    secrets:
      - github_token
    environment:
      GITHUB_TOKEN_FILE: /run/secrets/github_token

secrets:
  github_token:
    external: true
```

`docker secret create github_token -` reads the token from standard input in a Swarm, so it never stands on a command line; a compose file outside a Swarm names the file instead of `external: true`. Set either `GITHUB_TOKEN` or `GITHUB_TOKEN_FILE`: with both the server refuses to start, because nothing tells which of the two tokens is meant.

#### Ports

The server listens on port `4000`. [docker-compose.yml](docker-compose.yml) publishes it on every address of the host, IPv4 and IPv6, as long as `BIND_ADDRESS` is unset or empty. `BIND_ADDRESS` limits it to one address of the host: `127.0.0.1` serves the local machine alone, an IPv6 address stands in brackets, such as `[::1]`. `0.0.0.0` publishes on every IPv4 address and on no IPv6 address. Where the sandbox reaches the server over a Docker network, publish no port at all.

#### MCP authentication

When `MCP_AUTH_TOKEN` is set on the server, or `MCP_AUTH_TOKEN_FILE` names a Docker secret that holds it, the sandbox must present the same token in every MCP request. The `/healthz` endpoint stays open for readiness checks. If neither variable is set, the server accepts every MCP request; use `BIND_ADDRESS=127.0.0.1` to restrict the sample stack to the local host in that case.

On the server, set the shared secret:

```bash
export MCP_AUTH_TOKEN=$(openssl rand -hex 32)
```

On the client, pass the token in the HTTP header (recommended):

```http
Authorization: Bearer <token>
```

Or via query parameter (alternative):

```text
http://mcp-github:4000/?token=<token>
```

Handle the token like a password:

- Generate tokens with a cryptographically secure random source (e.g., `openssl rand -hex 32`).
- Rotate tokens periodically and whenever they may have been exposed.
- Never commit tokens to source control.
- Keep the token length ≥ 32 characters to resist brute-force attempts.
- Without either MCP authentication variable set, the server accepts all requests.

#### Health

- `GET /healthz` always returns HTTP `200` while the process is running (authentication is not required for this endpoint).
- With token configured: `{ "ok": true, "status": "ready", "githubTokenConfigured": true }`
- Without token: `{ "ok": true, "status": "degraded", "githubTokenConfigured": false, "message": "GitHub token is not configured, GitHub service is limited" }`
- In degraded mode, `github_rest_list_operations` still works and is filtered to read-only (`GET`/`HEAD`) operations; public read calls can work, while write/private operations fail.
- The image carries a `HEALTHCHECK` that asks `/healthz` and prints its answer; it runs `/usr/bin/node` directly, because the image has no shell, and asks the host and port the server listens on, `MCP_GITHUB_HOST` and `MCP_GITHUB_PORT` read as the server reads them, the loopback address for `0.0.0.0` or `::`. The container is healthy in both modes, so a compose file or a Swarm stack needs no healthcheck of its own.

#### Separation rules

- **Server configuration** controls auth and exposed tools.
- **Client configuration** only tells the sandbox where MCP lives.
- **Tool-call parameters** are per-invocation validated `arguments` and cannot override server auth/config.

### GitHub permissions

#### Read permissions

Create a fine-grained Personal Access Token at <https://github.com/settings/tokens?type=beta>; the [GitHub fine-grained PAT permission reference](https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens) lists every permission.

A fine-grained token can read public repositories and public organizations. For `users/get-authenticated`, GitHub requires no additional token permissions; see [Get the authenticated user](https://docs.github.com/en/rest/users/users#get-the-authenticated-user--fine-grained-access-tokens).

[Listing codespaces](https://docs.github.com/en/rest/codespaces/codespaces#list-codespaces-for-the-authenticated-user) uses the repository permission "Codespaces" (read). The account permission "Codespaces user secrets" controls secrets and is a separate permission. A classic PAT uses the `codespace` scope for codespaces and needs no scope for reading public data.

GitHub answers HTTP 401 to an invalid or expired token, also on endpoints that need no token at all.

#### Write permissions

These permissions apply when the agent performs write actions in public repositories (branch, commit/push, issues, PRs) through this MCP server.

##### Fine-grained PAT

Repository access:

- Target repository (or "All repositories") where writes should happen

Repository permissions:

- `Contents: Read and write` (checkout via API, create branch, commit, push)
- `Issues: Read and write` (create/update issue)
- `Pull requests: Read and write` (create/update PR)

Optional (only if needed):

- `Workflows: Read and write` (required when commits modify `.github/workflows/*`)

##### Classic PAT

Minimum for public repositories:

- `public_repo`

Optional (only if needed):
- `workflow` (required when pushing/modifying `.github/workflows/*`)

Notes:

- For pure checkout of a public repository, no token is required.
- Write operations still require normal GitHub repository access (for example collaborator/team rights).

### Deployment

The administrator configures the server variables before starting the sample stack from a checkout. It requires Docker Compose and npm:

```bash
npm start
```

`npm start` builds the image and runs the service in the foreground. `npm run start:daemon` starts it in the background; `npm stop` stops the stack. The port and access rules are described above.

### Troubleshooting

| Symptom | Cause | Action |
|---|---|---|
| `/healthz` reports `degraded` with `githubTokenConfigured: false` | No GitHub token is configured | Set server-side `GITHUB_TOKEN` or `GITHUB_TOKEN_FILE` for authenticated operations. Public read-only REST calls can still work. |
| `GITHUB_TOKEN and GITHUB_TOKEN_FILE are both set` | Both ways of giving the token are configured | Remove one of them |
| `MCP_AUTH_TOKEN and MCP_AUTH_TOKEN_FILE are both set` | Both ways of giving the MCP token are configured | Remove one of them |
| `GITHUB_TOKEN_FILE names <path>, which cannot be read: …` | The file does not exist, is a directory, or the server's user may not read it | Mount the secret at that path, or correct `GITHUB_TOKEN_FILE` |
| `GITHUB_TOKEN_FILE names <path>, which is empty` | The secret holds no token | Recreate the secret with the token |
| `GITHUB_TOKEN_FILE names <path>, which holds a line break inside the token`, `GITHUB_TOKEN holds a control character inside the token` | The token has a line break or another control character inside, often two tokens or a text pasted into the secret | Recreate the secret, or set the variable, with the token alone |
| `operationId ... is not allowlisted for tool ...` | Wrong tool family | Query `github_rest_list_operations` and use matching family |
| `parameters.baseUrl is a request option of the GitHub client and is not accepted` | A call names `baseUrl`, `url`, `method`, `request`, `headers` or `mediaType` among its parameters, or `baseUrl`, `request`, `headers` or `mediaType` among its GraphQL variables | Leave them out: the server calls the GitHub API of `GITHUB_API_URL` with the method of the operation and its own headers |
| `parameters.owner must not be empty and must not hold a «.» or «..» path segment` | A path value is empty or holds `.` or `..` | Give the real name of the owner, repository, branch or file |
| `GitHub authentication or permission error (401/403)` | Invalid token or insufficient scopes | Rotate token or add required scopes |
| `GitHub resource not found or not accessible` | Missing permission or wrong resource | Validate owner/repo/resource access |
| `Tool disabled by DISABLE_TOOLS` | Tool explicitly disabled | Remove from `DISABLE_TOOLS` or call different tool |
| `GitHub API error (422)` with assignees | GitHub rejected the assignee | Check its login and repository access. For Copilot, use `github_copilot_assign_issue`. |

## Development

```bash
npm install
npm run build:ts   # compiles TypeScript to dist/
npm run build      # builds the Docker image
npm start
```

### Local server

```bash
npm run dev
```

### Tests

```bash
npm test
```

`npm test` runs the groups of [TESTS.md](TESTS.md) in one regression run: the feature register check, the compose contract (every published port lies on every address of the host unless `BIND_ADDRESS` names one), the unit tests, the dependency audit, the image contract and the three end-to-end suites in `test/`; a failed group does not stop the others, an interrupted run resumes where it was cut off, `npm test -- --from <ID> --to <ID>` runs a range, and the pipeline runs the same command. The main suite (`test/docker-compose.yml`) sends every tool call through the server to `test/fake-github`, a simulated GitHub API that answers with responses recorded from the public GitHub API and rejects requests without the simulated token; `test/fake-github/record-fixtures.py` records them again, without a token. Its networks are internal: no container of the stack reaches the internet, so no test touches the real GitHub or needs a real token. The second suite (`test/docker-compose.auth.yml`) covers `MCP_AUTH_TOKEN` and the degraded mode without a GitHub token. The third (`test/docker-compose.token-file.yml`, values in `test/token-file.env`) gives one server its token as a Docker secret through `GITHUB_TOKEN_FILE` and runs a second one without any token, which gets GitHub's own 401; the image contract checks that a missing or empty token file, a directory, a token file whose token holds a line break and a token in both variables, and the same for `MCP_AUTH_TOKEN_FILE`, prevent the server from starting; an unreadable file is checked by the unit tests. `npm run deploy` pushes the image; the image is built, tested and published for `linux/amd64` and `linux/arm64` by the reusable workflow of [mwaeckerlin/scratch](https://github.com/mwaeckerlin/scratch#publishing-on-docker-hub).

## Internals

The server follows the standalone gateway and validation model of `mwaeckerlin/openclaw-mcp-gateway`. Server configuration, client configuration and tool-call parameters have separate responsibilities.

![MCP GitHub deployment](doc/architecture.svg)

<details>
<summary>PlantUML source</summary>

```plantuml
@startuml architecture
node "Sandbox / Agent" {
  [MCP Client]
}
node "MCP GitHub Server" {
  [mcp-github]
}
node "GitHub API" {
  [api.github.com]
}

[MCP Client] --> [mcp-github] : MCP tool calls
[mcp-github] --> [api.github.com] : validated REST + GraphQL
@enduml
```

</details>

[ARCHITECTURE.md](ARCHITECTURE.md) describes the components, runtime flows, deployment and design decisions.

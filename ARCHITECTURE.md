# Architecture of mwaeckerlin/mcp-github

| Entry | Value |
| --- | --- |
| Reader | Administrators who run the server, developers who change it |
| Subject | The MCP server `mwaeckerlin/mcp-github`, its image and its test stacks |
| Basis | [FEATURES.md](FEATURES.md), [TESTS.md](TESTS.md), [README.md](README.md), `Dockerfile`, `src/`, `test/` |
| Date | 2026-11-02 |

The structure follows [arc42](https://arc42.org/). Every external product is named by its function and mapped to its supplier in section 12.2.

## 1. Introduction and Goals

### 1.1 Requirements Overview

The server gives a sandboxed agent validated access to the [code hosting service](#code-hosting-service) over [MCP](#mcp), while the token of the code hosting service stays on the server. The user story:

1. The administrator sets `GITHUB_TOKEN`, or `GITHUB_TOKEN_FILE` for a token in a Docker secret, and `MCP_AUTH_TOKEN` where other clients can reach the server (F1, F9, F18).
2. The agent lists the operations of a tool family with `github_rest_list_operations` (F2, F3).
3. It calls the family tool with an `operationId` of that family; the server checks the arguments, clamps the page sizes and calls the REST API (F2, F6).
4. Where REST does not cover a question it runs a named GraphQL query (F4); it can assign the [coding assistant](#coding-assistant) to an issue (F5).
5. An error comes back as a plain message; the configured token and every value with a GitHub token prefix in it are replaced by `[redacted-token]` (F7).

![mcp-github user story](mcp-github-user-story.svg)

<details>
<summary>PlantUML source</summary>

```plantuml
@startuml mcp-github-user-story
hide empty description
state "Server started" as started
state "Degraded" as degraded
state "Operations listed" as listed
state "Call validated" as validated
state "Answer" as answer
state "Refused" as refused
state "Start refused" as stopped
[*] --> started : GITHUB_TOKEN or\nGITHUB_TOKEN_FILE set
[*] --> degraded : no token
[*] --> stopped : both set, the token file missing,\nunreadable or empty, or a control\ncharacter inside the token
stopped --> [*]
degraded --> listed : reading operations only
started --> listed : github_rest_list_operations
listed --> validated : family tool, operationId
validated --> answer : REST or GraphQL
validated --> refused : other family, invalid argument,\ndisabled tool
answer --> [*]
refused --> [*]
@enduml
```

</details>

### 1.2 Quality Goals

| # | Goal | Measured by |
| --- | --- | --- |
| 1 | The agent never holds the token of the [code hosting service](#code-hosting-service) | the client of the end-to-end stack has no token and reaches the server over its own network (F1) |
| 2 | Only operations of the chosen family run | a family tool refuses an `operationId` of another family (F2) |
| 3 | No token appears in an answer | every token prefix is redacted (F7) |
| 4 | No test reaches the real service | the test stacks run on internal networks against a simulation with recorded answers |

### 1.3 Stakeholders

| Who | Expects |
| --- | --- |
| Administrator | one token on one server, tools he can switch off |
| Agent in a sandbox | tools with schemas, discoverable operations, clear errors |
| Developer | a simulation of the code hosting service, so tests need no real token |

## 2. Architecture Constraints

| Constraint | Consequence |
| --- | --- |
| Images of the family come from `mwaeckerlin/…` | build on `mwaeckerlin/nodejs-build`, runtime on the [headless](#headless) `mwaeckerlin/nodejs` |
| The runtime has no shell | the `HEALTHCHECK` runs `/usr/bin/node /app/dist/healthcheck.js` directly, which reads host and port by the rule of the server |
| The operations come from the published OpenAPI description | the list of operations follows the package `@octokit/openapi` |
| Images are built and published by the [shared workflow](#shared-workflow) | the caller holds no build logic |

## 3. Context and Scope

### 3.1 Business Context

![mcp-github context](mcp-github-context.svg)

<details>
<summary>PlantUML source</summary>

```plantuml
@startuml mcp-github-context
left to right direction
actor "Agent in a sandbox" as agent
actor "Administrator" as admin
node "mcp-github" as server
node "[[#code-hosting-service Code hosting service]]" as hosting
agent --> server : MCP tool calls
admin --> server : GITHUB_TOKEN or GITHUB_TOKEN_FILE,\nMCP_AUTH_TOKEN, DISABLE_TOOLS
server --> hosting : REST, GraphQL with the token
@enduml
```

</details>

| Partner | Exchanged |
| --- | --- |
| Agent | MCP requests over HTTP, with `MCP_AUTH_TOKEN` in the header or the query where set |
| Administrator | the settings in the environment, the token there or in a file such as a Docker secret |
| [Code hosting service](#code-hosting-service) | REST and GraphQL calls with the token from `GITHUB_TOKEN` or `GITHUB_TOKEN_FILE`, at `GITHUB_API_URL` |

### 3.2 Technical Context

| Interface | Protocol | Default |
| --- | --- | --- |
| MCP endpoint | HTTP, streamable transport of [MCP](#mcp) | `MCP_GITHUB_HOST` `0.0.0.0`, `MCP_GITHUB_PORT` 4000 |
| Health | `GET /healthz` without authentication | `ready` or `degraded` |
| Upstream | HTTPS | `GITHUB_API_URL` `https://api.github.com` |

## 4. Solution Strategy

| Goal | Answer |
| --- | --- |
| Token only on the server | the agent calls tools; the server holds the token, from `GITHUB_TOKEN` or from the file `GITHUB_TOKEN_FILE` names, and calls the upstream itself |
| No arbitrary request | every operation of the OpenAPI description belongs to exactly one of 17 tool families; there is no free HTTP tool |
| Bounded answers | `per_page`, `first`, `last`, `limit` and `pageSize` are clamped to 1 to 100, nested and in GraphQL variables |
| No token in an answer | errors are shaped and redacted before they leave the server |

## 5. Building Block View

### 5.1 Whitebox Overall System

![mcp-github building blocks](mcp-github-building-blocks.svg)

<details>
<summary>PlantUML source</summary>

```plantuml
@startuml mcp-github-building-blocks
package "mwaeckerlin" {
  package "mcp-github" {
    component "Server" as server
    component "Tool definitions" as tools
    component "Tool families" as families
    component "Validation" as validation
    component "API client" as client
  }
}
package "Code hosting service" {
  component "[[#code-hosting-service REST and GraphQL API]]" as api
}
server --> tools
tools --> families
server --> validation
server --> client
client --> api
@enduml
```

</details>

| Block | Source | Responsibility |
| --- | --- | --- |
| Server | `server.ts` | HTTP, [MCP](#mcp) transport, `MCP_AUTH_TOKEN` compared in constant time, `/healthz`, dispatch |
| Tool definitions | `tools.ts`, `disabled-tools.ts`, `commands.ts` | the tool list and its schemas, the tools `DISABLE_TOOLS` hides |
| Tool families | `tool-families.ts`, `openapi-operations.ts` | sorts every operation of the OpenAPI description into one family |
| Validation | `validation.ts`, `token-file.ts`, `readonly-rpc-tools.ts`, `skills.ts`, `copilot-tools.ts` | reads the settings and the token file, checks every argument, clamps page sizes, limits GraphQL queries to 20000 characters |
| API client | `github-api-client.ts` | calls REST and GraphQL with the token, turns errors into plain messages, redacts tokens |

## 6. Runtime View

### 6.1 A Family Tool Call

![mcp-github tool call](mcp-github-tool-call.svg)

<details>
<summary>PlantUML source</summary>

```plantuml
@startuml mcp-github-tool-call
actor Agent
participant "Server" as server
participant "Validation" as validation
participant "API client" as client
participant "[[#code-hosting-service Code hosting service]]" as hosting
Agent -> server : tools/call github_issues_rest\noperationId, parameters
server -> server : MCP_AUTH_TOKEN, tool not disabled
server -> validation : family of the operationId, arguments
validation -> server : valid, page size clamped
server -> client : the operation
client -> hosting : REST call with the token
hosting -> client : answer or error
client -> server : answer, or plain message without token
server -> Agent : tool result
@enduml
```

</details>

### 6.2 Degraded Mode

Without `GITHUB_TOKEN` and `GITHUB_TOKEN_FILE` the server starts, `/healthz` reports `degraded`, and `github_rest_list_operations` offers the `GET` and `HEAD` operations only; public reading calls work, private and writing calls fail with a message that names the missing token.

## 7. Deployment View

### 7.1 Stacks

| File | Use |
| --- | --- |
| `docker-compose.yml` | one server, published on port 4000 of every address of the host, or of `BIND_ADDRESS` where it names one |
| `test/docker-compose.yml` | the server against `test/fake-github`, the simulation with recorded answers, and a test client, on internal networks |
| `test/docker-compose.auth.yml` | the server with `MCP_AUTH_TOKEN` and without `GITHUB_TOKEN`, and a test client |
| `test/docker-compose.token-file.yml` | a server with its token in a Docker secret, a server without any token, the simulation and a test client |

Where the agent reaches the server over a network of the [container engine](#container-engine), no port is published at all.

### 7.2 Build and Publishing

The [shared workflow](#shared-workflow) builds the image on every push to `master`, and in the hourly check when a parent image or a download changed or the image is a week old, runs `npm test` per architecture, and publishes it for amd64 and arm64 to the [image registry](#image-registry).

## 8. Cross-cutting Concepts

### 8.1 Security

- The token of the [code hosting service](#code-hosting-service) is configured on the server only; the client configuration knows only `MCP_GITHUB_URL` and `MCP_AUTH_TOKEN`.
- When neither `MCP_AUTH_TOKEN` nor `MCP_AUTH_TOKEN_FILE` is configured, the server accepts requests without authentication. The sample stack publishes its port on every address of the host unless `BIND_ADDRESS` names one, so a stack without a token sets `BIND_ADDRESS=127.0.0.1` to keep the server on the local machine.
- A token in `GITHUB_TOKEN` shows in `docker inspect` and in the environment of every process of the container; `GITHUB_TOKEN_FILE` reads it from a file instead, typically a Docker secret under `/run/secrets`. With both set the server refuses to start, and a missing, unreadable or empty file, or a line break or another control character inside the token, prevents the server from starting as well, so a broken secret never leaves the server running without its token, and Node never quotes the token in a refused header.
- The GitHub client reads `baseUrl`, `url`, `method`, `request`, `headers` and `mediaType` among the request parameters, and `baseUrl`, `request`, `headers` and `mediaType` among the GraphQL variables, as options of the request: they would send the token to another address or set the headers of the request, the `Authorization` header included. The server refuses them, and a path value with a `.` or `..` segment, also in `github_copilot_assign_issue`, before any request. REST and GraphQL calls take the token from the authentication hook of the same client, which sets the `Authorization` header after the options of the call.
- `github_graphql` accepts any query or mutation; the scopes of the token decide what it can read and change.
- `MCP_AUTH_TOKEN` comes from the environment or, through `MCP_AUTH_TOKEN_FILE`, from a Docker secret; the server compares the SHA-256 digests of the presented and the configured token in constant time.
- An `http://` address in `GITHUB_API_URL` sends the token unencrypted and belongs on a closed network only.

### 8.2 Agent Instructions

`SKILL.md` ships in the image at `/app/skills/mcp-github/SKILL.md`, so an agent platform can load the instructions from the image it runs.

### 8.3 Tests

`npm test` runs the docs contract, the compose contract, the unit tests, the dependency audit, the image contract and the three end-to-end suites; [TESTS.md](TESTS.md) maps every test to its feature.

## 9. Architecture Decisions

| # | Decision | Reason | Cost |
| --- | --- | --- | --- |
| 9.1 | Tool families instead of one free HTTP tool | an agent can only reach operations the server knows | 17 tools and a classification of every operation |
| 9.2 | Operations from the published OpenAPI description | the tool list follows the API without being written by hand | a new release of the description can move operations between families |
| 9.3 | A simulation with recorded answers in the tests | no test needs a real token or reaches the real service | the recordings have to be made again when the API changes |
| 9.4 | Health check without a shell | the image is [headless](#headless) | `src/healthcheck.ts`, which shares the rule for host and port with the server |
| 9.5 | `GITHUB_TOKEN` and `GITHUB_TOKEN_FILE` together prevent the server from starting | no precedence rule decides silently which of two tokens the server uses | an administrator who moves to the secret removes the variable in the same step |

## 10. Quality Requirements

### 10.1 Quality Scenarios

| # | Stimulus | Expected reaction | Test |
| --- | --- | --- | --- |
| 10.1.1 | a request without `MCP_AUTH_TOKEN` where one is set | 401 | `test/e2e-auth.mjs` |
| 10.1.2 | an `operationId` of another family | refused | `REST tool rejects operation from another family` |
| 10.1.3 | an error message that contains a token | the token is redacted | `redactSecrets` |
| 10.1.4 | the image starts without a token and without a network | healthy from its own `HEALTHCHECK` | `healthy_without_token` |
| 10.1.5 | `GITHUB_TOKEN_FILE` names a missing, unreadable or empty file, a directory, or a file whose token holds a line break, or `GITHUB_TOKEN` is set beside it | the start is refused with the variable and the path | `token_file_missing`, `token_file_empty`, `token_file_directory`, `token_file_line_break`, `token_and_token_file`, `loadToken: an unreadable file prevents the server from starting` |
| 10.1.6 | `baseUrl`, `url`, `method` or `request` among the parameters, or a path value `..` | refused before any request | `src/client-options.test.ts` |

## 11. Risks and Technical Debt

### 11.1 Risks

| Risk | Effect | What reduces it |
| --- | --- | --- |
| The token allows more than the agent needs | the agent can act with all of it | a fine-grained token limited to the repositories and permissions the README lists |
| The token query parameter `token` | it can land in the log of a proxy | the `Authorization: Bearer` header, which the README recommends |

### 11.2 Technical Debt

- Tests live in two directories, `test/` for the end-to-end stacks and `tests/` for the contracts.

## 12. Glossary

### 12.1 Terms

| Term | Meaning |
| --- | --- |
| <a id="mcp"></a>MCP | the Model Context Protocol, over which an agent lists and calls tools |
| <a id="headless"></a>Headless | an image without a shell, without busybox and without perl |
| <a id="shared-workflow"></a>Shared workflow | `mwaeckerlin/scratch/.github/workflows/docker-image.yml`, called by `.github/workflows/docker.yml`, running on the [CI service](#ci-service) |

### 12.2 Logical Designations

<table>
<thead><tr><th>Logical designation</th><th>Description</th><th>Company in the UK</th><th>Company in Switzerland</th></tr></thead>
<tbody>
<tr><td><a id="code-hosting-service"></a>Code hosting service</td><td>GitHub, its REST and GraphQL API, or a GitHub Enterprise Server at <code>GITHUB_API_URL</code></td><td colspan="2">GitHub, Inc.</td></tr>
<tr><td><a id="coding-assistant"></a>Coding assistant</td><td>the Copilot cloud agent, assigned to an issue</td><td colspan="2">GitHub, Inc.</td></tr>
<tr><td><a id="container-engine"></a>Container engine</td><td>Docker Engine, which runs the image and the test stacks</td><td colspan="2">Docker, Inc.</td></tr>
<tr><td><a id="image-registry"></a>Image registry</td><td>Docker Hub, where the image is published</td><td colspan="2">Docker, Inc.</td></tr>
<tr><td><a id="ci-service"></a>CI service</td><td>GitHub Actions, which runs the shared workflow</td><td colspan="2">GitHub, Inc.</td></tr>
</tbody>
</table>

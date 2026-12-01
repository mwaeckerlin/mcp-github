- 2026-12-01 **1.1.6**
    - `cross-spawn` 7.1.2 replaces 7.0.6, which carries the critical advisory GHSA-ghv9-86vm-4v8m (command injection on Windows when spawning batch files); `npm audit` reports no vulnerability.

- 2026-12-01 **1.1.5**
    - Image contracts use only container IDs returned by their own successful creation and fail when cleanup fails. Docker errors and nonexecutable programs no longer count as interpreter absence.
    - Image contracts build and check a private checkout tag under a lock, then remove it. Cleanup failures fail a successful check and preserve an earlier failure's status.
    - Health and troubleshooting examples use the actual degraded-mode response and authentication errors, while retaining unauthenticated public REST reads.

- 2026-12-01 **1.1.4**
    - E2E cleanup preserves containers without an owner label, including an unlabelled container listed after this checkout's containers.
    - A failed E2E cleanup stops startup or fails an otherwise successful run. An earlier test failure keeps its exit status.
    - The guide separates agent usage, administration and development, explains HTTP authentication and distinguishes discovered parameters from request-body fields.
    - Copilot instructions and assignee errors describe optional assignment settings and the default object supplied by the dedicated tool.
    - Runner comments describe the lock shared by the runner and its direct npm child. A new push cancels the earlier pipeline for the same branch.

- 2026-12-01 **1.1.3**
    - `GITHUB_TOKEN_FILE` reads the GitHub token from a file, such as a Docker secret, so the token no longer has to be part of the environment of the container; a missing, unreadable or empty file, a line break or another control character inside the token, or a token in both `GITHUB_TOKEN` and `GITHUB_TOKEN_FILE` prevents the server from starting, with a message that names what to correct and never the token
    - A tool call can no longer send the GitHub token to another address or replace it: the keys `baseUrl`, `url`, `method`, `request`, `headers` and `mediaType` among the parameters of a REST call, and `baseUrl`, `request`, `headers` and `mediaType` among GraphQL variables, which the GitHub client read as options of the request, are refused, and so is a path value with a `.` or `..` segment, also in `github_copilot_assign_issue`; GraphQL calls take the token the way REST calls do
    - An error message replaces the configured token wherever it stands, also a token without one of GitHub's prefixes and a token in its URL-encoded form
    - `MCP_AUTH_TOKEN_FILE` reads `MCP_AUTH_TOKEN` from a Docker secret, the `Authorization` header is accepted with the scheme `Bearer` in any case, and the comparison of the token no longer depends on its length
    - The sample stack passes `GITHUB_API_URL`, `MCP_AUTH_TOKEN` and `MCP_AUTH_TOKEN_FILE` to the server
    - The server reports the version of its `package.json` to the MCP clients instead of a fixed `1.0.0`
    - The tests, the documents with their diagrams and every `.env` file stay out of the build context of the image
    - The health check of the image asks the host and port the server listens on, also another port or an IPv6 address, where it asked port 4000 of the IPv4 loopback address
    - One test run of a checkout at a time holds its lock, also while it is paused; the runner and its direct npm child share the lock, so stopping only the runner keeps it locked while that child runs. Each end-to-end stack belongs to its checkout, under a project name and server image of its own, and is removed only when all its containers carry that checkout
    - `npm test` runs every test group although an earlier one failed, resumes an interrupted run, runs a range with `--from` and `--to`, runs again only the groups that have not passed on the current files, and builds each image of a stack once
    - The dependencies carry the fixes for the findings of `npm audit` that were at least two weeks old, among them `@modelcontextprotocol/sdk` 1.32.1, `tsx` 4.23.15, `body-parser` 2.4.0, `hono` 4.13.18 and `@hono/node-server` 2.1.8; `npm test` runs `npm audit`
    - The image is checked every hour and built again only when a parent image or a download changed or the image is a week old, instead of once a week
    - Without a token, the simulated GitHub of the tests answers with the answer GitHub itself gives
    - `BIND_ADDRESS` limits the port that the sample stack publishes to one address of the host, `127.0.0.1` for the local machine alone; without it the port stays on every address, IPv4 and IPv6

- 2026-10-18 **1.1.2**
    - The container turns healthy in Docker Swarm: the image's health check needed a shell, which the image does not carry, so Swarm stopped every task as unhealthy while the server answered; it now runs without one, also without a GitHub token, and the test stacks rely on it
    - The development commands in the README can be copied as they stand, without a `$ ` prompt

- 2026-09-26 **1.1.1**
    - A guessed `MCP_AUTH_TOKEN` can no longer be narrowed down character by character: the server compares the presented token in constant time
    - `GITHUB_API_URL` connects the server to a GitHub Enterprise Server
    - The tests no longer need a GitHub token and never reach the real GitHub: they run against a simulated GitHub API with recorded answers, on networks without internet access, and the pipeline runs all of them
    - The test environment's GitHub token no longer enters the image build
    - The image build keeps the downloaded npm packages between builds and fetches only what is new
    - `MCP_AUTH_TOKEN` and the degraded mode without a GitHub token are covered end to end, and the image is checked to carry the agent instructions
    - The image is published for amd64 and arm64 under one tag, built, tested and published automatically on every change and every week
    - The package is named `@mwaeckerlin/mcp-github`, and the npm scripts follow the family: `npm run build` builds the image, `npm run build:ts` compiles TypeScript

- 2026-07-16 **1.1.0**
    - The shipped image is verified to contain no shell, busybox or perl
    - `github_copilot_assign_issue` assigns the Copilot cloud agent to an issue, with a clear message when GitHub refuses a bot as assignee
    - `MCP_AUTH_TOKEN` protects the MCP endpoint between the sandbox and the server

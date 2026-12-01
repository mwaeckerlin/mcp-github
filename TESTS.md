# Tests

Register of all tests, sorted by the [FEATURES.md](FEATURES.md) number each test covers. `npm test` runs everything, locally and in the pipeline, and no test needs a real GitHub token or reaches the real GitHub. The guard `tests/docs-contract.sh` fails when a feature has no test entry here or a test carries a skip marker.

## Regression run

`npm test` runs `tests/regression.mjs`, which starts the groups below in this order, each as its own npm script; a failed group does not stop the groups after it. No group requires the success of another, because each builds what it uses itself; a second build of the same image within a run finds every layer in the cache.

| Position | ID | Script | Prerequisites | Fixture |
| --- | --- | --- | --- | --- |
| 1 | `docs` | `npm run test:docs` | none | the files of the repository |
| 2 | `compose` | `npm run test:compose` | none | `docker compose config` of `docker-compose.yml` with an empty env file |
| 3 | `unit` | `npm run test:unit` | none | temporary files and local HTTP servers on free ports, removed by each test; two test files at a time |
| 4 | `lock` | `npm run test:lock` | none | a temporary directory with a `package.json` of stand-in groups for the runner, and a fake `docker` first in `PATH` for `tests/e2e.sh`; no stack is started |
| 5 | `audit` | `npm run test:audit` | none | `package-lock.json`; every finding of `npm audit`, also a low one, fails the group |
| 6 | `image` | `npm run test:image` | none | a private build named `mwaeckerlin/mcp-github:check-<checkout hash>`, containers without a network; the tag is removed after checking |
| 7 | `e2e` | `npm run test:e2e` | none | a fresh stack of `test/docker-compose.yml` under the project `mcp-github-main-<hash of the checkout path>`, removed with its volumes before and after |
| 8 | `e2e-auth` | `npm run test:e2e:auth` | none | a fresh stack of `test/docker-compose.auth.yml` under the project `mcp-github-auth-<hash of the checkout path>`, removed with its volumes before and after |
| 9 | `e2e-token-file` | `npm run test:e2e:token-file` | none | a fresh stack of `test/docker-compose.token-file.yml` under the project `mcp-github-token-file-<hash of the checkout path>`, removed with its volumes before and after |

The runner takes an exclusive `flock` on the open file `build/regression.json.lock` and passes it to each direct npm child as descriptor 3. A second run is refused while the runner or that npm process holds the file open, including while the runner is paused or after it was killed. The kernel releases the lock when these descriptors close; neither file age nor a stored process ID decides admission.

The journal `build/regression.json` (or the file `REGRESSION_JOURNAL` names) records the running group before it starts and its result, with the identity of the files it ran on, as soon as it ends. After a crash or an interruption, `npm test` resumes with the interrupted group and keeps every group that passed. A run first takes the groups that never passed or failed last, then the catch-up: the groups that passed on other files than the current ones. A group that passed on the current files does not run again, and `APPROVED` stands once every group has passed on the current files.

- `npm run test:list` lists the groups with position, ID and prerequisites.
- `npm test -- --from <ID or position> --to <ID or position>` runs an inclusive range, such as `npm test -- --from unit --to image`; its results count for the approval as those of a complete run do.
- A single group runs alone with its script, such as `npm run test:e2e:token-file`.
- The three end-to-end groups run `tests/e2e.sh main`, `auth` and `token-file`. The project name and the server image carry the hash of the checkout path, every container carries it as the label `mcp-github.e2e-owner` and the run of the machine queue as `claude.machine-run`, one command of a checkout runs at a time under the `flock` of `build/e2e.lock`, and a stack is changed or removed only after its containers were listed and all carry the owner of this checkout; a listing that fails keeps the stack.
- `npm run test:e2e:token-file` runs in four steps that also run alone: `test:e2e:token-file:start` builds the images and starts the simulated GitHub, `test:e2e:token-file:servers` starts both servers from the image `MCP_GITHUB_IMAGE` names (default `mcp-github-e2e-server:<project>`, the image `start` built) without building, `test:e2e:token-file:client` runs the test client, and `test:e2e:token-file:stop` removes the stack; servers and client run again against the same simulation for another tag of the image.
- `npm run test:image:contract -- <image>` runs the image contract against an image that is already built.

The double check of a feature or a fix switches one line of it off: its tests then fail, with exactly the names listed for it, they pass with the line on, fail again with it off, and pass again on the final files. With every line on, the code is the same for every feature, so one run of each group with everything on judges all of them, and the run on the final files is the second run with each feature on. The image with one feature off is built once and serves both runs with that feature off; the simulated GitHub starts once for all of them.

## Unit

`npm run test:unit` runs `src/*.test.ts` with the Node.js test runner, two test files at a time.

- **F2** `src/tool-families.test.ts` › classifyOperationToFamily, getRestToolFamilies, REST_TOOL_FAMILY_NAMES — every operation belongs to exactly one family, with its keyword rules and the fallback family.
- **F2** `src/openapi-operations.test.ts` › loadRestOperations — more than 500 operations with valid methods, unique ids and paths.
- **F2** `src/tools.test.ts` › TOOL_DEFINITIONS, getOperationFamily, listOperationMappings, getOperationsForFamily — every family tool is defined and maps its operations.
- **F2** `src/server.test.ts` › each REST family tool can execute at least one mapped operation, REST tool rejects operation from another family, REST tool rejects missing or unknown operationId.
- **F2** `src/readonly-rpc-tools.test.ts` › validateReadonlyRpcToolArguments, runReadonlyRpcToolWithArguments — the family tools accept only their own operations.
- **F3** `src/server.test.ts` › github_rest_list_operations: returns bounded pages, lists all operations without filter, offset beyond total returns empty.
- **F3** `src/validation.test.ts` › validateOperationListArguments — defaults, family filter, clamped limit and offset, rejected values.
- **F3** `src/commands.test.ts` › isHttpToolName, validateHttpToolArguments — the discovery tool and its argument limits.
- **F4** `src/skills.test.ts` › validateSkillsToolArguments, runSkillsToolWithArguments — operationName in the query, length limit, clamped variables.
- **F4** `src/validation.test.ts` › validateGraphQlArguments — the same rules on the validation layer.
- **F4** `src/server.test.ts` › github_graphql: rejects when operationName is absent, accepts valid query and clamps variables, rejects missing operationName, rejects query that is too long.
- **F5** `src/copilot-tools.test.ts` › validateCopilotAssignArguments, runCopilotToolWithArguments — required fields, agent_assignment, errors passed on.
- **F5** `src/server.test.ts` › github_copilot_assign_issue: assigns Copilot, rejects missing owner, rejects non-positive issue_number.
- **F6** `src/validation.test.ts` › validateRestCallArguments — clamped `per_page` and nested page sizes, rejected arguments.
- **F6** `src/client-options.test.ts` › client options, path values — the real client against two servers on the loopback interface: `parameters.baseUrl`, `parameters.url`, `parameters.method` and `variables.baseUrl` are refused and no request reaches the second server or carries another method; `request`, `headers` and `mediaType` among the REST parameters and among the GraphQL variables are refused and no request goes out; a GraphQL call reaches the configured server at `/graphql` with the configured token; a path value «..», «.», empty, encoded as `%2e%2E`, with a `..` segment, `..\admin` or `..%5cadmin` is refused before any request, and so is an owner «..» of `github_copilot_assign_issue`; `%252e%252e` reaches GitHub encoded once more, as `%25252e%25252e`; a branch name with a slash reaches GitHub as one encoded segment; a call without them reaches the configured server with the token.
- **F7** `src/github-api-client.test.ts` › normalizeGitHubError, redactSecrets — status messages, the 422 assignee hint, every token prefix redacted, the configured token replaced literally also without a prefix, and in its URL-encoded form.
- **F8** `src/disabled-tools.test.ts` › parseDisabledTools, loadDisabledToolsFromEnv, isToolDisabled, getToolDefinitions — parsing, exact matching, hidden tools.
- **F8** `src/server.test.ts` › disabled tool returns McpError, disabled copilot tool returns McpError.
- **F9** `src/server.test.ts` › loadServerConfigFromEnv: loads, trims and ignores an empty MCP_AUTH_TOKEN; sameToken: accepts the configured token, rejects a different, shorter, longer or missing one; bearerToken: the scheme Bearer in any case, no token for another scheme or no header.
- **F9** `src/validation.test.ts` › loadServerConfigFromEnv: takes MCP_AUTH_TOKEN from the file MCP_AUTH_TOKEN_FILE names, and refuses MCP_AUTH_TOKEN and MCP_AUTH_TOKEN_FILE together without printing the token.
- **F10** `src/server.test.ts` › without token, listOperationMappings filters to only GET/HEAD operations.
- **F10** `src/commands.test.ts` › loadGatewayConfig: accepts missing or blank GITHUB_TOKEN.
- **F11** `src/server.test.ts` › loadServerConfigFromEnv: defaults host and port, rejects a non-numeric, zero or too large port.
- **F11** `src/commands.test.ts` › loadGatewayConfig: reads the port, defaults, rejects an invalid port.
- **F18** `src/token-file.test.ts` › loadToken, loadServerConfigFromEnv — the token from the file, the line breaks at its end and the spaces around it removed, `GITHUB_TOKEN` alone read and trimmed, an empty `GITHUB_TOKEN_FILE` off; both variables set, a missing file, a directory, an unreadable file, an empty file, and a line break or another control character inside the token, in the file or in `GITHUB_TOKEN`, each refused with the variable in the message, for a file also the path, and without the token.

## Simulated GitHub

`npm run test:e2e` starts `test/fake-github`, the server with `GITHUB_API_URL` pointing at it and a simulated token, and runs `test/e2e.mjs` in a separate container. The simulation answers with responses recorded from the real GitHub API (`test/fake-github/fixtures`) and answers 401 to a request without the simulated token. Both networks of the stack are internal, so no container reaches the internet.

- **F1** `test/e2e.mjs` › network-segregation-proof — the client reaches the server over its own network and has no token.
- **F2** `test/e2e.mjs` › tools/list, every REST family including codespaces, the search, the rate limit, REST tool rejects an operation of another family and an unknown operation.
- **F3** `test/e2e.mjs` › github_rest_list_operations — paged listing, unknown family refused.
- **F4** `test/e2e.mjs` › github_graphql — the viewer login, operationName missing from the query refused, oversized query refused.
- **F6** `test/e2e.mjs` › path value «..» → refused by the server: owner «..» with repo «admin», which would resolve `/repos/{owner}/{repo}` to `/admin`, is refused with the message that names the dot segment.
- **F7** `test/e2e.mjs` › projects/list-for-org — GitHub's 404 reaches the client.
- **F15** `test/e2e.mjs` › every call above reaches GitHub through `GITHUB_API_URL` with the configured token; without either, the simulation answers 401 and the positive checks fail.
- **F15** `src/validation.test.ts` › loadServerConfigFromEnv: reads GITHUB_API_URL without a trailing slash, throws when GITHUB_API_URL is no http or https address.

## Degraded mode

`npm run test:e2e:auth` starts the server with `MCP_AUTH_TOKEN` and without `GITHUB_TOKEN` and runs `test/e2e-auth.mjs`.

- **F9** `test/e2e-auth.mjs` › no token → 401, wrong token → 401, token cut short → 401, token in the query → 200, token in the header → tools/list answers.
- **F10** `test/e2e-auth.mjs` › /healthz open without token and reports the degraded mode; the listing offers reading operations only.

## Token files

`npm run test:e2e:token-file` starts `test/fake-github`, a server with `GITHUB_TOKEN_FILE` pointing at a Docker secret whose value ends with a line break, and a server without any token, and runs `test/e2e-token-file.mjs`; the values stand in `test/token-file.env`. The stack is removed with its volumes at the end.

- **F18** `test/e2e-token-file.mjs` › token file → /healthz reports ready, token file → users/get-authenticated reaches GitHub with the token, token file → GraphQL viewer reaches GitHub with the token — the simulation accepts only the exact token without the line break.
- **F19** `test/e2e-token-file.mjs` › initialize → the server reports mcp-github with the version of `package.json`, which the test client carries from the same build.
- **F18** `test/e2e-token-file.mjs` › no token → /healthz reports degraded, no token → users/get-authenticated gets GitHub's 401 — the answer GitHub gives to `GET /user` without a token, recorded in `test/fake-github/fixtures/unauthenticated.json` by `test/fake-github/record-fixtures.py`.

## Compose contract

- **F17** `tests/compose-contract.sh` › docker-compose_ports_bind_address, readme_example_ports_bind_address, selftest_fixed_address_detected — every port published in `docker-compose.yml` and in the YAML examples of the README starts with `${BIND_ADDRESS:+${BIND_ADDRESS:-}:}`, and an entry without it or with a fixed default address is detected.
- **F17** `tests/compose-contract.sh` › docker-compose_rendered_every_address, docker-compose_renders_without_warning, docker-compose_rendered_bind_address — `docker compose config` renders without a warning, and it renders every port of `docker-compose.yml` without a host address when `BIND_ADDRESS` is unset or empty, which Docker publishes on every IPv4 and IPv6 address, and with exactly the address that `BIND_ADDRESS` names when it is set.

## Image contract

`npm run test:image` uses `tests/with-image.sh` to build the checkout's Dockerfile under its private tag, run `tests/image-contract.sh` on that tag and remove it. The wrapper holds `build/image-check.lock` throughout. A failed build runs no check; failed removal fails a successful check and preserves an earlier failure's exit status. `npm run build` retains its publication tag.

- **F12** `tests/image-contract.sh` › skill_shipped — `/app/skills/mcp-github/SKILL.md` in the image equals `SKILL.md`.
- **F13** `tests/image-contract.sh` › no sh, no bash, no busybox, no perl — the image is headless.
- **F16** `tests/image-contract.sh` › healthy_without_token — the image started without `GITHUB_TOKEN` and without a network turns healthy from its own `HEALTHCHECK` (regression: the shell form needed `/bin/sh`, which the image does not carry, and Swarm stopped the task as unhealthy).
- **F16** `tests/image-contract.sh` › healthy_on_another_port, healthy_on_an_ipv6_host, healthy_with_a_padded_port_and_host, healthy_with_a_blank_port_and_host: with `MCP_GITHUB_PORT=4100`, with `MCP_GITHUB_HOST=::1` and port 4200, with ` ::1 ` and ` 4300 `, and with both blank, the `HEALTHCHECK` asks where the server listens and the container turns healthy.
- **F16** `src/health.test.ts` › healthUrl: the defaults, a padded or blank port and host, an IPv6, wildcard or named host give the address the server listens on, its loopback address for a wildcard; a port the server refuses is refused.
- **F16** `test/docker-compose.yml`, `test/docker-compose.auth.yml` — the test client waits for the HEALTHCHECK of the image; the compose files set none of their own.
- **F9** `tests/image-contract.sh` › mcp_auth_token_and_token_file, mcp_auth_token_file_missing, mcp_auth_token_file_empty — the image refuses to start when `MCP_AUTH_TOKEN` and `MCP_AUTH_TOKEN_FILE` are both set, when the file does not exist and when it is empty, with a message that names the variable and the path and never the token.
- **F18** `tests/image-contract.sh` › token_and_token_file, token_file_missing, token_file_empty, token_file_directory, token_file_line_break — the image refuses to start, within 30s and with a status other than 0, when `GITHUB_TOKEN` and `GITHUB_TOKEN_FILE` are both set, when the file does not exist, when it is empty, when it is a directory and when the token in it holds a line break, a file that `docker cp` copies into the container before the start; each message names the variable and the path, and none prints any part of the token. A server that starts instead fails its check after 30s with «the server started instead of refusing: still running after 30s», and its container is removed.

## Test runner

`npm run test:lock` checks the regression runner and the Docker test helpers themselves; they belong to no feature. The Docker helpers are exercised with a fake command that records calls and starts no stack.

- `tests/e2e-ownership.sh` › contract_create_conflict_fails_the_case_and_removes_nothing, contract_create_without_an_id_fails_the_case_and_removes_nothing, contract_run_conflict_fails_the_case_and_removes_nothing, contract_refusal_uses_and_removes_its_container_by_id and contract_health_case_inspects_and_removes_its_container_by_id — actual image-contract functions use only IDs returned by successful creation and preserve existing conflicting containers.
- `tests/e2e-ownership.sh` › contract_failed_removal_fails_beside_a_passed_refusal, contract_failed_removal_keeps_a_red_case_red and contract_failed_removal_fails_beside_a_passed_health_case — owned-container cleanup failures remain visible in contract results.
- `tests/e2e-ownership.sh` › contract_interpreter_absent_on_status_127, contract_status_126_shows_no_absence, contract_status_125_shows_no_absence and contract_interpreter_that_runs_fails — a Docker failure or an executable that cannot be invoked does not establish interpreter absence.
- `tests/e2e-ownership.sh` › for main, auth and token-file, …_failed_down_ends_…_without_a_start, …_failed_final_cleanup_turns_a_green_run_red and …_red_run_keeps_its_status_after_a_failed_final_cleanup — failed cleanup prevents startup or fails a successful run; an earlier client failure retains its exit status.
- `tests/e2e-ownership.sh` › image_check_runs_against_a_private_build_that_is_removed_afterwards, failed_image_build_runs_no_check, failed_image_removal_turns_a_passed_check_red, failed_check_keeps_its_status_after_a_failed_image_removal and image_check_builds_nothing_while_the_lock_is_held — the actual image wrapper passes its private build to the check, preserves failure status and holds its lock through build, check and removal.

- `tests/regression-lock.mjs` › one_of_five_simultaneous_invocations_runs, paused_holder_keeps_its_lock, paused_holder_finishes_after_it_continues, lock_free_after_a_normal_end, lock_stays_while_a_descendant_of_a_killed_run_runs, lock_free_after_the_descendant_of_a_killed_run_ended, leftover_lock_file_does_not_hold_the_lock: the real `tests/regression.mjs` with stand-in groups; of five runs started at once one runs and four are refused, a run stopped with `SIGSTOP` keeps the lock and finishes after `SIGCONT`, the lock is free after a normal end, a run killed while its test process works keeps the lock until that process has ended, and the lock file that stays holds no lock.
- `tests/e2e-ownership.sh` › for main, auth and token-file …_failed_listing_keeps_the_stack_on_stop, …_on_run, …_container_of_another_owner_keeps_the_stack_on_stop, …_on_servers, …_unlabelled_container_keeps_the_stack_on_stop, …_own_then_unlabelled_container_keeps_the_stack_on_stop, …_own_stack_is_removed_under_the_names_of_the_checkout, and for run, start, servers, client and stop …_changes_nothing_while_the_lock_is_held: the real runner uses a fake Docker command that records calls and starts no stack. A failed listing, foreign owner or missing owner label preserves the stack, including a mixed listing. An owned stack is removed under this checkout's project and image names; a held checkout lock prevents mutations.

## Workflow contract

- **F14** `tests/workflow-contract.sh` of `mwaeckerlin/scratch` — the reusable workflow selects exactly the images a repository publishes; this repository calls it from `.github/workflows/docker.yml`.

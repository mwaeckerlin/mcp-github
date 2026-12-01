# Open Tasks

One line per task, newest on top: date, status, who asked. An entry is removed when the task is implemented, entered in [FEATURES.md](FEATURES.md), tested green and entered in [TESTS.md](TESTS.md).

## Maintainer orders

- 2026-11-30 · implemented; docs, compose, unit, lock and audit green 2026-12-01; the pipeline of the commit runs the image contract, the end-to-end suites and the full regression · Marc (`/commit` of 2026-11-30) through the session mwaeckerlin: the findings of development/coder's review of 1.1.3 and of its re-review resolved, the end-to-end check that refuses a path value «..» (F6), the health check on the configured address, the lock of the test runner and the end-to-end stacks per checkout, the fixed versions of `body-parser`, `hono` and `@hono/node-server` in `package-lock.json`
- 2026-11-04 · double check green 2026-11-04 · Marc through the session mwaeckerlin: `npm test` as a regression run that keeps going after a failure, resumes and runs a range (`--from`, `--to`); each image of a stack built once, unit tests with two workers
- 2026-11-03 · double check green 2026-11-04 · development/coder (review of 1.1.3): a line break or control character inside the token prevents the server from starting (F18); `baseUrl`, `url`, `method`, `request` and dot path segments refused, the configured token redacted literally (F6, F7); the version of `package.json` reported to the clients (F19); tests and documents out of the image
- 2026-11-02 · double check green 2026-11-04 · Marc through development/coder: the GitHub token from a file, `GITHUB_TOKEN_FILE`, beside `GITHUB_TOKEN` (F18)
- 2026-10-31 · double check green 2026-11-04 · session mwaeckerlin: the published port lies on every address of the host again unless `BIND_ADDRESS` names one (F17)

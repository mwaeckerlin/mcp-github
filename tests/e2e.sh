#!/usr/bin/env bash
# End-to-end runs of the three stacks in test/: the server against the
# simulated GitHub (main), MCP_AUTH_TOKEN and the degraded mode (auth), and the
# token as a Docker secret (token-file).
#
#   tests/e2e.sh <suite>          the whole run: start, servers and client, the
#                                 logs of every container on a failure, and the
#                                 stack removed at the end, whatever the result
#   tests/e2e.sh <suite> start    builds the images and starts the simulated
#                                 GitHub, where the suite has one
#   tests/e2e.sh <suite> servers  starts the servers without building, from the
#                                 image MCP_GITHUB_IMAGE names, else the one
#                                 start built
#   tests/e2e.sh <suite> client   runs the test client against them
#   tests/e2e.sh <suite> stop     removes the stack with its volumes
#
# Every stack belongs to the checkout: its project name and its server image
# carry the hash of the path of the checkout, and each of its containers carries
# that hash as owner label. Another checkout has other names, and a stack with a
# container of another owner, or one whose containers cannot be listed, is
# neither reused nor removed. One command of a checkout runs at a time.
set -uo pipefail

ROOT="$(dirname "$(dirname "$(realpath "$0")")")"
SUITE="${1:-}"
COMMAND="${2:-run}"
case "${SUITE}" in
    main)
        FILE=docker-compose.yml UPSTREAM=(fake-github) SERVERS=(mcp-github) CLIENT=test-client ENV_FILE=()
        ;;
    auth)
        FILE=docker-compose.auth.yml UPSTREAM=() SERVERS=(mcp-github-auth) CLIENT=test-client-auth ENV_FILE=()
        ;;
    token-file)
        FILE=docker-compose.token-file.yml UPSTREAM=(fake-github) SERVERS=(mcp-github-token-file mcp-github-no-token) CLIENT=test-client-token-file ENV_FILE=(--env-file "${ROOT}/test/token-file.env")
        ;;
    *)
        echo "usage: tests/e2e.sh main|auth|token-file [start|servers|client|stop]" >&2
        exit 2
        ;;
esac
case "${COMMAND}" in
    run | start | servers | client | stop) ;;
    *)
        echo "usage: tests/e2e.sh main|auth|token-file [start|servers|client|stop]" >&2
        exit 2
        ;;
esac

export E2E_OWNER="$(printf '%s' "${ROOT}" | sha256sum | cut -c1-8)"
export COMPOSE_PROJECT_NAME="mcp-github-${SUITE}-${E2E_OWNER}"
OWN_IMAGE="mcp-github-e2e-server:${COMPOSE_PROJECT_NAME}"
export E2E_SERVER_IMAGE="${MCP_GITHUB_IMAGE:-${OWN_IMAGE}}"
COMPOSE=(docker compose "${ENV_FILE[@]}" -f "${ROOT}/test/${FILE}")

# one command of this checkout at a time, before any stack changes
LOCK_FILE="${E2E_LOCK_FILE:-${ROOT}/build/e2e.lock}"
mkdir -p "$(dirname "${LOCK_FILE}")"
exec 9> "${LOCK_FILE}"
if ! flock -n 9; then
    echo "FAIL  another command of the end-to-end suite of this checkout runs"
    exit 1
fi

# every container of the stack carries this checkout as owner label; a
# container without the label is no proof, and a listing that fails keeps the stack
_owned() {
    local listing id owner
    if ! listing=$(docker ps -a --filter "label=com.docker.compose.project=${COMPOSE_PROJECT_NAME}" --format '{{.ID}} {{.Label "mcp-github.e2e-owner"}}'); then
        echo "the containers of the stack ${COMPOSE_PROJECT_NAME} could not be listed, so the stack stays" >&2
        return 1
    fi
    while read -r id owner; do
        [[ -z "${id}" ]] && continue
        if [[ "${owner}" != "${E2E_OWNER}" ]]; then
            echo "the stack ${COMPOSE_PROJECT_NAME} holds a container of another owner, or of none, and stays" >&2
            return 1
        fi
    done <<< "${listing}"
}
_stop() {
    _owned || return 1
    if ! "${COMPOSE[@]}" down -v --remove-orphans; then
        echo "the stack ${COMPOSE_PROJECT_NAME} could not be removed" >&2
        return 1
    fi
    docker image rm "${OWN_IMAGE}" "${COMPOSE_PROJECT_NAME}-fake-github" "${COMPOSE_PROJECT_NAME}-${CLIENT}" > /dev/null 2>&1 || true
}
_start() {
    _stop || return 1
    "${COMPOSE[@]}" build || return 1
    [[ ${#UPSTREAM[@]} -eq 0 ]] || "${COMPOSE[@]}" up -d --wait "${UPSTREAM[@]}"
}
_servers() { _owned && "${COMPOSE[@]}" up -d --wait --no-deps --no-build --force-recreate "${SERVERS[@]}"; }
_client() { _owned && "${COMPOSE[@]}" run --rm --no-deps "${CLIENT}"; }

case "${COMMAND}" in
    start) _start; exit $? ;;
    servers) _servers; exit $? ;;
    client) _client; exit $? ;;
    stop) _stop; exit $? ;;
esac

RESULT=1
if ! _start; then
    echo "FAIL  the stack ${COMPOSE_PROJECT_NAME} could not be built or started"
elif ! _servers; then
    echo "FAIL  the servers of the stack ${COMPOSE_PROJECT_NAME} could not be started"
else
    _client
    RESULT=$?
fi
if [[ ${RESULT} -ne 0 ]]; then
    "${COMPOSE[@]}" logs --no-color --tail 200
fi
# a cleanup that fails turns a green run red; a red run keeps its own status
if ! _stop && [[ ${RESULT} -eq 0 ]]; then
    echo "FAIL  the stack ${COMPOSE_PROJECT_NAME} could not be removed after the run"
    RESULT=1
fi
exit "${RESULT}"

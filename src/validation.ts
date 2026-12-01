import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js";
import { loadRestOperations } from "./openapi-operations.js";
import { getOperationFamily } from "./tools.js";
import { REST_TOOL_FAMILY_NAMES, type RestToolFamilyName } from "./tool-families.js";
import { effectiveListenAddress } from "./listen-address.js";
import { loadToken } from "./token-file.js";

const OPERATION_REGISTRY = new Map(loadRestOperations().map((operation) => [operation.operationId, operation]));
const PAGE_SIZE_KEYS = new Set(["per_page", "perPage", "first", "last", "limit", "pageSize"]);

export interface ServerConfig {
  githubToken?: string;
  githubApiUrl: string;
  mcpAuthToken?: string;
  host: string;
  port: number;
  disabledTools: ReadonlySet<string>;
}

function asObject(value: unknown, name: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new McpError(ErrorCode.InvalidParams, `${name} must be an object`);
  }
  return value as Record<string, unknown>;
}

function clampPageSize(value: number): number {
  return Math.max(1, Math.min(100, Math.floor(value)));
}

function clampPagination(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => clampPagination(entry));
  }

  if (!value || typeof value !== "object") {
    return value;
  }

  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (PAGE_SIZE_KEYS.has(key) && typeof entry === "number" && Number.isFinite(entry)) {
      result[key] = clampPageSize(entry);
    } else {
      result[key] = clampPagination(entry);
    }
  }

  return result;
}

function parseDisabledTools(disabledToolsValue: string | undefined): ReadonlySet<string> {
  return new Set<string>(
    (disabledToolsValue ?? "")
      .split(",")
      .map((entry: string) => entry.trim())
      .filter((entry: string) => entry.length > 0)
  );
}

export function loadServerConfigFromEnv(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const githubToken = loadToken(env, "GITHUB_TOKEN", "GITHUB_TOKEN_FILE");
  const mcpAuthToken = loadToken(env, "MCP_AUTH_TOKEN", "MCP_AUTH_TOKEN_FILE");

  const { host, port } = effectiveListenAddress(env);

  const disabledTools = parseDisabledTools(env.DISABLE_TOOLS);

  // the GitHub API address: api.github.com, a GitHub Enterprise server, or the
  // simulated GitHub of the tests
  const githubApiUrl = (env.GITHUB_API_URL?.trim() || "https://api.github.com").replace(/\/+$/, "");
  if (!/^https?:\/\/[^\s/]+/.test(githubApiUrl)) {
    throw new Error("GITHUB_API_URL must be an http or https address");
  }

  return {
    githubToken: githubToken && githubToken.length > 0 ? githubToken : undefined,
    githubApiUrl,
    mcpAuthToken: mcpAuthToken && mcpAuthToken.length > 0 ? mcpAuthToken : undefined,
    host,
    port,
    disabledTools
  };
}

export function validateOperationListArguments(argumentsValue: unknown): { family?: RestToolFamilyName; limit: number; offset: number } {
  const args = argumentsValue === undefined ? {} : asObject(argumentsValue, "arguments");

  const family = args.family;
  if (family !== undefined && (typeof family !== "string" || !REST_TOOL_FAMILY_NAMES.includes(family as RestToolFamilyName))) {
    throw new McpError(ErrorCode.InvalidParams, "family must be a valid REST tool family name");
  }

  const limitRaw = args.limit;
  const offsetRaw = args.offset;

  const limit = limitRaw === undefined ? 50 : typeof limitRaw === "number" ? clampPageSize(limitRaw) : NaN;
  const offset = offsetRaw === undefined ? 0 : typeof offsetRaw === "number" && Number.isInteger(offsetRaw) && offsetRaw >= 0 ? Math.min(offsetRaw, 10000) : NaN;

  if (!Number.isFinite(limit)) {
    throw new McpError(ErrorCode.InvalidParams, "limit must be a positive integer");
  }
  if (!Number.isFinite(offset)) {
    throw new McpError(ErrorCode.InvalidParams, "offset must be a non-negative integer");
  }

  return {
    family: family as RestToolFamilyName | undefined,
    limit,
    offset
  };
}

// Octokit reads these keys of the request parameters and of the GraphQL
// variables as options of the request itself: baseUrl and url send the request
// with the Authorization header to another address, method sends it with
// another method than the operation's, request changes how the client sends
// it, headers and mediaType set its headers, the Authorization header included
const REST_CLIENT_OPTIONS = ["baseUrl", "url", "method", "request", "headers", "mediaType"];
const GRAPHQL_CLIENT_OPTIONS = ["baseUrl", "request", "headers", "mediaType"];

function refuseClientOptions(values: Record<string, unknown>, name: string, keys: readonly string[]): void {
  for (const key of keys) {
    if (Object.hasOwn(values, key)) {
      throw new McpError(ErrorCode.InvalidParams, `${name}.${key} is a request option of the GitHub client and is not accepted`);
    }
  }
}

// A path value is put into the path of the request, and the URL resolves the
// segments `.` and `..`: `/repos/../admin` becomes `/admin`. An empty value,
// or one with a `.` or `..` segment, also percent-encoded, is refused; a slash
// between other segments stays, because file paths and branch names carry one
export function refuseUnsafePathValues(path: string, values: Record<string, unknown>, name = "parameters"): void {
  for (const [key, value] of Object.entries(values)) {
    if (!path.includes(`{${key}}`)) {
      continue;
    }
    const decoded = String(value).replace(/%2e/gi, ".").replace(/%2f/gi, "/").replace(/%5c/gi, "\\");
    if (decoded === "" || decoded.split(/[/\\]/).some((segment) => segment === "." || segment === "..")) {
      throw new McpError(ErrorCode.InvalidParams, `${name}.${key} must not be empty and must not hold a «.» or «..» path segment`);
    }
  }
}

export function validateRestCallArguments(toolName: RestToolFamilyName, argumentsValue: unknown): { operationId: string; parameters: Record<string, unknown> } {
  const args = asObject(argumentsValue, "arguments");
  const operationId = args.operationId;

  if (typeof operationId !== "string" || operationId.trim().length < 1) {
    throw new McpError(ErrorCode.InvalidParams, "operationId must be a non-empty string");
  }

  const operation = OPERATION_REGISTRY.get(operationId);
  if (!operation) {
    throw new McpError(ErrorCode.InvalidParams, `Unknown operationId: ${operationId}`);
  }

  const family = getOperationFamily(operationId);
  if (family !== toolName) {
    throw new McpError(ErrorCode.InvalidParams, `operationId ${operationId} is not allowlisted for tool ${toolName}`);
  }

  const rawParameters = args.parameters ?? {};
  const parameters = asObject(rawParameters, "parameters");
  refuseClientOptions(parameters, "parameters", REST_CLIENT_OPTIONS);
  refuseUnsafePathValues(operation.path, parameters);

  const clampedParameters = clampPagination(parameters) as Record<string, unknown>;

  if (operation.parameterNames.includes("per_page") && clampedParameters.per_page === undefined) {
    clampedParameters.per_page = 30;
  }

  return {
    operationId,
    parameters: clampedParameters
  };
}

export function validateGraphQlArguments(argumentsValue: unknown): { operationName: string; query: string; variables: Record<string, unknown> } {
  const args = asObject(argumentsValue, "arguments");

  const operationName = args.operationName;
  const query = args.query;

  if (typeof operationName !== "string" || operationName.trim().length < 1) {
    throw new McpError(ErrorCode.InvalidParams, "operationName must be a non-empty string");
  }

  if (typeof query !== "string" || query.trim().length < 1 || query.length > 20000) {
    throw new McpError(ErrorCode.InvalidParams, "query must be a non-empty string with maximum length 20000");
  }

  if (!new RegExp(`\\b${operationName}\\b`).test(query)) {
    throw new McpError(ErrorCode.InvalidParams, "query must include the provided operationName");
  }

  const variables = asObject(args.variables ?? {}, "variables");
  refuseClientOptions(variables, "variables", GRAPHQL_CLIENT_OPTIONS);
  return {
    operationName,
    query,
    variables: clampPagination(variables) as Record<string, unknown>
  };
}

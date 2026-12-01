import { Octokit } from "@octokit/core";
import type { graphql } from "@octokit/graphql";
import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js";
import { loadRestOperations } from "./openapi-operations.js";
import { ASSIGNEES_PATH, type AgentAssignment } from "./copilot-tools.js";

const OPERATION_REGISTRY = new Map(loadRestOperations().map((operation) => [operation.operationId, operation]));

export interface RestCallResult {
  status: number;
  url: string;
  data: unknown;
  headers: Record<string, string | string[] | undefined>;
}

export class GitHubApiClient {
  private readonly octokit: Octokit;
  private readonly graphqlWithAuth: typeof graphql;

  constructor(githubToken?: string, baseUrl = "https://api.github.com") {
    registerSecret(githubToken);
    this.octokit = githubToken ? new Octokit({ auth: githubToken, baseUrl }) : new Octokit({ baseUrl });
    // the GraphQL client of the same Octokit: its auth hook sets the
    // Authorization header after the call's own options, as for REST
    this.graphqlWithAuth = this.octokit.graphql;
  }

  async callRestByOperationId(operationId: string, parameters: Record<string, unknown>): Promise<RestCallResult> {
    const operation = OPERATION_REGISTRY.get(operationId);
    if (!operation) {
      throw new McpError(ErrorCode.InvalidParams, `Unknown operationId: ${operationId}`);
    }

    try {
      const response = await this.octokit.request(`${operation.method} ${operation.path}`, parameters);
      return {
        status: response.status,
        url: response.url,
        data: response.data,
        headers: {
          link: response.headers.link,
          "x-ratelimit-limit": response.headers["x-ratelimit-limit"],
          "x-ratelimit-remaining": response.headers["x-ratelimit-remaining"],
          "x-ratelimit-reset": response.headers["x-ratelimit-reset"]
        }
      };
    } catch (error: unknown) {
      throw normalizeGitHubError(error);
    }
  }

  async callGraphQl(operationName: string, query: string, variables: Record<string, unknown>): Promise<unknown> {
    try {
      return await this.graphqlWithAuth(query, {
        ...variables,
        operationName
      });
    } catch (error: unknown) {
      throw normalizeGitHubError(error);
    }
  }

  async assignCopilotToIssue(
    owner: string,
    repo: string,
    issueNumber: number,
    agentAssignment?: AgentAssignment
  ): Promise<RestCallResult> {
    try {
      const agentAssignmentBody: Record<string, string> = {
        target_repo: agentAssignment?.target_repo ?? `${owner}/${repo}`
      };
      if (agentAssignment?.base_branch) agentAssignmentBody.base_branch = agentAssignment.base_branch;
      if (agentAssignment?.custom_instructions) agentAssignmentBody.custom_instructions = agentAssignment.custom_instructions;
      if (agentAssignment?.custom_agent) agentAssignmentBody.custom_agent = agentAssignment.custom_agent;
      if (agentAssignment?.model) agentAssignmentBody.model = agentAssignment.model;

      const response = await this.octokit.request(
        `POST ${ASSIGNEES_PATH}`,
        {
          owner,
          repo,
          issue_number: issueNumber,
          assignees: ["copilot-swe-agent[bot]"],
          agent_assignment: agentAssignmentBody
        }
      );
      return {
        status: response.status,
        url: response.url,
        data: response.data,
        headers: {
          link: response.headers.link,
          "x-ratelimit-limit": response.headers["x-ratelimit-limit"],
          "x-ratelimit-remaining": response.headers["x-ratelimit-remaining"],
          "x-ratelimit-reset": response.headers["x-ratelimit-reset"]
        }
      };
    } catch (error: unknown) {
      throw normalizeGitHubError(error);
    }
  }
}

export function normalizeGitHubError(error: unknown): McpError {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const message = redactSecrets(rawMessage);
  const maybeStatus = (error as { status?: unknown } | undefined)?.status;
  const status = typeof maybeStatus === "number" ? maybeStatus : undefined;

  if (status === 401 || status === 403) {
    return new McpError(ErrorCode.InternalError, `GitHub authentication or permission error (${status})`);
  }

  if (status === 404) {
    return new McpError(ErrorCode.InternalError, "GitHub resource not found or not accessible");
  }

  if (status === 422) {
    const errors = (error as { response?: { data?: { errors?: unknown[] } } }).response?.data?.errors;
    const isAssigneeError =
      (Array.isArray(errors) &&
        errors.some(
          (e) => typeof e === "object" && e !== null && (e as Record<string, unknown>).field === "assignees"
        )) ||
      /assignee/i.test(rawMessage);
    if (isAssigneeError) {
      return new McpError(
        ErrorCode.InternalError,
        'GitHub API error (422): GitHub rejected an assignee. Check its login and repository access. For Copilot, use the "github_copilot_assign_issue" tool, which supplies "copilot-swe-agent[bot]" and a default "agent_assignment" object; task settings are optional.'
      );
    }
    return new McpError(ErrorCode.InternalError, `GitHub API error (422): ${message}`);
  }

  if (status !== undefined) {
    return new McpError(ErrorCode.InternalError, `GitHub API error (${status}): ${message}`);
  }

  return new McpError(ErrorCode.InternalError, `GitHub API request failed: ${message}`);
}

const CONFIGURED_SECRETS = new Set<string>();

/**
 * Makes redactSecrets replace this value and its URL-encoded form wherever
 * they stand, also a token without one of GitHub's prefixes.
 */
export function registerSecret(secret: string | undefined): void {
  if (secret !== undefined && secret.length > 0) {
    CONFIGURED_SECRETS.add(secret);
    CONFIGURED_SECRETS.add(encodeURIComponent(secret));
  }
}

export function redactSecrets(value: string): string {
  let result = value;
  for (const secret of CONFIGURED_SECRETS) result = result.split(secret).join("[redacted-token]");
  return result
    .replace(/(gh[opsur]_[A-Za-z0-9_]+)/g, "[redacted-token]")
    .replace(/(github_pat_[A-Za-z0-9_]+)/g, "[redacted-token]");
}

export const __testing = { normalizeGitHubError, redactSecrets };

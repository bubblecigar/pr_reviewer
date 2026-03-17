import * as https from "node:https";
import * as vscode from "vscode";
import { GitHubRepo } from "./git";

export interface PullRequestSummary {
  number: number;
  title: string;
  url: string;
  author: string;
  updatedAt: string;
  isDraft: boolean;
  body?: string;
}

interface GitHubPullRequestApiResponse {
  number: number;
  title: string;
  html_url: string;
  draft: boolean;
  body: string | null;
  updated_at: string;
  user: {
    login: string;
  };
}

interface GitHubApiErrorResponse {
  message?: string;
}

export class GitHubRequestError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
    readonly shouldPromptForAuth = false
  ) {
    super(message);
    this.name = "GitHubRequestError";
  }
}

export async function fetchOpenPullRequests(repo: GitHubRepo): Promise<PullRequestSummary[]> {
  const path =
    `/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}` +
    "/pulls?state=open&sort=updated&direction=desc&per_page=50";

  const response = await requestJson<GitHubPullRequestApiResponse[]>(path);

  return response.map((pullRequest) => ({
    number: pullRequest.number,
    title: pullRequest.title,
    url: pullRequest.html_url,
    author: pullRequest.user.login,
    updatedAt: pullRequest.updated_at,
    isDraft: pullRequest.draft,
    body: pullRequest.body ?? undefined
  }));
}

async function requestJson<T>(path: string): Promise<T> {
  const token = await getGitHubToken();

  return new Promise((resolve, reject) => {
    const request = https.request(
      {
        hostname: "api.github.com",
        path,
        method: "GET",
        headers: {
          "Accept": "application/vnd.github+json",
          "User-Agent": "planner-vscode-extension",
          "X-GitHub-Api-Version": "2022-11-28",
          ...(token ? { "Authorization": `Bearer ${token}` } : {})
        }
      },
      (response) => {
        const chunks: Buffer[] = [];

        response.on("data", (chunk: Buffer) => {
          chunks.push(chunk);
        });

        response.on("end", () => {
          const body = Buffer.concat(chunks).toString("utf8");
          const statusCode = response.statusCode ?? 500;

          if (statusCode < 200 || statusCode >= 300) {
            reject(buildGitHubRequestError(statusCode, body));
            return;
          }

          try {
            resolve(JSON.parse(body) as T);
          } catch (error) {
            reject(error);
          }
        });
      }
    );

    request.on("error", reject);
    request.end();
  });
}

async function getGitHubToken(): Promise<string | undefined> {
  try {
    const session = await vscode.authentication.getSession("github", ["repo"], {
      createIfNone: false
    });
    return session?.accessToken;
  } catch {
    return undefined;
  }
}

function buildGitHubRequestError(statusCode: number, body: string): GitHubRequestError {
  const apiMessage = parseApiMessage(body);

  if (statusCode === 401) {
    return new GitHubRequestError("GitHub authentication failed. Sign in to GitHub in VS Code and refresh.", statusCode, true);
  }

  if (statusCode === 403) {
    if (apiMessage?.toLowerCase().includes("rate limit")) {
      return new GitHubRequestError("GitHub API rate limit exceeded. Sign in to GitHub in VS Code and refresh.", statusCode, true);
    }

    return new GitHubRequestError(`GitHub access was denied${apiMessage ? `: ${apiMessage}` : "."}`, statusCode, true);
  }

  if (statusCode === 404) {
    return new GitHubRequestError("Repository not accessible. It may be private, missing, or require GitHub sign-in.", statusCode, true);
  }

  return new GitHubRequestError(
    `GitHub API request failed (${statusCode})${apiMessage ? `: ${apiMessage}` : "."}`,
    statusCode
  );
}

function parseApiMessage(body: string): string | undefined {
  try {
    const parsed = JSON.parse(body) as GitHubApiErrorResponse;
    return parsed.message;
  } catch {
    return undefined;
  }
}

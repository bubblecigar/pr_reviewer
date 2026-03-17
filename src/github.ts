import * as https from "node:https";
import { GitHubRepo } from "./git";

export interface PullRequestSummary {
  number: number;
  title: string;
  url: string;
  author: string;
  updatedAt: string;
  isDraft: boolean;
}

interface GitHubPullRequestApiResponse {
  number: number;
  title: string;
  html_url: string;
  draft: boolean;
  updated_at: string;
  user: {
    login: string;
  };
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
    isDraft: pullRequest.draft
  }));
}

async function requestJson<T>(path: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = https.request(
      {
        hostname: "api.github.com",
        path,
        method: "GET",
        headers: {
          "Accept": "application/vnd.github+json",
          "User-Agent": "planner-vscode-extension",
          "X-GitHub-Api-Version": "2022-11-28"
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
            reject(new Error(`GitHub API request failed (${statusCode}) ${body}`));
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

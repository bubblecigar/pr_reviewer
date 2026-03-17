import * as vscode from "vscode";
import { execFile } from "node:child_process";

export interface GitHubRepo {
  owner: string;
  name: string;
  remoteName: string;
  workspacePath: string;
}

interface ParsedGitHubRepo {
  owner: string;
  name: string;
}

export async function detectCurrentGitHubRepo(): Promise<GitHubRepo | undefined> {
  const folder = getPrimaryWorkspaceFolder();
  if (!folder) {
    return undefined;
  }

  return detectGitHubRepo(folder.uri.fsPath);
}

export async function detectWorkspaceGitHubRepos(): Promise<GitHubRepo[]> {
  const folders = vscode.workspace.workspaceFolders ?? [];
  const repos = await Promise.all(
    folders.map((folder) => detectGitHubRepo(folder.uri.fsPath))
  );

  return repos.filter((repo): repo is GitHubRepo => repo !== undefined);
}

function getPrimaryWorkspaceFolder(): vscode.WorkspaceFolder | undefined {
  const activeEditor = vscode.window.activeTextEditor;
  if (activeEditor) {
    const editorFolder = vscode.workspace.getWorkspaceFolder(activeEditor.document.uri);
    if (editorFolder) {
      return editorFolder;
    }
  }

  return vscode.workspace.workspaceFolders?.[0];
}

async function getRemoteUrl(cwd: string): Promise<{ remoteName: string; url: string } | undefined> {
  const remotes = ["origin", "upstream"];

  for (const remote of remotes) {
    const result = await runGit(["remote", "get-url", remote], cwd);
    if (result) {
      return {
        remoteName: remote,
        url: result
      };
    }
  }

  return undefined;
}

async function detectGitHubRepo(workspacePath: string): Promise<GitHubRepo | undefined> {
  const remoteUrl = await getRemoteUrl(workspacePath);
  if (!remoteUrl) {
    return undefined;
  }

  const repo = parseGitHubRepo(remoteUrl.url);
  if (!repo) {
    return undefined;
  }

  return {
    ...repo,
    remoteName: remoteUrl.remoteName,
    workspacePath
  };
}

export async function checkoutPullRequestBranch(repo: GitHubRepo, pullRequestNumber: number): Promise<string> {
  const localBranchName = `pr-${pullRequestNumber}`;

  await runGitOrThrow(
    ["fetch", repo.remoteName, `pull/${pullRequestNumber}/head`],
    repo.workspacePath
  );
  await runGitOrThrow(
    ["checkout", "-B", localBranchName, "FETCH_HEAD"],
    repo.workspacePath
  );

  return localBranchName;
}

async function runGit(args: string[], cwd: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile("git", args, { cwd }, (error, stdout) => {
      if (error) {
        resolve(undefined);
        return;
      }

      const value = stdout.trim();
      resolve(value.length > 0 ? value : undefined);
    });
  });
}

async function runGitOrThrow(args: string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("git", args, { cwd }, (error, stdout, stderr) => {
      if (error) {
        const details = stderr.trim() || stdout.trim() || error.message;
        reject(new Error(details));
        return;
      }

      resolve(stdout.trim());
    });
  });
}

function parseGitHubRepo(remoteUrl: string): ParsedGitHubRepo | undefined {
  const sshMatch = /^git@github\.com:(.+?)\/(.+?)(?:\.git)?$/i.exec(remoteUrl);
  if (sshMatch) {
    return {
      owner: sshMatch[1],
      name: sshMatch[2]
    };
  }

  const httpsMatch = /^https:\/\/github\.com\/(.+?)\/(.+?)(?:\.git)?$/i.exec(remoteUrl);
  if (httpsMatch) {
    return {
      owner: httpsMatch[1],
      name: httpsMatch[2]
    };
  }

  return undefined;
}

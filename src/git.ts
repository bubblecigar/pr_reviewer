import * as vscode from "vscode";
import { execFile } from "node:child_process";

export interface GitHubRepo {
  owner: string;
  name: string;
}

export async function detectCurrentGitHubRepo(): Promise<GitHubRepo | undefined> {
  const folder = getPrimaryWorkspaceFolder();
  if (!folder) {
    return undefined;
  }

  const remoteUrl = await getRemoteUrl(folder.uri.fsPath);
  if (!remoteUrl) {
    return undefined;
  }

  return parseGitHubRepo(remoteUrl);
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

async function getRemoteUrl(cwd: string): Promise<string | undefined> {
  const remotes = ["origin", "upstream"];

  for (const remote of remotes) {
    const result = await runGit(["remote", "get-url", remote], cwd);
    if (result) {
      return result;
    }
  }

  return undefined;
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

function parseGitHubRepo(remoteUrl: string): GitHubRepo | undefined {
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

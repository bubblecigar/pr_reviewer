import * as vscode from "vscode";
import { fetchOpenPullRequests, GitHubRequestError, PullRequestSummary } from "./github";
import { detectWorkspaceGitHubRepos, GitHubRepo } from "./git";

type TreeNode = GroupNode | PullRequestNode | MessageNode;

interface GroupNode {
  kind: "group";
  id: string;
  label: string;
  description?: string;
  children: TreeNode[];
  collapsibleState: vscode.TreeItemCollapsibleState;
  icon?: vscode.ThemeIcon;
  contextValue: string;
}

interface PullRequestNode {
  kind: "pr";
  id: string;
  repo: GitHubRepo;
  pullRequest: PullRequestSummary;
}

interface MessageNode {
  kind: "message";
  id: string;
  label: string;
  description?: string;
}

export class PullRequestTreeDataProvider implements vscode.TreeDataProvider<TreeNode> {
  private readonly onDidChangeTreeDataEmitter = new vscode.EventEmitter<TreeNode | undefined>();
  private readonly onDidReceiveErrorEmitter = new vscode.EventEmitter<GitHubRequestError>();
  readonly onDidChangeTreeData = this.onDidChangeTreeDataEmitter.event;
  readonly onDidReceiveError = this.onDidReceiveErrorEmitter.event;

  private repoStates: RepoState[] = [];
  private authorFilter?: string;
  private loading = false;
  private errorMessage?: string;

  async refresh(): Promise<void> {
    this.loading = true;
    this.errorMessage = undefined;
    this.onDidChangeTreeDataEmitter.fire(undefined);

    try {
      const repos = await detectWorkspaceGitHubRepos();
      if (repos.length === 0) {
        this.repoStates = [];
        this.errorMessage = "No GitHub remote found in the current workspace.";
        return;
      }

      const repoStates = await Promise.all(
        repos.map(async (repo) => {
          try {
            const pullRequests = await fetchOpenPullRequests(repo);
            return {
              repo,
              pullRequests: [...pullRequests].sort((left, right) => {
                return Date.parse(right.updatedAt) - Date.parse(left.updatedAt);
              })
            };
          } catch (error) {
            if (error instanceof GitHubRequestError) {
              this.onDidReceiveErrorEmitter.fire(error);
            }

            return {
              repo,
              pullRequests: [],
              errorMessage: error instanceof Error ? error.message : "Failed to load pull requests."
            };
          }
        })
      );

      this.repoStates = repoStates;
    } catch (error) {
      this.repoStates = [];
      this.errorMessage = error instanceof Error ? error.message : "Failed to load pull requests.";
      if (error instanceof GitHubRequestError) {
        this.onDidReceiveErrorEmitter.fire(error);
      }
    } finally {
      this.loading = false;
      this.onDidChangeTreeDataEmitter.fire(undefined);
    }
  }

  getAvailableAuthors(): string[] {
    return [...new Set(this.repoStates.flatMap((repoState) => repoState.pullRequests.map((pullRequest) => pullRequest.author)))].sort((left, right) =>
      left.localeCompare(right)
    );
  }

  setAuthorFilter(author?: string): void {
    this.authorFilter = author;
    this.onDidChangeTreeDataEmitter.fire(undefined);
  }

  clearAuthorFilter(): void {
    this.setAuthorFilter(undefined);
  }

  getTreeItem(element: TreeNode): vscode.TreeItem {
    if (element.kind === "group") {
      const item = new vscode.TreeItem(element.label, element.collapsibleState);
      item.id = element.id;
      item.description = element.description;
      item.contextValue = element.contextValue;
      item.iconPath = element.icon;
      return item;
    }

    if (element.kind === "message") {
      const item = new vscode.TreeItem(element.label, vscode.TreeItemCollapsibleState.None);
      item.id = element.id;
      item.description = element.description;
      item.contextValue = "message";
      item.iconPath = new vscode.ThemeIcon("info");
      return item;
    }

    const { pullRequest } = element;
    const status = pullRequest.isDraft ? "Draft" : "Ready for review";
    const item = new vscode.TreeItem(
      `${pullRequest.isDraft ? "[Draft] " : ""}#${pullRequest.number} ${pullRequest.title}`,
      vscode.TreeItemCollapsibleState.None
    );

    item.id = element.id;
    item.description = `${pullRequest.author} • updated ${formatRelativeTime(pullRequest.updatedAt)}`;
    item.tooltip = new vscode.MarkdownString(
      [
        `**#${pullRequest.number} ${pullRequest.title}**`,
        "",
        `Author: ${pullRequest.author}`,
        `Status: ${status}`,
        `Updated: ${new Date(pullRequest.updatedAt).toLocaleString()}`
      ].join("\n")
    );
    item.command = {
      command: "planner.showPullRequestDetails",
      title: "Show Pull Request Details",
      arguments: [element]
    };
    item.iconPath = new vscode.ThemeIcon(pullRequest.isDraft ? "git-pull-request-draft" : "git-pull-request");
    item.contextValue = "pullRequest";
    return item;
  }

  getChildren(element?: TreeNode): TreeNode[] {
    if (!element) {
      return this.getRootNodes();
    }

    if (element.kind === "group") {
      return element.children;
    }

    return [];
  }

  private getRootNodes(): TreeNode[] {
    if (this.loading) {
      return [
        this.createMessageGroup("workspace-loading", "Loading repositories...", "Workspace")
      ];
    }

    if (this.errorMessage) {
      return [
        this.createMessageGroup("workspace-error", this.errorMessage, "Workspace")
      ];
    }

    if (this.repoStates.length === 0) {
      return [
        this.createMessageGroup("workspace-empty", "No GitHub repositories found", "Workspace")
      ];
    }

    return this.repoStates.map((repoState) => this.createRepoGroup(repoState));
  }

  private createRepoGroup(repoState: RepoState): GroupNode {
    const children: TreeNode[] = [];
    const visiblePullRequests = this.getVisiblePullRequests(repoState);

    if (repoState.errorMessage) {
      children.push({
        kind: "message",
        id: `${repoState.repo.workspacePath}-error`,
        label: repoState.errorMessage
      });
    } else if (repoState.pullRequests.length === 0) {
      children.push({
        kind: "message",
        id: `${repoState.repo.workspacePath}-empty`,
        label: "No open pull requests"
      });
    } else if (visiblePullRequests.length === 0) {
      children.push({
        kind: "message",
        id: `${repoState.repo.workspacePath}-filter-empty`,
        label: "No pull requests match the current author filter"
      });
    } else {
      children.push(
        ...visiblePullRequests.map((pullRequest) => ({
          kind: "pr" as const,
          id: `${repoState.repo.workspacePath}-pr-${pullRequest.number}`,
          repo: repoState.repo,
          pullRequest
        }))
      );
    }

    const descriptionParts: string[] = [];
    descriptionParts.push(`${repoState.repo.owner}/${repoState.repo.name}`);

    if (this.authorFilter) {
      descriptionParts.push(`author: ${this.authorFilter}`);
    }

    return {
      kind: "group",
      id: repoState.repo.workspacePath,
      label: repoState.repo.name,
      description: descriptionParts.join(" • "),
      icon: new vscode.ThemeIcon("repo"),
      collapsibleState: vscode.TreeItemCollapsibleState.Expanded,
      contextValue: "group",
      children
    };
  }

  private createMessageGroup(id: string, label: string, description: string): GroupNode {
    return {
      kind: "group",
      id,
      label,
      description,
      icon: new vscode.ThemeIcon("repo"),
      collapsibleState: vscode.TreeItemCollapsibleState.Expanded,
      contextValue: "group",
      children: [
        {
          kind: "message",
          id: `${id}-message`,
          label
        }
      ]
    };
  }

  private getVisiblePullRequests(repoState: RepoState): PullRequestSummary[] {
    if (!this.authorFilter) {
      return repoState.pullRequests;
    }

    return repoState.pullRequests.filter((pullRequest) => pullRequest.author === this.authorFilter);
  }
}

interface RepoState {
  repo: GitHubRepo;
  pullRequests: PullRequestSummary[];
  errorMessage?: string;
}

function formatRelativeTime(value: string): string {
  const timestamp = Date.parse(value);
  if (Number.isNaN(timestamp)) {
    return "unknown";
  }

  const diffMs = timestamp - Date.now();
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;

  if (Math.abs(diffMs) < hour) {
    return rtf.format(Math.round(diffMs / minute), "minute");
  }

  if (Math.abs(diffMs) < day) {
    return rtf.format(Math.round(diffMs / hour), "hour");
  }

  return rtf.format(Math.round(diffMs / day), "day");
}

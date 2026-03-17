import * as vscode from "vscode";
import { fetchOpenPullRequests, GitHubRequestError, PullRequestSummary } from "./github";
import { detectCurrentGitHubRepo, GitHubRepo } from "./git";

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

  private repo?: GitHubRepo;
  private repoPullRequests: PullRequestSummary[] = [];
  private loading = false;
  private errorMessage?: string;

  async refresh(): Promise<void> {
    this.loading = true;
    this.errorMessage = undefined;
    this.onDidChangeTreeDataEmitter.fire(undefined);

    try {
      this.repo = await detectCurrentGitHubRepo();

      if (!this.repo) {
        this.repoPullRequests = [];
        this.errorMessage = "No GitHub remote found for the current workspace.";
        return;
      }

      const pullRequests = await fetchOpenPullRequests(this.repo);
      this.repoPullRequests = [...pullRequests].sort((left, right) => {
        return Date.parse(right.updatedAt) - Date.parse(left.updatedAt);
      });
    } catch (error) {
      this.repoPullRequests = [];
      this.errorMessage = error instanceof Error ? error.message : "Failed to load pull requests.";
      if (error instanceof GitHubRequestError) {
        this.onDidReceiveErrorEmitter.fire(error);
      }
    } finally {
      this.loading = false;
      this.onDidChangeTreeDataEmitter.fire(undefined);
    }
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
      command: "planner.openPullRequest",
      title: "Open Pull Request",
      arguments: [pullRequest.url]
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
    return [
      this.createPlaceholderGroup(
        "needs-review",
        "Needs Review",
        "Future-ready",
        "search"
      ),
      this.createPlaceholderGroup(
        "assigned-to-me",
        "Assigned to Me",
        "Future-ready",
        "account"
      ),
      this.createCurrentRepoGroup(),
      this.createPlaceholderGroup(
        "others",
        "Others",
        "Future-ready",
        "inbox"
      )
    ];
  }

  private createPlaceholderGroup(
    id: string,
    label: string,
    description: string,
    iconId: string
  ): GroupNode {
    return {
      kind: "group",
      id,
      label,
      description,
      icon: new vscode.ThemeIcon(iconId),
      collapsibleState: vscode.TreeItemCollapsibleState.Expanded,
      contextValue: "group",
      children: [
        {
          kind: "message",
          id: `${id}-coming-soon`,
          label: "Coming soon"
        }
      ]
    };
  }

  private createCurrentRepoGroup(): GroupNode {
    const children: TreeNode[] = [];

    if (this.loading) {
      children.push({
        kind: "message",
        id: "current-repo-loading",
        label: "Loading pull requests..."
      });
    } else if (this.errorMessage) {
      children.push({
        kind: "message",
        id: "current-repo-error",
        label: this.errorMessage
      });
    } else if (this.repoPullRequests.length === 0) {
      children.push({
        kind: "message",
        id: "current-repo-empty",
        label: "No open pull requests"
      });
    } else {
      children.push(
        ...this.repoPullRequests.map((pullRequest) => ({
          kind: "pr" as const,
          id: `pr-${pullRequest.number}`,
          pullRequest
        }))
      );
    }

    const description = this.repo ? `${this.repo.owner}/${this.repo.name}` : "Current repo";

    return {
      kind: "group",
      id: "from-current-repo",
      label: "From Current Repo",
      description,
      icon: new vscode.ThemeIcon("repo"),
      collapsibleState: vscode.TreeItemCollapsibleState.Expanded,
      contextValue: "group",
      children
    };
  }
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

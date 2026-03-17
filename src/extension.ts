import * as vscode from "vscode";
import { PullRequestSummary } from "./github";
import { checkoutPullRequestBranch, GitHubRepo } from "./git";
import { PullRequestTreeDataProvider } from "./prTreeDataProvider";
import { PullRequestDetailsViewProvider } from "./prDetailsViewProvider";

export function activate(context: vscode.ExtensionContext): void {
  const provider = new PullRequestTreeDataProvider();
  const detailsProvider = new PullRequestDetailsViewProvider();

  context.subscriptions.push(
    vscode.window.registerTreeDataProvider("githubPrInbox", provider),
    vscode.window.registerWebviewViewProvider("githubPrDetails", detailsProvider),
    vscode.commands.registerCommand("planner.refreshPullRequests", async () => {
      await provider.refresh();
    }),
    vscode.commands.registerCommand("planner.filterByAuthor", async () => {
      const authors = provider.getAvailableAuthors();
      if (authors.length === 0) {
        void vscode.window.showInformationMessage("No authors are available to filter yet.");
        return;
      }

      const selection = await vscode.window.showQuickPick(authors, {
        placeHolder: "Filter pull requests by author"
      });

      if (!selection) {
        return;
      }

      provider.setAuthorFilter(selection);
    }),
    vscode.commands.registerCommand("planner.clearAuthorFilter", async () => {
      provider.clearAuthorFilter();
    }),
    vscode.commands.registerCommand("planner.openPullRequestOnGitHub", async (value: unknown) => {
      const selection = getPullRequestSelection(value);
      if (!selection) {
        void vscode.window.showErrorMessage("Unable to resolve the selected pull request.");
        return;
      }

      await vscode.env.openExternal(vscode.Uri.parse(selection.pullRequest.url));
    }),
    vscode.commands.registerCommand("planner.openJiraTicket", async (value: unknown) => {
      const selection = getPullRequestSelection(value);
      if (!selection) {
        void vscode.window.showErrorMessage("Unable to resolve the selected pull request.");
        return;
      }

      const ticketId = extractTicketId(selection.pullRequest.title);
      if (!ticketId) {
        void vscode.window.showInformationMessage("No Jira ticket was found in this pull request title.");
        return;
      }

      const baseUrl = vscode.workspace.getConfiguration("planner").get<string>("jiraBaseUrl")?.trim();
      if (!baseUrl) {
        void vscode.window.showInformationMessage("planner.jiraBaseUrl is not configured.");
        return;
      }

      const jiraUrl = `${baseUrl.replace(/\/$/, "")}/browse/${ticketId}`;
      await vscode.env.openExternal(vscode.Uri.parse(jiraUrl));
    }),
    vscode.commands.registerCommand("planner.signInToGitHub", async () => {
      await vscode.authentication.getSession("github", ["repo"], { createIfNone: true });
      await provider.refresh();
    }),
    vscode.commands.registerCommand("planner.showPullRequestDetails", async (value: unknown) => {
      const selection = getPullRequestSelection(value);
      if (!selection) {
        void vscode.window.showErrorMessage("Unable to resolve the selected pull request.");
        return;
      }

      detailsProvider.showPullRequest(selection.pullRequest);
    }),
    vscode.commands.registerCommand("planner.checkoutPullRequestBranch", async (value: unknown) => {
      const selection = getPullRequestSelection(value);
      if (!selection) {
        void vscode.window.showErrorMessage("Unable to resolve the selected pull request.");
        return;
      }
      const { pullRequest, repo } = selection;

      const confirmation = await vscode.window.showWarningMessage(
        `Fetch and checkout PR #${pullRequest.number} as a local branch in ${repo.name}?`,
        { modal: true },
        "Checkout PR"
      );

      if (confirmation !== "Checkout PR") {
        return;
      }

      try {
        const branchName = await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: `Checking out PR #${pullRequest.number}`,
            cancellable: false
          },
          async () => checkoutPullRequestBranch(repo, pullRequest.number)
        );

        void vscode.window.showInformationMessage(`Checked out ${branchName}.`);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Failed to checkout pull request branch.";
        void vscode.window.showErrorMessage(message);
      }
    }),
    provider.onDidReceiveError(async (error) => {
      if (!error.shouldPromptForAuth) {
        return;
      }

      const choice = await vscode.window.showWarningMessage(
        error.message,
        "Sign In"
      );

      if (choice === "Sign In") {
        await vscode.commands.executeCommand("planner.signInToGitHub");
      }
    })
  );

  detailsProvider.clear();
  void provider.refresh();
}

export function deactivate(): void {}

function getPullRequestSelection(value: unknown): { pullRequest: PullRequestSummary; repo: GitHubRepo } | undefined {
  if (!value || typeof value !== "object") {
    return undefined;
  }

  if ("pullRequest" in value && "repo" in value) {
    const node = value as { pullRequest?: PullRequestSummary; repo?: GitHubRepo };
    if (node.pullRequest && node.repo) {
      return {
        pullRequest: node.pullRequest,
        repo: node.repo
      };
    }
  }

  return undefined;
}

function extractTicketId(title: string): string | undefined {
  const match = /\b([A-Z][A-Z0-9]+-\d+)\b/.exec(title);
  return match?.[1];
}

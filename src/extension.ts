import * as vscode from "vscode";
import { PullRequestSummary } from "./github";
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
    vscode.commands.registerCommand("planner.signInToGitHub", async () => {
      await vscode.authentication.getSession("github", ["repo"], { createIfNone: true });
      await provider.refresh();
    }),
    vscode.commands.registerCommand("planner.showPullRequestDetails", async (pullRequest: PullRequestSummary) => {
      detailsProvider.showPullRequest(pullRequest);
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

import * as vscode from "vscode";
import { GitHubRequestError } from "./github";
import { PullRequestTreeDataProvider } from "./prTreeDataProvider";

export function activate(context: vscode.ExtensionContext): void {
  const provider = new PullRequestTreeDataProvider();

  context.subscriptions.push(
    vscode.window.registerTreeDataProvider("githubPrInbox", provider),
    vscode.commands.registerCommand("planner.refreshPullRequests", async () => {
      await provider.refresh();
    }),
    vscode.commands.registerCommand("planner.signInToGitHub", async () => {
      await vscode.authentication.getSession("github", ["repo"], { createIfNone: true });
      await provider.refresh();
    }),
    vscode.commands.registerCommand("planner.openPullRequest", async (url: string) => {
      await vscode.env.openExternal(vscode.Uri.parse(url));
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

  void provider.refresh();
}

export function deactivate(): void {}

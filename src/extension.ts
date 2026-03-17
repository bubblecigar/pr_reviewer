import * as vscode from "vscode";
import { PullRequestTreeDataProvider } from "./prTreeDataProvider";

export function activate(context: vscode.ExtensionContext): void {
  const provider = new PullRequestTreeDataProvider();

  context.subscriptions.push(
    vscode.window.registerTreeDataProvider("githubPrInbox", provider),
    vscode.commands.registerCommand("planner.refreshPullRequests", async () => {
      await provider.refresh();
    }),
    vscode.commands.registerCommand("planner.openPullRequest", async (url: string) => {
      await vscode.env.openExternal(vscode.Uri.parse(url));
    })
  );

  void provider.refresh();
}

export function deactivate(): void {}

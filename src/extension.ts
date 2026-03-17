import * as vscode from "vscode";

export function activate(context: vscode.ExtensionContext): void {
  const disposable = vscode.commands.registerCommand("planner.helloWorld", () => {
    void vscode.window.showInformationMessage("Hello from Planner.");
  });

  context.subscriptions.push(disposable);
}

export function deactivate(): void {}

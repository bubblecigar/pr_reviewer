import * as vscode from "vscode";
import { PullRequestSummary } from "./github";

export class PullRequestDetailsViewProvider implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView;
  private selectedPullRequest?: PullRequestSummary;

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    view.webview.options = {
      enableCommandUris: true
    };
    this.render();
  }

  showPullRequest(pullRequest: PullRequestSummary): void {
    this.selectedPullRequest = pullRequest;
    this.render();
  }

  clear(): void {
    this.selectedPullRequest = undefined;
    this.render();
  }

  private render(): void {
    if (!this.view) {
      return;
    }

    const webview = this.view.webview;
    webview.html = this.selectedPullRequest ? renderPullRequestHtml(this.selectedPullRequest) : renderEmptyStateHtml();
  }
}

function renderEmptyStateHtml(): string {
  return renderDocument(`
    <div class="empty">
      <h2>PR Description</h2>
      <p>Select a pull request from the inbox to inspect its details here.</p>
    </div>
  `);
}

function renderPullRequestHtml(pullRequest: PullRequestSummary): string {
  const status = pullRequest.isDraft ? "Draft" : "Ready for review";
  const body = pullRequest.body?.trim() ? escapeHtml(pullRequest.body) : "<em>No description provided.</em>";
  const ticketId = extractTicketId(pullRequest.title);
  const ticketLink = ticketId ? getJiraTicketLink(ticketId) : undefined;
  const ticketMarkup = ticketId
    ? ticketLink
      ? `<p class="link-row"><a href="${escapeHtml(ticketLink)}">Open Jira ticket</a></p>`
      : `<p class="meta-line">${escapeHtml(ticketId)}</p>`
    : "";

  return renderDocument(`
    <article class="panel">
      <header class="header">
        <div class="eyebrow">#${pullRequest.number} • ${escapeHtml(status)}</div>
        <h2>${escapeHtml(pullRequest.title)}</h2>
        <div class="meta">
          <span>${escapeHtml(pullRequest.author)}</span>
          <span>Updated ${escapeHtml(formatDateTime(pullRequest.updatedAt))}</span>
        </div>
        ${ticketMarkup}
        <p class="link-row">
          <a href="${escapeHtml(pullRequest.url)}">Open on GitHub</a>
        </p>
      </header>
      <section class="body">
        ${body.replace(/\n/g, "<br>")}
      </section>
    </article>
  `);
}

function renderDocument(content: string): string {
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <style>
      :root {
        color-scheme: light dark;
      }

      body {
        font-family: var(--vscode-font-family);
        color: var(--vscode-foreground);
        background: var(--vscode-sideBar-background);
        margin: 0;
        padding: 16px;
      }

      .panel,
      .empty {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }

      .eyebrow {
        color: var(--vscode-descriptionForeground);
        font-size: 12px;
        text-transform: uppercase;
        letter-spacing: 0.08em;
      }

      h2 {
        margin: 0;
        font-size: 20px;
        line-height: 1.3;
      }

      .meta {
        display: flex;
        flex-direction: column;
        gap: 4px;
        color: var(--vscode-descriptionForeground);
      }

      .meta-line {
        color: var(--vscode-descriptionForeground);
      }

      .link-row {
        margin: 0;
      }

      a {
        color: var(--vscode-textLink-foreground);
        text-decoration: none;
      }

      a:hover {
        text-decoration: underline;
      }

      .body {
        border-top: 1px solid var(--vscode-panel-border);
        padding-top: 12px;
        line-height: 1.6;
        white-space: normal;
        overflow-wrap: anywhere;
      }

      p {
        margin: 0;
      }
    </style>
  </head>
  <body>${content}</body>
</html>`;
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function extractTicketId(title: string): string | undefined {
  const match = /\b([A-Z][A-Z0-9]+-\d+)\b/.exec(title);
  return match?.[1];
}

function getJiraTicketLink(ticketId: string): string | undefined {
  const baseUrl = vscode.workspace.getConfiguration("planner").get<string>("jiraBaseUrl")?.trim();
  if (!baseUrl) {
    return undefined;
  }

  return `${baseUrl.replace(/\/$/, "")}/browse/${ticketId}`;
}

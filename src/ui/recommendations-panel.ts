import * as vscode from 'vscode';
import { Recommendation, Severity } from '../llm/types';
import { IRecommendationsPanel, RecommendationTreeItem } from './types';

class RecommendationItem extends vscode.TreeItem implements RecommendationTreeItem {
  recommendation: Recommendation;
  children?: RecommendationTreeItem[];

  constructor(recommendation: Recommendation) {
    super(
      recommendation.title,
      recommendation.autoFix
        ? vscode.TreeItemCollapsibleState.Collapsed
        : vscode.TreeItemCollapsibleState.None
    );

    this.recommendation = recommendation;
    this.description = recommendation.description.substring(0, 100);
    this.tooltip = this.buildTooltip(recommendation);
    this.iconPath = this.getIcon(recommendation.severity);
    this.contextValue = recommendation.autoFix ? 'recommendationWithFix' : 'recommendation';

    if (recommendation.lineNumber) {
      this.command = {
        command: 'edwCopilot.goToLine',
        title: 'Go to Line',
        arguments: [recommendation.lineNumber],
      };
    }
  }

  private buildTooltip(rec: Recommendation): vscode.MarkdownString {
    const md = new vscode.MarkdownString();
    md.appendMarkdown(`**${rec.title}**\n\n`);
    md.appendMarkdown(`${rec.description}\n\n`);

    if (rec.suggestion) {
      md.appendMarkdown(`**Suggestion:** ${rec.suggestion}\n\n`);
    }

    if (rec.lineNumber) {
      md.appendMarkdown(`*Line ${rec.lineNumber}*`);
    }

    return md;
  }

  private getIcon(severity: Severity): vscode.ThemeIcon {
    switch (severity) {
      case 'error':
      case 'critical':
        return new vscode.ThemeIcon('error', new vscode.ThemeColor('errorForeground'));
      case 'warning':
        return new vscode.ThemeIcon('warning', new vscode.ThemeColor('editorWarning.foreground'));
      case 'info':
      default:
        return new vscode.ThemeIcon('info', new vscode.ThemeColor('editorInfo.foreground'));
    }
  }
}

class CategoryItem extends vscode.TreeItem {
  children: RecommendationItem[];

  constructor(label: string, recommendations: Recommendation[]) {
    super(label, vscode.TreeItemCollapsibleState.Expanded);
    this.children = recommendations.map(r => new RecommendationItem(r));
    this.description = `${recommendations.length} item${recommendations.length !== 1 ? 's' : ''}`;
    this.iconPath = new vscode.ThemeIcon('folder');
  }
}

export class RecommendationsPanel
  implements IRecommendationsPanel, vscode.TreeDataProvider<vscode.TreeItem> {
  private recommendations: Recommendation[] = [];
  private _onDidChangeTreeData = new vscode.EventEmitter<vscode.TreeItem | undefined | null | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  constructor() {}

  setRecommendations(recommendations: Recommendation[]): void {
    this.recommendations = recommendations;
    this._onDidChangeTreeData.fire();
  }

  clear(): void {
    this.recommendations = [];
    this._onDidChangeTreeData.fire();
  }

  getRecommendations(): Recommendation[] {
    return [...this.recommendations];
  }

  getTreeItem(element: vscode.TreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(element?: vscode.TreeItem): Thenable<vscode.TreeItem[]> {
    if (!element) {
      // Root level - group by type
      return Promise.resolve(this.getRootItems());
    }

    if (element instanceof CategoryItem) {
      return Promise.resolve(element.children);
    }

    return Promise.resolve([]);
  }

  private getRootItems(): vscode.TreeItem[] {
    if (this.recommendations.length === 0) {
      return [this.createEmptyItem()];
    }

    // Group by type
    const grouped = new Map<string, Recommendation[]>();

    for (const rec of this.recommendations) {
      const type = this.formatType(rec.type);
      if (!grouped.has(type)) {
        grouped.set(type, []);
      }
      grouped.get(type)!.push(rec);
    }

    // Sort by severity within each group
    for (const recs of grouped.values()) {
      recs.sort((a, b) => this.severityOrder(a.severity) - this.severityOrder(b.severity));
    }

    // Create category items
    const items: vscode.TreeItem[] = [];
    const typeOrder = ['Performance', 'Security', 'Standards', 'Best Practice', 'Optimization', 'Readability'];

    for (const type of typeOrder) {
      const recs = grouped.get(type);
      if (recs && recs.length > 0) {
        items.push(new CategoryItem(type, recs));
      }
    }

    // Add any remaining categories
    for (const [type, recs] of grouped) {
      if (!typeOrder.includes(type)) {
        items.push(new CategoryItem(type, recs));
      }
    }

    return items;
  }

  private createEmptyItem(): vscode.TreeItem {
    const item = new vscode.TreeItem('No recommendations');
    item.description = 'Analyze a SQL file to see recommendations';
    item.iconPath = new vscode.ThemeIcon('check');
    return item;
  }

  private formatType(type: string): string {
    return type
      .split('-')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ');
  }

  private severityOrder(severity: Severity): number {
    switch (severity) {
      case 'critical':
        return 0;
      case 'error':
        return 1;
      case 'warning':
        return 2;
      case 'info':
      default:
        return 3;
    }
  }

  getParent(_element: vscode.TreeItem): vscode.ProviderResult<vscode.TreeItem> {
    return null;
  }
}

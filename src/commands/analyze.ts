import * as vscode from 'vscode';
import { QueryAnalyzer } from '../analysis/query-analyzer';
import { StandardsChecker } from '../standards/standards-checker';
import { DiagnosticsProvider } from '../ui/diagnostics';
import { RecommendationsPanel } from '../ui/recommendations-panel';
import { LLMGateway } from '../llm/llm-gateway';
import { logger } from '../utils/logger';
import { AnalyzeOptions } from './types';

export class AnalyzeCommand {
  private queryAnalyzer: QueryAnalyzer;
  private standardsChecker: StandardsChecker;
  private diagnosticsProvider: DiagnosticsProvider;
  private recommendationsPanel: RecommendationsPanel;
  private llmGateway: LLMGateway;

  constructor(
    queryAnalyzer: QueryAnalyzer,
    standardsChecker: StandardsChecker,
    diagnosticsProvider: DiagnosticsProvider,
    recommendationsPanel: RecommendationsPanel,
    llmGateway: LLMGateway
  ) {
    this.queryAnalyzer = queryAnalyzer;
    this.standardsChecker = standardsChecker;
    this.diagnosticsProvider = diagnosticsProvider;
    this.recommendationsPanel = recommendationsPanel;
    this.llmGateway = llmGateway;
  }

  async analyzeCurrentDocument(options: AnalyzeOptions = {}): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      void vscode.window.showWarningMessage('No active SQL file to analyze');
      return;
    }

    const document = editor.document;
    if (!this.isSqlDocument(document)) {
      void vscode.window.showWarningMessage('Current file is not a SQL file');
      return;
    }

    await this.analyzeDocument(document, options);
  }

  async analyzeDocument(
    document: vscode.TextDocument,
    options: AnalyzeOptions = {}
  ): Promise<void> {
    const sql = document.getText();
    const fileName = document.fileName;

    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Analyzing SQL...',
        cancellable: true,
      },
      async (progress, token) => {
        try {
          progress.report({ message: 'Checking standards...', increment: 20 });

          // Run standards check
          const violations = await this.standardsChecker.checkSQL(sql, fileName);

          if (token.isCancellationRequested) {
            return;
          }

          progress.report({ message: 'Analyzing query structure...', increment: 30 });

          // Run query analysis
          const analysis = await this.queryAnalyzer.analyze(sql);

          if (token.isCancellationRequested) {
            return;
          }

          progress.report({ message: 'Getting AI recommendations...', increment: 30 });

          // Get AI recommendations
          const aiResponse = await this.llmGateway.analyze({
            sql,
            requestType: 'analyze',
          });

          if (token.isCancellationRequested) {
            return;
          }

          progress.report({ message: 'Updating diagnostics...', increment: 20 });

          // Update diagnostics
          this.diagnosticsProvider.update(document, violations);

          // Update recommendations panel
          this.recommendationsPanel.setRecommendations(aiResponse.recommendations);

          // Show summary
          const errorCount = violations.filter(v => v.severity === 'error').length;
          const warningCount = violations.filter(v => v.severity === 'warning').length;

          let message = `Analysis complete: ${errorCount} errors, ${warningCount} warnings`;
          if (analysis.complexity) {
            message += ` | Complexity: ${analysis.complexity.score}/100 (${analysis.complexity.level})`;
          }

          if (errorCount > 0) {
            void vscode.window.showErrorMessage(message, 'Show Problems').then(action => {
              if (action === 'Show Problems') {
                void vscode.commands.executeCommand('workbench.actions.view.problems');
              }
            });
          } else if (warningCount > 0) {
            void vscode.window.showWarningMessage(message, 'Show Problems').then(action => {
              if (action === 'Show Problems') {
                void vscode.commands.executeCommand('workbench.actions.view.problems');
              }
            });
          } else {
            void vscode.window.showInformationMessage(message);
          }

          // Show recommendations panel if requested
          if (options.showPanel && aiResponse.recommendations.length > 0) {
            void vscode.commands.executeCommand('edwCopilot.recommendations.focus');
          }

          // Auto-fix if requested
          if (options.autoFix && violations.some(v => v.fix)) {
            const fixableCount = violations.filter(v => v.fix).length;
            const applyFixes = await vscode.window.showQuickPick(
              ['Yes', 'No'],
              { placeHolder: `Apply ${fixableCount} auto-fixes?` }
            );

            if (applyFixes === 'Yes') {
              await this.applyAutoFixes(document, violations);
            }
          }

          logger.info('Analysis completed', {
            file: fileName,
            errors: errorCount,
            warnings: warningCount,
            recommendations: aiResponse.recommendations.length,
          });
        } catch (error) {
          logger.error('Analysis failed', error);
          void vscode.window.showErrorMessage(
            `Analysis failed: ${error instanceof Error ? error.message : 'Unknown error'}`
          );
        }
      }
    );
  }

  async analyzeSelection(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      void vscode.window.showWarningMessage('No active editor');
      return;
    }

    const selection = editor.selection;
    if (selection.isEmpty) {
      void vscode.window.showWarningMessage('No SQL selected');
      return;
    }

    const sql = editor.document.getText(selection);

    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Analyzing selection...',
        cancellable: false,
      },
      async () => {
        try {
          const analysis = await this.queryAnalyzer.analyze(sql);
          const aiResponse = await this.llmGateway.analyze({
            sql,
            requestType: 'analyze',
          });

          // Show analysis in a quick pick or webview
          const items: vscode.QuickPickItem[] = [];

          if (analysis.complexity) {
            items.push({
              label: '$(dashboard) Complexity',
              description: `${analysis.complexity.score}/100 (${analysis.complexity.level})`,
              detail: analysis.complexity.factors.join(', '),
            });
          }

          if (analysis.issues && analysis.issues.length > 0) {
            for (const issue of analysis.issues) {
              items.push({
                label: `$(${issue.severity === 'error' ? 'error' : 'warning'}) ${issue.type}`,
                description: issue.message,
                detail: issue.suggestion,
              });
            }
          }

          for (const rec of aiResponse.recommendations) {
            items.push({
              label: `$(lightbulb) ${rec.title}`,
              description: rec.category,
              detail: rec.description,
            });
          }

          if (items.length === 0) {
            void vscode.window.showInformationMessage('No issues found in selection');
          } else {
            await vscode.window.showQuickPick(items, {
              title: 'Analysis Results',
              placeHolder: 'Review analysis findings',
            });
          }
        } catch (error) {
          logger.error('Selection analysis failed', error);
          void vscode.window.showErrorMessage('Analysis failed');
        }
      }
    );
  }

  private async applyAutoFixes(
    document: vscode.TextDocument,
    violations: { fix?: (sql: string, violation: unknown) => Promise<string>; rule: string }[]
  ): Promise<void> {
    const edit = new vscode.WorkspaceEdit();
    let currentText = document.getText();
    let fixCount = 0;

    for (const violation of violations) {
      if (violation.fix) {
        try {
          const fixedText = await violation.fix(currentText, violation);
          if (fixedText !== currentText) {
            currentText = fixedText;
            fixCount++;
          }
        } catch (error) {
          logger.warn(`Failed to apply fix for ${violation.rule}`, error);
        }
      }
    }

    if (fixCount > 0) {
      const fullRange = new vscode.Range(
        document.positionAt(0),
        document.positionAt(document.getText().length)
      );
      edit.replace(document.uri, fullRange, currentText);
      await vscode.workspace.applyEdit(edit);
      void vscode.window.showInformationMessage(`Applied ${fixCount} fixes`);
    }
  }

  private isSqlDocument(document: vscode.TextDocument): boolean {
    return (
      document.languageId === 'sql' ||
      document.languageId === 'snowflake-sql' ||
      document.fileName.endsWith('.sql')
    );
  }
}

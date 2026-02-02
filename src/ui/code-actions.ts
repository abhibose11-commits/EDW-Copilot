import * as vscode from 'vscode';
import { StandardsChecker } from '../standards/standards-checker';
import { Violation } from '../standards/types';
import { logger } from '../utils/logger';

export class SQLCodeActionsProvider implements vscode.CodeActionProvider {
  private standardsChecker: StandardsChecker;

  constructor(standardsChecker: StandardsChecker) {
    this.standardsChecker = standardsChecker;
  }

  static readonly providedCodeActionKinds = [
    vscode.CodeActionKind.QuickFix,
    vscode.CodeActionKind.Refactor,
  ];

  provideCodeActions(
    document: vscode.TextDocument,
    range: vscode.Range | vscode.Selection,
    context: vscode.CodeActionContext,
    token: vscode.CancellationToken
  ): vscode.ProviderResult<(vscode.CodeAction | vscode.Command)[]> {
    const actions: vscode.CodeAction[] = [];

    // Add quick fixes for diagnostics
    for (const diagnostic of context.diagnostics) {
      if (diagnostic.source === 'EDW Copilot' || diagnostic.source === 'SQLFluff') {
        const fix = this.createQuickFix(document, diagnostic);
        if (fix) {
          actions.push(fix);
        }
      }
    }

    // Add refactor actions for selection
    if (!range.isEmpty) {
      actions.push(...this.getRefactorActions(document, range));
    }

    return actions;
  }

  private createQuickFix(
    document: vscode.TextDocument,
    diagnostic: vscode.Diagnostic
  ): vscode.CodeAction | undefined {
    // Try to find fix suggestion from rule
    const ruleId = diagnostic.code?.toString();
    if (!ruleId) {
      return undefined;
    }

    const action = new vscode.CodeAction(
      `Fix: ${diagnostic.message.split(']')[1]?.trim() || diagnostic.message}`,
      vscode.CodeActionKind.QuickFix
    );

    action.diagnostics = [diagnostic];
    action.isPreferred = true;

    // Create command to apply fix
    action.command = {
      command: 'edwCopilot.applyQuickFix',
      title: 'Apply Quick Fix',
      arguments: [document.uri, diagnostic.range, ruleId],
    };

    return action;
  }

  private getRefactorActions(
    document: vscode.TextDocument,
    range: vscode.Range
  ): vscode.CodeAction[] {
    const actions: vscode.CodeAction[] = [];
    const selectedText = document.getText(range);

    // Extract to CTE
    if (this.isSelectStatement(selectedText)) {
      const extractCTE = new vscode.CodeAction(
        'Extract to CTE',
        vscode.CodeActionKind.RefactorExtract
      );
      extractCTE.command = {
        command: 'edwCopilot.extractToCTE',
        title: 'Extract to CTE',
        arguments: [document.uri, range],
      };
      actions.push(extractCTE);
    }

    // Optimize selected SQL
    const optimizeAction = new vscode.CodeAction(
      'Optimize selected SQL',
      vscode.CodeActionKind.Refactor
    );
    optimizeAction.command = {
      command: 'edwCopilot.optimizeSelection',
      title: 'Optimize SQL',
      arguments: [document.uri, range],
    };
    actions.push(optimizeAction);

    // Analyze selected SQL
    const analyzeAction = new vscode.CodeAction(
      'Analyze selected SQL',
      vscode.CodeActionKind.Refactor
    );
    analyzeAction.command = {
      command: 'edwCopilot.analyzeSelection',
      title: 'Analyze SQL',
      arguments: [document.uri, range],
    };
    actions.push(analyzeAction);

    // Format selected SQL
    const formatAction = new vscode.CodeAction(
      'Format selected SQL',
      vscode.CodeActionKind.RefactorRewrite
    );
    formatAction.command = {
      command: 'edwCopilot.formatSelection',
      title: 'Format SQL',
      arguments: [document.uri, range],
    };
    actions.push(formatAction);

    return actions;
  }

  private isSelectStatement(text: string): boolean {
    const trimmed = text.trim().toUpperCase();
    return (
      trimmed.startsWith('SELECT') ||
      trimmed.startsWith('WITH') ||
      trimmed.startsWith('(SELECT')
    );
  }
}

export function registerCodeActions(
  context: vscode.ExtensionContext,
  standardsChecker: StandardsChecker
): void {
  const provider = new SQLCodeActionsProvider(standardsChecker);

  context.subscriptions.push(
    vscode.languages.registerCodeActionsProvider(
      ['sql', 'snowflake-sql'],
      provider,
      {
        providedCodeActionKinds: SQLCodeActionsProvider.providedCodeActionKinds,
      }
    )
  );

  // Register the applyQuickFix command
  context.subscriptions.push(
    vscode.commands.registerCommand(
      'edwCopilot.applyQuickFix',
      async (uri: vscode.Uri, range: vscode.Range, ruleId: string) => {
        const document = await vscode.workspace.openTextDocument(uri);
        const text = document.getText();

        // Get the rule and apply fix
        const rule = standardsChecker.getRule(ruleId);
        if (rule?.fix) {
          // Create a mock violation for the fix
          const violation: Violation = {
            rule: ruleId,
            ruleName: rule.name,
            message: '',
            severity: 'warning',
            line: range.start.line + 1,
            source: 'honeywell',
            category: rule.category,
          };

          try {
            const fixedText = await rule.fix(text, violation);
            const edit = new vscode.WorkspaceEdit();
            const fullRange = new vscode.Range(
              document.positionAt(0),
              document.positionAt(text.length)
            );
            edit.replace(uri, fullRange, fixedText);
            await vscode.workspace.applyEdit(edit);
          } catch (error) {
            logger.error('Failed to apply quick fix', error);
            void vscode.window.showErrorMessage('Failed to apply fix');
          }
        }
      }
    )
  );

  // Register extractToCTE command
  context.subscriptions.push(
    vscode.commands.registerCommand(
      'edwCopilot.extractToCTE',
      async (uri: vscode.Uri, range: vscode.Range) => {
        const document = await vscode.workspace.openTextDocument(uri);
        const selectedText = document.getText(range);

        const cteName = await vscode.window.showInputBox({
          prompt: 'Enter CTE name',
          placeHolder: 'my_cte',
          validateInput: (value) => {
            if (!value) return 'CTE name is required';
            if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(value)) {
              return 'Invalid identifier';
            }
            return null;
          },
        });

        if (!cteName) {
          return;
        }

        const cteDefinition = `WITH ${cteName} AS (\n${selectedText}\n)\n`;
        const replacement = cteName;

        const edit = new vscode.WorkspaceEdit();

        // Check if there's already a WITH clause
        const fullText = document.getText();
        const hasWithClause = /^\s*WITH\s+/im.test(fullText);

        if (hasWithClause) {
          // Add to existing WITH clause
          const withMatch = fullText.match(/^\s*WITH\s+/im);
          if (withMatch) {
            const insertPos = document.positionAt(withMatch.index! + withMatch[0].length);
            edit.insert(uri, insertPos, `${cteName} AS (\n${selectedText}\n),\n`);
            edit.replace(uri, range, cteName);
          }
        } else {
          // Add new WITH clause at the start
          edit.insert(uri, new vscode.Position(0, 0), cteDefinition);
          edit.replace(uri, range, cteName);
        }

        await vscode.workspace.applyEdit(edit);
      }
    )
  );
}

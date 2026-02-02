import * as vscode from 'vscode';
import { Violation } from '../standards/types';
import { IDiagnosticsProvider } from './types';

export class DiagnosticsProvider implements IDiagnosticsProvider {
  private collection: vscode.DiagnosticCollection;

  constructor() {
    this.collection = vscode.languages.createDiagnosticCollection('edwCopilot');
  }

  update(document: vscode.TextDocument, violations: Violation[]): void {
    const diagnostics: vscode.Diagnostic[] = violations.map(v =>
      this.createDiagnostic(v, document)
    );

    this.collection.set(document.uri, diagnostics);
  }

  private createDiagnostic(violation: Violation, document: vscode.TextDocument): vscode.Diagnostic {
    const line = Math.max(0, (violation.line || 1) - 1);
    const column = Math.max(0, (violation.column || 1) - 1);
    const endLine = violation.endLine ? violation.endLine - 1 : line;
    const endColumn = violation.endColumn || document.lineAt(endLine).text.length;

    const range = new vscode.Range(line, column, endLine, endColumn);

    const severity = this.mapSeverity(violation.severity);

    const diagnostic = new vscode.Diagnostic(
      range,
      `[${violation.rule}] ${violation.message}`,
      severity
    );

    diagnostic.source = violation.source === 'sqlfluff' ? 'SQLFluff' : 'EDW Copilot';
    diagnostic.code = violation.rule;

    // Add related information if fix is available
    if (violation.fix) {
      diagnostic.tags = [];
      // Mark as auto-fixable by adding a code action
    }

    return diagnostic;
  }

  private mapSeverity(severity: string): vscode.DiagnosticSeverity {
    switch (severity) {
      case 'error':
        return vscode.DiagnosticSeverity.Error;
      case 'warning':
        return vscode.DiagnosticSeverity.Warning;
      case 'info':
      default:
        return vscode.DiagnosticSeverity.Information;
    }
  }

  clear(document?: vscode.TextDocument): void {
    if (document) {
      this.collection.delete(document.uri);
    } else {
      this.collection.clear();
    }
  }

  getDiagnostics(uri: vscode.Uri): vscode.Diagnostic[] {
    return this.collection.get(uri) || [];
  }

  dispose(): void {
    this.collection.dispose();
  }
}

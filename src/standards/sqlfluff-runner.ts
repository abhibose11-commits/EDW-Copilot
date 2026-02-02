import * as cp from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { Violation, SQLFluffResult, SQLFluffViolation, FormatResult } from './types';
import { logger } from '../utils/logger';
import { configManager } from '../utils/config';

export class SQLFluffRunner {
  private dialect: string;
  private tempDir: string;

  constructor(dialect?: string) {
    this.dialect = dialect || configManager.getFormattingConfig().dialect;
    this.tempDir = os.tmpdir();
  }

  async isAvailable(): Promise<boolean> {
    try {
      const result = await this.runCommand(['--version']);
      return result.includes('sqlfluff');
    } catch {
      return false;
    }
  }

  async lint(sql: string): Promise<Violation[]> {
    const tempFile = await this.createTempFile(sql);

    try {
      const args = [
        'lint',
        '--dialect', this.dialect,
        '--format', 'json',
        tempFile,
      ];

      const output = await this.runCommand(args);
      const results = this.parseLintOutput(output);

      return results.map(v => this.convertToViolation(v));
    } catch (error) {
      // SQLFluff returns non-zero exit code when violations found
      if (error instanceof Error && 'stdout' in error) {
        const stdout = (error as { stdout: string }).stdout;
        try {
          const results = this.parseLintOutput(stdout);
          return results.map(v => this.convertToViolation(v));
        } catch {
          logger.error('Failed to parse SQLFluff output', error);
        }
      }
      return [];
    } finally {
      await this.deleteTempFile(tempFile);
    }
  }

  async format(sql: string): Promise<FormatResult> {
    const tempFile = await this.createTempFile(sql);

    try {
      const args = [
        'fix',
        '--dialect', this.dialect,
        '--force',
        tempFile,
      ];

      await this.runCommand(args);

      // Read the formatted file
      const formatted = fs.readFileSync(tempFile, 'utf-8');

      return {
        formatted,
        changed: formatted !== sql,
        changeCount: this.countChanges(sql, formatted),
      };
    } catch (error) {
      logger.error('SQLFluff format failed', error);
      return {
        formatted: sql,
        changed: false,
        changeCount: 0,
      };
    } finally {
      await this.deleteTempFile(tempFile);
    }
  }

  async parse(sql: string): Promise<boolean> {
    const tempFile = await this.createTempFile(sql);

    try {
      const args = [
        'parse',
        '--dialect', this.dialect,
        tempFile,
      ];

      await this.runCommand(args);
      return true;
    } catch {
      return false;
    } finally {
      await this.deleteTempFile(tempFile);
    }
  }

  private async createTempFile(sql: string): Promise<string> {
    const tempFile = path.join(this.tempDir, `edw_copilot_${Date.now()}.sql`);
    fs.writeFileSync(tempFile, sql, 'utf-8');
    return tempFile;
  }

  private async deleteTempFile(filePath: string): Promise<void> {
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch {
      // Ignore cleanup errors
    }
  }

  private runCommand(args: string[]): Promise<string> {
    return new Promise((resolve, reject) => {
      const process = cp.spawn('sqlfluff', args, {
        shell: true,
        windowsHide: true,
      });

      let stdout = '';
      let stderr = '';

      process.stdout?.on('data', (data) => {
        stdout += data.toString();
      });

      process.stderr?.on('data', (data) => {
        stderr += data.toString();
      });

      process.on('close', (code) => {
        if (code === 0) {
          resolve(stdout);
        } else {
          const error = new Error(`SQLFluff exited with code ${code}: ${stderr}`);
          (error as Error & { stdout: string; stderr: string }).stdout = stdout;
          (error as Error & { stdout: string; stderr: string }).stderr = stderr;
          reject(error);
        }
      });

      process.on('error', (err) => {
        reject(new Error(`Failed to run SQLFluff: ${err.message}`));
      });
    });
  }

  private parseLintOutput(output: string): SQLFluffViolation[] {
    try {
      const data = JSON.parse(output);

      if (Array.isArray(data) && data.length > 0 && data[0].violations) {
        return data[0].violations.map((v: Record<string, unknown>) => ({
          code: String(v.code || ''),
          description: String(v.description || ''),
          line: Number(v.start_line_no || v.line_no || 0),
          column: Number(v.start_line_pos || v.line_pos || 0),
          endLine: v.end_line_no ? Number(v.end_line_no) : undefined,
          endColumn: v.end_line_pos ? Number(v.end_line_pos) : undefined,
        }));
      }

      return [];
    } catch (error) {
      logger.debug('Failed to parse SQLFluff JSON output', output);
      return [];
    }
  }

  private convertToViolation(sfViolation: SQLFluffViolation): Violation {
    return {
      rule: sfViolation.code,
      ruleName: sfViolation.code,
      message: sfViolation.description,
      severity: this.getSeverity(sfViolation.code),
      line: sfViolation.line,
      column: sfViolation.column,
      endLine: sfViolation.endLine,
      endColumn: sfViolation.endColumn,
      source: 'sqlfluff',
      category: this.getCategory(sfViolation.code),
    };
  }

  private getSeverity(code: string): 'info' | 'warning' | 'error' {
    // L0xx rules are typically layout/formatting - less severe
    if (/^L0/.test(code)) {
      return 'info';
    }
    // L01x-L02x are typically style - warning
    if (/^L0[12]/.test(code)) {
      return 'warning';
    }
    // L03x+ are more serious
    return 'warning';
  }

  private getCategory(code: string): 'naming' | 'structure' | 'formatting' | 'best-practice' {
    // L01x - indentation
    // L02x - whitespace
    // L03x - operators
    // L04x - identifiers
    // L05x - keywords
    if (/^L0[123]/.test(code)) {
      return 'formatting';
    }
    if (/^L04/.test(code)) {
      return 'naming';
    }
    return 'best-practice';
  }

  private countChanges(original: string, formatted: string): number {
    const originalLines = original.split('\n');
    const formattedLines = formatted.split('\n');
    let changes = 0;

    const maxLines = Math.max(originalLines.length, formattedLines.length);
    for (let i = 0; i < maxLines; i++) {
      if (originalLines[i] !== formattedLines[i]) {
        changes++;
      }
    }

    return changes;
  }

  setDialect(dialect: string): void {
    this.dialect = dialect;
  }
}

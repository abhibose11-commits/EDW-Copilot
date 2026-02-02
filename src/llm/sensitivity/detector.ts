import {
  DataSensitivity,
  SensitivityDetectionResult,
  DetectedPattern,
  PatternLocation,
  PIIType,
} from '../types';
import { PII_PATTERNS, SENSITIVE_IDENTIFIERS, INTERNAL_KEYWORDS } from './patterns';
import { logger } from '../../utils/logger';

export class SensitivityDetector {
  detect(sql: string): SensitivityDetectionResult {
    const patterns: DetectedPattern[] = [];
    let maxSensitivity: DataSensitivity = 'public';

    // Check for PII patterns
    for (const patternDef of PII_PATTERNS) {
      const matches = this.findMatches(sql, patternDef.pattern, patternDef.type);
      if (matches.length > 0) {
        patterns.push({
          type: patternDef.type,
          count: matches.length,
          locations: matches,
        });

        // SSN, credit cards, API keys, passwords, private keys are restricted
        if (['ssn', 'credit_card', 'api_key', 'password', 'private_key'].includes(patternDef.type)) {
          maxSensitivity = 'restricted';
        }
      }
    }

    // Check for sensitive identifiers in table/column names
    for (const identifier of SENSITIVE_IDENTIFIERS) {
      if (identifier.pattern.test(sql)) {
        if (identifier.sensitivity === 'restricted') {
          maxSensitivity = 'restricted';
        } else if (identifier.sensitivity === 'confidential' && maxSensitivity !== 'restricted') {
          maxSensitivity = 'confidential';
        }
      }
    }

    // Check for internal keywords
    if (maxSensitivity === 'public') {
      for (const keyword of INTERNAL_KEYWORDS) {
        if (keyword.test(sql)) {
          maxSensitivity = 'internal';
          break;
        }
      }
    }

    logger.debug(`Sensitivity detection complete: ${maxSensitivity}, ${patterns.length} patterns found`);

    return {
      sensitivity: maxSensitivity,
      patterns,
      shouldMask: maxSensitivity === 'restricted' || patterns.length > 0,
    };
  }

  private findMatches(sql: string, pattern: RegExp, type: PIIType): PatternLocation[] {
    const locations: PatternLocation[] = [];
    const lines = sql.split('\n');
    let charIndex = 0;

    for (let lineNum = 0; lineNum < lines.length; lineNum++) {
      const line = lines[lineNum];
      let match: RegExpExecArray | null;

      // Reset the pattern for each line since we're using global flag
      const linePattern = new RegExp(pattern.source, pattern.flags);

      while ((match = linePattern.exec(line)) !== null) {
        locations.push({
          line: lineNum + 1,
          column: match.index + 1,
          length: match[0].length,
          masked: this.maskValue(match[0], type),
        });
      }

      charIndex += line.length + 1; // +1 for newline
    }

    return locations;
  }

  private maskValue(value: string, type: PIIType): string {
    switch (type) {
      case 'ssn':
        return `XXX-XX-${value.replace(/\D/g, '').slice(-4)}`;
      case 'credit_card':
        return `XXXX-XXXX-XXXX-${value.replace(/\D/g, '').slice(-4)}`;
      case 'email': {
        const parts = value.split('@');
        if (parts.length === 2) {
          return `${parts[0][0]}***@${parts[1]}`;
        }
        return '***@***';
      }
      case 'phone':
        return `***-***-${value.replace(/\D/g, '').slice(-4)}`;
      case 'api_key':
      case 'password':
      case 'private_key':
        return '[REDACTED]';
      case 'employee_id':
        return `XX${value.slice(-4)}`;
      case 'ip_address':
        return '*.*.*.***';
      default:
        return value.replace(/./g, '*');
    }
  }

  getSensitivityLevel(patterns: DetectedPattern[]): DataSensitivity {
    const restrictedTypes: PIIType[] = ['ssn', 'credit_card', 'api_key', 'password', 'private_key'];
    const confidentialTypes: PIIType[] = ['employee_id', 'phone'];
    const internalTypes: PIIType[] = ['email', 'ip_address'];

    for (const pattern of patterns) {
      if (restrictedTypes.includes(pattern.type)) {
        return 'restricted';
      }
    }

    for (const pattern of patterns) {
      if (confidentialTypes.includes(pattern.type)) {
        return 'confidential';
      }
    }

    for (const pattern of patterns) {
      if (internalTypes.includes(pattern.type)) {
        return 'internal';
      }
    }

    return 'public';
  }

  hasRestrictedData(sql: string): boolean {
    const result = this.detect(sql);
    return result.sensitivity === 'restricted';
  }

  hasConfidentialData(sql: string): boolean {
    const result = this.detect(sql);
    return result.sensitivity === 'confidential' || result.sensitivity === 'restricted';
  }
}

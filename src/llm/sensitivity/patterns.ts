import { PIIType } from '../types';

export interface PatternDefinition {
  type: PIIType;
  pattern: RegExp;
  description: string;
  maskChar: string;
}

export const PII_PATTERNS: PatternDefinition[] = [
  {
    type: 'ssn',
    pattern: /\b\d{3}[-\s]?\d{2}[-\s]?\d{4}\b/g,
    description: 'Social Security Number',
    maskChar: 'X',
  },
  {
    type: 'credit_card',
    pattern: /\b(?:\d{4}[-\s]?){3}\d{4}\b/g,
    description: 'Credit Card Number',
    maskChar: 'X',
  },
  {
    type: 'api_key',
    pattern: /\b(?:api[_-]?key|apikey|secret[_-]?key|access[_-]?token|auth[_-]?token)\s*[=:]\s*['"]?[\w\-]{20,}['"]?/gi,
    description: 'API Key or Secret',
    maskChar: '*',
  },
  {
    type: 'api_key',
    pattern: /\bsk-[a-zA-Z0-9]{20,}\b/g,
    description: 'API Key (sk- prefix)',
    maskChar: '*',
  },
  {
    type: 'employee_id',
    pattern: /\b[A-Z]{2}\d{6}\b/g,
    description: 'Honeywell Employee ID',
    maskChar: '*',
  },
  {
    type: 'email',
    pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g,
    description: 'Email Address',
    maskChar: '*',
  },
  {
    type: 'phone',
    pattern: /\b(?:\+1[-\s]?)?\(?\d{3}\)?[-\s]?\d{3}[-\s]?\d{4}\b/g,
    description: 'Phone Number',
    maskChar: '*',
  },
  {
    type: 'ip_address',
    pattern: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g,
    description: 'IP Address',
    maskChar: '0',
  },
  {
    type: 'password',
    pattern: /\b(?:password|passwd|pwd)\s*[=:]\s*['"][^'"]+['"]/gi,
    description: 'Password',
    maskChar: '*',
  },
  {
    type: 'private_key',
    pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/g,
    description: 'Private Key',
    maskChar: '*',
  },
];

// Sensitive table/column name patterns
export const SENSITIVE_IDENTIFIERS: { pattern: RegExp; sensitivity: 'confidential' | 'restricted' }[] = [
  { pattern: /\b(?:ssn|social_security|social_sec)\b/i, sensitivity: 'restricted' },
  { pattern: /\b(?:credit_card|cc_number|card_number|ccn)\b/i, sensitivity: 'restricted' },
  { pattern: /\b(?:api_key|secret_key|access_token|auth_token)\b/i, sensitivity: 'restricted' },
  { pattern: /\b(?:password|passwd|pwd|pin)\b/i, sensitivity: 'restricted' },
  { pattern: /\b(?:private_key|priv_key)\b/i, sensitivity: 'restricted' },
  { pattern: /\b(?:employee_id|emp_id|staff_id)\b/i, sensitivity: 'confidential' },
  { pattern: /\b(?:salary|compensation|pay_rate)\b/i, sensitivity: 'confidential' },
  { pattern: /\b(?:phone|mobile|cell)\b/i, sensitivity: 'confidential' },
  { pattern: /\b(?:address|street|city|zip|postal)\b/i, sensitivity: 'confidential' },
  { pattern: /\b(?:dob|birth_date|date_of_birth)\b/i, sensitivity: 'confidential' },
];

// Keywords that suggest internal data
export const INTERNAL_KEYWORDS: RegExp[] = [
  /\b(?:internal|private|confidential)\b/i,
  /@honeywell\.com/i,
  /\b(?:edw|dwh|warehouse)_(?:dev|stg|prod)\b/i,
];

export function maskValue(value: string, type: PIIType): string {
  const pattern = PII_PATTERNS.find(p => p.type === type);
  if (!pattern) {
    return value.replace(/./g, '*');
  }

  // For SSN, show last 4
  if (type === 'ssn') {
    return `XXX-XX-${value.slice(-4)}`;
  }

  // For credit cards, show last 4
  if (type === 'credit_card') {
    return `XXXX-XXXX-XXXX-${value.slice(-4)}`;
  }

  // For emails, mask the local part
  if (type === 'email') {
    const parts = value.split('@');
    if (parts.length === 2) {
      return `${parts[0][0]}***@${parts[1]}`;
    }
  }

  // Default masking
  return value.replace(/./g, pattern.maskChar);
}

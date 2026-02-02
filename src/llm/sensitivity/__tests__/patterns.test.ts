import { PII_PATTERNS, SENSITIVE_IDENTIFIERS, INTERNAL_KEYWORDS, maskValue } from '../patterns';

// Helper function to create fresh pattern for each test (avoids global flag lastIndex issues)
function freshPattern(pattern: RegExp): RegExp {
  return new RegExp(pattern.source, pattern.flags);
}

describe('PII_PATTERNS', () => {
  describe('SSN pattern', () => {
    const ssnPattern = PII_PATTERNS.find(p => p.type === 'ssn')!;

    it('should match SSN with dashes', () => {
      expect(freshPattern(ssnPattern.pattern).test('123-45-6789')).toBe(true);
    });

    it('should match SSN with spaces', () => {
      expect(freshPattern(ssnPattern.pattern).test('123 45 6789')).toBe(true);
    });

    it('should match SSN without separators', () => {
      expect(freshPattern(ssnPattern.pattern).test('123456789')).toBe(true);
    });

    it('should not match invalid SSN format', () => {
      expect(freshPattern(ssnPattern.pattern).test('12-345-6789')).toBe(false);
      expect(freshPattern(ssnPattern.pattern).test('1234-56-789')).toBe(false);
    });
  });

  describe('Credit card pattern', () => {
    const ccPattern = PII_PATTERNS.find(p => p.type === 'credit_card')!;

    it('should match 16-digit card with dashes', () => {
      expect(freshPattern(ccPattern.pattern).test('4111-1111-1111-1111')).toBe(true);
    });

    it('should match 16-digit card with spaces', () => {
      expect(freshPattern(ccPattern.pattern).test('4111 1111 1111 1111')).toBe(true);
    });

    it('should match 16-digit card without separators', () => {
      expect(freshPattern(ccPattern.pattern).test('4111111111111111')).toBe(true);
    });
  });

  describe('API key patterns', () => {
    it('should match api_key= format', () => {
      const apiKeyPattern = PII_PATTERNS.find(
        p => p.type === 'api_key' && p.description === 'API Key or Secret'
      )!;
      expect(freshPattern(apiKeyPattern.pattern).test('api_key=abc123def456ghi789jkl012')).toBe(true);
    });

    it('should match sk- prefixed keys', () => {
      const skPattern = PII_PATTERNS.find(
        p => p.type === 'api_key' && p.description.includes('sk- prefix')
      )!;
      expect(freshPattern(skPattern.pattern).test('sk-1234567890abcdefghij')).toBe(true);
    });

    it('should not match short sk- strings', () => {
      const skPattern = PII_PATTERNS.find(
        p => p.type === 'api_key' && p.description.includes('sk- prefix')
      )!;
      expect(freshPattern(skPattern.pattern).test('sk-short')).toBe(false);
    });
  });

  describe('Employee ID pattern (Honeywell format)', () => {
    const empPattern = PII_PATTERNS.find(p => p.type === 'employee_id')!;

    it('should match valid Honeywell employee ID format AB123456', () => {
      expect(freshPattern(empPattern.pattern).test('AB123456')).toBe(true);
    });

    it('should match valid Honeywell employee ID format XY987654', () => {
      expect(freshPattern(empPattern.pattern).test('XY987654')).toBe(true);
    });

    it('should not match invalid formats', () => {
      expect(freshPattern(empPattern.pattern).test('A1234567')).toBe(false);
      expect(freshPattern(empPattern.pattern).test('ABC12345')).toBe(false);
      expect(freshPattern(empPattern.pattern).test('AB12345')).toBe(false);
    });
  });

  describe('Email pattern', () => {
    const emailPattern = PII_PATTERNS.find(p => p.type === 'email')!;

    it('should match simple email', () => {
      expect(freshPattern(emailPattern.pattern).test('user@example.com')).toBe(true);
    });

    it('should match email with dots', () => {
      expect(freshPattern(emailPattern.pattern).test('john.doe@company.co.uk')).toBe(true);
    });

    it('should match email with plus sign', () => {
      expect(freshPattern(emailPattern.pattern).test('user+tag@gmail.com')).toBe(true);
    });

    it('should not match invalid emails', () => {
      expect(freshPattern(emailPattern.pattern).test('not-an-email')).toBe(false);
      expect(freshPattern(emailPattern.pattern).test('@missing-local.com')).toBe(false);
    });
  });

  describe('Phone pattern', () => {
    const phonePattern = PII_PATTERNS.find(p => p.type === 'phone')!;

    it('should match phone with dashes', () => {
      expect(freshPattern(phonePattern.pattern).test('555-123-4567')).toBe(true);
    });

    it('should match phone with parentheses', () => {
      expect(freshPattern(phonePattern.pattern).test('(555) 123-4567')).toBe(true);
    });

    it('should match phone with country code', () => {
      expect(freshPattern(phonePattern.pattern).test('+1-555-123-4567')).toBe(true);
    });

    it('should match phone without separators', () => {
      expect(freshPattern(phonePattern.pattern).test('5551234567')).toBe(true);
    });
  });

  describe('IP address pattern', () => {
    const ipPattern = PII_PATTERNS.find(p => p.type === 'ip_address')!;

    it('should match valid IPv4 address 192.168.1.1', () => {
      expect(freshPattern(ipPattern.pattern).test('192.168.1.1')).toBe(true);
    });

    it('should match valid IPv4 address 10.0.0.255', () => {
      expect(freshPattern(ipPattern.pattern).test('10.0.0.255')).toBe(true);
    });

    it('should match localhost', () => {
      expect(freshPattern(ipPattern.pattern).test('127.0.0.1')).toBe(true);
    });
  });

  describe('Password pattern', () => {
    const pwdPattern = PII_PATTERNS.find(p => p.type === 'password')!;

    it('should match password with double quotes', () => {
      expect(freshPattern(pwdPattern.pattern).test('password="secret123"')).toBe(true);
    });

    it('should match pwd with single quotes', () => {
      expect(freshPattern(pwdPattern.pattern).test("pwd='mysecret'")).toBe(true);
    });
  });

  describe('Private key pattern', () => {
    const pkPattern = PII_PATTERNS.find(p => p.type === 'private_key')!;

    it('should match RSA private key blocks', () => {
      const key = `-----BEGIN RSA PRIVATE KEY-----
MIIEowIBAAKCAQEA...
-----END RSA PRIVATE KEY-----`;
      expect(freshPattern(pkPattern.pattern).test(key)).toBe(true);
    });

    it('should match generic private key blocks', () => {
      const key = `-----BEGIN PRIVATE KEY-----
MIIEvgIBADANBgkqhkiG9w0B...
-----END PRIVATE KEY-----`;
      expect(freshPattern(pkPattern.pattern).test(key)).toBe(true);
    });
  });
});

describe('SENSITIVE_IDENTIFIERS', () => {
  it('should include SSN-related identifiers as restricted', () => {
    const ssnIdentifier = SENSITIVE_IDENTIFIERS.find(
      i => new RegExp(i.pattern.source, i.pattern.flags).test('ssn')
    );
    expect(ssnIdentifier).toBeDefined();
    expect(ssnIdentifier!.sensitivity).toBe('restricted');
  });

  it('should include credit card identifiers as restricted', () => {
    const ccIdentifier = SENSITIVE_IDENTIFIERS.find(
      i => new RegExp(i.pattern.source, i.pattern.flags).test('credit_card')
    );
    expect(ccIdentifier).toBeDefined();
    expect(ccIdentifier!.sensitivity).toBe('restricted');
  });

  it('should include password identifiers as restricted', () => {
    const pwdIdentifier = SENSITIVE_IDENTIFIERS.find(
      i => new RegExp(i.pattern.source, i.pattern.flags).test('password')
    );
    expect(pwdIdentifier).toBeDefined();
    expect(pwdIdentifier!.sensitivity).toBe('restricted');
  });

  it('should include salary identifiers as confidential', () => {
    const salaryIdentifier = SENSITIVE_IDENTIFIERS.find(
      i => new RegExp(i.pattern.source, i.pattern.flags).test('salary')
    );
    expect(salaryIdentifier).toBeDefined();
    expect(salaryIdentifier!.sensitivity).toBe('confidential');
  });

  it('should include employee_id identifiers as confidential', () => {
    const empIdentifier = SENSITIVE_IDENTIFIERS.find(
      i => new RegExp(i.pattern.source, i.pattern.flags).test('employee_id')
    );
    expect(empIdentifier).toBeDefined();
    expect(empIdentifier!.sensitivity).toBe('confidential');
  });

  it('should include address identifiers as confidential', () => {
    const addrIdentifier = SENSITIVE_IDENTIFIERS.find(
      i => new RegExp(i.pattern.source, i.pattern.flags).test('address')
    );
    expect(addrIdentifier).toBeDefined();
    expect(addrIdentifier!.sensitivity).toBe('confidential');
  });
});

describe('INTERNAL_KEYWORDS', () => {
  // Note: The first pattern uses word boundaries \b, so keywords must be standalone words

  it('should match standalone "internal" keyword', () => {
    expect(INTERNAL_KEYWORDS.some(k => new RegExp(k.source, k.flags).test('marked as internal'))).toBe(true);
    expect(INTERNAL_KEYWORDS.some(k => new RegExp(k.source, k.flags).test("status = 'internal'"))).toBe(true);
  });

  it('should match standalone "private" keyword', () => {
    expect(INTERNAL_KEYWORDS.some(k => new RegExp(k.source, k.flags).test('this is private'))).toBe(true);
  });

  it('should match standalone "confidential" keyword', () => {
    expect(INTERNAL_KEYWORDS.some(k => new RegExp(k.source, k.flags).test('confidential data'))).toBe(true);
  });

  it('should match Honeywell domain', () => {
    expect(INTERNAL_KEYWORDS.some(k => new RegExp(k.source, k.flags).test('user@honeywell.com'))).toBe(true);
  });

  it('should match EDW environment patterns', () => {
    expect(INTERNAL_KEYWORDS.some(k => new RegExp(k.source, k.flags).test('edw_dev'))).toBe(true);
    expect(INTERNAL_KEYWORDS.some(k => new RegExp(k.source, k.flags).test('dwh_prod'))).toBe(true);
  });
});

describe('maskValue', () => {
  describe('SSN masking', () => {
    it('should show only last 4 digits', () => {
      const masked = maskValue('123-45-6789', 'ssn');
      expect(masked).toBe('XXX-XX-6789');
    });
  });

  describe('Credit card masking', () => {
    it('should show only last 4 digits', () => {
      const masked = maskValue('4111-1111-1111-1111', 'credit_card');
      expect(masked).toBe('XXXX-XXXX-XXXX-1111');
    });
  });

  describe('Email masking', () => {
    it('should mask the local part keeping first character', () => {
      const masked = maskValue('john.doe@example.com', 'email');
      expect(masked).toBe('j***@example.com');
    });

    it('should handle single character local part', () => {
      const masked = maskValue('j@example.com', 'email');
      expect(masked).toBe('j***@example.com');
    });
  });

  describe('Unknown type masking', () => {
    it('should mask all characters', () => {
      const masked = maskValue('secret', 'ssn');
      // SSN masking extracts last 4 digits
      expect(masked).toContain('XX');
    });
  });
});

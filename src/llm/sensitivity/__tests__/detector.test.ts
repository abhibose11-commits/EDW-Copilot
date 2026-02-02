import { SensitivityDetector } from '../detector';

describe('SensitivityDetector', () => {
  let detector: SensitivityDetector;

  beforeEach(() => {
    detector = new SensitivityDetector();
  });

  describe('detect', () => {
    describe('public data classification', () => {
      it('should classify simple SELECT queries as public', () => {
        const sql = 'SELECT id, name, description FROM products WHERE active = true';
        const result = detector.detect(sql);

        expect(result.sensitivity).toBe('public');
        expect(result.patterns).toHaveLength(0);
        expect(result.shouldMask).toBe(false);
      });

      it('should classify aggregate queries as public', () => {
        const sql = 'SELECT COUNT(*), SUM(quantity) FROM orders GROUP BY category';
        const result = detector.detect(sql);

        expect(result.sensitivity).toBe('public');
        expect(result.shouldMask).toBe(false);
      });
    });

    describe('internal data classification', () => {
      it('should classify queries with internal keyword (standalone) as internal', () => {
        // The pattern uses word boundaries, so "internal" must be a standalone word
        const sql = "SELECT * FROM reports WHERE classification = 'internal'";
        const result = detector.detect(sql);

        expect(result.sensitivity).toBe('internal');
      });

      it('should classify queries with Honeywell domain as internal', () => {
        const sql = "SELECT * FROM users WHERE email LIKE '%@honeywell.com'";
        const result = detector.detect(sql);

        expect(result.sensitivity).toBe('internal');
      });

      it('should classify EDW database references as internal', () => {
        const sql = 'SELECT * FROM edw_prod.schema.table';
        const result = detector.detect(sql);

        expect(result.sensitivity).toBe('internal');
      });
    });

    describe('confidential data classification', () => {
      it('should classify queries with employee_id column as confidential', () => {
        const sql = 'SELECT employee_id, first_name FROM employees';
        const result = detector.detect(sql);

        expect(result.sensitivity).toBe('confidential');
      });

      it('should classify queries with salary column as confidential', () => {
        const sql = 'SELECT name, salary FROM hr.employees';
        const result = detector.detect(sql);

        expect(result.sensitivity).toBe('confidential');
      });

      it('should classify queries with phone column as confidential', () => {
        const sql = 'SELECT name, phone FROM contacts';
        const result = detector.detect(sql);

        expect(result.sensitivity).toBe('confidential');
      });

      it('should classify queries with address columns as confidential', () => {
        const sql = 'SELECT customer_name, street, city, zip FROM addresses';
        const result = detector.detect(sql);

        expect(result.sensitivity).toBe('confidential');
      });
    });

    describe('restricted data classification', () => {
      it('should classify queries with SSN patterns as restricted', () => {
        const sql = "SELECT name FROM users WHERE ssn = '123-45-6789'";
        const result = detector.detect(sql);

        expect(result.sensitivity).toBe('restricted');
        expect(result.patterns.length).toBeGreaterThan(0);
        expect(result.patterns[0].type).toBe('ssn');
        expect(result.shouldMask).toBe(true);
      });

      it('should classify queries with credit card patterns as restricted', () => {
        const sql = "SELECT * FROM payments WHERE card_number = '4111-1111-1111-1111'";
        const result = detector.detect(sql);

        expect(result.sensitivity).toBe('restricted');
        expect(result.patterns.some(p => p.type === 'credit_card')).toBe(true);
      });

      it('should classify queries with ssn column name as restricted', () => {
        const sql = 'SELECT ssn, first_name FROM employees';
        const result = detector.detect(sql);

        expect(result.sensitivity).toBe('restricted');
      });

      it('should classify queries with password references as restricted', () => {
        const sql = 'SELECT username, password FROM users';
        const result = detector.detect(sql);

        expect(result.sensitivity).toBe('restricted');
      });

      it('should classify queries with api_key column as restricted', () => {
        const sql = 'SELECT service_name, api_key FROM integrations';
        const result = detector.detect(sql);

        expect(result.sensitivity).toBe('restricted');
      });
    });

    describe('PII pattern detection', () => {
      it('should detect email addresses', () => {
        const sql = "INSERT INTO users (email) VALUES ('test@example.com')";
        const result = detector.detect(sql);

        expect(result.patterns.some(p => p.type === 'email')).toBe(true);
        expect(result.patterns.find(p => p.type === 'email')?.count).toBe(1);
      });

      it('should detect multiple email addresses', () => {
        const sql = `
          INSERT INTO users (email) VALUES
          ('user1@example.com'),
          ('user2@example.com'),
          ('user3@example.com')
        `;
        const result = detector.detect(sql);

        const emailPattern = result.patterns.find(p => p.type === 'email');
        expect(emailPattern).toBeDefined();
        expect(emailPattern?.count).toBe(3);
      });

      it('should detect phone numbers', () => {
        const sql = "UPDATE contacts SET phone = '555-123-4567' WHERE id = 1";
        const result = detector.detect(sql);

        expect(result.patterns.some(p => p.type === 'phone')).toBe(true);
      });

      it('should detect phone numbers with various formats', () => {
        const sql = `
          SELECT * FROM contacts WHERE
          phone = '(555) 123-4567' OR
          phone = '+1-555-123-4567' OR
          phone = '5551234567'
        `;
        const result = detector.detect(sql);

        const phonePattern = result.patterns.find(p => p.type === 'phone');
        expect(phonePattern).toBeDefined();
        expect(phonePattern!.count).toBeGreaterThanOrEqual(3);
      });

      it('should detect IP addresses', () => {
        const sql = "SELECT * FROM logs WHERE source_ip = '192.168.1.100'";
        const result = detector.detect(sql);

        expect(result.patterns.some(p => p.type === 'ip_address')).toBe(true);
      });

      it('should detect employee IDs (Honeywell format)', () => {
        const sql = "SELECT * FROM employees WHERE emp_id = 'AB123456'";
        const result = detector.detect(sql);

        expect(result.patterns.some(p => p.type === 'employee_id')).toBe(true);
      });

      it('should detect API keys with sk- prefix', () => {
        const sql = "SELECT * FROM config WHERE api_key = 'sk-1234567890abcdefghij'";
        const result = detector.detect(sql);

        expect(result.patterns.some(p => p.type === 'api_key')).toBe(true);
        expect(result.sensitivity).toBe('restricted');
      });

      it('should detect private keys via sensitive identifiers', () => {
        // Note: The detector uses line-by-line matching, so multiline private key patterns
        // won't be detected via PII_PATTERNS. However, queries referencing private_key
        // columns will be flagged via SENSITIVE_IDENTIFIERS
        const sql = 'SELECT private_key FROM secrets WHERE id = 1';
        const result = detector.detect(sql);

        expect(result.sensitivity).toBe('restricted');
      });
    });

    describe('pattern location tracking', () => {
      it('should track line and column of detected patterns', () => {
        const sql = `SELECT name
FROM users
WHERE email = 'test@example.com'`;
        const result = detector.detect(sql);

        const emailPattern = result.patterns.find(p => p.type === 'email');
        expect(emailPattern).toBeDefined();
        expect(emailPattern!.locations[0].line).toBe(3);
        expect(emailPattern!.locations[0].column).toBeGreaterThan(0);
      });

      it('should provide masked values for detected PII', () => {
        const sql = "SELECT * FROM users WHERE ssn = '123-45-6789'";
        const result = detector.detect(sql);

        const ssnPattern = result.patterns.find(p => p.type === 'ssn');
        expect(ssnPattern).toBeDefined();
        expect(ssnPattern!.locations[0].masked).toContain('XXX-XX-');
        expect(ssnPattern!.locations[0].masked).toContain('6789');
      });
    });
  });

  describe('hasRestrictedData', () => {
    it('should return true for queries with restricted data', () => {
      const sql = "SELECT * FROM users WHERE ssn = '123-45-6789'";
      expect(detector.hasRestrictedData(sql)).toBe(true);
    });

    it('should return false for queries without restricted data', () => {
      const sql = 'SELECT * FROM products WHERE active = true';
      expect(detector.hasRestrictedData(sql)).toBe(false);
    });
  });

  describe('hasConfidentialData', () => {
    it('should return true for queries with confidential data', () => {
      const sql = 'SELECT employee_id, name FROM employees';
      expect(detector.hasConfidentialData(sql)).toBe(true);
    });

    it('should return true for queries with restricted data', () => {
      const sql = "SELECT * FROM users WHERE ssn = '123-45-6789'";
      expect(detector.hasConfidentialData(sql)).toBe(true);
    });

    it('should return false for public queries', () => {
      const sql = 'SELECT * FROM products';
      expect(detector.hasConfidentialData(sql)).toBe(false);
    });
  });

  describe('getSensitivityLevel', () => {
    it('should return restricted for restricted PII types', () => {
      const patterns = [{ type: 'ssn' as const, count: 1, locations: [] }];
      expect(detector.getSensitivityLevel(patterns)).toBe('restricted');
    });

    it('should return confidential for confidential PII types', () => {
      const patterns = [{ type: 'employee_id' as const, count: 1, locations: [] }];
      expect(detector.getSensitivityLevel(patterns)).toBe('confidential');
    });

    it('should return internal for internal PII types', () => {
      const patterns = [{ type: 'email' as const, count: 1, locations: [] }];
      expect(detector.getSensitivityLevel(patterns)).toBe('internal');
    });

    it('should return public for empty patterns', () => {
      expect(detector.getSensitivityLevel([])).toBe('public');
    });

    it('should return highest sensitivity when multiple pattern types exist', () => {
      const patterns = [
        { type: 'email' as const, count: 1, locations: [] },
        { type: 'ssn' as const, count: 1, locations: [] },
      ];
      expect(detector.getSensitivityLevel(patterns)).toBe('restricted');
    });
  });
});

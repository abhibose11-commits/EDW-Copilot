/**
 * Jest test setup file
 * This file is run before each test file
 */

import { resetMocks } from '../__mocks__/vscode';

// Reset all mocks before each test
beforeEach(() => {
  resetMocks();
  jest.clearAllMocks();
});

// Set longer timeout for integration tests
jest.setTimeout(10000);

// Suppress console output during tests unless explicitly enabled
if (!process.env.DEBUG_TESTS) {
  global.console = {
    ...console,
    log: jest.fn(),
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  };
}

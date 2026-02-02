/**
 * Mock implementation of VS Code API for testing
 */

// Mock output channel
export const mockOutputChannel = {
  appendLine: jest.fn(),
  append: jest.fn(),
  clear: jest.fn(),
  show: jest.fn(),
  hide: jest.fn(),
  dispose: jest.fn(),
  name: 'Mock Output Channel',
  replace: jest.fn(),
};

// Mock workspace configuration
const mockConfigValues: Record<string, unknown> = {
  'snowflake.account': 'test-account',
  'snowflake.warehouse': 'TEST_WH',
  'snowflake.database': 'TEST_DB',
  'snowflake.schema': 'PUBLIC',
  'snowflake.role': 'TEST_ROLE',
  'auth.snowflake.oauthClientId': '',
  'auth.snowflake.oauthTokenEndpoint': '',
  'auth.snowflake.oauthScope': '',
  'localLlama.endpoint': 'http://localhost:11434',
  'localLlama.model': 'codellama:13b',
  'chunking.maxLinesPerChunk': 2000,
  'chunking.overlapLines': 100,
  'analysis.autoDetectSensitivity': true,
  'analysis.defaultSensitivity': 'internal',
  'formatting.enabled': true,
  'formatting.dialect': 'snowflake',
  'standards.enforceOnSave': false,
  'standards.showInlineWarnings': true,
  'telemetry.enabled': true,
  'debug': false,
};

export const mockWorkspaceConfiguration = {
  get: jest.fn((key: string, defaultValue?: unknown) => {
    return mockConfigValues[key] ?? defaultValue;
  }),
  has: jest.fn((key: string) => key in mockConfigValues),
  inspect: jest.fn(),
  update: jest.fn().mockResolvedValue(undefined),
};

// Mock window
export const window = {
  createOutputChannel: jest.fn(() => mockOutputChannel),
  showInformationMessage: jest.fn(),
  showWarningMessage: jest.fn(),
  showErrorMessage: jest.fn(),
  showQuickPick: jest.fn(),
  showInputBox: jest.fn(),
  createStatusBarItem: jest.fn(() => ({
    text: '',
    tooltip: '',
    command: '',
    show: jest.fn(),
    hide: jest.fn(),
    dispose: jest.fn(),
  })),
  activeTextEditor: undefined,
  visibleTextEditors: [],
  onDidChangeActiveTextEditor: jest.fn(),
  createWebviewPanel: jest.fn(),
  registerWebviewViewProvider: jest.fn(),
  createTreeView: jest.fn(() => ({
    onDidChangeSelection: jest.fn(),
    onDidCollapseElement: jest.fn(),
    onDidExpandElement: jest.fn(),
    onDidChangeVisibility: jest.fn(),
    reveal: jest.fn(),
    dispose: jest.fn(),
  })),
};

// Mock workspace
export const workspace = {
  getConfiguration: jest.fn(() => mockWorkspaceConfiguration),
  onDidChangeConfiguration: jest.fn(() => ({ dispose: jest.fn() })),
  workspaceFolders: [],
  fs: {
    readFile: jest.fn(),
    writeFile: jest.fn(),
    stat: jest.fn(),
    readDirectory: jest.fn(),
    createDirectory: jest.fn(),
    delete: jest.fn(),
    rename: jest.fn(),
    copy: jest.fn(),
  },
  openTextDocument: jest.fn(),
  applyEdit: jest.fn(),
  onDidSaveTextDocument: jest.fn(() => ({ dispose: jest.fn() })),
  onDidOpenTextDocument: jest.fn(() => ({ dispose: jest.fn() })),
  onDidCloseTextDocument: jest.fn(() => ({ dispose: jest.fn() })),
};

// Mock languages
export const languages = {
  registerCompletionItemProvider: jest.fn(() => ({ dispose: jest.fn() })),
  registerHoverProvider: jest.fn(() => ({ dispose: jest.fn() })),
  registerCodeActionsProvider: jest.fn(() => ({ dispose: jest.fn() })),
  registerDefinitionProvider: jest.fn(() => ({ dispose: jest.fn() })),
  createDiagnosticCollection: jest.fn(() => ({
    set: jest.fn(),
    delete: jest.fn(),
    clear: jest.fn(),
    dispose: jest.fn(),
    forEach: jest.fn(),
    get: jest.fn(),
    has: jest.fn(),
    name: 'mock-diagnostics',
  })),
  getDiagnostics: jest.fn(() => []),
};

// Mock commands
export const commands = {
  registerCommand: jest.fn(() => ({ dispose: jest.fn() })),
  executeCommand: jest.fn(),
  getCommands: jest.fn(() => Promise.resolve([])),
};

// Mock extensions
export const extensions = {
  getExtension: jest.fn(),
  all: [],
  onDidChange: jest.fn(() => ({ dispose: jest.fn() })),
};

// Mock Uri
export class Uri {
  static file(path: string): Uri {
    return new Uri('file', '', path, '', '');
  }

  static parse(value: string): Uri {
    return new Uri('https', '', value, '', '');
  }

  static joinPath(base: Uri, ...pathSegments: string[]): Uri {
    return new Uri(base.scheme, base.authority, `${base.path}/${pathSegments.join('/')}`, '', '');
  }

  constructor(
    public readonly scheme: string,
    public readonly authority: string,
    public readonly path: string,
    public readonly query: string,
    public readonly fragment: string
  ) {}

  get fsPath(): string {
    return this.path;
  }

  with(change: { scheme?: string; authority?: string; path?: string; query?: string; fragment?: string }): Uri {
    return new Uri(
      change.scheme ?? this.scheme,
      change.authority ?? this.authority,
      change.path ?? this.path,
      change.query ?? this.query,
      change.fragment ?? this.fragment
    );
  }

  toString(): string {
    return `${this.scheme}://${this.authority}${this.path}`;
  }
}

// Mock Range
export class Range {
  constructor(
    public readonly start: Position,
    public readonly end: Position
  ) {}

  static fromPositions(start: Position, end: Position): Range {
    return new Range(start, end);
  }

  get isEmpty(): boolean {
    return this.start.isEqual(this.end);
  }

  get isSingleLine(): boolean {
    return this.start.line === this.end.line;
  }

  contains(positionOrRange: Position | Range): boolean {
    if (positionOrRange instanceof Position) {
      return this.start.isBeforeOrEqual(positionOrRange) && this.end.isAfterOrEqual(positionOrRange);
    }
    return this.contains(positionOrRange.start) && this.contains(positionOrRange.end);
  }

  isEqual(other: Range): boolean {
    return this.start.isEqual(other.start) && this.end.isEqual(other.end);
  }

  intersection(range: Range): Range | undefined {
    const start = Position.Max(this.start, range.start);
    const end = Position.Min(this.end, range.end);
    if (start.isAfter(end)) {
      return undefined;
    }
    return new Range(start, end);
  }

  union(other: Range): Range {
    return new Range(Position.Min(this.start, other.start), Position.Max(this.end, other.end));
  }

  with(start?: Position, end?: Position): Range {
    return new Range(start ?? this.start, end ?? this.end);
  }
}

// Mock Position
export class Position {
  constructor(
    public readonly line: number,
    public readonly character: number
  ) {}

  static Min(...positions: Position[]): Position {
    return positions.reduce((min, pos) => (pos.isBefore(min) ? pos : min));
  }

  static Max(...positions: Position[]): Position {
    return positions.reduce((max, pos) => (pos.isAfter(max) ? pos : max));
  }

  isBefore(other: Position): boolean {
    return this.line < other.line || (this.line === other.line && this.character < other.character);
  }

  isBeforeOrEqual(other: Position): boolean {
    return this.isBefore(other) || this.isEqual(other);
  }

  isAfter(other: Position): boolean {
    return this.line > other.line || (this.line === other.line && this.character > other.character);
  }

  isAfterOrEqual(other: Position): boolean {
    return this.isAfter(other) || this.isEqual(other);
  }

  isEqual(other: Position): boolean {
    return this.line === other.line && this.character === other.character;
  }

  compareTo(other: Position): number {
    if (this.isBefore(other)) {
      return -1;
    }
    if (this.isAfter(other)) {
      return 1;
    }
    return 0;
  }

  translate(lineDelta?: number, characterDelta?: number): Position {
    return new Position(this.line + (lineDelta ?? 0), this.character + (characterDelta ?? 0));
  }

  with(line?: number, character?: number): Position {
    return new Position(line ?? this.line, character ?? this.character);
  }
}

// Mock Selection
export class Selection extends Range {
  constructor(
    public readonly anchor: Position,
    public readonly active: Position
  ) {
    super(anchor, active);
  }

  get isReversed(): boolean {
    return this.anchor.isAfter(this.active);
  }
}

// Mock TextEdit
export class TextEdit {
  static replace(range: Range, newText: string): TextEdit {
    return new TextEdit(range, newText);
  }

  static insert(position: Position, newText: string): TextEdit {
    return new TextEdit(new Range(position, position), newText);
  }

  static delete(range: Range): TextEdit {
    return new TextEdit(range, '');
  }

  constructor(
    public readonly range: Range,
    public readonly newText: string
  ) {}
}

// Mock WorkspaceEdit
export class WorkspaceEdit {
  private edits: Map<string, TextEdit[]> = new Map();

  replace(uri: Uri, range: Range, newText: string): void {
    const key = uri.toString();
    const existing = this.edits.get(key) || [];
    existing.push(TextEdit.replace(range, newText));
    this.edits.set(key, existing);
  }

  insert(uri: Uri, position: Position, newText: string): void {
    const key = uri.toString();
    const existing = this.edits.get(key) || [];
    existing.push(TextEdit.insert(position, newText));
    this.edits.set(key, existing);
  }

  delete(uri: Uri, range: Range): void {
    const key = uri.toString();
    const existing = this.edits.get(key) || [];
    existing.push(TextEdit.delete(range));
    this.edits.set(key, existing);
  }

  has(uri: Uri): boolean {
    return this.edits.has(uri.toString());
  }

  entries(): [Uri, TextEdit[]][] {
    return Array.from(this.edits.entries()).map(([key, edits]) => [Uri.parse(key), edits]);
  }

  get size(): number {
    return this.edits.size;
  }
}

// Mock Diagnostic
export class Diagnostic {
  constructor(
    public readonly range: Range,
    public readonly message: string,
    public severity: DiagnosticSeverity = DiagnosticSeverity.Error
  ) {}

  code?: string | number;
  source?: string;
  relatedInformation?: DiagnosticRelatedInformation[];
}

export class DiagnosticRelatedInformation {
  constructor(
    public readonly location: Location,
    public readonly message: string
  ) {}
}

export class Location {
  constructor(
    public readonly uri: Uri,
    public readonly range: Range
  ) {}
}

// Enums
export enum DiagnosticSeverity {
  Error = 0,
  Warning = 1,
  Information = 2,
  Hint = 3,
}

export enum StatusBarAlignment {
  Left = 1,
  Right = 2,
}

export enum CompletionItemKind {
  Text = 0,
  Method = 1,
  Function = 2,
  Constructor = 3,
  Field = 4,
  Variable = 5,
  Class = 6,
  Interface = 7,
  Module = 8,
  Property = 9,
  Unit = 10,
  Value = 11,
  Enum = 12,
  Keyword = 13,
  Snippet = 14,
  Color = 15,
  Reference = 17,
  File = 16,
  Folder = 18,
  EnumMember = 19,
  Constant = 20,
  Struct = 21,
  Event = 22,
  Operator = 23,
  TypeParameter = 24,
}

export class CompletionItem {
  constructor(
    public label: string,
    public kind?: CompletionItemKind
  ) {}

  detail?: string;
  documentation?: string;
  sortText?: string;
  filterText?: string;
  insertText?: string;
  range?: Range;
}

export class CompletionList {
  constructor(
    public items: CompletionItem[] = [],
    public isIncomplete: boolean = false
  ) {}
}

export class Hover {
  constructor(public contents: string | string[]) {}
}

export class CodeAction {
  constructor(
    public title: string,
    public kind?: CodeActionKind
  ) {}

  command?: { command: string; title: string; arguments?: unknown[] };
  edit?: WorkspaceEdit;
  isPreferred?: boolean;
  diagnostics?: Diagnostic[];
}

export class CodeActionKind {
  static readonly Empty = new CodeActionKind('');
  static readonly QuickFix = new CodeActionKind('quickfix');
  static readonly Refactor = new CodeActionKind('refactor');
  static readonly RefactorExtract = new CodeActionKind('refactor.extract');
  static readonly RefactorInline = new CodeActionKind('refactor.inline');
  static readonly RefactorRewrite = new CodeActionKind('refactor.rewrite');
  static readonly Source = new CodeActionKind('source');
  static readonly SourceOrganizeImports = new CodeActionKind('source.organizeImports');
  static readonly SourceFixAll = new CodeActionKind('source.fixAll');

  constructor(public readonly value: string) {}

  append(parts: string): CodeActionKind {
    return new CodeActionKind(`${this.value}.${parts}`);
  }

  contains(other: CodeActionKind): boolean {
    return other.value.startsWith(this.value);
  }

  intersects(other: CodeActionKind): boolean {
    return this.contains(other) || other.contains(this);
  }
}

// Mock SecretStorage
export const mockSecretStorage = {
  get: jest.fn().mockResolvedValue(undefined),
  store: jest.fn().mockResolvedValue(undefined),
  delete: jest.fn().mockResolvedValue(undefined),
  onDidChange: jest.fn(() => ({ dispose: jest.fn() })),
};

// Mock ExtensionContext
export const mockExtensionContext = {
  subscriptions: [],
  workspaceState: {
    get: jest.fn(),
    update: jest.fn().mockResolvedValue(undefined),
    keys: jest.fn(() => []),
  },
  globalState: {
    get: jest.fn(),
    update: jest.fn().mockResolvedValue(undefined),
    keys: jest.fn(() => []),
    setKeysForSync: jest.fn(),
  },
  secrets: mockSecretStorage,
  extensionUri: Uri.file('/mock/extension'),
  extensionPath: '/mock/extension',
  storagePath: '/mock/storage',
  globalStoragePath: '/mock/global-storage',
  logPath: '/mock/logs',
  asAbsolutePath: jest.fn((relativePath: string) => `/mock/extension/${relativePath}`),
  storageUri: Uri.file('/mock/storage'),
  globalStorageUri: Uri.file('/mock/global-storage'),
  logUri: Uri.file('/mock/logs'),
  extensionMode: 1, // Development
  environmentVariableCollection: {
    persistent: true,
    replace: jest.fn(),
    append: jest.fn(),
    prepend: jest.fn(),
    get: jest.fn(),
    forEach: jest.fn(),
    delete: jest.fn(),
    clear: jest.fn(),
  },
};

// Mock CancellationToken
export interface CancellationToken {
  isCancellationRequested: boolean;
  onCancellationRequested: (listener: () => void) => { dispose: () => void };
}

export const CancellationTokenSource = class {
  token: CancellationToken = {
    isCancellationRequested: false,
    onCancellationRequested: jest.fn(() => ({ dispose: jest.fn() })),
  };

  cancel(): void {
    (this.token as { isCancellationRequested: boolean }).isCancellationRequested = true;
  }

  dispose(): void {
    // no-op
  }
};

// Mock EventEmitter
export class EventEmitter<T> {
  private listeners: ((e: T) => void)[] = [];

  event = (listener: (e: T) => void): { dispose: () => void } => {
    this.listeners.push(listener);
    return {
      dispose: () => {
        const index = this.listeners.indexOf(listener);
        if (index >= 0) {
          this.listeners.splice(index, 1);
        }
      },
    };
  };

  fire(data: T): void {
    this.listeners.forEach(listener => listener(data));
  }

  dispose(): void {
    this.listeners = [];
  }
}

// Mock TreeItem
export class TreeItem {
  constructor(
    public label: string,
    public collapsibleState?: TreeItemCollapsibleState
  ) {}

  id?: string;
  iconPath?: string | Uri;
  description?: string;
  tooltip?: string;
  command?: { command: string; title: string; arguments?: unknown[] };
  contextValue?: string;
}

export enum TreeItemCollapsibleState {
  None = 0,
  Collapsed = 1,
  Expanded = 2,
}

// Helper function to reset all mocks
export function resetMocks(): void {
  jest.clearAllMocks();
  mockOutputChannel.appendLine.mockClear();
  mockOutputChannel.clear.mockClear();
  mockWorkspaceConfiguration.get.mockClear();
  mockWorkspaceConfiguration.update.mockClear();
}

// Helper to set config value for tests
export function setMockConfig(key: string, value: unknown): void {
  mockConfigValues[key] = value;
}

// Export default for module
export default {
  window,
  workspace,
  languages,
  commands,
  extensions,
  Uri,
  Range,
  Position,
  Selection,
  TextEdit,
  WorkspaceEdit,
  Diagnostic,
  DiagnosticSeverity,
  DiagnosticRelatedInformation,
  Location,
  StatusBarAlignment,
  CompletionItem,
  CompletionItemKind,
  CompletionList,
  Hover,
  CodeAction,
  CodeActionKind,
  CancellationTokenSource,
  EventEmitter,
  TreeItem,
  TreeItemCollapsibleState,
  mockExtensionContext,
  mockSecretStorage,
  resetMocks,
  setMockConfig,
};

export * from './base-rule';
export * from './naming-rules';

import { IRule } from '../types';
import {
  TablePrefixRule,
  ColumnNamingRule,
  AuditColumnsRule,
  TransactionHandlingRule,
  CommentRequirementsRule,
} from './naming-rules';

export function getAllRules(): IRule[] {
  return [
    new TablePrefixRule(),
    new ColumnNamingRule(),
    new AuditColumnsRule(),
    new TransactionHandlingRule(),
    new CommentRequirementsRule(),
  ];
}

export function getRuleById(id: string): IRule | undefined {
  const rules = getAllRules();
  return rules.find(r => r.id === id);
}

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  role: string;
  createdAt: string;
}

export interface DatabaseStatus {
  connected: boolean;
  readOnly: boolean;
  databasePath: string;
  configuredPath: string;
  fileExists: boolean;
  tablesFound: string[];
  missingTables: string[];
  totalRecords: number;
  error?: string;
}

export interface ColumnSchema {
  cid: number;
  name: string;
  type: string;
  notnull: boolean;
  defaultValue: string | null;
  primaryKey: boolean;
}

export interface ForeignKeySchema {
  id: number;
  table: string;
  from: string;
  to: string;
  onUpdate: string;
  onDelete: string;
}

export interface TableSchema {
  name: string;
  type: 'table' | 'view';
  rowCount: number;
  columns: ColumnSchema[];
  primaryKeys: string[];
  foreignKeys: ForeignKeySchema[];
  sampleRows: Record<string, unknown>[];
  ddl: string;
}

export interface DiscoveredSchema {
  connected: boolean;
  readOnly: boolean;
  databasePath: string;
  tables: TableSchema[];
  relationships: Array<{
    fromTable: string;
    fromColumn: string;
    toTable: string;
    toColumn: string;
  }>;
  expectedTables: string[];
  tablesFound: string[];
  missingTables: string[];
  totalRecords: number;
  discoveredAt: string;
}

export interface MetricItem {
  id: string;
  label: string;
  value: string | number | null;
  unit?: string;
  subtitle?: string;
  available: boolean;
  reason?: string;
  sql?: string;
}

export interface ChartDataset {
  id: string;
  title: string;
  subtitle?: string;
  available: boolean;
  reason?: string;
  chartType: 'bar' | 'pie' | 'line' | 'area';
  xKey: string;
  yKeys: string[];
  data: Record<string, unknown>[];
  sql?: string;
}

export interface SqlValidationResult {
  valid: boolean;
  normalizedSql: string;
  errors: string[];
  warnings: string[];
  referencedTables: string[];
  statementType: string;
}

export interface QueryExecutionResult {
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
  truncated: boolean;
  executionTimeMs: number;
  sql: string;
}

export type AgentStageKey =
  | 'understanding_request'
  | 'inspecting_schema'
  | 'identifying_tables'
  | 'planning_query'
  | 'generating_sql'
  | 'validating_sql'
  | 'executing_query'
  | 'analyzing_records'
  | 'generating_insights'
  | 'completed';

export type StageStatus = 'pending' | 'running' | 'completed' | 'failed' | 'skipped';

export interface AgentStageEvent {
  key: AgentStageKey;
  label: string;
  order: number;
  status: StageStatus;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  detail?: string;
}

export interface AgentChartConfig {
  type: 'bar' | 'line' | 'pie' | 'area';
  title: string;
  xKey: string;
  yKeys: string[];
  data: Record<string, unknown>[];
}

export interface AgentTaskResult {
  taskId: string;
  question: string;
  resolvedQuestion?: string;
  intentType: 'retrieval' | 'aggregation' | 'comparison' | 'analytical' | 'clarification';
  status: 'running' | 'completed' | 'error';
  stages: AgentStageEvent[];
  tablesAccessed: string[];
  planSteps: string[];
  sql: string | null;
  validation: SqlValidationResult | null;
  execution: QueryExecutionResult | null;
  recoveryAttempted: boolean;
  recoveryNote?: string;
  answerMarkdown: string;
  keyMetrics: { label: string; value: string }[];
  chart: AgentChartConfig | null;
  followUpSuggestions: string[];
  error?: string;
  startedAt: string;
  completedAt?: string;
  totalDurationMs?: number;
}

export interface QueryHistoryRecord {
  id: string;
  userId: string;
  taskId: string;
  question: string;
  sql: string | null;
  status: string;
  rowCount: number;
  executionTimeMs: number;
  answerMarkdown: string;
  resultJson: string;
  createdAt: string;
}

export type NavPage =
  | 'dashboard'
  | 'workspace'
  | 'analytics'
  | 'activity'
  | 'sql'
  | 'history'
  | 'settings';

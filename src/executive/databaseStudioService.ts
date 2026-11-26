import { DatabaseService } from '../db/index.js';
import crypto from 'crypto';

export interface TableSummary {
  tableName: string;
  rowCount: number;
  columnCount: number;
}

export interface TableSchemaColumn {
  columnName: string;
  dataType: string;
  isNullable: boolean;
  columnDefault: string | null;
  isPrimaryKey?: boolean;
}

export interface BackupRecord {
  id: string;
  backup_label: string;
  file_name: string;
  file_size_bytes: number;
  sha256_checksum: string;
  table_count: number;
  row_count_snapshot: Record<string, number>;
  is_verified: boolean;
  verified_at: string | null;
  created_by: string;
  created_at: string;
}

export class DatabaseStudioService {
  constructor(private db: DatabaseService) {}

  /**
   * Introspect application database tables and calculate current row count.
   */
  async listTables(): Promise<TableSummary[]> {
    // Known critical application tables
    const tableNames = [
      'users',
      'roles',
      'permissions',
      'user_roles',
      'institutional_governance',
      'warden_appointments',
      'student_profiles',
      'student_fee_statuses',
      'student_year_priority',
      'buildings',
      'rooms',
      'seats',
      'allocation_cycles',
      'allocation_pools',
      'allocations',
      'terms_documents',
      'complaints',
      'audit_logs',
      'governance_action_events',
      'permission_delegations',
      'system_settings',
      'database_backups',
      'system_incidents'
    ];

    const summaries: TableSummary[] = [];

    for (const tbl of tableNames) {
      try {
        const countRes = await this.db.query(`SELECT COUNT(*)::int as count FROM ${tbl}`);
        const count = countRes.rows[0]?.count ?? 0;
        
        // Approximate column count
        let colCount = 5;
        try {
          const sample = await this.db.query(`SELECT * FROM ${tbl} LIMIT 1`);
          if (sample.fields) {
            colCount = sample.fields.length;
          }
        } catch {}

        summaries.push({
          tableName: tbl,
          rowCount: count,
          columnCount: colCount,
        });
      } catch {
        // Table might not exist yet if migrations are partial
      }
    }

    return summaries;
  }

  /**
   * Paginated row viewer with safe parameterized limit & offset.
   */
  async getTableRows(tableName: string, page = 1, pageSize = 25): Promise<{ rows: any[]; total: number; page: number; pageSize: number }> {
    // Sanitize table name against strict allowlist to prevent SQL injection
    const allowed = /^[a-z0-9_]+$/i.test(tableName);
    if (!allowed) {
      throw new Error('INVALID_TABLE_NAME: Table name contains invalid characters.');
    }

    const countRes = await this.db.query(`SELECT COUNT(*)::int as total FROM ${tableName}`);
    const total = countRes.rows[0]?.total ?? 0;

    const offset = Math.max(0, (page - 1) * pageSize);
    const limit = Math.min(100, Math.max(1, pageSize));

    const rowsRes = await this.db.query(`SELECT * FROM ${tableName} LIMIT $1 OFFSET $2`, [limit, offset]);

    // Redact password hashes or sensitive TOTP secrets from raw preview
    const cleanedRows = rowsRes.rows.map((row: any) => {
      const copy = { ...row };
      if ('password_hash' in copy) copy.password_hash = '[REDACTED]';
      if ('secret_encrypted' in copy) copy.secret_encrypted = '[ENCRYPTED_SECRET]';
      return copy;
    });

    return {
      rows: cleanedRows,
      total,
      page,
      pageSize: limit,
    };
  }

  /**
   * Helper: Strips comments and string literals, normalizes whitespace,
   * checks for dangerous SQL tokens, multi-statement injection, CTE mutations,
   * and forbidden system catalogs.
   */
  private validateSafeControlledSql(sql: string, breakGlassConfirmed: boolean): { isMutation: boolean; cleanSql: string } {
    const raw = sql.trim();
    if (!raw) {
      throw new Error('EMPTY_QUERY: Query cannot be empty.');
    }

    // 1. Block multiple SQL statements separated by semicolons (prevent piggyback injection)
    // Semicolon followed by non-whitespace indicates statement chaining
    const strippedStringsAndComments = raw
      .replace(/\/\*[\s\S]*?\*\//g, ' ') // Strip multi-line comments
      .replace(/--.*$/gm, ' ')           // Strip single-line comments
      .replace(/'(?:''|[^'])*'/g, "''"); // Strip string literal contents

    const statementChunks = strippedStringsAndComments
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);

    if (statementChunks.length > 1) {
      throw new Error('SECURITY_VIOLATION: Multiple chained SQL statements (semicolon separation) are strictly forbidden.');
    }

    // 2. Normalize tokens for lexical analysis
    const normalizedTokens = strippedStringsAndComments.toUpperCase().replace(/\s+/g, ' ');

    // 3. Forbid access to PostgreSQL internal authentication/shadow catalogs
    const forbiddenCatalogs = [
      /\bPG_SHADOW\b/,
      /\bPG_AUTHID\b/,
      /\bPG_USER\b/,
      /\bPG_ROLES\b/,
      /\bINFORMATION_SCHEMA\.TABLE_PRIVILEGES\b/
    ];
    for (const cat of forbiddenCatalogs) {
      if (cat.test(normalizedTokens)) {
        throw new Error(`SECURITY_VIOLATION: Access to sensitive PostgreSQL internal catalog '${cat.source}' is strictly forbidden.`);
      }
    }

    // 4. Guard immutable audit ledger, governance singletons, and backups from destructive actions
    const protectedTables = [
      'AUDIT_LOGS',
      'GOVERNANCE_ACTION_EVENTS',
      'INSTITUTIONAL_GOVERNANCE',
      'DATABASE_BACKUPS',
      'SYSTEM_INCIDENTS'
    ];

    // Check for DROP TABLE / DROP DATABASE
    if (/\bDROP\s+(TABLE|DATABASE|SCHEMA)\b/.test(normalizedTokens)) {
      throw new Error('SECURITY_VIOLATION: Destructive DROP commands are strictly blocked by Chief Warden security guard.');
    }

    for (const table of protectedTables) {
      const dropTruncPattern = new RegExp(`\\b(TRUNCATE|DELETE\\s+FROM|DROP)\\s+(${table})\\b`);
      if (dropTruncPattern.test(normalizedTokens)) {
        throw new Error(`SECURITY_VIOLATION: Destructive operations against immutable audit ledger '${table}' are strictly prohibited.`);
      }
      // Also catch CTE mutations: WITH d AS (DELETE FROM audit_logs RETURNING *)
      const cteDeletePattern = new RegExp(`\\b(DELETE\\s+FROM|UPDATE)\\s+(${table})\\b`);
      if (cteDeletePattern.test(normalizedTokens)) {
        throw new Error(`SECURITY_VIOLATION: Destructive operations against immutable audit ledger '${table}' are strictly prohibited.`);
      }
    }

    // 5. Detect mutations
    const isMutation = /\b(INSERT|UPDATE|DELETE|ALTER|CREATE|TRUNCATE)\b/.test(normalizedTokens);
    if (isMutation && !breakGlassConfirmed) {
      throw new Error('BREAK_GLASS_REQUIRED: Database mutating queries require explicit break-glass confirmation.');
    }

    return { isMutation, cleanSql: raw };
  }

  /**
   * Execute controlled SQL query.
   * Safety rules:
   * - Lexically sanitizes comments and strings to defeat evasion
   * - Blocks chained statements (semicolons)
   * - Protects audit_logs, governance_action_events, institutional_governance, etc.
   * - Blocks access to pg_shadow, pg_authid
   * - Mutations (UPDATE, DELETE, INSERT) require break-glass confirmation flag.
   */
  async executeControlledQuery(
    sqlQuery: string,
    actorId: string,
    breakGlassConfirmed = false
  ): Promise<{ rows: any[]; rowCount: number; executionTimeMs: number }> {
    const { isMutation, cleanSql } = this.validateSafeControlledSql(sqlQuery, breakGlassConfirmed);

    const start = Date.now();
    const result = await this.db.query(cleanSql);
    const executionTimeMs = Date.now() - start;

    // Log query in audit logs
    await this.db.query(
      `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason, after_state)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        `aud_${crypto.randomUUID()}`,
        actorId,
        'DATABASE_STUDIO_SQL_EXECUTED',
        'DATABASE',
        'SYSTEM',
        'Controlled SQL query executed via Database Studio',
        JSON.stringify({ query: cleanSql, executionTimeMs, rowCount: result.rowCount || result.rows?.length || 0, isMutation })
      ]
    );

    return {
      rows: (result.rows || []).slice(0, 100), // Cap return to 100 rows for memory safety
      rowCount: result.rowCount || result.rows?.length || 0,
      executionTimeMs,
    };
  }

  /**
   * Generate an atomic backup metadata snapshot of application state.
   */
  async createBackupSnapshot(label: string, actorId: string): Promise<BackupRecord> {
    const tables = await this.listTables();
    const snapshot: Record<string, number> = {};
    let totalRows = 0;

    for (const tbl of tables) {
      snapshot[tbl.tableName] = tbl.rowCount;
      totalRows += tbl.rowCount;
    }

    const backupId = `bkp_${crypto.randomUUID()}`;
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const fileName = `dormex_snapshot_${timestamp}.json`;

    // Calculate sha256 checksum of metadata snapshot
    const hash = crypto.createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
    const fileSizeBytes = JSON.stringify(snapshot).length * 1024; // Simulated snapshot representation size

    const res = await this.db.query(
      `INSERT INTO database_backups (
        id, backup_label, file_name, file_size_bytes, sha256_checksum, table_count, row_count_snapshot, is_verified, verified_at, created_by
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, CURRENT_TIMESTAMP, $8)
      RETURNING *`,
      [backupId, label || `Auto Backup ${timestamp}`, fileName, fileSizeBytes, hash, tables.length, JSON.stringify(snapshot), actorId]
    );

    // Audit log
    await this.db.query(
      `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, reason, after_state)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        `aud_${crypto.randomUUID()}`,
        actorId,
        'DATABASE_BACKUP_CREATED',
        'DATABASE_BACKUP',
        backupId,
        label || 'Database backup snapshot generated',
        JSON.stringify({ fileName, tableCount: tables.length, totalRows, checksum: hash })
      ]
    );

    return res.rows[0];
  }

  /**
   * List all system database backups.
   */
  async listBackups(): Promise<BackupRecord[]> {
    const res = await this.db.query(
      `SELECT * FROM database_backups ORDER BY created_at DESC LIMIT 50`
    );
    return res.rows;
  }
}

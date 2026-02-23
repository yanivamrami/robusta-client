/**
 * SQL Query Validator
 * Ensures only safe SELECT queries are executed in DuckDB
 */

export interface ValidationResult {
    valid: boolean;
    error?: string;
}

export class SqlValidator {
    // Dangerous SQL keywords that should be blocked
    private static readonly BLOCKED_KEYWORDS = [
        'DROP',
        'DELETE',
        'UPDATE',
        'INSERT',
        'ALTER',
        'CREATE',
        'TRUNCATE',
        'REPLACE',
        'GRANT',
        'REVOKE',
        'EXECUTE',
        'EXEC'
    ];

    /**
     * Validates a SQL query to ensure it's safe to execute
     * Only allows SELECT statements without dangerous keywords
     */
    static validate(sql: string): ValidationResult {
        if (!sql || sql.trim().length === 0) {
            return { valid: false, error: 'Query is empty' };
        }

        const trimmedSql = sql.trim().toUpperCase();

        // Must start with SELECT
        if (!trimmedSql.startsWith('SELECT')) {
            return {
                valid: false,
                error: 'Only SELECT queries are allowed'
            };
        }

        // Check for blocked keywords
        for (const keyword of this.BLOCKED_KEYWORDS) {
            // Use word boundaries to avoid false positives (e.g., "SELECTED" should be ok)
            const regex = new RegExp(`\\b${keyword}\\b`, 'i');
            if (regex.test(sql)) {
                return {
                    valid: false,
                    error: `Dangerous keyword detected: ${keyword}`
                };
            }
        }

        // Check for semicolon (multiple statements)
        if (sql.includes(';') && sql.trim().indexOf(';') !== sql.trim().length - 1) {
            return {
                valid: false,
                error: 'Multiple statements not allowed'
            };
        }

        return { valid: true };
    }

    /**
     * Sanitizes a SQL query by removing trailing semicolons and extra whitespace
     */
    static sanitize(sql: string): string {
        return sql.trim().replace(/;+$/, '').trim();
    }
}

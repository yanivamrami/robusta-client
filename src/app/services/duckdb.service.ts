import { Injectable, Injector, inject } from '@angular/core';
import * as duckdb from '@duckdb/duckdb-wasm';
import { lastValueFrom } from 'rxjs';

export interface SchemaColumn {
    name: string;
    type: string;
}

export interface Schema {
    columns: SchemaColumn[];
    rowCount: number;
    fileSize: string;
    suggestions: string[];
    tableName: string;
}

@Injectable({
    providedIn: 'root'
})
export class DuckDBService {
    private db: duckdb.AsyncDuckDB | null = null;
    private connection: duckdb.AsyncDuckDBConnection | null = null;
    private initialized = false;
    private file: File | null = null;
    private openRouter: any = null; // Dynamically loaded to avoid circular dependency
    private injector = inject(Injector);

    constructor() { }

    /**
     * Initialize DuckDB-WASM instance
     */
    private async initialize(): Promise<void> {
        if (this.initialized) return;

        try {
            const JSDELIVR_BUNDLES = duckdb.getJsDelivrBundles();
            const bundle = await duckdb.selectBundle(JSDELIVR_BUNDLES);

            const worker_url = URL.createObjectURL(
                new Blob([`importScripts("${bundle.mainWorker}");`], { type: 'text/javascript' })
            );

            const worker = new Worker(worker_url);
            const logger = new duckdb.ConsoleLogger();
            this.db = new duckdb.AsyncDuckDB(logger, worker);
            await this.db.instantiate(bundle.mainModule);

            this.connection = await this.db.connect();
            this.initialized = true;

            console.log('DuckDB-WASM initialized successfully');
        } catch (error) {
            console.error('Failed to initialize DuckDB:', error);
            throw new Error('Failed to initialize DuckDB-WASM');
        }
    }

    /**
     * Load a CSV file into DuckDB
     */
    async loadFile(file: File): Promise<void> {
        await this.initialize();

        if (!this.db || !this.connection) {
            throw new Error('DuckDB not initialized');
        }

        try {
            const tableName = 'data';

            // Check file type
            const fileExtension = file.name.split('.').pop()?.toLowerCase();

            if (fileExtension !== 'csv') {
                throw new Error('Unsupported file format. Please upload CSV files only.');
            }

            // Handle CSV files directly
            await this.loadCSV(file, tableName);

            this.file = file;
            const fileSize = this.formatFileSize(file.size);

            console.log(`File "${file.name}" loaded successfully as table "${tableName}" (${fileSize})`);
        } catch (error) {
            console.error('Error loading file:', error);
            throw error;
        }
    }

    /**
     * Load CSV file into DuckDB
     */
    private async loadCSV(file: File, tableName: string): Promise<void> {
        if (!this.db || !this.connection) return;

        // Debug: Read first line to verify headers
        const firstLines = await this.readFirstLines(file, 2);
        console.log('📄 CSV First lines:', firstLines);

        // Drop table if exists
        try {
            await this.connection.query(`DROP TABLE IF EXISTS ${tableName}`);
        } catch (e) {
            // Ignore if table doesn't exist
        }

        // Register the file with DuckDB
        await this.db.registerFileHandle(
            file.name,
            file,
            duckdb.DuckDBDataProtocol.BROWSER_FILEREADER,
            true
        );

        // Create table from CSV with explicit header setting
        // Using read_csv instead of read_csv_auto for better control
        await this.connection.query(
            `CREATE TABLE ${tableName} AS 
             SELECT * FROM read_csv('${file.name}', 
               header=1,
               auto_detect=true,
               sample_size=-1
             )`
        );

        // Debug: Show what columns were detected
        const columns = await this.connection.query(`DESCRIBE ${tableName}`);
        console.log('✅ Detected columns:', columns.toArray());
    }

    /**
     * Helper to read first few lines of a file for debugging
     */
    private async readFirstLines(file: File, numLines: number): Promise<string[]> {
        const text = await file.slice(0, 1000).text(); // Read first 1KB
        return text.split('\n').slice(0, numLines);
    }

    /**
     * Get schema and statistics from loaded table
     */
    async getSchema(): Promise<Schema> {
        if (!this.connection) {
            throw new Error('DuckDB not initialized');
        }

        try {
            const tableName = 'data';

            // Get columns and types
            const columnsResult = await this.connection.query(
                `DESCRIBE ${tableName}`
            );

            const columns: SchemaColumn[] = [];
            for (let i = 0; i < columnsResult.numRows; i++) {
                const row = columnsResult.get(i) as any;
                columns.push({
                    name: row?.['column_name']?.toString() || '',
                    type: row?.['column_type']?.toString() || ''
                });
            }

            console.log('📊 Schema detected:', columns);

            // Check if we got generic column names (indicates header detection failed)
            if (columns.length > 0 && columns[0].name.startsWith('column')) {
                throw new Error(
                    'Failed to detect column headers. Please ensure your CSV file has a header row with column names in the first line.'
                );
            }

            // Get row count
            const countResult = await this.connection.query(
                `SELECT COUNT(*) as count FROM ${tableName}`
            );
            const rowCount = Number((countResult.get(0) as any)?.['count']) || 0;

            // Estimate file size (rough approximation)
            const fileSize = this.file
                ? this.formatFileSize(this.file.size)
                : this.formatFileSize(rowCount * columns.length * 50); // rough estimate

            // Generate suggestions based on column names using LLM
            console.log('🎯 Generating smart suggestions for the dataset...');
            const suggestionsStart = performance.now();
            let suggestions: string[];

            try {
                // Lazy-load OpenRouterService to avoid circular dependency
                if (!this.openRouter) {
                    const { OpenRouterService } = await import('./openrouter.service');
                    this.openRouter = this.injector.get(OpenRouterService);
                }

                const schemaPreview = {
                    columns,
                    rowCount,
                    fileSize,
                    suggestions: [], // Empty for now
                    tableName
                };

                suggestions = await lastValueFrom(this.openRouter.generateSuggestions(schemaPreview));
                const suggestionsDuration = (performance.now() - suggestionsStart).toFixed(0);
                console.log(`✅ Generated ${suggestions.length} suggestions (${suggestionsDuration}ms)`);
            } catch (error) {
                const suggestionsDuration = (performance.now() - suggestionsStart).toFixed(0);
                console.warn(`⚠️ Failed to generate LLM suggestions (${suggestionsDuration}ms), using fallback:`, error);
                suggestions = this.generateSuggestionsFallback(columns);
            }

            return {
                columns,
                rowCount,
                fileSize,
                suggestions,
                tableName
            };
        } catch (error) {
            console.error('Error getting schema:', error);
            throw error;
        }
    }

    /**
     * Execute a SQL query and return results
     */
    async executeQuery(sql: string): Promise<any[]> {
        if (!this.connection) {
            throw new Error('DuckDB not initialized');
        }

        console.log('🦆 [DuckDB] Starting query execution...');
        console.log('   SQL:', sql);
        const startTime = performance.now();

        try {
            const result = await this.connection.query(sql);
            const endTime = performance.now();
            const duration = (endTime - startTime).toFixed(2);

            console.log(`🦆 [DuckDB] Query completed in ${duration}ms`);
            console.log('   Rows returned:', result.numRows);
            console.log('   Columns:', result.numCols);

            // Convert result to array of objects
            const rows: any[] = [];
            for (let i = 0; i < result.numRows; i++) {
                const row = result.get(i);
                // Convert BigInt values to numbers for JSON serialization
                rows.push(this.convertBigIntToNumber(row));
            }

            // Show sample of results
            if (rows.length > 0) {
                console.log('   Sample result:', JSON.stringify(rows[0], null, 2));
            }

            return rows;
        } catch (error) {
            const endTime = performance.now();
            const duration = (endTime - startTime).toFixed(2);
            console.error(`❌ [DuckDB] Query failed after ${duration}ms:`, error);
            console.error('   SQL was:', sql);
            throw error;
        }
    }

    /**
     * Convert BigInt values to numbers for JSON serialization
     * DuckDB returns COUNT(*) and other aggregates as BigInt which cannot be JSON serialized
     */
    private convertBigIntToNumber(obj: any): any {
        if (obj === null || obj === undefined) {
            return obj;
        }

        if (typeof obj === 'bigint') {
            return Number(obj);
        }

        if (Array.isArray(obj)) {
            return obj.map(item => this.convertBigIntToNumber(item));
        }

        if (typeof obj === 'object') {
            const converted: any = {};
            for (const key in obj) {
                if (obj.hasOwnProperty(key)) {
                    converted[key] = this.convertBigIntToNumber(obj[key]);
                }
            }
            return converted;
        }

        return obj;
    }

    /**
     * Generate fallback suggestions when LLM fails
     */
    private generateSuggestionsFallback(columns: SchemaColumn[]): string[] {
        // Standard prompts
        const standardPrompts = [
            'What is the average base salary by department?',
            'How many employees are there in each country?',
            'What is the distribution of employees by title?',
            'How many employees are currently active vs on leave vs terminated?',
            'What is the average bonus by performance rating?',
            'How many employees work remotely vs on-site?',
            'What is the total compensation budget per department?',
            'How many employees were hired each year?',
            'What is the average age by department?',
            'Which country has the highest average base salary?'
        ];

        // Complex visualization prompts
        const complexPrompts = [
            'Show me the hiring trend by year, broken down by department — which departments grew the fastest over time?',
            'Compare the average total compensation across departments, split between high performers (Exceeds) and everyone else',
            'Is there a relationship between years of experience and base salary? Show me the average salary for each experience level',
            'For each department, what percentage of employees are remote vs on-site — and does remote work correlate with higher compensation?',
            'Show me the top 5 countries by total payroll spend, and within each country what\'s the split between base salary and bonus?'
        ];

        // Combine all prompts
        return [...standardPrompts, ...complexPrompts];
    }

    /**
     * Format byte size to human-readable string
     */
    private formatFileSize(bytes: number): string {
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
        if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
        return (bytes / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
    }

    /**
     * Clean up resources
     */
    async dispose(): Promise<void> {
        if (this.connection) {
            await this.connection.close();
            this.connection = null;
        }
        if (this.db) {
            await this.db.terminate();
            this.db = null;
        }
        this.initialized = false;
    }
}

import { Component, ViewChild, ElementRef, AfterViewChecked, OnInit, inject, model, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { OpenRouterService, ChartData } from './services/openrouter.service';
import { DuckDBService, Schema } from './services/duckdb.service';
import { SqlValidator } from './utils/sql-validator';
import { ChartComponent } from './components/chart.component';
import { lastValueFrom } from 'rxjs';

export interface Message {
  role: 'user' | 'assistant';
  content: string;
  chart?: ChartData;
  sqlQuery?: string;
}

@Component({
  selector: 'app-root',
  imports: [CommonModule, FormsModule, ChartComponent],
  templateUrl: './app.html',
  styleUrl: './app.css'
})

export class App {
  @ViewChild('scrollAnchor') scrollAnchor!: ElementRef;

  private openRouter = inject(OpenRouterService);
  private duckdb = inject(DuckDBService);

  uploadedFile = signal<File | null>(null);
  schema = signal<Schema | null>(null);
  messages = signal<Message[]>([]);
  inputText = model('');
  isThinking = signal(false);
  isDragging = signal(false);
  schemaExpanded = signal(false);
  tokenUsage = signal({ total: 0, percentage: 0 });

  private shouldScroll = false;

  ngOnInit() { }

  ngAfterViewChecked() {
    if (this.shouldScroll) {
      this.scrollAnchor?.nativeElement?.scrollIntoView({ behavior: 'smooth' });
      this.shouldScroll = false;
    }
  }

  // ── Drag & Drop ──────────────────────────────────────────
  onDragOver(e: DragEvent) {
    e.preventDefault();
    this.isDragging.set(true);
  }

  onDragLeave() {
    this.isDragging.set(false);
  }

  onDrop(e: DragEvent) {
    e.preventDefault();
    this.isDragging.set(false);
    const file = e.dataTransfer?.files[0];
    if (file) this.handleFile(file);
  }

  onFileSelect(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) this.handleFile(file);
  }

  onReset() {
    console.log('🔄 Resetting application state...');
    this.uploadedFile.set(null);
    this.schema.set(null);
    this.messages.set([]);
    this.inputText.set('');
    this.isThinking.set(false);
    this.schemaExpanded.set(false);
    this.tokenUsage.set({ total: 0, percentage: 0 });
    this.openRouter.resetSessionUsage();
    console.log('✅ Application reset complete');
  }

  toggleSchema() {
    this.schemaExpanded.set(!this.schemaExpanded());
  }

  updateTokenUsage() {
    const usage = this.openRouter.getSessionUsage();
    this.tokenUsage.set({
      total: usage.total,
      percentage: parseFloat(usage.percentageUsed)
    });
  }

  // ──File Handling ─────────────────────────────────────────
  async handleFile(file: File) {
    const startTime = performance.now();
    console.log('📂 Loading file:', file.name, `(${(file.size / 1024 / 1024).toFixed(2)} MB)`);

    this.uploadedFile.set(file);
    this.isThinking.set(true);
    this.messages.set([]);

    try {
      // Load file into DuckDB
      const loadStart = performance.now();
      await this.duckdb.loadFile(file);
      const loadDuration = (performance.now() - loadStart).toFixed(0);
      console.log(`✅ File loaded into DuckDB (${loadDuration}ms)`);

      // Extract schema
      const schemaStart = performance.now();
      const extractedSchema = await this.duckdb.getSchema();
      this.schema.set(extractedSchema);
      const schemaDuration = (performance.now() - schemaStart).toFixed(0);
      console.log(`✅ Schema extracted (${schemaDuration}ms)`);

      // Update token usage after schema extraction (includes suggestions generation)
      this.updateTokenUsage();

      const totalDuration = (performance.now() - startTime).toFixed(0);
      console.log(`✅ Total file loading time: ${totalDuration}ms`);

      // Add welcome message
      this.messages.update(msgs => [...msgs, {
        role: 'assistant',
        content: `✦ Dataset loaded: ${file.name} (${extractedSchema.rowCount.toLocaleString()} rows, ${extractedSchema.columns.length} columns). Schema extracted — ready to query. Ask me anything.`,
      }]);

      this.isThinking.set(false);
      this.shouldScroll = true;
    } catch (error) {
      const totalDuration = (performance.now() - startTime).toFixed(0);
      console.error(`❌ Error loading file after ${totalDuration}ms:`, error);
      this.isThinking.set(false);
      this.messages.update(msgs => [...msgs, {
        role: 'assistant',
        content: `❌ Error loading file: ${error instanceof Error ? error.message : 'Unknown error'}. Please try again with a different file.`,
      }]);
      this.uploadedFile.set(null);
      this.schema.set(null);
    }
  }

  // ── Messaging ─────────────────────────────────────────────
  onSuggest(text: string) {
    this.inputText.set(text);
    this.onSend();
  }

  async onSend() {
    const q = this.inputText().trim();
    const currentSchema = this.schema();
    if (!q || this.isThinking() || !currentSchema) return;

    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('🚀 USER QUESTION:', q);
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

    const startTime = performance.now();
    this.messages.update(msgs => [...msgs, { role: 'user', content: q }]);
    this.inputText.set('');
    this.isThinking.set(true);
    this.shouldScroll = true;

    try {
      // Step 1: Generate SQL query
      const step1Start = performance.now();
      console.log('📝 STEP 1: Asking Claude to generate SQL...');
      console.log('   Schema:', currentSchema.columns.map(c => `${c.name} (${c.type})`).join(', '));

      const queryResponse = await lastValueFrom(this.openRouter.generateQuery(q, currentSchema));

      if (!queryResponse) {
        throw new Error('No query generated');
      }

      const step1Duration = (performance.now() - step1Start).toFixed(0);
      console.log(`✅ STEP 1 COMPLETE: SQL generated (${step1Duration}ms)`);
      console.log('   Raw query:', queryResponse.query);

      const sqlQuery = SqlValidator.sanitize(queryResponse.query);
      console.log('   Sanitized query:', sqlQuery);

      // Validate SQL
      const validation = SqlValidator.validate(sqlQuery);
      if (!validation.valid) {
        console.error('❌ SQL VALIDATION FAILED:', validation.error);
        throw new Error(validation.error || 'Invalid SQL query');
      }
      console.log('✅ SQL validation passed');

      // Step 2: Execute query in DuckDB
      const step2Start = performance.now();
      console.log('');
      console.log('⚡ STEP 2: Executing query in DuckDB...');
      console.log('   Query:', sqlQuery);

      const queryResult = await this.duckdb.executeQuery(sqlQuery);

      const step2Duration = (performance.now() - step2Start).toFixed(0);
      console.log(`✅ STEP 2 COMPLETE: Query executed (${step2Duration}ms)`);
      console.log('   Result rows:', queryResult.length);
      console.log('   Sample data:', JSON.stringify(queryResult.slice(0, 3), null, 2));

      if (!queryResult || queryResult.length === 0) {
        console.warn('⚠️ No results returned from query');
        this.isThinking.set(false);
        this.messages.update(msgs => [...msgs, {
          role: 'assistant',
          content: 'No results found for your query. Try asking a different question.',
          sqlQuery: sqlQuery
        }]);
        this.shouldScroll = true;
        return;
      }

      // Step 3: Generate natural language answer and chart
      const step3Start = performance.now();
      console.log('');
      console.log('🎨 STEP 3: Asking Claude to generate answer + chart...');
      console.log('   Query result preview:', queryResult.slice(0, 2));

      const answerResponse = await lastValueFrom(this.openRouter.generateAnswer(q, queryResult, sqlQuery));

      if (!answerResponse) {
        throw new Error('No answer generated');
      }

      const step3Duration = (performance.now() - step3Start).toFixed(0);
      console.log(`✅ STEP 3 COMPLETE: Answer generated (${step3Duration}ms)`);
      console.log('   Answer:', answerResponse.answer);
      if (answerResponse.chart) {
        console.log('   📊 Chart Details:');
        console.log('      Type:', answerResponse.chart.type);
        console.log('      Title:', answerResponse.chart.title);
        if (answerResponse.chart.datasets) {
          console.log('      Datasets:', answerResponse.chart.datasets.length);
          answerResponse.chart.datasets.forEach((ds, i) => {
            console.log(`         ${i + 1}. ${ds.label}: ${ds.data?.length || 0} points`);
          });
        } else {
          console.log('      Data points:', answerResponse.chart.data?.length || 0);
          console.log('      Values:', answerResponse.chart.data?.slice(0, 3).join(', ') + ((answerResponse.chart.data?.length || 0) > 3 ? '...' : ''));
        }
        console.log('      Labels:', answerResponse.chart.labels?.slice(0, 3).join(', ') + (answerResponse.chart.labels.length > 3 ? '...' : ''));
        console.log('      Reason:', answerResponse.chart.reason || 'No reason provided');
      } else {
        console.log('   📊 Chart: none');
      }

      this.isThinking.set(false);
      this.messages.update(msgs => [...msgs, {
        role: 'assistant',
        content: answerResponse.answer,
        chart: answerResponse.chart,
        sqlQuery: sqlQuery
      }]);

      // Update token usage after answer generation
      this.updateTokenUsage();

      const totalDuration = (performance.now() - startTime).toFixed(0);
      console.log('');
      console.log(`✅ ALL DONE! Message added to UI (Total: ${totalDuration}ms)`);
      console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
      console.log('');

      this.shouldScroll = true;
    } catch (error) {
      console.error('');
      console.error('❌ ERROR OCCURRED:', error);
      console.error('   Error type:', error instanceof Error ? error.constructor.name : typeof error);
      console.error('   Error message:', error instanceof Error ? error.message : String(error));
      console.error('   Stack trace:', error instanceof Error ? error.stack : 'N/A');
      console.error('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
      console.error('');

      this.isThinking.set(false);
      this.messages.update(msgs => [...msgs, {
        role: 'assistant',
        content: `❌ Error: ${error instanceof Error ? error.message : 'Unknown error'}. Please try rephrasing your question.`
      }]);
      this.shouldScroll = true;
    }
  }
}
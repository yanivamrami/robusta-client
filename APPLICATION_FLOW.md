# DataChat Application Flow

## Overview
DataChat is an AI-powered data analysis tool that combines DuckDB (SQL engine), Claude 3.5 Sonnet (LLM), and Chart.js to enable natural language querying of CSV files with automatic visualizations.

---

## Complete Flow

### 1. File Upload
**Entry Point:** User drops or selects a CSV file

**Trigger Methods:**
- `onDrop(e: DragEvent)` - Drag and drop
- `onFileSelect(e: Event)` - File input selection

**Both call:** `handleFile(file: File)`

---

### 2. File Processing (`handleFile`)

#### 2.1 Load File into DuckDB
```typescript
await this.duckdb.loadFile(file)
```
- Initializes DuckDB-WASM in the browser
- Streams CSV file into in-memory SQL database
- Creates a table named `data`

**Memory Efficiency:**
The CSV loading is **streaming-based** and does NOT load the entire file into memory:

1. **File Registration:**
   ```typescript
   await this.db.registerFileHandle(
       file.name,
       file,
       duckdb.DuckDBDataProtocol.BROWSER_FILEREADER,
       true
   );
   ```
   - Creates a **file handle** (pointer to the file, not a copy)
   - Uses `BROWSER_FILEREADER` protocol for streaming access
   - The `File` object is just a reference (~few bytes)

2. **Streaming Processing:**
   ```typescript
   await this.connection.query(
       `CREATE TABLE data AS 
        SELECT * FROM read_csv('${file.name}', 
          header=1, auto_detect=true, sample_size=-1
        )`
   );
   ```
   - Reads file in **chunks** (256KB-1MB blocks)
   - Processes each chunk and stores in **columnar format** (compressed)
   - Only keeps working memory (~100-500MB) regardless of file size

3. **Memory Usage Examples:**
   | File Size | Browser Memory Used | Storage Format |
   |-----------|---------------------|----------------|
   | 100MB CSV | ~50-150MB | Compressed columnar |
   | 1GB CSV | ~200-500MB | Block-based streaming |
   | 5GB CSV | ~500MB-1GB | Chunked + compressed |

**Key Point:** DuckDB-WASM handles large files gracefully without loading them entirely into JavaScript memory. The columnar storage format provides excellent compression and query performance.

#### 2.2 Extract Schema
```typescript
const extractedSchema = await this.duckdb.getSchema()
```
**Returns:**
- Column names and types
- Row count
- File size
- 15 dynamically generated suggestion prompts based on actual schema (via Claude)

**Suggestion Generation Process:**
1. Extracts column names and types from the loaded table
2. Sends schema details to Claude via OpenRouter API
3. Claude analyzes the columns and generates contextual questions:
   - 10 simple questions (single metric, single dimension)
   - 5 complex questions (multi-dimensional, relationships, trends)
4. Questions use **actual column names** from the CSV
5. Fallback to generic suggestions if LLM call fails

**Example:**
- CSV columns: `employee_name`, `salary`, `department`, `hire_date`
- Generated suggestion: "What is the average salary by department?"
- Another suggestion: "Show me the hiring trend by year, broken down by department"

**Time Cost:** Adds ~1-2 seconds to schema extraction (async LLM call)

#### 2.3 Update UI
- Sets `uploadedFile` signal
- Sets `schema` signal
- Adds welcome message to `messages` array
- Displays schema panel (collapsed by default)
- Shows suggestion prompts (dynamically generated based on actual columns)

**Total Time:** ~3-5 seconds for typical CSV files (includes LLM suggestion generation)

---

### 3. User Query Interaction

**Two Options:**
1. **Click Suggestion:** `onSuggest(text)` - Populates input and auto-sends
2. **Type Question:** User enters natural language question and clicks send

**Both call:** `onSend()`

---

### 4. Query Processing (`onSend`) - Three-Step Pipeline

#### Step 1: SQL Generation (Claude)
```typescript
const queryResponse = await this.openRouter.generateQuery(q, currentSchema)
```

**Input:**
- User question
- Database schema (columns, types, row count)

**LLM Prompt Includes:**
- Task: Convert natural language to SQL
- Schema information
- Instructions: Use `data` table, return single-line JSON
- Format: `{"query": "SELECT ..."}`

**Output:**
- SQL query string (e.g., `SELECT column, COUNT(*) FROM data GROUP BY column`)

**Post-Processing:**
- `SqlValidator.sanitize()` - Removes markdown, comments
- `SqlValidator.validate()` - Ensures only SELECT, no dangerous operations

**Typical Time:** 800-1500ms

---

#### Step 2: SQL Execution (DuckDB)
```typescript
const queryResult = await this.duckdb.executeQuery(sqlQuery)
```

**Process:**
- Executes SQL query against the `data` table
- Converts BigInt values to Numbers (JSON compatibility)
- Returns array of result objects

**Example Output:**
```json
[
  { "department": "Sales", "count": 45 },
  { "department": "Engineering", "count": 62 },
  { "department": "Marketing", "count": 28 }
]
```

**Typical Time:** 50-500ms (depends on query complexity and data size)

---

#### Step 3: Answer & Chart Generation (Claude)
```typescript
const answerResponse = await this.openRouter.generateAnswer(q, queryResult, sqlQuery)
```

**Input:**
- Original user question
- Query results (data)
- SQL query used

**LLM Prompt Includes:**
- Task: Generate natural language answer + optional chart
- Query results
- Chart type guidelines (6 types: bar, line, pie, doughnut, radar, scatter)
- Multi-dataset format explanation
- Instructions: Return single-line JSON

**Output Format:**
```json
{
  "answer": "Natural language explanation...",
  "chart": {
    "type": "bar",
    "title": "Chart Title",
    "labels": ["Label1", "Label2"],
    "datasets": [
      {
        "label": "Dataset 1",
        "data": [10, 20, 30]
      }
    ],
    "reason": "Why this chart type was chosen"
  }
}
```

**Chart Types:**
- **Bar:** Comparisons, rankings, categories
- **Line:** Trends over time, continuous data
- **Pie/Doughnut:** Proportions, percentages
- **Radar:** Multi-dimensional comparisons
- **Scatter:** Correlations, distributions

**Multi-Dataset Support:**
- Stacked bar charts for comparing multiple metrics
- Up to 8 distinct colors for datasets

**Typical Time:** 1000-2000ms

---

### 5. Display Results

#### 5.1 Update Messages
```typescript
this.messages.update(msgs => [...msgs, {
  role: 'assistant',
  content: answerResponse.answer,
  chart: answerResponse.chart,
  sqlQuery: sqlQuery
}])
```

#### 5.2 Render in UI
- **Assistant Avatar:** ✦ symbol
- **Message Bubble:** Natural language answer
- **Chart Visualization:** Rendered via Chart.js (if applicable)
- **SQL Query:** Displayed below in monospace font

#### 5.3 Auto-Scroll
- Scrolls to latest message smoothly
- Triggered by `shouldScroll` flag

**Total Pipeline Time:** 2-4 seconds per query

---

## State Management (Angular Signals)

### Core Signals
- `uploadedFile: signal<File | null>` - Current CSV file
- `schema: signal<Schema | null>` - Database schema
- `messages: signal<Message[]>` - Chat history
- `inputText: model<string>` - User input (two-way binding)
- `isThinking: signal<boolean>` - Loading state
- `isDragging: signal<boolean>` - Drag-over state
- `schemaExpanded: signal<boolean>` - Schema panel toggle

### Benefits
- Automatic change detection
- No manual `ChangeDetectorRef` needed
- Optimal reactivity with minimal CD cycles

---

## Performance Metrics

### Logged Operations
1. **File Loading:** Total time from upload to ready
2. **SQL Generation:** Claude query generation time
3. **Query Execution:** DuckDB execution time
4. **Answer Generation:** Claude answer + chart generation time
5. **Total Pipeline:** End-to-end question → answer time

### Console Output Example
```
📂 Loading file: sales.csv (2.45 MB)
✅ File loaded into DuckDB (1250ms)
✅ Schema extracted (340ms)
✅ Total file loading time: 1590ms

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🚀 USER QUESTION: What are the top 5 departments by headcount?
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📝 STEP 1: Asking Claude to generate SQL...
✅ STEP 1 COMPLETE: SQL generated (920ms)
⚡ STEP 2: Executing query in DuckDB...
✅ STEP 2 COMPLETE: Query executed (180ms)
🎨 STEP 3: Asking Claude to generate answer + chart...
✅ STEP 3 COMPLETE: Answer generated (1450ms)
✅ ALL DONE! (Total: 2550ms)
```

---

## Error Handling

### File Loading Errors
- Invalid CSV format
- File too large for browser memory
- DuckDB initialization failure

**Result:** Error message displayed, file upload cleared

### Query Processing Errors
- SQL validation failure
- Query execution error (syntax, invalid columns)
- No results returned
- LLM API failure
- JSON parsing error

**Result:** Error message displayed in chat, user can retry

---

## Key Technologies

- **Frontend:** Angular 21 (standalone components, signals)
- **Database:** DuckDB-WASM 1.33.1 (client-side SQL)
- **AI:** OpenRouter API → Claude 3.5 Sonnet
- **Charting:** Chart.js 4.5.1
- **Language:** TypeScript 5.7+

---

## Reset Functionality

**Trigger:** Click × button next to filename

**Action:** `onReset()`
- Clears `uploadedFile`
- Clears `schema`
- Clears `messages`
- Clears `inputText`
- Resets `isThinking`
- Collapses `schemaExpanded`

**Result:** Returns to upload screen

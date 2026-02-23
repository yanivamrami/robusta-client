# DataChat - AI-Powered Data Analysis

Ask questions about your CSV/Excel files using natural language. Powered by DuckDB-WASM for local data processing and Claude via OpenRouter for intelligent query generation and insights.

## Features

- 📊 **Local Data Processing** - Files stay in your browser using DuckDB-WASM
- 🤖 **AI-Powered Queries** - Claude generates SQL and provides insights
- 📈 **Automatic Visualizations** - Charts generated based on query results
- 💾 **Large File Support** - Handle files of any size efficiently
- 🔒 **Privacy First** - No data leaves your browser except for AI prompts

## Architecture

```
User uploads CSV/Excel
    ↓
DuckDB-WASM loads file & extracts schema
    ↓
User asks: "What's the average salary by department?"
    ↓
Claude generates: SELECT department, AVG(salary) FROM data GROUP BY department
    ↓
DuckDB executes query locally
    ↓
Claude generates: Natural language answer + Chart config
    ↓
Display answer + Render chart
```

## Setup

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Set your OpenRouter API key**
   
   Edit `src/environments/environment.ts` and add your API key:
   ```typescript
   export const environment = {
     production: false,
     openRouterApiKey: 'YOUR_API_KEY_HERE'
   };
   ```

   Get your API key from: https://openrouter.ai/keys

3. **Run the development server**
   ```bash
   npm start
   ```

4. **Open in browser**
   Navigate to `http://localhost:4200`

## Usage

1. **Upload a file** - Drop a CSV/Excel file or click to browse
2. **Review schema** - See columns, types, and row count
3. **Ask questions** - Type natural language questions about your data
   - "What's the distribution of customers by region?"
   - "Show me the top 10 products by revenue"
   - "Compare sales trends over time"
4. **Get insights** - Receive answers with automatic visualizations

## Supported File Types

- `.csv` - CSV files
- `.xls` - Excel 97-2003
- `.xlsx` - Excel 2007+

## Technologies

- **Angular 21** - Frontend framework
- **DuckDB-WASM** - In-browser SQL database
- **Claude 3.5 Sonnet** - AI model via OpenRouter
- **Chart.js** - Data visualization
- **TypeScript** - Type-safe development

## Security

- **SQL Injection Protection** - Only SELECT queries allowed
- **Query Validation** - Whitelist safe SQL patterns
- **Local Processing** - Data never uploaded to servers
- **API Key Safety** - Environment files in .gitignore

## Development

- `npm start` - Start dev server
- `npm run build` - Build for production
- `npm test` - Run tests

## License

Private project

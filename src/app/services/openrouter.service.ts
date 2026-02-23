import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { environment } from '../../environments/environment';
import { Schema } from './duckdb.service';

export interface OpenRouterRequest {
    model: string;
    messages: { role: string; content: string }[];
}

export interface OpenRouterResponse {
    choices: {
        message: {
            content: string;
        };
    }[];
}

export interface QueryResponse {
    query: string;
}

export interface ChartData {
    type: 'bar' | 'line' | 'pie' | 'doughnut' | 'radar' | 'scatter';
    title: string;
    labels: string[];
    data?: number[];  // For simple single-dataset charts
    datasets?: {      // For multi-dataset charts (comparisons)
        label: string;
        data: number[];
    }[];
    reason?: string;
}

export interface AnswerResponse {
    answer: string;
    chart?: ChartData;
}

@Injectable({
    providedIn: 'root'
})
export class OpenRouterService {
    private apiUrl = 'https://openrouter.ai/api/v1/chat/completions';

    constructor(private http: HttpClient) { }

    sendMessage(messages: { role: string; content: string }[]): Observable<OpenRouterResponse> {
        const headers = new HttpHeaders({
            'Authorization': `Bearer ${environment.openRouterApiKey}`,
            'Content-Type': 'application/json',
            'HTTP-Referer': window.location.origin,
            'X-Title': 'DataChat App'
        });

        const body: OpenRouterRequest = {
            model: 'anthropic/claude-sonnet-4-6',
            messages: messages
        };

        return this.http.post<OpenRouterResponse>(this.apiUrl, body, { headers });
    }

    /**
     * Step 1: Generate SQL query from natural language question
     */
    generateQuery(question: string, schema: Schema): Observable<QueryResponse> {
        const schemaDescription = schema.columns
            .map(c => `${c.name} (${c.type})`)
            .join(', ');

        const systemPrompt = `You are a SQL expert. Generate a DuckDB SQL query to answer the user's question.
The table name is "${schema.tableName}" with ${schema.rowCount} rows and these columns: ${schemaDescription}.

CRITICAL RULES: 
- Respond ONLY with valid JSON in this exact format: {"query": "SELECT ..."}
- The JSON must be on a SINGLE LINE with no literal newlines in string values
- Put the entire SQL query on one line, using spaces instead of newlines
- Example: {"query": "SELECT col1, col2 FROM data WHERE x > 10"}
- Use only SELECT statements
- Use the table name "${schema.tableName}"
- Keep queries efficient with LIMIT when appropriate
- **USE EXACT COLUMN NAMES** from the schema - DO NOT modify, normalize, or change them in any way
- If a column name contains spaces or special characters, wrap it in double quotes: "Base Salary" not Base_Salary
- Examples: SELECT "Base Salary", "Employee ID" FROM data (NOT SELECT Base_Salary, Employee_ID)
- If a column appears to be numeric but is VARCHAR, use CAST: CAST("Base Salary" AS DOUBLE)
- For aggregations on VARCHAR columns, always cast: AVG(CAST("Base Salary" AS DOUBLE))
- No explanations, only the JSON object on a single line`;

        const messages = [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: question }
        ];

        console.log('🤖 [OpenRouter] Sending query generation request to Claude');
        console.log('   User question:', question);
        console.log('   Schema columns:', schemaDescription);

        return this.sendMessage(messages).pipe(
            map(response => {
                const content = response.choices[0]?.message?.content || '{}';
                console.log('🤖 [OpenRouter] Received response from Claude:');
                console.log('   Raw response:', content);

                try {
                    // Try to extract JSON from markdown code blocks if present
                    let jsonStr = content;
                    const jsonMatch = content.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/);
                    if (jsonMatch) {
                        jsonStr = jsonMatch[1];
                        console.log('   Extracted JSON from code block');
                    }

                    const parsed = JSON.parse(jsonStr);
                    if (!parsed.query) {
                        throw new Error('No query field in response');
                    }
                    console.log('   Parsed query:', parsed.query);
                    return { query: parsed.query };
                } catch (error) {
                    console.error('❌ [OpenRouter] Failed to parse query response:', content, error);
                    throw new Error('Failed to generate valid SQL query. Please try rephrasing your question.');
                }
            })
        );
    }

    /**
     * Step 2: Generate natural language answer and chart config from query results
     */
    generateAnswer(question: string, queryResult: any[], sqlQuery: string): Observable<AnswerResponse> {
        const resultStr = JSON.stringify(queryResult, null, 2);

        const systemPrompt = `You are a data analyst assistant. Based on the query results, provide a natural language answer and optionally a chart configuration.

IMPORTANT:
- Respond ONLY with valid JSON on a SINGLE LINE
- The JSON must NOT contain literal newlines - keep everything on one line
- The chart field is optional - only include it if the data is suitable for visualization
- Keep the answer concise and insightful
- No explanations outside the JSON object

CHART DATA FORMATS:

**For simple single-metric charts (pie, doughnut, simple bar):**
{"answer": "...", "chart": {"type": "pie", "title": "Chart Title", "labels": ["A", "B"], "data": [100, 200], "reason": "..."}}

**For multi-metric comparisons (comparing base salary vs bonus, multiple departments over time):**
{"answer": "...", "chart": {"type": "bar", "title": "Chart Title", "labels": ["Country1", "Country2"], "datasets": [{"label": "Base Salary", "data": [100, 200]}, {"label": "Bonus", "data": [50, 75]}], "reason": "..."}}

Use "datasets" format when comparing multiple metrics side-by-side (e.g., Base Salary vs Bonus)

CHART TYPE SELECTION GUIDELINES:

Supported types: "bar", "line", "pie", "doughnut", "radar", "scatter"

1. **bar**: Best for comparing discrete categories or groups
   - Use when: Comparing values across different categories (e.g., sales by region, counts by department)
   - Data structure: 2-20 categories work best
   - Example: "Show revenue by product category"

2. **line**: Best for showing trends over time or continuous progressions
   - Use when: Data has temporal sequence or continuous ordering (dates, time periods, sequential steps)
   - Data structure: 3+ data points with meaningful order
   - Example: "Show monthly sales trend", "Track year-over-year growth"

3. **pie**: Best for showing parts of a whole (proportions)
   - Use when: Showing percentage breakdown or relative proportions
   - Data structure: 2-6 categories (too many slices become unreadable)
   - Data should sum to a meaningful whole
   - Example: "Market share distribution", "Budget allocation by department"

4. **doughnut**: Similar to pie but with better label visibility
   - Use when: Same as pie chart but with more categories (3-8)
   - Better for emphasizing the values in the center
   - Example: "Employee distribution by role", "Expense categories"

5. **radar**: Best for comparing multiple variables across items
   - Use when: Showing multi-dimensional data (3-8 dimensions)
   - Comparing profiles or capabilities across metrics
   - Data structure: Same set of metrics for multiple items
   - Example: "Compare product features", "Skills assessment across team members"

6. **scatter**: Best for showing relationships between two numeric variables
   - Use when: Exploring correlations or patterns between two continuous variables
   - Data structure: Pairs of numeric values
   - Example: "Salary vs years of experience", "Price vs size correlation"

SELECTION LOGIC:
- Consider the question intent: comparison? trend? proportion? correlation?
- Check data structure: How many rows? How many columns? Are values numeric?
- For time-based data: prefer line charts
- For categorical comparisons: prefer bar charts
- For proportional breakdowns: prefer pie/doughnut (only if data sums to a meaningful whole)
- For multi-metric comparisons: consider radar
- For correlation analysis: use scatter
- If data has 1-2 rows and 2-6 columns: consider pie/doughnut or bar
- If data has 3+ rows with ordering: consider line or bar
- Always include a brief "reason" explaining why you chose this chart type`;

        const userPrompt = `Question: ${question}
SQL Query: ${sqlQuery}
Results: ${resultStr}

Provide a natural language answer and chart config if appropriate.`;

        const messages = [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt }
        ];

        console.log('🎨 [OpenRouter] Sending answer generation request to Claude');
        console.log('   Query result rows:', queryResult.length);
        console.log('   Query result columns:', queryResult.length > 0 ? Object.keys(queryResult[0]).length : 0);
        console.log('   Sample result:', JSON.stringify(queryResult.slice(0, 2), null, 2));

        return this.sendMessage(messages).pipe(
            map(response => {
                const content = response.choices[0]?.message?.content || '{}';
                console.log('🎨 [OpenRouter] Received response from Claude:');
                console.log('   Raw response:', content.substring(0, 200) + '...');

                try {
                    // Try to extract JSON from markdown code blocks if present
                    let jsonStr = content;
                    const jsonMatch = content.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/);
                    if (jsonMatch) {
                        jsonStr = jsonMatch[1];
                        console.log('   Extracted JSON from code block');
                    }

                    const parsed = JSON.parse(jsonStr);
                    if (!parsed.answer) {
                        throw new Error('No answer field in response');
                    }

                    // Fallback: Convert legacy format (data, data2, dataLabels) to new format (datasets)
                    if (parsed.chart && parsed.chart.data2 && parsed.chart.dataLabels) {
                        console.log('   ⚠️  Converting legacy format to datasets format');
                        parsed.chart.datasets = [
                            {
                                label: parsed.chart.dataLabels[0] || 'Dataset 1',
                                data: parsed.chart.data
                            },
                            {
                                label: parsed.chart.dataLabels[1] || 'Dataset 2',
                                data: parsed.chart.data2
                            }
                        ];
                        delete parsed.chart.data;
                        delete parsed.chart.data2;
                        delete parsed.chart.dataLabels;
                    }

                    console.log('   Parsed answer:', parsed.answer.substring(0, 100) + '...');
                    if (parsed.chart) {
                        console.log('   📊 Chart selected:', parsed.chart.type);
                        console.log('      Chart title:', parsed.chart.title);
                        if (parsed.chart.datasets) {
                            console.log('      Datasets:', parsed.chart.datasets.length);
                            parsed.chart.datasets.forEach((ds: any, i: number) => {
                                console.log(`         ${i + 1}. ${ds.label}: ${ds.data?.length || 0} points`);
                            });
                        } else {
                            console.log('      Data points:', parsed.chart.data?.length || 0);
                        }
                        console.log('      Labels:', parsed.chart.labels?.length || 0);
                        console.log('      Reason:', parsed.chart.reason || 'No reason provided');
                    } else {
                        console.log('   📊 Chart: none (data not suitable for visualization)');
                    }

                    return {
                        answer: parsed.answer,
                        chart: parsed.chart || undefined
                    };
                } catch (error) {
                    console.error('❌ [OpenRouter] Failed to parse answer response:', content, error);
                    // Return a fallback answer
                    return {
                        answer: 'Query executed successfully. Results retrieved from the database.',
                        chart: undefined
                    };
                }
            })
        );
    }
}

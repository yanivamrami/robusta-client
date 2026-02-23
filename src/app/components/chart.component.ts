import { Component, Input, OnInit, ViewChild, ElementRef, AfterViewInit, OnChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Chart, ChartConfiguration, registerables } from 'chart.js';

Chart.register(...registerables);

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

@Component({
    selector: 'app-chart',
    imports: [CommonModule],
    template: `
    <div class="chart-container">
      <canvas #chartCanvas></canvas>
    </div>
  `,
    styles: [`
    .chart-container {
      position: relative;
      width: 100%;
      height: 100%;
      max-height: 100%;
      overflow: hidden;
    }
    canvas {
      max-width: 100%;
      max-height: 100%;
    }
  `]
})
export class ChartComponent implements AfterViewInit, OnInit, OnChanges {
    @Input() chartData!: ChartData;
    @ViewChild('chartCanvas') canvasRef!: ElementRef<HTMLCanvasElement>;

    private chart: Chart | null = null;

    ngOnInit() { }

    ngAfterViewInit() {
        if (this.chartData) {
            this.renderChart();
        }
    }

    ngOnChanges() {
        if (this.chart && this.chartData) {
            this.chart.destroy();
            this.renderChart();
        }
    }

    private renderChart() {
        if (!this.canvasRef) return;

        const ctx = this.canvasRef.nativeElement.getContext('2d');
        if (!ctx) return;

        // Determine if we have multiple datasets
        const hasMultipleDatasets = this.chartData.datasets && this.chartData.datasets.length > 0;

        const config: ChartConfiguration = {
            type: this.chartData.type as any,
            data: {
                labels: this.chartData.labels,
                datasets: hasMultipleDatasets
                    ? this.chartData.datasets!.map((ds, i) => ({
                        label: ds.label,
                        data: ds.data,
                        backgroundColor: this.getDatasetColor(i, 0.7),
                        borderColor: this.getDatasetColor(i, 1),
                        borderWidth: 2
                    }))
                    : [{
                        label: this.chartData.title,
                        data: this.chartData.data || [],
                        backgroundColor: this.getBackgroundColors(this.chartData.type),
                        borderColor: this.getBorderColors(this.chartData.type),
                        borderWidth: 1
                    }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        display: hasMultipleDatasets || this.chartData.type === 'pie' || this.chartData.type === 'doughnut' || this.chartData.type === 'radar',
                        position: 'bottom',
                        labels: {
                            color: '#e2e8f0'
                        }
                    },
                    title: {
                        display: false
                    }
                },
                scales: this.getScalesConfig(hasMultipleDatasets)
            }
        };

        this.chart = new Chart(ctx, config);
    }

    private getScalesConfig(hasMultipleDatasets: boolean = false): any {
        const type = this.chartData.type;

        // No scales for pie, doughnut
        if (type === 'pie' || type === 'doughnut') {
            return undefined;
        }

        // Radar chart needs special scale configuration
        if (type === 'radar') {
            return {
                r: {
                    beginAtZero: true,
                    ticks: {
                        color: '#e2e8f0',
                        backdropColor: 'rgba(0, 0, 0, 0)'
                    },
                    grid: {
                        color: 'rgba(255, 255, 255, 0.08)'
                    },
                    pointLabels: {
                        color: '#e2e8f0'
                    }
                }
            };
        }

        // For bar charts with multiple datasets, enable stacking
        if (type === 'bar' && hasMultipleDatasets) {
            return {
                x: {
                    stacked: true,
                    ticks: {
                        color: '#e2e8f0'
                    },
                    grid: {
                        color: 'rgba(255, 255, 255, 0.08)'
                    }
                },
                y: {
                    stacked: true,
                    beginAtZero: true,
                    ticks: {
                        color: '#e2e8f0'
                    },
                    grid: {
                        color: 'rgba(255, 255, 255, 0.08)'
                    }
                }
            };
        }

        // Standard x/y scales for bar, line, scatter
        return {
            y: {
                beginAtZero: true,
                ticks: {
                    color: '#e2e8f0'
                },
                grid: {
                    color: 'rgba(255, 255, 255, 0.08)'
                }
            },
            x: {
                ticks: {
                    color: '#e2e8f0'
                },
                grid: {
                    color: 'rgba(255, 255, 255, 0.08)'
                }
            }
        };
    }

    private getDatasetColor(index: number, alpha: number): string {
        const colors = [
            `rgba(99, 102, 241, ${alpha})`,   // Indigo
            `rgba(236, 72, 153, ${alpha})`,   // Pink
            `rgba(34, 197, 94, ${alpha})`,    // Green
            `rgba(251, 146, 60, ${alpha})`,   // Orange
            `rgba(168, 85, 247, ${alpha})`,   // Purple
            `rgba(14, 165, 233, ${alpha})`,   // Sky
            `rgba(234, 179, 8, ${alpha})`,    // Yellow
            `rgba(239, 68, 68, ${alpha})`     // Red
        ];
        return colors[index % colors.length];
    }

    private getBackgroundColors(type: string): string | string[] {
        if (type === 'pie' || type === 'doughnut' || type === 'radar') {
            return [
                'rgba(110, 231, 247, 0.7)',
                'rgba(167, 139, 250, 0.7)',
                'rgba(251, 191, 36, 0.7)',
                'rgba(239, 68, 68, 0.7)',
                'rgba(34, 197, 94, 0.7)',
                'rgba(236, 72, 153, 0.7)',
                'rgba(59, 130, 246, 0.7)',
                'rgba(249, 115, 22, 0.7)'
            ];
        }
        return 'rgba(110, 231, 247, 0.7)';
    }

    private getBorderColors(type: string): string | string[] {
        if (type === 'pie' || type === 'doughnut' || type === 'radar') {
            return [
                'rgba(110, 231, 247, 1)',
                'rgba(167, 139, 250, 1)',
                'rgba(251, 191, 36, 1)',
                'rgba(239, 68, 68, 1)',
                'rgba(34, 197, 94, 1)',
                'rgba(236, 72, 153, 1)',
                'rgba(59, 130, 246, 1)',
                'rgba(249, 115, 22, 1)'
            ];
        }
        return 'rgba(110, 231, 247, 1)';
    }

    ngOnDestroy() {
        if (this.chart) {
            this.chart.destroy();
        }
    }
}

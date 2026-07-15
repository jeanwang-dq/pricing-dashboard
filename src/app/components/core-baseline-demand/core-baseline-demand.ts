import { isPlatformBrowser } from '@angular/common';
import { Component, inject, Input, OnChanges, PLATFORM_ID, SimpleChanges } from '@angular/core';
import { EChartsOption } from 'echarts';
import { NgxEchartsDirective } from 'ngx-echarts';

import { BaselineVsActualData } from '../../models/core-analytics.model';

@Component({
  selector: 'app-core-baseline-demand',
  imports: [NgxEchartsDirective],
  templateUrl: './core-baseline-demand.html',
  styleUrl: '../core-chart.scss',
})
export class CoreBaselineDemand implements OnChanges {
  private readonly platformId = inject(PLATFORM_ID);
  @Input({ required: true }) data!: BaselineVsActualData;
  readonly isBrowser = isPlatformBrowser(this.platformId);
  chartOptions: EChartsOption = {};

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['data']) {
      this.chartOptions = {
        tooltip: { trigger: 'axis' },
        legend: { data: ['Baseline', 'Actual', 'Normalized'], bottom: 0 },
        xAxis: { type: 'category', data: this.data.points.map((p) => p.label) },
        yAxis: [{ type: 'value' }, { type: 'value' }],
        series: [
          { name: 'Baseline', type: 'bar', data: this.data.points.map((p) => p.baseline) },
          { name: 'Actual', type: 'bar', data: this.data.points.map((p) => p.actual) },
          {
            name: 'Normalized',
            type: 'line',
            yAxisIndex: 1,
            data: this.data.points.map((p) => p.normalizedIndex),
          },
        ],
      };
    }
  }
}

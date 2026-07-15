import { isPlatformBrowser } from '@angular/common';
import {
  Component,
  inject,
  Input,
  OnChanges,
  PLATFORM_ID,
  SimpleChanges,
} from '@angular/core';
import { EChartsOption } from 'echarts';
import { NgxEchartsDirective } from 'ngx-echarts';

import { FeatureImportanceItem } from '../../models/ai-channel-analytics.model';

@Component({
  selector: 'app-ai-feature-importance',
  imports: [NgxEchartsDirective],
  templateUrl: './ai-feature-importance.html',
  styleUrl: '../core-chart.scss',
})
export class AiFeatureImportance implements OnChanges {
  private readonly platformId = inject(PLATFORM_ID);

  @Input({ required: true }) data!: FeatureImportanceItem[];

  readonly isBrowser = isPlatformBrowser(this.platformId);
  chartOptions: EChartsOption = {};

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['data'] || !this.data.length) {
      return;
    }

    const sorted = [...this.data].sort((a, b) => a.importance - b.importance);

    this.chartOptions = {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params) => {
          const item = (Array.isArray(params) ? params[0] : params) as { name: string; value: number };
          return `${item.name}<br/>重要性：${item.value.toFixed(1)}%`;
        },
      },
      grid: { left: 110, right: 50, top: 10, bottom: 20 },
      xAxis: {
        type: 'value',
        max: 100,
        axisLabel: { formatter: '{value}%' },
      },
      yAxis: {
        type: 'category',
        data: sorted.map((item) => item.label),
        axisLabel: { fontSize: 12 },
      },
      series: [
        {
          name: '特徵重要性',
          type: 'bar',
          data: sorted.map((item) => Number(item.importance.toFixed(1))),
          itemStyle: { color: '#4a6fa5' },
          label: {
            show: true,
            position: 'right',
            formatter: '{c}%',
          },
        },
      ],
    };
  }
}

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

import { ConfusionMatrixData } from '../../models/ai-channel-analytics.model';

@Component({
  selector: 'app-ai-confusion-matrix',
  imports: [NgxEchartsDirective],
  templateUrl: './ai-confusion-matrix.html',
  styleUrl: '../core-chart.scss',
})
export class AiConfusionMatrix implements OnChanges {
  private readonly platformId = inject(PLATFORM_ID);

  @Input({ required: true }) data!: ConfusionMatrixData;

  readonly isBrowser = isPlatformBrowser(this.platformId);
  chartOptions: EChartsOption = {};

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['data'] || !this.data.labels.length) {
      return;
    }

    const heatmapData: [number, number, number][] = [];
    for (let row = 0; row < this.data.matrix.length; row += 1) {
      for (let col = 0; col < this.data.matrix[row].length; col += 1) {
        heatmapData.push([col, row, this.data.matrix[row][col]]);
      }
    }

    this.chartOptions = {
      tooltip: {
        position: 'top',
        formatter: (params) => {
          const value = (Array.isArray(params) ? params[0] : params).value as number[];
          const [predIdx, actualIdx, count] = value;
          return `實際：${this.data.labels[actualIdx]}<br/>預測：${this.data.labels[predIdx]}<br/>筆數：${count}`;
        },
      },
      grid: { left: 120, right: 40, top: 20, bottom: 100 },
      xAxis: {
        type: 'category',
        name: '預測通路',
        nameLocation: 'middle',
        nameGap: 70,
        data: this.data.labels,
        axisLabel: { rotate: 35, fontSize: 11 },
        splitArea: { show: true },
      },
      yAxis: {
        type: 'category',
        name: '實際通路',
        data: this.data.labels,
        axisLabel: { fontSize: 11 },
        splitArea: { show: true },
      },
      visualMap: {
        min: 0,
        max: this.data.maxValue || 1,
        calculable: false,
        orient: 'horizontal',
        left: 'center',
        bottom: 0,
        inRange: { color: ['#f0f4f8', '#4a6fa5'] },
      },
      series: [
        {
          name: '混淆矩陣',
          type: 'heatmap',
          data: heatmapData,
          label: {
            show: true,
            formatter: (params) => {
              const value = params.value as number[];
              return value[2] > 0 ? String(value[2]) : '';
            },
          },
          emphasis: {
            itemStyle: { shadowBlur: 10, shadowColor: 'rgba(0,0,0,0.2)' },
          },
        },
      ],
    };
  }
}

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

import { LeakageHeatmapData } from '../../models/analytics.model';

@Component({
  selector: 'app-leakage-heatmap',
  imports: [NgxEchartsDirective],
  templateUrl: './leakage-heatmap.html',
  styleUrl: './leakage-heatmap.scss',
})
export class LeakageHeatmap implements OnChanges {
  private readonly platformId = inject(PLATFORM_ID);

  @Input({ required: true }) heatmapData!: LeakageHeatmapData;

  readonly isBrowser = isPlatformBrowser(this.platformId);
  chartOptions: EChartsOption = {};

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['heatmapData']) {
      this.chartOptions = this.buildChartOptions(this.heatmapData);
    }
  }

  private buildChartOptions(data: LeakageHeatmapData): EChartsOption {
    const values = data.cells.map((cell) => cell.avgLeakage);
    const minValue = values.length ? Math.min(...values) : 0;
    const maxValue = values.length ? Math.max(...values) : 0;

    return {
      tooltip: {
        position: 'top',
        formatter: (params) => {
          if (!params || typeof params !== 'object' || !('data' in params)) {
            return '';
          }

          const point = params.data as [number, number, number];
          const cell = data.cells.find(
            (item) => item.weekIndex === point[0] && item.channelIndex === point[1],
          );

          if (!cell) {
            return '';
          }

          return [
            `通路：${cell.channel}`,
            `週次：${cell.week}`,
            `平均隱藏折扣：NT$${cell.avgLeakage.toFixed(0)}`,
          ].join('<br/>');
        },
      },
      grid: {
        left: 120,
        right: 24,
        top: 24,
        bottom: 80,
      },
      xAxis: {
        type: 'category',
        data: data.weeks,
        splitArea: { show: true },
      },
      yAxis: {
        type: 'category',
        data: data.channels,
        splitArea: { show: true },
      },
      visualMap: {
        min: minValue,
        max: maxValue,
        calculable: true,
        orient: 'horizontal',
        left: 'center',
        bottom: 0,
        inRange: {
          color: ['#5a8f6b', '#d4b85f', '#b85c4f'],
        },
      },
      series: [
        {
          type: 'heatmap',
          data: data.cells.map((cell) => [cell.weekIndex, cell.channelIndex, cell.avgLeakage]),
          label: {
            show: true,
            formatter: (params) => {
              const point = params.data as [number, number, number];
              return point[2].toFixed(0);
            },
          },
          emphasis: {
            itemStyle: {
              shadowBlur: 8,
              shadowColor: 'rgba(0, 0, 0, 0.15)',
            },
          },
        },
      ],
    };
  }
}

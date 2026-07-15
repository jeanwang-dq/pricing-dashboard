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

import { RevenueDistributionData } from '../../models/core-analytics.model';

@Component({
  selector: 'app-core-revenue-distribution',
  imports: [NgxEchartsDirective],
  templateUrl: './core-revenue-distribution.html',
  styleUrl: '../core-chart.scss',
})
export class CoreRevenueDistribution implements OnChanges {
  private readonly platformId = inject(PLATFORM_ID);

  @Input({ required: true }) distributionData!: RevenueDistributionData;

  readonly isBrowser = isPlatformBrowser(this.platformId);
  chartOptions: EChartsOption = {};

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['distributionData']) {
      this.chartOptions = this.buildOptions(this.distributionData);
    }
  }

  private buildOptions(data: RevenueDistributionData): EChartsOption {
    return {
      color: ['#40916c'],
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params) => {
          const item = Array.isArray(params) ? params[0] : params;
          if (!item || typeof item.dataIndex !== 'number') {
            return '';
          }

          const row = data.items[item.dataIndex];
          return `${row.channel}<br/>NT$${row.revenue.toFixed(0)} (${row.share.toFixed(1)}%)`;
        },
      },
      grid: { left: 100, right: 24, top: 16, bottom: 24 },
      xAxis: {
        type: 'value',
        axisLabel: { formatter: (value: number) => `NT$${value}` },
      },
      yAxis: {
        type: 'category',
        data: data.items.map((item) => item.channel),
        inverse: true,
      },
      series: [
        {
          type: 'bar',
          data: data.items.map((item) => item.revenue),
          label: {
            show: true,
            position: 'right',
            formatter: (params) => {
              if (!params || typeof params.value !== 'number') {
                return '';
              }

              return `NT$${params.value.toFixed(0)}`;
            },
          },
        },
      ],
    };
  }
}

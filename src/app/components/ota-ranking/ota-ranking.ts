import { DecimalPipe, isPlatformBrowser } from '@angular/common';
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

import { OtaRankingData } from '../../models/analytics.model';

@Component({
  selector: 'app-ota-ranking',
  imports: [DecimalPipe, NgxEchartsDirective],
  templateUrl: './ota-ranking.html',
  styleUrl: './ota-ranking.scss',
})
export class OtaRanking implements OnChanges {
  private readonly platformId = inject(PLATFORM_ID);

  @Input({ required: true }) rankingData!: OtaRankingData;

  readonly isBrowser = isPlatformBrowser(this.platformId);
  chartOptions: EChartsOption = {};

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['rankingData']) {
      this.chartOptions = this.buildChartOptions(this.rankingData);
    }
  }

  isTopLeakage(rank: number): boolean {
    return rank <= 3;
  }

  private buildChartOptions(data: OtaRankingData): EChartsOption {
    const channels = data.rows.map((row) => row.channel);
    const leakageValues = data.rows.map((row) => row.leakage);

    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params) => {
          const item = Array.isArray(params) ? params[0] : params;
          if (!item || typeof item.dataIndex !== 'number') {
            return '';
          }

          const row = data.rows[item.dataIndex];
          return [
            `通路：${row.channel}`,
            `隱藏折扣：NT$${row.leakage.toFixed(0)}`,
          ].join('<br/>');
        },
      },
      grid: {
        left: 120,
        right: 32,
        top: 16,
        bottom: 24,
      },
      xAxis: {
        type: 'value',
        axisLabel: {
          formatter: (value: number) => `NT$${value.toFixed(0)}`,
        },
      },
      yAxis: {
        type: 'category',
        data: channels,
        inverse: true,
        axisLabel: {
          width: 100,
          overflow: 'truncate',
        },
      },
      series: [
        {
          type: 'bar',
          data: leakageValues.map((value, index) => ({
            value,
            itemStyle: {
              color: index < 3 ? '#9a6b4f' : '#5f7d95',
            },
          })),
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

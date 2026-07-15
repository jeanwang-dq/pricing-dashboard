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

import { ChannelDistributionData } from '../../models/core-analytics.model';

@Component({
  selector: 'app-core-channel-distribution',
  imports: [NgxEchartsDirective],
  templateUrl: './core-channel-distribution.html',
  styleUrl: '../core-chart.scss',
})
export class CoreChannelDistribution implements OnChanges {
  private readonly platformId = inject(PLATFORM_ID);

  @Input({ required: true }) distributionData!: ChannelDistributionData;

  readonly isBrowser = isPlatformBrowser(this.platformId);
  chartOptions: EChartsOption = {};

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['distributionData']) {
      this.chartOptions = this.buildOptions(this.distributionData);
    }
  }

  private buildOptions(data: ChannelDistributionData): EChartsOption {
    return {
      color: ['#4a6fa5', '#5f7d95', '#6b8cae', '#7a9bb8', '#8aa4bf', '#9aafc8'],
      tooltip: {
        trigger: 'item',
        formatter: (params) => {
          if (!params || typeof params !== 'object' || !('name' in params)) {
            return '';
          }

          const value = 'value' in params && typeof params.value === 'number' ? params.value : 0;
          const percent = 'percent' in params && typeof params.percent === 'number' ? params.percent : 0;
          return `${params.name}<br/>${value} 筆 (${percent.toFixed(1)}%)`;
        },
      },
      legend: { bottom: 0 },
      series: [
        {
          type: 'pie',
          radius: ['42%', '68%'],
          data: data.items.map((item) => ({
            name: item.channel,
            value: item.bookings,
          })),
          label: { formatter: '{b}\n{d}%' },
        },
      ],
    };
  }
}

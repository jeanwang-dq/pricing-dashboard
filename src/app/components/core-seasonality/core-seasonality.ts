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

import { SeasonalityData } from '../../models/core-analytics.model';

@Component({
  selector: 'app-core-seasonality',
  imports: [NgxEchartsDirective],
  templateUrl: './core-seasonality.html',
  styleUrl: '../core-chart.scss',
})
export class CoreSeasonality implements OnChanges {
  private readonly platformId = inject(PLATFORM_ID);

  @Input({ required: true }) seasonalityData!: SeasonalityData;

  readonly isBrowser = isPlatformBrowser(this.platformId);
  chartOptions: EChartsOption = {};

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['seasonalityData']) {
      this.chartOptions = this.buildOptions(this.seasonalityData);
    }
  }

  private buildOptions(data: SeasonalityData): EChartsOption {
    return {
      color: ['#4a6fa5', '#40916c'],
      tooltip: { trigger: 'axis' },
      legend: { data: ['訂單數', '營收'], bottom: 0 },
      grid: { left: 56, right: 56, top: 24, bottom: 56 },
      xAxis: {
        type: 'category',
        data: data.items.map((item) => item.month),
      },
      yAxis: [
        { type: 'value', name: '訂單數' },
        { type: 'value', name: '營收', axisLabel: { formatter: (v: number) => `NT$${v}` } },
      ],
      series: [
        {
          name: '訂單數',
          type: 'bar',
          data: data.items.map((item) => ({
            value: item.bookings,
            itemStyle: {
              color: item.isPeakSeason ? '#9a6b4f' : '#4a6fa5',
            },
          })),
        },
        {
          name: '營收',
          type: 'line',
          yAxisIndex: 1,
          smooth: true,
          data: data.items.map((item) => item.revenue),
        },
      ],
    };
  }
}

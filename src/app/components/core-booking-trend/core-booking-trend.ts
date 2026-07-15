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

import { BookingTrendData } from '../../models/core-analytics.model';

@Component({
  selector: 'app-core-booking-trend',
  imports: [NgxEchartsDirective],
  templateUrl: './core-booking-trend.html',
  styleUrl: '../core-chart.scss',
})
export class CoreBookingTrend implements OnChanges {
  private readonly platformId = inject(PLATFORM_ID);

  @Input({ required: true }) trendData!: BookingTrendData;

  readonly isBrowser = isPlatformBrowser(this.platformId);
  chartOptions: EChartsOption = {};

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['trendData']) {
      this.chartOptions = this.buildOptions(this.trendData);
    }
  }

  private buildOptions(data: BookingTrendData): EChartsOption {
    const channelNames = [...new Set(data.points.flatMap((p) => Object.keys(p.channels)))];
    const dayTypeMap = new Map(data.points.map((point) => [point.label, point.dayType]));
    return {
      color: ['#4a6fa5', '#5f7d95', '#6b8cae', '#40916c', '#9a6b4f', '#8c8c8c'],
      tooltip: { trigger: 'axis' },
      legend: { data: ['總量', ...channelNames], bottom: 56 },
      grid: { left: 48, right: 24, top: 24, bottom: 180 },
      xAxis: {
        type: 'category',
        data: data.points.map((point) => point.label),
        axisLabel: {
          rotate: 30,
          margin: 14,
          formatter: (value: string) => {
            const t = dayTypeMap.get(value);
            if (t === 'holiday') return `{holiday|${value}}`;
            if (t === 'long_holiday') return `{longHoliday|${value}}`;
            return value;
          },
          rich: {
            holiday: { color: '#c35a4a', fontWeight: 'bold' },
            longHoliday: { color: '#8f3bb8', fontWeight: 'bold' },
          },
        },
      },
      yAxis: { type: 'value', name: '訂單數' },
      series: [
        {
          name: '總量',
          type: 'line',
          smooth: true,
          lineStyle: { width: 3 },
          data: data.points.map((point) => point.totalBookings),
        },
        ...channelNames.map((channel) => ({
          name: channel,
          type: 'line' as const,
          smooth: true,
          symbol: 'none',
          data: data.points.map((point) => point.channels[channel] ?? 0),
        })),
      ],
    };
  }
}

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

import { RoomTypeAnalysisData } from '../../models/core-analytics.model';

@Component({
  selector: 'app-core-room-type',
  imports: [NgxEchartsDirective],
  templateUrl: './core-room-type.html',
  styleUrl: '../core-chart.scss',
})
export class CoreRoomType implements OnChanges {
  private readonly platformId = inject(PLATFORM_ID);

  @Input({ required: true }) roomTypeData!: RoomTypeAnalysisData;

  readonly isBrowser = isPlatformBrowser(this.platformId);
  chartOptions: EChartsOption = {};

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['roomTypeData']) {
      this.chartOptions = this.buildOptions(this.roomTypeData);
    }
  }

  private buildOptions(data: RoomTypeAnalysisData): EChartsOption {
    return {
      color: ['#4a6fa5', '#40916c'],
      tooltip: { trigger: 'axis' },
      legend: { data: ['訂單數', '營收'], bottom: 0 },
      grid: { left: 48, right: 56, top: 24, bottom: 56 },
      xAxis: {
        type: 'category',
        data: data.items.map((item) => item.roomType),
        axisLabel: { interval: 0, rotate: 20, width: 80, overflow: 'truncate' },
      },
      yAxis: [
        { type: 'value', name: '訂單數' },
        { type: 'value', name: '營收', axisLabel: { formatter: (v: number) => `NT$${v}` } },
      ],
      series: [
        {
          name: '訂單數',
          type: 'bar',
          data: data.items.map((item) => item.bookings),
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

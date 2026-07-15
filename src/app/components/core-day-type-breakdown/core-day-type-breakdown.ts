import { isPlatformBrowser } from '@angular/common';
import { Component, inject, Input, OnChanges, PLATFORM_ID, SimpleChanges } from '@angular/core';
import { EChartsOption } from 'echarts';
import { NgxEchartsDirective } from 'ngx-echarts';

import { DayTypeBreakdownData } from '../../models/core-analytics.model';

@Component({
  selector: 'app-core-day-type-breakdown',
  imports: [NgxEchartsDirective],
  templateUrl: './core-day-type-breakdown.html',
  styleUrl: '../core-chart.scss',
})
export class CoreDayTypeBreakdown implements OnChanges {
  private readonly platformId = inject(PLATFORM_ID);
  @Input({ required: true }) data!: DayTypeBreakdownData;

  readonly isBrowser = isPlatformBrowser(this.platformId);
  chartOptions: EChartsOption = {};

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['data']) {
      this.chartOptions = {
        color: ['#4a6fa5'],
        tooltip: { trigger: 'axis' },
        xAxis: { type: 'category', data: this.data.items.map((i) => i.dayType) },
        yAxis: { type: 'value' },
        series: [{ type: 'bar', data: this.data.items.map((i) => i.bookings) }],
      };
    }
  }
}

import { isPlatformBrowser } from '@angular/common';
import { Component, inject, Input, OnChanges, PLATFORM_ID, SimpleChanges } from '@angular/core';
import { EChartsOption } from 'echarts';
import { NgxEchartsDirective } from 'ngx-echarts';

import { ChannelMixShiftData } from '../../models/core-analytics.model';

@Component({
  selector: 'app-core-channel-mix-shift',
  imports: [NgxEchartsDirective],
  templateUrl: './core-channel-mix-shift.html',
  styleUrl: '../core-chart.scss',
})
export class CoreChannelMixShift implements OnChanges {
  private readonly platformId = inject(PLATFORM_ID);
  @Input({ required: true }) data!: ChannelMixShiftData;
  readonly isBrowser = isPlatformBrowser(this.platformId);
  chartOptions: EChartsOption = {};

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['data']) {
      this.chartOptions = {
        tooltip: { trigger: 'axis' },
        legend: { data: ['Weekday', 'Holiday'], bottom: 0 },
        xAxis: { type: 'category', data: this.data.items.map((i) => i.channel) },
        yAxis: { type: 'value', axisLabel: { formatter: '{value}%' } },
        series: [
          { name: 'Weekday', type: 'bar', data: this.data.items.map((i) => i.weekdayShare) },
          { name: 'Holiday', type: 'bar', data: this.data.items.map((i) => i.holidayShare) },
        ],
      };
    }
  }
}

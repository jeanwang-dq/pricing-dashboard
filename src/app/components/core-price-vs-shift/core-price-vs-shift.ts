import { isPlatformBrowser } from '@angular/common';
import { Component, inject, Input, OnChanges, PLATFORM_ID, SimpleChanges } from '@angular/core';
import { EChartsOption } from 'echarts';
import { NgxEchartsDirective } from 'ngx-echarts';

import { PriceVsChannelShiftData } from '../../models/core-analytics.model';

@Component({
  selector: 'app-core-price-vs-shift',
  imports: [NgxEchartsDirective],
  templateUrl: './core-price-vs-shift.html',
  styleUrl: '../core-chart.scss',
})
export class CorePriceVsShift implements OnChanges {
  private readonly platformId = inject(PLATFORM_ID);
  @Input({ required: true }) data!: PriceVsChannelShiftData;
  readonly isBrowser = isPlatformBrowser(this.platformId);
  chartOptions: EChartsOption = {};

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['data']) return;
    this.chartOptions = {
      tooltip: { trigger: 'item' },
      xAxis: { type: 'value', name: 'OTA vs 官網價差（元）' },
      yAxis: { type: 'value', name: '通路占比成長（%）' },
      series: [
        {
          type: 'scatter',
          symbolSize: 14,
          data: this.data.points.map((p) => [p.priceDiff, p.shareGrowth, p.channel]),
        },
      ],
    };
  }
}

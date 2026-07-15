import { isPlatformBrowser } from '@angular/common';
import { Component, inject, Input, OnChanges, PLATFORM_ID, SimpleChanges } from '@angular/core';
import { EChartsOption } from 'echarts';
import { NgxEchartsDirective } from 'ngx-echarts';

import { ChannelShiftComparison } from '../../models/core-analytics.model';

@Component({
  selector: 'app-core-channel-shift-comparison',
  imports: [NgxEchartsDirective],
  templateUrl: './core-channel-shift-comparison.html',
  styleUrl: '../core-chart.scss',
})
export class CoreChannelShiftComparison implements OnChanges {
  private readonly platformId = inject(PLATFORM_ID);
  @Input({ required: true }) data!: ChannelShiftComparison;

  readonly isBrowser = isPlatformBrowser(this.platformId);
  stackedOptions: EChartsOption = {};
  deltaOptions: EChartsOption = {};
  waterfallOptions: EChartsOption = {};

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['data']) return;
    this.stackedOptions = this.buildStacked();
    this.deltaOptions = this.buildDelta();
    this.waterfallOptions = this.buildWaterfall();
  }

  private buildStacked(): EChartsOption {
    const channels = [...new Set(this.data.periodA.map((i) => i.channel))];
    return {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      legend: { data: channels, bottom: 0 },
      xAxis: { type: 'category', data: this.data.periodLabels },
      yAxis: { type: 'value', axisLabel: { formatter: '{value}%' } },
      series: channels.map((channel) => ({
        name: channel,
        type: 'bar' as const,
        stack: 'share',
        data: [
          this.data.periodA.find((x) => x.channel === channel)?.share ?? 0,
          this.data.periodB.find((x) => x.channel === channel)?.share ?? 0,
        ],
      })),
    };
  }

  private buildDelta(): EChartsOption {
    return {
      tooltip: { trigger: 'axis' },
      xAxis: { type: 'value', axisLabel: { formatter: '{value}%' } },
      yAxis: {
        type: 'category',
        data: this.data.deltas.map((d) => d.channel),
        inverse: true,
      },
      series: [
        {
          type: 'bar',
          data: this.data.deltas.map((d) => ({
            value: d.delta,
            itemStyle: { color: d.delta >= 0 ? '#4a6fa5' : '#c35a4a' },
          })),
          label: {
            show: true,
            position: 'right',
          },
        },
      ],
    };
  }

  private buildWaterfall(): EChartsOption {
    return {
      tooltip: { trigger: 'axis' },
      xAxis: { type: 'category', data: this.data.waterfall.map((w) => w.channel) },
      yAxis: { type: 'value', axisLabel: { formatter: '{value}%' } },
      series: [
        {
          type: 'bar',
          data: this.data.waterfall.map((w) => ({
            value: w.value,
            itemStyle: { color: w.value >= 0 ? '#4a6fa5' : '#c35a4a' },
          })),
          label: {
            show: true,
            position: 'top',
          },
        },
      ],
    };
  }
}

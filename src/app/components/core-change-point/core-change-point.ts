import { isPlatformBrowser } from '@angular/common';
import { Component, inject, Input, OnChanges, PLATFORM_ID, SimpleChanges } from '@angular/core';
import { EChartsOption } from 'echarts';
import { NgxEchartsDirective } from 'ngx-echarts';

import { ChangePointAnalysis } from '../../models/core-analytics.model';

@Component({
  selector: 'app-core-change-point',
  imports: [NgxEchartsDirective],
  templateUrl: './core-change-point.html',
  styleUrl: '../core-chart.scss',
})
export class CoreChangePoint implements OnChanges {
  private readonly platformId = inject(PLATFORM_ID);
  @Input({ required: true }) data!: ChangePointAnalysis;
  readonly isBrowser = isPlatformBrowser(this.platformId);
  rollingOptions: EChartsOption = {};
  cumulativeOptions: EChartsOption = {};

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['data']) return;
    const dayTypeMap = new Map(this.data.points.map((point) => [point.label, point.dayType]));
    this.rollingOptions = {
      tooltip: { trigger: 'axis' },
      legend: { data: ['官網 Rolling Share', 'OTA Rolling Share'], bottom: 0 },
      xAxis: {
        type: 'category',
        data: this.data.points.map((p) => p.label),
        axisLabel: {
          rotate: 30,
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
      yAxis: { type: 'value', axisLabel: { formatter: '{value}%' } },
      series: [
        { name: '官網 Rolling Share', type: 'line', data: this.data.points.map((p) => p.officialShare) },
        { name: 'OTA Rolling Share', type: 'line', data: this.data.points.map((p) => p.otaShare) },
      ],
    };
    this.cumulativeOptions = {
      tooltip: { trigger: 'axis' },
      legend: { data: ['官網 Cumulative', 'OTA Cumulative'], bottom: 0 },
      xAxis: {
        type: 'category',
        data: this.data.points.map((p) => p.label),
        axisLabel: {
          rotate: 30,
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
      yAxis: { type: 'value' },
      series: [
        { name: '官網 Cumulative', type: 'line', data: this.data.points.map((p) => p.officialCumulative) },
        { name: 'OTA Cumulative', type: 'line', data: this.data.points.map((p) => p.otaCumulative) },
      ],
    };
  }
}

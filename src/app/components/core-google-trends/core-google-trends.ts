import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  DestroyRef,
  inject,
  Input,
  OnChanges,
  PLATFORM_ID,
  SimpleChanges,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { EChartsOption } from 'echarts';
import { NgxEchartsDirective } from 'ngx-echarts';

import { GoogleTrendsData, GoogleTrendsRange } from '../../models/core-channel-analytics.model';

const RANGE_WEEKS: Record<GoogleTrendsRange, number> = {
  '3m': 13,
  '6m': 26,
  '1y': 52,
};

@Component({
  selector: 'app-core-google-trends',
  imports: [ReactiveFormsModule, MatFormFieldModule, MatSelectModule, NgxEchartsDirective],
  templateUrl: './core-google-trends.html',
  styleUrl: './core-google-trends.scss',
})
export class CoreGoogleTrends implements OnChanges {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly destroyRef = inject(DestroyRef);
  private readonly cdr = inject(ChangeDetectorRef);

  @Input({ required: true }) data!: GoogleTrendsData;

  readonly isBrowser = isPlatformBrowser(this.platformId);
  readonly rangeControl = new FormControl<GoogleTrendsRange>('1y', { nonNullable: true });
  chartOptions: EChartsOption = {};

  constructor() {
    this.rangeControl.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.refreshChart());
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['data']) {
      this.refreshChart();
      this.cdr.markForCheck();
    }
  }

  private refreshChart(): void {
    this.chartOptions = this.buildOptions(this.filterData(this.data, this.rangeControl.value));
    this.cdr.markForCheck();
  }

  private filterData(data: GoogleTrendsData, range: GoogleTrendsRange): GoogleTrendsData {
    const weekCount = RANGE_WEEKS[range];
    const start = Math.max(0, data.weeks.length - weekCount);
    return {
      weeks: data.weeks.slice(start),
      series: data.series.map((s) => ({
        name: s.name,
        values: s.values.slice(start),
      })),
    };
  }

  private buildOptions(data: GoogleTrendsData): EChartsOption {
    return {
      color: ['#4a6fa5', '#40916c', '#c35a4a', '#9a6b4f', '#8f3bb8', '#c9a227', '#5f7d95'],
      tooltip: {
        trigger: 'axis',
        formatter: (params) => this.formatTooltip(params),
      },
      legend: { data: data.series.map((s) => s.name), bottom: 0, type: 'scroll' },
      grid: { left: 44, right: 24, top: 24, bottom: 120 },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: data.weeks,
        axisLabel: { rotate: 30, margin: 12 },
      },
      yAxis: { type: 'value', name: '搜尋熱度', max: 100 },
      series: data.series.map((s) => ({
        name: s.name,
        type: 'line',
        smooth: true,
        symbol: 'none',
        data: s.values,
      })),
    };
  }

  private formatTooltip(params: unknown): string {
    const items = (Array.isArray(params) ? params : [params]) as Array<{
      axisValue?: string;
      seriesName?: string;
      value?: number;
      marker?: string;
    }>;
    if (!items.length) {
      return '';
    }

    const sorted = [...items].sort((a, b) => Number(b.value ?? 0) - Number(a.value ?? 0));
    const header = sorted[0].axisValue ?? '';
    const lines = sorted.map(
      (item) => `${item.marker ?? ''}${item.seriesName ?? ''}: ${Number(item.value ?? 0)}`,
    );
    return [header, ...lines].join('<br/>');
  }
}

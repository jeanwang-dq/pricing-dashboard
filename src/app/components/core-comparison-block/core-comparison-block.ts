import { DecimalPipe, isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  DestroyRef,
  EventEmitter,
  inject,
  Input,
  OnInit,
  Output,
  PLATFORM_ID,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatNativeDateModule } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { EChartsOption } from 'echarts';
import { NgxEchartsDirective } from 'ngx-echarts';
import { catchError, debounceTime, EMPTY, startWith, switchMap } from 'rxjs';

import {
  ChannelBlockFilters,
  ChannelBlockSummary,
  DaySegment,
  TrendGranularity,
} from '../../models/core-channel-analytics.model';
import {
  CoreComparisonDateBasis,
  CoreOrderDatasetConfig,
} from '../../models/core-comparison-filter.model';
import { Order } from '../../models/order.model';
import { CoreChannelAnalyticsService } from '../../services/core-channel-analytics.service';
import { OrdersDataService } from '../../services/orders-data.service';

const TREND_COLORS = [
  '#4a6fa5',
  '#40916c',
  '#c35a4a',
  '#9a6b4f',
  '#8f3bb8',
  '#c9a227',
  '#5f7d95',
  '#2a9d8f',
  '#e07a5f',
  '#6d597a',
];

@Component({
  selector: 'app-core-comparison-block',
  imports: [
    DecimalPipe,
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatInputModule,
    MatNativeDateModule,
    MatSelectModule,
    NgxEchartsDirective,
  ],
  templateUrl: './core-comparison-block.html',
  styleUrl: './core-comparison-block.scss',
})
export class CoreComparisonBlock implements OnInit {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly destroyRef = inject(DestroyRef);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly fb = inject(FormBuilder);
  private readonly ordersDataService = inject(OrdersDataService);
  private readonly channelAnalytics = inject(CoreChannelAnalyticsService);

  @Input({ required: true }) catalog: CoreOrderDatasetConfig[] = [];
  @Input() blockLabel = '通路訂單變化';
  @Input() canRemove = false;
  @Input() initialDataFile = '';
  @Input() initialDateBasis: CoreComparisonDateBasis = 'checkin_date';
  @Input() initialFrom: Date = new Date('2026-03-01T00:00:00');
  @Input() initialTo: Date = new Date('2026-03-31T00:00:00');

  @Output() summaryChange = new EventEmitter<ChannelBlockSummary | null>();
  @Output() filtersChange = new EventEmitter<{
    dataFile: string;
    dateBasis: CoreComparisonDateBasis;
  }>();
  @Output() removeBlock = new EventEmitter<void>();

  readonly isBrowser = isPlatformBrowser(this.platformId);
  chartOptions: EChartsOption = {};
  chartMinWidth = 640;
  hasData = false;
  summary: ChannelBlockSummary | null = null;
  loadError: string | null = null;
  showAdrTable = false;
  showAllChannels = false;
  roomTypeSegment: DaySegment = 'weekday';

  readonly filterForm = this.fb.nonNullable.group({
    dataFile: [''],
    dateBasis: ['checkin_date' as CoreComparisonDateBasis],
    from: [new Date('2026-03-01T00:00:00')],
    to: [new Date('2026-03-31T00:00:00')],
    granularity: ['week' as TrendGranularity],
  });

  ngOnInit(): void {
    const dataFile = this.initialDataFile || this.catalog[0]?.dataFile || '';
    this.filterForm.patchValue(
      {
        dataFile,
        dateBasis: this.initialDateBasis,
        from: this.initialFrom,
        to: this.initialTo,
      },
      { emitEvent: false },
    );
    this.emitFilters();

    this.filterForm.valueChanges
      .pipe(
        startWith(this.filterForm.getRawValue()),
        debounceTime(150),
        switchMap(() => {
          this.emitFilters();
          const filters = this.currentFilters();
          if (!filters) {
            this.loadError = null;
            this.emitSummary(null);
            this.cdr.markForCheck();
            return EMPTY;
          }
          return this.ordersDataService.getOrders(filters.dataFile).pipe(
            catchError(() => {
              this.loadError = '無法載入訂單資料';
              this.emitSummary(null);
              this.cdr.markForCheck();
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((orders) => {
        this.loadError = null;
        const filters = this.currentFilters();
        if (!filters) {
          this.emitSummary(null);
          this.cdr.markForCheck();
          return;
        }
        this.render(orders, filters);
        this.cdr.markForCheck();
      });
  }

  get selectedHotel(): CoreOrderDatasetConfig | undefined {
    return this.catalog.find((item) => item.dataFile === this.filterForm.controls.dataFile.value);
  }

  get dateBasisLabel(): string {
    return this.filterForm.controls.dateBasis.value === 'book_date' ? '訂房日' : '入住日';
  }

  get minDate(): Date | null {
    const hotel = this.selectedHotel;
    if (!hotel) return null;
    const from =
      this.filterForm.controls.dateBasis.value === 'book_date'
        ? hotel.bookDateFrom
        : hotel.checkinDateFrom;
    return from ? new Date(`${from}T00:00:00`) : null;
  }

  get maxDate(): Date | null {
    const hotel = this.selectedHotel;
    if (!hotel) return null;
    const to =
      this.filterForm.controls.dateBasis.value === 'book_date'
        ? hotel.bookDateTo
        : hotel.checkinDateTo;
    return to ? new Date(`${to}T00:00:00`) : null;
  }

  setGranularity(granularity: TrendGranularity): void {
    this.filterForm.patchValue({ granularity });
  }

  get granularity(): TrendGranularity {
    return this.filterForm.controls.granularity.value;
  }

  get roomTypeAdrRows() {
    return this.summary?.roomTypeAdr[this.roomTypeSegment] ?? [];
  }

  get visibleChannelShares() {
    const shares = this.summary?.channelShares ?? [];
    return this.showAllChannels ? shares : shares.slice(0, 5);
  }

  formatBookingCount(total: number, canceled: number): string {
    return `${total.toLocaleString('en-US')} 筆\n(包含取消 ${canceled.toLocaleString('en-US')} 筆)`;
  }

  displayChannel(channel: string): string {
    return this.channelAnalytics.displayChannel(channel);
  }

  setRoomTypeSegment(segment: DaySegment): void {
    this.roomTypeSegment = segment;
  }

  toggleAllChannels(): void {
    this.showAllChannels = !this.showAllChannels;
  }

  private currentFilters(): ChannelBlockFilters | null {
    const raw = this.filterForm.getRawValue();
    if (!raw.dataFile || !raw.from || !raw.to) {
      return null;
    }
    return {
      dataFile: raw.dataFile,
      hotelName: this.selectedHotel?.hotelName ?? raw.dataFile,
      dateBasis: raw.dateBasis,
      from: this.toIso(raw.from),
      to: this.toIso(raw.to),
      granularity: raw.granularity,
    };
  }

  private render(orders: Order[], filters: ChannelBlockFilters): void {
    const trend = this.channelAnalytics.buildTrend(orders, filters);
    const summary = this.channelAnalytics.buildSummary(orders, filters);
    this.summary = summary;
    this.hasData = trend.buckets.length > 0;
    this.showAllChannels = false;

    const pxPerBucket = filters.granularity === 'day' ? 26 : filters.granularity === 'week' ? 60 : 96;
    this.chartMinWidth = Math.max(640, trend.buckets.length * pxPerBucket);

    this.chartOptions = {
      color: TREND_COLORS,
      tooltip: {
        trigger: 'axis',
        formatter: (params) => this.formatTooltip(params),
      },
      legend: this.buildStackedLegend(trend.series.map((s) => s.channel)),
      grid: { left: 48, right: 24, top: 24, bottom: 120 },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: trend.buckets,
        axisLabel: { rotate: 30, margin: 12 },
      },
      yAxis: { type: 'value', name: '訂單數' },
      series: trend.series.map((s) => ({
        name: s.channel,
        type: 'line',
        smooth: true,
        symbol: 'none',
        data: s.values,
      })),
    };

    this.emitSummary(summary);
  }

  private buildStackedLegend(channels: string[]): EChartsOption['legend'] {
    const rich: Record<string, object> = {};
    channels.forEach((channel, index) => {
      const color = TREND_COLORS[index % TREND_COLORS.length];
      rich[`line${index}`] = {
        width: 28,
        height: 3,
        backgroundColor: color,
        borderRadius: 1,
      };
      rich[`name${index}`] = {
        fontSize: 11,
        color: '#5c6670',
        align: 'center',
        padding: [6, 0, 0, 0],
        width: 30,
        lineHeight: 14,
      };
    });

    return {
      data: channels,
      bottom: 0,
      type: 'scroll',
      icon: 'none',
      itemGap: 8,
      itemWidth: 30,
      itemHeight: 36,
      formatter: (name) => {
        const index = channels.indexOf(String(name));
        if (index < 0) {
          return String(name);
        }
        return `{line${index}|}\n{name${index}|${name}}`;
      },
      textStyle: { rich },
    };
  }

  private emitSummary(summary: ChannelBlockSummary | null): void {
    this.summaryChange.emit(summary);
  }

  private emitFilters(): void {
    const raw = this.filterForm.getRawValue();
    if (!raw.dataFile) {
      return;
    }
    this.filtersChange.emit({
      dataFile: raw.dataFile,
      dateBasis: raw.dateBasis,
    });
  }

  private formatTooltip(
    params: unknown,
  ): string {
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

  private toIso(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
}

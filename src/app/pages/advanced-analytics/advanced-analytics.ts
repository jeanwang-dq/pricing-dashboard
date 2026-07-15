import { AsyncPipe, DatePipe, DecimalPipe, PercentPipe } from '@angular/common';
import { Component, inject, OnInit } from '@angular/core';
import { MatCardModule } from '@angular/material/card';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatTableModule } from '@angular/material/table';
import { RouterLink } from '@angular/router';
import {
  BehaviorSubject,
  combineLatest,
  distinctUntilChanged,
  map,
  Observable,
  of,
  shareReplay,
  switchMap,
  tap,
} from 'rxjs';

import { DashboardFilter } from '../../components/dashboard-filter/dashboard-filter';
import { LeakageHeatmap } from '../../components/leakage-heatmap/leakage-heatmap';
import { OtaRanking } from '../../components/ota-ranking/ota-ranking';
import { PriceFunnel } from '../../components/price-funnel/price-funnel';
import { AnalysisDatasetConfig } from '../../models/analysis-dataset.model';
import { AnalysisRow } from '../../models/analysis-row.model';
import { DashboardAnalytics } from '../../models/analytics.model';
import {
  DashboardFilters,
  DEFAULT_DASHBOARD_FILTERS,
  FilterOptions,
} from '../../models/dashboard-filter.model';
import { AnalyticsService } from '../../services/analytics.service';
import { PricingDataService } from '../../services/pricing-data.service';

@Component({
  selector: 'app-advanced-analytics',
  imports: [
    AsyncPipe,
    DatePipe,
    DecimalPipe,
    PercentPipe,
    MatCardModule,
    MatExpansionModule,
    MatTableModule,
    RouterLink,
    DashboardFilter,
    PriceFunnel,
    OtaRanking,
    LeakageHeatmap,
  ],
  templateUrl: './advanced-analytics.html',
  styleUrl: './advanced-analytics.scss',
})
export class AdvancedAnalytics implements OnInit {
  private readonly pricingDataService = inject(PricingDataService);
  private readonly analyticsService = inject(AnalyticsService);
  private readonly filtersSubject = new BehaviorSubject<DashboardFilters>({
    ...DEFAULT_DASHBOARD_FILTERS,
  });

  catalog$!: Observable<AnalysisDatasetConfig[]>;
  data$!: Observable<AnalysisRow[]>;
  filterOptions$!: Observable<FilterOptions>;
  analytics$!: Observable<DashboardAnalytics>;

  currentFilters: DashboardFilters = { ...DEFAULT_DASHBOARD_FILTERS };

  readonly displayedColumns = [
    'hotel',
    'book_date',
    'checkin_date',
    'channel',
    'push_price',
    'push_market_gap',
    'market_price',
    'market_paid_gap',
    'paid_price',
  ];

  ngOnInit(): void {
    this.catalog$ = this.pricingDataService.getDatasetCatalog().pipe(
      tap((catalog) => this.initializeHotelSelection(catalog)),
      shareReplay(1),
    );

    this.data$ = combineLatest([
      this.catalog$,
      this.filtersSubject.pipe(
        map((filters) => filters.hotelId),
        distinctUntilChanged(),
      ),
    ]).pipe(
      switchMap(([catalog, hotelId]) => {
        const dataset = catalog.find((item) => item.hotelId === hotelId);
        if (!dataset) {
          return of([]);
        }

        return this.pricingDataService.getAnalysisData(dataset);
      }),
      shareReplay(1),
    );

    this.filterOptions$ = combineLatest([this.catalog$, this.data$]).pipe(
      map(([catalog, rows]) =>
        this.analyticsService.getFilterOptions(
          rows,
          catalog.map((item) => ({
            hotelId: item.hotelId,
            hotelName: item.hotelName,
          })),
        ),
      ),
    );

    this.analytics$ = combineLatest([this.data$, this.filtersSubject]).pipe(
      map(([rows, filters]) => {
        const filteredRows = this.analyticsService.applyFilters(rows, filters);
        return this.analyticsService.buildDashboardAnalytics(filteredRows);
      }),
    );
  }

  onFiltersChange(filters: DashboardFilters): void {
    const hotelChanged = filters.hotelId !== this.currentFilters.hotelId;

    this.currentFilters = hotelChanged
      ? {
          ...filters,
          channels: [],
          dateFrom: null,
          dateTo: null,
        }
      : filters;

    this.filtersSubject.next(this.currentFilters);
  }

  marketDistortionHint(value: number): string {
    const magnitude = Math.abs(value).toFixed(1);

    if (value > 0) {
      return `市場價平均比推價高 ${magnitude}%`;
    }

    if (value < 0) {
      return `市場價平均比推價低 ${magnitude}%`;
    }

    return '市場價平均與推價相同';
  }

  hiddenDiscountHint(value: number): string {
    const magnitude = this.formatCurrencyMagnitude(value);

    if (value > 0) {
      return `市場價平均比實付價高 NT$${magnitude}`;
    }

    if (value < 0) {
      return `市場價平均比實付價低 NT$${magnitude}`;
    }

    return '市場價平均與實付價相同';
  }

  revenueGapHint(value: number): string {
    const magnitude = this.formatCurrencyMagnitude(value);

    if (value > 0) {
      return `推價平均比實付價高 NT$${magnitude}`;
    }

    if (value < 0) {
      return `推價平均比實付價低 NT$${magnitude}`;
    }

    return '推價平均與實付價相同';
  }

  private initializeHotelSelection(catalog: AnalysisDatasetConfig[]): void {
    if (!catalog.length || this.currentFilters.hotelId) {
      return;
    }

    const initialFilters: DashboardFilters = {
      ...DEFAULT_DASHBOARD_FILTERS,
      hotelId: catalog[0].hotelId,
    };

    this.currentFilters = initialFilters;
    this.filtersSubject.next(initialFilters);
  }

  private formatCurrencyMagnitude(value: number): string {
    return Math.abs(Math.round(value)).toLocaleString('zh-TW');
  }

  priceGap(from: number | null, to: number | null): number {
    return (to ?? 0) - (from ?? 0);
  }

  formatPriceGap(from: number | null, to: number | null): string {
    const gap = this.priceGap(from, to);
    const formatted = Math.abs(Math.round(gap)).toLocaleString('zh-TW');

    if (gap > 0) {
      return `+${formatted}`;
    }

    if (gap < 0) {
      return `-${formatted}`;
    }

    return '0';
  }
}

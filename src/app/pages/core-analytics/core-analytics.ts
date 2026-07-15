import { DecimalPipe, isPlatformBrowser } from '@angular/common';
import {
  afterNextRender,
  Component,
  DestroyRef,
  inject,
  OnInit,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { RouterLink } from '@angular/router';
import { catchError, EMPTY, forkJoin } from 'rxjs';

import { CoreGoogleTrends } from '../../components/core-google-trends/core-google-trends';
import { CoreComparisonBlock } from '../../components/core-comparison-block/core-comparison-block';
import {
  ChannelBlockSummary,
  GoogleTrendsData,
  PeriodDiffResult,
} from '../../models/core-channel-analytics.model';
import {
  CoreComparisonDateBasis,
  CoreOrderDatasetConfig,
} from '../../models/core-comparison-filter.model';
import { CoreChannelAnalyticsService } from '../../services/core-channel-analytics.service';
import { GoogleTrendsService } from '../../services/google-trends.service';
import { OrdersDataService } from '../../services/orders-data.service';

interface BlockState {
  id: number;
  label: string;
  dataFile: string;
  dateBasis: CoreComparisonDateBasis;
  from: Date;
  to: Date;
}

@Component({
  selector: 'app-core-analytics',
  imports: [
    DecimalPipe,
    MatButtonModule,
    MatCardModule,
    RouterLink,
    CoreGoogleTrends,
    CoreComparisonBlock,
  ],
  templateUrl: './core-analytics.html',
  styleUrl: './core-analytics.scss',
})
export class CoreAnalyticsComponent implements OnInit {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly destroyRef = inject(DestroyRef);
  private readonly ordersDataService = inject(OrdersDataService);
  private readonly googleTrendsService = inject(GoogleTrendsService);
  private readonly channelAnalytics = inject(CoreChannelAnalyticsService);

  readonly isLoading = signal(true);
  private dataLoaded = false;
  private loading = false;

  readonly loadError = signal<string | null>(null);
  readonly catalog = signal<CoreOrderDatasetConfig[]>([]);
  readonly trends = signal<GoogleTrendsData>({ weeks: [], series: [] });

  readonly blocks = signal<BlockState[]>([]);
  readonly diff = signal<PeriodDiffResult | null>(null);
  readonly diffVisible = signal(false);

  private readonly summaries = new Map<number, ChannelBlockSummary | null>();
  private nextBlockId = 1;

  constructor() {
    afterNextRender(() => {
      if (isPlatformBrowser(this.platformId) && !this.dataLoaded) {
        this.loadData();
      }
    });
  }

  ngOnInit(): void {
    this.loadData();
  }

  private loadData(): void {
    if (this.dataLoaded || this.loading) {
      return;
    }

    this.loading = true;
    this.isLoading.set(true);

    forkJoin({
      catalog: this.ordersDataService.getDatasetCatalog(),
      trends: this.googleTrendsService.getTrends(),
    })
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        catchError((error: unknown) => {
          const message = error instanceof Error ? error.message : '無法載入資料';
          this.loadError.set(`無法載入 Core Analytics 資料（${message}）。`);
          this.isLoading.set(false);
          this.loading = false;
          return EMPTY;
        }),
      )
      .subscribe(({ catalog, trends }) => {
        this.dataLoaded = true;
        this.loading = false;
        this.catalog.set(catalog);
        this.trends.set(trends);
        this.isLoading.set(false);
        if (!this.blocks().length) {
          this.blocks.set([
            this.createBlock(
              '比較區間 1',
              catalog[0]?.dataFile ?? '',
              'checkin_date',
              '2026-03-01',
              '2026-03-31',
            ),
          ]);
        }
      });
  }

  get canAddBlock(): boolean {
    return this.blocks().length < 2;
  }

  get canCompare(): boolean {
    return this.blocks().length === 2 && [...this.summaries.values()].filter(Boolean).length === 2;
  }

  addBlock(): void {
    if (!this.canAddBlock) {
      return;
    }
    const first = this.blocks()[0];
    this.blocks.update((blocks) => [
      ...blocks,
      this.createBlock(
        '比較區間 2',
        first.dataFile,
        first.dateBasis,
        '2026-06-01',
        '2026-06-30',
      ),
    ]);
  }

  onFiltersChange(
    id: number,
    filters: { dataFile: string; dateBasis: CoreComparisonDateBasis },
  ): void {
    this.blocks.update((blocks) =>
      blocks.map((block) =>
        block.id === id ? { ...block, dataFile: filters.dataFile, dateBasis: filters.dateBasis } : block,
      ),
    );
  }

  removeBlock(id: number): void {
    this.summaries.delete(id);
    this.blocks.update((blocks) => blocks.filter((block) => block.id !== id));
    this.diffVisible.set(false);
    this.diff.set(null);
  }

  onSummaryChange(id: number, summary: ChannelBlockSummary | null): void {
    this.summaries.set(id, summary);
    if (this.diffVisible()) {
      this.updateDiff();
    }
  }

  compareIntervals(): void {
    this.diffVisible.set(true);
    this.updateDiff();
  }

  private updateDiff(): void {
    const blocks = this.blocks();
    if (blocks.length < 2) {
      this.diff.set(null);
      return;
    }
    const first = this.summaries.get(blocks[0].id);
    const second = this.summaries.get(blocks[1].id);
    if (!first || !second) {
      this.diff.set(null);
      return;
    }
    this.diff.set(this.channelAnalytics.buildDiff(first, second));
  }

  displayChannel(channel: string): string {
    return this.channelAnalytics.displayChannel(channel);
  }

  getSummary(id: number): ChannelBlockSummary | null {
    return this.summaries.get(id) ?? null;
  }

  private createBlock(
    label: string,
    dataFile: string,
    dateBasis: CoreComparisonDateBasis,
    from: string,
    to: string,
  ): BlockState {
    return {
      id: this.nextBlockId++,
      label,
      dataFile,
      dateBasis,
      from: new Date(`${from}T00:00:00`),
      to: new Date(`${to}T00:00:00`),
    };
  }
}

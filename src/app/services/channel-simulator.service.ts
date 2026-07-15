import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom, forkJoin, map, Observable, of, shareReplay } from 'rxjs';

import { RandomForestRegressor } from '../ml/random-forest-regressor';

import {
  ChannelMatrixCell,
  ChannelMatrixDataset,
  ChannelMatrixRow,
  ChannelSimulatorInitResult,
  ChannelSimulatorTrainingEvent,
  HeatmapSourceRow,
  PushIntentAnalysis,
  PushIntentEvidenceRow,
  PushLogRow,
  StrategySettings,
  TwoPriceMatrixCell,
  TwoPriceMatrixDataset,
  TwoPriceMatrixRow,
} from '../models/channel-simulator.model';

const DATA_DIR = 'assets/mock/channel-simulator';
const HOTEL_CONFIGS = [
  {
    id: 'AU37618',
    featuresFile: 'ml_pricing_features_AU37618.csv',
    pushLogFile: 'push_log_AU37618_20260320_20260910.csv',
  },
  {
    id: 'AU38104',
    featuresFile: 'ml_pricing_features_AU38104.csv',
    pushLogFile: 'push_log_AU38104_20260320_20260910.csv',
  },
] as const;
const DATA_FILES = HOTEL_CONFIGS.map((config) => config.featuresFile);
const TRAIN_SEED = 42;
const MAX_TRAIN_ROWS = 10_000;
const OFFICIAL_CHANNEL = 'Hexa';
const MAX_CHECKIN_WINDOW_DAYS = 14;

const FALLBACK_CHANNELS = [
  'Agoda',
  'Booking.com',
  'Trip.com',
  'Expedia',
  'Hotels.com',
  'Klook',
  'Hexa',
];

const DEFAULT_STRATEGY: StrategySettings = {
  selectedFromDate: new Date('2026-07-01T00:00:00'),
  pushPriceAdjPct: 0,
  targetLeadTimeDays: 30,
  syncWindowHours: 24,
};

@Injectable({ providedIn: 'root' })
export class ChannelSimulatorService {
  private readonly http = inject(HttpClient);
  private readonly csvCache = new Map<string, Observable<string>>();
  private readonly featuresCache = new Map<string, Observable<HeatmapSourceRow[]>>();
  private readonly pushLogCache = new Map<string, Observable<PushLogRow[]>>();
  private hotelOptionsCache$?: Observable<{ id: string; file: string; pushLogFile: string; label: string }[]>;

  private regressor: RandomForestRegressor | null = null;
  private baselineDataset: ChannelMatrixDataset | null = null;
  private channelCodeMap = new Map<string, number>();

  loadHotelOptions(): Observable<{ id: string; file: string; pushLogFile: string; label: string }[]> {
    if (!this.hotelOptionsCache$) {
      const requests = HOTEL_CONFIGS.map((config) =>
        this.loadCsv(config.featuresFile).pipe(
          map((csv) => ({
            id: config.id,
            file: config.featuresFile,
            pushLogFile: config.pushLogFile,
            label: this.extractHotelNameFromCsv(csv) ?? config.id,
          })),
        ),
      );

      this.hotelOptionsCache$ = (requests.length ? forkJoin(requests) : of([])).pipe(shareReplay(1));
    }

    return this.hotelOptionsCache$;
  }

  loadFeaturesRows(hotelFile: string): Observable<HeatmapSourceRow[]> {
    const targetFile = this.resolveFeaturesFile(hotelFile);
    const cached = this.featuresCache.get(targetFile);
    if (cached) {
      return cached;
    }

    const rows$ = this.loadCsv(targetFile).pipe(
      map((csv) => this.parseCsv(csv)),
      shareReplay(1),
    );
    this.featuresCache.set(targetFile, rows$);
    return rows$;
  }

  loadPushLogRows(hotelFile: string): Observable<PushLogRow[]> {
    const pushLogFile = this.resolvePushLogFile(hotelFile);
    const cached = this.pushLogCache.get(pushLogFile);
    if (cached) {
      return cached;
    }

    const rows$ = this.loadCsv(pushLogFile).pipe(
      map((csv) => this.parsePushLogCsv(csv)),
      shareReplay(1),
    );
    this.pushLogCache.set(pushLogFile, rows$);
    return rows$;
  }

  analyzePushIntent(rows: PushLogRow[], checkinFrom: string, checkinTo: string): PushIntentAnalysis {
    const snapshots = this.buildPushSnapshots(rows, checkinFrom, checkinTo);
    if (!snapshots.length) {
      return {
        summaryLines: ['所選入住日範圍內沒有推價紀錄，請調整篩選條件。'],
        evidenceRows: [],
      };
    }

    let hexaLowestCount = 0;
    let comparableSnapshots = 0;
    const channelLowestCount = new Map<string, number>();
    const weekendHexaDiffs: number[] = [];
    const weekdayHexaDiffs: number[] = [];
    const channelPrices = new Map<string, number[]>();

    for (const snapshot of snapshots) {
      for (const [channel, price] of snapshot.channels) {
        const bucket = channelPrices.get(channel) ?? [];
        bucket.push(price);
        channelPrices.set(channel, bucket);
      }

      if (snapshot.channels.size < 2) {
        continue;
      }

      comparableSnapshots += 1;
      const entries = [...snapshot.channels.entries()];
      const minPrice = Math.min(...entries.map(([, price]) => price));
      const lowestChannels = entries.filter(([, price]) => price === minPrice).map(([channel]) => channel);

      if (lowestChannels.includes(OFFICIAL_CHANNEL)) {
        hexaLowestCount += 1;
      }

      for (const channel of lowestChannels) {
        channelLowestCount.set(channel, (channelLowestCount.get(channel) ?? 0) + 1);
      }

      const hexaPrice = snapshot.channels.get(OFFICIAL_CHANNEL);
      if (hexaPrice === undefined) {
        continue;
      }

      const otaPrices = entries.filter(([channel]) => channel !== OFFICIAL_CHANNEL).map(([, price]) => price);
      if (!otaPrices.length) {
        continue;
      }

      const otaAverage = otaPrices.reduce((sum, price) => sum + price, 0) / otaPrices.length;
      const pctDiff = ((hexaPrice - otaAverage) / otaAverage) * 100;
      if (this.isWeekendDate(snapshot.checkinDate)) {
        weekendHexaDiffs.push(pctDiff);
      } else {
        weekdayHexaDiffs.push(pctDiff);
      }
    }

    const hexaLowestPct = comparableSnapshots ? (hexaLowestCount / comparableSnapshots) * 100 : 0;
    const dominantChannel = [...channelLowestCount.entries()].sort((a, b) => b[1] - a[1])[0];
    const channelAvgs = [...channelPrices.entries()]
      .map(([channel, prices]) => ({
        channel,
        avg: prices.reduce((sum, price) => sum + price, 0) / prices.length,
      }))
      .sort((a, b) => a.avg - b.avg);

    const summaryLines = [
      `分析區間內共 ${snapshots.length.toLocaleString('zh-TW')} 組入住日×房型推價快照，其中 ${hexaLowestCount.toLocaleString('zh-TW')} 組官網 (Hexa) 為全通路最低價（${hexaLowestPct.toFixed(1)}%）。`,
      dominantChannel
        ? `最低價出現最頻繁的通路為 ${this.displayChannelName(dominantChannel[0])}（${((dominantChannel[1] / Math.max(comparableSnapshots, 1)) * 100).toFixed(1)}%）。`
        : '尚無足夠的多通路推價組合可供判斷最低價意圖。',
      this.formatHexaVsOtaLine('假日', weekendHexaDiffs),
      this.formatHexaVsOtaLine('平日', weekdayHexaDiffs),
    ];

    if (channelAvgs.length >= 2) {
      const lowest = channelAvgs[0];
      const highest = channelAvgs[channelAvgs.length - 1];
      const spreadPct = lowest.avg ? ((highest.avg - lowest.avg) / lowest.avg) * 100 : 0;
      summaryLines.push(
        `${this.displayChannelName(highest.channel)} 推價平均比 ${this.displayChannelName(lowest.channel)} 高 ${spreadPct.toFixed(1)}%。`,
      );
    }

    const evidenceRows: PushIntentEvidenceRow[] = [
      {
        metric: '官網最低價占比',
        value: `${hexaLowestPct.toFixed(1)}%`,
        note: `${hexaLowestCount}/${comparableSnapshots} 組多通路快照`,
      },
      {
        metric: '假日官網 vs OTA 均值',
        value: this.formatPctDiff(weekendHexaDiffs),
        note: weekendHexaDiffs.length ? `${weekendHexaDiffs.length} 組樣本` : '樣本不足',
      },
      {
        metric: '平日官網 vs OTA 均值',
        value: this.formatPctDiff(weekdayHexaDiffs),
        note: weekdayHexaDiffs.length ? `${weekdayHexaDiffs.length} 組樣本` : '樣本不足',
      },
    ];

    const otaChannels = channelAvgs.filter((item) => item.channel !== OFFICIAL_CHANNEL);
    if (otaChannels.length >= 2) {
      const leader = otaChannels[otaChannels.length - 1];
      const follower = otaChannels[0];
      const gapPct = follower.avg ? ((leader.avg - follower.avg) / follower.avg) * 100 : 0;
      evidenceRows.push({
        metric: `${this.displayChannelName(leader.channel)} vs ${this.displayChannelName(follower.channel)}`,
        value: `${gapPct >= 0 ? '+' : ''}${gapPct.toFixed(1)}%`,
        note: '各通路平均推價差異',
      });
    }

    return { summaryLines, evidenceRows };
  }

  formatLocalDate(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  buildTwoPriceMatrix(
    rows: HeatmapSourceRow[],
    observationDate: string,
    checkinFrom: string,
    checkinTo: string,
  ): TwoPriceMatrixDataset {
    const rangeStart = checkinFrom <= checkinTo ? checkinFrom : checkinTo;
    const rangeEnd = checkinFrom <= checkinTo ? checkinTo : checkinFrom;
    const dates = this.buildDateRange(rangeStart, rangeEnd, MAX_CHECKIN_WINDOW_DAYS);
    const effectiveTo = dates[dates.length - 1] ?? rangeStart;
    const dateSet = new Set(dates);

    const filtered = rows.filter(
      (row) =>
        row.snapshotDate === observationDate &&
        dateSet.has(row.checkinDate),
    );

    const channels = [...new Set(filtered.map((row) => row.channel))].sort();
    const grouped = new Map<string, HeatmapSourceRow[]>();

    for (const row of filtered) {
      const key = `${row.channel}|${row.checkinDate}`;
      const bucket = grouped.get(key) ?? [];
      bucket.push(row);
      grouped.set(key, bucket);
    }

    const matrixRows: TwoPriceMatrixRow[] = channels.map((channel) => ({
      channel,
      cells: dates.map((date) => {
        const bucket = grouped.get(`${channel}|${date}`) ?? [];
        const pushPrices = bucket.map((row) => row.pushPrice).filter((price) => price > 0);
        const marketPrices = bucket.map((row) => row.marketPrice).filter((price) => price > 0);

        return {
          channel,
          date,
          pushPrice: pushPrices.length ? Math.round(this.average(pushPrices)) : 0,
          marketPrice: marketPrices.length ? Math.round(this.average(marketPrices)) : 0,
        };
      }),
    }));

    return {
      observationDate,
      checkinFrom: rangeStart,
      checkinTo: effectiveTo,
      channels,
      dates,
      rows: matrixRows,
    };
  }

  getSnapshotDateBounds(rows: HeatmapSourceRow[]): { min: string; max: string } | null {
    const dates = rows.map((row) => row.snapshotDate).filter((date): date is string => !!date);
    if (!dates.length) {
      return null;
    }

    dates.sort();
    return { min: dates[0], max: dates[dates.length - 1] };
  }

  getCheckinDateBounds(rows: HeatmapSourceRow[]): { min: string; max: string } | null {
    const dates = rows.map((row) => row.checkinDate).filter(Boolean);
    if (!dates.length) {
      return null;
    }

    dates.sort();
    return { min: dates[0], max: dates[dates.length - 1] };
  }

  getPushLogCheckinBounds(rows: PushLogRow[]): { min: string; max: string } | null {
    const dates = rows.map((row) => row.checkinDate).filter(Boolean);
    if (!dates.length) {
      return null;
    }

    dates.sort();
    return { min: dates[0], max: dates[dates.length - 1] };
  }

  displayChannelName(channel: string): string {
    return channel === OFFICIAL_CHANNEL ? '官網 (Hexa)' : channel;
  }

  isWeekendDate(date: string): boolean {
    const day = new Date(`${date}T00:00:00`).getDay();
    return day === 0 || day === 6;
  }

  shiftIsoDate(baseDate: string, days: number): string {
    const date = new Date(`${baseDate}T00:00:00`);
    date.setDate(date.getDate() + days);
    return this.formatLocalDate(date);
  }

  buildDateRange(from: string, to: string, maxDays: number): string[] {
    const dates: string[] = [];
    let current = from;
    while (current <= to && dates.length < maxDays) {
      dates.push(current);
      current = this.shiftIsoDate(current, 1);
    }
    return dates;
  }

  initModel(hotelFile: string): Observable<ChannelSimulatorTrainingEvent> {
    const targetFile = this.resolveFeaturesFile(hotelFile);

    return new Observable<ChannelSimulatorTrainingEvent>((subscriber) => {
      const run = async () => {
        subscriber.next({
          progress: 8,
          stage: 'load',
          stageLabel: '載入飯店 pricing features 資料集…',
        });
        const csv = await firstValueFrom(this.loadCsv(targetFile));
        await this.yieldToUi();

        subscriber.next({
          progress: 22,
          stage: 'parse',
          stageLabel: '解析 push / market / channel 特徵…',
        });
        const rows = this.parseCsv(csv);
        const trainRows = rows.filter(
          (row) => row.pushPrice > 0 && row.marketPrice > 0 && row.channelCode.trim().length > 0,
        );

        if (!trainRows.length) {
          throw new Error('此飯店沒有足夠的訓練資料（需同時具備 push_price、market_price、channel_code）');
        }
        await this.yieldToUi();

        subscriber.next({
          progress: 38,
          stage: 'encode',
          stageLabel: '編碼 channel_code 並抽樣訓練集…',
        });
        this.channelCodeMap = this.buildChannelCodeEncoder(trainRows);
        const sampledTrainRows = this.sampleTrainingRows(trainRows, MAX_TRAIN_ROWS, TRAIN_SEED);
        const trainX = sampledTrainRows.map((row) => this.toFeatureVector(row));
        const trainY = sampledTrainRows.map((row) => row.marketPrice);
        await this.yieldToUi();

        subscriber.next({
          progress: 55,
          stage: 'train',
          stageLabel: `訓練 Random Forest 迴歸模型（${sampledTrainRows.length.toLocaleString('zh-TW')} 筆）…`,
        });
        this.regressor = new RandomForestRegressor({
          seed: TRAIN_SEED,
          nEstimators: 80,
          maxFeatures: 0.8,
          maxDepth: 10,
          minSamplesSplit: 6,
        });
        this.regressor.train(trainX, trainY);
        const trainMse = this.regressor.getTrainMse(trainX, trainY);
        await this.yieldToUi();

        subscriber.next({
          progress: 78,
          stage: 'matrix',
          stageLabel: '建立通路 × 入住日價格矩陣…',
        });
        this.baselineDataset = this.buildMatrixScaffold(rows);
        await this.yieldToUi();

        subscriber.next({
          progress: 92,
          stage: 'predict',
          stageLabel: '執行 baseline 推論並渲染熱力表…',
        });
        const dataset = this.predictMatrix(this.baselineDataset, DEFAULT_STRATEGY);
        const result: ChannelSimulatorInitResult = {
          dataset,
          hotelLabel: this.extractHotelNameFromCsv(csv) ?? this.getHotelLabelFromFile(targetFile),
          trainSize: sampledTrainRows.length,
          trainMse,
        };

        subscriber.next({
          progress: 100,
          stage: 'done',
          stageLabel: '模型訓練完成',
          result,
        });
        subscriber.complete();
      };

      run().catch((error: unknown) => subscriber.error(error));
    });
  }

  private yieldToUi(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }

  isModelReady(): boolean {
    return this.regressor !== null && this.baselineDataset !== null;
  }

  predictMatrix(dataset: ChannelMatrixDataset, strategy: StrategySettings): ChannelMatrixDataset {
    if (!this.regressor) {
      return dataset;
    }

    const fromDate = this.toIsoDate(strategy.selectedFromDate);
    const filteredDates = dataset.dates.filter((date) => date >= fromDate);
    const filteredRows = dataset.rows.map((row) => ({
      channel: row.channel,
      cells: row.cells
        .filter((cell) => cell.date >= fromDate)
        .map((cell) => this.predictCell(cell, strategy)),
    }));

    return {
      channels: dataset.channels,
      dates: filteredDates,
      rows: filteredRows,
    };
  }

  getBaselineDataset(): ChannelMatrixDataset | null {
    return this.baselineDataset;
  }

  resetModel(): void {
    this.regressor = null;
    this.baselineDataset = null;
    this.channelCodeMap.clear();
  }

  getColorSpectrum(pushPrice: number, marketPrice: number): string {
    if (pushPrice <= 0) {
      return '#f5f5f5';
    }

    const percentDiff = Math.abs(pushPrice - marketPrice) / pushPrice;
    const absoluteDiff = Math.abs(pushPrice - marketPrice);
    const hybridScore = Math.min(1, percentDiff * 0.5 + (absoluteDiff / 1000) * 0.5);

    if (hybridScore >= 0.7) {
      return this.withAlpha('#f5222d', 0.72);
    }

    if (hybridScore >= 0.5) {
      const ratio = (hybridScore - 0.5) / 0.2;
      return this.mixColors('#fa8c16', '#f5222d', ratio, 0.64);
    }

    if (hybridScore >= 0.25) {
      const ratio = (hybridScore - 0.25) / 0.25;
      return this.mixColors('#fadb14', '#fa8c16', ratio, 0.56);
    }

    const ratio = hybridScore / 0.25;
    return this.mixColors('#52c41a', '#fadb14', ratio, 0.48);
  }

  private predictCell(cell: ChannelMatrixCell, strategy: StrategySettings): ChannelMatrixCell {
    if (cell.baselinePushPrice <= 0) {
      return {
        ...cell,
        originalPushPrice: 0,
        originalMarketPrice: 0,
        simulatedPushPrice: 0,
        simulatedMarketPrice: 0,
      };
    }

    const pushMultiplier = 1 + strategy.pushPriceAdjPct / 100;
    const adjustedPush = Math.max(100, Math.round(cell.baselinePushPrice * pushMultiplier));

    const baselineVector = this.buildPredictionVector(
      cell.baselinePushPrice,
      DEFAULT_STRATEGY.targetLeadTimeDays,
      DEFAULT_STRATEGY.syncWindowHours,
      cell.channelCodeIndex,
    );
    const strategyVector = this.buildPredictionVector(
      adjustedPush,
      strategy.targetLeadTimeDays,
      strategy.syncWindowHours,
      cell.channelCodeIndex,
    );

    const baselinePrediction = this.regressor!.predict([baselineVector])[0];
    const strategyPrediction = this.regressor!.predict([strategyVector])[0];

    return {
      ...cell,
      originalPushPrice: cell.baselinePushPrice,
      originalMarketPrice: Math.max(100, Math.round(baselinePrediction)),
      simulatedPushPrice: adjustedPush,
      simulatedMarketPrice: Math.max(100, Math.round(strategyPrediction)),
    };
  }

  private buildPredictionVector(
    pushPrice: number,
    leadTimeDays: number,
    hoursSinceLastPush: number,
    channelCodeIndex: number,
  ): number[] {
    return [pushPrice, leadTimeDays, hoursSinceLastPush, channelCodeIndex];
  }

  private toFeatureVector(row: HeatmapSourceRow): number[] {
    return [
      row.pushPrice,
      row.leadTimeDays,
      row.hoursSinceLastPush,
      this.channelCodeMap.get(row.channelCode) ?? 0,
    ];
  }

  private buildMatrixScaffold(rows: HeatmapSourceRow[]): ChannelMatrixDataset {
    const channels = [...new Set(rows.map((row) => row.channel))].sort();
    const dates = [...new Set(rows.map((row) => row.checkinDate))].sort();
    const grouped = new Map<string, HeatmapSourceRow[]>();

    for (const row of rows) {
      const key = `${row.channel}|${row.checkinDate}`;
      const bucket = grouped.get(key) ?? [];
      bucket.push(row);
      grouped.set(key, bucket);
    }

    const matrixRows: ChannelMatrixRow[] = channels.map((channel) => {
      const cells: ChannelMatrixCell[] = dates.map((date) => {
        const key = `${channel}|${date}`;
        const bucket = grouped.get(key) ?? [];
        const latestPaired = this.resolveLatestPairedObservation(bucket);
        const channelCode = latestPaired?.channelCode ?? '';
        const channelCodeIndex = this.channelCodeMap.get(channelCode) ?? 0;

        return {
          channel,
          date,
          channelCodeIndex,
          baselinePushPrice: Math.round(latestPaired?.pushPrice ?? 0),
          baselineLeadTimeDays: latestPaired?.leadTimeDays ?? 30,
          baselineHoursSinceLastPush: latestPaired?.hoursSinceLastPush ?? 24,
          originalPushPrice: 0,
          originalMarketPrice: 0,
          simulatedPushPrice: 0,
          simulatedMarketPrice: 0,
        };
      });

      return { channel, cells };
    });

    return {
      channels: channels.length ? channels : [...FALLBACK_CHANNELS],
      dates,
      rows: matrixRows,
    };
  }

  private resolveFeaturesFile(hotelFile: string): string {
    const config = HOTEL_CONFIGS.find((item) => item.featuresFile === hotelFile);
    return config?.featuresFile ?? DATA_FILES[0];
  }

  private resolvePushLogFile(hotelFile: string): string {
    const config = HOTEL_CONFIGS.find((item) => item.featuresFile === hotelFile);
    return config?.pushLogFile ?? HOTEL_CONFIGS[0].pushLogFile;
  }

  private parsePushLogCsv(csv: string): PushLogRow[] {
    const lines = csv.split(/\r?\n/).filter((line) => line.trim());
    if (lines.length < 2) {
      return [];
    }

    const headers = lines[0].split(',');
    const index = (name: string) => headers.indexOf(name);
    const rows: PushLogRow[] = [];

    for (let lineIndex = 1; lineIndex < lines.length; lineIndex += 1) {
      const cols = lines[lineIndex].split(',');
      const checkinDate = this.normalizeDate(cols[index('checkin_date')]);
      const pushPrice = this.toNumber(cols[index('push_price')]);
      const channel = cols[index('channel')]?.trim();

      if (!checkinDate || !channel || pushPrice === null) {
        continue;
      }

      rows.push({
        hotel: cols[index('hotel')]?.trim() ?? '',
        pushDate: cols[index('push_date')]?.trim() ?? '',
        checkinDate,
        roomType: cols[index('room_type')]?.trim() ?? '',
        ratePlan: cols[index('rate_plan')]?.trim() ?? '',
        channel,
        channelCode: cols[index('channel_code')]?.trim() ?? '',
        pushPrice,
        source: cols[index('source')]?.trim() ?? '',
      });
    }

    return rows;
  }

  private buildPushSnapshots(
    rows: PushLogRow[],
    checkinFrom: string,
    checkinTo: string,
  ): { checkinDate: string; roomType: string; channels: Map<string, number> }[] {
    const filtered = rows.filter(
      (row) => row.checkinDate >= checkinFrom && row.checkinDate <= checkinTo,
    );
    const grouped = new Map<string, PushLogRow[]>();

    for (const row of filtered) {
      const key = `${row.checkinDate}|${row.roomType}`;
      const bucket = grouped.get(key) ?? [];
      bucket.push(row);
      grouped.set(key, bucket);
    }

    return [...grouped.entries()].map(([key, bucket]) => {
      const [checkinDate, roomType] = key.split('|');
      const latestByChannel = new Map<string, PushLogRow>();

      for (const row of bucket) {
        const existing = latestByChannel.get(row.channel);
        if (!existing || row.pushDate > existing.pushDate) {
          latestByChannel.set(row.channel, row);
        }
      }

      const channels = new Map<string, number>();
      for (const [channel, row] of latestByChannel) {
        channels.set(channel, row.pushPrice);
      }

      return { checkinDate, roomType, channels };
    });
  }

  private formatHexaVsOtaLine(label: string, diffs: number[]): string {
    if (!diffs.length) {
      return `${label}入住日：樣本不足，無法估算官網相對 OTA 推價差距。`;
    }

    const avg = diffs.reduce((sum, value) => sum + value, 0) / diffs.length;
    if (avg <= -0.05) {
      return `${label}入住日官網推價平均比 OTA 均值低 ${Math.abs(avg).toFixed(1)}%。`;
    }
    if (avg >= 0.05) {
      return `${label}入住日官網推價平均比 OTA 均值高 ${avg.toFixed(1)}%。`;
    }
    return `${label}入住日官網推價與 OTA 均值大致相同（${avg.toFixed(1)}%）。`;
  }

  private formatPctDiff(values: number[]): string {
    if (!values.length) {
      return '—';
    }

    const avg = values.reduce((sum, value) => sum + value, 0) / values.length;
    if (avg <= -0.05) {
      return `低 ${Math.abs(avg).toFixed(1)}%`;
    }
    if (avg >= 0.05) {
      return `高 ${avg.toFixed(1)}%`;
    }
    return `≈ ${avg.toFixed(1)}%`;
  }

  private average(values: number[]): number {
    if (!values.length) {
      return 0;
    }
    return values.reduce((sum, value) => sum + value, 0) / values.length;
  }

  private parseCsv(csv: string): HeatmapSourceRow[] {
    const lines = csv.split(/\r?\n/).filter((line) => line.trim());
    if (lines.length < 2) {
      return [];
    }

    const headers = lines[0].split(',');
    const index = (name: string) => headers.indexOf(name);

    const channelIdx = index('channel_name');
    const channelCodeIdx = index('channel_code');
    const checkinIdx = index('checkin_date');
    const snapshotIdx = index('snapshot_date');
    const marketIdx = index('market_price');
    const pushIdx = index('push_price');
    const leadIdx = index('lead_time_days');
    const hoursIdx = index('hours_since_last_push');
    const rows: HeatmapSourceRow[] = [];

    for (let lineIndex = 1; lineIndex < lines.length; lineIndex += 1) {
      const cols = lines[lineIndex].split(',');
      const channel = cols[channelIdx]?.trim();
      const checkinDate = this.normalizeDate(cols[checkinIdx]);
      const channelCode = cols[channelCodeIdx]?.trim() ?? '';

      if (!channel || !checkinDate) {
        continue;
      }

      const snapshotDate = this.normalizeDate(cols[snapshotIdx]);
      const pushPrice = this.toNumber(cols[pushIdx]);
      const marketPrice = this.toNumber(cols[marketIdx]);
      const leadTimeDays = this.toNumber(cols[leadIdx]) ?? this.deriveLeadDays(snapshotDate, checkinDate);
      const hoursSinceLastPush = this.toNumber(cols[hoursIdx]) ?? 0;

      rows.push({
        channel,
        channelCode,
        checkinDate,
        snapshotDate,
        leadTimeDays,
        hoursSinceLastPush,
        pushPrice: pushPrice ?? 0,
        marketPrice: marketPrice ?? 0,
      });
    }

    return rows;
  }

  private buildChannelCodeEncoder(rows: HeatmapSourceRow[]): Map<string, number> {
    const codes = [...new Set(rows.map((row) => row.channelCode).filter(Boolean))].sort();
    const encoder = new Map<string, number>();
    codes.forEach((code, index) => encoder.set(code, index));
    return encoder;
  }

  private sampleTrainingRows(rows: HeatmapSourceRow[], maxRows: number, seed: number): HeatmapSourceRow[] {
    if (rows.length <= maxRows) {
      return rows;
    }

    const rng = this.createRng(seed);
    const indices = rows.map((_, index) => index).sort(() => rng() - 0.5);
    return indices.slice(0, maxRows).map((index) => rows[index]);
  }

  private createRng(seed: number): () => number {
    let state = seed % 2_147_483_647;
    if (state <= 0) state += 2_147_483_646;
    return () => {
      state = (state * 16_807) % 2_147_483_647;
      return (state - 1) / 2_147_483_646;
    };
  }

  private resolveLatestPairedObservation(rows: HeatmapSourceRow[]): HeatmapSourceRow | null {
    const pairedRows = rows.filter(
      (row) => row.pushPrice > 0 && row.marketPrice > 0 && row.channelCode.trim().length > 0,
    );
    if (!pairedRows.length) {
      return null;
    }

    return pairedRows.reduce((latest, row) => {
      const latestTime = latest.snapshotDate ? Date.parse(latest.snapshotDate) : 0;
      const rowTime = row.snapshotDate ? Date.parse(row.snapshotDate) : 0;
      return rowTime >= latestTime ? row : latest;
    });
  }

  private loadCsv(file: string): Observable<string> {
    const cached = this.csvCache.get(file);
    if (cached) {
      return cached;
    }

    const csv$ = this.http.get(`${DATA_DIR}/${file}`, { responseType: 'text' }).pipe(shareReplay(1));
    this.csvCache.set(file, csv$);
    return csv$;
  }

  private toNumber(value: string | undefined): number | null {
    if (!value || !value.trim()) {
      return null;
    }

    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  private normalizeDate(value: string | undefined): string | null {
    if (!value || !value.trim()) {
      return null;
    }

    const trimmed = value.trim();
    const dateOnlyMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
    if (dateOnlyMatch) {
      return dateOnlyMatch[1];
    }

    const timestamp = Date.parse(trimmed);
    if (Number.isNaN(timestamp)) {
      return null;
    }

    return this.formatLocalDate(new Date(timestamp));
  }

  private deriveLeadDays(snapshotDate: string | null, checkinDate: string): number {
    if (!snapshotDate) {
      return 30;
    }

    const diffMs = Date.parse(checkinDate) - Date.parse(snapshotDate);
    return Math.max(0, Math.round(diffMs / (24 * 60 * 60 * 1000)));
  }

  private toIsoDate(date: Date): string {
    return this.formatLocalDate(new Date(date));
  }

  private getHotelLabelFromFile(file: string): string {
    const match = file.match(/ml_pricing_features_([A-Z0-9]+)\.csv/i);
    return match ? match[1] : file.replace('.csv', '');
  }

  private extractHotelNameFromCsv(csv: string): string | null {
    const lines = csv.split(/\r?\n/).filter((line) => line.trim());
    if (lines.length < 2) {
      return null;
    }

    const headers = lines[0].split(',');
    const hotelIndex = headers.findIndex((header) => header.trim() === '飯店名稱' || header.trim() === '飯店');
    if (hotelIndex < 0) {
      return null;
    }

    const firstDataColumns = lines[1].split(',');
    const hotelName = firstDataColumns[hotelIndex]?.trim();
    return hotelName || null;
  }

  private mixColors(fromHex: string, toHex: string, t: number, alpha: number): string {
    const clamped = Math.min(1, Math.max(0, t));
    const from = this.hexToRgb(fromHex);
    const to = this.hexToRgb(toHex);

    const red = Math.round(from.red + (to.red - from.red) * clamped);
    const green = Math.round(from.green + (to.green - from.green) * clamped);
    const blue = Math.round(from.blue + (to.blue - from.blue) * clamped);

    return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
  }

  private withAlpha(hex: string, alpha: number): string {
    const rgb = this.hexToRgb(hex);
    return `rgba(${rgb.red}, ${rgb.green}, ${rgb.blue}, ${alpha})`;
  }

  private hexToRgb(hex: string): { red: number; green: number; blue: number } {
    const normalized = hex.replace('#', '');
    const red = parseInt(normalized.slice(0, 2), 16);
    const green = parseInt(normalized.slice(2, 4), 16);
    const blue = parseInt(normalized.slice(4, 6), 16);
    return { red, green, blue };
  }
}

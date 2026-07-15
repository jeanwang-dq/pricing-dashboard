import { Injectable } from '@angular/core';

import { AnalysisRow } from '../models/analysis-row.model';
import {
  DashboardAnalytics,
  HeatmapCell,
  KpiMetrics,
  LeakageHeatmapData,
  OtaRankingData,
  OtaRankingRow,
  PriceFunnelData,
  PriceFunnelStage,
  TopChannelMetric,
} from '../models/analytics.model';
import {
  DashboardFilters,
  FilterOptions,
} from '../models/dashboard-filter.model';
import { HotelFilterOption } from '../models/analysis-dataset.model';

const OFFICIAL_WEBSITE_CHANNEL = 'Hexa';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_WEEKS = 4;

@Injectable({ providedIn: 'root' })
export class AnalyticsService {
  buildDashboardAnalytics(rows: AnalysisRow[]): DashboardAnalytics {
    const priceRows = rows.filter((row) => this.hasCompletePricing(row));

    return {
      kpi: this.computeKpiMetrics(rows, priceRows),
      priceFunnel: this.getPriceFunnel(priceRows),
      otaRanking: this.getOtaRanking(priceRows),
      leakageHeatmap: this.getLeakageHeatmap(priceRows),
      tableRows: priceRows.slice(0, 50),
    };
  }

  getFilterOptions(rows: AnalysisRow[], hotels: HotelFilterOption[]): FilterOptions {
    const timestamps = rows.map((row) => new Date(row.book_date).getTime());

    return {
      hotels,
      channels: [...new Set(rows.map((row) => row.channel))].sort(),
      minDate: timestamps.length ? new Date(Math.min(...timestamps)) : new Date(),
      maxDate: timestamps.length ? new Date(Math.max(...timestamps)) : new Date(),
    };
  }

  applyFilters(rows: AnalysisRow[], filters: DashboardFilters): AnalysisRow[] {
    return rows.filter((row) => {
      if (filters.channels.length > 0 && !filters.channels.includes(row.channel)) {
        return false;
      }

      const bookDate = new Date(row.book_date);

      if (filters.dateFrom && bookDate < this.startOfDay(filters.dateFrom)) {
        return false;
      }

      if (filters.dateTo && bookDate > this.endOfDay(filters.dateTo)) {
        return false;
      }

      return true;
    });
  }

  hasCompletePricing(row: AnalysisRow): boolean {
    return (
      row.push_price != null &&
      row.market_price != null &&
      row.paid_price != null &&
      row.push_price > 0 &&
      row.market_price > 0 &&
      row.paid_price > 0
    );
  }

  computeKpiMetrics(rows: AnalysisRow[], priceRows: AnalysisRow[]): KpiMetrics {
    const otaPriceRows = priceRows.filter((row) => row.channel !== OFFICIAL_WEBSITE_CHANNEL);

    return {
      marketDistortion: this.getMarketDistortion(priceRows),
      averageHiddenDiscount: this.getAverageHiddenDiscount(priceRows),
      averageRevenueGap: this.getAverageRevenueGap(priceRows),
      officialWebsiteShare: this.getOfficialWebsiteShare(rows),
      otaShare: this.getOtaShare(rows),
      topMarketDistortionOta: this.getTopMarketDistortionOta(priceRows),
      topLeakageOta: this.getTopLeakageOta(otaPriceRows),
      topRevenueLossOta: this.getTopRevenueLossOta(otaPriceRows),
    };
  }

  getMarketDistortion(rows: AnalysisRow[]): number {
    return this.average(rows, (row) => {
      const pushPrice = row.push_price ?? 0;
      const marketPrice = row.market_price ?? 0;

      if (pushPrice <= 0) {
        return 0;
      }

      return (marketPrice / pushPrice - 1) * 100;
    });
  }

  getAverageHiddenDiscount(rows: AnalysisRow[]): number {
    return this.average(rows, (row) => (row.market_price ?? 0) - (row.paid_price ?? 0));
  }

  getAverageRevenueGap(rows: AnalysisRow[]): number {
    return this.average(rows, (row) => (row.push_price ?? 0) - (row.paid_price ?? 0));
  }

  getOfficialWebsiteShare(rows: AnalysisRow[]): number {
    if (!rows.length) {
      return 0;
    }

    const officialOrders = rows.filter((row) => row.channel === OFFICIAL_WEBSITE_CHANNEL).length;
    return (officialOrders / rows.length) * 100;
  }

  getOtaShare(rows: AnalysisRow[]): number {
    if (!rows.length) {
      return 0;
    }

    const otaOrders = rows.filter((row) => row.channel !== OFFICIAL_WEBSITE_CHANNEL).length;
    return (otaOrders / rows.length) * 100;
  }

  getTopMarketDistortionOta(rows: AnalysisRow[]): TopChannelMetric {
    const grouped = this.groupByChannel(rows);

    const ranked = Object.entries(grouped)
      .map(([channel, channelRows]) => ({
        channel,
        value: this.average(channelRows, (row) => {
          const pushPrice = row.push_price ?? 0;
          const marketPrice = row.market_price ?? 0;

          if (pushPrice <= 0) {
            return 0;
          }

          return (marketPrice / pushPrice - 1) * 100;
        }),
      }))
      .sort((left, right) => Math.abs(right.value) - Math.abs(left.value));

    return ranked[0] ?? { channel: '—', value: 0 };
  }

  getTopLeakageOta(rows: AnalysisRow[]): TopChannelMetric {
    return this.getTopChannelByMetric(rows, (row) => (row.market_price ?? 0) - (row.paid_price ?? 0));
  }

  getTopRevenueLossOta(rows: AnalysisRow[]): TopChannelMetric {
    return this.getTopChannelByMetric(rows, (row) => (row.push_price ?? 0) - (row.paid_price ?? 0));
  }

  getPriceFunnel(rows: AnalysisRow[]): PriceFunnelData {
    const avgPush = this.average(rows, (row) => row.push_price ?? 0);
    const avgMarket = this.average(rows, (row) => row.market_price ?? 0);
    const avgPaid = this.average(rows, (row) => row.paid_price ?? 0);

    const stages: PriceFunnelStage[] = [
      {
        labelZh: '推價',
        labelEn: 'Push Price',
        value: avgPush,
        dropFromPrevious: null,
      },
      {
        labelZh: '市場價',
        labelEn: 'Market Price',
        value: avgMarket,
        dropFromPrevious: this.percentageDrop(avgPush, avgMarket),
      },
      {
        labelZh: '實付價',
        labelEn: 'Paid Price',
        value: avgPaid,
        dropFromPrevious: this.percentageDrop(avgMarket, avgPaid),
      },
    ];

    return { stages };
  }

  getOtaRanking(rows: AnalysisRow[]): OtaRankingData {
    const grouped = this.groupByChannel(rows.filter((row) => row.channel !== OFFICIAL_WEBSITE_CHANNEL));

    const ranked: OtaRankingRow[] = Object.entries(grouped)
      .map(([channel, channelRows]) => ({
        rank: 0,
        channel,
        leakage: this.average(channelRows, (row) => (row.market_price ?? 0) - (row.paid_price ?? 0)),
      }))
      .sort((left, right) => right.leakage - left.leakage)
      .map((row, index) => ({ ...row, rank: index + 1 }));

    return { rows: ranked };
  }

  getLeakageHeatmap(rows: AnalysisRow[]): LeakageHeatmapData {
    const otaRows = rows.filter((row) => row.channel !== OFFICIAL_WEBSITE_CHANNEL);
    const weekStarts = this.buildWeekStarts(otaRows);
    const weeks = weekStarts.map((_, index) => `Week${index + 1}`);
    const channels = [...new Set(otaRows.map((row) => row.channel))].sort();
    const bucket = new Map<string, number[]>();

    for (const row of otaRows) {
      const weekIndex = this.resolveWeekIndex(row.checkin_date, weekStarts);
      if (weekIndex < 0 || weekIndex >= weeks.length) {
        continue;
      }

      const key = `${row.channel}|${weekIndex}`;
      const values = bucket.get(key) ?? [];
      values.push((row.market_price ?? 0) - (row.paid_price ?? 0));
      bucket.set(key, values);
    }

    const cells: HeatmapCell[] = [];

    channels.forEach((channel, channelIndex) => {
      weeks.forEach((week, weekIndex) => {
        const values = bucket.get(`${channel}|${weekIndex}`) ?? [];
        cells.push({
          channel,
          week,
          weekIndex,
          channelIndex,
          avgLeakage: values.length ? this.mean(values) : 0,
        });
      });
    });

    return { channels, weeks, cells };
  }

  private getTopChannelByMetric(
    rows: AnalysisRow[],
    selector: (row: AnalysisRow) => number,
  ): TopChannelMetric {
    const grouped = this.groupByChannel(rows);

    const ranked = Object.entries(grouped)
      .map(([channel, channelRows]) => ({
        channel,
        value: this.average(channelRows, selector),
      }))
      .sort((left, right) => right.value - left.value);

    return ranked[0] ?? { channel: '—', value: 0 };
  }

  private average(rows: AnalysisRow[], selector: (row: AnalysisRow) => number): number {
    if (!rows.length) {
      return 0;
    }

    const total = rows.reduce((sum, row) => sum + selector(row), 0);
    return total / rows.length;
  }

  private mean(values: number[]): number {
    return values.reduce((sum, value) => sum + value, 0) / values.length;
  }

  private percentageDrop(from: number, to: number): number {
    if (from === 0) {
      return 0;
    }

    return ((from - to) / from) * 100;
  }

  private groupByChannel(rows: AnalysisRow[]): Record<string, AnalysisRow[]> {
    return rows.reduce<Record<string, AnalysisRow[]>>((groups, row) => {
      const channelRows = groups[row.channel] ?? [];
      channelRows.push(row);
      groups[row.channel] = channelRows;
      return groups;
    }, {});
  }

  private buildWeekStarts(rows: AnalysisRow[]): number[] {
    if (!rows.length) {
      return [];
    }

    const timestamps = rows.map((row) => new Date(row.checkin_date).getTime());
    const minDate = Math.min(...timestamps);
    const maxDate = Math.max(...timestamps);
    const weekCount = Math.min(MAX_WEEKS, Math.floor((maxDate - minDate) / WEEK_MS) + 1);
    const starts: number[] = [];

    for (let index = 0; index < weekCount; index += 1) {
      starts.push(minDate + index * WEEK_MS);
    }

    return starts;
  }

  private resolveWeekIndex(checkinDate: string, weekStarts: number[]): number {
    const timestamp = new Date(checkinDate).getTime();

    for (let index = weekStarts.length - 1; index >= 0; index -= 1) {
      if (timestamp >= weekStarts[index]) {
        return index;
      }
    }

    return -1;
  }

  private startOfDay(date: Date): Date {
    const normalized = new Date(date);
    normalized.setHours(0, 0, 0, 0);
    return normalized;
  }

  private endOfDay(date: Date): Date {
    const normalized = new Date(date);
    normalized.setHours(23, 59, 59, 999);
    return normalized;
  }
}

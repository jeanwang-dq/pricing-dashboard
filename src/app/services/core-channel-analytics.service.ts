import { Injectable } from '@angular/core';

import {
  ChannelBlockFilters,
  ChannelBlockSummary,
  ChannelRankingDiffItem,
  ChannelShareItem,
  ChannelTrendData,
  DaySegment,
  PeriodDiffResult,
  PeriodDiffRow,
  RoomTypeAdrRow,
  TrendGranularity,
} from '../models/core-channel-analytics.model';
import { CoreComparisonDateBasis } from '../models/core-comparison-filter.model';
import { Order, getOrderTotalRevenue } from '../models/order.model';

const OFFICIAL_WEBSITE_CHANNEL = 'Hexa';

@Injectable({ providedIn: 'root' })
export class CoreChannelAnalyticsService {
  filterOrders(orders: Order[], filters: ChannelBlockFilters): Order[] {
    return orders.filter((order) => {
      const date = this.getBasisDate(order, filters.dateBasis);
      return !!date && date >= filters.from && date <= filters.to;
    });
  }

  buildTrend(orders: Order[], filters: ChannelBlockFilters): ChannelTrendData {
    const scoped = this.filterOrders(orders, filters);
    const bucketSet = new Set<string>();
    const channelSet = new Set<string>();
    const counts = new Map<string, Map<string, number>>();

    for (const order of scoped) {
      const bucket = this.toBucket(this.getBasisDate(order, filters.dateBasis), filters.granularity);
      bucketSet.add(bucket);
      channelSet.add(order.channel);
      const channelCounts = counts.get(order.channel) ?? new Map<string, number>();
      channelCounts.set(bucket, (channelCounts.get(bucket) ?? 0) + 1);
      counts.set(order.channel, channelCounts);
    }

    const buckets = [...bucketSet].sort();
    const channels = [...channelSet].sort();

    return {
      buckets,
      series: channels.map((channel) => ({
        channel,
        values: buckets.map((bucket) => counts.get(channel)?.get(bucket) ?? 0),
      })),
    };
  }

  buildSummary(orders: Order[], filters: ChannelBlockFilters): ChannelBlockSummary {
    const scoped = this.filterOrders(orders, filters);
    const totalBookings = scoped.length;
    const canceledBookings = scoped.filter((order) => order.is_cancelled).length;
    const actualRevenue = scoped.reduce((sum, order) => sum + getOrderTotalRevenue(order), 0);

    const officialOrders = scoped.filter((order) => order.channel === OFFICIAL_WEBSITE_CHANNEL);
    const otaOrders = scoped.filter((order) => order.channel !== OFFICIAL_WEBSITE_CHANNEL);

    const officialCount = officialOrders.length;
    const officialRevenue = officialOrders.reduce((sum, order) => sum + getOrderTotalRevenue(order), 0);
    const otaCount = otaOrders.length;
    const otaRevenue = otaOrders.reduce((sum, order) => sum + getOrderTotalRevenue(order), 0);

    const channelShares = this.buildChannelShares(scoped, totalBookings);
    const roomTypeAdr = this.buildRoomTypeAdr(scoped);
    const holidayOtaVsOfficialGapPct = this.getHolidayOtaVsOfficialGapPct(scoped);

    return {
      label: `${filters.from} ~ ${filters.to}`,
      hotelName: filters.hotelName,
      dateBasisLabel: filters.dateBasis === 'book_date' ? '訂房日' : '入住日',
      totalBookings,
      canceledBookings,
      actualRevenue,
      averageLeadDays: this.getAverageLeadDays(scoped),
      officialCount,
      officialShare: totalBookings ? (officialCount / totalBookings) * 100 : 0,
      officialRevenue,
      officialRevenueShare: actualRevenue ? (officialRevenue / actualRevenue) * 100 : 0,
      officialAvgPrice: officialCount ? officialRevenue / officialCount : 0,
      otaCount,
      otaShare: totalBookings ? (otaCount / totalBookings) * 100 : 0,
      otaRevenue,
      otaAvgPrice: otaCount ? otaRevenue / otaCount : 0,
      expensiveDays: this.countOfficialExpensiveDays(scoped, filters.dateBasis),
      channelShares,
      roomTypeAdr,
      holidayOtaVsOfficialGapPct,
    };
  }

  buildDiff(block1: ChannelBlockSummary, block2: ChannelBlockSummary): PeriodDiffResult {
    const rows: PeriodDiffRow[] = [
      this.bookingCountRow('總訂單量', block1, block2),
      this.currencyRow('實際營收', block1.actualRevenue, block2.actualRevenue),
      this.numberRow('提前預訂天數', block1.averageLeadDays, block2.averageLeadDays, '天'),
      this.currencyRow('官網金額', block1.officialRevenue, block2.officialRevenue),
      this.percentRow('官網金額％', block1.officialRevenueShare, block2.officialRevenueShare),
      this.countRow('官網單量', block1.officialCount, block2.officialCount, '筆'),
      this.percentRow('官網單量％', block1.officialShare, block2.officialShare),
      this.countRow('官網偏貴天數', block1.expensiveDays, block2.expensiveDays, '天'),
    ];

    const channels = new Set<string>([
      ...block1.channelShares.map((item) => item.channel),
      ...block2.channelShares.map((item) => item.channel),
    ]);
    const shareOf = (summary: ChannelBlockSummary, channel: string) =>
      summary.channelShares.find((item) => item.channel === channel)?.share ?? 0;

    const growth = [...channels]
      .map((channel) => ({ channel, deltaShare: shareOf(block2, channel) - shareOf(block1, channel) }))
      .sort((a, b) => b.deltaShare - a.deltaShare);

    const fastestGrowingChannels = growth.filter((item) => item.deltaShare > 0).slice(0, 5);
    const channelRankingDiff = this.buildChannelRankingDiff(block1, block2);

    const otaGrowthLeader = growth
      .filter((item) => item.channel !== OFFICIAL_WEBSITE_CHANNEL && item.deltaShare > 0)
      .sort((a, b) => b.deltaShare - a.deltaShare)[0];

    const officialShareDelta = block2.officialShare - block1.officialShare;
    const officialShareDropped = officialShareDelta < 0;
    const leadDayDiff = block2.averageLeadDays - block1.averageLeadDays;
    const leadDirection = leadDayDiff >= 0 ? '增加' : '縮短';
    const leader = fastestGrowingChannels[0];
    const holidayGap = block2.holidayOtaVsOfficialGapPct;
    const holidayGapText =
      holidayGap === null
        ? null
        : holidayGap >= 0
          ? `假日 OTA 平均成交價比官網高 ${holidayGap.toFixed(1)}%（僅納入 OTA/官網皆有訂單的房型）。`
          : `假日 OTA 平均成交價比官網低 ${Math.abs(holidayGap).toFixed(1)}%（僅納入 OTA/官網皆有訂單的房型）。`;

    const insights = [
      `旅客平均提早訂房天數${leadDirection} ${Math.abs(leadDayDiff).toFixed(1)} 天。`,
      `官網占總單量比例${officialShareDelta >= 0 ? '上升' : '下降'} ${Math.abs(officialShareDelta).toFixed(1)}pp。`,
      leader
        ? `${this.displayChannel(leader.channel)} 訂單占比成長 ${leader.deltaShare.toFixed(1)}%。`
        : '主要通路占比無明顯成長。',
    ];
    if (holidayGapText) {
      insights.push(holidayGapText);
    }
    if (officialShareDropped && otaGrowthLeader) {
      insights.push(
        `官網流量轉移至 ${this.displayChannel(otaGrowthLeader.channel)}（+${otaGrowthLeader.deltaShare.toFixed(
          1,
        )}%）。`,
      );
    }

    return {
      rows,
      channelRankingDiff,
      fastestGrowingChannels,
      insights,
    };
  }

  displayChannel(channel: string): string {
    return channel === OFFICIAL_WEBSITE_CHANNEL ? '官網 (Hexa)' : channel;
  }

  private buildChannelShares(orders: Order[], total: number): ChannelShareItem[] {
    const counts = new Map<string, { total: number; canceled: number }>();
    for (const order of orders) {
      const bucket = counts.get(order.channel) ?? { total: 0, canceled: 0 };
      bucket.total += 1;
      if (order.is_cancelled) {
        bucket.canceled += 1;
      }
      counts.set(order.channel, bucket);
    }
    return [...counts.entries()]
      .map(([channel, data]) => ({
        channel,
        count: data.total,
        share: total ? (data.total / total) * 100 : 0,
        cancelCount: data.canceled,
        cancelRate: data.total ? (data.canceled / data.total) * 100 : 0,
      }))
      .sort((a, b) => b.count - a.count);
  }

  private countOfficialExpensiveDays(orders: Order[], dateBasis: CoreComparisonDateBasis): number {
    const daily = new Map<string, { officialSum: number; officialCount: number; otaSum: number; otaCount: number }>();
    for (const order of orders) {
      const date = this.getBasisDate(order, dateBasis);
      if (!date) {
        continue;
      }
      const bucket = daily.get(date) ?? { officialSum: 0, officialCount: 0, otaSum: 0, otaCount: 0 };
      if (order.channel === OFFICIAL_WEBSITE_CHANNEL) {
        bucket.officialSum += order.paid_price;
        bucket.officialCount += 1;
      } else {
        bucket.otaSum += order.paid_price;
        bucket.otaCount += 1;
      }
      daily.set(date, bucket);
    }

    let expensiveDays = 0;
    for (const bucket of daily.values()) {
      if (bucket.officialCount > 0 && bucket.otaCount > 0) {
        const officialAvg = bucket.officialSum / bucket.officialCount;
        const otaAvg = bucket.otaSum / bucket.otaCount;
        if (officialAvg > otaAvg) {
          expensiveDays += 1;
        }
      }
    }
    return expensiveDays;
  }

  private getAverageLeadDays(orders: Order[]): number {
    if (!orders.length) return 0;
    const days = orders.map((order) => {
      const diff = Date.parse(order.checkin_date) - Date.parse(order.book_date);
      return Number.isFinite(diff) ? Math.max(0, diff / (24 * 60 * 60 * 1000)) : 0;
    });
    return this.average(days);
  }

  private bookingCountRow(
    metric: string,
    block1: ChannelBlockSummary,
    block2: ChannelBlockSummary,
  ): PeriodDiffRow {
    const delta = block2.totalBookings - block1.totalBookings;
    return {
      metric,
      period1: this.formatBookingCount(block1.totalBookings, block1.canceledBookings),
      period2: this.formatBookingCount(block2.totalBookings, block2.canceledBookings),
      change: `${delta >= 0 ? '+' : ''}${delta.toLocaleString('en-US')} 筆`,
      changeDirection: this.direction(delta),
    };
  }

  private formatBookingCount(total: number, canceled: number): string {
    return `${total.toLocaleString('en-US')} 筆\n(包含取消 ${canceled.toLocaleString('en-US')} 筆)`;
  }

  private currencyRow(metric: string, v1: number, v2: number): PeriodDiffRow {
    const delta = v2 - v1;
    return {
      metric,
      period1: `NT$${Math.round(v1).toLocaleString('en-US')}`,
      period2: `NT$${Math.round(v2).toLocaleString('en-US')}`,
      change: `${delta >= 0 ? '+' : '-'}NT$${Math.round(Math.abs(delta)).toLocaleString('en-US')}`,
      changeDirection: this.direction(delta),
    };
  }

  private percentRow(metric: string, v1: number, v2: number): PeriodDiffRow {
    const delta = v2 - v1;
    return {
      metric,
      period1: `${v1.toFixed(1)}%`,
      period2: `${v2.toFixed(1)}%`,
      change: `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}pp`,
      changeDirection: this.direction(delta),
    };
  }

  private countRow(metric: string, v1: number, v2: number, unit: string): PeriodDiffRow {
    const delta = v2 - v1;
    return {
      metric,
      period1: `${v1.toLocaleString('en-US')} ${unit}`,
      period2: `${v2.toLocaleString('en-US')} ${unit}`,
      change: `${delta >= 0 ? '+' : ''}${delta.toLocaleString('en-US')} ${unit}`,
      changeDirection: this.direction(delta),
    };
  }

  private numberRow(metric: string, v1: number, v2: number, unit: string): PeriodDiffRow {
    const delta = v2 - v1;
    return {
      metric,
      period1: `${v1.toFixed(1)} ${unit}`,
      period2: `${v2.toFixed(1)} ${unit}`,
      change: `${delta >= 0 ? '+' : ''}${delta.toFixed(1)} ${unit}`,
      changeDirection: this.direction(delta),
    };
  }

  private direction(delta: number): 'up' | 'down' | 'flat' {
    if (delta > 0) return 'up';
    if (delta < 0) return 'down';
    return 'flat';
  }

  private getBasisDate(order: Order, dateBasis: CoreComparisonDateBasis): string {
    return dateBasis === 'book_date' ? order.book_date : order.checkin_date;
  }

  private toBucket(date: string, granularity: TrendGranularity): string {
    if (!date) {
      return '';
    }
    if (granularity === 'month') {
      return date.slice(0, 7);
    }
    if (granularity === 'week') {
      const d = new Date(`${date}T00:00:00`);
      const day = d.getDay();
      const diff = day === 0 ? -6 : 1 - day;
      d.setDate(d.getDate() + diff);
      return d.toISOString().slice(0, 10);
    }
    return date;
  }

  private buildChannelRankingDiff(
    block1: ChannelBlockSummary,
    block2: ChannelBlockSummary,
  ): ChannelRankingDiffItem[] {
    const channels = new Set<string>([
      ...block1.channelShares.map((item) => item.channel),
      ...block2.channelShares.map((item) => item.channel),
    ]);
    const lookup = (arr: ChannelShareItem[], channel: string) =>
      arr.find((item) => item.channel === channel);
    return [...channels]
      .map((channel) => {
        const p1 = lookup(block1.channelShares, channel);
        const p2 = lookup(block2.channelShares, channel);
        const period1Share = p1?.share ?? 0;
        const period2Share = p2?.share ?? 0;
        return {
          channel,
          period1Count: p1?.count ?? 0,
          period1Share,
          period2Count: p2?.count ?? 0,
          period2Share,
          deltaShare: period2Share - period1Share,
        };
      })
      .sort((a, b) => b.period2Count - a.period2Count);
  }

  private buildRoomTypeAdr(orders: Order[]): Record<DaySegment, RoomTypeAdrRow[]> {
    return {
      weekday: this.buildRoomTypeAdrForSegment(orders, 'weekday'),
      holiday: this.buildRoomTypeAdrForSegment(orders, 'holiday'),
    };
  }

  private buildRoomTypeAdrForSegment(orders: Order[], segment: DaySegment): RoomTypeAdrRow[] {
    const rows = orders.filter((order) => this.getDaySegment(order.checkin_date) === segment);
    const byRoom = new Map<string, { official: number[]; ota: number[] }>();
    for (const order of rows) {
      const bucket = byRoom.get(order.room_type) ?? { official: [], ota: [] };
      if (order.channel === OFFICIAL_WEBSITE_CHANNEL) bucket.official.push(order.paid_price);
      else bucket.ota.push(order.paid_price);
      byRoom.set(order.room_type, bucket);
    }
    return [...byRoom.entries()]
      .map(([roomType, data]) => {
        const hasOfficialData = data.official.length > 0;
        const hasOtaData = data.ota.length > 0;
        const officialAdr = hasOfficialData ? this.average(data.official) : null;
        const otaAdr = hasOtaData ? this.average(data.ota) : null;
        const gap =
          hasOfficialData && hasOtaData && officialAdr !== null && otaAdr !== null
            ? otaAdr - officialAdr
            : null;
        return {
          roomType,
          officialAdr,
          otaAdr,
          gap,
          hasOfficialData,
          hasOtaData,
        };
      })
      .sort((a, b) => {
        if (a.gap === null && b.gap === null) return a.roomType.localeCompare(b.roomType);
        if (a.gap === null) return 1;
        if (b.gap === null) return -1;
        return Math.abs(b.gap) - Math.abs(a.gap);
      });
  }

  private getHolidayOtaVsOfficialGapPct(orders: Order[]): number | null {
    const holiday = orders.filter((order) => this.getDaySegment(order.checkin_date) === 'holiday');
    const comparableRoomTypes = new Set(
      this.buildRoomTypeAdrForSegment(orders, 'holiday')
        .filter((row) => row.hasOfficialData && row.hasOtaData)
        .map((row) => row.roomType),
    );
    if (!comparableRoomTypes.size) {
      return null;
    }

    const officialPrices = holiday
      .filter(
        (order) =>
          order.channel === OFFICIAL_WEBSITE_CHANNEL && comparableRoomTypes.has(order.room_type),
      )
      .map((order) => order.paid_price);
    const otaPrices = holiday
      .filter(
        (order) =>
          order.channel !== OFFICIAL_WEBSITE_CHANNEL && comparableRoomTypes.has(order.room_type),
      )
      .map((order) => order.paid_price);
    const official = this.average(officialPrices);
    const ota = this.average(otaPrices);
    if (!official || !ota) {
      return null;
    }
    return ((ota - official) / official) * 100;
  }

  private getDaySegment(isoDate: string): DaySegment {
    const day = new Date(`${isoDate}T00:00:00`).getDay();
    return day === 0 || day === 6 ? 'holiday' : 'weekday';
  }

  private average(values: number[]): number {
    if (!values.length) return 0;
    return values.reduce((sum, value) => sum + value, 0) / values.length;
  }
}

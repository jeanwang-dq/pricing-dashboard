import { Injectable } from '@angular/core';

import {
  BaselineVsActualData,
  BookingTrendData,
  ChannelMixShiftData,
  ChannelDistributionData,
  CoreDashboardAnalytics,
  CoreKpiMetrics,
  DayType,
  DayTypeBreakdownData,
  DemandAttribution,
  RevenueDistributionData,
  RoomTypeAnalysisData,
  SeasonalityData,
} from '../models/core-analytics.model';
import { CoreComparisonConfig } from '../models/core-comparison-filter.model';
import { Order, getOrderTotalRevenue } from '../models/order.model';
import { HolidayService } from '../shared/services/holiday.service';

const OFFICIAL_WEBSITE_CHANNEL = 'Hexa';
const KNOWN_OTA_CHANNELS = ['Booking.com', 'Trip.com', 'Expedia', 'Agoda'];
const PEAK_SEASON_MONTHS = [6, 7, 8];

@Injectable({ providedIn: 'root' })
export class CoreAnalyticsService {
  constructor(private readonly holidayService: HolidayService) {}

  buildCoreAnalytics(orders: Order[], comparison: CoreComparisonConfig): CoreDashboardAnalytics {
    const scopedOrders = orders.filter((o) =>
      this.isInComparisonPeriods(this.getComparisonDate(o, comparison), comparison),
    );
    const ordersInUse = scopedOrders.length ? scopedOrders : orders;
    const dayTypeBuckets = this.groupByDayType(ordersInUse);
    const channelMixShift = this.getChannelMixShift(ordersInUse);
    const baselineVsActual = this.getBaselineVsActual(ordersInUse, dayTypeBuckets);
    const demandAttribution = this.getDemandAttribution(dayTypeBuckets);

    const channelShiftComparison = this.getChannelShiftComparison(ordersInUse, comparison);
    const priceVsChannelShift = this.getPriceVsChannelShift(ordersInUse, channelShiftComparison, comparison);
    const changePointAnalysis = this.getChangePointAnalysis(ordersInUse);
    const kpiComparison = this.getKpiPeriodComparison(ordersInUse, comparison);
    const insightSummary = this.getInsightSummary(ordersInUse, channelShiftComparison, kpiComparison);

    return {
      sourceRange: this.getSourceRange(ordersInUse),
      comparison,
      kpi: this.getKpiMetrics(ordersInUse, dayTypeBuckets, channelMixShift, baselineVsActual),
      kpiComparison,
      insightSummary,
      channelShiftComparison,
      priceVsChannelShift,
      changePointAnalysis,
      bookingTrend: this.getBookingTrend(ordersInUse),
      channelDistribution: this.getChannelDistribution(ordersInUse),
      revenueDistribution: this.getRevenueDistribution(ordersInUse),
      seasonality: this.getSeasonality(ordersInUse),
      roomTypeAnalysis: this.getRoomTypeAnalysis(ordersInUse),
      dayTypeBreakdown: this.getDayTypeBreakdown(ordersInUse, dayTypeBuckets),
      channelMixShift,
      baselineVsActual,
      demandAttribution,
    };
  }

  getKpiMetrics(
    orders: Order[],
    dayTypeBuckets: Record<DayType, Order[]>,
    channelMixShift: ChannelMixShiftData,
    baselineVsActual: BaselineVsActualData,
  ): CoreKpiMetrics {
    const totalBookings = orders.length;
    const totalRevenue = orders.reduce((sum, order) => sum + getOrderTotalRevenue(order), 0);
    const officialBookings = orders.filter(
      (order) => order.channel === OFFICIAL_WEBSITE_CHANNEL,
    ).length;
    const weekdayOtaShare = this.getOtaShare(dayTypeBuckets.weekday);
    const holidayOrders = [...dayTypeBuckets.holiday, ...dayTypeBuckets.long_holiday];
    const holidayOtaShare = this.getOtaShare(holidayOrders);
    const weekdayOfficialShare = this.getOfficialShare(dayTypeBuckets.weekday);
    const holidayOfficialShare = this.getOfficialShare(holidayOrders);
    const competition = channelMixShift.items.reduce(
      (sum, item) => sum + Math.abs(item.deltaShare),
      0,
    );
    const normalizedDemand = this.average(
      baselineVsActual.points.map((point) => point.normalizedIndex),
    );

    return {
      totalBookings,
      totalRevenue,
      averageRoomRate: totalBookings ? totalRevenue / totalBookings : 0,
      otaShare: totalBookings ? ((totalBookings - officialBookings) / totalBookings) * 100 : 0,
      officialWebsiteShare: totalBookings ? (officialBookings / totalBookings) * 100 : 0,
      otaShareLift: holidayOtaShare - weekdayOtaShare,
      officialWebsiteShareDrop: Math.max(0, weekdayOfficialShare - holidayOfficialShare),
      channelCompetitionIndex: competition / 2,
      normalizedDemandIndex: normalizedDemand,
      otaPressureIndex: weekdayOtaShare ? holidayOtaShare / weekdayOtaShare : 0,
    };
  }

  getBookingTrend(orders: Order[]): BookingTrendData {
    const buckets = new Map<string, { totalBookings: number; channels: Record<string, number> }>();

    for (const order of orders) {
      const weekStart = this.getWeekStartLabel(order.checkin_date);
      const item = buckets.get(weekStart) ?? { totalBookings: 0, channels: {} };
      const channel = this.getChannelGroup(order.channel);
      item.totalBookings += 1;
      item.channels[channel] = (item.channels[channel] ?? 0) + 1;
      buckets.set(weekStart, item);
    }

    const points = [...buckets.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([label, value]) => ({ label, dayType: this.holidayService.getDayType(label), ...value }));

    return { points };
  }

  getChannelDistribution(orders: Order[]): ChannelDistributionData {
    const grouped = this.groupOrdersByChannel(orders);
    const totalBookings = orders.length;

    const items = Object.entries(grouped)
      .map(([channel, channelOrders]) => ({
        channel,
        bookings: channelOrders.length,
        share: totalBookings ? (channelOrders.length / totalBookings) * 100 : 0,
      }))
      .sort((left, right) => right.bookings - left.bookings);

    return { items };
  }

  getRevenueDistribution(orders: Order[]): RevenueDistributionData {
    const grouped = this.groupOrdersByChannel(orders);
    const totalRevenue = orders.reduce((sum, order) => sum + getOrderTotalRevenue(order), 0);

    const items = Object.entries(grouped)
      .map(([channel, channelOrders]) => {
        const revenue = channelOrders.reduce((sum, order) => sum + getOrderTotalRevenue(order), 0);
        return {
          channel,
          revenue,
          share: totalRevenue ? (revenue / totalRevenue) * 100 : 0,
        };
      })
      .sort((left, right) => right.revenue - left.revenue);

    return { items };
  }

  getSeasonality(orders: Order[]): SeasonalityData {
    const grouped = new Map<number, Order[]>();

    for (const order of orders) {
      const monthNumber = new Date(order.checkin_date).getMonth() + 1;
      const monthOrders = grouped.get(monthNumber) ?? [];
      monthOrders.push(order);
      grouped.set(monthNumber, monthOrders);
    }

    const items = [...grouped.entries()]
      .sort(([left], [right]) => left - right)
      .map(([monthNumber, monthOrders]) => ({
        month: `${monthNumber} 月`,
        monthNumber,
        bookings: monthOrders.length,
        revenue: monthOrders.reduce((sum, order) => sum + getOrderTotalRevenue(order), 0),
        isPeakSeason: PEAK_SEASON_MONTHS.includes(monthNumber),
      }));

    return { items };
  }

  getRoomTypeAnalysis(orders: Order[]): RoomTypeAnalysisData {
    const grouped = orders.reduce<Record<string, Order[]>>((groups, order) => {
      const roomOrders = groups[order.room_type] ?? [];
      roomOrders.push(order);
      groups[order.room_type] = roomOrders;
      return groups;
    }, {});

    const items = Object.entries(grouped)
      .map(([roomType, roomOrders]) => ({
        roomType,
        bookings: roomOrders.length,
        revenue: roomOrders.reduce((sum, order) => sum + getOrderTotalRevenue(order), 0),
      }))
      .sort((left, right) => right.revenue - left.revenue);

    return { items };
  }

  getDayTypeBreakdown(
    orders: Order[],
    buckets: Record<DayType, Order[]>,
  ): DayTypeBreakdownData {
    const total = orders.length;
    const order: DayType[] = ['weekday', 'weekend', 'holiday', 'long_holiday'];
    return {
      items: order.map((dayType) => {
        const rows = buckets[dayType];
        return {
          dayType,
          bookings: rows.length,
          revenue: rows.reduce((sum, row) => sum + getOrderTotalRevenue(row), 0),
          share: total ? (rows.length / total) * 100 : 0,
        };
      }),
    };
  }

  getChannelMixShift(orders: Order[]): ChannelMixShiftData {
    const weekdayOrders = orders.filter(
      (order) => this.holidayService.getDayType(order.checkin_date) === 'weekday',
    );
    const holidayOrders = orders.filter((order) => {
      const t = this.holidayService.getDayType(order.checkin_date);
      return t === 'holiday' || t === 'long_holiday';
    });

    const channels = [...new Set(orders.map((o) => this.getChannelGroup(o.channel)))];
    const weekdayGrouped = this.groupOrdersByChannel(weekdayOrders);
    const holidayGrouped = this.groupOrdersByChannel(holidayOrders);

    return {
      items: channels
        .map((channel) => {
          const weekdayShare = weekdayOrders.length
            ? ((weekdayGrouped[channel]?.length ?? 0) / weekdayOrders.length) * 100
            : 0;
          const holidayShare = holidayOrders.length
            ? ((holidayGrouped[channel]?.length ?? 0) / holidayOrders.length) * 100
            : 0;
          return {
            channel,
            weekdayShare,
            holidayShare,
            deltaShare: holidayShare - weekdayShare,
          };
        })
        .sort((a, b) => b.deltaShare - a.deltaShare),
    };
  }

  getBaselineVsActual(
    orders: Order[],
    buckets: Record<DayType, Order[]>,
  ): BaselineVsActualData {
    const points = (['weekday', 'weekend', 'holiday', 'long_holiday'] as DayType[]).map(
      (dayType) => {
        const actual = buckets[dayType].length;
        const baseline = this.estimateBaseline(dayType, orders, buckets);
        return {
          label: dayType,
          baseline,
          actual,
          normalizedIndex: baseline > 0 ? actual / baseline : 0,
        };
      },
    );

    return { points };
  }

  getDemandAttribution(buckets: Record<DayType, Order[]>): DemandAttribution {
    const weekdayVolume = buckets.weekday.length;
    const holidayVolume = buckets.holiday.length + buckets.long_holiday.length;
    const weekendVolume = buckets.weekend.length;
    const naturalDemand = Math.max(0, holidayVolume - weekdayVolume * 0.2);
    const channelDrivenShift = Math.max(0, holidayVolume - naturalDemand - weekendVolume * 0.1);
    return { naturalDemand, channelDrivenShift };
  }

  private groupOrdersByChannel(orders: Order[]): Record<string, Order[]> {
    return orders.reduce<Record<string, Order[]>>((groups, order) => {
      const channel = this.getChannelGroup(order.channel);
      const channelOrders = groups[channel] ?? [];
      channelOrders.push(order);
      groups[channel] = channelOrders;
      return groups;
    }, {});
  }

  private getChannelGroup(channel: string): string {
    if (channel === OFFICIAL_WEBSITE_CHANNEL) {
      return '官網';
    }

    if (KNOWN_OTA_CHANNELS.includes(channel)) {
      return channel;
    }

    return '其他 OTA';
  }

  private getWeekStartLabel(checkinDate: string): string {
    const date = new Date(checkinDate);
    const day = date.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    const weekStart = new Date(date);
    weekStart.setDate(date.getDate() + diff);
    weekStart.setHours(0, 0, 0, 0);
    return weekStart.toISOString().slice(0, 10);
  }

  private groupByDayType(orders: Order[]): Record<DayType, Order[]> {
    return orders.reduce<Record<DayType, Order[]>>(
      (groups, order) => {
        const dayType = this.holidayService.getDayType(order.checkin_date);
        groups[dayType].push(order);
        return groups;
      },
      { weekday: [], weekend: [], holiday: [], long_holiday: [] },
    );
  }

  private estimateBaseline(
    dayType: DayType,
    orders: Order[],
    buckets: Record<DayType, Order[]>,
  ): number {
    if (dayType === 'weekday') {
      return buckets.weekday.length;
    }
    if (dayType === 'weekend') {
      return Math.max(1, buckets.weekend.length);
    }

    const weekday = buckets.weekday.length;
    const weekend = buckets.weekend.length;
    const monthlyBaseline = this.getMonthlyBaseline(orders);
    return Math.max(1, weekday * 0.35 + weekend * 0.15 + monthlyBaseline);
  }

  private getMonthlyBaseline(orders: Order[]): number {
    const grouped = new Map<string, number>();
    for (const order of orders) {
      const month = order.checkin_date.slice(0, 7);
      grouped.set(month, (grouped.get(month) ?? 0) + 1);
    }
    if (!grouped.size) {
      return 0;
    }
    return this.average([...grouped.values()]);
  }

  private getOtaShare(orders: Order[]): number {
    if (!orders.length) {
      return 0;
    }
    const ota = orders.filter((o) => o.channel !== OFFICIAL_WEBSITE_CHANNEL).length;
    return (ota / orders.length) * 100;
  }

  private getOfficialShare(orders: Order[]): number {
    if (!orders.length) {
      return 0;
    }
    const official = orders.filter((o) => o.channel === OFFICIAL_WEBSITE_CHANNEL).length;
    return (official / orders.length) * 100;
  }

  private average(values: number[]): number {
    if (!values.length) {
      return 0;
    }
    return values.reduce((sum, value) => sum + value, 0) / values.length;
  }

  private getChannelShiftComparison(orders: Order[], comparison: CoreComparisonConfig) {
    const inA = (order: Order) => this.isPeriodA(this.getComparisonDate(order, comparison), comparison);
    const inB = (order: Order) => this.isPeriodB(this.getComparisonDate(order, comparison), comparison);
    const a = orders.filter((o) => inA(o));
    const b = orders.filter((o) => inB(o));
    const ga = this.groupOrdersByChannel(a);
    const gb = this.groupOrdersByChannel(b);
    const channels = [...new Set([...Object.keys(ga), ...Object.keys(gb)])].sort();
    const periodA = channels.map((channel) => ({
      channel,
      share: a.length ? ((ga[channel]?.length ?? 0) / a.length) * 100 : 0,
    }));
    const periodB = channels.map((channel) => ({
      channel,
      share: b.length ? ((gb[channel]?.length ?? 0) / b.length) * 100 : 0,
    }));
    const deltas = channels
      .map((channel) => ({
        channel,
        delta:
          (periodB.find((x) => x.channel === channel)?.share ?? 0) -
          (periodA.find((x) => x.channel === channel)?.share ?? 0),
      }))
      .sort((x, y) => y.delta - x.delta);
    const officialLoss = deltas.find((d) => d.channel === '官網')?.delta ?? 0;
    const waterfall = [
      { channel: '官網', value: officialLoss },
      ...deltas
        .filter((d) => d.channel !== '官網' && d.delta > 0)
        .slice(0, 4)
        .map((d) => ({ channel: d.channel, value: d.delta })),
    ];
    return {
      periodLabels: [comparison.periodALabel, comparison.periodBLabel] as [string, string],
      periodA,
      periodB,
      deltas,
      waterfall,
    };
  }

  private getPriceVsChannelShift(
    orders: Order[],
    shift: CoreDashboardAnalytics['channelShiftComparison'],
    comparison: CoreComparisonConfig,
  ) {
    const periodBOrders = orders.filter((o) =>
      this.isPeriodB(this.getComparisonDate(o, comparison), comparison),
    );
    const officialAvg =
      this.average(
        periodBOrders
          .filter((o) => this.getChannelGroup(o.channel) === '官網')
          .map((o) => o.paid_price),
      ) || 1;
    const points = shift.deltas
      .filter((d) => d.channel !== '官網')
      .map((delta) => {
        const rows = periodBOrders.filter((o) => this.getChannelGroup(o.channel) === delta.channel);
        const avgPrice = this.average(rows.map((r) => r.paid_price));
        return {
          channel: delta.channel,
          priceDiff: avgPrice - officialAvg,
          shareGrowth: delta.delta,
        };
      });
    return { points };
  }

  private getChangePointAnalysis(orders: Order[]) {
    const daily = new Map<string, { official: number; ota: number }>();
    for (const order of orders) {
      const key = order.checkin_date;
      const cur = daily.get(key) ?? { official: 0, ota: 0 };
      if (this.getChannelGroup(order.channel) === '官網') cur.official += 1;
      else cur.ota += 1;
      daily.set(key, cur);
    }
    const labels = [...daily.keys()].sort();
    let cumOfficial = 0;
    let cumOta = 0;
    const points = labels.map((label) => {
      const window = labels
        .filter((d) => d <= label)
        .slice(-7)
        .map((d) => daily.get(d)!);
      const wsOfficial = window.reduce((s, w) => s + w.official, 0);
      const wsOta = window.reduce((s, w) => s + w.ota, 0);
      const total = wsOfficial + wsOta;
      const day = daily.get(label)!;
      cumOfficial += day.official;
      cumOta += day.ota;
      return {
        label,
        officialShare: total ? (wsOfficial / total) * 100 : 0,
        otaShare: total ? (wsOta / total) * 100 : 0,
        officialCumulative: cumOfficial,
        otaCumulative: cumOta,
        dayType: this.holidayService.getDayType(label),
      };
    });
    return { points };
  }

  private getInsightSummary(
    orders: Order[],
    shift: CoreDashboardAnalytics['channelShiftComparison'],
    kpiComparison: CoreDashboardAnalytics['kpiComparison'],
  ) {
    const shareA = kpiComparison.periodA.officialShare;
    const shareB = kpiComparison.periodB.officialShare;
    const shareDropPp = shareA - shareB;
    const shareDropPct = shareA > 0 ? (shareDropPp / shareA) * 100 : 0;

    const otaGrowthLeaders = shift.deltas
      .filter((d) => d.channel !== '官網' && d.delta > 0)
      .sort((a, b) => b.delta - a.delta)
      .slice(0, 3);

    const totalOtaGrowth = shift.deltas
      .filter((d) => d.channel !== '官網' && d.delta > 0)
      .reduce((sum, d) => sum + d.delta, 0);

    const absorptionLeader = shift.deltas
      .filter((d) => d.channel !== '官網' && d.delta > 0)
      .map((d) => ({ channel: d.channel, ratio: totalOtaGrowth > 0 ? d.delta / totalOtaGrowth : 0 }))
      .sort((a, b) => b.ratio - a.ratio)[0];

    const changeWeek = this.findLargestOfficialShareDropWeek(orders);
    const priceGap = this.getOfficialVsOtaPriceGap(orders);

    const growthList =
      otaGrowthLeaders.length > 0
        ? otaGrowthLeaders
            .map((d, i) => `${i + 1}. ${d.channel} (+${d.delta.toFixed(1)}%)`)
            .join('\n')
        : '尚無明顯成長通路';

    return {
      insights: [
        {
          title: '官網流失',
          description:
            shareDropPp > 0
              ? `官網訂單占比由 ${shareA.toFixed(1)}% 降至 ${shareB.toFixed(1)}%，下降 ${shareDropPct.toFixed(1)}%。`
              : shareDropPp < 0
                ? `官網訂單占比由 ${shareA.toFixed(1)}% 升至 ${shareB.toFixed(1)}%，成長 ${Math.abs(shareDropPct).toFixed(1)}%。`
                : `官網訂單占比維持 ${shareA.toFixed(1)}%，兩期無明顯變化。`,
        },
        {
          title: 'OTA 成長',
          description: `成長最快通路：\n${growthList}`,
        },
        {
          title: '流量轉移',
          description: absorptionLeader
            ? `最可能承接官網流失流量：\n${absorptionLeader.channel}`
            : '尚無明顯流量轉移跡象',
        },
        {
          title: '關鍵時間點',
          description: changeWeek
            ? `主要變化開始於：\n${changeWeek}`
            : '尚無明顯轉折週',
        },
        {
          title: '價格差異',
          description: priceGap.message,
        },
      ],
    };
  }

  private findLargestOfficialShareDropWeek(orders: Order[]): string | null {
    const weekly = new Map<string, { official: number; total: number }>();
    for (const order of orders) {
      const week = this.getWeekStartLabel(order.checkin_date);
      const cur = weekly.get(week) ?? { official: 0, total: 0 };
      cur.total += 1;
      if (this.getChannelGroup(order.channel) === '官網') cur.official += 1;
      weekly.set(week, cur);
    }

    const weeks = [...weekly.keys()].sort();
    if (weeks.length < 2) return null;

    let maxDrop = 0;
    let dropWeek: string | null = null;
    for (let i = 1; i < weeks.length; i += 1) {
      const prev = weekly.get(weeks[i - 1])!;
      const curr = weekly.get(weeks[i])!;
      const prevShare = prev.total ? (prev.official / prev.total) * 100 : 0;
      const currShare = curr.total ? (curr.official / curr.total) * 100 : 0;
      const drop = prevShare - currShare;
      if (drop > maxDrop) {
        maxDrop = drop;
        dropWeek = weeks[i];
      }
    }

    return dropWeek ? this.formatIsoWeek(dropWeek) : null;
  }

  private getOfficialVsOtaPriceGap(orders: Order[]) {
    const officialPrices = orders
      .filter((o) => this.getChannelGroup(o.channel) === '官網')
      .map((o) => o.paid_price);
    const otaPrices = orders
      .filter((o) => this.getChannelGroup(o.channel) !== '官網')
      .map((o) => o.paid_price);

    const officialAvg = this.average(officialPrices);
    const otaAvg = this.average(otaPrices);

    if (!officialAvg || !otaAvg) {
      return { message: '資料不足，無法比較官網與 OTA 成交價' };
    }

    const gapPct = ((officialAvg - otaAvg) / officialAvg) * 100;
    if (gapPct > 0) {
      return { message: `OTA 平均成交價比官網低 ${gapPct.toFixed(1)}%。` };
    }
    if (gapPct < 0) {
      return { message: `OTA 平均成交價比官網高 ${Math.abs(gapPct).toFixed(1)}%。` };
    }
    return { message: 'OTA 與官網平均成交價相同。' };
  }

  private formatIsoWeek(weekStartDate: string): string {
    const date = new Date(`${weekStartDate}T12:00:00`);
    const target = new Date(date);
    target.setDate(target.getDate() + 3 - ((target.getDay() + 6) % 7));
    const week1 = new Date(target.getFullYear(), 0, 4);
    const weekNum =
      1 +
      Math.round(
        ((target.getTime() - week1.getTime()) / 86400000 -
          3 +
          ((week1.getDay() + 6) % 7)) /
          7,
      );
    return `${target.getFullYear()}-W${String(weekNum).padStart(2, '0')}`;
  }

  private getKpiPeriodComparison(orders: Order[], comparison: CoreComparisonConfig) {
    const periodAOrders = orders.filter((o) =>
      this.isPeriodA(this.getComparisonDate(o, comparison), comparison),
    );
    const periodBOrders = orders.filter((o) =>
      this.isPeriodB(this.getComparisonDate(o, comparison), comparison),
    );
    return {
      periodA: this.toKpiPeriodItem(comparison.periodALabel, periodAOrders),
      periodB: this.toKpiPeriodItem(comparison.periodBLabel, periodBOrders),
    };
  }

  private toKpiPeriodItem(label: string, rows: Order[]) {
    const totalBookings = rows.length;
    const totalRevenue = rows.reduce((sum, row) => sum + getOrderTotalRevenue(row), 0);
    const official = rows.filter((r) => this.getChannelGroup(r.channel) === '官網').length;
    return {
      label,
      totalBookings,
      totalRevenue,
      averageRoomRate: totalBookings ? totalRevenue / totalBookings : 0,
      otaShare: totalBookings ? ((totalBookings - official) / totalBookings) * 100 : 0,
      officialShare: totalBookings ? (official / totalBookings) * 100 : 0,
    };
  }

  private getSourceRange(orders: Order[]) {
    const hotels = [...new Set(orders.map((o) => o.hotel).filter(Boolean))].sort();
    const checkins = orders.map((o) => o.checkin_date).filter(Boolean).sort();
    const books = orders.map((o) => o.book_date).filter(Boolean).sort();
    return {
      hotels,
      checkinDateFrom: checkins[0] ?? '',
      checkinDateTo: checkins[checkins.length - 1] ?? '',
      bookDateFrom: books[0] ?? '',
      bookDateTo: books[books.length - 1] ?? '',
    };
  }

  private getComparisonDate(order: Order, comparison: CoreComparisonConfig): string {
    return comparison.dateBasis === 'book_date' ? order.book_date : order.checkin_date;
  }

  private isPeriodA(date: string, comparison: CoreComparisonConfig): boolean {
    return date >= comparison.periodAFrom && date <= comparison.periodATo;
  }

  private isPeriodB(date: string, comparison: CoreComparisonConfig): boolean {
    return date >= comparison.periodBFrom && date <= comparison.periodBTo;
  }

  private isInComparisonPeriods(date: string, comparison: CoreComparisonConfig): boolean {
    return this.isPeriodA(date, comparison) || this.isPeriodB(date, comparison);
  }
}

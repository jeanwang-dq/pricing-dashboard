import { CoreComparisonConfig } from './core-comparison-filter.model';

export interface CoreKpiMetrics {
  totalBookings: number;
  totalRevenue: number;
  averageRoomRate: number;
  otaShare: number;
  officialWebsiteShare: number;
  otaShareLift: number;
  officialWebsiteShareDrop: number;
  channelCompetitionIndex: number;
  normalizedDemandIndex: number;
  otaPressureIndex: number;
}

export interface BookingTrendPoint {
  label: string;
  totalBookings: number;
  channels: Record<string, number>;
  dayType: DayType;
}

export interface BookingTrendData {
  points: BookingTrendPoint[];
}

export interface ChannelDistributionItem {
  channel: string;
  bookings: number;
  share: number;
}

export interface ChannelDistributionData {
  items: ChannelDistributionItem[];
}

export interface RevenueDistributionItem {
  channel: string;
  revenue: number;
  share: number;
}

export interface RevenueDistributionData {
  items: RevenueDistributionItem[];
}

export interface SeasonalityItem {
  month: string;
  monthNumber: number;
  bookings: number;
  revenue: number;
  isPeakSeason: boolean;
}

export interface SeasonalityData {
  items: SeasonalityItem[];
}

export interface RoomTypeItem {
  roomType: string;
  bookings: number;
  revenue: number;
}

export interface RoomTypeAnalysisData {
  items: RoomTypeItem[];
}

export interface CoreDashboardAnalytics {
  sourceRange: SourceRange;
  comparison: CoreComparisonConfig;
  kpi: CoreKpiMetrics;
  kpiComparison: KpiPeriodComparison;
  insightSummary: InsightSummary;
  channelShiftComparison: ChannelShiftComparison;
  priceVsChannelShift: PriceVsChannelShiftData;
  changePointAnalysis: ChangePointAnalysis;
  bookingTrend: BookingTrendData;
  channelDistribution: ChannelDistributionData;
  revenueDistribution: RevenueDistributionData;
  seasonality: SeasonalityData;
  roomTypeAnalysis: RoomTypeAnalysisData;
  dayTypeBreakdown: DayTypeBreakdownData;
  channelMixShift: ChannelMixShiftData;
  baselineVsActual: BaselineVsActualData;
  demandAttribution: DemandAttribution;
}

export interface SourceRange {
  hotels: string[];
  checkinDateFrom: string;
  checkinDateTo: string;
  bookDateFrom: string;
  bookDateTo: string;
}

export type DayType = 'weekday' | 'weekend' | 'holiday' | 'long_holiday';

export interface DayTypeBreakdownItem {
  dayType: DayType;
  bookings: number;
  revenue: number;
  share: number;
}

export interface DayTypeBreakdownData {
  items: DayTypeBreakdownItem[];
}

export interface ChannelMixShiftItem {
  channel: string;
  weekdayShare: number;
  holidayShare: number;
  deltaShare: number;
}

export interface ChannelMixShiftData {
  items: ChannelMixShiftItem[];
}

export interface BaselineVsActualPoint {
  label: string;
  baseline: number;
  actual: number;
  normalizedIndex: number;
}

export interface BaselineVsActualData {
  points: BaselineVsActualPoint[];
}

export interface DemandAttribution {
  naturalDemand: number;
  channelDrivenShift: number;
}

export interface InsightCard {
  title: string;
  description: string;
}

export interface InsightSummary {
  insights: InsightCard[];
}

export interface PeriodChannelShare {
  channel: string;
  share: number;
}

export interface ChannelShareDelta {
  channel: string;
  delta: number;
}

export interface WaterfallStep {
  channel: string;
  value: number;
}

export interface ChannelShiftComparison {
  periodLabels: [string, string];
  periodA: PeriodChannelShare[];
  periodB: PeriodChannelShare[];
  deltas: ChannelShareDelta[];
  waterfall: WaterfallStep[];
}

export interface PriceShiftPoint {
  channel: string;
  priceDiff: number;
  shareGrowth: number;
}

export interface PriceVsChannelShiftData {
  points: PriceShiftPoint[];
}

export interface RollingSharePoint {
  label: string;
  officialShare: number;
  otaShare: number;
  officialCumulative: number;
  otaCumulative: number;
  dayType: DayType;
}

export interface ChangePointAnalysis {
  points: RollingSharePoint[];
}

export interface KpiPeriodItem {
  label: string;
  totalBookings: number;
  totalRevenue: number;
  averageRoomRate: number;
  otaShare: number;
  officialShare: number;
}

export interface KpiPeriodComparison {
  periodA: KpiPeriodItem;
  periodB: KpiPeriodItem;
}

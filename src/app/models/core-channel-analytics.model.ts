import { CoreComparisonDateBasis } from './core-comparison-filter.model';

export type TrendGranularity = 'day' | 'week' | 'month';
export type GoogleTrendsRange = '3m' | '6m' | '1y';

export interface GoogleTrendsSeries {
  name: string;
  values: (number | null)[];
}

export interface GoogleTrendsData {
  weeks: string[];
  series: GoogleTrendsSeries[];
}

export interface ChannelBlockFilters {
  dataFile: string;
  hotelName: string;
  dateBasis: CoreComparisonDateBasis;
  from: string;
  to: string;
  granularity: TrendGranularity;
}

export interface ChannelTrendSeries {
  channel: string;
  values: number[];
}

export interface ChannelTrendData {
  buckets: string[];
  series: ChannelTrendSeries[];
}

export interface ChannelShareItem {
  channel: string;
  count: number;
  share: number;
  cancelCount: number;
  cancelRate: number;
}

export type DaySegment = 'weekday' | 'holiday';

export interface RoomTypeAdrRow {
  roomType: string;
  officialAdr: number | null;
  otaAdr: number | null;
  gap: number | null;
  hasOfficialData: boolean;
  hasOtaData: boolean;
}

/** Full result emitted from one comparison block, enough for the diff table + cards. */
export interface ChannelBlockSummary {
  label: string;
  hotelName: string;
  dateBasisLabel: string;
  totalBookings: number;
  canceledBookings: number;
  actualRevenue: number;
  averageLeadDays: number;
  officialCount: number;
  officialShare: number;
  officialRevenue: number;
  officialRevenueShare: number;
  officialAvgPrice: number;
  otaCount: number;
  otaShare: number;
  otaRevenue: number;
  otaAvgPrice: number;
  expensiveDays: number;
  channelShares: ChannelShareItem[];
  roomTypeAdr: Record<DaySegment, RoomTypeAdrRow[]>;
  holidayOtaVsOfficialGapPct: number | null;
}

export interface PeriodDiffRow {
  metric: string;
  period1: string;
  period2: string;
  change: string;
  changeDirection: 'up' | 'down' | 'flat';
}

export interface ChannelGrowthItem {
  channel: string;
  deltaShare: number;
}

export interface ChannelRankingDiffItem {
  channel: string;
  period1Count: number;
  period1Share: number;
  period2Count: number;
  period2Share: number;
  deltaShare: number;
}

export interface PeriodDiffResult {
  rows: PeriodDiffRow[];
  channelRankingDiff: ChannelRankingDiffItem[];
  fastestGrowingChannels: ChannelGrowthItem[];
  insights: string[];
}

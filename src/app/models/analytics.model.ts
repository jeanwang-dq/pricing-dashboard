import { AnalysisRow } from './analysis-row.model';

export interface TopChannelMetric {
  channel: string;
  value: number;
}

export interface KpiMetrics {
  marketDistortion: number;
  averageHiddenDiscount: number;
  averageRevenueGap: number;
  officialWebsiteShare: number;
  otaShare: number;
  topMarketDistortionOta: TopChannelMetric;
  topLeakageOta: TopChannelMetric;
  topRevenueLossOta: TopChannelMetric;
}

export interface PriceFunnelStage {
  labelZh: string;
  labelEn: string;
  value: number;
  dropFromPrevious: number | null;
}

export interface PriceFunnelData {
  stages: PriceFunnelStage[];
}

export interface OtaRankingRow {
  rank: number;
  channel: string;
  leakage: number;
}

export interface OtaRankingData {
  rows: OtaRankingRow[];
}

export interface HeatmapCell {
  channel: string;
  week: string;
  weekIndex: number;
  channelIndex: number;
  avgLeakage: number;
}

export interface LeakageHeatmapData {
  channels: string[];
  weeks: string[];
  cells: HeatmapCell[];
}

export interface DashboardAnalytics {
  kpi: KpiMetrics;
  priceFunnel: PriceFunnelData;
  otaRanking: OtaRankingData;
  leakageHeatmap: LeakageHeatmapData;
  tableRows: AnalysisRow[];
}

export interface FeatureImportanceItem {
  key: string;
  label: string;
  importance: number;
}

export interface ConfusionMatrixData {
  labels: string[];
  matrix: number[][];
  maxValue: number;
}

export interface SimulatorCatalogEntry {
  checkinDate: string;
  roomType: string;
  officialPrice: number;
  hexaCount: number;
  defaultOtaPriceGap: number;
}

export type SimulatorEligibilityStatus =
  | 'disabled'
  | 'not_eligible'
  | 'eligible_low'
  | 'eligible_high';

export interface SimulatorEligibility {
  status: SimulatorEligibilityStatus;
  officialPrice: number | null;
  defaultOtaPriceGap: number | null;
  hexaCount: number;
  title: string;
  message: string;
}

export interface PricingFeatureCoverage {
  totalOrders: number;
  tierAOrders: number;
  tierACoveragePct: number;
  tierAKeys: number;
  hexaInTierA: number;
  otaInTierA: number;
  otaGapHexaMedian: number;
  otaGapOtaMedian: number;
}

export interface TierAValidationResult {
  passed: boolean;
  tierASize: number;
  scenarioDescription: string;
  oldModelHexaDeltaPct: number;
  newModelHexaDeltaPct: number;
  summary: string;
}

export interface AiChannelAnalyticsResult {
  isReady: boolean;
  accuracy: number;
  trainSize: number;
  testSize: number;
  sampleSize: number;
  channelCount: number;
  channels: string[];
  roomTypes: string[];
  simulatorCatalog: SimulatorCatalogEntry[];
  simulatorDefault: PricingScenarioInput;
  pricingFeatureCoverage: PricingFeatureCoverage;
  tierAValidation: TierAValidationResult | null;
  confusionMatrix: ConfusionMatrixData;
  featureImportance: FeatureImportanceItem[];
  insights: string[];
}

export interface PricingScenarioInput {
  checkinDate: string;
  officialPrice: number;
  otaPriceGap: number;
  leadTime: number;
  month: number;
  roomType: string;
  isHoliday: boolean;
  isLongHoliday: boolean;
  isWeekend: boolean;
}

export interface ChannelProbability {
  channel: string;
  probability: number;
}

export interface ScenarioComparisonRow {
  channel: string;
  current: number;
  next: number;
  change: number;
}

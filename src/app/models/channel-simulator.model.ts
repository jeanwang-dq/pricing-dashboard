export interface StrategySettings {
  selectedFromDate: Date;
  pushPriceAdjPct: number;
  targetLeadTimeDays: number;
  syncWindowHours: number;
}

export interface HeatmapSourceRow {
  channel: string;
  channelCode: string;
  checkinDate: string;
  snapshotDate: string | null;
  leadTimeDays: number;
  hoursSinceLastPush: number;
  pushPrice: number;
  marketPrice: number;
}

export interface ChannelMatrixCell {
  channel: string;
  date: string;
  channelCodeIndex: number;
  baselinePushPrice: number;
  baselineLeadTimeDays: number;
  baselineHoursSinceLastPush: number;
  originalPushPrice: number;
  originalMarketPrice: number;
  simulatedPushPrice: number;
  simulatedMarketPrice: number;
}

export interface ChannelMatrixRow {
  channel: string;
  cells: ChannelMatrixCell[];
}

export interface ChannelMatrixDataset {
  channels: string[];
  dates: string[];
  rows: ChannelMatrixRow[];
}

export interface ChannelSimulatorHotelOption {
  id: string;
  file: string;
  pushLogFile: string;
  label: string;
}

export interface PushLogRow {
  hotel: string;
  pushDate: string;
  checkinDate: string;
  roomType: string;
  ratePlan: string;
  channel: string;
  channelCode: string;
  pushPrice: number;
  source: string;
}

export interface PushIntentEvidenceRow {
  metric: string;
  value: string;
  note: string;
}

export interface PushIntentAnalysis {
  summaryLines: string[];
  evidenceRows: PushIntentEvidenceRow[];
}

export interface TwoPriceMatrixCell {
  channel: string;
  date: string;
  pushPrice: number;
  marketPrice: number;
}

export interface TwoPriceMatrixRow {
  channel: string;
  cells: TwoPriceMatrixCell[];
}

export interface TwoPriceMatrixDataset {
  observationDate: string;
  checkinFrom: string;
  checkinTo: string;
  channels: string[];
  dates: string[];
  rows: TwoPriceMatrixRow[];
}

export interface TwoPriceObservationPanel {
  id: number;
  observationDate: Date;
  pickerStartAt: Date;
  matrix: TwoPriceMatrixDataset | null;
}

export interface ChannelSimulatorInitResult {
  dataset: ChannelMatrixDataset;
  hotelLabel: string;
  trainSize: number;
  trainMse: number;
}

export interface ChannelSimulatorTrainingEvent {
  progress: number;
  stage: string;
  stageLabel: string;
  result?: ChannelSimulatorInitResult;
}

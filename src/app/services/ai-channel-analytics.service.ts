import { Injectable } from '@angular/core';

import { RandomForestClassifier } from '../ml/random-forest-classifier';

import {
  AiChannelAnalyticsResult,
  ChannelProbability,
  ConfusionMatrixData,
  FeatureImportanceItem,
  PricingFeatureCoverage,
  PricingScenarioInput,
  SimulatorCatalogEntry,
  SimulatorEligibility,
  TierAValidationResult,
} from '../models/ai-channel-analytics.model';
import { Order } from '../models/order.model';
import { HolidayService } from '../shared/services/holiday.service';

const OFFICIAL_CHANNEL = 'Hexa';
const PRICE_DROP = 200;

const FEATURE_DEFS = [
  { key: 'lead_time', label: '提前預訂天數' },
  { key: 'month', label: '月份' },
  { key: 'weekday', label: '星期幾 (Day of Week)' },
  { key: 'is_weekend', label: '週末' },
  { key: 'is_holiday', label: '國定假日' },
  { key: 'is_long_holiday', label: '連續假日' },
  { key: 'room_type', label: '房型' },
  { key: 'official_price', label: '官網參考價' },
  { key: 'ota_price_gap', label: 'OTA 價差' },
] as const;

const TRAIN_RATIO = 0.8;
const RANDOM_SEED = 42;

interface EnrichedOrder {
  order: Order;
  officialPrice: number;
  otaPriceGap: number;
  leadTime: number;
  month: number;
  weekday: number;
  isWeekend: number;
  isHoliday: number;
  isLongHoliday: number;
}

@Injectable({ providedIn: 'root' })
export class AiChannelAnalyticsService {
  private trainedModel:
    | {
        classifier: RandomForestClassifier;
        channels: string[];
        roomTypes: string[];
        roomTypeMap: Map<string, number>;
      }
    | null = null;
  private simulatorCatalog: SimulatorCatalogEntry[] = [];

  constructor(private readonly holidayService: HolidayService) {}

  getPlaceholder(): AiChannelAnalyticsResult {
    return {
      isReady: false,
      accuracy: 0,
      trainSize: 0,
      testSize: 0,
      sampleSize: 0,
      channelCount: 0,
      channels: [],
      roomTypes: [],
      simulatorCatalog: [],
      simulatorDefault: {
        checkinDate: '',
        officialPrice: 0,
        otaPriceGap: 0,
        leadTime: 0,
        month: 1,
        roomType: '',
        isHoliday: false,
        isLongHoliday: false,
        isWeekend: false,
      },
      pricingFeatureCoverage: {
        totalOrders: 0,
        tierAOrders: 0,
        tierACoveragePct: 0,
        tierAKeys: 0,
        hexaInTierA: 0,
        otaInTierA: 0,
        otaGapHexaMedian: 0,
        otaGapOtaMedian: 0,
      },
      tierAValidation: null,
      confusionMatrix: { labels: [], matrix: [], maxValue: 0 },
      featureImportance: [],
      insights: [],
    };
  }

  analyze(orders: Order[]): AiChannelAnalyticsResult {
    if (!orders.length) {
      return this.getPlaceholder();
    }

    this.simulatorCatalog = this.buildSimulatorCatalog(orders);
    const pricingFeatureCoverage = this.buildPricingFeatureCoverage(orders);
    const enriched = this.buildEnrichedOrders(orders);

    if (!enriched.length) {
      return {
        ...this.getPlaceholder(),
        sampleSize: orders.length,
        pricingFeatureCoverage,
        simulatorCatalog: this.simulatorCatalog,
      };
    }

    const roomTypeEncoder = this.buildLabelEncoder(enriched.map((row) => row.order.room_type));
    const channelEncoder = this.buildLabelEncoder(enriched.map((row) => row.order.channel));
    const rows = enriched.map((row) => this.toFeatureRow(row, roomTypeEncoder));
    const labels = enriched.map((row) => channelEncoder.get(row.order.channel)!);

    const splitIndex = Math.floor(rows.length * TRAIN_RATIO);
    const indices = this.shuffledIndices(rows.length, RANDOM_SEED);
    const trainIdx = indices.slice(0, splitIndex);
    const testIdx = indices.slice(splitIndex);

    const trainX = trainIdx.map((i) => rows[i]);
    const trainY = trainIdx.map((i) => labels[i]);
    const testX = testIdx.map((i) => rows[i]);
    const testY = testIdx.map((i) => labels[i]);

    const classifier = new RandomForestClassifier({
      seed: RANDOM_SEED,
      nEstimators: 100,
      maxFeatures: 0.8,
    });
    classifier.train(trainX, trainY);

    const predictions = classifier.predict(testX);
    const accuracy = this.computeAccuracy(predictions, testY);
    const confusionMatrix = this.buildConfusionMatrix(
      testY,
      predictions,
      channelEncoder.labels,
    );
    const featureImportance = this.computePermutationImportance(
      classifier,
      testX,
      testY,
    );
    const insights = this.generateInsights(featureImportance, pricingFeatureCoverage);
    const tierAValidation = this.validateTierAModel(enriched, roomTypeEncoder, channelEncoder);
    const simulatorDefault = this.getDefaultScenario(enriched);

    this.trainedModel = {
      classifier,
      channels: channelEncoder.labels,
      roomTypes: roomTypeEncoder.labels,
      roomTypeMap: roomTypeEncoder.map,
    };

    return {
      isReady: true,
      accuracy,
      trainSize: trainX.length,
      testSize: testX.length,
      sampleSize: orders.length,
      channelCount: channelEncoder.labels.length,
      channels: channelEncoder.labels,
      roomTypes: roomTypeEncoder.labels,
      simulatorCatalog: this.simulatorCatalog,
      simulatorDefault,
      pricingFeatureCoverage,
      tierAValidation,
      confusionMatrix,
      featureImportance,
      insights,
    };
  }

  getSimulatorCatalog(): SimulatorCatalogEntry[] {
    return this.simulatorCatalog;
  }

  getEligibleRoomTypes(): string[] {
    return [...new Set(this.simulatorCatalog.map((entry) => entry.roomType))].sort();
  }

  getEligibleDatesForRoom(roomType: string): string[] {
    return this.simulatorCatalog
      .filter((entry) => entry.roomType === roomType)
      .map((entry) => entry.checkinDate)
      .sort();
  }

  getEligibility(checkinDate: string, roomType: string): SimulatorEligibility {
    if (!checkinDate || !roomType) {
      return {
        status: 'disabled',
        officialPrice: null,
        defaultOtaPriceGap: null,
        hexaCount: 0,
        title: 'Simulation Unavailable 暫不可模擬',
        message: '請先選擇入住日與房型。',
      };
    }

    const entry = this.simulatorCatalog.find(
      (item) => item.checkinDate === checkinDate && item.roomType === roomType,
    );
    if (!entry) {
      return {
        status: 'not_eligible',
        officialPrice: null,
        defaultOtaPriceGap: null,
        hexaCount: 0,
        title: 'Simulation Unavailable 暫不建議模擬',
        message:
          '此入住日與房型缺乏官網（Hexa）參考價，無法可靠估算調整官網參考價後的通路分布。請改用其他日期或房型。',
      };
    }

    if (entry.hexaCount >= 2) {
      return {
        status: 'eligible_high',
        officialPrice: entry.officialPrice,
        defaultOtaPriceGap: entry.defaultOtaPriceGap,
        hexaCount: entry.hexaCount,
        title: 'Simulation Available 可進行模擬',
        message: `此入住日與房型有官網參考價，基準價為 NT$${entry.officialPrice.toLocaleString()}（來源：${entry.hexaCount} 筆官網訂單中位數）；預設 OTA 價差 NT$${entry.defaultOtaPriceGap.toLocaleString()}。`,
      };
    }

    return {
      status: 'eligible_low',
      officialPrice: entry.officialPrice,
      defaultOtaPriceGap: entry.defaultOtaPriceGap,
      hexaCount: entry.hexaCount,
      title: 'Limited Simulation 低樣本模擬',
      message: `此組合僅有 ${entry.hexaCount} 筆官網訂單，基準價 NT$${entry.officialPrice.toLocaleString()}，預設 OTA 價差 NT$${entry.defaultOtaPriceGap.toLocaleString()}，結果僅供參考。`,
    };
  }

  applyDateContext(scenario: PricingScenarioInput): PricingScenarioInput {
    if (!scenario.checkinDate) {
      return scenario;
    }

    const checkin = new Date(`${scenario.checkinDate}T12:00:00`);
    const dayType = this.holidayService.getDayType(scenario.checkinDate);
    return {
      ...scenario,
      month: checkin.getMonth() + 1,
      isWeekend: dayType === 'weekend',
      isHoliday: dayType === 'holiday',
      isLongHoliday: dayType === 'long_holiday',
    };
  }

  predictScenario(scenario: PricingScenarioInput): ChannelProbability[] {
    if (!this.trainedModel) {
      return [];
    }
    const eligibility = this.getEligibility(scenario.checkinDate, scenario.roomType);
    if (eligibility.status === 'disabled' || eligibility.status === 'not_eligible') {
      return [];
    }

    const vector = this.toScenarioVector(scenario, this.trainedModel.roomTypeMap);
    const probabilities = this.trainedModel.classifier.predictProba(
      [vector],
      this.trainedModel.channels.length,
    )[0];
    return this.trainedModel.channels
      .map((channel, index) => ({
        channel,
        probability: probabilities[index] ?? 0,
      }))
      .sort((a, b) => b.probability - a.probability);
  }

  private buildEnrichedOrders(orders: Order[]): EnrichedOrder[] {
    const catalogMap = new Map(
      this.simulatorCatalog.map((entry) => [`${entry.checkinDate}|${entry.roomType}`, entry]),
    );

    return orders
      .map((order) => {
        const entry = catalogMap.get(`${order.checkin_date}|${order.room_type}`);
        if (!entry) {
          return null;
        }

        const checkin = new Date(`${order.checkin_date}T12:00:00`);
        const book = new Date(`${order.book_date}T12:00:00`);
        const dayType = this.holidayService.getDayType(order.checkin_date);

        return {
          order,
          officialPrice: entry.officialPrice,
          otaPriceGap: order.paid_price - entry.officialPrice,
          leadTime: Math.max(
            0,
            Math.round((checkin.getTime() - book.getTime()) / 86_400_000),
          ),
          month: checkin.getMonth() + 1,
          weekday: checkin.getDay(),
          isWeekend: dayType === 'weekend' ? 1 : 0,
          isHoliday: dayType === 'holiday' ? 1 : 0,
          isLongHoliday: dayType === 'long_holiday' ? 1 : 0,
        };
      })
      .filter((row): row is EnrichedOrder => row != null);
  }

  private buildPricingFeatureCoverage(orders: Order[]): PricingFeatureCoverage {
    const enriched = this.buildEnrichedOrders(orders);
    const hexaGaps = enriched
      .filter((row) => row.order.channel === OFFICIAL_CHANNEL)
      .map((row) => row.otaPriceGap)
      .sort((a, b) => a - b);
    const otaGaps = enriched
      .filter((row) => row.order.channel !== OFFICIAL_CHANNEL)
      .map((row) => row.otaPriceGap)
      .sort((a, b) => a - b);

    return {
      totalOrders: orders.length,
      tierAOrders: enriched.length,
      tierACoveragePct: orders.length ? enriched.length / orders.length : 0,
      tierAKeys: this.simulatorCatalog.length,
      hexaInTierA: enriched.filter((row) => row.order.channel === OFFICIAL_CHANNEL).length,
      otaInTierA: enriched.filter((row) => row.order.channel !== OFFICIAL_CHANNEL).length,
      otaGapHexaMedian: this.median(hexaGaps) ?? 0,
      otaGapOtaMedian: this.median(otaGaps) ?? 0,
    };
  }

  private validateTierAModel(
    enriched: EnrichedOrder[],
    roomTypeEncoder: { get: (value: string) => number | undefined; map: Map<string, number> },
    channelEncoder: { labels: string[] },
  ): TierAValidationResult {
    const channels = channelEncoder.labels;
    const hexaIdx = channels.indexOf(OFFICIAL_CHANNEL);
    if (hexaIdx < 0 || enriched.length < 20) {
      return {
        passed: false,
        tierASize: enriched.length,
        scenarioDescription: '資料不足，無法執行驗證。',
        oldModelHexaDeltaPct: 0,
        newModelHexaDeltaPct: 0,
        summary: 'Tier A 樣本不足，暫不更新模型語意。',
      };
    }

    const labels = enriched.map((row) => channels.indexOf(row.order.channel));
    const indices = this.shuffledIndices(enriched.length, RANDOM_SEED);
    const trainIdx = indices.slice(0, Math.floor(enriched.length * TRAIN_RATIO));

    const trainOldX = trainIdx.map((i) => this.toLegacyFeatureRow(enriched[i], roomTypeEncoder));
    const trainNewX = trainIdx.map((i) => this.toFeatureRow(enriched[i], roomTypeEncoder));
    const trainY = trainIdx.map((i) => labels[i]);

    const oldClassifier = new RandomForestClassifier({
      seed: RANDOM_SEED,
      nEstimators: 100,
      maxFeatures: 0.8,
    });
    const newClassifier = new RandomForestClassifier({
      seed: RANDOM_SEED,
      nEstimators: 100,
      maxFeatures: 0.8,
    });
    oldClassifier.train(trainOldX, trainY);
    newClassifier.train(trainNewX, trainY);

    const reference =
      this.simulatorCatalog.find(
        (entry) => entry.hexaCount >= 2 && entry.roomType.includes('純捷雙人客房 HD'),
      ) ?? this.simulatorCatalog.find((entry) => entry.hexaCount >= 2) ?? this.simulatorCatalog[0];

    if (!reference) {
      return {
        passed: false,
        tierASize: enriched.length,
        scenarioDescription: '無可用參考情境。',
        oldModelHexaDeltaPct: 0,
        newModelHexaDeltaPct: 0,
        summary: '找不到可模擬的 date+room 組合。',
      };
    }

    const sample = enriched.find(
      (row) =>
        row.order.room_type === reference.roomType &&
        row.officialPrice === reference.officialPrice,
    );
    if (!sample) {
      return {
        passed: false,
        tierASize: enriched.length,
        scenarioDescription: '無可用參考情境。',
        oldModelHexaDeltaPct: 0,
        newModelHexaDeltaPct: 0,
        summary: '找不到對應訓練樣本作為驗證基準。',
      };
    }

    const checkin = new Date(`${reference.checkinDate}T12:00:00`);
    const weekday = checkin.getDay();
    const scenarioGap = 0;
    const baseOfficial = reference.officialPrice;
    const droppedOfficial = baseOfficial - PRICE_DROP;
    const commonScenario = this.applyDateContext({
      checkinDate: reference.checkinDate,
      officialPrice: baseOfficial,
      otaPriceGap: scenarioGap,
      leadTime: sample.leadTime,
      month: checkin.getMonth() + 1,
      roomType: reference.roomType,
      isHoliday: false,
      isLongHoliday: false,
      isWeekend: [0, 6].includes(weekday),
    });

    const oldBase = this.toLegacyScenarioVector(commonScenario, roomTypeEncoder.map);
    const oldDrop = this.toLegacyScenarioVector(
      { ...commonScenario, officialPrice: droppedOfficial },
      roomTypeEncoder.map,
    );
    const newBase = this.toScenarioVector(commonScenario, roomTypeEncoder.map);
    const newDrop = this.toScenarioVector(
      { ...commonScenario, officialPrice: droppedOfficial },
      roomTypeEncoder.map,
    );

    const oldDelta =
      this.hexaProbability(oldClassifier, channels, oldDrop, hexaIdx) -
      this.hexaProbability(oldClassifier, channels, oldBase, hexaIdx);
    const newDelta =
      this.hexaProbability(newClassifier, channels, newDrop, hexaIdx) -
      this.hexaProbability(newClassifier, channels, newBase, hexaIdx);

    const oldModelHexaDeltaPct = oldDelta * 100;
    const newModelHexaDeltaPct = newDelta * 100;
    const passed =
      newModelHexaDeltaPct > oldModelHexaDeltaPct &&
      Math.abs(newModelHexaDeltaPct) < Math.abs(oldModelHexaDeltaPct) * 0.2;

    const scenarioDescription = `官網參考價 NT$${baseOfficial.toLocaleString()} → NT$${droppedOfficial.toLocaleString()}，OTA 價差固定 ${scenarioGap} 元（${reference.checkinDate}、${reference.roomType}）`;

    return {
      passed,
      tierASize: enriched.length,
      scenarioDescription,
      oldModelHexaDeltaPct,
      newModelHexaDeltaPct,
      summary: passed
        ? `新模型在「官網降價、價差固定」情境下，Hexa 機率變化 ${newModelHexaDeltaPct >= 0 ? '+' : ''}${newModelHexaDeltaPct.toFixed(1)}%，優於舊成交價模型（${oldModelHexaDeltaPct.toFixed(1)}%）。`
        : `新模型尚未明顯優於舊成交價模型（新 ${newModelHexaDeltaPct.toFixed(1)}% vs 舊 ${oldModelHexaDeltaPct.toFixed(1)}%）。`,
    };
  }

  private hexaProbability(
    classifier: RandomForestClassifier,
    channels: string[],
    vector: number[],
    hexaIdx: number,
  ): number {
    if (hexaIdx < 0) return 0;
    return classifier.predictProba([vector], channels.length)[0][hexaIdx] ?? 0;
  }

  private toFeatureRow(
    row: EnrichedOrder,
    roomTypeEncoder: { get: (value: string) => number | undefined },
  ): number[] {
    return [
      row.leadTime,
      row.month,
      row.weekday,
      row.isWeekend,
      row.isHoliday,
      row.isLongHoliday,
      roomTypeEncoder.get(row.order.room_type) ?? 0,
      row.officialPrice,
      row.otaPriceGap,
    ];
  }

  private toLegacyFeatureRow(
    row: EnrichedOrder,
    roomTypeEncoder: { get: (value: string) => number | undefined },
  ): number[] {
    return [
      row.leadTime,
      row.month,
      row.weekday,
      row.isWeekend,
      row.isHoliday,
      row.isLongHoliday,
      roomTypeEncoder.get(row.order.room_type) ?? 0,
      row.order.paid_price,
    ];
  }

  private buildLabelEncoder(values: string[]) {
    const labels = [...new Set(values)].sort();
    const map = new Map(labels.map((label, index) => [label, index]));
    return { labels, map, get: (value: string) => map.get(value) };
  }

  private toScenarioVector(
    scenario: PricingScenarioInput,
    roomTypeEncoder: Map<string, number>,
  ): number[] {
    const checkin = scenario.checkinDate
      ? new Date(`${scenario.checkinDate}T12:00:00`)
      : null;
    const weekday = checkin ? checkin.getDay() : scenario.isWeekend ? 6 : 3;
    return [
      scenario.leadTime,
      scenario.month,
      weekday,
      scenario.isWeekend ? 1 : 0,
      scenario.isHoliday ? 1 : 0,
      scenario.isLongHoliday ? 1 : 0,
      roomTypeEncoder.get(scenario.roomType) ?? 0,
      scenario.officialPrice,
      scenario.otaPriceGap,
    ];
  }

  private toLegacyScenarioVector(
    scenario: PricingScenarioInput,
    roomTypeEncoder: Map<string, number>,
  ): number[] {
    const checkin = scenario.checkinDate
      ? new Date(`${scenario.checkinDate}T12:00:00`)
      : null;
    const weekday = checkin ? checkin.getDay() : scenario.isWeekend ? 6 : 3;
    return [
      scenario.leadTime,
      scenario.month,
      weekday,
      scenario.isWeekend ? 1 : 0,
      scenario.isHoliday ? 1 : 0,
      scenario.isLongHoliday ? 1 : 0,
      roomTypeEncoder.get(scenario.roomType) ?? 0,
      scenario.officialPrice,
    ];
  }

  private buildSimulatorCatalog(orders: Order[]): SimulatorCatalogEntry[] {
    const buckets = new Map<string, number[]>();
    for (const order of orders.filter((row) => row.channel === OFFICIAL_CHANNEL)) {
      const key = `${order.checkin_date}|${order.room_type}`;
      const prices = buckets.get(key) ?? [];
      prices.push(order.paid_price);
      buckets.set(key, prices);
    }

    return [...buckets.entries()]
      .map(([key, prices]) => {
        const [checkinDate, roomType] = key.split('|');
        const officialPrice = this.median(prices) ?? 0;
        const otaGaps = orders
          .filter(
            (row) =>
              row.checkin_date === checkinDate &&
              row.room_type === roomType &&
              row.channel !== OFFICIAL_CHANNEL,
          )
          .map((row) => row.paid_price - officialPrice);
        return {
          checkinDate,
          roomType,
          officialPrice,
          hexaCount: prices.length,
          defaultOtaPriceGap: this.median(otaGaps) ?? -100,
        };
      })
      .sort((a, b) => {
        if (b.hexaCount !== a.hexaCount) return b.hexaCount - a.hexaCount;
        return a.checkinDate.localeCompare(b.checkinDate);
      });
  }

  private getDefaultScenario(enriched: EnrichedOrder[]): PricingScenarioInput {
    const leadTimes = enriched.map((row) => row.leadTime).sort((a, b) => a - b);
    const medianLeadTime = leadTimes[Math.floor(leadTimes.length / 2)] ?? 7;

    const preferred =
      this.simulatorCatalog.find(
        (entry) => entry.hexaCount >= 2 && entry.roomType.includes('純捷雙人客房 HD'),
      ) ??
      this.simulatorCatalog.find((entry) => entry.hexaCount >= 2) ??
      this.simulatorCatalog[0];

    if (!preferred) {
      return {
        checkinDate: '',
        officialPrice: 0,
        otaPriceGap: 0,
        leadTime: medianLeadTime,
        month: 1,
        roomType: '',
        isHoliday: false,
        isLongHoliday: false,
        isWeekend: false,
      };
    }

    return this.applyDateContext({
      checkinDate: preferred.checkinDate,
      officialPrice: preferred.officialPrice,
      otaPriceGap: preferred.defaultOtaPriceGap,
      leadTime: medianLeadTime,
      month: 1,
      roomType: preferred.roomType,
      isHoliday: false,
      isLongHoliday: false,
      isWeekend: false,
    });
  }

  private median(values: number[]): number | null {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  }

  private shuffledIndices(length: number, seed: number): number[] {
    const indices = Array.from({ length }, (_, i) => i);
    let state = seed;
    const random = () => {
      state = (state * 16_807 + 0) % 2_147_483_647;
      return (state - 1) / 2_147_483_646;
    };
    for (let i = length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    return indices;
  }

  private computeAccuracy(predictions: number[], actual: number[]): number {
    if (!actual.length) return 0;
    const correct = predictions.filter((pred, i) => pred === actual[i]).length;
    return correct / actual.length;
  }

  private buildConfusionMatrix(
    actual: number[],
    predicted: number[],
    labels: string[],
  ): ConfusionMatrixData {
    const size = labels.length;
    const matrix = Array.from({ length: size }, () => Array(size).fill(0));
    let maxValue = 0;

    for (let i = 0; i < actual.length; i += 1) {
      const row = actual[i];
      const col = predicted[i];
      if (row >= 0 && row < size && col >= 0 && col < size) {
        matrix[row][col] += 1;
        maxValue = Math.max(maxValue, matrix[row][col]);
      }
    }

    return { labels, matrix, maxValue };
  }

  private computePermutationImportance(
    classifier: RandomForestClassifier,
    testX: number[][],
    testY: number[],
  ): FeatureImportanceItem[] {
    const baseline = this.computeAccuracy(classifier.predict(testX), testY);
    const drops = FEATURE_DEFS.map((_, col) => {
      const shuffled = testX.map((row) => [...row]);
      const column = shuffled.map((row) => row[col]);
      this.shuffleInPlace(column, RANDOM_SEED + col + 1);
      for (let i = 0; i < shuffled.length; i += 1) {
        shuffled[i][col] = column[i];
      }
      const acc = this.computeAccuracy(classifier.predict(shuffled), testY);
      return Math.max(0, baseline - acc);
    });

    const total = drops.reduce((sum, value) => sum + value, 0) || 1;
    return FEATURE_DEFS.map((feature, index) => ({
      key: feature.key,
      label: feature.label,
      importance: (drops[index] / total) * 100,
    })).sort((a, b) => b.importance - a.importance);
  }

  private shuffleInPlace(values: number[], seed: number): void {
    let state = seed;
    const random = () => {
      state = (state * 16_807 + 0) % 2_147_483_647;
      return (state - 1) / 2_147_483_646;
    };
    for (let i = values.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [values[i], values[j]] = [values[j], values[i]];
    }
  }

  private generateInsights(
    importance: FeatureImportanceItem[],
    coverage: PricingFeatureCoverage,
  ): string[] {
    if (!importance.length) {
      return ['資料不足，無法產生洞察。'];
    }

    const insights: string[] = [];
    const top = importance[0];
    insights.push(`「${top.label}」是影響通路選擇的最重要因素（重要性 ${top.importance.toFixed(0)}%）。`);

    const gap = importance.find((item) => item.key === 'ota_price_gap');
    const official = importance.find((item) => item.key === 'official_price');
    if (gap && official) {
      insights.push(
        gap.importance > official.importance
          ? 'OTA 價差對通路選擇的影響高於官網參考價水準。'
          : '官網參考價水準對通路選擇的影響高於 OTA 價差。',
      );
    }

    insights.push(
      `模型訓練採 Tier A 高品質資料（${coverage.tierAOrders} / ${coverage.totalOrders} 筆，${(coverage.tierACoveragePct * 100).toFixed(1)}%），官網單價差中位數 ${coverage.otaGapHexaMedian} 元、OTA 單 ${coverage.otaGapOtaMedian} 元。`,
    );

    const leadTime = importance.find((item) => item.key === 'lead_time');
    const leadTimeRank = importance.findIndex((item) => item.key === 'lead_time');
    if (leadTime && leadTimeRank < 3) {
      insights.push('提前預訂天數顯著影響 OTA 使用率。');
    }

    const holidayTotal = importance
      .filter((item) => item.key === 'is_holiday' || item.key === 'is_long_holiday')
      .reduce((sum, item) => sum + item.importance, 0);
    if (holidayTotal >= 15) {
      insights.push(`假日因素整體對通路選擇有顯著影響（合計 ${holidayTotal.toFixed(0)}%）。`);
    }

    return insights;
  }
}

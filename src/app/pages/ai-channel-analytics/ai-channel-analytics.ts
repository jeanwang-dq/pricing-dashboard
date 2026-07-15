import { DecimalPipe, isPlatformBrowser } from '@angular/common';
import { afterNextRender, Component, inject, PLATFORM_ID, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { EChartsOption } from 'echarts';
import { NgxEchartsDirective } from 'ngx-echarts';
import { catchError, combineLatest, EMPTY, map, switchMap } from 'rxjs';

import { AiConfusionMatrix } from '../../components/ai-confusion-matrix/ai-confusion-matrix';
import { AiFeatureImportance } from '../../components/ai-feature-importance/ai-feature-importance';
import {
  AiChannelAnalyticsResult,
  ChannelProbability,
  PricingScenarioInput,
  ScenarioComparisonRow,
  SimulatorEligibility,
} from '../../models/ai-channel-analytics.model';
import { AiChannelAnalyticsService } from '../../services/ai-channel-analytics.service';
import { OrdersDataService } from '../../services/orders-data.service';
import { HolidayService } from '../../shared/services/holiday.service';

@Component({
  selector: 'app-ai-channel-analytics',
  imports: [
    DecimalPipe,
    MatCardModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    RouterLink,
    NgxEchartsDirective,
    AiConfusionMatrix,
    AiFeatureImportance,
  ],
  templateUrl: './ai-channel-analytics.html',
  styleUrl: './ai-channel-analytics.scss',
})
export class AiChannelAnalyticsComponent {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly ordersDataService = inject(OrdersDataService);
  private readonly holidayService = inject(HolidayService);
  private readonly aiChannelAnalyticsService = inject(AiChannelAnalyticsService);

  readonly analytics = signal<AiChannelAnalyticsResult | null>(null);
  readonly isLoading = signal(isPlatformBrowser(this.platformId));
  readonly loadError = signal<string | null>(null);

  currentScenario: PricingScenarioInput | null = null;
  nextScenario: PricingScenarioInput | null = null;
  eligibleRoomTypes: string[] = [];
  eligibleDates: string[] = [];
  eligibility: SimulatorEligibility | null = null;
  currentProbabilities: ChannelProbability[] = [];
  nextProbabilities: ChannelProbability[] = [];
  comparisonRows: ScenarioComparisonRow[] = [];
  predictionSummary: string[] = [];
  comparisonInsight: string[] = [];
  probabilityBarOptions: EChartsOption = {};
  probabilityDonutOptions: EChartsOption = {};
  hasPredictionResult = false;
  hasComparisonResult = false;

  constructor() {
    afterNextRender(() => {
      combineLatest([
        this.ordersDataService.getDatasetCatalog(),
        this.holidayService.loadHolidays(),
      ])
        .pipe(
          switchMap(([catalog]) =>
            this.ordersDataService.getOrders(catalog[0]?.dataFile ?? '').pipe(
              map((orders) => this.aiChannelAnalyticsService.analyze(orders)),
            ),
          ),
          catchError((error: unknown) => {
            const message =
              error instanceof Error ? error.message : '無法載入訂單資料';
            this.loadError.set(
              `無法載入訂單資料（${message}）。請確認 assets/mock/core_analytics 目錄存在，並重新整理頁面。`,
            );
            this.isLoading.set(false);
            return EMPTY;
          }),
        )
        .subscribe((result) => {
          this.analytics.set(result);
          this.isLoading.set(false);
          if (result.isReady && !this.currentScenario) {
            this.initializeSimulator(result);
          }
        });
    });
  }

  get canRunPrediction(): boolean {
    return (
      this.eligibility?.status === 'eligible_high' || this.eligibility?.status === 'eligible_low'
    );
  }

  get canRunComparison(): boolean {
    return this.canRunPrediction && this.currentScenario != null && this.nextScenario != null;
  }

  get checkinDayTypeTags(): { label: string; type: string }[] {
    if (!this.currentScenario?.checkinDate) {
      return [];
    }

    if (this.currentScenario.isLongHoliday) {
      return [{ label: '連續假日', type: 'long_holiday' }];
    }
    if (this.currentScenario.isHoliday) {
      return [{ label: '國定假日', type: 'holiday' }];
    }
    if (this.currentScenario.isWeekend) {
      return [{ label: '週末', type: 'weekend' }];
    }
    return [{ label: '平日', type: 'weekday' }];
  }

  onRoomTypeChange(roomType: string): void {
    if (!this.currentScenario) return;
    this.currentScenario.roomType = roomType;
    this.eligibleDates = this.aiChannelAnalyticsService.getEligibleDatesForRoom(roomType);
    if (!this.eligibleDates.includes(this.currentScenario.checkinDate)) {
      this.currentScenario.checkinDate = this.eligibleDates[0] ?? '';
    }
    this.refreshScenarioContext();
  }

  onCheckinDateChange(checkinDate: string): void {
    if (!this.currentScenario) return;
    this.currentScenario.checkinDate = checkinDate;
    this.refreshScenarioContext();
  }

  onCurrentOfficialPriceChange(value: number): void {
    if (!this.currentScenario) return;
    this.currentScenario.officialPrice = value;
  }

  onCurrentOtaPriceGapChange(value: number): void {
    if (!this.currentScenario) return;
    this.currentScenario.otaPriceGap = value;
  }

  onNextOfficialPriceChange(value: number): void {
    if (!this.nextScenario) return;
    this.nextScenario.officialPrice = value;
  }

  onNextOtaPriceGapChange(value: number): void {
    if (!this.nextScenario) return;
    this.nextScenario.otaPriceGap = value;
  }

  onNextLeadTimeChange(value: number): void {
    if (!this.nextScenario) return;
    this.nextScenario.leadTime = value;
  }

  resetComparisonScenario(): void {
    if (!this.currentScenario) return;

    this.nextScenario = {
      ...this.currentScenario,
      leadTime: this.currentScenario.leadTime,
      officialPrice: this.currentScenario.officialPrice,
      otaPriceGap: this.currentScenario.otaPriceGap,
    };
    this.hasComparisonResult = false;
    this.comparisonRows = [];
    this.comparisonInsight = [];
  }

  runPrediction(): void {
    if (!this.currentScenario || !this.canRunPrediction) return;
    this.currentProbabilities = this.aiChannelAnalyticsService.predictScenario(this.currentScenario);
    this.predictionSummary = this.buildPredictionSummary(this.currentScenario, this.currentProbabilities);
    this.hasPredictionResult = true;
    this.updateProbabilityCharts();
  }

  runComparison(): void {
    if (!this.currentScenario || !this.nextScenario || !this.canRunComparison) return;
    this.syncComparisonScenario(false);
    this.currentProbabilities = this.aiChannelAnalyticsService.predictScenario(this.currentScenario);
    this.nextProbabilities = this.aiChannelAnalyticsService.predictScenario(this.nextScenario);
    this.comparisonRows = [...this.currentProbabilities]
      .map((current) => {
        const next =
          this.nextProbabilities.find((item) => item.channel === current.channel)?.probability ?? 0;
        return {
          channel: current.channel,
          current: current.probability,
          next,
          change: next - current.probability,
        };
      })
      .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
    this.comparisonInsight = this.buildComparisonInsight(
      this.currentScenario,
      this.nextScenario,
      this.comparisonRows,
    );
    this.hasComparisonResult = true;
    this.updateProbabilityCharts();
  }

  private initializeSimulator(result: AiChannelAnalyticsResult): void {
    this.eligibleRoomTypes = this.aiChannelAnalyticsService.getEligibleRoomTypes();
    this.currentScenario = { ...result.simulatorDefault };
    this.eligibleDates = this.aiChannelAnalyticsService.getEligibleDatesForRoom(
      this.currentScenario.roomType,
    );
    this.refreshScenarioContext(false);
    this.runPrediction();
  }

  private refreshScenarioContext(resetNextPrice = true): void {
    if (!this.currentScenario) return;

    this.currentScenario = this.aiChannelAnalyticsService.applyDateContext(this.currentScenario);
    this.eligibility = this.aiChannelAnalyticsService.getEligibility(
      this.currentScenario.checkinDate,
      this.currentScenario.roomType,
    );

    if (this.eligibility.officialPrice != null) {
      this.currentScenario.officialPrice = this.eligibility.officialPrice;
    }
    if (this.eligibility.defaultOtaPriceGap != null) {
      this.currentScenario.otaPriceGap = this.eligibility.defaultOtaPriceGap;
    }

    this.syncComparisonScenario(resetNextPrice);
    this.hasPredictionResult = false;
    this.hasComparisonResult = false;
    this.comparisonRows = [];
    this.comparisonInsight = [];
  }

  private syncComparisonScenario(resetNext = true): void {
    if (!this.currentScenario) return;

    const nextOfficialPrice = resetNext
      ? Math.round(this.currentScenario.officialPrice * 0.9)
      : (this.nextScenario?.officialPrice ?? Math.round(this.currentScenario.officialPrice * 0.9));

    const nextOtaPriceGap = resetNext
      ? this.currentScenario.otaPriceGap - 50
      : (this.nextScenario?.otaPriceGap ?? this.currentScenario.otaPriceGap - 50);

    const nextLeadTime = resetNext
      ? this.currentScenario.leadTime + 7
      : (this.nextScenario?.leadTime ?? this.currentScenario.leadTime + 7);

    this.nextScenario = {
      ...this.currentScenario,
      officialPrice: nextOfficialPrice,
      otaPriceGap: nextOtaPriceGap,
      leadTime: nextLeadTime,
    };
  }

  private updateProbabilityCharts(): void {
    this.probabilityBarOptions = {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      grid: { left: 110, right: 40, top: 10, bottom: 20 },
      xAxis: { type: 'value', max: 100, axisLabel: { formatter: '{value}%' } },
      yAxis: {
        type: 'category',
        data: [...this.currentProbabilities].reverse().map((item) => item.channel),
      },
      series: [
        {
          type: 'bar',
          data: [...this.currentProbabilities]
            .reverse()
            .map((item) => Number((item.probability * 100).toFixed(1))),
          itemStyle: { color: '#4a6fa5' },
          label: { show: true, position: 'right', formatter: '{c}%' },
        },
      ],
    };

    this.probabilityDonutOptions = {
      tooltip: { trigger: 'item', formatter: '{b}: {d}%' },
      legend: { orient: 'vertical', right: 0, top: 'middle' },
      series: [
        {
          type: 'pie',
          radius: ['45%', '70%'],
          center: ['35%', '50%'],
          data: this.currentProbabilities.map((item) => ({
            name: item.channel,
            value: Number((item.probability * 100).toFixed(2)),
          })),
          label: { formatter: '{b}\n{d}%' },
        },
      ],
    };
  }

  private buildPredictionSummary(
    scenario: PricingScenarioInput,
    probabilities: ChannelProbability[],
  ): string[] {
    if (!probabilities.length) return ['資料不足，無法執行預測。'];
    const top = probabilities[0];
    const otaShare = probabilities
      .filter((item) => item.channel !== 'Hexa')
      .reduce((sum, item) => sum + item.probability, 0);
    const official = probabilities.find((item) => item.channel === 'Hexa')?.probability ?? 0;
    const summary = [
      `在 ${scenario.checkinDate}、${scenario.roomType}、官網參考價 NT$${scenario.officialPrice.toLocaleString()}、OTA 價差 ${scenario.otaPriceGap.toLocaleString()} 元的條件下，${top.channel} 預測機率最高（${(top.probability * 100).toFixed(1)}%）。`,
      otaShare >= 0.6 ? 'OTA 通路在此情境下占優勢。' : '官網與 OTA 在此情境下較為均衡。',
      official < 0.2 ? '官網（Hexa）預測占比較低。' : '官網（Hexa）仍具一定承接能力。',
    ];
    if (scenario.isHoliday || scenario.isLongHoliday || scenario.isWeekend) {
      summary.push('假日/週末條件可能是影響通路分布的關鍵因子。');
    }
    if (scenario.leadTime >= 20) {
      summary.push('較長的提前預訂天數對通路選擇有放大效果。');
    }
    return summary;
  }

  private buildComparisonInsight(
    current: PricingScenarioInput,
    next: PricingScenarioInput,
    rows: ScenarioComparisonRow[],
  ): string[] {
    const changes: string[] = [];
    if (current.officialPrice !== next.officialPrice) {
      changes.push(
        `官網參考價由 NT$${current.officialPrice.toLocaleString()} 調整至 NT$${next.officialPrice.toLocaleString()}`,
      );
    }
    if (current.otaPriceGap !== next.otaPriceGap) {
      changes.push(
        `OTA 價差由 ${current.otaPriceGap.toLocaleString()} 元調整至 ${next.otaPriceGap.toLocaleString()} 元`,
      );
    }
    if (current.leadTime !== next.leadTime) {
      changes.push(`提前預訂天數由 ${current.leadTime} 天調整至 ${next.leadTime} 天`);
    }

    const insights = [
      changes.length
        ? `在 ${current.checkinDate}、${current.roomType} 條件下，${changes.join('，')} 後：`
        : `在 ${current.checkinDate}、${current.roomType} 條件下，兩個情境參數相同，以下為模型波動下的微幅差異：`,
    ];

    for (const row of rows.slice(0, 3)) {
      const sign = row.change >= 0 ? '+' : '';
      insights.push(`${row.channel} 預測占比 ${sign}${(row.change * 100).toFixed(1)}%。`);
    }

    insights.push(this.buildComparisonSummary(rows));
    return insights;
  }

  private buildComparisonSummary(rows: ScenarioComparisonRow[]): string {
    const hexaChange = rows.find((row) => row.channel === 'Hexa')?.change ?? 0;
    const threshold = 0.005;
    const topGainer = [...rows].sort((a, b) => b.change - a.change)[0];
    const topLoser = [...rows].sort((a, b) => a.change - b.change)[0];

    if (Math.abs(hexaChange) < threshold) {
      if (topGainer && topLoser && topGainer.channel !== topLoser.channel) {
        return `官網（Hexa）占比變化不大；${topGainer.channel} 相對上升最多（+${(topGainer.change * 100).toFixed(1)}%），${topLoser.channel} 相對下降最多（${(topLoser.change * 100).toFixed(1)}%）。`;
      }
      return '此調整對官網與 OTA 通路分布影響有限，整體變化不大。';
    }

    if (hexaChange > 0) {
      const declined =
        topLoser && topLoser.channel !== 'Hexa'
          ? `；${topLoser.channel} 預測占比下降最多（${(topLoser.change * 100).toFixed(1)}%）。`
          : '。';
      return `官網（Hexa）預測占比提升 ${(hexaChange * 100).toFixed(1)}%，相對有利於官網直售${declined}`;
    }

    const beneficiary =
      topGainer && topGainer.channel !== 'Hexa'
        ? `，${topGainer.channel} 預測占比上升最多（+${(topGainer.change * 100).toFixed(1)}%）。`
        : '，需求可能往 OTA 通路移動。';
    return `官網（Hexa）預測占比下降 ${(Math.abs(hexaChange) * 100).toFixed(1)}%${beneficiary}`;
  }
}

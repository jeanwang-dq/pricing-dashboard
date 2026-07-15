import { DatePipe, DecimalPipe, NgStyle, isPlatformBrowser } from '@angular/common';
import { afterNextRender, Component, DestroyRef, inject, PLATFORM_ID, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatNativeDateModule } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSliderModule } from '@angular/material/slider';
import { RouterLink } from '@angular/router';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  EMPTY,
  finalize,
  forkJoin,
  startWith,
  timer,
} from 'rxjs';

import {
  ChannelMatrixCell,
  ChannelMatrixDataset,
  ChannelMatrixRow,
  HeatmapSourceRow,
  PushIntentAnalysis,
  PushLogRow,
  StrategySettings,
  TwoPriceMatrixCell,
  TwoPriceMatrixDataset,
  TwoPriceObservationPanel,
} from '../../models/channel-simulator.model';
import { ChannelSimulatorService } from '../../services/channel-simulator.service';

const TODAY = new Date('2026-07-01T00:00:00');
const DEFAULT_HOTEL_FILE = 'ml_pricing_features_AU37618.csv';
const DEFAULT_OBSERVATION_DATE = new Date('2026-06-01T00:00:00');
const DEFAULT_CHECKIN_FROM = new Date('2026-07-15T00:00:00');
const DEFAULT_CHECKIN_TO = new Date('2026-07-28T00:00:00');
const DEFAULT_PUSH_FROM = new Date('2026-07-01T00:00:00');
const DEFAULT_PUSH_TO = new Date('2026-07-31T00:00:00');
const PUSH_INTENT_LOADING_MS = 2000;
type ViewMode = 'before' | 'after';

const TRAINING_STAGES = [
  { stage: 'load', label: '載入資料' },
  { stage: 'parse', label: '解析特徵' },
  { stage: 'encode', label: '編碼抽樣' },
  { stage: 'train', label: '訓練模型' },
  { stage: 'matrix', label: '建立矩陣' },
  { stage: 'predict', label: 'Baseline 推論' },
  { stage: 'done', label: '完成' },
] as const;

@Component({
  selector: 'app-channel-simulator',
  imports: [
    DatePipe,
    DecimalPipe,
    NgStyle,
    FormsModule,
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatDatepickerModule,
    MatNativeDateModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressBarModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatSliderModule,
    RouterLink,
  ],
  templateUrl: './channel-simulator.html',
  styleUrl: './channel-simulator.scss',
})
export class ChannelSimulatorComponent {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(FormBuilder);
  private readonly channelSimulatorService = inject(ChannelSimulatorService);

  readonly isLoading = signal(isPlatformBrowser(this.platformId));
  readonly loadError = signal<string | null>(null);
  readonly isDataLoading = signal(false);
  readonly isTraining = signal(false);
  readonly trainingProgress = signal(0);
  readonly trainingStageLabel = signal('');
  readonly trainingStage = signal('');
  readonly isModelTrained = signal(false);
  readonly trainStats = signal<{ trainSize: number; trainMse: number; hotelLabel: string } | null>(null);
  readonly simulatedDataset = signal<ChannelMatrixDataset | null>(null);
  readonly hotelOptions = signal<{ id: string; file: string; pushLogFile: string; label: string }[]>([]);
  readonly viewMode = signal<ViewMode>('after');
  readonly renderedRows = signal<ChannelMatrixRow[]>([]);
  readonly renderedDates = signal<string[]>([]);
  readonly pushIntentResult = signal<PushIntentAnalysis | null>(null);
  readonly pushIntentLoading = signal(false);
  readonly observationPanels = signal<TwoPriceObservationPanel[]>([]);
  readonly snapshotMinDate = signal<Date | null>(null);
  readonly snapshotMaxDate = signal<Date | null>(null);

  private pushIntentRunId = 0;
  private cachedPushLogRows: PushLogRow[] | null = null;
  private cachedFeaturesRows: HeatmapSourceRow[] | null = null;
  private nextObservationPanelId = 1;

  readonly trainingStages = TRAINING_STAGES;

  readonly hotelForm = this.fb.nonNullable.group({
    hotelFile: [DEFAULT_HOTEL_FILE],
  });

  readonly pushIntentForm = this.fb.nonNullable.group({
    checkinFrom: [DEFAULT_PUSH_FROM],
    checkinTo: [DEFAULT_PUSH_TO],
  });

  readonly twoPriceCheckinForm = this.fb.nonNullable.group({
    checkinFrom: [DEFAULT_CHECKIN_FROM],
    checkinTo: [DEFAULT_CHECKIN_TO],
  });

  readonly strategyForm = this.fb.nonNullable.group({
    selectedFromDate: [{ value: TODAY, disabled: true }],
    pushPriceAdjPct: [{ value: 0, disabled: true }],
    targetLeadTimeDays: [{ value: 30, disabled: true }],
    syncWindowHours: [{ value: 24, disabled: true }],
  });

  constructor() {
    afterNextRender(() => {
      this.channelSimulatorService
        .loadHotelOptions()
        .pipe(
          catchError((error: unknown) => {
            const message = error instanceof Error ? error.message : '無法載入資料';
            this.loadError.set(
              `無法載入兩價分析資料（${message}）。請確認 assets/mock/channel-simulator 目錄存在。`,
            );
            this.isLoading.set(false);
            return EMPTY;
          }),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe((options) => {
          this.hotelOptions.set(options);
          const initialFile =
            options.find((option) => option.file === DEFAULT_HOTEL_FILE)?.file ?? options[0]?.file;
          if (initialFile) {
            this.hotelForm.patchValue({ hotelFile: initialFile }, { emitEvent: false });
            this.loadHotelData(initialFile);
          }
          this.isLoading.set(false);
        });

      this.hotelForm.controls.hotelFile.valueChanges
        .pipe(distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
        .subscribe((hotelFile) => {
          this.loadHotelData(hotelFile);
          if (this.isModelTrained()) {
            this.lockSandbox();
          }
        });

      this.pushIntentForm.controls.checkinFrom.valueChanges
        .pipe(debounceTime(200), takeUntilDestroyed(this.destroyRef))
        .subscribe(() => this.schedulePushIntentAnalysis());

      this.pushIntentForm.controls.checkinTo.valueChanges
        .pipe(debounceTime(200), takeUntilDestroyed(this.destroyRef))
        .subscribe(() => this.schedulePushIntentAnalysis());

      this.twoPriceCheckinForm.controls.checkinFrom.valueChanges
        .pipe(debounceTime(200), takeUntilDestroyed(this.destroyRef))
        .subscribe(() => this.refreshAllObservationPanels());

      this.twoPriceCheckinForm.controls.checkinTo.valueChanges
        .pipe(debounceTime(200), takeUntilDestroyed(this.destroyRef))
        .subscribe(() => this.refreshAllObservationPanels());

      this.strategyForm.valueChanges
        .pipe(startWith(this.strategyForm.getRawValue()), debounceTime(120), takeUntilDestroyed(this.destroyRef))
        .subscribe(() => {
          if (this.isModelTrained()) {
            this.rebuildMatrix();
          }
        });
    });
  }

  get isBeforeView(): boolean {
    return this.viewMode() === 'before';
  }

  get selectedHotelLabel(): string {
    const file = this.hotelForm.controls.hotelFile.value;
    return this.hotelOptions().find((option) => option.file === file)?.label ?? file;
  }

  initializeModel(): void {
    if (this.isTraining()) {
      return;
    }

    const hotelFile = this.hotelForm.controls.hotelFile.value;
    this.isTraining.set(true);
    this.trainingProgress.set(0);
    this.trainingStage.set('load');
    this.trainingStageLabel.set('準備開始訓練…');
    this.loadError.set(null);

    this.channelSimulatorService
      .initModel(hotelFile)
      .pipe(
        catchError((error: unknown) => {
          const message = error instanceof Error ? error.message : '模型訓練失敗';
          this.loadError.set(`兩價 ML 模型初始化失敗（${message}）。`);
          return EMPTY;
        }),
        finalize(() => {
          this.isTraining.set(false);
          this.trainingProgress.set(0);
          this.trainingStage.set('');
          this.trainingStageLabel.set('');
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((event) => {
        this.trainingProgress.set(event.progress);
        this.trainingStage.set(event.stage);
        this.trainingStageLabel.set(event.stageLabel);

        if (event.result) {
          this.trainStats.set({
            trainSize: event.result.trainSize,
            trainMse: event.result.trainMse,
            hotelLabel: event.result.hotelLabel,
          });
          this.unlockSandbox();
          this.simulatedDataset.set(event.result.dataset);
          this.viewMode.set('after');
          this.updateRenderedView();
        }
      });
  }

  isTrainingStageComplete(stage: string): boolean {
    const currentIndex = TRAINING_STAGES.findIndex((item) => item.stage === this.trainingStage());
    const stageIndex = TRAINING_STAGES.findIndex((item) => item.stage === stage);
    if (currentIndex < 0) {
      return false;
    }
    return stageIndex < currentIndex || (stageIndex === currentIndex && this.trainingProgress() >= 100);
  }

  isTrainingStageActive(stage: string): boolean {
    return this.trainingStage() === stage && this.isTraining();
  }

  setViewMode(mode: ViewMode): void {
    this.viewMode.set(mode);
    this.updateRenderedView();
  }

  resetControls(): void {
    this.strategyForm.patchValue({
      selectedFromDate: TODAY,
      pushPriceAdjPct: 0,
      targetLeadTimeDays: 30,
      syncWindowHours: 24,
    });
    this.viewMode.set('after');
  }

  onPushIntentRangeChange(): void {
    queueMicrotask(() => this.schedulePushIntentAnalysis());
  }

  onCheckinRangeChange(): void {
    queueMicrotask(() => this.refreshAllObservationPanels());
  }

  addObservationPanel(): void {
    const panels = this.observationPanels();
    const last = panels[panels.length - 1];
    let defaultDate = this.snapshotMaxDate() ?? DEFAULT_OBSERVATION_DATE;

    if (last) {
      const shifted = this.channelSimulatorService.shiftIsoDate(
        this.channelSimulatorService.formatLocalDate(last.observationDate),
        -7,
      );
      defaultDate = this.clampObservationDate(new Date(`${shifted}T00:00:00`));
    }

    const panel = this.createObservationPanel(defaultDate);
    this.observationPanels.update((items) => [...items, panel]);
    this.refreshObservationPanel(panel.id);
  }

  removeObservationPanel(panelId: number): void {
    if (this.observationPanels().length <= 1) {
      return;
    }

    this.observationPanels.update((panels) => panels.filter((panel) => panel.id !== panelId));
  }

  canRemoveObservationPanel(): boolean {
    return this.observationPanels().length > 1;
  }

  onObservationPanelDateUpdate(panelId: number, value: Date | null): void {
    if (!value) {
      return;
    }

    const clamped = this.clampObservationDate(value);
    this.updateObservationPanel(panelId, (panel) => ({
      ...panel,
      observationDate: clamped,
      pickerStartAt: clamped,
    }));
    this.refreshObservationPanel(panelId);
  }

  syncObservationPickerStartAt(panelId: number): void {
    const panel = this.observationPanels().find((item) => item.id === panelId);
    if (!panel) {
      return;
    }

    this.updateObservationPanel(panelId, (item) => ({
      ...item,
      pickerStartAt: item.observationDate,
    }));
  }

  getCellPushPrice(cell: ChannelMatrixCell): number {
    return this.viewMode() === 'after' ? cell.simulatedPushPrice : cell.originalPushPrice;
  }

  getCellMarketPrice(cell: ChannelMatrixCell): number {
    return this.viewMode() === 'after' ? cell.simulatedMarketPrice : cell.originalMarketPrice;
  }

  hasCellData(cell: ChannelMatrixCell | TwoPriceMatrixCell): boolean {
    if ('simulatedPushPrice' in cell) {
      return this.getCellPushPrice(cell) > 0;
    }
    return cell.pushPrice > 0 || cell.marketPrice > 0;
  }

  hasTwoPriceCellData(cell: TwoPriceMatrixCell): boolean {
    return cell.pushPrice > 0 || cell.marketPrice > 0;
  }

  shouldColorTwoPriceCell(cell: TwoPriceMatrixCell): boolean {
    return cell.pushPrice > 0 && cell.marketPrice > 0;
  }

  getCellStyle(cell: ChannelMatrixCell | TwoPriceMatrixCell): Record<string, string> {
    const pushPrice = 'simulatedPushPrice' in cell ? this.getCellPushPrice(cell) : cell.pushPrice;
    const marketPrice = 'simulatedMarketPrice' in cell ? this.getCellMarketPrice(cell) : cell.marketPrice;
    return {
      background: this.channelSimulatorService.getColorSpectrum(pushPrice, marketPrice),
    };
  }

  getTwoPriceCellStyle(cell: TwoPriceMatrixCell): Record<string, string> {
    if (!this.shouldColorTwoPriceCell(cell)) {
      return {};
    }
    return {
      background: this.channelSimulatorService.getColorSpectrum(cell.pushPrice, cell.marketPrice),
    };
  }

  displayChannel(channel: string): string {
    return this.channelSimulatorService.displayChannelName(channel);
  }

  trackDate(_: number, date: string): string {
    return date;
  }

  isWeekendDate(date: string): boolean {
    return this.channelSimulatorService.isWeekendDate(date);
  }

  trackRow(_: number, row: ChannelMatrixRow): string {
    return row.channel;
  }

  private loadHotelData(hotelFile: string): void {
    this.isDataLoading.set(true);
    this.loadError.set(null);
    this.pushIntentRunId += 1;
    this.cachedPushLogRows = null;
    this.pushIntentResult.set(null);
    this.pushIntentLoading.set(true);

    forkJoin({
      features: this.channelSimulatorService.loadFeaturesRows(hotelFile),
      pushLog: this.channelSimulatorService.loadPushLogRows(hotelFile),
    })
      .pipe(
        catchError((error: unknown) => {
          const message = error instanceof Error ? error.message : '無法載入資料';
          this.loadError.set(`無法載入飯店資料（${message}）。`);
          this.pushIntentResult.set(null);
          this.pushIntentLoading.set(false);
          this.observationPanels.set([]);
          this.cachedFeaturesRows = null;
          this.isDataLoading.set(false);
          return EMPTY;
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ features, pushLog }) => {
        const pushBounds = this.channelSimulatorService.getPushLogCheckinBounds(pushLog);
        this.applySnapshotDateBounds(features);

        if (pushBounds) {
          const from = new Date(`${pushBounds.min}T00:00:00`);
          const to = new Date(`${pushBounds.max}T00:00:00`);
          this.pushIntentForm.patchValue({ checkinFrom: from, checkinTo: to }, { emitEvent: false });
        }

        this.cachedPushLogRows = pushLog;
        this.cachedFeaturesRows = features;
        this.isDataLoading.set(false);
        this.schedulePushIntentAnalysis(pushLog);
        this.resetObservationPanels();
        this.refreshAllObservationPanels(features);
      });
  }

  private createObservationPanel(date: Date): TwoPriceObservationPanel {
    const observationDate = this.clampObservationDate(date);
    return {
      id: this.nextObservationPanelId++,
      observationDate,
      pickerStartAt: observationDate,
      matrix: null,
    };
  }

  private resetObservationPanels(): void {
    this.nextObservationPanelId = 1;
    this.observationPanels.set([this.createObservationPanel(DEFAULT_OBSERVATION_DATE)]);
  }

  private updateObservationPanel(
    panelId: number,
    updater: (panel: TwoPriceObservationPanel) => TwoPriceObservationPanel,
  ): void {
    this.observationPanels.update((panels) =>
      panels.map((panel) => (panel.id === panelId ? updater(panel) : panel)),
    );
  }

  private getCheckinRange(): { from: string; to: string } | null {
    const { checkinFrom, checkinTo } = this.twoPriceCheckinForm.getRawValue();
    if (!checkinFrom || !checkinTo) {
      return null;
    }

    const from = this.channelSimulatorService.formatLocalDate(checkinFrom);
    const to = this.channelSimulatorService.formatLocalDate(checkinTo);
    if (from > to) {
      return null;
    }

    return { from, to };
  }

  private refreshAllObservationPanels(features?: HeatmapSourceRow[]): void {
    if (features) {
      this.cachedFeaturesRows = features;
    }

    for (const panel of this.observationPanels()) {
      this.refreshObservationPanel(panel.id, features ?? this.cachedFeaturesRows ?? undefined);
    }
  }

  private refreshObservationPanel(panelId: number, features?: HeatmapSourceRow[]): void {
    const range = this.getCheckinRange();
    if (!range) {
      return;
    }

    const panel = this.observationPanels().find((item) => item.id === panelId);
    if (!panel) {
      return;
    }

    const observation = this.channelSimulatorService.formatLocalDate(panel.observationDate);
    const applyMatrix = (rows: HeatmapSourceRow[]) => {
      const matrix = this.channelSimulatorService.buildTwoPriceMatrix(
        rows,
        observation,
        range.from,
        range.to,
      );
      this.updateObservationPanel(panelId, (item) => ({ ...item, matrix }));
    };

    const rows = features ?? this.cachedFeaturesRows;
    if (rows) {
      applyMatrix(rows);
      return;
    }

    const hotelFile = this.hotelForm.controls.hotelFile.value;
    this.channelSimulatorService
      .loadFeaturesRows(hotelFile)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((loadedRows) => {
        this.cachedFeaturesRows = loadedRows;
        applyMatrix(loadedRows);
      });
  }

  private schedulePushIntentAnalysis(pushLog?: PushLogRow[]): void {
    if (pushLog) {
      this.cachedPushLogRows = pushLog;
    }

    const runId = ++this.pushIntentRunId;
    this.pushIntentResult.set(null);
    this.pushIntentLoading.set(true);

    timer(PUSH_INTENT_LOADING_MS)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        if (runId !== this.pushIntentRunId) {
          return;
        }

        const { checkinFrom, checkinTo } = this.pushIntentForm.getRawValue();
        if (!checkinFrom || !checkinTo) {
          this.pushIntentLoading.set(false);
          return;
        }

        const from = this.channelSimulatorService.formatLocalDate(checkinFrom);
        const to = this.channelSimulatorService.formatLocalDate(checkinTo);
        if (from > to) {
          this.pushIntentLoading.set(false);
          return;
        }

        const analyze = (rows: PushLogRow[]) => {
          if (runId !== this.pushIntentRunId) {
            return;
          }
          this.pushIntentResult.set(this.channelSimulatorService.analyzePushIntent(rows, from, to));
          this.pushIntentLoading.set(false);
        };

        if (this.cachedPushLogRows) {
          analyze(this.cachedPushLogRows);
          return;
        }

        const hotelFile = this.hotelForm.controls.hotelFile.value;
        this.channelSimulatorService
          .loadPushLogRows(hotelFile)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe((rows) => {
            this.cachedPushLogRows = rows;
            analyze(rows);
          });
      });
  }

  private applySnapshotDateBounds(features: HeatmapSourceRow[]): void {
    const bounds = this.channelSimulatorService.getSnapshotDateBounds(features);
    if (!bounds) {
      this.snapshotMinDate.set(null);
      this.snapshotMaxDate.set(null);
      return;
    }

    const min = new Date(`${bounds.min}T00:00:00`);
    const max = new Date(`${bounds.max}T00:00:00`);
    this.snapshotMinDate.set(min);
    this.snapshotMaxDate.set(max);

    this.observationPanels.update((panels) =>
      panels.map((panel) => {
        const observationDate = this.clampObservationDate(panel.observationDate);
        return {
          ...panel,
          observationDate,
          pickerStartAt: observationDate,
        };
      }),
    );
  }

  private clampObservationDate(value: Date): Date {
    const min = this.snapshotMinDate();
    const max = this.snapshotMaxDate();
    if (min && max) {
      return this.clampDate(value, min, max);
    }
    return value;
  }

  private clampDate(value: Date, min: Date, max: Date): Date {
    if (value < min) {
      return new Date(min);
    }
    if (value > max) {
      return new Date(max);
    }
    return value;
  }

  private unlockSandbox(): void {
    this.isModelTrained.set(true);
    this.strategyForm.enable({ emitEvent: false });
  }

  private lockSandbox(): void {
    this.isModelTrained.set(false);
    this.channelSimulatorService.resetModel();
    this.trainStats.set(null);
    this.simulatedDataset.set(null);
    this.renderedRows.set([]);
    this.renderedDates.set([]);
    this.strategyForm.reset(
      {
        selectedFromDate: TODAY,
        pushPriceAdjPct: 0,
        targetLeadTimeDays: 30,
        syncWindowHours: 24,
      },
      { emitEvent: false },
    );
    this.strategyForm.disable({ emitEvent: false });
  }

  private rebuildMatrix(): void {
    const baseline = this.channelSimulatorService.getBaselineDataset();
    if (!baseline || !this.channelSimulatorService.isModelReady()) {
      return;
    }

    const simulated = this.channelSimulatorService.predictMatrix(baseline, this.getStrategySettings());
    this.simulatedDataset.set(simulated);
    this.updateRenderedView();
  }

  private updateRenderedView(): void {
    const dataset = this.simulatedDataset();
    if (!dataset) {
      this.renderedRows.set([]);
      this.renderedDates.set([]);
      return;
    }

    this.renderedRows.set(dataset.rows);
    this.renderedDates.set(dataset.dates);
  }

  private getStrategySettings(): StrategySettings {
    const value = this.strategyForm.getRawValue();
    return {
      selectedFromDate: value.selectedFromDate ? new Date(value.selectedFromDate) : TODAY,
      pushPriceAdjPct: value.pushPriceAdjPct,
      targetLeadTimeDays: value.targetLeadTimeDays,
      syncWindowHours: value.syncWindowHours,
    };
  }
}

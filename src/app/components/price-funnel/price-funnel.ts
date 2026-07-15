import { DecimalPipe, isPlatformBrowser } from '@angular/common';
import {
  Component,
  inject,
  Input,
  OnChanges,
  PLATFORM_ID,
  SimpleChanges,
} from '@angular/core';
import { EChartsOption } from 'echarts';
import { NgxEchartsDirective } from 'ngx-echarts';

import { PriceFunnelData } from '../../models/analytics.model';

@Component({
  selector: 'app-price-funnel',
  imports: [DecimalPipe, NgxEchartsDirective],
  templateUrl: './price-funnel.html',
  styleUrl: './price-funnel.scss',
})
export class PriceFunnel implements OnChanges {
  private readonly platformId = inject(PLATFORM_ID);

  @Input({ required: true }) funnelData!: PriceFunnelData;

  readonly isBrowser = isPlatformBrowser(this.platformId);
  chartOptions: EChartsOption = {};

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['funnelData']) {
      this.chartOptions = this.buildChartOptions(this.funnelData);
    }
  }

  stageKey(stage: PriceFunnelData['stages'][number]): string {
    return `${stage.labelEn}-${stage.value}`;
  }

  private buildChartOptions(data: PriceFunnelData): EChartsOption {
    return {
      color: ['#4b6b8a', '#6b8cae', '#8aa4bf'],
      tooltip: {
        trigger: 'item',
        formatter: (params) => {
          if (!params || typeof params !== 'object' || !('name' in params)) {
            return '';
          }

          const stage = data.stages.find((item) => item.labelEn === params.name);
          if (!stage) {
            return '';
          }

          const drop =
            stage.dropFromPrevious === null
              ? '起始階段'
              : `較上一階段 -${stage.dropFromPrevious.toFixed(1)}%`;

          return `${stage.labelZh}<br/>NT$${stage.value.toFixed(0)}<br/>${drop}`;
        },
      },
      series: [
        {
          type: 'funnel',
          left: '10%',
          top: 24,
          bottom: 24,
          width: '80%',
          min: 0,
          max: data.stages[0]?.value ?? 100,
          minSize: '20%',
          maxSize: '100%',
          sort: 'none',
          gap: 4,
          label: {
            show: true,
            position: 'inside',
            formatter: (params) => {
              const stage = data.stages.find((item) => item.labelEn === params.name);
              if (!stage) {
                return '';
              }

              const drop =
                stage.dropFromPrevious === null
                  ? ''
                  : `\n-${stage.dropFromPrevious.toFixed(1)}%`;

              return `${stage.labelZh}\nNT$${stage.value.toFixed(0)}${drop}`;
            },
          },
          data: data.stages.map((stage) => ({
            name: stage.labelEn,
            value: stage.value,
          })),
        },
      ],
    };
  }
}

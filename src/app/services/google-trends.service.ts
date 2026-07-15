import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable, shareReplay } from 'rxjs';

import { GoogleTrendsData } from '../models/core-channel-analytics.model';

const TRENDS_URL =
  'assets/mock/core_analytics/treads%20google/time_series_TW_20250708-1658_20260708-1658.csv';

@Injectable({ providedIn: 'root' })
export class GoogleTrendsService {
  private readonly http = inject(HttpClient);
  private trends$?: Observable<GoogleTrendsData>;

  getTrends(): Observable<GoogleTrendsData> {
    if (!this.trends$) {
      this.trends$ = this.http
        .get(TRENDS_URL, { responseType: 'text' })
        .pipe(map((csv) => this.parse(csv)), shareReplay(1));
    }

    return this.trends$;
  }

  private parse(csv: string): GoogleTrendsData {
    const lines = csv.split(/\r?\n/).filter((line) => line.trim());
    if (lines.length < 2) {
      return { weeks: [], series: [] };
    }

    const headers = this.splitCsvLine(lines[0]);
    const channelNames = headers.slice(1);
    const weeks: string[] = [];
    const rawSeries: number[][] = channelNames.map(() => []);

    for (let i = 1; i < lines.length; i += 1) {
      const cols = this.splitCsvLine(lines[i]);
      if (!cols.length) {
        continue;
      }
      weeks.push(cols[0]);
      channelNames.forEach((_, index) => {
        const value = Number(cols[index + 1]);
        rawSeries[index].push(Number.isFinite(value) ? value : 0);
      });
    }

    return {
      weeks,
      series: channelNames.map((name, index) => ({ name, values: rawSeries[index] })),
    };
  }

  private splitCsvLine(line: string): string[] {
    return line.split(',').map((cell) => cell.trim().replace(/^"|"$/g, ''));
  }
}

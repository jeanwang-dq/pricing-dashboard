import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable, of, shareReplay, tap } from 'rxjs';

import { HolidayRecord } from '../../models/holiday.model';

export type DayType = 'weekday' | 'weekend' | 'holiday' | 'long_holiday';

@Injectable({ providedIn: 'root' })
export class HolidayService {
  private readonly http = inject(HttpClient);
  private readonly holidaysUrl = 'assets/data/tw_holidays_2026.json';
  private holidayMap = new Map<string, HolidayRecord>();
  private holidays$?: Observable<HolidayRecord[]>;

  loadHolidays(): Observable<HolidayRecord[]> {
    if (this.holidays$) {
      return this.holidays$;
    }

    this.holidays$ = this.http.get<HolidayRecord[]>(this.holidaysUrl).pipe(
      tap((holidays) => {
        this.holidayMap = new Map(holidays.map((h) => [h.date, h]));
      }),
      shareReplay(1),
    );

    return this.holidays$;
  }

  isHoliday(date: string): boolean {
    return this.holidayMap.has(this.normalizeDate(date));
  }

  getHolidayType(date: string): string | null {
    return this.holidayMap.get(this.normalizeDate(date))?.type ?? null;
  }

  isWeekend(date: string): boolean {
    const d = new Date(date);
    const day = d.getDay();
    return day === 0 || day === 6;
  }

  getDayType(date: string): DayType {
    const holidayType = this.getHolidayType(date);
    if (holidayType === 'long_holiday') {
      return 'long_holiday';
    }
    if (holidayType === 'national_holiday') {
      return 'holiday';
    }
    if (this.isWeekend(date)) {
      return 'weekend';
    }
    return 'weekday';
  }

  private normalizeDate(value: string): string {
    return value.slice(0, 10);
  }
}

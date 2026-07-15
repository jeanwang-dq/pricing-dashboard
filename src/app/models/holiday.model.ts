export type HolidayType = 'national_holiday' | 'long_holiday';

export interface HolidayRecord {
  date: string;
  name: string;
  type: HolidayType;
}

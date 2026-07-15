export type CoreComparisonDateBasis = 'checkin_date' | 'book_date';

export interface CoreOrderDatasetConfig {
  hotelId: string;
  hotelName: string;
  dataFile: string;
  checkinDateFrom: string;
  checkinDateTo: string;
  bookDateFrom: string;
  bookDateTo: string;
}

export interface CoreComparisonConfig {
  dateBasis: CoreComparisonDateBasis;
  dateBasisLabel: string;
  periodALabel: string;
  periodAFrom: string;
  periodATo: string;
  periodBLabel: string;
  periodBFrom: string;
  periodBTo: string;
}

export interface CoreComparisonFilters {
  dataFile: string;
  dateBasis: CoreComparisonDateBasis;
  periodAFrom: Date | null;
  periodATo: Date | null;
  periodBFrom: Date | null;
  periodBTo: Date | null;
}

export const DEFAULT_PERIOD_A_FROM = new Date('2026-03-01T00:00:00');
export const DEFAULT_PERIOD_A_TO = new Date('2026-03-31T00:00:00');
export const DEFAULT_PERIOD_B_FROM = new Date('2026-06-01T00:00:00');
export const DEFAULT_PERIOD_B_TO = new Date('2026-06-30T00:00:00');
export const DEFAULT_DATE_BASIS: CoreComparisonDateBasis = 'checkin_date';

export function buildCoreComparisonConfig(filters: CoreComparisonFilters): CoreComparisonConfig {
  const periodAFrom = toIsoDate(filters.periodAFrom ?? DEFAULT_PERIOD_A_FROM);
  const periodATo = toIsoDate(filters.periodATo ?? DEFAULT_PERIOD_A_TO);
  const periodBFrom = toIsoDate(filters.periodBFrom ?? DEFAULT_PERIOD_B_FROM);
  const periodBTo = toIsoDate(filters.periodBTo ?? DEFAULT_PERIOD_B_TO);
  const dateBasis = filters.dateBasis ?? DEFAULT_DATE_BASIS;
  const dateBasisLabel = dateBasis === 'book_date' ? '訂房日' : '入住日';

  return {
    dateBasis,
    dateBasisLabel,
    periodALabel: `${periodAFrom} ~ ${periodATo}`,
    periodAFrom,
    periodATo,
    periodBLabel: `${periodBFrom} ~ ${periodBTo}`,
    periodBFrom,
    periodBTo,
  };
}

function toIsoDate(date: Date): string {
  return new Date(date).toISOString().slice(0, 10);
}

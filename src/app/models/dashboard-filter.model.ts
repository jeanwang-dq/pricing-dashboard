import { HotelFilterOption } from './analysis-dataset.model';

export interface DashboardFilters {
  hotelId: string;
  channels: string[];
  dateFrom: Date | null;
  dateTo: Date | null;
}

export interface FilterOptions {
  hotels: HotelFilterOption[];
  channels: string[];
  minDate: Date;
  maxDate: Date;
}

export const DEFAULT_DASHBOARD_FILTERS: DashboardFilters = {
  hotelId: '',
  channels: [],
  dateFrom: null,
  dateTo: null,
};

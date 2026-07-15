import { Component, EventEmitter, Input, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxChange, MatCheckboxModule } from '@angular/material/checkbox';
import { MatNativeDateModule } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';

import {
  DashboardFilters,
  DEFAULT_DASHBOARD_FILTERS,
  FilterOptions,
} from '../../models/dashboard-filter.model';

@Component({
  selector: 'app-dashboard-filter',
  imports: [
    FormsModule,
    MatButtonModule,
    MatCardModule,
    MatCheckboxModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatInputModule,
    MatNativeDateModule,
    MatSelectModule,
  ],
  templateUrl: './dashboard-filter.html',
  styleUrl: './dashboard-filter.scss',
})
export class DashboardFilter {
  @Input({ required: true }) options!: FilterOptions;
  @Input() filters: DashboardFilters = { ...DEFAULT_DASHBOARD_FILTERS };

  @Output() filtersChange = new EventEmitter<DashboardFilters>();

  onHotelChange(hotelId: string): void {
    this.emitFilters({ ...this.filters, hotelId });
  }

  isAllChannelsSelected(): boolean {
    return this.filters.channels.length === 0;
  }

  isChannelsIndeterminate(): boolean {
    return (
      this.filters.channels.length > 0 &&
      this.filters.channels.length < this.options.channels.length
    );
  }

  isChannelSelected(channel: string): boolean {
    return this.isAllChannelsSelected() || this.filters.channels.includes(channel);
  }

  onAllChannelsChange(event: MatCheckboxChange): void {
    if (event.checked) {
      this.emitFilters({ ...this.filters, channels: [] });
      return;
    }

    this.emitFilters({ ...this.filters, channels: [''] });
  }

  onChannelChange(channel: string, event: MatCheckboxChange): void {
    if (event.checked) {
      const nextChannels = this.isAllChannelsSelected()
        ? [channel]
        : [...this.filters.channels, channel];

      if (nextChannels.length === this.options.channels.length) {
        this.emitFilters({ ...this.filters, channels: [] });
        return;
      }

      this.emitFilters({ ...this.filters, channels: nextChannels });
      return;
    }

    const nextChannels = this.isAllChannelsSelected()
      ? this.options.channels.filter((item) => item !== channel)
      : this.filters.channels.filter((item) => item !== channel);

    this.emitFilters({ ...this.filters, channels: nextChannels });
  }

  onDateFromChange(dateFrom: Date | null): void {
    this.emitFilters({ ...this.filters, dateFrom });
  }

  onDateToChange(dateTo: Date | null): void {
    this.emitFilters({ ...this.filters, dateTo });
  }

  resetFilters(): void {
    this.emitFilters({
      ...this.filters,
      channels: [],
      dateFrom: null,
      dateTo: null,
    });
  }

  private emitFilters(filters: DashboardFilters): void {
    if (this.areFiltersEqual(this.filters, filters)) {
      return;
    }

    this.filters = filters;
    this.filtersChange.emit(filters);
  }

  private areFiltersEqual(left: DashboardFilters, right: DashboardFilters): boolean {
    return (
      left.hotelId === right.hotelId &&
      this.areArraysEqual(left.channels, right.channels) &&
      this.areDatesEqual(left.dateFrom, right.dateFrom) &&
      this.areDatesEqual(left.dateTo, right.dateTo)
    );
  }

  private areArraysEqual(left: string[], right: string[]): boolean {
    if (left.length !== right.length) {
      return false;
    }

    return left.every((value, index) => value === right[index]);
  }

  private areDatesEqual(left: Date | null, right: Date | null): boolean {
    if (left === right) {
      return true;
    }

    if (!left || !right) {
      return false;
    }

    return left.getTime() === right.getTime();
  }
}

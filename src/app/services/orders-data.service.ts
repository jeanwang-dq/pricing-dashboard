import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable, shareReplay } from 'rxjs';
import * as XLSX from 'xlsx';

import { CoreOrderDatasetConfig } from '../models/core-comparison-filter.model';
import { Order } from '../models/order.model';

const DATA_DIR = 'assets/mock/core_analytics';
const CATALOG_URL = `${DATA_DIR}/datasets.json`;

@Injectable({ providedIn: 'root' })
export class OrdersDataService {
  private readonly http = inject(HttpClient);
  private catalogCache$?: Observable<CoreOrderDatasetConfig[]>;
  private readonly ordersCache = new Map<string, Observable<Order[]>>();

  getDatasetCatalog(): Observable<CoreOrderDatasetConfig[]> {
    if (!this.catalogCache$) {
      this.catalogCache$ = this.http
        .get<CoreOrderDatasetConfig[]>(CATALOG_URL)
        .pipe(shareReplay(1));
    }

    return this.catalogCache$;
  }

  getOrders(dataFile: string): Observable<Order[]> {
    const cached = this.ordersCache.get(dataFile);
    if (cached) {
      return cached;
    }

    const orders$ = this.http
      .get(`${DATA_DIR}/${dataFile}`, { responseType: 'arraybuffer' })
      .pipe(map((buffer) => this.parseOrdersFromXlsx(buffer)), shareReplay(1));
    this.ordersCache.set(dataFile, orders$);
    return orders$;
  }

  private parseOrdersFromXlsx(buffer: ArrayBuffer): Order[] {
    const workbook = XLSX.read(buffer, { type: 'array' });
    const sheetName = workbook.SheetNames[0];
    if (!sheetName) {
      return [];
    }

    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[sheetName], {
      defval: '',
    });

    return rows
      .map((row) => this.toOrder(row))
      .filter((order): order is Order => order !== null);
  }

  private toOrder(row: Record<string, unknown>): Order | null {
    const hotel = this.toString(row['飯店'] ?? row['hotel']);
    const channel = this.toString(row['訂單來源'] ?? row['channel']);
    const checkinDate = this.normalizeDate(row['入住日'] ?? row['checkin_date']);
    const bookDate = this.normalizeDate(row['訂單建立'] ?? row['book_date']);
    const bookingId = this.toString(row['訂單編號'] ?? row['booking_id'] ?? row['order_id']);
    const roomType = this.toString(row['房型'] ?? row['room_type']);
    const totalRoomFee = this.toNumber(row['房費'] ?? row['total_room_fee'] ?? row['paid_price']);
    const nightsRaw = this.toNumber(row['晚數(RN)'] ?? row['nights']);
    const nights = nightsRaw && nightsRaw > 0 ? nightsRaw : 1;
    const paidPrice =
      totalRoomFee !== null ? (nights > 1 ? totalRoomFee / nights : totalRoomFee) : 0;
    const orderStatus = this.toString(row['訂單狀態'] ?? row['order_status']);
    const isCancelled = orderStatus === '已取消' || /cancel/i.test(orderStatus);

    if (!hotel || !channel || !checkinDate || !bookingId) {
      return null;
    }

    return {
      booking_id: bookingId,
      hotel,
      book_date: bookDate || checkinDate,
      checkin_date: checkinDate,
      channel,
      room_type: roomType || '未分類',
      nights: nightsRaw && nightsRaw > 0 ? nightsRaw : undefined,
      total_room_fee: totalRoomFee ?? undefined,
      paid_price: paidPrice,
      is_cancelled: isCancelled,
    };
  }

  private toString(value: unknown): string {
    if (value === null || value === undefined) {
      return '';
    }

    return String(value).trim();
  }

  private toNumber(value: unknown): number | null {
    if (value === null || value === undefined || value === '') {
      return null;
    }

    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  private normalizeDate(value: unknown): string {
    if (value === null || value === undefined || value === '') {
      return '';
    }

    if (value instanceof Date) {
      return value.toISOString().slice(0, 10);
    }

    if (typeof value === 'number') {
      const parsed = XLSX.SSF.parse_date_code(value);
      if (!parsed) {
        return '';
      }
      const month = String(parsed.m).padStart(2, '0');
      const day = String(parsed.d).padStart(2, '0');
      return `${parsed.y}-${month}-${day}`;
    }

    const text = String(value).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(text)) {
      return text.slice(0, 10);
    }

    const timestamp = Date.parse(text);
    if (!Number.isNaN(timestamp)) {
      return new Date(timestamp).toISOString().slice(0, 10);
    }

    return '';
  }
}

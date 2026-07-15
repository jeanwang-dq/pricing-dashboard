import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';

import { AnalysisDatasetConfig } from '../models/analysis-dataset.model';
import { AnalysisRow } from '../models/analysis-row.model';

interface RawAnalysisRow {
  hotel?: string;
  checkin_date: string;
  book_date: string;
  channel: string;
  push_price?: number | null;
  market_price?: number | null;
  paid_price?: number | null;
  price_distortion_index?: number | null;
  discount_leakage?: number | null;
  revenue_accuracy?: number | null;
  order_id?: string;
  room_type?: string;
  room_type_x?: string;
  order_status?: string;
  push_date?: string | null;
  snapshot_date?: string;
  push_vs_paid_pct?: number | null;
  market_vs_paid_pct?: number | null;
  is_official?: number;
}

@Injectable({ providedIn: 'root' })
export class PricingDataService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = 'assets/mock/advanced-analytics';
  private readonly catalogUrl = `${this.baseUrl}/datasets.json`;

  getDatasetCatalog(): Observable<AnalysisDatasetConfig[]> {
    return this.http.get<AnalysisDatasetConfig[]>(this.catalogUrl);
  }

  getAnalysisData(dataset: AnalysisDatasetConfig): Observable<AnalysisRow[]> {
    return this.http
      .get<RawAnalysisRow[]>(`${this.baseUrl}/${dataset.dataFile}`)
      .pipe(map((rows) => rows.map((row) => this.normalizeRow(row, dataset))));
  }

  private normalizeRow(row: RawAnalysisRow, dataset: AnalysisDatasetConfig): AnalysisRow {
    return {
      hotel: row.hotel?.trim() || dataset.hotelName,
      hotelId: dataset.hotelId,
      checkin_date: row.checkin_date,
      book_date: row.book_date,
      channel: row.channel,
      room_type: row.room_type ?? row.room_type_x,
      order_id: row.order_id,
      order_status: row.order_status,
      push_date: row.push_date,
      snapshot_date: row.snapshot_date,
      push_price: row.push_price ?? null,
      market_price: row.market_price ?? null,
      paid_price: row.paid_price ?? null,
      price_distortion_index: row.price_distortion_index ?? null,
      discount_leakage: row.discount_leakage ?? null,
      revenue_accuracy: row.revenue_accuracy ?? null,
      push_vs_paid_pct: row.push_vs_paid_pct ?? null,
      market_vs_paid_pct: row.market_vs_paid_pct ?? null,
      is_official: row.is_official,
    };
  }
}

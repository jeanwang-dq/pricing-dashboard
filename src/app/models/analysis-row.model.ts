export interface AnalysisRow {
  hotel: string;
  hotelId?: string;
  checkin_date: string;
  book_date: string;
  channel: string;
  push_price: number | null;
  market_price: number | null;
  paid_price: number | null;
  price_distortion_index: number | null;
  discount_leakage: number | null;
  revenue_accuracy: number | null;
  order_id?: string;
  room_type?: string;
  order_status?: string;
  push_date?: string | null;
  snapshot_date?: string;
  push_vs_paid_pct?: number | null;
  market_vs_paid_pct?: number | null;
  is_official?: number;
}

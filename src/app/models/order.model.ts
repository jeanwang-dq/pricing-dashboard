export interface Order {
  booking_id: string;
  hotel: string;
  book_date: string;
  checkin_date: string;
  channel: string;
  room_type: string;
  nights?: number;
  total_room_fee?: number;
  /** Per-night room rate (ADR). */
  paid_price: number;
  is_cancelled: boolean;
}

/** Total booking revenue (original 房費 before per-night normalization). */
export function getOrderTotalRevenue(order: Order): number {
  if (order.is_cancelled) {
    return 0;
  }
  if (order.total_room_fee != null && order.total_room_fee > 0) {
    return order.total_room_fee;
  }
  return order.paid_price * (order.nights ?? 1);
}

/** Raw row shape from analysis_dataset.json before mapping to Order. */
export interface OrderDatasetRow {
  order_id?: string;
  booking_id?: string;
  hotel: string;
  book_date: string;
  checkin_date: string;
  channel: string;
  room_type: string;
  nights?: number;
  total_room_fee?: number;
  paid_price: number;
  is_cancelled?: boolean;
}

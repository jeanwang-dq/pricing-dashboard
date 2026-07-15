import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const orders = JSON.parse(
  readFileSync(join(root, 'src/assets/mock/core_analytics/orders.json'), 'utf8'),
);

const OFFICIAL_CHANNEL = 'Hexa';

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function avg(values) {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function pct(n, d) {
  return d ? `${((n / d) * 100).toFixed(1)}%` : '0.0%';
}

function buildLookup(ordersSubset, keyFn) {
  const map = new Map();
  for (const order of ordersSubset) {
    const key = keyFn(order);
    const bucket = map.get(key) ?? [];
    bucket.push(order.paid_price);
    map.set(key, bucket);
  }
  const medians = new Map();
  for (const [key, prices] of map) {
    medians.set(key, median(prices));
  }
  return medians;
}

function estimateOfficialPrice(order, lookups) {
  const strategies = [
    { name: 'date_room', value: lookups.dateRoom.get(`${order.checkin_date}|${order.room_type}`) },
    {
      name: 'month_room',
      value: lookups.monthRoom.get(`${order.checkin_date.slice(0, 7)}|${order.room_type}`),
    },
    { name: 'room', value: lookups.room.get(order.room_type) },
    { name: 'global', value: lookups.global },
  ];

  for (const strategy of strategies) {
    if (strategy.value != null) {
      return { officialPrice: strategy.value, source: strategy.name };
    }
  }
  return { officialPrice: null, source: 'missing' };
}

const hexaOrders = orders.filter((order) => order.channel === OFFICIAL_CHANNEL);
const lookups = {
  dateRoom: buildLookup(hexaOrders, (order) => `${order.checkin_date}|${order.room_type}`),
  monthRoom: buildLookup(hexaOrders, (order) => `${order.checkin_date.slice(0, 7)}|${order.room_type}`),
  room: buildLookup(hexaOrders, (order) => order.room_type),
  global: median(hexaOrders.map((order) => order.paid_price)),
};

const enriched = orders.map((order) => {
  const estimate = estimateOfficialPrice(order, lookups);
  const officialPrice = estimate.officialPrice;
  const gap = officialPrice == null ? null : order.paid_price - officialPrice;
  const gapPct = officialPrice ? (gap / officialPrice) * 100 : null;
  return {
    ...order,
    officialPrice,
    officialPriceSource: estimate.source,
    otaPriceGap: gap,
    otaPriceGapPct: gapPct,
  };
});

const sourceCounts = enriched.reduce((acc, row) => {
  acc[row.officialPriceSource] = (acc[row.officialPriceSource] ?? 0) + 1;
  return acc;
}, {});

const hexaRows = enriched.filter((row) => row.channel === OFFICIAL_CHANNEL);
const otaRows = enriched.filter((row) => row.channel !== OFFICIAL_CHANNEL);
const directRows = enriched.filter((row) => row.officialPriceSource === 'date_room');

function summarizeGap(rows) {
  const gaps = rows.map((row) => row.otaPriceGap).filter((value) => value != null);
  const gapPcts = rows.map((row) => row.otaPriceGapPct).filter((value) => value != null);
  return {
    count: gaps.length,
    avgGap: avg(gaps),
    medianGap: median(gaps),
    avgGapPct: avg(gapPcts),
    medianGapPct: median(gapPcts),
    negativeShare: gaps.length ? gaps.filter((value) => value < 0).length / gaps.length : 0,
  };
}

const hexaOnDirect = hexaRows.filter(
  (row) => row.officialPriceSource === 'date_room' && row.officialPrice != null,
);
const otaOnDirect = otaRows.filter(
  (row) => row.officialPriceSource === 'date_room' && row.officialPrice != null,
);

const hexaSelfCheck = hexaOnDirect.map((row) => ({
  gap: row.paid_price - row.officialPrice,
  absGapPct: Math.abs((row.paid_price - row.officialPrice) / row.officialPrice) * 100,
}));

const roomCoverage = [...new Set(orders.map((order) => order.room_type))].map((roomType) => {
  const rows = enriched.filter((row) => row.room_type === roomType);
  const direct = rows.filter((row) => row.officialPriceSource === 'date_room').length;
  return {
    roomType,
    total: rows.length,
    direct,
    directPct: rows.length ? direct / rows.length : 0,
  };
});

const monthCoverage = [...new Set(orders.map((order) => order.checkin_date.slice(0, 7)))]
  .sort()
  .map((month) => {
    const rows = enriched.filter((row) => row.checkin_date.startsWith(month));
    const direct = rows.filter((row) => row.officialPriceSource === 'date_room').length;
    return {
      month,
      total: rows.length,
      direct,
      directPct: rows.length ? direct / rows.length : 0,
    };
  });

console.log('=== Official Price Proxy Quality Report ===');
console.log(`Orders: ${orders.length}`);
console.log(`Hexa orders: ${hexaOrders.length}`);
console.log('');
console.log('Coverage by estimation source:');
for (const [source, count] of Object.entries(sourceCounts).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${source}: ${count} (${pct(count, orders.length)})`);
}
console.log('');
console.log('Direct date+room coverage (best quality):');
console.log(`  all orders: ${directRows.length}/${orders.length} (${pct(directRows.length, orders.length)})`);
console.log(`  OTA orders: ${otaOnDirect.length}/${otaRows.length} (${pct(otaOnDirect.length, otaRows.length)})`);
console.log('');
console.log('Gap summary (paid_price - official_price):');
console.log('  all:', summarizeGap(enriched));
console.log('  OTA:', summarizeGap(otaRows));
console.log('  Hexa:', summarizeGap(hexaRows));
console.log('');
console.log('Hexa self-check on direct date+room rows:');
console.log(`  rows: ${hexaSelfCheck.length}`);
console.log(`  median abs gap: ${median(hexaSelfCheck.map((row) => Math.abs(row.gap)))?.toFixed(1)}`);
console.log(`  median abs gap %: ${median(hexaSelfCheck.map((row) => row.absGapPct))?.toFixed(1)}%`);
console.log(`  within 5%: ${pct(hexaSelfCheck.filter((row) => row.absGapPct <= 5).length, hexaSelfCheck.length)}`);
console.log(`  within 10%: ${pct(hexaSelfCheck.filter((row) => row.absGapPct <= 10).length, hexaSelfCheck.length)}`);
console.log('');
console.log('Room type direct coverage (top 8 by volume):');
for (const row of [...roomCoverage].sort((a, b) => b.total - a.total).slice(0, 8)) {
  console.log(`  ${row.roomType}: ${row.direct}/${row.total} (${pct(row.direct, row.total)})`);
}
console.log('');
console.log('Month direct coverage:');
for (const row of monthCoverage) {
  console.log(`  ${row.month}: ${row.direct}/${row.total} (${pct(row.direct, row.total)})`);
}

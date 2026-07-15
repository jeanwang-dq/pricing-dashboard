import { readFileSync, writeFileSync } from 'node:fs';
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

function quartileBounds(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const pick = (p) => sorted[Math.floor(sorted.length * p)] ?? sorted[0];
  return { q1: pick(0.25), q2: pick(0.5), q3: pick(0.75), min: sorted[0], max: sorted[sorted.length - 1] };
}

function buildTierALookup() {
  const buckets = new Map();
  for (const order of orders.filter((row) => row.channel === OFFICIAL_CHANNEL)) {
    const key = `${order.checkin_date}|${order.room_type}`;
    const prices = buckets.get(key) ?? [];
    prices.push(order.paid_price);
    buckets.set(key, prices);
  }

  const lookup = new Map();
  for (const [key, prices] of buckets) {
    lookup.set(key, {
      officialPrice: median(prices),
      hexaCount: prices.length,
    });
  }
  return lookup;
}

function enrichTierA(lookup) {
  return orders
    .map((order) => {
      const key = `${order.checkin_date}|${order.room_type}`;
      const ref = lookup.get(key);
      if (!ref) return null;
      const officialPrice = ref.officialPrice;
      const otaPriceGap = order.paid_price - officialPrice;
      return {
        bookingId: order.booking_id,
        checkinDate: order.checkin_date,
        roomType: order.room_type,
        channel: order.channel,
        paidPrice: order.paid_price,
        officialPrice,
        otaPriceGap,
        hexaCount: ref.hexaCount,
        isHexa: order.channel === OFFICIAL_CHANNEL,
      };
    })
    .filter(Boolean);
}

function hexaShare(rows) {
  if (!rows.length) return null;
  return rows.filter((row) => row.isHexa).length / rows.length;
}

function summarizeGapBins(rows) {
  const bins = [
    { label: '≤ -200', test: (row) => row.otaPriceGap <= -200 },
    { label: '-200 ~ -100', test: (row) => row.otaPriceGap > -200 && row.otaPriceGap <= -100 },
    { label: '-100 ~ -50', test: (row) => row.otaPriceGap > -100 && row.otaPriceGap <= -50 },
    { label: '-50 ~ 0', test: (row) => row.otaPriceGap > -50 && row.otaPriceGap <= 0 },
    { label: '> 0', test: (row) => row.otaPriceGap > 0 },
  ];

  return bins.map((bin) => {
    const subset = rows.filter(bin.test);
    return {
      label: bin.label,
      count: subset.length,
      hexaShare: hexaShare(subset),
      avgOfficialPrice: avg(subset.map((row) => row.officialPrice)),
      avgPaidPrice: avg(subset.map((row) => row.paidPrice)),
    };
  });
}

function summarizeOfficialPriceBins(rows) {
  const bounds = quartileBounds(rows.map((row) => row.officialPrice));
  const bins = [
    { label: `≤ Q1 (${bounds.q1})`, test: (row) => row.officialPrice <= bounds.q1 },
    {
      label: `Q1–Q2 (${bounds.q1}–${bounds.q2})`,
      test: (row) => row.officialPrice > bounds.q1 && row.officialPrice <= bounds.q2,
    },
    {
      label: `Q2–Q3 (${bounds.q2}–${bounds.q3})`,
      test: (row) => row.officialPrice > bounds.q2 && row.officialPrice <= bounds.q3,
    },
    { label: `> Q3 (${bounds.q3})`, test: (row) => row.officialPrice > bounds.q3 },
  ];

  return bins.map((bin) => {
    const subset = rows.filter(bin.test);
    return {
      label: bin.label,
      count: subset.length,
      hexaShare: hexaShare(subset),
      avgGap: avg(subset.map((row) => row.otaPriceGap)),
    };
  });
}

function analyzeGapFixedOfficialPriceChange(rows) {
  const nearZeroGap = rows.filter((row) => row.otaPriceGap > -50 && row.otaPriceGap <= 0);
  const bounds = quartileBounds(nearZeroGap.map((row) => row.officialPrice));
  if (!nearZeroGap.length) {
    return { note: '樣本不足', groups: [] };
  }

  const low = nearZeroGap.filter((row) => row.officialPrice <= bounds.q2);
  const high = nearZeroGap.filter((row) => row.officialPrice > bounds.q2);
  return {
    note: '固定價差接近官網（-50 ~ 0 元）時，比較官網參考價高低',
    groups: [
      {
        label: `較低官網參考價（≤ ${bounds.q2}）`,
        count: low.length,
        hexaShare: hexaShare(low),
        avgOfficialPrice: avg(low.map((row) => row.officialPrice)),
        avgGap: avg(low.map((row) => row.otaPriceGap)),
      },
      {
        label: `較高官網參考價（> ${bounds.q2}）`,
        count: high.length,
        hexaShare: hexaShare(high),
        avgOfficialPrice: avg(high.map((row) => row.officialPrice)),
        avgGap: avg(high.map((row) => row.otaPriceGap)),
      },
    ],
  };
}

function analyzeOfficialPriceDropSimulation(rows) {
  const otaRows = rows.filter((row) => !row.isHexa);
  const gapBounds = quartileBounds(otaRows.map((row) => row.otaPriceGap));
  const midGap = otaRows.filter(
    (row) => row.otaPriceGap > gapBounds.q1 && row.otaPriceGap <= gapBounds.q3,
  );
  const bounds = quartileBounds(midGap.map((row) => row.officialPrice));

  const lowOfficial = midGap.filter((row) => row.officialPrice <= bounds.q2);
  const highOfficial = midGap.filter((row) => row.officialPrice > bounds.q2);

  return {
    note: '在 OTA 訂單中，固定中等價差區間時，比較官網參考價高/低',
    gapRange: `${gapBounds.q1} ~ ${gapBounds.q3}`,
    groups: [
      {
        label: `較低官網參考價（≤ ${bounds.q2}）`,
        count: lowOfficial.length,
        hexaShare: hexaShare(lowOfficial),
        avgOfficialPrice: avg(lowOfficial.map((row) => row.officialPrice)),
        avgGap: avg(lowOfficial.map((row) => row.otaPriceGap)),
      },
      {
        label: `較高官網參考價（> ${bounds.q2}）`,
        count: highOfficial.length,
        hexaShare: hexaShare(highOfficial),
        avgOfficialPrice: avg(highOfficial.map((row) => row.officialPrice)),
        avgGap: avg(highOfficial.map((row) => row.otaPriceGap)),
      },
    ],
  };
}

function buildHeatmap(rows) {
  const officialBounds = quartileBounds(rows.map((row) => row.officialPrice));
  const gapBounds = quartileBounds(rows.map((row) => row.otaPriceGap));

  const officialBins = [
    (row) => row.officialPrice <= officialBounds.q2,
    (row) => row.officialPrice > officialBounds.q2,
  ];
  const gapBins = [
    (row) => row.otaPriceGap <= gapBounds.q2,
    (row) => row.otaPriceGap > gapBounds.q2,
  ];

  const cells = [];
  const labels = [
    ['低官網價 + 大 OTA 價差', '低官網價 + 小 OTA 價差'],
    ['高官網價 + 大 OTA 價差', '高官網價 + 小 OTA 價差'],
  ];

  for (let i = 0; i < officialBins.length; i += 1) {
    for (let j = 0; j < gapBins.length; j += 1) {
      const subset = rows.filter((row) => officialBins[i](row) && gapBins[j](row));
      cells.push({
        label: labels[i][j],
        count: subset.length,
        hexaShare: hexaShare(subset),
        avgOfficialPrice: avg(subset.map((row) => row.officialPrice)),
        avgGap: avg(subset.map((row) => row.otaPriceGap)),
      });
    }
  }
  return cells;
}

const lookup = buildTierALookup();
const tierA = enrichTierA(lookup);
const tierAKeys = [...lookup.keys()];
const hexaOrders = tierA.filter((row) => row.isHexa);
const otaOrders = tierA.filter((row) => !row.isHexa);

const report = {
  generatedAt: new Date().toISOString(),
  summary: {
    totalOrders: orders.length,
    tierAOrders: tierA.length,
    tierACoverage: tierA.length / orders.length,
    tierAKeys: tierAKeys.length,
    hexaInTierA: hexaOrders.length,
    otaInTierA: otaOrders.length,
  },
  featureStats: {
    officialPrice: {
      min: Math.min(...tierA.map((row) => row.officialPrice)),
      max: Math.max(...tierA.map((row) => row.officialPrice)),
      median: median(tierA.map((row) => row.officialPrice)),
    },
    otaPriceGap: {
      hexaMedian: median(hexaOrders.map((row) => row.otaPriceGap)),
      otaMedian: median(otaOrders.map((row) => row.otaPriceGap)),
      hexaAvg: avg(hexaOrders.map((row) => row.otaPriceGap)),
      otaAvg: avg(otaOrders.map((row) => row.otaPriceGap)),
    },
  },
  gapBins: summarizeGapBins(tierA),
  officialPriceBins: summarizeOfficialPriceBins(tierA),
  gapNearZeroOfficialPrice: analyzeGapFixedOfficialPriceChange(tierA),
  otaMidGapOfficialPrice: analyzeOfficialPriceDropSimulation(tierA),
  heatmap: buildHeatmap(tierA),
  intuitionChecks: [],
};

const gapNearZero = report.gapNearZeroOfficialPrice.groups;
if (gapNearZero.length === 2) {
  const [low, high] = gapNearZero;
  report.intuitionChecks.push({
    question: '價差接近 0 時，較低官網參考價是否對應較高 Hexa 占比？',
    result:
      low.hexaShare != null && high.hexaShare != null && low.hexaShare > high.hexaShare
        ? '符合直覺'
        : '不符合直覺或樣本不足',
    detail: `低官網價 Hexa ${pct(low.hexaShare * low.count, low.count)} vs 高官網價 ${pct(high.hexaShare * high.count, high.count)}`,
    low,
    high,
  });
}

const heatSmallGap = report.heatmap.find((cell) => cell.label.includes('小 OTA 價差'));
const heatLargeGap = report.heatmap.find((cell) => cell.label.includes('大 OTA 價差'));
if (heatSmallGap && heatLargeGap) {
  report.intuitionChecks.push({
    question: 'OTA 價差較小（接近官網）時，Hexa 占比是否較高？',
    result:
      heatSmallGap.hexaShare != null &&
      heatLargeGap.hexaShare != null &&
      heatSmallGap.hexaShare > heatLargeGap.hexaShare
        ? '符合直覺'
        : '不符合直覺',
    smallGap: heatSmallGap,
    largeGap: heatLargeGap,
  });
}

const gapBinNearZero = report.gapBins.find((bin) => bin.label === '-50 ~ 0');
const gapBinVeryNegative = report.gapBins.find((bin) => bin.label === '≤ -200');
if (gapBinNearZero && gapBinVeryNegative) {
  report.intuitionChecks.push({
    question: '成交價越接近官網參考價，Hexa 占比是否越高？',
    result:
      gapBinNearZero.hexaShare > gapBinVeryNegative.hexaShare ? '符合直覺' : '不符合直覺',
    nearZero: gapBinNearZero,
    veryNegative: gapBinVeryNegative,
  });
}

const outputPath = join(root, 'scripts/output/pricing-features-validation.json');
writeFileSync(outputPath, JSON.stringify(report, null, 2));

console.log('=== Pricing Features Validation (Tier A only) ===');
console.log(`Tier A coverage: ${tierA.length}/${orders.length} (${pct(tierA.length, orders.length)})`);
console.log(`Unique date+room keys: ${tierAKeys.length}`);
console.log('');
console.log('Feature stats:');
console.log(`  official_price median: ${report.featureStats.officialPrice.median}`);
console.log(`  ota_price_gap Hexa median: ${report.featureStats.otaPriceGap.hexaMedian}`);
console.log(`  ota_price_gap OTA median: ${report.featureStats.otaPriceGap.otaMedian}`);
console.log('');
console.log('Hexa share by ota_price_gap:');
for (const bin of report.gapBins) {
  console.log(
    `  ${bin.label}: n=${bin.count}, Hexa=${pct((bin.hexaShare ?? 0) * bin.count, bin.count)}, avgOfficial=${bin.avgOfficialPrice?.toFixed(0)}, avgPaid=${bin.avgPaidPrice?.toFixed(0)}`,
  );
}
console.log('');
console.log('Hexa share by official_price quartile:');
for (const bin of report.officialPriceBins) {
  console.log(
    `  ${bin.label}: n=${bin.count}, Hexa=${pct((bin.hexaShare ?? 0) * bin.count, bin.count)}, avgGap=${bin.avgGap?.toFixed(0)}`,
  );
}
console.log('');
console.log('Heatmap (official_price x ota_price_gap):');
for (const cell of report.heatmap) {
  console.log(
    `  ${cell.label}: n=${cell.count}, Hexa=${pct((cell.hexaShare ?? 0) * cell.count, cell.count)}, avgOfficial=${cell.avgOfficialPrice?.toFixed(0)}, avgGap=${cell.avgGap?.toFixed(0)}`,
  );
}
console.log('');
console.log('Intuition checks:');
for (const check of report.intuitionChecks) {
  console.log(`  [${check.result}] ${check.question}`);
}
console.log('');
console.log(`Full report: ${outputPath}`);

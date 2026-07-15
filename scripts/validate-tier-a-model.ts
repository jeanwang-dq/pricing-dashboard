import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { RandomForestClassifier } from '../src/app/ml/random-forest-classifier';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const orders = JSON.parse(
  readFileSync(join(root, 'src/assets/mock/core_analytics/orders.json'), 'utf8'),
) as Array<{
  channel: string;
  checkin_date: string;
  book_date: string;
  room_type: string;
  paid_price: number;
}>;

const OFFICIAL = 'Hexa';
const SEED = 42;
const PRICE_DROP = 200;

function median(values: number[]) {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function buildCatalog() {
  const buckets = new Map<string, number[]>();
  for (const o of orders.filter((r) => r.channel === OFFICIAL)) {
    const k = `${o.checkin_date}|${o.room_type}`;
    const prices = buckets.get(k) ?? [];
    prices.push(o.paid_price);
    buckets.set(k, prices);
  }
  return [...buckets.entries()].map(([key, prices]) => {
    const [checkinDate, roomType] = key.split('|');
    const officialPrice = median(prices);
    const otaGaps = orders
      .filter(
        (r) =>
          r.checkin_date === checkinDate && r.room_type === roomType && r.channel !== OFFICIAL,
      )
      .map((r) => r.paid_price - officialPrice);
    return {
      checkinDate,
      roomType,
      officialPrice,
      hexaCount: prices.length,
      defaultOtaPriceGap: otaGaps.length ? median(otaGaps) : -100,
    };
  });
}

type Enriched = {
  channel: string;
  leadTime: number;
  month: number;
  weekday: number;
  isWeekend: number;
  roomType: string;
  paidPrice: number;
  officialPrice: number;
  otaPriceGap: number;
};

function enrichTierA(catalog: ReturnType<typeof buildCatalog>): Enriched[] {
  const lookup = new Map(catalog.map((c) => [`${c.checkinDate}|${c.roomType}`, c]));
  return orders
    .map((o) => {
      const ref = lookup.get(`${o.checkin_date}|${o.room_type}`);
      if (!ref) return null;
      const checkin = new Date(`${o.checkin_date}T12:00:00`);
      const book = new Date(`${o.book_date}T12:00:00`);
      return {
        channel: o.channel,
        leadTime: Math.max(0, Math.round((checkin.getTime() - book.getTime()) / 86400000)),
        month: checkin.getMonth() + 1,
        weekday: checkin.getDay(),
        isWeekend: [0, 6].includes(checkin.getDay()) ? 1 : 0,
        roomType: o.room_type,
        paidPrice: o.paid_price,
        officialPrice: ref.officialPrice,
        otaPriceGap: o.paid_price - ref.officialPrice,
      };
    })
    .filter((row): row is Enriched => row != null);
}

function hexaProb(classifier: RandomForestClassifier, channels: string[], vector: number[]) {
  const probs = classifier.predictProba([vector], channels.length)[0];
  const hexaIdx = channels.indexOf(OFFICIAL);
  return hexaIdx >= 0 ? probs[hexaIdx] : 0;
}

const catalog = buildCatalog();
const tierA = enrichTierA(catalog);
const channels = [...new Set(tierA.map((r) => r.channel))].sort();
const chMap = new Map(channels.map((c, i) => [c, i]));
const rmMap = new Map([...new Set(tierA.map((r) => r.roomType))].sort().map((r, i) => [r, i]));
const labels = tierA.map((r) => chMap.get(r.channel)!);

const indices = tierA.map((_, i) => i);
let state = SEED;
const rnd = () => {
  state = (state * 16807) % 2147483647;
  return (state - 1) / 2147483646;
};
for (let i = indices.length - 1; i > 0; i -= 1) {
  const j = Math.floor(rnd() * (i + 1));
  [indices[i], indices[j]] = [indices[j], indices[i]];
}
const train = indices.slice(0, Math.floor(indices.length * 0.8));

const trainOldX = train.map((i) => {
  const row = tierA[i];
  return [
    row.leadTime,
    row.month,
    row.weekday,
    row.isWeekend,
    0,
    0,
    rmMap.get(row.roomType) ?? 0,
    row.paidPrice,
  ];
});
const trainNewX = train.map((i) => {
  const row = tierA[i];
  return [
    row.leadTime,
    row.month,
    row.weekday,
    row.isWeekend,
    0,
    0,
    rmMap.get(row.roomType) ?? 0,
    row.officialPrice,
    row.otaPriceGap,
  ];
});
const trainY = train.map((i) => labels[i]);

const oldClf = new RandomForestClassifier({ seed: SEED, nEstimators: 100, maxFeatures: 0.8 });
const newClf = new RandomForestClassifier({ seed: SEED, nEstimators: 100, maxFeatures: 0.8 });
oldClf.train(trainOldX, trainY);
newClf.train(trainNewX, trainY);

const ref =
  catalog.find((c) => c.hexaCount >= 2 && c.roomType.includes('純捷雙人客房 HD')) ?? catalog[0];
const checkin = new Date(`${ref.checkinDate}T12:00:00`);
const sample = tierA.find((r) => r.roomType === ref.roomType && r.officialPrice === ref.officialPrice)!;
const baseOfficial = ref.officialPrice;
const gap = 0;
const rmIdx = rmMap.get(ref.roomType) ?? 0;
const weekday = checkin.getDay();
const isWeekend = [0, 6].includes(weekday) ? 1 : 0;

const common = [sample.leadTime, checkin.getMonth() + 1, weekday, isWeekend, 0, 0, rmIdx];
const oldBase = [...common, baseOfficial];
const oldDrop = [...common, baseOfficial - PRICE_DROP];
const newBase = [...common, baseOfficial, gap];
const newDrop = [...common, baseOfficial - PRICE_DROP, gap];

const oldDelta = hexaProb(oldClf, channels, oldDrop) - hexaProb(oldClf, channels, oldBase);
const newDelta = hexaProb(newClf, channels, newDrop) - hexaProb(newClf, channels, newBase);
const passed =
  newDelta * 100 > oldDelta * 100 && Math.abs(newDelta * 100) < Math.abs(oldDelta * 100) * 0.2;

console.log(
  JSON.stringify(
    {
      tierASize: tierA.length,
      reference: ref,
      scenarioGap: gap,
      oldModel: { hexaDeltaPct: oldDelta * 100 },
      newModel: { hexaDeltaPct: newDelta * 100 },
      passed,
    },
    null,
    2,
  ),
);
console.log(`\nValidation ${passed ? 'PASSED' : 'FAILED'}`);

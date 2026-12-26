// Отчёты: за день, 7 и 30 дней
import { allRecords, getDay, removeKey, saveDay, savedDays } from "./store.mjs";
import { sum, tashkent } from "./menu.mjs";
import { button } from "./buttons.mjs";

const KEEP_DAYS = 14;    // более старые записи удаляем, остаются только итоги дней
const DAILY = "22:10";   // когда приходит вечерний отчёт
const DAY_MS = 86400000;
const dayAgo = (n) => tashkent(Date.now() - n * DAY_MS).day;
const show = (day) => day.split("-").reverse().join(".");

export const reportButtons = (now) => [[["1", "Сегодня"], ["7", "7 дней"], ["30", "30 дней"]].map(([d, t]) => button(t, "r:" + d, d === now ? "primary" : ""))];

// Итоги по списку записей. Пары — [количество, сумма]
function statsOf(recs) {
  const s = { n: 0, sum: 0, tip: 0, cash: [0, 0], card: [0, 0], hand: [0, 0], people: {}, lost: 0, waiting: 0, calls: 0, svc: 0, items: {}, hours: {}, rate: [0, 0] };
  const plus = (p, x) => { p[0]++; p[1] += x; };
  for (const r of recs) {
    if (r.type === "call") s.calls++;
    else if (r.type === "service") s.svc++;
    else if (r.st === "cancel") s.lost++;
    else {
      s.n++; s.sum += r.sum; s.tip += r.tip;
      plus(r.pay === "card" ? s.card : s.cash, r.sum + r.tip);
      if (r.by) { plus(s.hand, r.sum); plus(s.people[r.by] = s.people[r.by] || [0, 0], r.sum); }
      if (r.st === "new") s.waiting++;
      if (r.rate) plus(s.rate, r.rate.s);
      const { hour } = tashkent(r.t);
      s.hours[hour] = (s.hours[hour] || 0) + 1;
      r.items.forEach(([name, q]) => { s.items[name] = (s.items[name] || 0) + q; });
    }
  }
  return s;
}
const pairs = (a, b) => a.map((x, i) => x + b[i]);
const mix = (a, b, f) => { const out = { ...a }; for (const k in b) out[k] = k in out ? f(out[k], b[k]) : b[k]; return out; };
const merge = (a, b) => mix(a, b, (x, y) => (Array.isArray(x) ? pairs(x, y) : typeof x === "object" ? mix(x, y, (p, q) => (Array.isArray(p) ? pairs(p, q) : p + q)) : x + y));
const top = (s, n) => Object.entries(s.items).sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, q], i) => `${i + 1}. ${name}: ${q}`);
const lines = (s) => [
  ...(s.hand[0] ? [
    `  через сайт: ${s.n - s.hand[0]} · ${sum(s.sum - s.hand[1])}`,
    `  записал персонал: ${s.hand[0]} · ${sum(s.hand[1])}`,
    ...Object.entries(s.people).map(([n, [q, x]]) => `    ${n}: ${q} · ${sum(x)}`),
  ] : []),
  `💵 Наличными: ${s.cash[0]} · ${sum(s.cash[1])}`,
  `💳 Картой: ${s.card[0]} · ${sum(s.card[1])}`,
  ...(s.tip ? [`Чаевые (уже в оплате): ${sum(s.tip)}`] : []),
  ...(s.lost ? [`❌ Отменено: ${s.lost}`] : []),
];
const asks = (s) => [
  ...(s.calls ? [`Вызовов официанта: ${s.calls}`] : []),
  ...(s.svc ? [`Просьб в номер: ${s.svc}`] : []),
  ...(s.rate[0] ? [`⭐ Средняя оценка: ${(s.rate[1] / s.rate[0]).toFixed(1).replace(".", ",")} (${s.rate[0]})`] : []),
];

export async function report(cleanup, records) {
  const { day, time } = tashkent(), all = records || await allRecords();
  if (cleanup) await keepDays(all);
  const s = statsOf(all.map((x) => x.rec).filter((r) => tashkent(r.t).day === day));
  const title = `📊 Отчёт за ${show(day)} (на ${time})`;
  // Записанное вчера после вечернего отчёта, чтобы оно не потерялось
  const before = dayAgo(1), late = statsOf(all.map((x) => x.rec).filter((r) => tashkent(r.t).day === before && tashkent(r.t).time > DAILY));
  const more = [...asks(s), ...(late.n ? [`Вчера после отчёта: ${late.n} на ${sum(late.sum)}`] : [])];
  if (!s.n && !s.lost) return [title, "", "Заказов не было", ...more].join("\n");
  return [
    title, "",
    `Заказов: ${s.n} на ${sum(s.sum)}`,
    ...lines(s),
    ...(s.waiting ? [`⚠️ Не приняты кнопкой: ${s.waiting}`] : []),
    ...more,
    ...(s.n ? ["", "Чаще всего заказывали:", ...top(s, 5)] : []),
  ].join("\n");
}

// Записи хранятся 14 дней, самый старый день может быть уже неполным: берём его итог из сохранённых
const byDays = (all, from = dayAgo(KEEP_DAYS - 1)) => {
  const out = {};
  for (const { rec } of all) { const { day } = tashkent(rec.t); if (day >= from) (out[day] = out[day] || []).push(rec); }
  return out;
};
async function keepDays(all) {
  const days = byDays(all, ""), have = new Set(await savedDays()), fresh = dayAgo(3);
  await Promise.all(Object.keys(days).filter((d) => d >= fresh || !have.has(d)).map((d) => saveDay(d, statsOf(days[d]))));
  const old = dayAgo(KEEP_DAYS);
  await Promise.all(all.filter((x) => tashkent(x.rec.t).day < old).slice(0, 200).map((x) => removeKey(x.key)));
}

export async function periodReport(count) {
  const all = await allRecords(), live = byDays(all), have = new Set(await savedDays());
  const days = (await Promise.all(Array.from({ length: count }, (_, i) => dayAgo(count - 1 - i)).map(async (d) => [d, live[d] ? statsOf(live[d]) : have.has(d) ? await getDay(d) : null]))).filter((x) => x[1]);
  const title = `📊 ${count} дней: ${show(dayAgo(count - 1)).slice(0, 5)} – ${show(dayAgo(0))}`;
  const s = days.reduce((a, [, x]) => merge(a, x), statsOf([]));
  if (!s.n) return [title, "", "Заказов не было", ...asks(s)].join("\n");
  const busy = Object.entries(s.hours).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([h, n]) => `${h}:00–${Number(h) + 1}:00 (${n})`);
  const good = days.filter(([, x]) => x.n), best = [...good].sort((a, b) => b[1].sum - a[1].sum)[0];
  return [
    title,
    ...(days[0][0] > dayAgo(count - 1) ? [`Данные есть с ${show(days[0][0])}`] : []), "",
    `Заказов: ${s.n} на ${sum(s.sum)}`,
    `Средний заказ: ${sum(Math.round(s.sum / s.n / 1000) * 1000)}`,
    ...lines(s), ...asks(s), "",
    `Лучший день: ${show(best[0])}, ${sum(best[1].sum)}`,
    `Больше всего заказов: ${busy.join(", ")}`,
    ...(count <= 7 ? ["", "По дням:", ...good.map(([d, x]) => `${show(d).slice(0, 5)}: ${x.n} · ${sum(x.sum)}`)] : []),
    "", "Чаще всего заказывали:", ...top(s, 10),
  ].join("\n");
}

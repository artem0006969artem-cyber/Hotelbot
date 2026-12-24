// Отчёт за день
import { allRecords, removeKey } from "./store.mjs";
import { sum, tashkent } from "./menu.mjs";

const KEEP_DAYS = 14;   // более старые записи удаляем

const DAILY = "22:10";   // когда приходит вечерний отчёт

export async function report(cleanup, records) {
  const { day, time } = tashkent(), all = records || await allRecords();
  if (cleanup) {
    const old = tashkent(Date.now() - KEEP_DAYS * 86400000).day;
    await Promise.all(all.filter((x) => tashkent(x.rec.t).day < old).slice(0, 200).map((x) => removeKey(x.key)));
  }
  const today = all.map((x) => x.rec).filter((r) => tashkent(r.t).day === day);
  const calls = today.filter((r) => r.type === "call").length;
  const orders = today.filter((r) => r.type === "order"), good = orders.filter((r) => r.st !== "cancel");
  const title = `📊 Отчёт за ${day.split("-").reverse().join(".")} (на ${time})`;
  // Записанное вчера после вечернего отчёта, чтобы оно не потерялось
  const before = tashkent(Date.now() - 86400000).day;
  const late = all.map((x) => x.rec).filter((r) => r.type === "order" && r.st !== "cancel" && tashkent(r.t).day === before && tashkent(r.t).time > DAILY);
  const callLine = [
    ...(calls ? [`Вызовов официанта: ${calls}`] : []),
    ...(late.length ? [`Вчера после отчёта: ${late.length} на ${sum(late.reduce((a, r) => a + r.sum, 0))}`] : []),
  ];
  if (!orders.length) return [title, "", "Заказов не было", ...callLine].join("\n");

  const add = (list, f) => list.reduce((a, r) => a + f(r), 0);
  const by = (p) => good.filter((r) => r.pay === p);
  const top = {};
  good.forEach((r) => r.items.forEach(([name, q]) => { top[name] = (top[name] || 0) + q; }));
  const best = Object.entries(top).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const hand = good.filter((r) => r.by), people = {};
  hand.forEach((r) => { const p = people[r.by] = people[r.by] || [0, 0]; p[0]++; p[1] += r.sum; });
  const site = good.filter((r) => !r.by);
  const tips = add(good, (r) => r.tip), lost = orders.length - good.length, waiting = good.filter((r) => r.st === "new").length;
  return [
    title, "",
    `Заказов: ${good.length} на ${sum(add(good, (r) => r.sum))}`,
    ...(hand.length ? [
      `  через сайт: ${site.length} · ${sum(add(site, (r) => r.sum))}`,
      `  записал персонал: ${hand.length} · ${sum(add(hand, (r) => r.sum))}`,
      ...Object.entries(people).map(([n, [q, x]]) => `    ${n}: ${q} · ${sum(x)}`),
    ] : []),
    `💵 Наличными: ${by("cash").length} · ${sum(add(by("cash"), (r) => r.sum + r.tip))}`,
    `💳 Картой: ${by("card").length} · ${sum(add(by("card"), (r) => r.sum + r.tip))}`,
    ...(tips ? [`Чаевые (уже в оплате): ${sum(tips)}`] : []),
    ...(lost ? [`❌ Отменено: ${lost}`] : []),
    ...(waiting ? [`⚠️ Не приняты кнопкой: ${waiting}`] : []),
    ...callLine,
    ...(best.length ? ["", "Чаще всего заказывали:", ...best.map(([n, q], i) => `${i + 1}. ${n}: ${q}`)] : []),
  ].join("\n");
}

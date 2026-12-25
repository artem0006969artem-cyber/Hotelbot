// Меню, комнаты и правила берём прямо из index.html, чтобы цены и названия менялись в одном месте
import { readFileSync } from "node:fs";
import { join } from "node:path";

function page() {
  for (const dir of [process.cwd(), process.env.LAMBDA_TASK_ROOT, "/var/task"].filter(Boolean)) {
    try { return readFileSync(join(dir, "index.html"), "utf8"); } catch {}
  }
  throw new Error("index.html not found");
}
function cut(s, from, to) {
  const a = s.indexOf(from), b = s.indexOf(to, a);
  if (a < 0 || b < 0) throw new Error("index.html: not found " + from);
  return s.slice(a, b);
}
const s = page();
const code = cut(s, "const FOOD = [", "const LI = ") + cut(s, "const RULES = ", "\n") + "\n" + cut(s, "const ROOMS = ", "const ROOM_HELLO") + cut(s, "const TEA_ING = ", "function ") + cut(s, "const MENU_ID = ", "const cart = ");
const { FOOD, DRINKS, NUTR, RULES, ROOMS, TEA_ING, MENU_ID } = new Function(code + "\nreturn { FOOD, DRINKS, NUTR, RULES, ROOMS, TEA_ING, MENU_ID };")();
export { RULES, ROOMS, MENU_ID };

const price = (p) => parseInt(String(p || "").replace(/\s/g, ""), 10) || 0;

// Разделы и позиции. base — номер на сайте («f1-0», «3-2»), key — постоянное имя для стоп-листа
export const SECTIONS = [[FOOD, "f"], [DRINKS, ""]].flatMap(([list, p]) => list.map((c, ci) => ({
  name: c.t[0],
  id: p + ci,
  items: c.items.map((it, ii) => ({
    base: `${p}${ci}-${ii}`,
    key: `${p}|${c.t[0]}|${it.n[0]}`,
    name: it.n[0],
    price: price(it.p),
    ing: p ? NUTR[ci][ii].ing.map((x) => x[0]) : TEA_ING[it.n[0]] || [],
  })),
})));
export const ITEMS = new Map(SECTIONS.flatMap((x) => x.items).map((i) => [i.base, i]));

// Время Ташкента (UTC+5, без перевода часов)
export function tashkent(t = Date.now()) {
  const d = new Date(t + 5 * 3600 * 1000).toISOString();
  return { day: d.slice(0, 10), time: d.slice(11, 16), hour: Number(d.slice(11, 13)) };
}
export function isOpen(t = Date.now(), guest) {
  const { hour } = tashkent(t);
  return (hour >= RULES.open && hour < RULES.close) || t < Date.parse(RULES.openUntil)
    || (!!guest && guest.place === "room" && String(guest.num) === RULES.early.room && t < Date.parse(RULES.early.until));
}
export const sum = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, " ") + " сум";

// Корзина: [["f1-1~2", 3], …] → позиции с ценами из меню
export function readItems(list) {
  if (!Array.isArray(list) || !list.length || list.length > 60) return null;
  const out = [];
  for (const [k, q] of list) {
    const [base, ex = ""] = String(k).split("~"), item = ITEMS.get(base);
    if (!item || !item.price || !Number.isInteger(q) || q < 1) return null;
    const without = ex ? ex.split(",").map((i) => item.ing[Number(i)]) : [];
    if (without.some((x) => !x)) return null;
    out.push({ item, q, without });
  }
  return out;
}

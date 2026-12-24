// Общие проверки запросов с сайта

// Ограничение частоты. Гости отеля часто сидят на одном Wi-Fi с общим адресом, поэтому запас большой.
// Счётчик живёт в памяти одной копии функции: это защита от простого спама, а не от целевой атаки.
const WINDOW_MS = 60 * 1000;
const hits = new Map();
export function tooMany(key, max, now) {
  if (hits.size > 1000) hits.clear();
  const recent = (hits.get(key) || []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= max) { hits.set(key, recent); return true; }
  recent.push(now);
  hits.set(key, recent);
  return false;
}
function hostOf(url) { try { return new URL(url).host; } catch { return ""; } }
// Запрос пришёл со своего сайта (браузер всегда присылает Origin для POST)
export function sameSite(req) {
  const allowed = process.env.ALLOWED_ORIGIN || "", origin = req.headers.get("origin") || "";
  const own = [req.headers.get("host"), new URL(req.url).host, hostOf(process.env.URL || "")].filter(Boolean);
  return allowed === "*" || !!(allowed && origin === allowed) || own.includes(hostOf(origin));
}
// Одна строка обычного текста без переносов и ссылок
export const line = (v, max) => String(v || "").replace(/[\p{C}\s]+/gu, " ").replace(/:\/\//g, " ").trim().slice(0, max);

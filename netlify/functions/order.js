// Приём заказов с сайта и отправка в группы через Telegram-бота.
// Переменные в Netlify (Site settings → Environment variables):
//   BOT_TOKEN       — токен бота из @BotFather
//   CHAT_IDS        — номера групп через запятую, например -1001111111111,-1002222222222
//   ALLOWED_ORIGIN  — необязательно: другой сайт, с которого можно слать заказы, например https://hotel.uz

//   GEO_RADIUS_M    — необязательно: с какого расстояния от отеля принимать заказы, в метрах (обычно 200; 0 — не проверять)

// Комнаты отеля. Такой же список есть в index.html, меняйте оба
const ROOMS = new Set((
  "100 101 102 103 104 105 106 107 108 109 110 111 112 114 115 " +
  "200 201 202 203 204 205 206 207 208 209 210 212 214 215 216 217 218 219 220 " +
  "300 301 302 303 304 305 306 307 308 309 310 314 315 316 317 318 319 320 " +
  "400 401 402 403 404 405 406 407 408 409 410 411 412 414 415").split(" "));

// Отель Asia Tashkent, Шота Руставели, 111
const HOTEL = { lat: 41.26246, lon: 69.22915 };
const RADIUS_M = 200;
const MAX_ERROR_M = 150;   // внутри здания телефон ошибается: столько погрешности прощаем

function distance(a, b) {
  const rad = Math.PI / 180, x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad), y = (b.lat - a.lat) * rad;
  return Math.hypot(x, y) * 6371000;
}
// "" — гость в отеле; "geo" — место неизвестно; "far" — гость не в отеле. Само место нигде не сохраняем
function checkPlace(geo) {
  const radius = process.env.GEO_RADIUS_M ? Number(process.env.GEO_RADIUS_M) : RADIUS_M;
  if (radius === 0) return "";
  const { lat, lon, acc } = geo || {};
  if (![lat, lon, acc].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || acc < 0) return "geo";
  const d = distance(HOTEL, { lat, lon });
  if (d <= (radius || RADIUS_M) + Math.min(acc, MAX_ERROR_M)) return "";
  return d <= acc ? "geo" : "far";   // место слишком неточное, чтобы сказать, что гость далеко
}
// Строка о телефоне гостя для персонала
function deviceLine(device, agent) {
  const { id, n } = device || {};
  if (!/^[A-Z0-9]{6}$/.test(id || "")) return "";
  const kind = /iPhone/.test(agent) ? "iPhone" : /iPad/.test(agent) ? "iPad" : /Android/.test(agent) ? "Android" : "компьютер";
  const count = Number.isInteger(n) && n > 0 && n < 100000 ? n : 1;
  return `\n\nУстройство: ${kind}, код ${id}\nЗаказов с него: ${count}`;
}

// Ограничение частоты. Гости отеля часто сидят на одном Wi-Fi с общим адресом, поэтому запас большой.
// Счётчик живёт в памяти одной копии функции: это защита от простого спама, а не от целевой атаки.
const WINDOW_MS = 60 * 1000;
const MAX_PER_IP = 15;
const MAX_TOTAL = 60;
const hits = new Map();

function tooMany(key, max, now) {
  const recent = (hits.get(key) || []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= max) { hits.set(key, recent); return true; }
  recent.push(now);
  hits.set(key, recent);
  return false;
}

function hostOf(url) {
  try { return new URL(url).host; } catch { return ""; }
}

// Группа для заказов, если в Netlify не задана переменная CHAT_IDS
const DEFAULT_CHAT = "-1003998904186";

// Убираем частые ошибки при вставке: пробелы, кавычки, лишнее слово bot перед токеном
const clean = (v) => String(v || "").trim().replace(/^["']+|["']+$/g, "").trim();
function config() {
  return {
    token: clean(process.env.BOT_TOKEN).replace(/^bot(?=\d)/i, ""),
    ids: clean(process.env.CHAT_IDS || process.env.CHAT_ID || DEFAULT_CHAT).split(/[,;\s]+/).map(clean).filter(Boolean),
  };
}

async function telegram(token, method, data) {
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data || {}),
      signal: AbortSignal.timeout(4000),
    });
    return await r.json();
  } catch (e) {
    return { ok: false, description: "no connection: " + e.name };
  }
}

// Отправка в один чат. Если группа стала супергруппой, Telegram сообщает новый номер, пробуем его
async function send(token, chat_id, text) {
  let r = await telegram(token, "sendMessage", { chat_id, text });
  const moved = !r.ok && r.parameters && r.parameters.migrate_to_chat_id;
  if (moved) r = await telegram(token, "sendMessage", { chat_id: moved, text });
  if (!r.ok) console.error("telegram", r.description);   // причина видна в логах Netlify
  return !!r.ok;
}

// Проверка настроек: /.netlify/functions/order?check=1. Ничего не отправляет, токен и номера не показывает
async function check() {
  const { token, ids } = config();
  if (!token || !ids.length) return { BOT_TOKEN: token ? "set" : "missing", CHAT_IDS: ids.length ? "set" : "missing" };
  const me = await telegram(token, "getMe");
  if (!me.ok) return { BOT_TOKEN: me.description };
  const chats = await Promise.all(ids.slice(0, 5).map((chat_id) => telegram(token, "getChat", { chat_id })));
  return { BOT_TOKEN: "ok", CHAT_IDS: chats.map((c) => (c.ok ? "ok, " + c.result.type : c.description)) };
}

exports.handler = async (event) => {
  const headers = event.headers || {};
  const allowed = process.env.ALLOWED_ORIGIN || "";
  const cors = {
    ...(allowed ? { "Access-Control-Allow-Origin": allowed } : {}),
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
  const json = (statusCode, obj) => ({
    statusCode,
    headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    body: JSON.stringify(obj),
  });

  if (event.httpMethod === "OPTIONS") return { statusCode: 204, headers: cors, body: "" };
  if (event.httpMethod === "GET" && (event.queryStringParameters || {}).check) {
    if (tooMany("check", 10, Date.now())) return json(429, { ok: false, error: "too many" });
    return json(200, await check());
  }
  if (event.httpMethod !== "POST") return json(405, { ok: false, error: "method" });

  // Заказ принимаем только со своего сайта (браузер всегда присылает Origin для POST)
  const origin = headers.origin || "";
  const own = [headers.host, hostOf(process.env.URL || "")].filter(Boolean);
  if (allowed !== "*" && !(allowed && origin === allowed) && !own.includes(hostOf(origin))) {
    return json(403, { ok: false, error: "origin" });
  }

  let body;
  try {
    body = JSON.parse(event.body || "{}") || {};
  } catch {
    return json(400, { ok: false, error: "bad json" });
  }

  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) return json(400, { ok: false, error: "empty" });
  if (text.length > 3900) return json(413, { ok: false, error: "too long" });
  // Текст должен быть похож на заказ с сайта: место, позиции «N × …», итог; без ссылок
  if (!/^(КОМНАТА \S|РЕСТОРАН)/.test(text) || !/^\d+ × /m.test(text) || !/^ИТОГО: /m.test(text) || /https?:|t\.me\//i.test(text)) {
    return json(400, { ok: false, error: "not an order" });
  }

  const now = Date.now();
  if (hits.size > 1000) hits.clear();
  const ip = headers["x-nf-client-connection-ip"] || "unknown";
  if (tooMany("ip:" + ip, MAX_PER_IP, now) || tooMany("all", MAX_TOTAL, now)) {
    return json(429, { ok: false, error: "too many" });
  }

  const room = /^КОМНАТА (\S+)/.exec(text);
  if (room && !ROOMS.has(room[1])) return json(400, { ok: false, error: "room" });

  const place = checkPlace(body.geo);
  if (place) return json(403, { ok: false, error: place });

  const { token, ids } = config();
  if (!token || ids.length === 0) return json(500, { ok: false, error: "server not configured" });

  const results = await Promise.all(ids.map((id) => send(token, id, "🛎 Новый заказ\n\n" + text + deviceLine(body.device, headers["user-agent"] || ""))));

  const sent = results.filter(Boolean).length;
  return json(sent > 0 ? 200 : 502, { ok: sent > 0, sent, total: ids.length });
};

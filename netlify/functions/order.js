// Приём заказов с сайта и отправка в группы через Telegram-бота.
// Переменные в Netlify (Site settings → Environment variables):
//   BOT_TOKEN       — токен бота из @BotFather
//   CHAT_IDS        — номера групп через запятую, например -1001111111111,-1002222222222
//   ALLOWED_ORIGIN  — необязательно: другой сайт, с которого можно слать заказы, например https://hotel.uz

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

  const { token, ids } = config();
  if (!token || ids.length === 0) return json(500, { ok: false, error: "server not configured" });

  const results = await Promise.all(ids.map((id) => send(token, id, "🛎 Новый заказ\n\n" + text)));

  const sent = results.filter(Boolean).length;
  return json(sent > 0 ? 200 : 502, { ok: sent > 0, sent, total: ids.length });
};

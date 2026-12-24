// Приём заказов и вызовов официанта с сайта, отправка в группы через Telegram-бота.
// Переменные в Netlify (Site settings → Environment variables):
//   BOT_TOKEN       — токен бота из @BotFather
//   CHAT_IDS        — номера групп через запятую, например -1001111111111,-1002222222222
//   ALLOWED_ORIGIN  — необязательно: другой сайт, с которого можно слать заказы, например https://hotel.uz
//   GEO_RADIUS_M    — необязательно: с какого расстояния от отеля принимать заказы, в метрах (обычно 200; 0 — не проверять)
import { ITEMS, MENU_ID, ROOMS, RULES, isOpen, readItems, sum, tashkent } from "../lib/menu.mjs";
import { config as bot, connectBot, sendAll, telegram } from "../lib/telegram.mjs";
import { addRecord, allRecords, changeRecord, getRecord, getStop, newId, removeKey } from "../lib/store.mjs";
import { buttonsFor } from "../lib/buttons.mjs";
import { line, sameSite, tooMany } from "../lib/http.mjs";

const MAX_PER_IP = 15, MAX_TOTAL = 60;   // заказов в минуту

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

const LANG = { ru: "русский", en: "английский", uz: "узбекский", uk: "украинский", zh: "китайский", ja: "японский" };


// Кто и где. null, если данные неполные или такой комнаты нет
function guestLines(g, time, no) {
  const { place, num, name, phone } = g || {};
  const n = line(name, 40), at = line(num, 8).replace(/[^\p{L}\p{N}-]/gu, "");
  if (!n || !/^\+\d{8,15}$/.test(phone || "")) return "data";
  if (place === "room" && !ROOMS.has(at)) return "room";
  if (place !== "room" && place !== "rest") return "data";
  const where = place === "room" ? "КОМНАТА " + at : at ? "РЕСТОРАН, СТОЛ " + at : "РЕСТОРАН";
  return [`${where}  ·  ${time}${no ? "  ·  № " + no : ""}`, `Имя: ${n}`, `Телефон: ${phone}`];
}
// Строка о телефоне гостя для персонала
function deviceLines(device, agent) {
  const { id, n } = device || {};
  if (!/^[A-Z0-9]{6}$/.test(id || "")) return [];
  const kind = /iPhone/.test(agent) ? "iPhone" : /iPad/.test(agent) ? "iPad" : /Android/.test(agent) ? "Android" : "компьютер";
  return ["", `Устройство: ${kind}, код ${id}`, `Заказов с него: ${Number.isInteger(n) && n > 0 && n < 100000 ? n : 1}`];
}
// Хранилище может быть недоступно: заказ всё равно должен дойти
const safe = async (f, or) => { try { return await f(); } catch (e) { console.error("store", e); return or; } };

// Проверка настроек: /.netlify/functions/order?check=1. Токен и номера не показывает, заодно подключает кнопки бота
async function check() {
  const { token, ids } = bot();
  if (!token) return { BOT_TOKEN: "missing" };
  const me = await telegram("getMe");
  if (!me.ok) return { BOT_TOKEN: me.description };
  const chats = await Promise.all(ids.slice(0, 5).map((chat_id) => telegram("getChat", { chat_id })));
  const storage = await safe(async () => { await getStop(); return "ok"; }, "error");
  return {
    BOT_TOKEN: "ok",
    chat_from: process.env.CHAT_IDS || process.env.CHAT_ID ? "netlify" : "site",
    CHAT_IDS: chats.map((c) => (c.ok ? "ok, " + c.result.type : c.description)),
    storage,
    buttons: storage === "ok" && process.env.URL ? await connectBot(process.env.URL) : "off",
  };
}

// Разовая уборка после смены группы: убираем из старой группы сообщения бота с заказами. Чужие сообщения не трогаем
const OLD_CHAT = -1003998904186;
async function cleanOld() {
  const { ids } = bot();
  if (ids.includes(String(OLD_CHAT))) return { error: "old chat is still in use" };
  for (const chat_id of ids) if (!(await telegram("getChat", { chat_id })).ok) return { error: "new chat is not available" };
  const out = { found: 0, deleted: 0, active: 0, errors: [] };
  for (const { key, rec } of await allRecords()) {
    const old = rec.msgs.filter((m) => m.chat === OLD_CHAT);
    if (!old.length) continue;
    if (rec.type === "order" && ["new", "accept"].includes(rec.st)) { out.active++; continue; }   // заказ ещё в работе
    for (const m of old) {
      out.found++;
      const r = await telegram("deleteMessage", { chat_id: m.chat, message_id: m.msg });
      if (r.ok) {
        out.deleted++;
        await changeRecord(key.slice(4), (x) => ({ ...x, msgs: x.msgs.filter((y) => y.chat !== m.chat || y.msg !== m.msg) }));
      } else out.errors.push(r.description);
    }
  }
  return out;
}

export default async (req, context) => {
  const allowed = process.env.ALLOWED_ORIGIN || "";
  const headers = {
    ...(allowed ? { "Access-Control-Allow-Origin": allowed } : {}),
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store",
  };
  const json = (status, obj) => Response.json(obj, { status, headers });
  const fail = (status, error, more) => json(status, { ok: false, error, ...more });
  const url = new URL(req.url), now = Date.now();

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method === "GET") {
    if (url.searchParams.has("check")) return tooMany("check", 10, now) ? fail(429, "too many") : json(200, await check());
    if (url.searchParams.has("clean")) return tooMany("clean", 3, now) ? fail(429, "too many") : json(200, await safe(cleanOld, { error: "store" }));
    if (url.searchParams.has("state")) {   // стоп-лист и статусы заказов этого гостя
      const wanted = url.searchParams.get("state").split(",").filter(newId).slice(0, 3);
      const [stop, ...recs] = await Promise.all([safe(getStop, []), ...wanted.map((id) => safe(() => getRecord(id), null))]);
      return json(200, { ok: true, open: isOpen(), stop: [...ITEMS.values()].filter((i) => stop.includes(i.key)).map((i) => i.base),
        st: Object.fromEntries(wanted.map((id, i) => [id, recs[i] ? recs[i].st : ""])) });
    }
  }
  if (req.method !== "POST") return fail(405, "method");

  // Заказ принимаем только со своего сайта (браузер всегда присылает Origin для POST)
  if (!sameSite(req)) return fail(403, "origin");

  const raw = await req.text();
  if (raw.length > 10000) return fail(413, "too long");
  let body;
  try { body = JSON.parse(raw) || {}; } catch { return fail(400, "bad json"); }

  const call = body.type === "call", { time } = tashkent(now);
  if (!newId(body.id)) return fail(400, "data");
  const who = guestLines(body.guest, time, !call && /^\d{4}$/.test(body.no) ? body.no : "");
  if (!Array.isArray(who)) return fail(400, who);
  if (!isOpen(now)) return fail(409, "closed");
  who.push(`Язык гостя: ${LANG[body.lang] || LANG.en}`);

  let rec = { type: "call", t: now, st: "new", log: [] }, text;
  if (call) {
    text = ["🔔 Гость зовёт официанта", "", ...who].join("\n");
  } else {
    const items = readItems(body.items);
    if (!items) return fail(409, "menu");
    const total = items.reduce((a, x) => a + x.item.price * x.q, 0);
    if (body.menu !== MENU_ID || body.total !== total) return fail(409, "menu");   // у гостя открыто старое меню
    const count = {};
    items.forEach((x) => { count[x.item.base] = (count[x.item.base] || 0) + x.q; });
    if (Object.values(count).some((n) => n > RULES.maxQty)) return fail(400, "limit");
    if (body.pay !== "cash" && body.pay !== "card") return fail(400, "data");
    const stop = await safe(getStop, []), out = [...new Set(items.filter((x) => stop.includes(x.item.key)).map((x) => x.item.base))];
    if (out.length) return fail(409, "stop", { stop: [...ITEMS.values()].filter((i) => stop.includes(i.key)).map((i) => i.base) });
    const pct = [5, 10, 20].includes(body.tip) ? body.tip : 0, tip = Math.round((total * pct) / 100 / 1000) * 1000;
    const note = line(body.note, RULES.maxNote);
    rec = { ...rec, type: "order", no: body.no, sum: total, tip, pay: body.pay, items: Object.entries(count).map(([b, q]) => [ITEMS.get(b).name, q]) };
    text = [
      "🛎 Новый заказ", "", ...who, "",
      ...items.map((x) => `${x.q} × ${x.item.name}${x.without.length ? "\n    ❗ БЕЗ: " + x.without.join(", ") : ""}`),
      ...(note ? ["", "💬 Комментарий: " + note] : []),
      "", `ИТОГО: ${sum(total)}`,
      ...(tip ? [`Чаевые ${pct}%: ${sum(tip)}`, `К оплате: ${sum(total + tip)}`] : []),
      body.pay === "card" ? "💳 Оплата: КАРТОЙ, возьмите терминал" : "💵 Оплата: НАЛИЧНЫМИ",
      ...deviceLines(body.device, req.headers.get("user-agent") || ""),
    ].join("\n");
  }

  const place = checkPlace(body.geo);
  if (place) return fail(403, place);
  if (tooMany("ip:" + ((context && context.ip) || "unknown"), MAX_PER_IP, now) || tooMany("all", MAX_TOTAL, now)) return fail(429, "too many");
  if (!bot().token) return fail(500, "server not configured");

  // Повтор после обрыва связи: этот заказ уже дошёл, второй раз не отправляем
  const before = await safe(() => getRecord(body.id), undefined);
  if (before) return json(200, { ok: true, again: true });

  // Сначала запись, потом сообщение: кнопку могут нажать сразу. Без хранилища заказ уходит без кнопок
  const saved = before === null && await safe(async () => { await addRecord(body.id, { ...rec, msgs: [] }); return true; }, false);
  const msgs = await sendAll(text, saved ? buttonsFor(rec, body.id) : null);
  if (!msgs.length) {
    if (saved) await safe(() => removeKey("rec/" + body.id));
    return fail(502, "telegram");
  }
  if (saved) await safe(() => changeRecord(body.id, (r) => ({ ...r, msgs })));
  return json(200, { ok: true });
};

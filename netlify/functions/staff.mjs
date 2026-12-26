// Окно персонала на сайте: вход, запись заказа, который гость сделал лично, и список за сегодня
import { MENU_ID, ROOMS, RULES, loadMenu, readItems, sum, tashkent } from "../lib/menu.mjs";
import { sendAll } from "../lib/telegram.mjs";
import { addRecord, allRecords, changeRecord, getRecord, newId } from "../lib/store.mjs";
import { buttonsFor, showLog } from "../lib/buttons.mjs";
import { line, sameSite, tooMany } from "../lib/http.mjs";
import { login, loginFailed, loginLocked, whoIs } from "../lib/staff.mjs";
import { report } from "../lib/report.mjs";

const MAX_QTY = 200;   // для персонала лимит больше: бывают банкеты

function place(w, num) {
  const at = line(num, 8).replace(/[^\p{L}\p{N}-]/gu, "");
  if (w === "room") return ROOMS.has(at) ? "Комната " + at : "";
  if (w === "table") return at ? "Стол " + at : "Ресторан";
  return w === "here" ? "На месте" : "";
}

async function addOrder(me, b) {
  if (!newId(b.id) || (b.pay !== "cash" && b.pay !== "card")) return [400, { error: "data" }];
  const where = place(b.where, b.num);
  if (!where) return [400, { error: "room" }];
  await loadMenu();
  const items = readItems(b.items), total = items && items.reduce((a, x) => a + x.item.price * x.q, 0);
  if (!items || b.menu !== MENU_ID || b.total !== total) return [409, { error: "menu" }];
  if (items.some((x) => x.q > MAX_QTY)) return [400, { error: "limit" }];
  if (await getRecord(b.id)) return [200, {}];   // повтор после обрыва связи
  const now = Date.now(), note = line(b.note, RULES.maxNote), no = /^\d{4}$/.test(b.no) ? b.no : "";
  const text = [
    "🧾 Заказ записал персонал", "",
    `${where}  ·  ${tashkent(now).time}  ·  № ${no}`, `Записал(а): ${me.name}`, "",
    ...items.map((x) => `${x.q} × ${x.item.name}`),
    ...(note ? ["", "💬 Комментарий: " + note] : []),
    "", `ИТОГО: ${sum(total)}`, b.pay === "card" ? "💳 Оплата: картой" : "💵 Оплата: наличными",
  ].join("\n");
  const rec = { type: "order", t: now, st: "done", log: [], msgs: [], no, sum: total, tip: 0, pay: b.pay, where, text, by: me.name, uid: me.uid, items: items.map((x) => [x.item.name, x.q]) };
  await addRecord(b.id, rec);   // главное — отчёт: запись остаётся, даже если Telegram сейчас не ответил
  const msgs = await sendAll(text, buttonsFor(rec, b.id));
  if (msgs.length) await changeRecord(b.id, (r) => ({ ...r, msgs }));
  return [200, { told: msgs.length > 0 }];
}
async function cancel(me, id) {
  if (!newId(id)) return [400, { error: "data" }];
  const { rec, done } = await changeRecord(id, (r) => (r.uid === me.uid && r.st === "done"
    ? { ...r, st: "cancel", log: [...r.log, `❌ ОТМЕНЕН, отменил(а): ${me.name}, ${tashkent().time}`] } : null));
  if (done) await showLog(rec, id, rec.text);
  return rec && rec.uid === me.uid && rec.st === "cancel" ? [200, {}] : [409, { error: "data" }];
}
async function today(me) {
  const all = await allRecords(), { day } = tashkent();
  const list = all.filter(({ rec }) => rec.by && tashkent(rec.t).day === day).sort((a, b) => b.rec.t - a.rec.t).slice(0, 100)
    .map(({ key, rec }) => ({ id: key.slice(4), no: rec.no, time: tashkent(rec.t).time, where: rec.where, sum: rec.sum, pay: rec.pay, off: rec.st === "cancel", by: rec.by, mine: rec.uid === me.uid, items: rec.items }));
  return [200, { list, report: await report(false, all) }];
}

export default async (req, context) => {
  const json = (status, obj) => Response.json({ ok: status === 200, ...obj }, { status, headers: { "Cache-Control": "no-store" } });
  if (req.method !== "POST") return json(405, { error: "method" });
  if (!sameSite(req)) return json(403, { error: "origin" });
  const raw = await req.text();
  if (raw.length > 10000) return json(413, { error: "too long" });
  let b;
  try { b = JSON.parse(raw) || {}; } catch { return json(400, { error: "bad json" }); }
  try {
    if (b.act === "login") {
      const now = Date.now(), ip = (context && context.ip) || "unknown";
      if (tooMany("pin:" + ip, 8, now) || tooMany("pin", 40, now)) return json(429, { error: "too many" });
      if (await loginLocked(ip)) return json(429, { error: "locked" });
      const me = await login(b.pin);
      if (me) return json(200, me);
      if (await loginFailed(ip)) await sendAll("⚠️ Кто-то много раз ввёл неверный пароль персонала на сайте. Вход закрыт на час.\nУже вошедшие сотрудники работают как обычно.");
      return json(401, { error: "pin" });
    }
    const me = await whoIs(b.token);
    if (!me) return json(401, { error: "pass" });
    if (tooMany("staff:" + me.uid, 60, Date.now())) return json(429, { error: "too many" });
    if (b.act === "order") return json(...await addOrder(me, b));
    if (b.act === "cancel") return json(...await cancel(me, b.id));
    if (b.act === "today") return json(...await today(me));
    return json(400, { error: "data" });
  } catch (e) {
    console.error("staff", e);
    return json(500, { error: "server" });
  }
};

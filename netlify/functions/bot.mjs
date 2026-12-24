// Сюда Telegram присылает нажатия кнопок и команды из группы: /stop и /report
import { SECTIONS, ITEMS, tashkent } from "../lib/menu.mjs";
import { config as bot, secret, telegram } from "../lib/telegram.mjs";
import { changeRecord, getRecord, getStop, toggleStop } from "../lib/store.mjs";
import { report } from "../lib/report.mjs";
import { buttonsFor } from "../lib/buttons.mjs";

const MARK = "\n\n———\n";   // всё после черты — ход заказа
const LOG = { accept: "✅ Принял(а)", ready: "🍽 Готово, несёт", cancel: "❌ ОТМЕНЕН, отменил(а)", going: "🏃 Идёт к гостю" };
// Какое нажатие из какого состояния возможно
const FROM = { accept: ["new"], ready: ["accept"], cancel: ["new", "accept"], going: ["new"] };

async function orderButton(q, act, id) {
  const say = (text, show_alert) => telegram("answerCallbackQuery", { callback_query_id: q.id, text, show_alert });
  const chat_id = q.message.chat.id, message_id = q.message.message_id;
  if (act === "ask" || act === "back") {   // отмена спрашивает ещё раз
    const rec = await getRecord(id);
    if (!rec) return say("Заказ слишком старый", true);
    await telegram("editMessageReplyMarkup", { chat_id, message_id, reply_markup: { inline_keyboard: buttonsFor(rec, id, act === "ask") } });
    return say("");
  }
  if (!FROM[act]) return say("");
  const who = [q.from.first_name, q.from.last_name].filter(Boolean).join(" ").slice(0, 40) || "Персонал";
  const { rec, done } = await changeRecord(id, (r) => (FROM[act].includes(r.st) && (act === "going") === (r.type === "call")
    ? { ...r, st: act, log: [...r.log, `${LOG[act]}: ${who}, ${tashkent().time}`] } : null));
  if (!rec) return say("Заказ слишком старый", true);
  if (!done) await say("Уже отмечено:\n" + rec.log.at(-1), true);
  // Обновляем сообщение во всех группах, даже если нажали второй раз: вдруг прошлое обновление не дошло
  const text = q.message.text.split(MARK)[0] + (rec.log.length ? MARK + rec.log.join("\n") : "");
  const all = rec.msgs.some((m) => m.chat === chat_id && m.msg === message_id) ? rec.msgs : [...rec.msgs, { chat: chat_id, msg: message_id }];
  await Promise.all(all.map((m) => telegram("editMessageText", {
    chat_id: m.chat, message_id: m.msg, text, link_preview_options: { is_disabled: true }, reply_markup: { inline_keyboard: buttonsFor(rec, id) },
  })));
  if (done) await say("Готово, гость это увидит на сайте");
}

// ---------- Стоп-лист ----------
const short = (x) => (x.length > 40 ? x.slice(0, 39) + "…" : x);
function stopHome(list) {
  const rows = SECTIONS.map((s) => {
    const n = s.items.filter((i) => list.includes(i.key)).length;
    return { text: s.name + (n ? ` · ⛔ ${n}` : ""), callback_data: "l:" + s.id };
  });
  const keyboard = [];
  for (let i = 0; i < rows.length; i += 2) keyboard.push(rows.slice(i, i + 2));
  const off = [...ITEMS.values()].filter((i) => list.includes(i.key)).map((i) => "⛔ " + i.name);
  return { text: "Стоп-лист\n\n" + (off.length ? off.join("\n") : "Всё в наличии") + "\n\nВыберите раздел, чтобы отметить, что закончилось:", reply_markup: { inline_keyboard: keyboard } };
}
function stopSection(sec, list) {
  return {
    text: `${sec.name}\n\nНажмите на позицию, чтобы убрать её с сайта или вернуть.\n✅ в наличии   ⛔ закончилось`,
    reply_markup: { inline_keyboard: [
      ...sec.items.map((i) => [{ text: (list.includes(i.key) ? "⛔ " : "✅ ") + short(i.name), callback_data: "s:" + i.base }]),
      [{ text: "← Все разделы", callback_data: "l:" }],
    ] },
  };
}
async function stopButton(q, kind, arg) {
  const at = { chat_id: q.message.chat.id, message_id: q.message.message_id };
  let view, note = "";
  if (kind === "s" && ITEMS.has(arg)) {
    const item = ITEMS.get(arg), { list, off } = await toggleStop(item.key);
    note = off ? `⛔ ${item.name}: убрано с сайта` : `✅ ${item.name}: снова в продаже`;
    view = stopSection(SECTIONS.find((s) => s.items.includes(item)), list);
  } else {
    const list = await getStop(), sec = SECTIONS.find((s) => s.id === arg);
    view = sec ? stopSection(sec, list) : stopHome(list);
  }
  await Promise.all([telegram("editMessageText", { ...at, ...view }), telegram("answerCallbackQuery", { callback_query_id: q.id, text: note })]);
}

export default async (req) => {
  const { token, ids } = bot();
  if (req.method !== "POST" || !token || req.headers.get("x-telegram-bot-api-secret-token") !== secret()) return new Response("no", { status: 403 });
  const update = await req.json().catch(() => ({}));
  const q = update.callback_query, msg = q ? q.message : update.message;
  // Слушаемся только групп отеля
  if (!msg || !msg.chat || !ids.includes(String(msg.chat.id))) return new Response("ok");
  try {
    if (q) {
      const [kind, a = "", id = ""] = String(q.data || "").split(":");
      if (kind === "o") await orderButton(q, a, id);
      else if (kind === "l" || kind === "s") await stopButton(q, kind, a);
    } else {
      const cmd = (/^\/(\w+)/.exec(msg.text || "") || [])[1];
      if (cmd === "stop") await telegram("sendMessage", { chat_id: msg.chat.id, ...stopHome(await getStop()) });
      if (cmd === "report") await telegram("sendMessage", { chat_id: msg.chat.id, text: await report() });
    }
  } catch (e) {
    console.error("bot", e);
    if (q) await telegram("answerCallbackQuery", { callback_query_id: q.id, text: "Не получилось, нажмите ещё раз", show_alert: true });
  }
  return new Response("ok");
};

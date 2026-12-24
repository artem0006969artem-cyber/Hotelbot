// Сюда Telegram присылает нажатия кнопок и команды из группы: /stop, /report и /staff
import { SECTIONS, ITEMS, tashkent } from "../lib/menu.mjs";
import { config as bot, secret, telegram } from "../lib/telegram.mjs";
import { changeRecord, getRecord, getStaff, getStop, setStaff, toggleStop } from "../lib/store.mjs";
import { report } from "../lib/report.mjs";
import { newPin, pinHash } from "../lib/staff.mjs";
import { button, buttonsFor, showLog } from "../lib/buttons.mjs";

const LOG = { accept: "✅ Принял(а)", ready: "🍽 Готово, несёт", cancel: "❌ ОТМЕНЕН, отменил(а)", going: "🏃 Идёт к гостю" };
// Какое нажатие из какого состояния возможно
const FROM = { accept: ["new"], ready: ["accept"], cancel: ["new", "accept", "done"], going: ["new"] };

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
    ? { ...r, st: act, et: Date.now(), log: [...r.log, `${LOG[act]}: ${who}, ${tashkent().time}`] } : null));
  if (!rec) return say("Заказ слишком старый", true);
  if (!done) await say("Уже отмечено:\n" + rec.log.at(-1), true);
  // Обновляем сообщение во всех группах, даже если нажали второй раз: вдруг прошлое обновление не дошло
  const all = rec.msgs.some((m) => m.chat === chat_id && m.msg === message_id) ? rec.msgs : [...rec.msgs, { chat: chat_id, msg: message_id }];
  await showLog(rec, id, q.message.text, all);
  if (done) await say(rec.by ? "Готово" : "Готово, гость это увидит на сайте");
}

// ---------- Стоп-лист ----------
const short = (x) => (x.length > 40 ? x.slice(0, 39) + "…" : x);
// Короткие кнопки по две в ряд, длинные на всю ширину, чтобы названия не обрезались
function grid(list) {
  const rows = [], small = (b) => b.text.length <= 17;
  for (const b of list) {
    const last = rows.at(-1);
    if (last && last.length === 1 && small(last[0]) && small(b)) last.push(b); else rows.push([b]);
  }
  return rows;
}
function stopHome(list) {
  const keyboard = grid(SECTIONS.map((s) => {
    const n = s.items.filter((i) => list.includes(i.key)).length;
    return button(s.name + (n ? ` · нет ${n}` : ""), "l:" + s.id, n ? "danger" : "");
  }));
  const off = [...ITEMS.values()].filter((i) => list.includes(i.key)).map((i) => "⛔ " + i.name);
  return { text: "Стоп-лист\n\n" + (off.length ? off.join("\n") : "Всё в наличии") + "\n\nВыберите раздел, чтобы отметить, что закончилось:", reply_markup: { inline_keyboard: keyboard } };
}
function stopSection(sec, list) {
  return {
    text: `${sec.name}\n\nНажмите на позицию, чтобы убрать её с сайта или вернуть. Красные с пометкой «нет» закончились.`,
    reply_markup: { inline_keyboard: [
      ...grid(sec.items.map((i) => (list.includes(i.key) ? button("нет · " + short(i.name), "s:" + i.base, "danger") : button(short(i.name), "s:" + i.base)))),
      [button("Все разделы", "l:", "primary")],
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

// ---------- Пароли персонала для сайта ----------
function staffView(all) {
  const people = Object.entries(all);
  return {
    text: "Вход для персонала на сайте\n\n"
      + (people.length ? "Пароль есть у:\n" + people.map(([, p]) => "• " + p.name).join("\n") : "Паролей пока ни у кого нет")
      + "\n\nНажмите «Получить мой пароль»: его увидите только вы. Если нажать снова, пароль сменится.\n\n"
      + "Как войти: внизу главной страницы сайта 5 раз быстро нажмите на «Asia Tashkent Hotel». Если сайт просит данные гостя, 5 раз нажмите на заголовок «Ваши данные».",
    reply_markup: { inline_keyboard: [
      [button("Получить мой пароль", "p:new", "success")],
      ...people.map(([uid, p]) => [button("Закрыть доступ: " + short(p.name), "p:del:" + uid, "danger")]),
    ] },
  };
}
async function staffButton(q, act, uid) {
  let all, note = "";
  if (act === "new") {
    const pin = newPin(), name = [q.from.first_name, q.from.last_name].filter(Boolean).join(" ").slice(0, 40) || "Персонал";
    all = await setStaff(q.from.id, { name, hash: pinHash(pin) });
    note = `Ваш пароль: ${pin.slice(0, 4)} ${pin.slice(4)}\n\nЗапишите его: второй раз он не покажется.`;
  } else if (act === "del") {
    all = await setStaff(uid, null);
    note = "Доступ закрыт";
  } else return;
  await telegram("answerCallbackQuery", { callback_query_id: q.id, text: note, show_alert: true });
  await telegram("editMessageText", { chat_id: q.message.chat.id, message_id: q.message.message_id, ...staffView(all) });
}

export default async (req) => {
  const { token, ids } = bot();
  if (req.method !== "POST" || !token || req.headers.get("x-telegram-bot-api-secret-token") !== secret()) return new Response("no", { status: 403 });
  const update = await req.json().catch(() => ({}));
  const q = update.callback_query, msg = q ? q.message : update.message;
  // Номер группы можно спросить где угодно: он нужен, чтобы подключить новую группу
  if (!q && msg && msg.chat && /^\/id\b/.test(msg.text || "")) {
    await telegram("sendMessage", { chat_id: msg.chat.id, text: `Номер этого чата:\n${msg.chat.id}` });
    return new Response("ok");
  }
  // Слушаемся только групп отеля
  if (!msg || !msg.chat || !ids.includes(String(msg.chat.id))) return new Response("ok");
  try {
    if (q) {
      const [kind, a = "", id = ""] = String(q.data || "").split(":");
      if (kind === "o") await orderButton(q, a, id);
      else if (kind === "l" || kind === "s") await stopButton(q, kind, a);
      else if (kind === "p") await staffButton(q, a, id);
    } else {
      const cmd = (/^\/(\w+)/.exec(msg.text || "") || [])[1];
      if (cmd === "stop") await telegram("sendMessage", { chat_id: msg.chat.id, ...stopHome(await getStop()) });
      if (cmd === "staff") await telegram("sendMessage", { chat_id: msg.chat.id, ...staffView(await getStaff()) });
      if (cmd === "report") await telegram("sendMessage", { chat_id: msg.chat.id, text: await report() });
    }
  } catch (e) {
    console.error("bot", e);
    if (q) await telegram("answerCallbackQuery", { callback_query_id: q.id, text: "Не получилось, нажмите ещё раз", show_alert: true });
  }
  return new Response("ok");
};

// Сюда Telegram присылает нажатия кнопок и команды из группы: /stop, /report, /menu, /staff и /log
import { SECTIONS, ITEMS, loadMenu, tashkent } from "../lib/menu.mjs";
import { config as bot, removeAll, secret, telegram } from "../lib/telegram.mjs";
import { changeRecord, getRecord, getStaff, getStop, setStaff, stopWaiting, toggleStop } from "../lib/store.mjs";
import { report, reportButtons, periodReport } from "../lib/report.mjs";
import { menuButton, menuHome, menuReply } from "../lib/menubot.mjs";
import { lastActions, logText, nameOf, sign } from "../lib/log.mjs";
import { newPin, pinHash } from "../lib/staff.mjs";
import { ETA, button, buttonsFor, grid, short, showLog } from "../lib/buttons.mjs";

const LOG = { accept: "✅ Принял(а)", ready: "🍽 Готово, несёт", cancel: "❌ ОТМЕНЕН, отменил(а)", going: "🏃 Идёт к гостю" };
// Какое нажатие из какого состояния возможно
const FROM = { accept: ["new"], ready: ["accept"], cancel: ["new", "accept", "done"], going: ["new"] };

async function orderButton(q, act, id, min) {
  const say = (text, show_alert) => telegram("answerCallbackQuery", { callback_query_id: q.id, text, show_alert });
  const chat_id = q.message.chat.id, message_id = q.message.message_id;
  if (act === "ask" || act === "back") {   // отмена спрашивает ещё раз
    const rec = await getRecord(id);
    if (!rec) return say("Заказ слишком старый", true);
    await telegram("editMessageReplyMarkup", { chat_id, message_id, reply_markup: { inline_keyboard: buttonsFor(rec, id, act === "ask") } });
    return say("");
  }
  if (!FROM[act]) return say("");
  const who = nameOf(q.from);
  const now = Date.now(), eta = act === "accept" && ETA.includes(Number(min)) ? Number(min) : 0, due = now + eta * 60000;
  const { rec, done } = await changeRecord(id, (r) => {
    if (!FROM[act].includes(r.st) || (act === "going") !== (r.type !== "order")) return null;
    const what = r.type === "service" ? LOG.accept : LOG[act];
    return { ...r, st: act, et: now, ...(eta ? { due } : {}), log: [...r.log, `${what}: ${who}, ${tashkent(now).time}${eta ? `, будет к ${tashkent(due).time}` : ""}`] };
  });
  if (!rec) return say("Заказ слишком старый", true);
  if (done && rec.st !== "new") await Promise.all([stopWaiting(id), removeAll(rec.rem)]);   // напоминания больше не нужны
  if (!done) await say("Уже отмечено:\n" + rec.log.at(-1), true);
  // Обновляем сообщение во всех группах, даже если нажали второй раз: вдруг прошлое обновление не дошло
  const all = rec.msgs.some((m) => m.chat === chat_id && m.msg === message_id) ? rec.msgs : [...rec.msgs, { chat: chat_id, msg: message_id }];
  await showLog(rec, id, q.message.text, all);
  if (done) await say(rec.by ? "Готово" : "Готово, гость это увидит на сайте");
}

async function reportButton(q, days) {
  const text = (days === "1" ? await report() : await periodReport(days === "30" ? 30 : 7)) + `\n\n✍️ Открыл(а): ${nameOf(q.from)}, ${tashkent().time}`;
  await telegram("editMessageText", { chat_id: q.message.chat.id, message_id: q.message.message_id, text, reply_markup: { inline_keyboard: reportButtons(days) } });
  await telegram("answerCallbackQuery", { callback_query_id: q.id });
}

// ---------- Стоп-лист ----------
function stopHome(list) {
  const keyboard = grid(SECTIONS.map((s) => {
    const n = s.items.filter((i) => !i.hide && list.includes(i.key)).length;
    return button(s.name + (n ? ` · нет ${n}` : ""), "l:" + s.id, n ? "danger" : "");
  }));
  const off = [...ITEMS.values()].filter((i) => !i.hide && list.includes(i.key)).map((i) => "⛔ " + i.name);
  return { text: "Стоп-лист\n\n" + (off.length ? off.join("\n") : "Всё в наличии") + "\n\nВыберите раздел, чтобы отметить, что закончилось:", reply_markup: { inline_keyboard: keyboard } };
}
function stopSection(sec, list) {
  return {
    text: `${sec.name}\n\nНажмите на позицию, чтобы убрать её с сайта или вернуть. Красные с пометкой «нет» закончились.`,
    reply_markup: { inline_keyboard: [
      ...grid(sec.items.filter((i) => !i.hide).map((i) => (list.includes(i.key) ? button("нет · " + short(i.name), "s:" + i.base, "danger") : button(short(i.name), "s:" + i.base)))),
      [button("Все разделы", "l:", "primary")],
    ] },
  };
}
async function stopButton(q, kind, arg) {
  const at = { chat_id: q.message.chat.id, message_id: q.message.message_id };
  let view, note = "";
  if (kind === "s" && ITEMS.has(arg)) {
    const item = ITEMS.get(arg), { list, off } = await toggleStop(item.key);
    await sign("stop", nameOf(q.from), `${off ? "⛔ закончилось" : "✅ снова есть"}: ${item.name}`);
    note = off ? `⛔ ${item.name}: убрано с сайта` : `✅ ${item.name}: снова в продаже`;
    view = stopSection(SECTIONS.find((s) => s.items.includes(item)), list);
  } else {
    const list = await getStop(), sec = SECTIONS.find((s) => s.id === arg);
    view = sec ? stopSection(sec, list) : stopHome(list);
  }
  view.text += await lastActions("stop");
  await Promise.all([telegram("editMessageText", { ...at, ...view }), telegram("answerCallbackQuery", { callback_query_id: q.id, text: note })]);
}

const withLog = async (view, kind) => ({ ...view, text: view.text + await lastActions(kind) });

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
    const pin = newPin(await getStaff()), name = nameOf(q.from);
    all = await setStaff(q.from.id, { name, hash: pinHash(pin) });
    await sign("staff", name, "получил(а) пароль для сайта");
    note = `Ваш пароль: ${pin}\n\nЗапишите его: второй раз он не покажется.`;
  } else if (act === "del") {
    const old = (await getStaff())[uid];
    all = await setStaff(uid, null);
    if (old) await sign("staff", nameOf(q.from), `закрыл(а) доступ: ${old.name}`);
    note = "Доступ закрыт";
  } else return;
  await telegram("answerCallbackQuery", { callback_query_id: q.id, text: note, show_alert: true });
  await telegram("editMessageText", { chat_id: q.message.chat.id, message_id: q.message.message_id, ...await withLog(staffView(all), "staff") });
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
      const [kind, a = "", id = "", min = ""] = String(q.data || "").split(":");
      if (kind === "o") await orderButton(q, a, id, min);
      else if (kind === "l" || kind === "s") { await loadMenu(); await stopButton(q, kind, a); }
      else if (kind === "m") { await loadMenu(); await menuButton(q, a, id, min); }
      else if (kind === "r") await reportButton(q, a);
      else if (kind === "p") await staffButton(q, a, id);
    } else {
      const cmd = (/^\/(\w+)/.exec(msg.text || "") || [])[1];
      if (!cmd && msg.reply_to_message) { await loadMenu(); await menuReply(msg); }
      if (cmd === "stop" || cmd === "menu") await loadMenu();
      if (cmd === "menu") await telegram("sendMessage", { chat_id: msg.chat.id, ...await withLog(menuHome(), "menu") });
      if (cmd === "stop") await telegram("sendMessage", { chat_id: msg.chat.id, ...await withLog(stopHome(await getStop()), "stop") });
      if (cmd === "staff") await telegram("sendMessage", { chat_id: msg.chat.id, ...await withLog(staffView(await getStaff()), "staff") });
      if (cmd === "log") await telegram("sendMessage", { chat_id: msg.chat.id, text: await logText() });
      if (cmd === "report") await telegram("sendMessage", { chat_id: msg.chat.id, text: await report(), reply_markup: { inline_keyboard: reportButtons("1") } });
    }
  } catch (e) {
    console.error("bot", e);
    if (q) await telegram("answerCallbackQuery", { callback_query_id: q.id, text: "Не получилось, нажмите ещё раз", show_alert: true });
  }
  return new Response("ok");
};

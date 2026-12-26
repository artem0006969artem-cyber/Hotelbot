// Всё общение с Telegram
import { createHmac } from "node:crypto";

// Группа для заказов, если в Netlify не задана переменная CHAT_IDS
const DEFAULT_CHAT = "-1005951232292";

// Убираем частые ошибки при вставке: пробелы, кавычки, лишнее слово bot перед токеном
const clean = (v) => String(v || "").trim().replace(/^["']+|["']+$/g, "").trim();
export function config() {
  return {
    token: clean(process.env.BOT_TOKEN).replace(/^bot(?=\d)/i, ""),
    ids: clean(process.env.CHAT_IDS || process.env.CHAT_ID || DEFAULT_CHAT).split(/[,;\s]+/).map(clean).filter(Boolean),
  };
}

export async function telegram(method, data) {
  const r = await call(method, data), rows = data && data.reply_markup && data.reply_markup.inline_keyboard;
  // Если Telegram не принял цвет кнопки, отправляем то же самое с обычными кнопками: заказ должен дойти
  if (r.ok || r.error_code !== 400 || !rows || !rows.flat().some((b) => b.style) || /not modified/.test(r.description)) return r;
  const again = await call(method, { ...data, reply_markup: { inline_keyboard: rows.map((x) => x.map(({ style, ...b }) => b)) } });
  return again.ok ? again : r;
}
async function call(method, data) {
  try {
    const r = await fetch(`https://api.telegram.org/bot${config().token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data || {}),
      signal: AbortSignal.timeout(4000),
    });
    const j = await r.json();
    if (!j.ok) console.error("telegram", method, j.description);   // причина видна в логах Netlify
    return j;
  } catch (e) {
    console.error("telegram", method, e.name);
    return { ok: false, description: "no connection: " + e.name };
  }
}

// Отправка во все группы. Если группа стала супергруппой, Telegram сообщает новый номер, пробуем его
export async function sendAll(text, buttons) {
  const extra = { text, link_preview_options: { is_disabled: true }, ...(buttons ? { reply_markup: { inline_keyboard: buttons } } : {}) };
  const res = await Promise.all(config().ids.map(async (chat_id) => {
    let r = await telegram("sendMessage", { chat_id, ...extra });
    const moved = !r.ok && r.parameters && r.parameters.migrate_to_chat_id;
    if (moved) r = await telegram("sendMessage", { chat_id: moved, ...extra });
    return r.ok ? { chat: r.result.chat.id, msg: r.result.message_id } : null;
  }));
  return res.filter(Boolean);
}

// Ответ на сообщение с заказом во всех группах
export async function replyAll(msgs, text, extra) {
  const res = await Promise.all(msgs.map((m) => telegram("sendMessage", {
    chat_id: m.chat, text, reply_parameters: { message_id: m.msg, allow_sending_without_reply: true }, ...extra,
  })));
  return res.filter((r) => r.ok).map((r) => ({ chat: r.result.chat.id, msg: r.result.message_id }));
}
export const removeAll = (msgs) => Promise.all((msgs || []).map((m) => telegram("deleteMessage", { chat_id: m.chat, message_id: m.msg })));

// Telegram подписывает свои запросы этим словом, поэтому чужой запрос бот не примет
export const secret = () => createHmac("sha256", config().token).update("asia-webhook").digest("hex");

const COMMANDS = [
  { command: "stop", description: "Стоп-лист: что закончилось" },
  { command: "report", description: "Отчёт: сегодня, неделя, месяц" },
  { command: "menu", description: "Цены и позиции меню" },
  { command: "staff", description: "Пароли персонала для сайта" },
  { command: "log", description: "Кто что менял через бота" },
];
// Подключаем кнопки бота. Чужой адрес, если бот уже где-то работает, не трогаем
export async function connectBot(site) {
  const url = `${site}/.netlify/functions/bot`;
  const info = await telegram("getWebhookInfo");
  if (!info.ok) return info.description;
  const now = info.result.url;
  if (now && !now.endsWith("/.netlify/functions/bot")) return "bot is already used by another service";
  const r = await telegram("setWebhook", { url, secret_token: secret(), allowed_updates: ["message", "callback_query"] });
  if (!r.ok) return r.description;
  await telegram("setMyCommands", { commands: COMMANDS });
  return "ok" + (info.result.last_error_message ? `, last error: ${info.result.last_error_message}` : "");
}

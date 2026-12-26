import { telegram } from "./telegram.mjs";

const MARK = "\n\n———\n";   // всё после черты — ход заказа

// Дописывает ход заказа в сообщения во всех группах и обновляет кнопки
export const showLog = (rec, id, text, msgs = rec.msgs) => Promise.all(msgs.map((m) => telegram("editMessageText", {
  chat_id: m.chat, message_id: m.msg, text: text.split(MARK)[0] + (rec.log.length ? MARK + rec.log.join("\n") : ""),
  link_preview_options: { is_disabled: true }, reply_markup: { inline_keyboard: buttonsFor(rec, id) },
})));

export const ETA = [15, 30, 45, 60];   // через сколько минут принесут
// Цвета кнопок Telegram: success — зелёная, primary — синяя, danger — красная, без цвета — обычная
export const button = (text, callback_data, style) => ({ text, callback_data, ...(style ? { style } : {}) });

// Кнопки под заказом: зависят от того, на каком он этапе. done — заказ записал персонал.
// Главное действие цветное и на всю ширину, отмена отдельно под ним, чтобы не нажать случайно
export function buttonsFor(rec, id, asking) {
  const b = (text, act, style, more = "") => button(text, `o:${act}:${id}${more}`, style);
  if (rec.type === "call") return rec.st === "new" ? [[b("Иду к гостю", "going", "success")]] : [];
  if (rec.type === "service") return rec.st === "new" ? [[b("Принять", "going", "success")]] : [];
  if (!["new", "accept", "done"].includes(rec.st)) return [];
  if (asking) return [[b("Да, отменить заказ", "cancel", "danger")], [b("Назад", "back")]];
  const cancel = [b("Отменить", "ask")];
  if (rec.st === "done") return [cancel];
  if (rec.st === "accept") return [[b("Готово, несём", "ready", "primary")], cancel];
  const [a, c, d, e] = ETA.map((m) => b(`Принять · ${m} мин`, "accept", "success", ":" + m));   // гость увидит время на сайте
  return [[a, c], [d, e], cancel];
}

export const short = (x) => (x.length > 40 ? x.slice(0, 39) + "…" : x);
// Короткие кнопки по две в ряд, длинные на всю ширину, чтобы названия не обрезались
export function grid(list) {
  const rows = [], small = (b) => b.text.length <= 17;
  for (const b of list) {
    const last = rows.at(-1);
    if (last && last.length === 1 && small(last[0]) && small(b)) last.push(b); else rows.push([b]);
  }
  return rows;
}

import { telegram } from "./telegram.mjs";

const MARK = "\n\n———\n";   // всё после черты — ход заказа

// Дописывает ход заказа в сообщения во всех группах и обновляет кнопки
export const showLog = (rec, id, text, msgs = rec.msgs) => Promise.all(msgs.map((m) => telegram("editMessageText", {
  chat_id: m.chat, message_id: m.msg, text: text.split(MARK)[0] + (rec.log.length ? MARK + rec.log.join("\n") : ""),
  link_preview_options: { is_disabled: true }, reply_markup: { inline_keyboard: buttonsFor(rec, id) },
})));

// Цвета кнопок Telegram: success — зелёная, primary — синяя, danger — красная, без цвета — обычная
export const button = (text, callback_data, style) => ({ text, callback_data, ...(style ? { style } : {}) });

// Кнопки под заказом: зависят от того, на каком он этапе. done — заказ записал персонал.
// Главное действие цветное и на всю ширину, отмена отдельно под ним, чтобы не нажать случайно
export function buttonsFor(rec, id, asking) {
  const b = (text, act, style) => button(text, `o:${act}:${id}`, style);
  if (rec.type === "call") return rec.st === "new" ? [[b("Иду к гостю", "going", "success")]] : [];
  if (!["new", "accept", "done"].includes(rec.st)) return [];
  if (asking) return [[b("Да, отменить заказ", "cancel", "danger")], [b("Назад", "back")]];
  const cancel = [b("Отменить", "ask")];
  if (rec.st === "done") return [cancel];
  return [[rec.st === "new" ? b("Принять заказ", "accept", "success") : b("Готово, несём", "ready", "primary")], cancel];
}

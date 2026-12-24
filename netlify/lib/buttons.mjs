import { telegram } from "./telegram.mjs";

const MARK = "\n\n———\n";   // всё после черты — ход заказа

// Дописывает ход заказа в сообщения во всех группах и обновляет кнопки
export const showLog = (rec, id, text, msgs = rec.msgs) => Promise.all(msgs.map((m) => telegram("editMessageText", {
  chat_id: m.chat, message_id: m.msg, text: text.split(MARK)[0] + (rec.log.length ? MARK + rec.log.join("\n") : ""),
  link_preview_options: { is_disabled: true }, reply_markup: { inline_keyboard: buttonsFor(rec, id) },
})));

// Кнопки под заказом: зависят от того, на каком он этапе. done — заказ записал персонал
export function buttonsFor(rec, id, asking) {
  const b = (text, act) => ({ text, callback_data: `o:${act}:${id}` });
  if (rec.type === "call") return rec.st === "new" ? [[b("🏃 Иду", "going")]] : [];
  if (!["new", "accept", "done"].includes(rec.st)) return [];
  if (asking) return [[b("❌ Да, отменить", "cancel"), b("← Назад", "back")]];
  if (rec.st === "done") return [[b("❌ Отменить", "ask")]];
  return [[rec.st === "new" ? b("✅ Принял", "accept") : b("🍽 Готово, несём", "ready"), b("❌ Отменить", "ask")]];
}

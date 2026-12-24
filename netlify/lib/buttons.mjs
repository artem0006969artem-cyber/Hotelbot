// Кнопки под заказом: зависят от того, на каком он этапе
export function buttonsFor(rec, id, asking) {
  const b = (text, act) => ({ text, callback_data: `o:${act}:${id}` });
  if (rec.type === "call") return rec.st === "new" ? [[b("🏃 Иду", "going")]] : [];
  if (rec.st !== "new" && rec.st !== "accept") return [];
  if (asking) return [[b("❌ Да, отменить", "cancel"), b("← Назад", "back")]];
  return [[rec.st === "new" ? b("✅ Принял", "accept") : b("🍽 Готово, несём", "ready"), b("❌ Отменить", "ask")]];
}

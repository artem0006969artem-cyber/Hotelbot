// Правка меню из группы: /menu → раздел → позиция → цена или «убрать из меню»; новая позиция — внутри раздела.
// Число и название присылают ответом на сообщение бота: другие сообщения в группе бот не видит
import { ITEMS, SECTIONS, applyMenu, itemKey, sum, tashkent } from "./menu.mjs";
import { changeMenu } from "./store.mjs";
import { config, telegram } from "./telegram.mjs";
import { button, grid, short } from "./buttons.mjs";
import { line } from "./http.mjs";
import { lastActions, nameOf, sign } from "./log.mjs";

const MIN = 500, MAX = 10000000, MAX_NEW = 60;
const kb = (rows) => ({ reply_markup: { inline_keyboard: rows } });
const secOf = (item) => SECTIONS.find((s) => s.items.includes(item));
const priceOf = (i) => (i.price ? sum(i.price) : "цены нет");
const set = async (change) => applyMenu(await changeMenu(change));
// Цена из сообщения: «40000», «40 000», «40.000 сум»
const readPrice = (t) => { const m = /^(\d{1,3}(?:[ .,\u00a0]\d{3})+|\d+)\s*(?:сум|сўм|so'm|sum)?\.?$/i.exec(t.trim()); return m ? Number(m[1].replace(/\D/g, "")) : 0; };

export const menuHome = () => ({
  text: "Меню на сайте\n\nВыберите раздел, чтобы поменять цену, убрать или добавить позицию.",
  ...kb(grid(SECTIONS.map((s) => button(s.name, "m:s:" + s.id)))),
});
const sectionView = (s) => ({
  text: `${s.name}\n\nНажмите на позицию, чтобы изменить её.`,
  ...kb([
    ...s.items.map((i) => [button(`${i.hide ? "скрыто · " : ""}${short(i.name)} · ${i.price ? i.price.toLocaleString("ru-RU") : "нет цены"}`, "m:i:" + i.base, i.hide ? "danger" : "")]),
    [button("Добавить позицию", "m:a:" + s.id, "success")],
    [button("Все разделы", "m:h", "primary")],
  ]),
});
const itemView = (i, note = "") => ({
  text: `${note ? note + "\n\n" : ""}${i.name}\n${priceOf(i)}${i.hide ? "\nСкрыто: гости не видят" : ""}`,
  ...kb([
    [button("Изменить цену", "m:p:" + i.base, "primary")],
    [i.hide ? button("Вернуть в меню", "m:v:" + i.base, "success") : button("Убрать из меню", "m:v:" + i.base, "danger")],
    [button("Назад", "m:s:" + secOf(i).id)],
  ]),
});

export async function menuButton(q, act, id, old) {
  const chat_id = q.message.chat.id, sec = SECTIONS.find((s) => s.id === id), item = ITEMS.get(id);
  const show = async (view) => telegram("editMessageText", { chat_id, message_id: q.message.message_id, ...view, text: view.text + await lastActions("menu") });
  const who = nameOf(q.from);
  // Просим ответить на сообщение. Код в конце говорит, о чём речь
  const ask = (text) => telegram("sendMessage", { chat_id, text, reply_markup: { force_reply: true, input_field_placeholder: "Ответьте на это сообщение" } });
  let note = "";
  if (act === "h") await show(menuHome());
  else if (act === "s" && sec) await show(sectionView(sec));
  else if (act === "a" && sec) await ask(`Новая позиция в разделе «${sec.name}»\n\nОтветьте на это сообщение: название, запятая, цена. Например:\nСалат весенний, 45000\n\nкод: a ${sec.id}`);
  else if (item && act === "i") await show(itemView(item));
  else if (item && act === "p") await ask(`Новая цена: ${item.name}\nСейчас: ${priceOf(item)}\n\nОтветьте на это сообщение числом, например 40000\n\nкод: p ${item.base}`);
  else if (item && act === "v") {
    const { key } = item, on = item.hide;
    await set((m) => ({ ...m, hide: on ? m.hide.filter((k) => k !== key) : [...new Set([...m.hide, key])] }));
    await sign("menu", who, `${on ? "вернул(а) в меню" : "убрал(а) из меню"}: ${item.name}`);
    note = on ? "Позиция снова в меню" : "Позиция убрана с сайта";
    await show(itemView(ITEMS.get(id)));
  } else if (item && act === "u" && Number(old) > 0) {   // вернуть прежнюю цену
    const { key, price, name } = item;
    await set((m) => ({ ...m, price: { ...m.price, [key]: Number(old) } }));
    await sign("menu", who, `цена ${name}: ${sum(price)} → ${sum(Number(old))}`);
    note = "Прежняя цена возвращена";
    await show(itemView(ITEMS.get(id)));
  }
  await telegram("answerCallbackQuery", { callback_query_id: q.id, text: note });
}

export async function menuReply(msg) {
  const to = msg.reply_to_message, code = /код: ([pa]) (f?\d+(?:-\d+)?)$/.exec(to.text || "");
  if (!code || !to.from || String(to.from.id) !== config().token.split(":")[0]) return;
  const who = nameOf(msg.from, msg.sender_chat), mark = `\n\n✍️ ${who}, ${tashkent().time}`;
  const say = (view) => telegram("sendMessage", { chat_id: msg.chat.id, reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true }, ...view });
  const bad = () => say({ text: `Не понял цену. Ответьте на то же сообщение ещё раз: нужно число от ${sum(MIN)} до ${sum(MAX)}.` });
  const text = line(msg.text, 120), good = (n) => n >= MIN && n <= MAX;
  if (code[1] === "p") {
    const item = ITEMS.get(code[2]), price = readPrice(text);
    if (!item) return;
    if (!good(price)) return bad();
    const { key, base, name } = item, old = item.price;
    await set((m) => ({ ...m, price: { ...m.price, [key]: price } }));
    await sign("menu", who, `цена ${name}: ${old ? sum(old) + " → " : ""}${sum(price)}`);
    const odd = old && (price > old * 3 || price < old / 3) ? "\n\n⚠️ Цена изменилась больше чем в 3 раза, проверьте нули." : "";
    return say({ text: `Готово. ${name}\n${old ? sum(old) + " → " : ""}${sum(price)}${odd}${mark}`, ...kb(old && old !== price ? [[button("Вернуть прежнюю цену", `m:u:${base}:${old}`)]] : []) });
  }
  const sec = SECTIONS.find((s) => s.id === code[2]), cut = /^(.+?)[,;]\s*(\d[\d .,]*(?:сум)?)$/i.exec(text) || /^(.+?)\s+(\d[\d ]*)$/.exec(text);
  if (!sec) return;
  const name = cut ? line(cut[1].replace(/[<>&"'`|~]/g, ""), 60) : "", price = cut ? readPrice(cut[2]) : 0;
  if (!/\p{L}/u.test(name)) return say({ text: "Нужны название и цена через запятую, например: Салат весенний, 45000" });
  if (!good(price)) return bad();
  const same = sec.items.find((i) => i.name.toLowerCase() === name.toLowerCase());
  if (same) return say(itemView(same, "Такая позиция уже есть:"));
  let full = false;
  await set((m) => { full = m.add.length >= MAX_NEW; return full ? m : { ...m, add: [...m.add.filter((a) => a.sec !== sec.id || a.name !== name), { sec: sec.id, name, price }] }; });
  if (full) return say({ text: `Через бота можно добавить не больше ${MAX_NEW} позиций.` });
  const item = [...ITEMS.values()].find((i) => i.key === itemKey(sec, name));
  await sign("menu", who, `добавил(а): ${name}, ${sum(price)}`);
  return say(itemView(item, `Добавлено в раздел «${sec.name}». На всех языках будет это название.${mark}`));
}

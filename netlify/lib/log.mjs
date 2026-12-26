// Подписи: кто и когда что сделал через бота
import { addLog, getLog } from "./store.mjs";
import { tashkent } from "./menu.mjs";

// Имя того, кто нажал кнопку или написал. Скрытый админ пишет от имени группы
export const nameOf = (from, chat) => (chat && chat.title ? chat.title + " (скрытый админ)" : [from && from.first_name, from && from.last_name].filter(Boolean).join(" ")).slice(0, 40) || "Персонал";
const when = (t) => { const { day, time } = tashkent(t); return day === tashkent().day ? time : `${day.slice(8)}.${day.slice(5, 7)} ${time}`; };
const row = (x) => `${when(x.t)} · ${x.who}: ${x.what}`;
// Журнал не должен мешать самому действию: если не записался, работаем дальше
const safe = async (f, or) => { try { return await f(); } catch (e) { console.error("log", e); return or; } };

export const sign = (kind, who, what) => safe(() => addLog(kind, who, what));
// Последние изменения под списком
export async function lastActions(kind, n = 5) {
  const list = (await safe(getLog, [])).filter((x) => x.kind === kind).slice(0, n);
  return list.length ? "\n\nПоследние изменения:\n" + list.map(row).join("\n") : "";
}
export async function logText() {
  const list = (await safe(getLog, [])).slice(0, 30);
  return "✍️ Кто что менял\n\n" + (list.length ? list.map(row).join("\n") : "Пока ничего не меняли");
}

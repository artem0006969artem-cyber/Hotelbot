// Каждые две минуты в рабочие часы: напоминает в группе о заказах, которые никто не принял
import { changeRecord, getRecord, stopWaiting, waitingIds } from "../lib/store.mjs";
import { removeAll, replyAll } from "../lib/telegram.mjs";

const STEPS = [4, 10], TOO_OLD = 60;   // минуты

async function check(id) {
  const rec = await getRecord(id), min = rec ? Math.floor((Date.now() - rec.t) / 60000) : 0;
  if (!rec || rec.st !== "new" || min > TOO_OLD) return stopWaiting(id);
  const n = rec.n || 0;
  if (min < STEPS[n]) return;
  // Сначала отмечаем, потом пишем: два запуска подряд не напомнят дважды
  const { done } = await changeRecord(id, (r) => (r.st === "new" && (r.n || 0) === n ? { ...r, n: n + 1 } : null));
  if (!done) return;
  const what = rec.type === "order" ? `Заказ № ${rec.no}` : rec.type === "call" ? "Вызов официанта" : "Просьба гостя";
  const sent = await replyAll(rec.msgs, n ? `⚠️ ${what}: ответа нет уже ${min} мин. Примите и позвоните гостю.` : `⏰ ${what} ждёт уже ${min} мин. Никто не нажал кнопку.`);
  if (n + 1 >= STEPS.length) await stopWaiting(id);
  const kept = await changeRecord(id, (r) => (r.st === "new" ? { ...r, rem: [...(r.rem || []), ...sent] } : null));
  if (!kept.done) await removeAll(sent);   // пока писали, заказ приняли
}

export default async () => {
  for (const id of await waitingIds()) await check(id).catch((e) => console.error("remind", id, e));
};
export const config = { schedule: "*/2 5-17 * * *" };   // 10:00–22:58 по Ташкенту

// Хранилище Netlify Blobs: статусы заказов, стоп-лист и пароли персонала (зашифрованные). Имён и телефонов гостей здесь нет, они только в Telegram
import { getStore } from "@netlify/blobs";

const store = () => getStore({ name: "hotel", consistency: "strong" });

export const newId = (v) => /^[A-Za-z0-9]{12}$/.test(v || "");
export const getRecord = (id) => store().get("rec/" + id, { type: "json" });
// Вместе с записью ставим метку «ждёт ответа»: по ней бот напоминает о забытых заказах
export const addRecord = (id, rec) => Promise.all([
  store().setJSON("rec/" + id, rec),
  ...(rec.st === "new" ? [store().setJSON("wait/" + id, { t: rec.t })] : []),
]);
export const stopWaiting = (id) => store().delete("wait/" + id);
export const waitingIds = async () => (await store().list({ prefix: "wait/" })).blobs.map((b) => b.key.slice(5));
export const removeRecord = (id) => Promise.all([store().delete("rec/" + id), stopWaiting(id)]);

// Меняем запись так, чтобы два одновременных нажатия не перебили друг друга.
// change возвращает новую запись или null, если менять нечего
export async function changeRecord(id, change) {
  const s = store();
  for (let i = 0; i < 4; i++) {
    const cur = await s.getWithMetadata("rec/" + id, { type: "json" });
    if (!cur) return { rec: null, done: false };
    const next = change(cur.data);
    if (!next) return { rec: cur.data, done: false };
    const r = await s.setJSON("rec/" + id, next, { onlyIfMatch: cur.etag });
    if (r.modified) return { rec: next, done: true };
  }
  throw new Error("busy");
}
export async function allRecords() {
  const s = store(), { blobs } = await s.list({ prefix: "rec/" });
  const out = [];
  for (let i = 0; i < blobs.length; i += 25) {
    out.push(...await Promise.all(blobs.slice(i, i + 25).map(async (b) => ({ key: b.key, rec: await s.get(b.key, { type: "json" }) }))));
  }
  return out.filter((x) => x.rec);
}
export const removeKey = (key) => store().delete(key);

// Общие списки: читаем, меняем, пишем так, чтобы одновременные правки не потерялись
async function update(key, empty, change) {
  const s = store();
  for (let i = 0; i < 4; i++) {
    const cur = await s.getWithMetadata(key, { type: "json" });
    const next = change(cur ? cur.data : empty);
    const r = await s.setJSON(key, next, cur ? { onlyIfMatch: cur.etag } : { onlyIfNew: true });
    if (r.modified) return next;
  }
  throw new Error("busy");
}
// Временное место для проверки: { lat, lon, r, until }. Хранится здесь, потому что код проекта открыт всем
export const getPlace = () => store().get("place", { type: "json" });
export const setPlace = (p) => store().setJSON("place", p);
export const getStop = async () => (await store().get("stop", { type: "json" })) || [];
export async function toggleStop(key) {
  const list = await update("stop", [], (l) => (l.includes(key) ? l.filter((k) => k !== key) : [...l, key]));
  return { list, off: list.includes(key) };
}
// Кто что менял через бота: последние действия, новые сверху. kind: stop, menu, staff
export const getLog = async () => (await store().get("log", { type: "json" })) || [];
export const addLog = (kind, who, what) => update("log", [], (l) => [{ t: Date.now(), kind, who, what }, ...l].slice(0, 200));
// Неверные пароли персонала за последний час: { ip, t }
export const getFails = async () => (await store().get("fails", { type: "json" })) || [];
export const addFail = (ip) => update("fails", [], (l) => [...l.filter((f) => Date.now() - f.t < 3600000), { ip, t: Date.now() }].slice(-200));
// Правки меню: { price: { ключ: цена }, hide: [ключ], add: [{ sec, name, price }] }
const NO_MENU = { price: {}, hide: [], add: [] };
export const getMenu = async () => (await store().get("menu", { type: "json" })) || NO_MENU;
export const changeMenu = (change) => update("menu", NO_MENU, change);
// Итоги дней: сами заказы удаляются через две недели, а для отчёта за месяц нужны только суммы
export const saveDay = (day, stats) => store().setJSON("day/" + day, stats);
export const getDay = (day) => store().get("day/" + day, { type: "json" });
export const savedDays = async () => (await store().list({ prefix: "day/" })).blobs.map((b) => b.key.slice(4));
// Персонал: { "номер в Telegram": { name, hash } }
export const getStaff = async () => (await store().get("staff", { type: "json" })) || {};
export const setStaff = (uid, person) => update("staff", {}, (all) => {
  const next = { ...all };
  if (person) next[uid] = person; else delete next[uid];
  return next;
});

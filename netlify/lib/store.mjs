// Хранилище Netlify Blobs: статусы заказов и стоп-лист. Имён и телефонов гостей здесь нет, они только в Telegram
import { getStore } from "@netlify/blobs";

const store = () => getStore({ name: "hotel", consistency: "strong" });

export const newId = (v) => /^[A-Za-z0-9]{12}$/.test(v || "");
export const getRecord = (id) => store().get("rec/" + id, { type: "json" });
export const addRecord = (id, rec) => store().setJSON("rec/" + id, rec);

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

export const getStop = async () => (await store().get("stop", { type: "json" })) || [];
export async function toggleStop(key) {
  const s = store();
  for (let i = 0; i < 4; i++) {
    const cur = await s.getWithMetadata("stop", { type: "json" });
    const list = cur ? cur.data : [], off = !list.includes(key);
    const next = off ? [...list, key] : list.filter((k) => k !== key);
    const r = await s.setJSON("stop", next, cur ? { onlyIfMatch: cur.etag } : { onlyIfNew: true });
    if (r.modified) return { list: next, off };
  }
  throw new Error("busy");
}

// Вход персонала: пароль из бота → пропуск на одну смену
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { config } from "./telegram.mjs";
import { getStaff } from "./store.mjs";

const SHIFT_MS = 12 * 3600 * 1000;
const sign = (kind, v) => createHmac("sha256", config().token).update(`asia-${kind}:${v}`).digest("hex");
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export const newPin = () => String(randomInt(1e8)).padStart(8, "0");
export const pinHash = (pin) => sign("pin", pin);

export async function login(pin) {
  const hash = pinHash(String(pin || "").replace(/\D/g, ""));
  const found = Object.entries(await getStaff()).find(([, p]) => same(p.hash, hash));
  if (!found) return null;
  const [uid, p] = found, until = Date.now() + SHIFT_MS;
  return { name: p.name, token: `${uid}.${until}.${sign("pass", `${uid}.${until}.${p.hash}`)}` };
}
// Кто это. Пропуск перестаёт работать, если пароль сменили или доступ закрыли
export async function whoIs(token) {
  const [uid, until, mark] = String(token || "").split(".");
  if (!mark || !(Number(until) > Date.now())) return null;
  const p = (await getStaff())[uid];
  return p && same(mark, sign("pass", `${uid}.${until}.${p.hash}`)) ? { uid, name: p.name } : null;
}

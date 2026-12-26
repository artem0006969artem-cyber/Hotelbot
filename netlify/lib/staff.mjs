// Вход персонала: пароль из бота → пропуск на одну смену
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { config } from "./telegram.mjs";
import { addFail, getFails, getStaff } from "./store.mjs";

const SHIFT_MS = 12 * 3600 * 1000;
const sign = (kind, v) => createHmac("sha256", config().token).update(`asia-${kind}:${v}`).digest("hex");
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export const pinHash = (pin) => sign("pin", pin);
// Четыре цифры, у каждого свои: простые вроде 1111 и 1234 не выдаём
const EASY = /^(\d)\1{3}$|^(0123|1234|2345|3456|4567|5678|6789|9876|8765|7654|6543|5432|4321|3210)$/;
export function newPin(all) {
  const used = new Set(Object.values(all).map((p) => p.hash));
  for (;;) {
    const pin = String(randomInt(1e4)).padStart(4, "0");
    if (!EASY.test(pin) && !used.has(pinHash(pin))) return pin;
  }
}
// Короткий пароль легко перебрать, поэтому считаем ошибки за час: 6 с одного адреса или 30 всего — вход закрыт
const MAX_IP = 6, MAX_ALL = 30;
export async function loginLocked(ip) {
  const hour = (await getFails()).filter((f) => Date.now() - f.t < 3600000), me = sign("ip", ip).slice(0, 16);
  return hour.length >= MAX_ALL || hour.filter((f) => f.ip === me).length >= MAX_IP;
}
// Возвращает true, если пора предупредить группу
export async function loginFailed(ip) {
  const me = sign("ip", ip).slice(0, 16), list = await addFail(me), mine = list.filter((f) => f.ip === me).length;
  return mine === MAX_IP || list.length === MAX_ALL;
}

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

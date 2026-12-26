// Каждый вечер в 22:10 по Ташкенту присылает отчёт в группу. В воскресенье — ещё за 7 дней, в последний день месяца — за месяц
import { periodReport, report } from "../lib/report.mjs";
import { tashkent } from "../lib/menu.mjs";
import { connectBot, sendAll } from "../lib/telegram.mjs";

export default async () => {
  await sendAll(await report(true));
  const { day } = tashkent(), date = new Date(day + "T00:00:00Z"), next = new Date(date.getTime() + 86400000);
  if (date.getUTCDay() === 0) await sendAll(await periodReport(7));
  if (next.getUTCDate() === 1) await sendAll(await periodReport(date.getUTCDate()));
  if (process.env.URL) await connectBot(process.env.URL);   // заодно проверяем, что кнопки подключены
};
export const config = { schedule: "10 17 * * *" };

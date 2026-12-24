// Каждый вечер в 22:10 по Ташкенту присылает отчёт в группу
import { report } from "../lib/report.mjs";
import { connectBot, sendAll } from "../lib/telegram.mjs";

export default async () => {
  await sendAll(await report(true));
  if (process.env.URL) await connectBot(process.env.URL);   // заодно проверяем, что кнопки подключены
};
export const config = { schedule: "10 17 * * *" };

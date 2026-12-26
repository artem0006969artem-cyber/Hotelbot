// Окно персонала: запись заказов, которые гость сделал лично. Загружается только при входе
(() => {
  const KEY = "asia-staff", URL_ = "/.netlify/functions/staff";
  const css = document.createElement("style");
  css.textContent = `
.staff{position:fixed;inset:0;z-index:50;display:none;flex-direction:column;background:#141d3a;color:var(--ivory);font:500 16px/1.4 Manrope,sans-serif}
.staff.open{display:flex}
.staff>*{width:100%;max-width:640px;margin:0 auto}
.staff header{display:flex;align-items:center;gap:8px;padding:max(12px,env(safe-area-inset-top)) 16px 8px}
.staff h2{flex:1;margin:0;font-size:26px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.staff button:not(.pick-btn){font:600 15px Manrope,sans-serif;color:inherit;cursor:pointer}
.staff button.plain:not(.pick-btn){min-height:44px;padding:0 12px;border:0;background:none;color:var(--gold)}
.staff .pill{min-height:44px;padding:8px 14px;border-radius:14px;border:1px solid var(--edge);background:rgba(255,255,255,.08);white-space:nowrap}
.staff button.pill.on:not(.pick-btn){background:var(--gold);color:var(--indigo);border-color:transparent}
.staff .row{display:flex;gap:8px}.staff .row>.pill{flex:1 1 auto;padding:8px 6px}
.staff .tabs{padding:0 16px 10px}
.staff main{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:4px 16px 20px}
.staff .cats{display:flex;gap:8px;overflow-x:auto;margin:10px -16px 6px;padding:0 16px 4px;scrollbar-width:none}
.staff .it{display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid rgba(246,236,216,.12)}
.staff .it>div:first-child{flex:1;min-width:0}
.staff .it small,.staff .dim{display:block;color:var(--muted);font-size:14px}
.staff .cnt{display:flex;align-items:center;gap:4px}
.staff .cnt button:not(.pick-btn){width:44px;height:44px;border-radius:14px;border:1px solid var(--edge);background:rgba(255,255,255,.1);font-size:22px}
.staff .cnt b{min-width:30px;text-align:center}
.staff h3{margin:20px 0 8px;font:600 15px Manrope,sans-serif;color:var(--muted)}
.staff .room-input{margin-top:8px}
.staff .foot{padding:10px 16px max(14px,env(safe-area-inset-bottom));border-top:1px solid rgba(246,236,216,.16)}
.staff .foot .total{border:0;margin:0 0 8px;padding:0}
.staff .foot .pick-btn{margin:0;width:100%}
.staff .foot:empty{display:none}
.staff .err:empty{display:none}
.staff .off{opacity:.55}.staff .off b{text-decoration:line-through}
.staff pre{margin:0;padding:14px 16px;border-radius:16px;background:rgba(255,255,255,.07);white-space:pre-wrap;font:500 15px/1.5 Manrope,sans-serif}
.staff .in{max-width:340px;margin:12vh auto 0;text-align:center}`;
  document.head.append(css);
  const box = document.createElement("div");
  box.className = "staff";
  box.lang = "ru";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-label", "Окно персонала");
  document.body.append(box);

  const ru = arr => arr[0], money = n => n.toLocaleString("ru-RU") + " сум";
  let GROUPS = [], ALL = new Map();
  function readMenu() {   // цены и позиции могли измениться в Telegram командой /menu
    GROUPS = [[FOOD, "f"], [DRINKS, ""]].flatMap(([list, p]) => list.map((c, ci) => ({
      name: ru(c.t), items: c.items.map((it, ii) => ({ base: `${p}${ci}-${ii}`, name: ru(it.n), price: parsePrice(it.p), off: it.off })).filter(i => i.price && !i.off),
    }))).filter(g => g.items.length);
    ALL = new Map(GROUPS.flatMap(g => g.items).map(i => [i.base, i]));
    for (const base of picked.keys()) if (!ALL.has(base)) picked.delete(base);
    if (cat >= GROUPS.length) cat = 0;
  }

  let me = null, view = "menu", cat = 0, query = "", busy = false, id = "", no = "", sureId = "";
  let form = { where: "room", num: "", pay: "", note: "" };
  const picked = new Map();
  try { me = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
  const q = s => box.querySelector(s);
  const total = () => [...picked].reduce((a, [b, n]) => a + ALL.get(b).price * n, 0);

  const WHY = { pin: "Пароль не подошёл. Новый можно получить в группе командой /staff", pass: "Смена закончилась, войдите снова", locked: "Много неверных попыток, вход закрыт. Попробуйте через час", "too many": "Слишком много попыток, подождите минуту",
    room: "Такой комнаты в отеле нет", menu: "Цены обновились. Проверьте сумму и запишите ещё раз", limit: "Не больше 200 порций одной позиции" };
  async function ask(act, data) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 20000);
    try {
      const r = await fetch(URL_, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ act, token: me && me.token, ...data }), signal: stop.signal });
      const j = await r.json();
      if (j.ok) return j;
      if (j.error === "pass") signOut();
      if (j.error === "menu") { await refreshState(); readMenu(); throw { text: WHY.menu, menu: true }; }
      throw { text: WHY[j.error] };
    } catch (e) {
      throw { text: e.text || "Нет связи, попробуйте ещё раз", menu: e.menu };
    } finally { clearTimeout(timer); }
  }
  function signOut() {
    me = null;
    try { localStorage.removeItem(KEY); } catch (e) {}
    staffButton();
    draw();
  }

  const counter = i => `<div class="cnt">${picked.get(i.base) ? `<button data-minus="${i.base}" aria-label="Убрать ${escHTML(i.name)}">−</button><b>${picked.get(i.base)}</b>` : ""}<button data-plus="${i.base}" aria-label="Добавить ${escHTML(i.name)}">+</button></div>`;
  const rowOf = i => `<div class="it"><div>${escHTML(i.name)}<small>${money(i.price)}</small></div>${counter(i)}</div>`;
  const pills = (name, list) => `<div class="row">${list.map(([v, t]) => `<button class="pill ${form[name] === v ? "on" : ""}" aria-pressed="${form[name] === v}" data-set="${name}:${v}">${t}</button>`).join("")}</div>`;
  function found() {
    const words = plain(query).split(/\s+/).filter(Boolean);
    return words.length ? [...ALL.values()].filter(i => words.every(w => hasWord(plain(i.name), w))) : GROUPS[cat].items;
  }
  const listHTML = () => found().map(rowOf).join("") || `<p class="dim">Ничего не нашлось</p>`;

  function draw() {
    if (!me) {
      box.innerHTML = `<header><h2></h2><button class="plain" data-do="close">Закрыть</button></header>
        <main><form class="in"><h2>Вход для персонала</h2><input class="room-input" id="staffPin" type="password" inputmode="numeric" autocomplete="current-password" placeholder="Пароль" aria-label="Пароль">
        <p class="err" role="alert"></p><button class="pick-btn">Войти</button><p class="dim">Пароль выдаёт бот в группе отеля по команде /staff</p></form></main>`;
      q("form").addEventListener("submit", enter);
      return;
    }
    const head = `<header><h2>${escHTML(me.name)}</h2><button class="plain" data-do="out">Выйти</button><button class="plain" data-do="close">Закрыть</button></header>
      <div class="tabs row"><button class="pill ${view === "today" ? "" : "on"}" data-do="menu">Новый заказ</button><button class="pill ${view === "today" ? "on" : ""}" data-do="today">За сегодня</button></div>`;
    if (view === "menu") {
      box.innerHTML = `${head}<main><input class="room-input" id="staffFind" type="search" placeholder="Найти блюдо или напиток" aria-label="Поиск" value="${escHTML(query)}" autocomplete="off">
        <div class="cats">${GROUPS.map((g, i) => `<button class="pill ${i === cat ? "on" : ""}" data-group="${i}">${escHTML(g.name)}</button>`).join("")}</div><div class="list">${listHTML()}</div></main><div class="foot"></div>`;
      q("#staffFind").addEventListener("input", e => { query = e.target.value; q(".cats").style.display = query.trim() ? "none" : ""; q(".list").innerHTML = listHTML(); });
      q(".cats").style.display = query.trim() ? "none" : "";
      foot();
    } else if (view === "check") {
      box.innerHTML = `${head}<main><button class="plain" data-do="menu" style="padding-left:0">← Добавить ещё</button><div class="list">${[...picked.keys()].map(b => rowOf(ALL.get(b))).join("")}</div>
        <h3>Где гость</h3>${pills("where", [["room", "В номере"], ["table", "За столом"], ["here", "На месте"]])}
        ${form.where === "here" ? "" : `<input class="room-input" id="staffNum" inputmode="numeric" maxlength="8" autocomplete="off" placeholder="${form.where === "room" ? "Номер комнаты" : "Номер стола, необязательно"}" value="${escHTML(form.num)}">`}
        <h3>Оплата</h3>${pills("pay", [["cash", "💵 Наличными"], ["card", "💳 Картой"]])}
        <h3>Комментарий</h3><input class="room-input" id="staffNote" maxlength="200" autocomplete="off" placeholder="Необязательно" value="${escHTML(form.note)}"></main>
        <div class="foot"><div class="total"><span>Итого</span><b>${money(total())}</b></div><p class="err" role="alert"></p><button class="pick-btn" data-do="save">Записать заказ</button></div>`;
      if (q("#staffNum")) q("#staffNum").addEventListener("input", e => { form.num = e.target.value; id = ""; });
      q("#staffNote").addEventListener("input", e => { form.note = e.target.value; id = ""; });
    } else {
      box.innerHTML = `${head}<main><p class="dim">Загружаем…</p></main>`;
      today();
    }
  }
  function foot() {
    const n = [...picked.values()].reduce((a, b) => a + b, 0);
    q(".foot").innerHTML = n ? `<div class="total"><span>Выбрано: ${n}</span><b>${money(total())}</b></div><button class="pick-btn" data-do="check">Далее</button>` : "";
  }
  async function enter(e) {
    e.preventDefault();
    if (busy) return;
    busy = true;
    q(".err").textContent = "";
    try {
      const r = await ask("login", { pin: q("#staffPin").value });
      me = { name: r.name, token: r.token };
      try { localStorage.setItem(KEY, JSON.stringify(me)); } catch (err) {}
      staffButton();
      view = "menu";
      if ($("guestSheet").classList.contains("must")) $("guestSheet").classList.remove("open");
      draw();
    } catch (err) { if (q(".err")) q(".err").textContent = err.text; } finally { busy = false; }
  }
  async function save(btn) {
    if (busy) return;
    const bad = t => { if (q(".foot .err")) q(".foot .err").textContent = t; };
    if (form.where === "room" && !ROOMS.has(cleanNum(form.num))) return bad(form.num.trim() ? WHY.room : "Укажите номер комнаты");
    if (!form.pay) return bad("Выберите оплату: наличными или картой");
    busy = true;
    btn.disabled = true;
    btn.textContent = "Записываем…";
    bad("");
    if (!id) { id = newId(); no = String(1000 + Math.floor(Math.random() * 9000)); }
    try {
      const r = await ask("order", { id, no, menu: MENU_ID, total: total(), items: [...picked], where: form.where, num: cleanNum(form.num), pay: form.pay, note: form.note });
      picked.clear();
      form = { where: "room", num: "", pay: "", note: "" };
      toast(`Заказ № ${no} записан` + (r.told === false ? ", но в Telegram не ушёл" : ""));
      id = ""; query = ""; cat = 0; view = "menu";
      busy = false;
      draw();
    } catch (e) {
      busy = false;
      if (!me) return toast(e.text);
      if (e.menu) {   // показываем новые цены
        id = "";
        if (!picked.size) view = "menu";
        draw();
        return bad(e.text);
      }
      btn.disabled = false;
      btn.textContent = "Записать заказ";
      bad(e.text);
    }
  }
  async function today() {
    try {
      const r = await ask("today");
      if (view !== "today") return;
      q("main").innerHTML = `<pre>${escHTML(r.report)}</pre><h3>Записал персонал</h3>` + (r.list.map(o => `<div class="it ${o.off ? "off" : ""}"><div><b>№ ${o.no} · ${money(o.sum)}</b><small>${o.time} · ${escHTML(o.where)} · ${o.pay === "card" ? "картой" : "наличными"} · ${escHTML(o.by)}</small><small>${o.items.map(([n, c]) => `${c} × ${escHTML(n)}`).join(", ")}</small></div>${o.off ? "отменён" : o.mine ? `<button class="pill" data-cancel="${o.id}">Отменить</button>` : ""}</div>`).join("") || `<p class="dim">Пока ничего не записано</p>`);
    } catch (e) {
      if (me && view === "today") q("main").innerHTML = `<p class="err">${e.text}</p><button class="pill" data-do="today">Повторить</button>`;
      else if (!me) toast(e.text);
    }
  }
  box.addEventListener("click", async e => {
    const b = e.target.closest("button");
    if (!b || busy) return;
    const d = b.dataset;
    if (d.plus || d.minus) {
      const base = d.plus || d.minus, n = (picked.get(base) || 0) + (d.plus ? 1 : -1);
      if (n > 200) return toast(WHY.limit);
      if (n > 0) picked.set(base, n); else picked.delete(base);
      id = "";
      if (view === "check") { if (!picked.size) view = "menu"; const y = q("main").scrollTop; draw(); q("main").scrollTop = y; return; }
      b.closest(".cnt").outerHTML = counter(ALL.get(base));
      foot();
    } else if (d.group) { cat = +d.group; const x = q(".cats").scrollLeft; draw(); q(".cats").scrollLeft = x; }
    else if (d.set) { const [k, v] = d.set.split(":"); form[k] = v; if (k === "where") form.num = ""; id = ""; const y = q("main").scrollTop; draw(); q("main").scrollTop = y; }
    else if (d.cancel) {
      if (sureId !== d.cancel) { sureId = d.cancel; b.textContent = "Точно?"; return; }
      b.disabled = true;
      try { await ask("cancel", { id: d.cancel }); toast("Заказ отменён"); } catch (err) { toast(err.text); }
      sureId = "";
      if (me) draw();
    } else if (d.do === "close") history.back();
    else if (d.do === "out") signOut();
    else if (d.do === "save") save(b);
    else if (d.do) { view = d.do; sureId = ""; draw(); }
  });
  window.staffOpen = () => {
    if (box.classList.contains("open")) return;
    try { me = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
    readMenu();
    draw();
    box.classList.add("open");
    history.pushState({ ...history.state, staff: true }, "");   // «Назад» закрывает окно
  };
  window.addEventListener("popstate", () => {
    if (!box.classList.contains("open")) return;
    box.classList.remove("open");
    if (!me && !guestOk() && !$("guestSheet").classList.contains("open")) openGuest();
  });
})();

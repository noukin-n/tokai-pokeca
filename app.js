const DATA = window.DATA || { updated: "", items: [] };
const KEY = window.CHECK_KEY;
const WD = ["日","月","火","水","木","金","土"];
const PREFS = ["すべて","愛知","岐阜","三重","全国"];
const openDetails = new Set();
let sameUrl = new Map();
let query = "";  // 店名・商品名で探す（保存しない。2026-11-17〜）
const norm = s => (s || "").normalize("NFKC").toLowerCase().replace(/\s/g, "");

// skipped：「応募しない」にした抽選（受付中の一覧から隠す。2026-11-18〜）
let state = { checked: {}, result: {}, skipped: {}, pref: "すべて", hideDone: false, tab: "open" };
try { Object.assign(state, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (e) {}
state.result = state.result || {};
state.skipped = state.skipped || {};
let showSkipped = false;  // 隠した抽選を一時的に出す（保存しない）
function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }

const toDate = a => a ? new Date(a[0], a[1] - 1, a[2], a[3] ?? 0, a[4] ?? 0) : null;
// データは false・空の項目と pref を省いている（2026-11-18〜）。ここで補う
const items = DATA.items.map(it => ({ applyUrl: "", applyText: "", method: "", prefNote: "", sourceUrl: "", ...it,
  pref: it.pref || (it.prefs || []).join("・"), at: new Date(it.y, it.m - 1, it.d, it.hh, it.mm), annDate: toDate(it.annAt), buyEndDate: toDate(it.buyEnd), openDate: toDate(it.openAt) }))
  .sort((a, b) => a.at - b.at);

function dayDiff(d, now) {
  const a = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const b = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((a - b) / 86400000);
}
const pad = n => String(n).padStart(2, "0");
const shortShop = it => it.shop.split("（")[0];
const md = d => `${d.getMonth() + 1}/${d.getDate()}（${WD[d.getDay()]}）`;
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function link(cls, text, href) { const a = el("a", cls, text); a.href = href; a.target = "_blank"; a.rel = "noopener"; return a; }

// 締切後も表示するのは「応募済み」にしたものだけ。購入期間が終わったら消す
function isWaiting(it, now) {
  return it.at < now && !!state.checked[it.id] && !(it.buyEndDate && it.buyEndDate < now);
}

function renderTabs(nWait) {
  for (const [id, key] of [["tab-open", "open"], ["tab-wait", "wait"]]) {
    document.getElementById(id).setAttribute("aria-selected", String(state.tab === key));
  }
  const n = document.getElementById("wait-n");
  n.textContent = nWait;
  n.hidden = nWait === 0;
}

function renderFilters() {
  const box = document.getElementById("filters");
  box.textContent = "";
  for (const p of PREFS) {
    const b = el("button", "chip", p);
    b.type = "button";
    b.setAttribute("aria-pressed", String(state.pref === p));
    b.addEventListener("click", () => { state.pref = p; save(); render(); });
    box.append(b);
  }
  if (state.tab !== "open") return;
  const t = el("label", "toggle");
  const cb = document.createElement("input");
  cb.type = "checkbox"; cb.id = "hide-done"; cb.checked = state.hideDone;
  cb.addEventListener("change", () => { state.hideDone = cb.checked; save(); render(); });
  t.append(cb, "応募済みを隠す");
  box.append(t);
}

function details(it) {
  const det = el("details");
  det.open = openDetails.has(it.id);
  det.addEventListener("toggle", () => { det.open ? openDetails.add(it.id) : openDetails.delete(it.id); });
  det.append(el("summary", null, "応募方法・条件"));
  if (it.short) det.append(el("p", null, `商品：${it.product}`));
  if (it.prefNote) det.append(el("p", null, `対象：${it.pref}（${it.prefNote}）`));
  if (it.method && it.method !== "—") det.append(el("p", null, it.method));
  det.append(el("p", null, `当選発表：${it.ann}　／　購入期間：${it.buy}`));
  return det;
}

// ホーム画面に追加したアプリとして開いているか（2026-12-28〜）
const IS_APP = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
// 応募ページをアプリだけに出す抽選（appOnly）で、ブラウザから開いているとき：代わりに、上の「ホーム画面に追加」の案内を開くボタンを出す
function appOnlyButton() {
  const b = el("button", "btn", "応募ページはアプリから（追加のしかた）");
  b.type = "button";
  b.addEventListener("click", () => {
    const d = document.querySelector(".install");
    d.open = true;
    d.scrollIntoView({ block: "start" });
  });
  return b;
}

function links(it) {
  const box = el("div", "links");
  if (it.applyUrl && it.appOnly && !IS_APP) box.append(appOnlyButton());
  else if (it.applyUrl) box.append(link("btn primary", it.kind === "X" ? "応募ポストへ" : (it.kind === "店頭" && !it.lp) ? "応募ページ（店内で開く）" : "応募ページへ", it.applyUrl));
  // アプリ抽選の「アプリ内（…）」は応募ボタンの場所に出すと違和感があるので出さない（2026-12-02 ユーザーの希望。応募方法は札と「応募方法・条件」に出る）
  else if (it.applyText && it.kind !== "アプリ") box.append(el("span", "instore", it.applyText));
  if (it.sourceUrl && it.sourceUrl !== it.applyUrl) box.append(link("btn", "店舗の告知", it.sourceUrl));
  srcLinks(box, it);
  return box;
}

// 店舗・公式の告知を確かめられていない抽選の出典（黄色のボタン。2026-12-02〜。前は「情報アカウント調べ」「公式未確認」の札）
// ボタンは1つだけ。出典が複数なら、押すとサイト名の一覧が開く（2026-12-02 ユーザーの希望）
function srcLinks(box, it) {
  const s = it.srcs || [];
  if (s.length === 1) { box.append(link("btn src", "情報元の確認", s[0].u)); return; }
  if (!s.length) return;
  const d = el("details", "srcmenu");
  d.append(el("summary", "btn src", "情報元の確認 ▾"));
  const list = el("div", "srclist");
  for (const x of s) list.append(link(null, x.n, x.u));
  d.append(list);
  box.append(d);
}

// 応募方法・確認状況・県の札（受付中と結果待ちのカードで共通。2026-11-15〜）
function tags(l1, it) {
  l1.append(el("span", "tag " + it.kind, it.kind));
  if (it.lp) l1.append(el("span", "tag LivePocket", "LivePocket"));
  if (it.member) l1.append(el("span", "tag serial", "会員限定"));  // 店・アプリなどの会員だけ応募できる（2026-11-18〜）
  if (it.serial) l1.append(el("span", "tag serial", "シリアルコード"));  // 応募にシリアルコードが要る（2026-11-18〜）
  if (it.chain) l1.append(el("span", "tag chain", "取扱店は要確認"));
  for (const b of it.box || []) l1.append(el("span", "tag box" + (b.includes("記載なし") ? " unk" : ""), b));  // シュリンク・箱・テープカットの有無（2026-11-28〜）
  l1.append(el("span", "pref", it.pref));
}

// 今日〆の残り時間。1分ごとに、この数字だけを書き換える（2026-11-15〜）
function leftText(at, now) {
  const min = Math.max(0, Math.floor((at - now) / 60000));
  return min >= 60 ? `あと${Math.floor(min / 60)}時間${min % 60}分` : `あと${min}分`;
}

function openCard(it) {
  const done = !!state.checked[it.id];
  const c = el("article", "card" + (done ? " done" : ""));
  const btn = el("button", "check");
  btn.type = "button";
  btn.setAttribute("aria-pressed", String(done));
  btn.setAttribute("aria-label", (done ? "応募済みを取り消す：" : "応募済みにする：") + it.shop);
  btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  btn.addEventListener("click", () => {
    if (state.checked[it.id]) delete state.checked[it.id]; else { state.checked[it.id] = true; delete state.skipped[it.id]; }
    save(); render();
  });
  const skipped = !!state.skipped[it.id];
  if (skipped) c.classList.add("skipped");
  const body = el("div", "body");
  const l1 = el("div", "line1");
  l1.append(el("span", "time" + (it.hasTime ? "" : " notime"), it.hasTime ? `${pad(it.hh)}:${pad(it.mm)}〆` : "時刻の記載なし"));
  // 今日〆で時刻が分かっているものは残り時間を出す（2026-11-14〜）
  const now = new Date();
  // 受付がまだ始まっていない抽選（2026-12-29〜）。始まる時刻になったら tick が作り直して消える
  const notYet = it.openDate && it.openDate > now;
  if (notYet) {
    const h = it.openAt[3] || it.openAt[4] ? `${it.openDate.getHours()}:${pad(it.openDate.getMinutes())}` : "";
    const day = dayDiff(it.openDate, now) === 0 ? "今日" : `${it.openAt[1]}/${it.openAt[2]} `;
    l1.append(el("span", "tag soon", `${day}${h}から受付`));
  }
  if (it.hasTime && !done && !notYet && dayDiff(it.at, now) === 0) {
    const s = el("span", "left", leftText(it.at, now));
    s.dataset.at = String(it.at.getTime());
    l1.append(s);
  }
  tags(l1, it);
  if (it.isNew) l1.append(el("span", "new", "NEW"));
  l1.append(el("span", "donelabel", "✓ 応募済み"));
  const lk = links(it);
  // 応募しない抽選を隠す（応募済みのものには出さない。2026-11-18〜）
  if (!done) {
    const s = el("button", "btn skip", skipped ? "隠すのをやめる" : "応募しない");
    s.type = "button";
    s.setAttribute("aria-label", (skipped ? "一覧に戻す：" : "応募しないので隠す：") + it.shop);
    s.addEventListener("click", () => { if (skipped) delete state.skipped[it.id]; else state.skipped[it.id] = true; save(); render(); });
    lk.append(s);
  }
  body.append(l1, el("div", "shop", it.shop), el("div", "product", it.short || it.product));
  if (it.cond) body.append(el("div", "cond", it.cond));  // 応募条件の要点（2026-12-26〜）
  body.append(details(it), lk);
  // 同じ応募ページから応募できるほかの受付中の抽選（CBトレコロの総合ページなど。2026-11-13〜）
  const others = (sameUrl.get(it.applyUrl) || []).filter(o => o !== it);
  if (it.applyUrl && others.length) {
    body.append(el("p", "same", `同じページから応募：ほか${others.length}件（${others.map(o => `${o.m}/${o.d}〆`).join("・")}）`));
  }
  c.append(btn, body);
  return c;
}

function waitCard(it, now) {
  const r = state.result[it.id];
  const c = el("article", "card wait" + (r ? " " + r : ""));
  const body = el("div", "body");
  const l1 = el("div", "line1");
  const label = r === "win" ? ["win", "当選"] : r === "lose" ? ["lose", "落選"] : ["pending", "結果待ち"];
  l1.append(el("span", "status " + label[0], label[1]));
  l1.append(el("span", "time notime", `${it.m}/${it.d}〆`));
  tags(l1, it);
  if (!r && it.annDate && dayDiff(it.annDate, now) === 0) l1.append(el("span", "new", "今日発表"));
  // 発表日を過ぎても当落が未入力のもの（2026-11-15〜）
  if (!r && it.annDate && dayDiff(it.annDate, now) < 0) l1.append(el("span", "new", "発表済み・当落を記録"));
  body.append(l1, el("div", "shop", it.shop), el("div", "product", it.short || it.product));

  const info = el("dl", "info");
  info.append(el("dt", null, "当選発表"), el("dd", null, it.ann), el("dt", null, "購入期間"), el("dd", r === "win" ? "hot" : null, it.buy));
  body.append(info, details(it));

  const box = el("div", "result");
  const set = v => () => { if (v) state.result[it.id] = v; else delete state.result[it.id]; save(); render(); };
  if (!r) {
    const w = el("button", "btn win", "当選した"); w.type = "button"; w.addEventListener("click", set("win"));
    const l = el("button", "btn", "落選した"); l.type = "button"; l.addEventListener("click", set("lose"));
    box.append(w, l);
  } else {
    const u = el("button", "btn", "結果を取り消す"); u.type = "button"; u.addEventListener("click", set(null));
    box.append(u);
  }
  if (r === "win" && it.buyEndDate && !it.buyGuess) box.append(link("btn primary", "カレンダーに追加", calUrl(it)));
  if (it.sourceUrl) box.append(link("btn", "店舗の告知", it.sourceUrl));
  srcLinks(box, it);
  body.append(box);
  c.append(body);
  return c;
}

// 当選した抽選の購入期限を Google カレンダーの予定にする（終日。2026-11-17〜）
const ymd = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
function calUrl(it) {
  // 購入期間が2つ書かれた抽選もあるので、予定は期限の日だけ（終日）にする
  const end = it.buyEndDate;
  const next = new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1);
  const p = new URLSearchParams({
    action: "TEMPLATE",
    text: `購入期限：${shortShop(it)}（当選）`,
    dates: `${ymd(end)}/${ymd(next)}`,
    details: `${it.product}\n購入期間：${it.buy}${it.sourceUrl ? "\n" + it.sourceUrl : ""}`,
  });
  return "https://calendar.google.com/calendar/render?" + p.toString();
}

function section(title, rel, relCls) {
  const sec = el("section", "day");
  const h = el("h2", null, title);
  if (rel) h.append(el("span", "rel " + (relCls || ""), rel));
  sec.append(h);
  return sec;
}

function render() {
  const now = new Date();
  lastRender = now;
  // 「愛知・岐阜」のように複数の県にまたがる抽選は、どちらの県で絞り込んでも出す（2026-11-15〜）
  const q = norm(query);
  const inPref = items.filter(it => (state.pref === "すべて" || (it.prefs || [it.pref]).includes(state.pref))
    && (!q || norm(it.shop + it.product + (it.short || "")).includes(q)));
  const open = inPref.filter(it => it.at >= now);
  sameUrl = new Map();
  for (const it of items) if (it.at >= now && it.applyUrl) sameUrl.set(it.applyUrl, [...(sameUrl.get(it.applyUrl) || []), it]);
  const waiting = inPref.filter(it => isWaiting(it, now));
  const allWaiting = items.filter(it => isWaiting(it, now));
  renderTabs(allWaiting.filter(it => state.result[it.id] !== "lose").length);
  renderFilters();

  // お知らせ（どちらのタブでも出す）
  const alert = document.getElementById("alert");
  alert.textContent = "";
  const wins = allWaiting.filter(it => state.result[it.id] === "win");
  if (wins.length) {
    const a = el("div", "alert good");
    a.append(el("b", null, "当選した抽選の購入期間："), wins.map(it => `${shortShop(it)}（${it.buy}）`).join("、"));
    alert.append(a);
  }
  const annToday = allWaiting.filter(it => !state.result[it.id] && it.annDate && dayDiff(it.annDate, now) === 0);
  if (annToday.length) {
    const a = el("div", "alert");
    a.append(el("b", null, "今日が当選発表："), [...new Set(annToday.map(shortShop))].join("、"));
    alert.append(a);
  }
  const todayLeft = open.filter(it => dayDiff(it.at, now) === 0 && !state.checked[it.id] && !state.skipped[it.id]);
  if (todayLeft.length) {
    const a = el("div", "alert");
    a.append(el("b", null, `今日〆で未応募が${todayLeft.length}件`), "あります（" + [...new Set(todayLeft.map(shortShop))].join("、") + "）");
    alert.append(a);
  }

  const count = document.getElementById("count");
  const meter = document.getElementById("meter");
  count.textContent = "";
  const list = document.getElementById("list");
  list.textContent = "";
  const empty = document.getElementById("empty");

  if (state.tab === "wait") {
    const nWin = waiting.filter(it => state.result[it.id] === "win").length;
    const nLose = waiting.filter(it => state.result[it.id] === "lose").length;
    count.append(`当選 ${nWin}・落選 ${nLose}・結果待ち ${waiting.length - nWin - nLose}`);
    meter.parentElement.hidden = true;
    const groups = [
      ["当選・購入期間中", it => state.result[it.id] === "win"],
      ["結果待ち", it => !state.result[it.id]],
      ["落選", it => state.result[it.id] === "lose"],
    ];
    for (const [title, fn] of groups) {
      const g = waiting.filter(fn).sort((a, b) => (a.annDate || a.at) - (b.annDate || b.at));
      if (!g.length) continue;
      const sec = section(title, `${g.length}件`);
      g.forEach(it => sec.append(waitCard(it, now)));
      list.append(sec);
    }
    empty.hidden = waiting.length > 0;
    if (q && !waiting.length) { empty.textContent = `「${query.trim()}」に当たる抽選は結果待ちにありません。`; return; }
    empty.textContent = "締切を過ぎた抽選のうち「応募済み」にしたものが、ここに移ります。当選発表日と購入期間を確認して、当落を記録できます。";
    return;
  }

  meter.parentElement.hidden = false;
  // 応募しないにした抽選は、数にも入れない
  const nSkip = open.filter(it => state.skipped[it.id] && !state.checked[it.id]).length;
  const target = open.filter(it => !(state.skipped[it.id] && !state.checked[it.id]));
  const doneCount = target.filter(it => state.checked[it.id]).length;
  count.append(String(doneCount), " ", el("small", null, `/ ${target.length} 応募済み`));
  meter.style.width = target.length ? (doneCount / target.length * 100) + "%" : "0";

  const shown = (showSkipped ? open : target).filter(it => !(state.hideDone && state.checked[it.id]));
  let cur = null, sec = null;
  for (const it of shown) {
    const k = `${it.y}-${it.m}-${it.d}`;
    if (k !== cur) {
      cur = k;
      const dd = dayDiff(it.at, now);
      const rel = dd === 0 ? ["today", "今日〆"] : dd === 1 ? ["tomorrow", "明日〆"] : ["", `あと${dd}日`];
      sec = section(md(it.at), rel[1], rel[0]);
      list.append(sec);
    }
    sec.append(openCard(it));
  }
  empty.hidden = shown.length > 0;
  empty.textContent = q && shown.length === 0
    ? `「${query.trim()}」に当たる受付中の抽選はありません。`
    : state.pref !== "すべて" && open.length === 0
    ? `${state.pref}で受付中の抽選は、いま確認できているものがありません。見つけしだい追加します。`
    : "表示できる抽選はありません。";
  if (nSkip) {
    const b = el("button", "btn showskip", showSkipped ? `隠した抽選（${nSkip}件）をしまう` : `隠した抽選を表示（${nSkip}件）`);
    b.type = "button";
    b.addEventListener("click", () => { showSkipped = !showSkipped; render(); });
    list.append(b);
  }
  list.append(el("p", "meta", "締切を過ぎた抽選は、「応募済み」にしたものだけ「結果待ち」タブに移ります。"));
}

{
  const box = el("div", "search");
  const inp = document.createElement("input");
  inp.type = "search"; inp.id = "q"; inp.placeholder = "店名・商品名で探す（例：ハドウシーカー）";
  inp.setAttribute("aria-label", "店名・商品名で探す");
  inp.addEventListener("input", () => { query = inp.value; render(); });
  box.append(inp);
  document.getElementById("filters").after(box);
}

for (const [id, key] of [["tab-open", "open"], ["tab-wait", "wait"]]) {
  document.getElementById(id).addEventListener("click", () => { state.tab = key; save(); render(); window.scrollTo(0, 0); });
}

// 引き継ぎコード：応募済みと当落だけを「PKC1:」＋base64 にする。ページに今ある抽選の分だけ入れる
const CODE_HEAD = "PKC1:";
function makeCode() {
  const ids = new Set(items.map(it => it.id));
  const c = Object.keys(state.checked).filter(id => ids.has(id));
  const r = {};
  for (const [id, v] of Object.entries(state.result)) if (ids.has(id)) r[id] = v === "win" ? "w" : "l";
  const s = Object.keys(state.skipped).filter(id => ids.has(id));  // 応募しない（2026-11-18〜。前のコードには無い）
  return CODE_HEAD + btoa(unescape(encodeURIComponent(JSON.stringify(s.length ? { c, r, s } : { c, r }))));
}
function readCode(text) {
  const s = text.replace(/\s/g, "");
  const i = s.indexOf(CODE_HEAD);
  if (i < 0) return null;
  try {
    const o = JSON.parse(decodeURIComponent(escape(atob(s.slice(i + CODE_HEAD.length)))));
    return Array.isArray(o.c) && o.r && typeof o.r === "object" ? o : null;
  } catch (e) { return null; }
}
function say(id, text, ok) { const m = document.getElementById(id); m.textContent = text; m.classList.toggle("ng", !ok); }

document.getElementById("code-make").addEventListener("click", async () => {
  const code = makeCode();
  const out = document.getElementById("code-out");
  out.value = code;
  out.hidden = false;
  try { await navigator.clipboard.writeText(code); say("code-make-msg", "コピーしました。メモ帳などに貼っておいてください", true); }
  catch (e) { out.focus(); out.select(); say("code-make-msg", "下のコードを長押ししてコピーしてください", true); }
});
document.getElementById("code-load").addEventListener("click", () => {
  const o = readCode(document.getElementById("code-in").value);
  if (!o) { say("code-load-msg", "コードが読めませんでした。全部貼れているか確認してください", false); return; }
  // 今のチェックは消さずに足す。当落はコードの内容を優先
  for (const id of o.c) state.checked[id] = true;
  for (const [id, v] of Object.entries(o.r)) state.result[id] = v === "w" ? "win" : "lose";
  for (const id of Array.isArray(o.s) ? o.s : []) if (!state.checked[id]) state.skipped[id] = true;
  save(); render();
  document.getElementById("code-in").value = "";
  say("code-load-msg", `戻しました（応募済み ${o.c.length}件）`, true);
});
// 1分ごとに、残り時間の数字だけを書き換える。締切を過ぎた抽選が出たときと日付が変わったときだけ、全体を作り直す
// （読んでいる途中やタップの瞬間に作り直して、押し間違えないように。2026-11-15〜）
let lastRender = new Date();
function tick() {
  const now = new Date();
  if (dayDiff(lastRender, now) !== 0 || items.some(it => (it.at > lastRender && it.at <= now) || (it.openDate > lastRender && it.openDate <= now))) { render(); return; }
  for (const s of document.querySelectorAll(".left[data-at]")) s.textContent = leftText(new Date(Number(s.dataset.at)), now);
}
render();
setInterval(tick, 60000);
// ホーム画面のアイコンから開くと前の画面のまま戻るので、1時間以上たっていたら読み込み直して最新にする（2026-12-27〜。コードを貼りかけのときはしない）
const loadedAt = Date.now();
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && Date.now() - loadedAt > 3600000 && navigator.onLine
      && !document.getElementById("code-in").value) location.reload();
});

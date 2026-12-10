// app/app.js
// 六ツ川台ゴルフガーデン iPadレジ 本体（画面・会計・現金管理・集計・履歴・設定）
'use strict';

// ===== 基本の設定 =====
const VERSION = '1.2.8';
const SHOP = { company: '株式会社六ツ川台ゴルフ練習場', name: '六ツ川台ゴルフガーデン' };
const DEFAULT_PRODUCTS = [
  { id: 'entry', name: '入場料', price: 100 },
  { id: 'goods', name: 'ゴルフ用品', price: null },
  { id: 'school_wd', name: 'スクール平日', price: 18000 },
  { id: 'school_we', name: 'スクール土日', price: 18800 },
  { id: 'school_mid', name: 'スクール途中入会', price: null },
  { id: 'annual', name: '年会費', price: 10000 },
  { id: 'lesson_sakamoto', name: 'レッスン 坂本プロ', price: null },
  { id: 'lesson_ozaki', name: 'レッスン 尾崎プロ', price: null },
  { id: 'lesson_maeyama', name: 'レッスン 前山プロ', price: null },
  { id: 'club', name: '貸クラブ', price: null },
  { id: 'locker', name: 'ロッカー', price: null },
  { id: 'cup', name: '練習場カップ会費', price: null },
  { id: 'free1', name: '', price: null },
  { id: 'free2', name: '', price: null },
];
const DEFAULT_CFG = { printerIp: '192.168.1.15', invoiceNo: 'T9020001013866', products: DEFAULT_PRODUCTS };
const DENOMS = [5000, 1000, 500, 100, 50, 10, 5, 1];
const USUAL = { 5000: 10, 1000: 40, 500: 30, 100: 100 };
const QUICK_OPENING = [100000, 115000, 120000, 130000];
const IN_ITEMS = ['釣銭の追加', '現金機からの回収', 'その他の入金'];
const OUT_ITEMS = ['宅急便', 'バイトさん飲み物', '経費精算', '現金取引', 'その他の出金'];
const PREPAID = 'プリカ現金';
const ADJ = 'レジ内過不足';   // 中間集計で数えて合わなかった分（現金管理に入金／出金として残す）
const WEEK = ['日', '月', '火', '水', '木', '金', '土'];

// ===== モード（本番・デモ・練習） =====
// デモと練習は、本番とはまったく別の保存場所（別のデータベース）を使うので、本番の売上・現金・集計には絶対に混ざらない。
// アプリを閉じて開き直すと、かならず本番に戻る。
const MODES = {
  real: { name: '本番', db: 'regi', tag: '' },
  demo: { name: 'デモモード', db: 'regi-demo', tag: 'デモ', note: 'プリンター・ドロアは動きません（印刷の中身は画面に出ます）。見本の売上が入っています。本番の記録には入りません。' },
  practice: { name: '練習モード', db: 'regi-practice', tag: '練習', note: '空っぽの練習用の記録で、開店から閉店まで練習できます。本番の記録には入りません。' },
};
const MODE = (q => q === 'demo' || q === 'practice' ? q : 'real')(new URLSearchParams(location.search).get('mode'));
const M = MODES[MODE];
let practicePrint = false;   // 練習モードで本物のプリンター・ドロアを使うか（ふだんは使わない）

// ===== 状態 =====
let CFG = null;
let DAY = null;          // 営業中の日の記録
let lastPrices = {};     // 商品ごとの「前回の金額」
const R = {               // レジ画面の状態
  cart: [], pay: 'cash', tendered: null, done: null,
  receipt: false,         // レシートを出すか（アプリを開いたときはOFF。切り替えるまでそのまま）
};
const CM = { mode: 'in', item: IN_ITEMS[0], amount: 0, memo: '' };   // 現金管理の入力
const OP = { tab: 'count', counts: {}, total: 0 };                    // 開店準備の入力
const HS = { day: null, filter: 'all', sel: null };                   // 履歴
const IM = { counted: null, ts: null };                               // 中間集計で数えた現金（保存しない）
let view = 'register';

// ===== 小さな道具 =====
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const yen = n => (n < 0 ? '−¥' : '¥') + Math.abs(Math.round(n || 0)).toLocaleString('ja-JP');
const sYen = n => (n > 0 ? '+' : '') + yen(n);
const pad2 = n => String(n).padStart(2, '0');
const pad4 = n => String(n).padStart(4, '0');
const taxOf = total => Math.floor(total * 10 / 110);
function ymd(d) { d = d || new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
function hm(ts) { const d = new Date(ts); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
function dateJa(day) { const [y, m, d] = day.split('-').map(Number); const w = WEEK[new Date(y, m - 1, d).getDay()]; return y + '/' + pad2(m) + '/' + pad2(d) + '（' + w + '）'; }
function dtStr(ts) { const d = new Date(ts); return d.getFullYear() + '/' + pad2(d.getMonth() + 1) + '/' + pad2(d.getDate()) + ' ' + hm(ts); }
const products = () => CFG.products.filter(p => p.name);
const cartTotal = () => R.cart.reduce((a, l) => a + l.price * l.qty, 0);

function toast(msg, kind) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'toast ' + (kind || '');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.className = 'toast hidden', 3500);
}
function modal(html) { const m = $('#modal'); m.innerHTML = '<div class="sheet">' + html + '</div>'; m.className = 'modal'; }
function closeModal() { $('#modal').className = 'modal hidden'; $('#modal').innerHTML = ''; }
function busy(msg) { modal('<div class="busy"><div class="spin"></div><p>' + esc(msg) + '</p></div>'); }
// はい／いいえ の確認。押したボタンの番号を返す
function ask(title, body, buttons) {
  return new Promise(res => {
    modal('<h2>' + esc(title) + '</h2><p class="msg">' + esc(body).replace(/\n/g, '<br>') + '</p><div class="row end">'
      + buttons.map((b, i) => '<button class="btn ' + (b.cls || '') + '" data-ask="' + i + '">' + esc(b.label) + '</button>').join('') + '</div>');
    $('#modal').querySelectorAll('[data-ask]').forEach(el => el.onclick = () => { closeModal(); res(+el.dataset.ask); });
  });
}

// ===== テンキー =====
function keypad(o) {
  // o: { title, sub, value, recent:[], quick:[], okLabel, onOk(v) }
  let v = String(o.value || '');
  const draw = () => {
    $('#kp-disp').textContent = yen(+v || 0);
  };
  modal('<div class="kp"><div class="kp-l"><h2>' + esc(o.title) + '</h2>' + (o.sub ? '<p class="muted">' + esc(o.sub) + '</p>' : '')
    + '<div id="kp-disp" class="kp-disp"></div>'
    + (o.recent && o.recent.length ? '<p class="muted small">前回の金額</p><div class="row wrap">' + o.recent.map(x => '<button class="btn ghost" data-kq="' + x + '">' + yen(x) + '</button>').join('') + '</div>' : '')
    + (o.quick && o.quick.length ? '<p class="muted small">よく使う金額</p><div class="row wrap">' + o.quick.map(x => '<button class="btn ghost" data-kq="' + x + '">' + yen(x) + '</button>').join('') + '</div>' : '')
    + '</div><div class="kp-r"><div class="keys">'
    + ['7', '8', '9', '4', '5', '6', '1', '2', '3', '0', '00', 'del'].map(k => '<button class="key" data-k="' + k + '">' + (k === 'del' ? '⌫' : k) + '</button>').join('')
    + '</div><div class="row"><button class="btn ghost grow" data-kc>キャンセル</button><button class="btn primary grow2" data-ko>' + esc(o.okLabel || '決定') + '</button></div></div></div>');
  draw();
  const m = $('#modal');
  m.querySelectorAll('[data-k]').forEach(b => b.onclick = () => {
    const k = b.dataset.k;
    if (k === 'del') v = v.slice(0, -1);
    else if (v.length < 8) v = (v + k).replace(/^0+/, '');
    draw();
  });
  m.querySelectorAll('[data-kq]').forEach(b => b.onclick = () => { v = b.dataset.kq; draw(); });
  m.querySelector('[data-kc]').onclick = closeModal;
  m.querySelector('[data-ko]').onclick = () => { const n = +v || 0; closeModal(); o.onOk(n); };
}

// ===== 画面の切り替え =====
function go(v) { if (v === 'interim' && view !== 'interim') { IM.counted = null; IM.ts = null; } view = v; render(); }
function render() {
  const a = $('#app');
  const f = { opening: vOpening, register: vRegister, cash: vCash, interim: vInterim, closing: vClosing, history: vHistory, settings: vSettings }[view];
  Promise.resolve(f()).then(html => { a.innerHTML = modeBar() + html; bind(); }).catch(e => { a.innerHTML = '<div class="pad"><h2>エラー</h2><p>' + esc(e.message) + '</p></div>'; });
}
function topbar(title, back) {
  return '<header class="top"><div class="brand">' + SHOP.name + ' <b>' + esc(title) + '</b></div>'
    + (DAY ? '<div class="day">' + dateJa(DAY.day) + (DAY.day !== ymd() ? ' <span class="warn">前日の閉店集計がまだです</span>' : '') + '</div>' : '')
    + (back ? '<button class="btn ghost" data-act="go" data-v="register">← レジに戻る</button>' : '') + '</header>';
}

// ===== 読み込み =====
async function loadDay(day) {
  const [sales, cash] = await Promise.all([DB.byDay('sales', day), DB.byDay('cash', day)]);
  sales.sort((a, b) => a.ts - b.ts); cash.sort((a, b) => a.ts - b.ts);
  return { sales, cash };
}

// ===== 集計 =====
function stats(day, sales, cash) {
  const v = sales.filter(s => !s.voided);
  const st = { count: v.length, voidCount: sales.length - v.length, reg: 0, cashSales: 0, cardSales: 0, visitors: 0, byProd: [], byHour: {}, inSum: 0, inCount: 0, outSum: 0, outCount: 0, exCount: 0, adjSum: 0, adjCount: 0 };
  const prod = new Map();
  CFG.products.forEach(p => p.name && prod.set(p.name, { name: p.name, qty: 0, amt: 0 }));
  for (const s of v) {
    st.reg += s.total;
    if (s.pay === 'cash') st.cashSales += s.total; else st.cardSales += s.total;
    const h = new Date(s.ts).getHours();
    st.byHour[h] = (st.byHour[h] || 0) + s.total;
    for (const l of s.items) {
      if (l.pid === 'entry') st.visitors += l.qty;
      if (!prod.has(l.name)) prod.set(l.name, { name: l.name, qty: 0, amt: 0 });
      const p = prod.get(l.name); p.qty += l.qty; p.amt += l.price * l.qty;
    }
  }
  st.byProd = [...prod.values()];
  for (const c of cash) {
    if (c.kind === 'in') { st.inSum += c.amount; st.inCount++; }
    else if (c.kind === 'out') { st.outSum += c.amount; st.outCount++; }
    else if (c.kind === 'exchange') st.exCount++;
    if (c.item === ADJ && c.kind !== 'exchange') { st.adjSum += c.kind === 'in' ? c.amount : -c.amount; st.adjCount++; }
  }
  st.prepaidCash = day.prepaidCash || 0; st.prepaidCard = day.prepaidCard || 0;
  st.prepaid = st.prepaidCash + st.prepaidCard;
  st.grand = st.reg + st.prepaid;
  st.tax = taxOf(st.grand);
  st.opening = day.opening || 0;
  st.expected = st.opening + st.inSum - st.outSum + st.cashSales;
  st.counted = day.counted == null ? null : day.counted;
  st.interims = day.interims || [];   // 中間集計で照合した記録 [{ts, expected, counted, diff}]
  st.diff = st.counted == null ? null : st.counted - st.expected;
  const hs = Object.keys(st.byHour).map(Number);
  st.hFrom = Math.min(9, ...hs); st.hTo = Math.max(19, ...hs);
  return st;
}

// ===== プリンター =====
async function printOrAsk(doc, label, opts) {
  // 印刷を試し、だめなら「もう一度／（記録だけ）／やめる」を聞く。true=印刷できた, 'skip'=印刷なしで続ける, false=やめる
  opts = opts || {};
  for (;;) {
    busy(label + '…');
    const r = await Printer.send(CFG.printerIp, String(doc));
    closeModal();
    if (r.ok) { if (r.nearEnd) toast('レシートの紙が残り少なくなっています', 'warn'); return true; }
    const btns = [{ label: 'もう一度', cls: 'primary' }];
    if (opts.skipLabel) btns.push({ label: opts.skipLabel });
    btns.push({ label: 'やめる', cls: 'ghost' });
    const i = await ask('プリンターが動きませんでした', r.message + (opts.note ? '\n' + opts.note : ''), btns);
    if (i === 0) continue;
    if (opts.skipLabel && i === 1) return 'skip';
    return false;
  }
}
function header(d) {
  return d.center(SHOP.name, { bold: true }).center('登録番号 ' + CFG.invoiceNo);
}
function itemLines(d, items, sign) {
  for (const l of items) {
    d.lr(l.name + ' ×' + l.qty, yen(sign * l.price * l.qty));
    if (l.qty > 1) d.text('  @' + yen(l.price));
  }
}
function receiptDoc(s, opt) {
  opt = opt || {};
  const d = new Printer.Doc();
  if (opt.reprint) d.center('【再発行】', { bold: true });
  header(d).feed(1);
  d.lr(dtStr(s.ts), 'No.' + pad4(s.no)).line();
  itemLines(d, s.items, 1);
  d.line().lr('合計', yen(s.total), { big: true, bold: true });
  d.lr('10%対象', yen(s.total)).lr('（うち消費税等）', yen(s.tax));
  if (s.pay === 'cash') d.lr('現金', yen(s.tendered));
  else d.lr('キャッシュレス', yen(s.total));
  d.feed(1).center('ありがとうございました').center(SHOP.company, { small: true }).cut();
  if (opt.drawer) d.drawer();
  return d;
}
function voidDoc(s) {
  const d = new Printer.Doc();
  d.center('取 消', { big: true, bold: true }).feed(1);
  d.center(SHOP.name, { bold: true }).center('登録番号 ' + CFG.invoiceNo).feed(1);
  d.lr('取消日時', dtStr(s.voidTs)).lr('元の会計', 'No.' + pad4(s.no) + '（' + hm(s.ts) + '）').line();
  itemLines(d, s.items, -1);
  d.line().lr('取消合計', yen(-s.total), { big: true, bold: true });
  d.lr('10%対象', yen(-s.total)).lr('（うち消費税等）', yen(-s.tax));
  d.feed(1).center('この会計は取り消されました').center(SHOP.company, { small: true }).cut();
  return d;
}
// 従来の縦型の領収書（横長が描けないときの予備）
function ryoshuDocTall(s, name, note, again) {
  const d = new Printer.Doc();
  if (again) d.center('【再発行】', { bold: true });
  d.center('領 収 書', { big: true, bold: true }).feed(1);
  const t = new Date();
  d.lr('No.' + pad4(s.no), t.getFullYear() + '年' + (t.getMonth() + 1) + '月' + t.getDate() + '日').feed(1);
  d.text((name || '') + ' 様', { big: true }).line();
  d.center(yen(s.total) + ' -', { big: true, bold: true }).line();
  d.text('但し ' + (note || '') + 'として').text('上記正に領収いたしました').feed(1);
  d.lr('10%対象', yen(s.total)).lr('（うち消費税等）', yen(s.tax)).feed(1);
  d.text(SHOP.name).text('登録番号 ' + CFG.invoiceNo).center(SHOP.company, { small: true }).cut();
  return d;
}
// 領収書を横長に描く（紙の幅384ドット（58mm紙）×送り方向800ドットの画像にして、90度回して印刷する）
function drawRyoshu(s, name, note, again) {
  const LW = 800, LH = 384; // 横長の領収書の大きさ（LH は印刷できる幅。80mm紙なら 576）
  const cv = document.createElement('canvas'); cv.width = LH; cv.height = LW; // 印刷する画像（縦長）
  const c = cv.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, LH, LW);
  c.translate(LH, 0); c.rotate(Math.PI / 2); // ここから先は横長の領収書として描く
  const F = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans CJK JP",sans-serif';
  c.fillStyle = '#000'; c.strokeStyle = '#000'; c.textBaseline = 'alphabetic';
  const put = (t, x, y, size, o) => {
    o = o || {}; let sz = size;
    const mk = z => (o.bold ? 'bold ' : '') + z + 'px ' + F;
    c.font = mk(sz);
    if (o.max) while (sz > 12 && c.measureText(t).width > o.max) { sz -= 1; c.font = mk(sz); }
    c.textAlign = o.align || 'left'; c.fillText(t, x, y);
  };
  const hline = (y, x1, x2, w) => { c.lineWidth = w || 2; c.beginPath(); c.moveTo(x1, y); c.lineTo(x2, y); c.stroke(); };
  c.lineWidth = 3; c.strokeRect(5, 5, LW - 10, LH - 10);
  const L = 28, R = LW - 28;
  put('領 収 書', LW / 2, 62, 48, { bold: true, align: 'center' });
  if (again) put('【再発行】', R, 40, 20, { bold: true, align: 'right' });
  put('No.' + pad4(s.no), L, 96, 22);
  const t = new Date();
  put(t.getFullYear() + '年' + (t.getMonth() + 1) + '月' + t.getDate() + '日', R, 96, 22, { align: 'right' });
  put((name || '') + ' 様', L + 6, 140, 34, { max: R - L - 12 });
  hline(150, L, R, 2);
  hline(166, L, R, 2);
  put('金額', L + 6, 212, 22);
  put(yen(s.total) + ' -', LW / 2, 218, 52, { bold: true, align: 'center' });
  hline(236, L, R, 2);
  put('但し ' + (note || '') + 'として', L + 6, 264, 24, { max: R - L - 12 });
  put('上記正に領収いたしました', L + 6, 292, 24);
  put(SHOP.name, L + 6, 324, 26, { bold: true });
  put('登録番号 ' + CFG.invoiceNo, L + 6, 346, 19);
  put(SHOP.company, L + 6, 367, 16);
  put('10%対象　' + yen(s.total), R - 6, 324, 22, { align: 'right' });
  put('（うち消費税等）　' + yen(s.tax), R - 6, 352, 22, { align: 'right' });
  return cv;
}
function ryoshuDoc(s, name, note, again) {
  let cv;
  try { cv = drawRyoshu(s, name, note, again); } catch (e) { return ryoshuDocTall(s, name, note, again); } // 描けないときは従来の縦型
  return new Printer.Doc().image(cv).cut();
}
function drawerDoc() { return new Printer.Doc().drawer(); }

// ===== 開店準備 =====
async function vOpening() {
  const today = ymd();
  const ex = await DB.get('days', today);
  if (ex && ex.closed) {
    return topbar('開店準備') + '<main class="pad center-col"><h1>今日（' + dateJa(today) + '）は閉店集計が済んでいます</h1>'
      + '<p>まちがえて確定した場合は、閉店集計を取り消して、レジを続けられます。</p>'
      + '<div class="row"><button class="btn primary big" data-act="reopen">閉店集計を取り消してレジを再開する</button></div>'
      + '<div class="row"><button class="btn ghost" data-act="go" data-v="history">履歴を見る</button><button class="btn ghost" data-act="go" data-v="settings">設定・Excel</button></div>' + modeCard() + '</main>';
  }
  const total = OP.tab === 'count' ? DENOMS.reduce((a, d) => a + d * (OP.counts[d] || 0), 0) : OP.total;
  let body;
  if (OP.tab === 'count') {
    body = '<p class="muted">数えた枚数を入れます（数字の枠をタップして入力）</p><table class="denoms">'
      + DENOMS.map(d => '<tr><th>' + yen(d) + '</th><td><input class="num" inputmode="numeric" pattern="[0-9]*" data-den="' + d + '" value="' + (OP.counts[d] || '') + '" placeholder="0"> 枚</td><td class="r" id="den-' + d + '">' + yen(d * (OP.counts[d] || 0)) + '</td></tr>').join('')
      + '</table>';
  } else {
    body = '<p class="muted">ドロアに入れた釣銭の合計金額を入れます</p><button class="amount-box" data-act="op-total">' + yen(OP.total) + '<small>タップして入力</small></button>'
      + '<div class="row wrap">' + QUICK_OPENING.map(q => '<button class="btn ghost" data-act="op-quick" data-v="' + q + '">' + yen(q) + '</button>').join('') + '</div>';
  }
  return topbar('開店準備（釣銭の入力）') + '<main class="pad two">'
    + '<section class="card"><h1>' + dateJa(today) + '　今日の釣銭を入れてください</h1>'
    + '<p class="muted">ドロアに入れた釣銭を、どちらかの方法で入力します。売上には入りません。</p>'
    + '<div class="seg"><button class="' + (OP.tab === 'count' ? 'on' : '') + '" data-act="op-tab" data-v="count">金種ごとの枚数</button><button class="' + (OP.tab === 'total' ? 'on' : '') + '" data-act="op-tab" data-v="total">合計金額だけ</button></div>'
    + body + '</section>'
    + '<section class="card side"><p class="muted">今日の釣銭 合計</p><div class="bignum" id="op-sum">' + yen(total) + '</div>'
    + '<div class="usual"><b>毎日の釣銭（いつもの金額）</b><br>¥5,000 × 10枚　¥1,000 × 40枚<br>¥500 × 30枚　¥100 × 100枚</div>'
    + '<button class="btn ghost big" data-act="op-usual">いつもの ¥115,000</button>'
    + '<button class="btn primary huge" data-act="op-open">この金額で開店する<small>ドロアが開きます</small></button>'
    + '<button class="btn ghost" data-act="go" data-v="settings">設定・Excel</button>' + modeCard() + '</section></main>';
}
function opTotal() { return OP.tab === 'count' ? DENOMS.reduce((a, d) => a + d * (OP.counts[d] || 0), 0) : OP.total; }

// ===== レジ画面 =====
function vRegister() {
  const ps = CFG.products;
  const tiles = ps.map((p, i) => {
    if (!p.name) return '<div class="tile empty">空き</div>';
    const inCart = R.cart.filter(l => l.pid === p.id).reduce((a, l) => a + l.qty, 0);
    return '<button class="tile' + (p.id === 'entry' ? ' entry' : '') + '" data-act="tile" data-i="' + i + '"><span class="tn">' + esc(p.name) + '</span>'
      + '<span class="tp">' + (p.price != null ? yen(p.price) : '金額を入力 ›') + '</span>' + (inCart ? '<span class="badge">' + inCart + '</span>' : '') + '</button>';
  }).join('');
  const total = cartTotal();
  let right;
  if (!R.cart.length && R.done) {
    right = '<div class="done"><p>会計しました' + (R.done.receipt === false ? '（レシートなし）' : '') + '</p>' + (R.done.pay === 'cash'
      ? '<div class="dl">合計 <b>' + yen(R.done.total) + '</b></div><div class="dl">預り <b>' + yen(R.done.tendered) + '</b></div><div class="change">お釣り<b>' + yen(R.done.change) + '</b></div>'
      : '<div class="change">キャッシュレス<b>' + yen(R.done.total) + '</b></div>')
      + '<p class="muted">次の商品をタップすると、新しい会計になります</p></div>';
  } else {
    const lines = R.cart.length ? R.cart.map((l, i) => '<div class="line"><div class="ln"><b>' + esc(l.name) + '</b><button class="link" data-act="edit-price" data-i="' + i + '">' + yen(l.price) + '（タップで変更）</button></div>'
      + '<div class="qty"><button data-act="qty" data-i="' + i + '" data-d="-1" aria-label="減らす">−</button><span>' + l.qty + '</span><button data-act="qty" data-i="' + i + '" data-d="1" aria-label="増やす">＋</button></div>'
      + '<div class="la">' + yen(l.price * l.qty) + '</div></div>').join('') : '<p class="muted center">商品をタップしてください</p>';
    const ch = R.tendered == null ? null : R.tendered - total;
    const can = R.cart.length && (R.pay === 'card' || R.tendered == null || ch >= 0);
    right = '<div class="cart-h"><b>会計</b>' + (R.cart.length ? '<button class="btn ghost sm" data-act="clear">入力をやり直す</button>' : '') + '</div>'
      + '<div class="lines">' + lines + '</div>'
      + '<div class="tot"><span>合計（税込）<small class="muted tax">10%対象 ' + yen(total) + '（うち消費税 ' + yen(taxOf(total)) + '）</small></span><b>' + yen(total) + '</b></div>'
      + '<div class="seg"><button class="' + (R.pay === 'cash' ? 'on' : '') + '" data-act="pay" data-v="cash">現金</button><button class="' + (R.pay === 'card' ? 'on' : '') + '" data-act="pay" data-v="card">キャッシュレス</button></div>'
      + (R.pay === 'cash'
        ? '<div class="tender"><button class="amount-box sm" data-act="tender-kp"><small>預り金</small>' + (R.tendered == null ? 'ちょうど' : yen(R.tendered)) + '</button>'
          + '<div class="row wrap"><button class="btn ghost" data-act="tender" data-v="exact">ちょうど</button><button class="btn ghost" data-act="tender" data-v="1000">¥1,000</button><button class="btn ghost" data-act="tender" data-v="5000">¥5,000</button><button class="btn ghost" data-act="tender" data-v="10000">¥10,000</button></div>'
          + '<div class="tot change-l"><span>お釣り</span><b class="' + (ch != null && ch < 0 ? 'neg' : '') + '">' + (ch == null ? yen(0) : ch < 0 ? '不足 ' + yen(-ch) : yen(ch)) + '</b></div></div>'
        : '<p class="muted">stera端末に金額（' + yen(total) + '）を打って決済してから、「会計する」を押してください。</p>')
      + '<div class="pay-row"><button class="rcpt-sw' + (R.receipt ? ' on' : '') + '" data-act="receipt-sw" role="switch" aria-checked="' + (R.receipt ? 'true' : 'false') + '">'
      + '<span class="rcpt-l">レシート</span><span class="rcpt-t"><span class="rcpt-k"></span></span><b>' + (R.receipt ? 'ON（出す）' : 'OFF（出さない）') + '</b></button>'
      + '<button class="btn primary huge" data-act="checkout"' + (can ? '' : ' disabled') + '>会計する<small>' + (R.receipt ? 'ドロアが開き、レシートが出ます' : 'ドロアだけ開きます') + '</small></button></div>';
  }
  return '<header class="top"><div class="brand">' + SHOP.name + ' <b>レジ</b></div>'
    + '<div class="day">' + dateJa(DAY.day) + (DAY.day !== ymd() ? ' <span class="warn">前日の閉店集計がまだです</span>' : '') + '</div>'
    + '<nav><button class="btn ex" data-act="exchange">両替</button><button class="btn ghost" data-act="go" data-v="interim">中間集計</button><button class="btn ghost" data-act="go" data-v="closing">閉店集計</button><button class="btn ghost" data-act="go" data-v="cash">現金管理</button><button class="btn ghost" data-act="go" data-v="history">履歴・取消</button><button class="btn ghost icon" data-act="go" data-v="settings" aria-label="設定">⚙</button></nav></header>'
    + '<main class="reg"><section class="tiles">' + tiles + '</section><section class="cart">' + right + '</section></main>';
}
function addCart(p, price) {
  if (R.done) R.done = null;
  const l = R.cart.find(x => x.pid === p.id && x.price === price);
  if (l) l.qty++; else R.cart.push({ pid: p.id, name: p.name, price, qty: 1 });
  R.tendered = null;
  render();
}
async function checkout(withReceipt) {
  const total = cartTotal();
  if (!R.cart.length) return;
  const cash = R.pay === 'cash';
  const tendered = cash ? (R.tendered == null ? total : R.tendered) : null;
  if (cash && tendered < total) return;
  const no = (DAY.seq || 0) + 1;
  const sale = { day: DAY.day, no, ts: Date.now(), items: R.cart.map(l => ({ ...l })), total, tax: taxOf(total), pay: R.pay,
    tendered, change: cash ? tendered - total : null, voided: false, receipt: withReceipt };
  // ドロアは会計のたびに開く（レシートを出さないときも開く）
  const doc = withReceipt ? receiptDoc(sale, { drawer: true }) : drawerDoc();
  const ok = await printOrAsk(doc, withReceipt ? 'レシートを印刷しています' : 'ドロアを開けています', { note: '会計はまだ記録していません。' });
  if (ok !== true) return;
  DAY.seq = no;
  await DB.put('days', DAY);
  sale.id = await DB.add('sales', sale);
  for (const l of sale.items) {
    const p = CFG.products.find(x => x.id === l.pid);
    if (p && p.price == null) { const a = (lastPrices[p.id] || []).filter(x => x !== l.price); a.unshift(l.price); lastPrices[p.id] = a.slice(0, 3); }
  }
  DB.kvSet('lastPrices', lastPrices);
  R.done = { total, tendered: sale.tendered, change: sale.change, pay: sale.pay, receipt: withReceipt };
  R.cart = []; R.tendered = null; R.pay = 'cash';
  render();
}

// ===== 現金管理 =====
async function vCash() {
  const { sales, cash } = await loadDay(DAY.day);
  const st = stats(DAY, sales, cash);
  const items = CM.mode === 'in' ? IN_ITEMS : CM.mode === 'out' ? OUT_ITEMS : [PREPAID];
  if (!items.includes(CM.item)) CM.item = items[0];
  const label = CM.mode === 'in' ? '入金を記録する（ドロアが開きます）' : CM.mode === 'out' ? '出金を記録する（ドロアが開きます）' : 'プリカ現金を記録する（入金と出金を同時に記録）';
  const rows = ['<tr><td>' + hm(DAY.openTs) + '</td><td>開店</td><td>開店時の釣銭</td><td></td><td class="r">' + yen(DAY.opening) + '</td></tr>']
    .concat(cash.map(c => '<tr' + (c.kind === 'exchange' ? ' class="muted"' : '') + '><td>' + hm(c.ts) + '</td><td>' + ({ in: '入金', out: '出金', exchange: '両替' }[c.kind]) + '</td><td>' + esc(c.item) + '</td><td>' + esc(c.memo) + '</td><td class="r">'
      + (c.kind === 'exchange' ? '—' : sYen(c.kind === 'in' ? c.amount : -c.amount)) + '</td></tr>')).join('');
  return topbar('現金管理（売上以外の入金・出金）', true) + '<main class="pad two">'
    + '<section class="card"><h2>入出金を記録する <small class="muted">売上には入りません</small></h2>'
    + '<div class="seg"><button class="' + (CM.mode === 'in' ? 'on' : '') + '" data-act="cm-mode" data-v="in">入金（現金を入れる）</button><button class="' + (CM.mode === 'out' ? 'on' : '') + '" data-act="cm-mode" data-v="out">出金（現金を出す）</button></div>'
    + '<button class="btn wide ' + (CM.mode === 'prepaid' ? 'primary' : 'ghost') + '" data-act="cm-mode" data-v="prepaid">入出金（プリカ販売機の現金回収）</button>'
    + '<p class="lbl">項目</p><div class="chips">' + items.map(x => '<button class="chip' + (x === CM.item ? ' on' : '') + '" data-act="cm-item" data-v="' + esc(x) + '">' + esc(x) + '</button>').join('') + '</div>'
    + (CM.mode === 'prepaid' ? '<p class="note">1回で「入金」と「出金」が同じ金額で2件残ります。レジの現金は変わらず、売上にも入りません。ドロアは開きません。</p>' : '')
    + '<p class="lbl">金額（タップするとテンキーが開きます）</p><button class="amount-box" data-act="cm-amount">' + yen(CM.amount) + '</button>'
    + '<p class="lbl">明細（メモ）</p><input class="text" id="cm-memo" value="' + esc(CM.memo) + '" placeholder="例：1,000円札が足りなくなったため">'
    + '<button class="btn primary huge" data-act="cm-save"' + (CM.amount > 0 ? '' : ' disabled') + '>' + label + '</button></section>'
    + '<section class="card side wide2"><p class="muted">いまレジにあるはずの現金（' + hm(Date.now()) + '）</p><div class="bignum">' + yen(st.expected) + '</div>'
    + '<p class="muted small">釣銭 ' + yen(st.opening) + ' ＋ 入金 ' + yen(st.inSum) + ' − 出金 ' + yen(st.outSum) + ' ＋ 現金売上 ' + yen(st.cashSales) + '</p>'
    + '<h3>今日の入金・出金</h3><div class="scroll"><table class="list nowrap3"><tr><th>時刻</th><th>種類</th><th>項目</th><th>明細</th><th class="r">金額</th></tr>' + rows + '</table></div>'
    + '<div class="sums"><div>入金 合計<b>' + sYen(st.inSum) + '</b></div><div>出金 合計<b>' + yen(-st.outSum) + '</b></div><div>入・出金（差引）<b>' + sYen(st.inSum - st.outSum) + '</b></div></div>'
    + '<p class="muted small">合計に、開店時の釣銭と両替は入りません。</p></section></main>';
}
async function cashSave() {
  CM.memo = ($('#cm-memo') || {}).value || '';
  if (!(CM.amount > 0)) return;
  const ts = Date.now();
  if (CM.mode === 'prepaid') {
    await DB.add('cash', { day: DAY.day, ts, kind: 'in', item: PREPAID, memo: CM.memo || 'プリカ販売機の現金回収（金庫へ）', amount: CM.amount, pair: true });
    await DB.add('cash', { day: DAY.day, ts, kind: 'out', item: PREPAID, memo: CM.memo || 'プリカ販売機の現金回収（金庫へ）', amount: CM.amount, pair: true });
    toast('プリカ現金を記録しました（入金・出金 各' + yen(CM.amount) + '）', 'ok');
  } else {
    const ok = await printOrAsk(drawerDoc(), 'ドロアを開けています', { skipLabel: 'ドロアを開けずに記録する' });
    if (!ok) return;
    await DB.add('cash', { day: DAY.day, ts, kind: CM.mode, item: CM.item, memo: CM.memo, amount: CM.amount });
    toast((CM.mode === 'in' ? '入金' : '出金') + 'を記録しました（' + yen(CM.amount) + '）', 'ok');
  }
  CM.amount = 0; CM.memo = '';
  render();
}
async function exchange() {
  const ok = await printOrAsk(drawerDoc(), 'ドロアを開けています');
  if (ok !== true) return;
  await DB.add('cash', { day: DAY.day, ts: Date.now(), kind: 'exchange', item: 'ドロアを開けた', memo: 'レシートなし・合計に入りません', amount: 0 });
  toast('両替：ドロアを開けました', 'ok');
}

// ===== 集計の画面（中間・閉店で共通の部分） =====
function statBlocks(st, withPrepaid) {
  const prodRows = st.byProd.filter(p => p.qty || p.amt).map(p => '<tr><td>' + esc(p.name) + '</td><td class="r">' + p.qty + '</td><td class="r">' + yen(p.amt) + '</td></tr>').join('') || '<tr><td colspan="3" class="muted">まだ会計がありません</td></tr>';
  const max = Math.max(1, ...Object.values(st.byHour));
  let hours = '';
  for (let h = st.hFrom; h <= st.hTo; h++) {
    const v = st.byHour[h] || 0;
    hours += '<div class="hb"><span>' + h + '時</span><i style="width:' + (v / max * 100) + '%"></i><b>' + yen(v) + '</b></div>';
  }
  return '<div class="kpis">'
    + '<div><small>来場者（入場料の数）</small><b>' + st.visitors + ' 人</b></div>'
    + '<div><small>' + (withPrepaid ? '売上合計（プリカ含む）' : '売上合計（税込）') + '</small><b>' + yen(withPrepaid ? st.grand : st.reg) + '</b>' + (withPrepaid ? '<em>レジ ' + yen(st.reg) + ' ＋ プリカ ' + yen(st.prepaid) + '</em>' : '') + '</div>'
    + '<div><small>会計の件数</small><b>' + st.count + ' 件</b><em>取消 ' + st.voidCount + ' 件</em></div>'
    + '<div><small>現金 ／ キャッシュレス（レジ）</small><b>' + yen(st.cashSales) + ' ／ ' + yen(st.cardSales) + '</b></div>'
    + '<div><small>10%対象（うち消費税）</small><b>' + yen(withPrepaid ? st.grand : st.reg) + '</b><em>（' + yen(taxOf(withPrepaid ? st.grand : st.reg)) + '）</em></div>'
    + '</div><div class="two-col"><div><h3>商品別</h3><table class="list"><tr><th>商品</th><th class="r">数</th><th class="r">金額</th></tr>' + prodRows
    + (withPrepaid ? '<tr><td>プリカ（販売機）</td><td></td><td class="r">' + yen(st.prepaid) + '</td></tr>' : '') + '</table></div>'
    + '<div><h3>時間帯別</h3><div class="hours">' + hours + '</div>'
    + '<h3>売上以外の入出金 <small class="muted">売上には入りません</small></h3><div class="sums">'
    + '<div>入金（' + st.inCount + '回）<b>' + sYen(st.inSum) + '</b></div><div>出金（' + st.outCount + '回）<b>' + yen(-st.outSum) + '</b></div><div>差引<b>' + sYen(st.inSum - st.outSum) + '</b></div></div>'
    + '<p class="muted small">両替でドロアを開けた回数：' + st.exCount + '回</p></div></div>';
}
const diffText = (diff, exact) => diff === 0 ? (exact ? '±0（ぴったり）' : '±0') : (diff > 0 ? '過剰 ' : '不足 ') + yen(Math.abs(diff));
async function vInterim() {
  const { sales, cash } = await loadDay(DAY.day);
  const st = stats(DAY, sales, cash);
  const diff = IM.counted == null ? null : IM.counted - st.expected;
  return topbar('中間集計', true) + '<main class="pad"><div class="row between"><p class="muted">' + dateJa(DAY.day) + ' ' + hm(Date.now()) + ' 時点。何度出しても、レジの記録は変わりません。取消した会計は含みません。</p>'
    + '<div class="row"><button class="btn ghost" data-act="go" data-v="interim">最新にする</button><button class="btn primary" data-act="print-interim">レシートに印刷</button></div></div>'
    + statBlocks(st, false)
    + '<div class="two-col"><section class="card"><h3>現金の照合 <small class="muted">いまレジにある現金を数えて確かめます</small></h3><table class="list">'
    + '<tr><td>開店時の釣銭</td><td class="r">' + yen(st.opening) + '</td></tr><tr><td>入金（現金機からの回収など）</td><td class="r">' + sYen(st.inSum) + '</td></tr>'
    + '<tr><td>出金</td><td class="r">' + yen(-st.outSum) + '</td></tr><tr><td>いままでの現金売上</td><td class="r">' + sYen(st.cashSales) + '</td></tr>'
    + '<tr class="em"><td>いまあるはずの現金</td><td class="r">' + yen(st.expected) + '</td></tr></table>'
    + '<button class="amount-box sm" data-act="im-count"><small>実際に数えた現金（タップして入力）' + (IM.ts ? '　' + hm(IM.ts) + ' に入力' : '') + '</small>' + (IM.counted == null ? '—' : yen(IM.counted)) + '</button>'
    + '<div class="tot"><span>過不足</span><b class="' + (diff < 0 ? 'neg' : '') + '">' + (diff == null ? '—' : diffText(diff, true)) + '</b></div>'
    + (diff != null ? '<button class="btn primary wide" data-act="im-adj">' + (diff ? '照合を記録し、過不足を現金管理に記録する' : '照合を記録する（' + hm(IM.ts) + '）') + '</button>'
      + '<p class="muted small">' + (diff ? '過不足は現金管理に「' + ADJ + '」として残り、「あるはずの現金」が数えた金額に合わせて直ります。' : '') + '照合した時刻と金額が、下の記録と閉店集計に残ります。ドロアは開きません。</p>' : '')
    + '</section><section class="card"><h3>今日の中間集計の記録</h3>' + interimTable(st)
    + (st.adjCount ? '<p class="muted small">' + ADJ + ' 合計 ' + sYen(st.adjSum) + '（' + st.adjCount + '回）。現金管理の「今日の入金・出金」にも出ています。閉店集計の照合は、この記録のあとの分だけを見ます（同じ過不足を二重に数えません）。</p>' : '')
    + '</section></div></main>';
}
function interimTable(st) {
  if (!st.interims.length) return '<p class="muted">まだありません</p>';
  return '<table class="list"><tr><th>時刻</th><th class="r">あるはずの現金</th><th class="r">数えた現金</th><th class="r">過不足</th></tr>'
    + st.interims.map(r => '<tr><td>' + hm(r.ts) + '</td><td class="r">' + yen(r.expected) + '</td><td class="r">' + yen(r.counted) + '</td><td class="r' + (r.diff < 0 ? ' neg' : '') + '">' + diffText(r.diff) + '</td></tr>').join('') + '</table>';
}
function interimLines(d, st) {
  if (!st.interims.length) return;
  d.line().text('■中間集計の記録（照合した時刻）');
  st.interims.forEach(r => { d.lr(' ' + hm(r.ts) + ' 数えた現金', yen(r.counted)); d.lr('   過不足', diffText(r.diff)); });
}
async function interimAdj() {
  const { sales, cash } = await loadDay(DAY.day);
  const st = stats(DAY, sales, cash);
  if (IM.counted == null) return;
  const diff = IM.counted - st.expected;
  const ts = IM.ts || Date.now();
  if (diff) {
    const kind = diff > 0 ? 'in' : 'out';
    const i = await ask('照合を記録しますか？', hm(ts) + ' の照合\nあるはずの現金 ' + yen(st.expected) + '\n数えた現金 ' + yen(IM.counted) + '\n' + diffText(diff) + ' を「' + ADJ + '」の' + (kind === 'in' ? '入金' : '出金') + 'として現金管理に記録します。', [{ label: '記録する', cls: 'primary' }, { label: 'やめる', cls: 'ghost' }]);
    if (i !== 0) return;
    await DB.add('cash', { day: DAY.day, ts: Date.now(), kind, item: ADJ, memo: '中間集計 ' + hm(ts) + ' ' + (diff > 0 ? '過剰' : '不足') + '（数えた現金 ' + yen(IM.counted) + '）', amount: Math.abs(diff) });
  }
  DAY.interims = (DAY.interims || []).concat([{ ts, expected: st.expected, counted: IM.counted, diff }]);
  await DB.put('days', DAY);
  toast(hm(ts) + ' の照合を記録しました' + (diff ? '（' + ADJ + ' ' + (diff > 0 ? '入金 ' : '出金 ') + yen(Math.abs(diff)) + '）' : '（過不足なし）'), 'ok');
  IM.counted = null; IM.ts = null;
  render();
}
function salesSummaryDoc(day, st, title) {
  const d = new Printer.Doc();
  d.center(title, { big: true, bold: true }).center(SHOP.name).feed(1);
  d.lr(dateJa(day.day), '印刷 ' + hm(Date.now())).line();
  d.lr('来場者', st.visitors + '人').lr('会計の件数', st.count + '件').lr('取消', st.voidCount + '件').line();
  d.text('■商品別');
  st.byProd.filter(p => p.qty || p.amt).forEach(p => d.lr(' ' + p.name + ' ×' + p.qty, yen(p.amt)));
  d.line().lr('レジ売上', yen(st.reg)).lr(' 現金', yen(st.cashSales)).lr(' キャッシュレス', yen(st.cardSales));
  if (title.indexOf('閉店') >= 0) {
    d.lr('プリカ現金', yen(st.prepaidCash)).lr('プリカキャッシュレス', yen(st.prepaidCard));
    d.line().lr('売上合計', yen(st.grand), { big: true, bold: true }).lr('10%対象', yen(st.grand)).lr('（うち消費税等）', yen(st.tax));
  } else {
    d.line().lr('売上合計', yen(st.reg), { big: true, bold: true }).lr('10%対象', yen(st.reg)).lr('（うち消費税等）', yen(taxOf(st.reg)));
  }
  d.line().text('■時間帯別');
  for (let h = st.hFrom; h <= st.hTo; h++) d.lr(' ' + h + '時', yen(st.byHour[h] || 0));
  if (title === '中間集計') {
    d.line().text('■現金の照合').lr('開店時の釣銭', yen(st.opening)).lr('＋入金', yen(st.inSum)).lr('−出金', yen(st.outSum)).lr('＋現金売上', yen(st.cashSales));
    d.lr('あるはずの現金', yen(st.expected), { bold: true });
    d.lr('実際に数えた現金', IM.counted == null ? '未入力' : yen(IM.counted), { bold: true });
    if (IM.counted != null) d.lr('過不足', diffText(IM.counted - st.expected), { big: true, bold: true });
    if (st.adjCount) d.text('※入金・出金に' + ADJ + ' ' + sYen(st.adjSum) + 'を含む');
    interimLines(d, st);
  }
  d.cut();
  return d;
}
function cashSummaryDoc(day, st, cash) {
  const d = new Printer.Doc();
  d.center('閉店集計（入出金）', { big: true, bold: true }).center(SHOP.name).feed(1);
  d.lr(dateJa(day.day), '印刷 ' + hm(Date.now())).line();
  d.lr('開店時の釣銭', yen(st.opening)).line().text('■入金・出金（売上以外）');
  cash.filter(c => c.kind !== 'exchange').forEach(c => {
    d.lr(hm(c.ts) + ' ' + (c.kind === 'in' ? '入' : '出') + ' ' + c.item, sYen(c.kind === 'in' ? c.amount : -c.amount));
    if (c.memo) d.text('   ' + Printer.cut(c.memo, Printer.COLS - 3));
  });
  d.line().lr('入金 合計（' + st.inCount + '回）', sYen(st.inSum)).lr('出金 合計（' + st.outCount + '回）', yen(-st.outSum)).lr('差引', sYen(st.inSum - st.outSum));
  d.lr('両替でドロアを開けた回数', st.exCount + '回').line();
  d.text('■現金の照合').lr('開店時の釣銭', yen(st.opening)).lr('＋入金', yen(st.inSum)).lr('−出金', yen(st.outSum)).lr('＋現金売上', yen(st.cashSales));
  d.lr('あるはずの現金', yen(st.expected), { bold: true });
  d.lr('実際に数えた現金', st.counted == null ? '未入力' : yen(st.counted), { bold: true });
  if (st.diff != null) d.lr('過不足', diffText(st.diff), { big: true, bold: true });
  if (st.adjCount) d.text('※入金・出金に中間集計の' + ADJ + ' ' + sYen(st.adjSum) + 'を含む');
  interimLines(d, st);
  d.text('※プリカの売上は照合に入りません').cut();
  return d;
}

// ===== 閉店集計 =====
async function vClosing() {
  const { sales, cash } = await loadDay(DAY.day);
  const st = stats(DAY, sales, cash);
  const diffTxt = st.diff == null ? '—' : st.diff === 0 ? '±0（ぴったり）' : (st.diff > 0 ? '過剰 ' : '不足 ') + yen(Math.abs(st.diff));
  return topbar('閉店集計', true) + '<main class="pad"><p class="muted">' + dateJa(DAY.day) + ' の売上（税込・取消を除く）</p>'
    + statBlocks(st, true)
    + '<div class="two-col"><section class="card"><h3>プリカ販売機の売上 <small class="muted">閉店時に毎日入力。売上に入り、現金の照合には入りません</small></h3>'
    + '<div class="row"><button class="amount-box sm" data-act="cl-in" data-v="prepaidCash"><small>プリカ現金</small>' + yen(st.prepaidCash) + '</button>'
    + '<button class="amount-box sm" data-act="cl-in" data-v="prepaidCard"><small>プリカキャッシュレス</small>' + yen(st.prepaidCard) + '</button></div></section>'
    + '<section class="card"><h3>現金の照合</h3><table class="list">'
    + '<tr><td>開店時の釣銭</td><td class="r">' + yen(st.opening) + '</td></tr><tr><td>入金（現金機からの回収など）</td><td class="r">' + sYen(st.inSum) + '</td></tr>'
    + '<tr><td>出金</td><td class="r">' + yen(-st.outSum) + '</td></tr><tr><td>今日の現金売上</td><td class="r">' + sYen(st.cashSales) + '</td></tr>'
    + '<tr class="em"><td>あるはずの現金</td><td class="r">' + yen(st.expected) + '</td></tr></table>'
    + '<button class="amount-box sm" data-act="cl-in" data-v="counted"><small>実際に数えた現金（タップして入力）</small>' + (st.counted == null ? '—' : yen(st.counted)) + '</button>'
    + '<div class="tot"><span>過不足</span><b class="' + (st.diff < 0 ? 'neg' : '') + '">' + diffTxt + '</b></div>'
    + (st.adjCount ? '<p class="muted small">入金・出金に、中間集計で記録した' + ADJ + ' ' + sYen(st.adjSum) + '（' + st.adjCount + '回）を含みます。ここの過不足は、そのあとに出た分です。</p>' : '')
    + (st.interims.length ? '<h3>今日の中間集計の記録</h3>' + interimTable(st) : '')
    + '</section></div>'
    + '<div class="row end"><button class="btn ghost" data-act="print-closing">レシートに印刷（確認用）</button>'
    + '<button class="btn primary big" data-act="close-day">閉店集計を確定する<small>「売上」と「入出金」のレシートが別々に出ます</small></button></div></main>';
}
async function closeDay() {
  const { sales, cash } = await loadDay(DAY.day);
  const st = stats(DAY, sales, cash);
  const warn = st.counted == null ? '\n※実際に数えた現金が未入力です。' : '';
  const i = await ask('閉店集計を確定しますか？', dateJa(DAY.day) + '\n売上合計 ' + yen(st.grand) + warn + '\n確定すると、次に開くときは開店準備の画面になります。', [{ label: '確定する', cls: 'primary' }, { label: 'やめる', cls: 'ghost' }]);
  if (i !== 0) return;
  const doc = String(salesSummaryDoc(DAY, st, '閉店集計（売上）')) + String(cashSummaryDoc(DAY, st, cash));
  const ok = await printOrAsk(doc, '閉店集計を印刷しています', { skipLabel: '印刷せずに確定する' });
  if (!ok) return;
  DAY.closed = true; DAY.closeTs = Date.now();
  await DB.put('days', DAY);
  const closed = DAY;
  DAY = null; R.cart = []; R.done = null; OP.counts = {}; OP.total = 0;
  view = 'opening'; render();
  modal('<h2>閉店集計を確定しました</h2><p class="msg">今日の記録をExcelに保存してください（毎日のバックアップにもなります）。<br>「ファイルに保存」を選ぶと、iPadの「ファイル」に残ります。</p><div class="row end"><button class="btn ghost" data-close>あとで</button><button class="btn primary" id="x-save">Excelを保存する</button></div>');
  $('#modal [data-close]').onclick = closeModal;
  $('#x-save').onclick = async () => { closeModal(); await exportDay(closed.day); };
}

// ===== 履歴・取消 =====
async function vHistory() {
  const days = (await DB.all('days')).map(d => d.day).sort();
  if (!HS.day) HS.day = DAY ? DAY.day : (days[days.length - 1] || ymd());
  const di = days.indexOf(HS.day);
  const dayRec = await DB.get('days', HS.day);
  const { sales } = await loadDay(HS.day);
  const list = sales.slice().reverse().filter(s => HS.filter === 'all' || (HS.filter === 'ok' ? !s.voided : s.voided));
  const sel = sales.find(s => s.id === HS.sel);
  const rows = list.map(s => '<tr class="' + (s.id === HS.sel ? 'sel ' : '') + (s.voided ? 'void' : '') + '" data-act="hs-sel" data-v="' + s.id + '"><td>' + hm(s.ts) + '</td><td>' + pad4(s.no) + '</td><td>'
    + esc(s.items.map(l => l.name + ' ×' + l.qty).join('、')) + '</td><td class="r">' + yen(s.total) + '</td><td>' + (s.voided ? '<span class="tag red">取消 ' + hm(s.voidTs) + '</span>' : (s.pay === 'cash' ? '現金' : 'キャッシュレス'))
    + (s.receipt === false ? ' <span class="tag">レシートなし</span>' : '') + (s.ryoshu && s.ryoshu.length ? ' <span class="tag">領収書</span>' : '') + '</td></tr>').join('') || '<tr><td colspan="5" class="muted">記録がありません</td></tr>';
  let detail = '<p class="muted">左の一覧から会計を選んでください</p>';
  if (sel) {
    const editable = dayRec && !dayRec.closed && !sel.voided;
    detail = '<h3>' + hm(sel.ts) + '　番号 ' + pad4(sel.no) + '　' + (sel.pay === 'cash' ? '現金' : 'キャッシュレス') + '</h3><table class="list">'
      + sel.items.map(l => '<tr><td>' + esc(l.name) + ' ×' + l.qty + '</td><td class="r">' + yen(l.price * l.qty) + '</td></tr>').join('')
      + '<tr class="em"><td>合計（税込）</td><td class="r">' + yen(sel.total) + '</td></tr></table>'
      + (sel.voided ? '<p class="tag red">' + hm(sel.voidTs) + ' に取り消し済み</p>' : '')
      + (sel.ryoshu && sel.ryoshu.length ? '<p class="muted small">領収書の控え：' + sel.ryoshu.map(r => hm(r.ts) + ' ' + esc(r.name) + ' 様（但し ' + esc(r.note) + '）').join('<br>') + '</p>' : '')
      + '<div class="col"><button class="btn ghost" data-act="hs-reprint">レシートを再印刷</button>'
      + (sel.voided ? '' : '<button class="btn ghost" data-act="hs-ryoshu">領収書を出す</button>')
      + (editable ? '<button class="btn danger" data-act="hs-void">この会計を取り消す</button>' : '')
      + '</div>' + (!sel.voided && !editable ? '<p class="muted small">閉店集計が済んだ日の会計は、取り消せません。</p>' : '')
      + '<p class="muted small">取り消しても記録は消えません。履歴に「取消」と時刻が残り、売上の集計には入りません。取消レシートも出ます。</p>';
  }
  return topbar('会計履歴・取消', true) + '<main class="pad two">'
    + '<section class="card wide2"><div class="row between"><div class="row"><button class="btn ghost sm" data-act="hs-day" data-v="-1"' + (di > 0 ? '' : ' disabled') + '>◀ 前の日</button><b>' + dateJa(HS.day) + '</b><button class="btn ghost sm" data-act="hs-day" data-v="1"' + (di >= 0 && di < days.length - 1 ? '' : ' disabled') + '>次の日 ▶</button></div>'
    + '<div class="seg sm">' + [['all', 'すべて'], ['ok', '有効のみ'], ['void', '取消のみ']].map(([k, t]) => '<button class="' + (HS.filter === k ? 'on' : '') + '" data-act="hs-filter" data-v="' + k + '">' + t + '</button>').join('') + '</div></div>'
    + '<div class="scroll"><table class="list click"><tr><th>時刻</th><th>番号</th><th>内容</th><th class="r">金額</th><th>支払・状態</th></tr>' + rows + '</table></div></section>'
    + '<section class="card side">' + detail + '</section></main>';
}
async function hsSale() { return HS.sel ? await DB.get('sales', HS.sel) : null; }
async function voidSale() {
  const s = await hsSale(); if (!s || s.voided) return;
  const i = await ask('この会計を取り消しますか？', '番号 ' + pad4(s.no) + '（' + hm(s.ts) + '） ' + yen(s.total) + '\n取消レシートが出ます。' + (s.pay === 'cash' ? '\nお金を返すときは「両替」ボタンでドロアを開けてください。' : ''), [{ label: '取り消す', cls: 'danger' }, { label: 'やめる', cls: 'ghost' }]);
  if (i !== 0) return;
  s.voidTs = Date.now();
  const ok = await printOrAsk(voidDoc(s), '取消レシートを印刷しています', { skipLabel: '印刷せずに取り消す' });
  if (!ok) return;
  s.voided = true;
  await DB.put('sales', s);
  toast('取り消しました', 'ok'); render();
}
async function ryoshu() {
  const s = await hsSale(); if (!s) return;
  const def = s.items.length === 1 ? s.items[0].name : 'ゴルフ練習場ご利用代';
  modal('<h2>領収書（' + yen(s.total) + '）</h2>' + (s.ryoshu && s.ryoshu.length ? '<p class="warn">この会計の領収書は ' + s.ryoshu.length + ' 回出しています（再発行と印字されます）</p>' : '')
    + '<p class="lbl">宛名</p><div class="row"><input class="text grow" id="ry-name" placeholder="例：株式会社〇〇"><span>様</span></div>'
    + '<p class="lbl">但し書き</p><div class="row"><span>但し</span><input class="text grow" id="ry-note" value="' + esc(def) + '"><span>として</span></div>'
    + '<div class="row end"><button class="btn ghost" data-close>やめる</button><button class="btn primary" id="ry-go">領収書を印刷</button></div>');
  $('#modal [data-close]').onclick = closeModal;
  $('#ry-go').onclick = async () => {
    const name = $('#ry-name').value.trim(), note = $('#ry-note').value.trim();
    closeModal();
    const again = !!(s.ryoshu && s.ryoshu.length);
    const ok = await printOrAsk(ryoshuDoc(s, name, note, again), '領収書を印刷しています');
    if (ok !== true) return;
    s.ryoshu = (s.ryoshu || []).concat([{ ts: Date.now(), name, note }]);
    await DB.put('sales', s);
    toast('領収書を出しました（控えを残しました）', 'ok'); render();
  };
}

// ===== 設定・Excel・バックアップ =====
function vSettings() {
  const now = new Date();
  const months = [];
  for (let i = 0; i < 12; i++) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); months.push(d.getFullYear() + '-' + pad2(d.getMonth() + 1)); }
  return topbar('設定・Excel・バックアップ', !!DAY) + (DAY ? '' : '<div class="pad"><button class="btn ghost" data-act="go" data-v="opening">← 開店準備に戻る</button></div>') + '<main class="pad two">'
    + '<section class="card"><h2>Excelに保存</h2><p class="muted small">取消した会計は含みません。保存先は「ファイルに保存」を選んでください。</p>'
    + '<p class="lbl">1日分</p><div class="row"><input type="date" class="text" id="x-day" value="' + (DAY ? DAY.day : ymd()) + '"><button class="btn primary" data-act="x-day">この日を保存</button></div>'
    + '<p class="lbl">1か月分（日別一覧）</p><div class="row"><select class="text" id="x-month">' + months.map(m => '<option>' + m + '</option>').join('') + '</select><button class="btn primary" data-act="x-month">この月を保存</button></div>'
    + (MODE === 'real'
      ? '<h2>バックアップ</h2><p class="muted small">記録はこのiPadの中だけにあります。月に1回ほど、全部の記録をファイルに保存しておくと安心です。</p>'
        + '<div class="row"><button class="btn ghost" data-act="backup">全部の記録を保存</button><label class="btn ghost">記録を戻す<input type="file" id="restore" accept=".json,application/json" hidden></label></div>'
        + '<h2>試し打ちの記録を消す</h2><p class="muted small">本番の前に、練習で打った会計・入出金・開店の記録を全部消します（設定と商品は残ります）。</p>'
        + '<button class="btn danger" data-act="wipe">記録を全部消す</button>'
      : '<h2>' + M.tag + 'の記録</h2><p class="muted small">バックアップと「記録を戻す」は本番モードだけで使えます。Excelのファイル名には「' + M.tag + '_」がつきます。</p>'
        + (MODE === 'demo' ? '<button class="btn ghost" data-act="mode-reset">見本の状態に戻す</button>' : '<button class="btn ghost" data-act="mode-reset">練習の記録を全部消す</button>'))
    + modeCard()
    + '<p class="muted small">アプリの版：' + VERSION + '</p></section>'
    + '<section class="card side wide2"><h2>お店・プリンター</h2>'
    + '<p class="lbl">プリンターのIPアドレス</p><div class="row"><input class="text grow" id="s-ip" inputmode="decimal" value="' + esc(CFG.printerIp) + '"><button class="btn ghost" data-act="test-print">テスト印刷</button></div>'
    + '<p class="lbl">インボイスの登録番号</p><input class="text" id="s-inv" value="' + esc(CFG.invoiceNo) + '">'
    + '<h3>商品（レジ画面のタイル）</h3><p class="muted small">金額を空にすると「金額を入力」の商品になります。名前を空にすると「空き」になります。1番目は入場料（大きいタイル）です。</p>'
    + '<table class="list prod">' + CFG.products.map((p, i) => '<tr><td>' + (i + 1) + '</td><td><input class="text" data-pn="' + i + '" value="' + esc(p.name) + '"></td><td><input class="text num" inputmode="numeric" data-pp="' + i + '" value="' + (p.price == null ? '' : p.price) + '" placeholder="入力"></td></tr>').join('') + '</table>'
    + (MODE === 'real' ? '<button class="btn primary big" data-act="save-cfg">設定を保存する</button>'
      : '<p class="note">' + M.name + 'では、本番の設定・商品をそのまま使います。変えるときは本番に戻ってから変えてください（ここでは保存できません）。</p>')
    + '</section></main>';
}
async function saveFile(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
async function dayBook(day) {
  const rec = await DB.get('days', day);
  if (!rec) return null;
  const { sales, cash } = await loadDay(day);
  return { rec, sales, cash, st: stats(rec, sales, cash) };
}
async function exportDay(day) {
  const b = await dayBook(day);
  if (!b) { toast(day + ' の記録がありません', 'warn'); return; }
  const { rec, sales, cash, st } = b;
  const B = v => ({ v, b: true });
  const sum = [
    [B('六ツ川台ゴルフガーデン 日計表' + (M.tag ? '【' + M.tag + '・本番ではありません】' : '')), '', dateJa(day)], [],
    [B('項目'), B('金額・数')],
    ['来場者（入場料の数）', st.visitors], ['会計の件数', st.count], ['取消の件数（含まない）', st.voidCount],
    ['レジ売上', st.reg], ['　うち現金', st.cashSales], ['　うちキャッシュレス', st.cardSales],
    ['プリカ現金', st.prepaidCash], ['プリカキャッシュレス', st.prepaidCard],
    [B('売上合計（税込）'), B(st.grand)], ['10%対象', st.grand], ['うち消費税等', st.tax], [],
    ['開店時の釣銭', st.opening], ['入金（売上以外）', st.inSum], ['出金（売上以外）', st.outSum],
    ['あるはずの現金', st.expected], ['実際に数えた現金', st.counted == null ? '未入力' : st.counted], ['過不足', st.diff == null ? '' : st.diff],
    ['閉店集計', rec.closed ? '確定 ' + dtStr(rec.closeTs) : '未確定'], [],
    ...(st.interims.length ? [[B('中間集計の照合'), B('あるはずの現金'), B('数えた現金'), B('過不足')], ...st.interims.map(r => [hm(r.ts), r.expected, r.counted, r.diff]), []] : []),
    [B('商品別'), B('数'), B('金額')], ...st.byProd.map(p => [p.name, p.qty, p.amt]), ['プリカ（販売機）', '', st.prepaid], [],
    [B('時間帯別'), B('金額')],
  ];
  for (let h = st.hFrom; h <= st.hTo; h++) sum.push([h + '時台', st.byHour[h] || 0]);
  const detail = [[B('番号'), B('時刻'), B('商品'), B('単価'), B('数量'), B('金額'), B('支払'), B('会計合計')]];
  sales.filter(s => !s.voided).forEach(s => s.items.forEach((l, i) => detail.push([pad4(s.no), hm(s.ts), l.name, l.price, l.qty, l.price * l.qty, s.pay === 'cash' ? '現金' : 'キャッシュレス', i === 0 ? s.total : ''])));
  const cm = [[B('時刻'), B('種類'), B('項目'), B('明細'), B('金額')], [hm(rec.openTs), '開店', '開店時の釣銭', '', rec.opening]];
  cash.forEach(c => cm.push([hm(c.ts), { in: '入金', out: '出金', exchange: '両替' }[c.kind], c.item, c.memo, c.kind === 'exchange' ? '' : (c.kind === 'in' ? c.amount : -c.amount)]));
  const blob = Xlsx.build([
    { name: '日計', rows: sum, widths: [26, 16, 16, 12] },
    { name: '会計明細', rows: detail, widths: [8, 8, 20, 10, 6, 10, 14, 10] },
    { name: '入出金', rows: cm, widths: [8, 8, 18, 30, 12] },
  ]);
  await saveFile(blob, (M.tag ? M.tag + '_' : '') + '売上_' + day + '.xlsx');
}
async function exportMonth(month) {
  const days = (await DB.all('days')).map(d => d.day).filter(d => d.startsWith(month)).sort();
  if (!days.length) { toast(month + ' の記録がありません', 'warn'); return; }
  const names = CFG.products.filter(p => p.name).map(p => p.name);
  const B = v => ({ v, b: true });
  const head = ['日付', '曜日', '来場者', 'レジ売上', 'うち現金', 'うちキャッシュレス', 'プリカ現金', 'プリカキャッシュレス', '売上合計', '10%対象', '消費税等', '会計件数', '入金', '出金', '過不足', '閉店集計'].concat(names);
  const rows = [[B('六ツ川台ゴルフガーデン 日別一覧 ' + month + (M.tag ? '【' + M.tag + '・本番ではありません】' : ''))], [], head.map(B)];
  const tot = new Array(head.length).fill(0);
  for (const day of days) {
    const { rec, st } = await dayBook(day);
    const r = [day, WEEK[new Date(day + 'T00:00').getDay()], st.visitors, st.reg, st.cashSales, st.cardSales, st.prepaidCash, st.prepaidCard, st.grand, st.grand, st.tax, st.count, st.inSum, st.outSum, st.diff == null ? '' : st.diff, rec.closed ? '確定' : '未確定']
      .concat(names.map(n => (st.byProd.find(p => p.name === n) || { amt: 0 }).amt));
    r.forEach((v, i) => { if (typeof v === 'number' && i !== 14) tot[i] += v; });
    rows.push(r);
  }
  rows.push(tot.map((v, i) => i === 0 ? B('合計') : (i === 1 || i === 14 || i === 15) ? '' : B(v)));
  rows[rows.length - 1][10] = B(taxOf(tot[9]));
  const blob = Xlsx.build([{ name: '日別一覧', rows, widths: [12, 5, 8, 11, 11, 11, 11, 11, 12, 12, 10, 8, 10, 10, 8, 8].concat(names.map(() => 11)) }]);
  await saveFile(blob, (M.tag ? M.tag + '_' : '') + '売上_' + month + '.xlsx');
}
async function backup() {
  if (MODE !== 'real') return;
  const data = { app: 'regi', version: VERSION, at: new Date().toISOString(), cfg: CFG, days: await DB.all('days'), sales: await DB.all('sales'), cash: await DB.all('cash'), lastPrices };
  await saveFile(new Blob([JSON.stringify(data)], { type: 'application/json' }), 'レジ記録_全部_' + ymd() + '.json');
}
async function restore(file) {
  if (MODE !== 'real') return;
  let data;
  try { data = JSON.parse(await file.text()); } catch (e) { toast('ファイルを読めませんでした', 'warn'); return; }
  if (data.app !== 'regi') { toast('レジの記録ファイルではありません', 'warn'); return; }
  const i = await ask('記録を戻しますか？', data.at.slice(0, 10) + ' に保存した記録で、このiPadの記録を置きかえます。\n（いまの記録は消えます）', [{ label: '戻す', cls: 'danger' }, { label: 'やめる', cls: 'ghost' }]);
  if (i !== 0) return;
  for (const s of ['days', 'sales', 'cash']) { await DB.clear(s); for (const r of data[s]) await DB.put(s, r); }
  CFG = Object.assign({}, DEFAULT_CFG, data.cfg); await DB.kvSet('cfg', CFG);
  lastPrices = data.lastPrices || {}; await DB.kvSet('lastPrices', lastPrices);
  toast('記録を戻しました', 'ok');
  await boot();
}

// ===== デモ・練習モードの部品 =====
function modeBar() {
  if (MODE === 'real') return '';
  return '<div class="modebar"><b>' + M.name + '</b><span>本番の売上・現金・集計には入りません。'
    + (MODE === 'demo' ? 'プリンター・ドロアは動きません。' : practicePrint ? '<em>プリンター・ドロアを使っています</em>' : 'プリンター・ドロアは動きません。') + '</span>'
    + (MODE === 'practice' ? '<button class="btn sm ghost" data-act="mode-print">' + (practicePrint ? 'プリンターを使わない' : 'プリンターも使う') + '</button>' : '')
    + '<button class="btn sm" data-act="mode-exit">本番に戻る</button></div>';
}
function modeCard() {
  if (MODE !== 'real') return '<div class="modecard"><b>いまは' + M.name + 'です</b><p class="muted small">' + M.note + '</p><button class="btn" data-act="mode-exit">本番に戻る</button></div>';
  return '<div class="modecard"><b>動作確認・練習</b><p class="muted small">本番とは別の記録で動きます。本番の売上・現金・集計には入りません。</p><div class="row">'
    + '<button class="btn ghost grow" data-act="mode-enter" data-v="demo">デモモード<small>プリンター・ドロアなし・見本データ入り</small></button>'
    + '<button class="btn ghost grow" data-act="mode-enter" data-v="practice">練習モード<small>空っぽの記録で開店から閉店まで</small></button></div></div>';
}
async function wipeMode() {
  if (MODE === 'real') return;   // 本番の記録はここでは絶対に消さない
  for (const st of ['days', 'sales', 'cash']) await DB.clear(st);
  await DB.kvSet('lastPrices', {}); lastPrices = {};
  R.cart = []; R.done = null; HS.day = null; HS.sel = null; DAY = null;
  if (MODE === 'demo') await seedDemo();
}
// 印刷の中身を画面に見せる（プリンターに送るかわりに）
function previewHtml(inner) {
  const xml = new DOMParser().parseFromString('<root>' + inner + '</root>', 'application/xml');
  let align = 'left', out = '', drawer = false;
  const unesc = t => t.replace(/\\x([0-9a-f]{2})|\\\\/gi, (m, h) => h ? String.fromCharCode(parseInt(h, 16)) : '\\');
  for (const n of xml.documentElement.children) {
    const a = k => n.getAttribute(k);
    if (n.tagName === 'alignment') align = a('position');
    else if (n.tagName === 'text') {
      const t = unesc(n.textContent).replace(/\n$/, '');
      const st = 'text-align:' + align + (a('emphasis') === 'true' ? ';font-weight:800' : '') + (a('width') === '2' ? ';font-size:2em;line-height:1.15' : '') + (a('font') === 'font_b' ? ';font-size:.8em' : '');
      out += '<div style="' + st + '">' + (esc(t) || '&nbsp;') + '</div>';
    } else if (n.tagName === 'feed') out += '<div>&nbsp;</div>'.repeat(+a('line') || 1);
    else if (n.tagName === 'cutpaper') out += '<div class="pv-cut">✂ ここで紙が切れます</div>';
    else if (n.tagName === 'peripheral') drawer = true;
    else if (n.tagName === 'bitimage') {
      const W = +a('width'), H = +a('height'), bpr = Math.ceil(W / 8), bin = atob(n.textContent);
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      const c = cv.getContext('2d'), img = c.createImageData(W, H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const on = bin.charCodeAt(y * bpr + (x >> 3)) & (0x80 >> (x & 7)), i = (y * W + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = on ? 0 : 255; img.data[i + 3] = 255;
      }
      c.putImageData(img, 0, 0);
      let show = cv;
      if (H > W * 1.5) {   // 横長の領収書は、紙を横にして読む向きで見せる
        show = document.createElement('canvas'); show.width = H; show.height = W;
        const s2 = show.getContext('2d'); s2.translate(0, W); s2.rotate(-Math.PI / 2); s2.drawImage(cv, 0, 0);
      }
      out += '<img class="pv-img" style="width:' + Math.min(show.width, 640) + 'px" src="' + show.toDataURL() + '">';
    }
  }
  return { html: out, drawer, paper: !!out };
}
function fakeSend(ip, inner) {
  if (MODE === 'practice' && practicePrint) {
    // 練習で本物のプリンターを使うときは、紙の最初と、紙を切る前に「練習用」と印字する
    const mark = new Printer.Doc().center('＊＊ 練習用 ＊＊', { big: true, bold: true }).center('本物のレシートではありません', { bold: true }).toString().replace('<initialization/>', '');
    inner = inner.replace('<initialization/>', '<initialization/>' + mark).split('<cutpaper').join(mark + '<cutpaper');
    return Printer.sendReal(ip, inner);
  }
  const pv = previewHtml(inner);
  if (!pv.paper) { toast('（' + M.tag + '）ドロアが開いたことにしました', 'ok'); return { ok: true }; }
  return new Promise(res => {
    modal('<h2>印刷のかわりに画面に出しています（' + M.tag + '）</h2><p class="muted small">本物のプリンターでは、これが紙に印刷されます。' + (pv.drawer ? '<b>ドロアも開きます</b>（いまは開いていません）。' : '') + '</p>'
      + '<div class="pv-paper">' + pv.html + '</div><div class="row end"><button class="btn primary" id="pv-ok">閉じる（印刷できたことにする）</button></div>');
    $('#pv-ok').onclick = () => { closeModal(); res({ ok: true }); };
  });
}
// デモの見本データ（デモを開くたびに作り直す）
async function seedDemo() {
  for (const st of ['days', 'sales', 'cash']) await DB.clear(st);
  await DB.kvSet('lastPrices', {});
  const SAMPLE = { goods: 2980, school_mid: 9000, lesson_sakamoto: 5500, lesson_ozaki: 5500, lesson_maeyama: 5500, club: 330, locker: 1100, cup: 2000 };
  const prod = id => { const p = CFG.products.find(x => x.id === id && x.name); return p ? { pid: p.id, name: p.name, price: p.price != null ? p.price : (SAMPLE[id] || 1000) } : null; };
  const BASKETS = [['entry', 1], ['entry', 2], ['entry', 1, 'club', 1], ['entry', 1], ['goods', 1], ['entry', 3], ['lesson_sakamoto', 1], ['entry', 1, 'goods', 1], ['entry', 2, 'club', 2], ['school_wd', 1], ['entry', 1], ['locker', 1], ['entry', 2], ['lesson_ozaki', 1], ['entry', 1], ['annual', 1], ['entry', 4], ['cup', 1]];
  const PAYS = [1000, 'exact', 1000, 5000, 'card', 'exact', 10000, 'card', 1000, 'card', 'exact', 'exact', 5000, 'card', 1000, 'card', 'exact', 'exact'];
  async function makeDay(day, t0, t1, n, closed) {
    const rec = { day, openTs: t0, opening: 115000, openingDetail: Object.assign({}, USUAL), closed: false, seq: 0, prepaidCash: 0, prepaidCard: 0, counted: null };
    let cashSales = 0;
    for (let k = 0; k < n; k++) {
      const b = BASKETS[k % BASKETS.length], items = [];
      for (let j = 0; j < b.length; j += 2) { const p = prod(b[j]); if (p) items.push(Object.assign(p, { qty: b[j + 1] })); }
      if (!items.length) continue;
      const total = items.reduce((a, l) => a + l.price * l.qty, 0), pv = PAYS[k % PAYS.length];
      const pay = pv === 'card' ? 'card' : 'cash';
      const tendered = pay === 'cash' ? (pv === 'exact' || pv < total ? total : pv) : null;
      const ts = t0 + 10 * 60000 + Math.round((t1 - t0 - 15 * 60000) * k / Math.max(1, n - 1));
      const voided = k === 3;
      rec.seq++;
      await DB.add('sales', { day, no: rec.seq, ts, items, total, tax: taxOf(total), pay, tendered, change: pay === 'cash' ? tendered - total : null, voided, voidTs: voided ? ts + 120000 : undefined, receipt: k % 3 === 0 });
      if (!voided && pay === 'cash') cashSales += total;
    }
    const mid = t0 + (t1 - t0) / 2;
    await DB.add('cash', { day, ts: mid, kind: 'in', item: '釣銭の追加', memo: '1,000円札が足りなくなったため', amount: 10000 });
    await DB.add('cash', { day, ts: mid + 30 * 60000, kind: 'out', item: '宅急便', memo: '見本', amount: 1210 });
    await DB.add('cash', { day, ts: mid + 40 * 60000, kind: 'exchange', item: 'ドロアを開けた', memo: 'レシートなし・合計に入りません', amount: 0 });
    if (closed) {
      rec.prepaidCash = 32000; rec.prepaidCard = 8000;
      rec.counted = 115000 + 10000 - 1210 + cashSales; rec.closed = true; rec.closeTs = t1;
    }
    await DB.put('days', rec);
  }
  const now = Date.now(), d0 = new Date(); d0.setHours(9, 0, 0, 0);
  const y0 = new Date(d0); y0.setDate(y0.getDate() - 1);
  await makeDay(ymd(y0), +y0, +y0 + 10 * 3600000, 24, true);
  // ふだんは9:00開店。朝早いときは2時間前に開店したことにする（日付をまたがないように）
  const t0 = Math.max(+d0 - 9 * 3600000 + 60000, Math.min(+d0, now - 2 * 3600000));
  await makeDay(ymd(), t0, now - 5 * 60000, 14, false);
}

// ===== ボタンの動き =====
const ACT = {
  go: el => go(el.dataset.v),
  // 開店準備
  'op-tab': el => { OP.tab = el.dataset.v; render(); },
  'op-quick': el => { OP.total = +el.dataset.v; render(); },
  'op-total': () => keypad({ title: '今日の釣銭（合計金額）', value: OP.total, quick: QUICK_OPENING, onOk: v => { OP.total = v; render(); } }),
  'op-usual': () => { OP.counts = Object.assign({}, USUAL); OP.total = 115000; render(); },
  'op-open': async () => {
    const total = opTotal();
    if (!total) { const i = await ask('釣銭が ¥0 です', 'このまま開店しますか？', [{ label: '開店する', cls: 'primary' }, { label: 'やめる', cls: 'ghost' }]); if (i !== 0) return; }
    const ok = await printOrAsk(drawerDoc(), 'ドロアを開けています', { skipLabel: 'ドロアを開けずに開店する' });
    if (!ok) return;
    DAY = { day: ymd(), openTs: Date.now(), opening: total, openingDetail: OP.tab === 'count' ? Object.assign({}, OP.counts) : null, closed: false, seq: 0, prepaidCash: 0, prepaidCard: 0, counted: null };
    await DB.put('days', DAY);
    R.cart = []; R.done = null; HS.day = null; HS.sel = null;
    go('register');
  },
  reopen: async () => {
    const d = await DB.get('days', ymd());
    const i = await ask('閉店集計を取り消しますか？', '今日のレジを再開します。最後にもう一度、閉店集計を確定してください。', [{ label: '再開する', cls: 'primary' }, { label: 'やめる', cls: 'ghost' }]);
    if (i !== 0) return;
    d.closed = false; d.closeTs = null; await DB.put('days', d); DAY = d; go('register');
  },
  // レジ
  tile: el => {
    const p = CFG.products[+el.dataset.i];
    if (p.price != null) addCart(p, p.price);
    else keypad({ title: p.name, sub: '金額を入力', recent: lastPrices[p.id] || [], okLabel: '決定（会計に入れる）', onOk: v => { if (v > 0) addCart(p, v); } });
  },
  qty: el => {
    const l = R.cart[+el.dataset.i]; l.qty += +el.dataset.d;
    if (l.qty <= 0) R.cart.splice(+el.dataset.i, 1);
    R.tendered = null; render();
  },
  'edit-price': el => {
    const l = R.cart[+el.dataset.i];
    keypad({ title: l.name + ' の金額を直す', value: l.price, onOk: v => { if (v > 0) { l.price = v; R.tendered = null; render(); } } });
  },
  clear: () => { R.cart = []; R.tendered = null; render(); },
  pay: el => { R.pay = el.dataset.v; render(); },
  tender: el => { R.tendered = el.dataset.v === 'exact' ? cartTotal() : +el.dataset.v; render(); },
  'tender-kp': () => keypad({ title: '預り金', value: R.tendered || '', quick: [1000, 2000, 5000, 10000], onOk: v => { R.tendered = v; render(); } }),
  checkout: () => checkout(R.receipt),
  'receipt-sw': () => { R.receipt = !R.receipt; render(); },
  exchange: () => exchange(),
  // 現金管理
  'cm-mode': el => { CM.memo = ($('#cm-memo') || {}).value || ''; CM.mode = el.dataset.v; render(); },
  'cm-item': el => { CM.memo = ($('#cm-memo') || {}).value || ''; CM.item = el.dataset.v; render(); },
  'cm-amount': () => { CM.memo = ($('#cm-memo') || {}).value || ''; keypad({ title: CM.mode === 'prepaid' ? '回収した現金の金額' : CM.mode === 'in' ? '入金する金額' : '出金する金額', value: CM.amount || '', onOk: v => { CM.amount = v; render(); } }); },
  'cm-save': () => cashSave(),
  // 集計
  'print-interim': async () => { const { sales, cash } = await loadDay(DAY.day); await printOrAsk(salesSummaryDoc(DAY, stats(DAY, sales, cash), '中間集計'), '中間集計を印刷しています'); },
  'print-closing': async () => { const { sales, cash } = await loadDay(DAY.day); const st = stats(DAY, sales, cash); await printOrAsk(String(salesSummaryDoc(DAY, st, '閉店集計（売上）・確認用')) + String(cashSummaryDoc(DAY, st, cash)), '印刷しています'); },
  'cl-in': el => {
    const k = el.dataset.v;
    const t = { prepaidCash: 'プリカ現金（販売機の現金売上）', prepaidCard: 'プリカキャッシュレス（販売機のキャッシュレス売上）', counted: '実際に数えた現金' }[k];
    keypad({ title: t, value: DAY[k] || '', onOk: async v => { DAY[k] = v; await DB.put('days', DAY); render(); } });
  },
  'im-count': () => keypad({ title: '実際に数えた現金', value: IM.counted || '', onOk: v => { IM.counted = v; IM.ts = Date.now(); render(); } }),
  'im-adj': () => interimAdj(),
  'close-day': () => closeDay(),
  // 履歴
  'hs-sel': el => { HS.sel = +el.dataset.v; render(); },
  'hs-filter': el => { HS.filter = el.dataset.v; render(); },
  'hs-day': async el => { const days = (await DB.all('days')).map(d => d.day).sort(); const i = days.indexOf(HS.day) + +el.dataset.v; if (days[i]) { HS.day = days[i]; HS.sel = null; render(); } },
  'hs-reprint': async () => { const s = await hsSale(); if (s) await printOrAsk(s.voided ? voidDoc(s) : receiptDoc(s, { reprint: true }), '再印刷しています'); },
  'hs-void': () => voidSale(),
  'hs-ryoshu': () => ryoshu(),
  // 設定
  'save-cfg': async () => {
    if (MODE !== 'real') return;
    CFG.printerIp = $('#s-ip').value.trim();
    CFG.invoiceNo = $('#s-inv').value.trim();
    CFG.products = CFG.products.map((p, i) => {
      const name = document.querySelector('[data-pn="' + i + '"]').value.trim();
      const pr = document.querySelector('[data-pp="' + i + '"]').value.replace(/[^0-9]/g, '');
      return { id: p.id, name, price: pr === '' ? null : +pr };
    });
    await DB.kvSet('cfg', CFG);
    toast('設定を保存しました', 'ok');
  },
  'test-print': async () => {
    const ip = $('#s-ip').value.trim();
    const d = new Printer.Doc(); d.center('テスト印刷', { big: true, bold: true }).center(SHOP.name).center(dtStr(Date.now())).cut();
    busy('テスト印刷…'); const r = await Printer.send(ip, String(d)); closeModal();
    toast(r.ok ? '印刷できました' : r.message, r.ok ? 'ok' : 'warn');
  },
  'x-day': () => { const v = $('#x-day').value; if (v) exportDay(v); },
  'x-month': () => exportMonth($('#x-month').value),
  backup: () => backup(),
  // モード
  'mode-enter': async el => {
    const k = el.dataset.v, m = MODES[k];
    const i = await ask(m.name + 'にしますか？', m.note + '\n\n本番に戻るときは、上の「本番に戻る」を押すか、アプリを閉じて開き直してください。', [{ label: m.name + 'にする', cls: 'primary' }, { label: 'やめる', cls: 'ghost' }]);
    if (i === 0) location.replace('./?mode=' + k);
  },
  'mode-exit': () => location.replace('./'),
  'mode-print': async () => {
    if (MODE !== 'practice') return;
    if (!practicePrint) {
      const i = await ask('プリンター・ドロアを使いますか？', '練習でも、本物のプリンターから紙が出て、ドロアが開きます。\nレシートには「練習用」と大きく印字されます。記録は練習用のままで、本番には入りません。', [{ label: '使う', cls: 'primary' }, { label: 'やめる', cls: 'ghost' }]);
      if (i !== 0) return;
    }
    practicePrint = !practicePrint; render();
  },
  'mode-reset': async () => {
    if (MODE === 'real') return;
    const t = MODE === 'demo' ? ['見本の状態に戻しますか？', 'デモで打った会計などを消して、最初の見本の状態に戻します。'] : ['練習の記録を全部消しますか？', '練習で打った会計・入出金・開店／閉店の記録を消します。本番の記録は消えません。'];
    if (await ask(t[0], t[1], [{ label: '消す', cls: 'danger' }, { label: 'やめる', cls: 'ghost' }]) !== 0) return;
    await wipeMode();
    toast(MODE === 'demo' ? '見本の状態に戻しました' : '練習の記録を消しました', 'ok');
    await boot();
  },
  wipe: async () => {
    if (MODE !== 'real') return;
    if (await ask('記録を全部消しますか？', '会計・入出金・開店／閉店の記録が、すべて消えます。\n元に戻せません。', [{ label: '消す', cls: 'danger' }, { label: 'やめる', cls: 'ghost' }]) !== 0) return;
    if (await ask('本当に消しますか？', '本番の記録が入っている場合は、先に「全部の記録を保存」をしてください。', [{ label: '全部消す', cls: 'danger' }, { label: 'やめる', cls: 'ghost' }]) !== 0) return;
    for (const st of ['days', 'sales', 'cash']) await DB.clear(st);
    R.cart = []; R.done = null; HS.day = null; HS.sel = null;
    toast('記録を全部消しました', 'ok');
    await boot();
  },
};
function bind() {
  document.querySelectorAll('[data-den]').forEach(inp => inp.oninput = () => {
    const d = +inp.dataset.den, n = +inp.value.replace(/[^0-9]/g, '') || 0;
    OP.counts[d] = n;
    $('#den-' + d).textContent = yen(d * n);
    $('#op-sum').textContent = yen(opTotal());
  });
  const rs = $('#restore'); if (rs) rs.onchange = () => rs.files[0] && restore(rs.files[0]);
}
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled || !$('#app').contains(el)) return;
  const f = ACT[el.dataset.act];
  if (f) Promise.resolve(f(el)).catch(err => toast('エラー：' + err.message, 'warn'));
});

// ===== 起動 =====
async function boot() {
  const days = await DB.all('days');
  const open = days.filter(d => !d.closed).sort((a, b) => a.day < b.day ? -1 : 1).pop();
  DAY = open || null;
  go(DAY ? 'register' : 'opening');
}
(async () => {
  try {
    if (MODE === 'real') {
      await DB.open('regi');
      CFG = Object.assign({}, DEFAULT_CFG, await DB.kvGet('cfg', {}));
    } else {
      // 本番の設定・商品だけを読んで（書きこまない）、デモ・練習用の別の保存場所に切りかえる
      await DB.open('regi');
      CFG = Object.assign({}, DEFAULT_CFG, await DB.kvGet('cfg', {}));
      DB.close();
      await DB.open(M.db);
      document.body.classList.add('mode-' + MODE);
      document.title = '【' + M.tag + '】' + document.title;
      Printer.setHook(fakeSend);
      if (MODE === 'demo') await seedDemo();
    }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    lastPrices = await DB.kvGet('lastPrices', {});
    await boot();
  } catch (e) {
    $('#app').innerHTML = '<div class="pad"><h2>起動できませんでした</h2><p>' + esc(e.message) + '</p></div>';
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();

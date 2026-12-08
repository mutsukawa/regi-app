// app/printer.js
// レシートプリンター（スター精密 mC-Print3）へ、iPadから直接命令を送る部品（Star webPRNT・https）
'use strict';

const Printer = (() => {
  const COLS = 48; // 80mm紙・通常の文字で1行に入る半角の数

  function escText(s) {
    return String(s).replace(/[\\\x00-\x20\x26\x3c\x3e\x7f]/g, c =>
      c === '\\' ? '\\\\' : '\\x' + ('0' + c.charCodeAt(0).toString(16)).slice(-2));
  }
  function escXml(s) {
    return s.replace(/[<>&]/g, c => c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&amp;');
  }
  // 文字の幅（全角=2、半角=1）
  function w(s) {
    let n = 0;
    for (const ch of String(s)) {
      const c = ch.codePointAt(0);
      n += (c <= 0x7e || (c >= 0xff61 && c <= 0xff9f)) ? 1 : 2;
    }
    return n;
  }
  function cut(s, max) {
    let out = '', n = 0;
    for (const ch of String(s)) { const cw = w(ch); if (n + cw > max) break; out += ch; n += cw; }
    return out;
  }
  // 左右に分けて1行にする
  function lr(left, right, cols) {
    cols = cols || COLS;
    right = String(right);
    left = cut(left, cols - w(right) - 1);
    return left + ' '.repeat(Math.max(1, cols - w(left) - w(right))) + right;
  }

  // 印刷データを組み立てる道具
  class Doc {
    constructor() { this.x = '<initialization/>'; }
    text(s, opt) {
      opt = opt || {};
      let a = ' codepage="utf8" international="japan"';
      if (opt.bold) a += ' emphasis="true"';
      a += ' width="' + (opt.big ? 2 : 1) + '" height="' + (opt.big ? 2 : 1) + '"';
      this.x += '<text' + a + '>' + escText(s + '\n') + '</text>';
      return this;
    }
    align(p) { this.x += '<alignment position="' + p + '"/>'; return this; }
    center(s, opt) { return this.align('center').text(s, opt).align('left'); }
    line(ch) { return this.text((ch || '-').repeat(COLS)); }
    lr(l, r, opt) { return opt && opt.big ? this.text(lr(l, r, COLS / 2), opt) : this.text(lr(l, r), opt); }
    feed(n) { this.x += '<feed line="' + (n || 1) + '"/>'; return this; }
    cut() { this.x += '<cutpaper feed="true" type="partial"/>'; return this; }
    drawer() { this.x += '<peripheral channel="1" on="200" off="200"/>'; return this; }
    toString() { return this.x; }
  }

  function byte(st, pos) { return parseInt(st.substr(pos, 2), 16) || 0; }
  function problems(st) {
    const p = [];
    if (!st) return p;
    if (byte(st, 4) & 32) p.push('プリンターのふたが開いています');
    if (byte(st, 4) & 8) p.push('プリンターが止まっています（オフライン）');
    if (byte(st, 10) & 8) p.push('レシートの紙がありません');
    if (byte(st, 6) & 8) p.push('紙を切る部分に異常があります');
    return p;
  }
  function nearEnd(st) { return !!st && !(byte(st, 10) & 8) && !!(byte(st, 10) & 4); }

  // 送信。結果は { ok, message, nearEnd }
  function send(ip, inner) {
    return new Promise(resolve => {
      if (!ip) { resolve({ ok: false, message: 'プリンターのIPアドレスが設定されていません（設定画面）' }); return; }
      const url = 'https://' + ip + '/StarWebPRNT/SendMessage';
      const body = '<StarWebPrint xmlns="http://www.star-m.jp" xmlns:i="http://www.w3.org/2001/XMLSchema-instance"><Request>'
        + escXml('<root>' + inner + '</root>') + '</Request></StarWebPrint>';
      const xhr = new XMLHttpRequest();
      try { xhr.open('POST', url, true); } catch (e) { resolve({ ok: false, message: '送れませんでした：' + e.message }); return; }
      xhr.timeout = 20000;
      xhr.setRequestHeader('Content-Type', 'text/xml; charset=UTF-8');
      xhr.onload = () => {
        const m = xhr.responseText.replace(/&lt;/g, '<').replace(/&gt;/g, '>');
        const pick = k => { const a = m.indexOf('<' + k + '>'), b = m.indexOf('</' + k + '>'); return a < 0 ? '' : m.slice(a + k.length + 2, b); };
        const success = pick('success'), status = pick('status');
        const p = problems(status);
        if (xhr.status === 200 && success === 'true') resolve({ ok: true, message: '', nearEnd: nearEnd(status) });
        else resolve({ ok: false, message: p.length ? p.join('、') : 'プリンターが動きませんでした（番号 ' + (pick('code') || xhr.status) + '）' });
      };
      xhr.onerror = () => resolve({ ok: false, message: 'プリンターにつながりません。電源・Wi-Fi・IPアドレスを確認してください' });
      xhr.ontimeout = () => resolve({ ok: false, message: 'プリンターから返事がありません（時間切れ）' });
      xhr.send(body);
    });
  }

  return { Doc, send, w, cut, lr, COLS };
})();

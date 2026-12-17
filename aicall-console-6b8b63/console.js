// AIコール コンソール：集計・発信タスク・設定の画面
// データは、このブラウザの中（localStorage）だけ。電話ごっこ・発信コンソールと同じ記録（aicall-demo-*）を読む。
// 見込み度・キーワード名・見本データは、すべてこのツール用に作った架空のもの。
'use strict';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LSK = { hist: 'aicall-demo-hist', list: 'aicall-demo-list', dnc: 'aicall-demo-dnc', key: 'aicall-admin-key', tasks: 'aicall-con-tasks', sets: 'aicall-con-sets', cfg: 'aicall-con-cfg', forms: 'aicall-con-forms', scripts: 'aicall-con-scripts', charges: 'aicall-con-charges', notices: 'aicall-con-notices', users: 'aicall-con-users', follow: 'aicall-con-follow' };
const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? (d ?? []); } catch (e) { return d ?? []; } };
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const API = '/aicall-api';
const pad2 = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
const ymdhm = d => ymd(d) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
const ymdhms = d => ymdhm(d) + ':' + pad2(d.getSeconds());
const md = s => { const p = String(s).split('-'); return +p[1] + '/' + +p[2]; };
const pct = (a, b, d = 1) => b ? (a / b * 100).toFixed(d) + '%' : '0%';
const yen = n => '¥' + Math.round(n).toLocaleString('ja-JP');
const n0 = n => Math.round(n).toLocaleString('ja-JP');
const toast = m => { const t = $('toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2400); };

// ===== 設定 =====
const CFG_DEF = { callSwitch: true, perMin: 12, concurrency: 1, company: 'AIコール', owner: '伊藤', sample: true,
  days: [1, 2, 3, 4, 5], hours: [['09:30', '12:00'], ['13:00', '18:00']], pause: [], autoRun: false,
  freq: { sameNumberDays: 7, dailyMax: 300 }, push: { email: '', webhook: '' }, lowBalance: 3000, goal: { appo: 10, doc: 30 }, security: { ipLimit: '' }, intercept: { blockMobileAfter: '20:00' } };
const cfg = () => Object.assign({}, CFG_DEF, load(LSK.cfg, {}));
const setCfg = p => save(LSK.cfg, Object.assign(cfg(), p));

// ===== 見込み度（このツールの分け方：A〜H）=====
const GRADES = [['A', 'アポ確定', '#12a150'], ['B', '担当者へ転送', '#2f80ed'], ['C', '資料送付', '#14b8a6'], ['D', 'かけ直し', '#e98a06'], ['E', 'お断り', '#e5484d'], ['F', '発信禁止', '#9b1c3a'], ['G', '留守電・自動音声', '#7c8799'], ['H', '会話不成立', '#9b7bf0'], ['Z', 'その他', '#64748b']];
const G = Object.fromEntries(GRADES.map(([k, n, c]) => [k, { label: k + '｜' + n, name: n, color: c }]));
const GRADE_CODES = { A: '100', B: '90', C: '70', D: '50', E: '30', F: '20', G: '10', H: '5', Z: '0' };
const RATING_OF = {
  'アポ獲得': G.A.label, '担当者へ転送': G.B.label, '受付突破・転送': G.B.label, '資料送付OK': G.C.label, 'SMS送付OK': G.C.label,
  '折り返し': G.D.label, '不在・再架電': G.D.label, 'NG': G.E.label, 'NG・今後かけない': G.F.label,
  '留守電・再架電': G.G.label, '聞き取れず': G.H.label, '途中で終了': G.Z.label, '不通': ''
};
const ratingOf = r => RATING_OF[r] ?? (/^[A-Z]｜/.test(r || '') ? r : '');
const gradeKey = r => (String(r || '').match(/^([A-Z])｜/) || [])[1] || '';
const gColor = r => (G[gradeKey(r)] || { color: '#cbd5e1' }).color;
const isTransfer = r => /^[AB]｜/.test(r || '');
const isIntent = r => /^[ABC]｜/.test(r || '');
const isFollow = r => /^[ABCD]｜/.test(r || '');
const gradeTag = r => r ? `<span class="tag" style="color:${gColor(r)};background:${gColor(r)}14"><i style="background:${gColor(r)}"></i>${esc(r)}</span>` : '<span class="hint">-</span>';
const isMobile = t => /^(\+?81|0)[789]0/.test(String(t || '').replace(/[^\d+]/g, ''));

// ===== 通話の記録（本物＋見本）=====
function parseT(t) { // 'M/D HH:MM' → Date（今年。未来になるなら去年）
  const m = String(t || '').match(/(\d+)\/(\d+)\s+(\d+):(\d+)/); const now = new Date();
  if (!m) return now;
  const d = new Date(now.getFullYear(), +m[1] - 1, +m[2], +m[3], +m[4]);
  if (d - now > 86400000) d.setFullYear(d.getFullYear() - 1);
  return d;
}
const secOf = d => { const m = String(d || '').match(/(\d+):(\d+)/); return m ? +m[1] * 60 + +m[2] : 0; };
const VIA = { console: '発信コンソール', comdesk: '発信コンソール', scene: 'テスト通話' };
function realRecords() {
  return load(LSK.hist).map((x, i) => {
    const r = x.r || '', rating = ratingOf(r);
    return { id: 'h' + i, date: parseT(x.t), sec: secOf(x.d), result: r, rating, company: x.w || '', tel: x.tel || '', info: x.c || '', seat: VIA[x.via] || 'AI（電話ごっこ）', via: x.via || 'practice', connected: r !== '不通', transfer: isTransfer(rating), task: x.task || '', sample: false };
  });
}
// 見本データ（画面の見え方を確かめる用・架空）。毎回同じ並びになるよう乱数の種を固定
let SAMPLE_CACHE = null;
function sampleRecords() {
  if (SAMPLE_CACHE) return SAMPLE_CACHE;
  let s = 7130917; const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pick = arr => { let x = rnd(), a = 0; for (const [v, w] of arr) { a += w; if (x < a) return v; } return arr[arr.length - 1][0]; };
  const RES = [['不在・再架電', .13], ['NG', .12], ['聞き取れず', .05], ['途中で終了', .04], ['留守電・再架電', .06], ['資料送付OK', .07], ['SMS送付OK', .03], ['折り返し', .07], ['受付突破・転送', .05], ['担当者へ転送', .03], ['アポ獲得', .014], ['NG・今後かけない', .016], ['不通', .32]];
  const out = []; const now = new Date(); const T = ['サンプル_美容室_東京', 'サンプル_歯科_大阪', 'サンプル_工務店_愛知'];
  for (let back = 29; back >= 0; back--) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
    const n = Math.round((day.getDay() === 0 ? 18 : day.getDay() === 6 ? 60 : 150) * (0.7 + rnd() * 0.6));
    for (let i = 0; i < n; i++) {
      const date = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 9 + Math.floor(rnd() * 9), Math.floor(rnd() * 60), Math.floor(rnd() * 60));
      if (date > now) continue;
      const r = pick(RES), rating = ratingOf(r);
      const sec = r === '不通' ? 0 : Math.round(isTransfer(rating) ? 60 + rnd() * 240 : 8 + rnd() * 50);
      out.push({ id: 's' + out.length, date, sec, result: r, rating, company: 'サンプル商会' + (out.length % 97 + 1), tel: (rnd() < .2 ? '090-0000-' : '03-0000-') + String(Math.floor(rnd() * 1e4)).padStart(4, '0'), info: '', seat: isTransfer(rating) ? (rnd() < .6 ? '01-伊藤' : '02-担当') : 'AI（自動）', connected: r !== '不通', transfer: isTransfer(rating), task: T[Math.floor(rnd() * 3)], sample: true });
    }
  }
  return (SAMPLE_CACHE = out);
}
const records = () => (cfg().sample ? sampleRecords() : []).concat(realRecords()).sort((a, b) => b.date - a.date);
const inDay = (r, d) => ymd(r.date) === d;
const billMin = r => r.connected ? Math.max(1, Math.ceil(r.sec / 60)) : 0;
function agg(rs) {
  const call = rs.length, conn = rs.filter(r => r.connected).length, talk = rs.reduce((a, r) => a + r.sec, 0), bill = rs.reduce((a, r) => a + billMin(r), 0);
  const trans = rs.filter(r => r.transfer).length, taken = rs.filter(r => r.transfer && r.sec >= 20).length, silent = rs.filter(r => r.connected && r.sec < 5);
  const appo = rs.filter(r => gradeKey(r.rating) === 'A').length, intent = rs.filter(r => isIntent(r.rating)).length, sms = rs.filter(r => r.result === 'SMS送付OK').length;
  return { call, conn, talk, bill, trans, taken, silent: silent.length, appo, intent, sms, fail: trans - taken, cost: bill * cfg().perMin, opTalk: rs.filter(r => r.transfer).reduce((a, r) => a + r.sec, 0) };
}
const hm = s => { const h = Math.floor(s / 3600), m = Math.round(s % 3600 / 60); return h ? `${h}<small>時間</small>${m}<small>分</small>` : `${m}<small>分</small>`; };
const hmT = s => { const h = Math.floor(s / 3600), m = Math.round(s % 3600 / 60); return h ? h + '時間' + m + '分' : m + '分'; };
function exportCSV(name, head, rows) {
  const csv = '﻿' + [head].concat(rows).map(r => r.map(v => '"' + String(v ?? '').replace(/"/g, '""') + '"').join(',')).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = name + '.csv'; a.click();
  const n = load(LSK.notices); n.unshift({ id: Date.now(), type: '書き出し', text: name + ' を書き出しました', file: name + '.csv', at: ymdhms(new Date()), read: false }); save(LSK.notices, n.slice(0, 100)); bell();
}
function tableCSV(name) { const t = document.querySelector('.t'); if (!t) return; exportCSV(name, [...t.querySelectorAll('th')].map(x => x.textContent), [...t.querySelectorAll('tbody tr')].map(tr => [...tr.children].map(x => x.textContent))); }

// ===== グラフ（SVG・なめらかな線）=====
let GID = 0;
const isMob = () => window.matchMedia('(max-width:768px)').matches;
function niceMax(v) { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))); const f = v / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; }
function fmtN(v, p) { return p ? Math.round(v) + '%' : v >= 10000 ? Math.round(v / 1000) + 'k' : Math.round(v * 10) / 10 + ''; }
function smooth(pts, lo, hi) {
  if (!pts.length) return ''; let d = `M${pts[0][0]},${pts[0][1]}`; const cl = y => Math.max(lo, Math.min(hi, y));
  for (let i = 0; i < pts.length - 1; i++) { const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2, t = .17;
    d += ` C${p1[0] + (p2[0] - p0[0]) * t},${cl(p1[1] + (p2[1] - p0[1]) * t)} ${p2[0] - (p3[0] - p1[0]) * t},${cl(p2[1] - (p3[1] - p1[1]) * t)} ${p2[0]},${p2[1]}`; }
  return d;
}
function lineChart(labels, series, opt = {}) { // series: [{name,color,data,area}]  opt.w＝置く場所の幅の目安（文字の大きさをそろえる）
  const W = isMob() ? 380 : (opt.w || 760), H = isMob() ? Math.round((opt.h || 260) * .8) : (opt.h || 260), L = isMob() ? 36 : 44, R = 12, T = 12, B = 30, id = 'g' + (++GID);
  const mx = Math.max(0, ...series.flatMap(s => s.data)); const nice = opt.pct ? Math.min(100, niceMax(mx * 1.05)) : niceMax(mx * 1.05);
  const x = i => L + (labels.length < 2 ? (W - L - R) / 2 : i * (W - L - R) / (labels.length - 1)), y = v => T + (H - T - B) * (1 - v / nice);
  const grid = [0, .25, .5, .75, 1].map(f => `<line x1="${L}" x2="${W - R}" y1="${y(nice * f)}" y2="${y(nice * f)}" stroke="#eef0f4"/><text x="${L - 8}" y="${y(nice * f) + 4}" text-anchor="end" font-size="11" fill="#9aa0ae">${fmtN(nice * f, opt.pct)}</text>`).join('');
  const step = Math.max(1, Math.ceil(labels.length / (isMob() ? 4 : 8)));
  const xl = labels.map((l, i) => i % step ? '' : `<text x="${x(i)}" y="${H - 8}" text-anchor="middle" font-size="11" fill="#9aa0ae">${esc(l)}</text>`).join('');
  const defs = series.map((s, k) => `<linearGradient id="${id}${k}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.color}" stop-opacity="${s.area ? .28 : 0}"/><stop offset="1" stop-color="${s.color}" stop-opacity="0"/></linearGradient>`).join('');
  const lines = series.map((s, k) => { const pts = s.data.map((v, i) => [x(i), y(v)]); const d = smooth(pts, T, y(0));
    return (s.area && pts.length ? `<path d="${d} L${x(pts.length - 1)},${y(0)} L${x(0)},${y(0)}Z" fill="url(#${id}${k})"/>` : '') + `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.w || 2}" stroke-linecap="round"/>` + s.data.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="9" fill="transparent"><title>${esc(s.name)}｜${esc(labels[i])}：${fmtN(v, opt.pct)}</title></circle>`).join(''); }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}"><defs>${defs}</defs>${grid}${xl}${lines}</svg>`;
}
function spark(data, color) {
  const W = 100, H = 40, mx = Math.max(1, ...data), id = 's' + (++GID); const pts = data.map((v, i) => [i * W / Math.max(1, data.length - 1), H - 4 - (H - 8) * v / mx]); const d = smooth(pts, 2, H - 2);
  return `<svg class="spark" viewBox="0 0 ${W} ${H}"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".25"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs><path d="${d} L${W},${H} L0,${H}Z" fill="url(#${id})"/><path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round"/></svg>`;
}
function barChart(labels, data, color, h = 230, unit = '', w = 760) {
  if (isMob()) { w = 380; h = Math.round(h * .8); }
  const W = w, H = h, L = 48, R = 10, T = 10, B = 28, id = 'b' + (++GID), nice = niceMax(Math.max(0, ...data) * 1.05), bw = (W - L - R) / Math.max(1, labels.length), y = v => T + (H - T - B) * (1 - v / nice), step = Math.max(1, Math.ceil(labels.length / (isMob() ? 4 : 8)));
  return `<svg class="chart" viewBox="0 0 ${W} ${H}"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}"/><stop offset="1" stop-color="${color}" stop-opacity=".55"/></linearGradient></defs>${[0, .25, .5, .75, 1].map(f => `<line x1="${L}" x2="${W - R}" y1="${y(nice * f)}" y2="${y(nice * f)}" stroke="#eef0f4"/><text x="${L - 8}" y="${y(nice * f) + 4}" text-anchor="end" font-size="11" fill="#9aa0ae">${fmtN(nice * f)}</text>`).join('')}${data.map((v, i) => { const w = Math.min(30, bw * .62); const hh = Math.max(0, y(0) - y(v)); return `<rect x="${L + i * bw + (bw - w) / 2}" y="${y(v)}" width="${w}" height="${hh}" rx="${Math.min(5, w / 2, hh)}" fill="url(#${id})"><title>${esc(labels[i])}：${n0(v)}${unit}</title></rect>`; }).join('')}${labels.map((l, i) => i % step ? '' : `<text x="${L + i * bw + bw / 2}" y="${H - 8}" text-anchor="middle" font-size="11" fill="#9aa0ae">${esc(l)}</text>`).join('')}</svg>`;
}
function ring(val, color, label, size = 132) {
  const r = 52, c = 2 * Math.PI * r, v = Math.max(0, Math.min(1, val || 0));
  return `<svg viewBox="0 0 140 140" width="${size}" height="${size}"><circle cx="70" cy="70" r="${r}" fill="none" stroke="#eef0f5" stroke-width="12"/><circle cx="70" cy="70" r="${r}" fill="none" stroke="${color || '#06c755'}" stroke-width="12" stroke-linecap="round" stroke-dasharray="${Math.max(.01, c * v)} ${c}" transform="rotate(-90 70 70)"/><text x="70" y="${label ? 68 : 76}" text-anchor="middle" font-size="24" font-weight="700" fill="#141824">${(v * 100).toFixed(0)}%</text>${label ? `<text x="70" y="88" text-anchor="middle" font-size="11" fill="#9aa0ae">${esc(label)}</text>` : ''}</svg>`;
}
function donut(parts, center, sub) { // parts: [[label, n, color]]
  const tot = parts.reduce((a, p) => a + p[1], 0), r = 62, c = 2 * Math.PI * r, gap = parts.length > 1 ? 3 : 0; let off = 0;
  const segs = tot ? parts.map(([, n, col]) => { const l = c * n / tot; const s = `<circle cx="80" cy="80" r="${r}" fill="none" stroke="${col}" stroke-width="18" stroke-dasharray="${Math.max(0, l - gap)} ${c - Math.max(0, l - gap)}" stroke-dashoffset="${-off}" transform="rotate(-90 80 80)"/>`; off += l; return s; }).join('') : `<circle cx="80" cy="80" r="${r}" fill="none" stroke="#eef0f5" stroke-width="18"/>`;
  return `<svg viewBox="0 0 160 160" width="168" height="168">${segs}<text x="80" y="80" text-anchor="middle" font-size="26" font-weight="700" fill="#141824">${esc(center)}</text><text x="80" y="100" text-anchor="middle" font-size="11" fill="#9aa0ae">${esc(sub || '')}</text></svg>`;
}
function legend(parts) { const tot = parts.reduce((a, p) => a + p[1], 0) || 1; return `<div class="legend">${parts.map(([k, n, c]) => `<div><i style="background:${c}"></i><span>${esc(k)}</span><b class="num">${n0(n)}</b><em>${(n / tot * 100).toFixed(1)}%</em></div>`).join('') || '<span class="hint">まだデータがありません</span>'}</div>`; }
const lastDays = (n, end) => { const e = end ? new Date(end) : new Date(); return Array.from({ length: n }, (_, i) => ymd(new Date(e.getFullYear(), e.getMonth(), e.getDate() - (n - 1 - i)))); };
const delta = (a, b, unit = '') => { if (!b) return '<span class="eq">前日なし</span>'; const d = (a - b) / b * 100; return `<span class="${d > 0.5 ? 'up' : d < -0.5 ? 'dn' : 'eq'}">${d > 0.5 ? '▲' : d < -0.5 ? '▼' : '±'}${Math.abs(d).toFixed(1)}%</span><span>前日比${unit}</span>`; };
const ICON = (p, c, bg) => `<i style="background:${bg};color:${c}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg></i>`;
const IP = { call: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>', link: '<path d="M9 15l6-6M10 6l1-1a4 4 0 0 1 6 6l-1 1M14 18l-1 1a4 4 0 0 1-6-6l1-1"/>', time: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', yen: '<path d="M6 4l6 8 6-8M12 12v8M8 13h8M8 17h8"/>', star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4.5 4.5-7 8-7s7 2.5 8 7"/>' };

// ===== メニュー =====
const SVG = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
const IC = {
  data: SVG('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'), live: SVG('<path d="M3 12h4l3-8 4 16 3-8h4"/>'),
  task: SVG('<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>'),
  script: SVG('<path d="M4 5h16v11H8l-4 4z"/><path d="M8 9h8M8 12h5"/>'), acc: SVG('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-2.7-1.1l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.6 1.6 0 0 0 3.5 15H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.1-2.7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.6 1.6 0 0 0 9 4.6V4a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.6 1.6 0 0 0 19.4 9H20a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 2z"/>')
};
const ARR = '<svg class="arr" viewBox="0 0 12 12"><path d="M4 2l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
const MENU = [
  { g: 'データ', ic: 'data', items: [['ダッシュボード', '/dashBoard/home'], ['日別の発信', '/dashBoard/call'], ['担当者別', '/dashBoard/seating'], ['見込み度別', '/dashBoard/intent'], ['追いかけ状況', '/dashBoard/followUp'], ['時間帯・月別分析', '/dashBoard/dataAnalysis'], ['番号の種類別', '/dashBoard/segmentStat'], ['番号リスト', '/dashBoard/datacube']] },
  { solo: ['リアルタイム', '/operation'], ic: 'live' },
  { g: '発信', ic: 'task', items: [['実行中のタスク', '/tasks/current'], ['タスク履歴', '/tasks/history'], ['通話履歴', '/tasks/record'], ['発信ルール', '/tasks/setting'], ['聞き取りフォーム', '/tasks/form']] },
  { g: 'トークスクリプト', ic: 'script', items: [['スクリプト一覧', '/scene/setting'], ['キーワード', '/scene/intent'], ['共有ルール', '/scene/share']] },
  { g: '設定', ic: 'acc', items: [['メンバー', '/account/center'], ['担当者の状況', '/account/seatingMon'], ['電話回線', '/account/line'], ['回線と原価', '/account/cost'], ['クレジット', '/account/recharge'], ['発信禁止リスト', '/account/blacklist'], ['アカウント設定', '/account/settings'], ['お知らせ', '/account/noticeIcon']] }
];
const openGroups = new Set(load('aicall-con-menu2', ['データ', '発信']));
function drawMenu(path) {
  $('menu').innerHTML = MENU.map(m => {
    if (m.solo) return `<a class="it solo ${path === m.solo[1] ? 'on' : ''}" href="#${m.solo[1]}" title="${m.solo[0]}">${IC[m.ic]}<span>${m.solo[0]}</span></a>`;
    const cur = m.items.some(i => path.startsWith(i[1]));
    return `<div class="grp ${openGroups.has(m.g) ? 'open' : ''} ${cur ? 'cur' : ''}" data-g="${esc(m.g)}" title="${esc(m.g)}">${IC[m.ic]}<span>${m.g}</span>${ARR}</div><div class="sub">${m.items.map(i => `<a class="it ${path === i[1] ? 'on' : ''}" href="#${i[1]}">${i[0]}</a>`).join('')}</div>`;
  }).join('');
  $('menu').querySelectorAll('.grp').forEach(g => g.onclick = () => {
    if (!isMob() && (document.body.classList.contains('mini') || document.body.classList.contains('designer') || innerWidth <= 900)) { const m = MENU.find(x => x.g === g.dataset.g); location.hash = '#' + m.items[0][1]; return; }
    const k = g.dataset.g; openGroups.has(k) ? openGroups.delete(k) : openGroups.add(k); save('aicall-con-menu2', [...openGroups]); g.classList.toggle('open');
  });
}
$('fold').onclick = () => document.body.classList.toggle('mini');
// スマホ：左上のボタン・下のタブ「メニュー」で引き出し、暗い所を押すと閉じる
const navOpen = on => document.body.classList.toggle('navopen', on);
$('navBtn').onclick = () => navOpen(!document.body.classList.contains('navopen'));
$('scrim').onclick = () => navOpen(false);
$('bnav').querySelectorAll('a').forEach(a => a.onclick = () => { navOpen(false); location.hash = '#' + (a.dataset.go === 'menu' ? '/menu' : a.dataset.go); });
function drawBnav(path) {
  const on = path.startsWith('/dashBoard') || path === '/operation' ? '/dashBoard/home' : path === '/tasks/record' ? '/tasks/record' : path.startsWith('/tasks') ? '/tasks/current' : path.startsWith('/scene') || path.startsWith('/designer') ? '/scene/setting' : 'menu';
  $('bnav').querySelectorAll('a').forEach(a => a.classList.toggle('on', a.dataset.go === on));
}
window.matchMedia('(max-width:768px)').addEventListener('change', () => route(STATE));

// ===== クレジット（前払い）：1クレジット＝1円。通話は秒課金（6秒ごと）で差し引く =====
const PACKS = [
  { id: 'trial', name: 'お試し', yen: 5000, bonus: 0, note: 'まずは少しだけ' },
  { id: 'std', name: 'スタンダード', yen: 30000, bonus: 1500, note: '5%おまけ' },
  { id: 'pro', name: 'プロ', yen: 100000, bonus: 10000, note: '10%おまけ・いちばん人気' },
  { id: 'biz', name: 'ビジネス', yen: 300000, bonus: 45000, note: '15%おまけ' }
];
const RATE_DEF = { fix: 12, mob: 28, sms: 10, unit: 6, low: 3000, autoStop: true, autoCharge: false, autoPack: 'std', expiryMonths: 12 };
const rates = () => Object.assign({}, RATE_DEF, cfg().rate || {});
function creditOf(r, R) { // 1件の通話で使うクレジット
  if (!r.connected) return 0; const u = Math.max(1, R.unit || 6); const sec = Math.ceil(Math.max(1, r.sec) / u) * u;
  return Math.round(sec / 60 * (isMobile(r.tel) ? R.mob : R.fix) + (r.result === 'SMS送付OK' ? R.sms : 0));
}
function purchases(withSample) {
  const real = load(LSK.charges).map(c => ({ at: c.at, pack: c.pack || '入金の記録', yen: +c.yen || +c.amount || 0, credits: +c.credits || +c.amount || 0, method: c.method || '-', status: c.status || '完了', sample: false }));
  if (!withSample) return real;
  const d = n => ymdhm(new Date(Date.now() - n * 86400000)).slice(0, 10) + ' 10:00';
  return [{ at: d(29), pack: 'スタンダード', yen: 30000, credits: 31500, method: 'カード', status: '完了', sample: true }, { at: d(12), pack: 'スタンダード', yen: 30000, credits: 31500, method: '銀行振込', status: '完了', sample: true }].concat(real);
}
function creditState() {
  const R = rates(), smp = !!cfg().sample; const recs = (smp ? sampleRecords() : []).concat(realRecords().filter(r => ['console', 'comdesk', 'tel'].includes(r.via)));
  const buys = purchases(smp); const bought = buys.filter(b => b.status === '完了').reduce((a, b) => a + b.credits, 0);
  const byDay = {}; recs.forEach(r => { const k = ymd(r.date); const c = creditOf(r, R); if (!byDay[k]) byDay[k] = { credits: 0, calls: 0, min: 0, sms: 0 }; byDay[k].credits += c; byDay[k].calls += r.connected ? 1 : 0; byDay[k].min += r.connected ? r.sec / 60 : 0; byDay[k].sms += r.result === 'SMS送付OK' ? 1 : 0; });
  const used = Object.values(byDay).reduce((a, d) => a + d.credits, 0);
  const days7 = lastDays(7).map(d => (byDay[d] || {}).credits || 0); const avg = days7.reduce((a, b) => a + b, 0) / 7;
  const month = ymd(new Date()).slice(0, 7); const usedMonth = Object.entries(byDay).filter(([k]) => k.startsWith(month)).reduce((a, [, d]) => a + d.credits, 0);
  return { R, buys, bought, used, bal: bought - used, byDay, avg, usedMonth, left: avg ? Math.floor((bought - used) / avg) : null };
}
function balance() { return creditState().bal; }
// 残高が少ない・なくなったとき（1日1回お知らせ・0なら発信を止める）
function creditGuard() {
  const st = creditState(), c = cfg(); const today = ymd(new Date()); const n = load(LSK.notices);
  const note = (key, text) => { if (localStorage.getItem('aicall-con-cg-' + key) === today) return; localStorage.setItem('aicall-con-cg-' + key, today); n.unshift({ id: Date.now() + Math.random(), type: 'クレジット', text, at: ymdhms(new Date()), read: false }); save(LSK.notices, n.slice(0, 100)); };
  if (st.bal <= 0 && st.R.autoStop && c.callSwitch) { setCfg({ callSwitch: false }); note('stop', 'クレジットがなくなったので、発信を止めました。購入すると再開できます'); toast('クレジットがなくなったので、発信を止めました'); }
  else if (st.bal > 0 && st.bal < st.R.low) note('low', `クレジットの残りが ${n0(st.bal)} になりました（お知らせの基準 ${n0(st.R.low)}）`);
}

// ===== 上の帯 =====
function header() {
  const c = cfg(); $('callSw').classList.toggle('on', !!c.callSwitch); $('swTxt').textContent = c.callSwitch ? 'ON' : 'OFF';
  $('bal').textContent = n0(balance()) + ' cr'; $('meName').textContent = c.owner || '伊藤'; $('meAv').textContent = (c.owner || '伊').slice(0, 1); bell();
  const h = SERVER.health; $('lineDot').classList.toggle('on', !!(h && h.configured)); $('lineSt').textContent = h ? (h.configured ? `テスト回線 つながっています・今日 ${h.todayCalls}/${h.limit}本` : 'テスト回線 未設定') : '回線を確認中…';
}
function bell() { const n = load(LSK.notices).filter(x => !x.read).length; $('bellN').style.display = n ? '' : 'none'; $('bellN').textContent = n; }
$('callSw').onclick = () => { const on = !cfg().callSwitch; if (on && balance() <= 0 && rates().autoStop) { toast('クレジットがありません。購入してからオンにしてください'); location.hash = '#/account/recharge'; return; } setCfg({ callSwitch: on }); header(); toast(on ? '発信をオンにしました' : '発信をオフにしました（すべての発信を止めます）'); if (LASTPATH === '/tasks/current') route(STATE); };
const SERVER = { calls: [], configured: null, health: null };
async function pollServer() {
  const key = localStorage.getItem(LSK.key); if (!key) return;
  try { const r = await fetch(API + '/calls', { headers: { 'X-Admin-Key': key } }); if (!r.ok) return; const j = await r.json(); SERVER.calls = j.calls || []; const n = SERVER.calls.filter(c => !c.done).length; $('conc').textContent = n; $('liveDot').classList.toggle('on', n > 0); } catch (e) { }
}
fetch(API + '/health').then(r => r.json()).then(j => { SERVER.health = j; header(); }).catch(() => { });
{ const m = location.hash.match(/[#&]k=([^&]+)/); if (m) { localStorage.setItem(LSK.key, decodeURIComponent(m[1])); history.replaceState(null, '', location.pathname + '#/dashBoard/home'); } }

// ===== 共通の部品 =====
const isNumCell = v => typeof v === 'number' || /^[\s¥+\-−]?[\d,.]+(%|分|秒|件)?(\s*\([\d.,%]+\))?$/.test(String(v ?? ''));
function table(cols, rows, opt = {}) {
  const right = cols.map((_, i) => rows.length && rows.every(r => { const c = (r._cells || r)[i]; return c == null || c === '-' || isNumCell(c); }) && i > 0);
  const lab = cols.map(c => esc(String(c).replace(/<[^>]*>/g, '').trim()));
  // スマホで見せる「見出し」と「大事な数字（最大3つ）」
  const ti = opt.ti ?? (lab[0] === 'ID' && cols.length > 1 ? 1 : 0);
  let ks = opt.keys || cols.map((_, i) => i).filter(i => i !== ti && right[i] && lab[i]).slice(0, 3);
  if (!ks.length) ks = cols.map((_, i) => i).filter(i => i !== ti && lab[i] && lab[i] !== 'ID').slice(0, 2);
  const cls = (i) => (i === ti ? 'ti ' : '') + (ks.includes(i) ? 'k ' : '') + (lab[i] ? '' : 'act');
  return `<div class="tw"><table class="t"><thead><tr>${cols.map((c, i) => `<th class="n ${right[i] ? 'r' : ''}">${c}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map(r => `<tr class="${r._cls || ''}">${(r._cells || r).map((v, i) => `<td data-label="${lab[i]}" class="${opt.wrap ? '' : 'n'} ${right[i] ? 'r' : ''} ${cls(i)}">${v ?? '-'}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${cols.length}" class="empty">データがありません</td></tr>`}</tbody></table></div>${opt.total != null ? `<div class="pager">${opt.total ? `1〜${Math.min(opt.total, opt.shown || opt.total)} 件を表示 ／ 全 ${n0(opt.total)} 件` : ''} <b>1</b></div>` : ''}`;
}
function tabs(names, cur, key) { return `<div class="tabs">${names.map((n, i) => `<a class="${i === cur ? 'on' : ''}" data-tab="${key}" data-i="${i}">${n}</a>`).join('')}</div>`; }
function bindTabs(key, fn) { document.querySelectorAll(`[data-tab="${key}"]`).forEach(a => a.onclick = () => fn(+a.dataset.i)); }
function modal(title, body, onOk, okText) {
  $('modal').innerHTML = `<div class="mh">${esc(title)}<span class="x" id="mx">✕</span></div><div class="mb">${body}</div><div class="mf"><button class="btn" id="mc">キャンセル</button>${onOk ? `<button class="btn pri" id="mo">${okText || '保存する'}</button>` : ''}</div>`;
  $('mask').classList.add('show'); const close = () => $('mask').classList.remove('show');
  $('mx').onclick = close; $('mc').onclick = close; $('mask').onclick = e => { if (e.target === $('mask')) close(); };
  if (onOk) $('mo').onclick = async () => { if ((await onOk()) !== false) close(); };
}
const ph = (title, desc, act) => `<div class="ph"><div><h1>${title}</h1>${desc ? `<p>${desc}</p>` : ''}</div>${act ? `<div class="act">${act}</div>` : ''}</div>`;
const scriptIndex = () => (window.SCENES ? SCENES.index : []);
const userOpts = sel => `<option value="">担当者を選ぶ</option>` + users().map(u => `<option ${sel === u.name ? 'selected' : ''}>${esc(u.name)}</option>`).join('');
function users() { const u = load(LSK.users, null); return u && u.length ? u : [{ id: 1001, name: cfg().owner || '伊藤', login: 'admin', role: '管理者', show: '表示', conc: cfg().concurrency, exp: 'はい', status: '正常', valid: '2027-12-31' }, { id: 1002, name: '01-伊藤', login: '01-ito', role: '担当者', show: '表示', conc: 0, exp: 'いいえ', status: '正常', valid: '2027-12-31' }, { id: 1003, name: '02-担当', login: '02-staff', role: '担当者', show: '表示', conc: 0, exp: 'いいえ', status: '正常', valid: '2027-12-31' }]; }
const seatsOf = () => users().filter(u => u.role !== '管理者');
function demoBar() { return cfg().sample ? `<div class="demo pc">いまは見本データ（架空）を混ぜて表示しています。画面の見え方を確かめるためのものです。<button class="btn sm" onclick="setCfg({sample:false});route()">見本データを外す</button></div>` : ''; }
const dateInp = (id, v) => `<input type="date" class="inp" id="${id}" value="${v}">`;

document.addEventListener('click', e => {
  if (!isMob()) return; const tr = e.target.closest('.t tbody tr'); if (!tr || e.target.closest('button,a,select,input,label,.act')) return;
  const tds = [...tr.children].filter(td => !td.classList.contains('act') && !td.classList.contains('empty')); if (!tds.length) return;
  const t = tr.querySelector('.ti'); const title = t ? t.textContent.trim() : '詳細';
  $('modal').innerHTML = `<div class="mh">${esc(title)}<span class="x" id="mx">✕</span></div><div class="mb">${tds.filter(td => td !== t && td.dataset.label).map(td => `<div class="srow"><span>${esc(td.dataset.label)}</span><b>${td.innerHTML}</b></div>`).join('')}</div><div class="mf"><button class="btn" id="mc">閉じる</button></div>`;
  $('mask').classList.add('show'); $('mx').onclick = $('mc').onclick = () => $('mask').classList.remove('show'); $('mask').onclick = ev => { if (ev.target === $('mask')) $('mask').classList.remove('show'); };
});

// ===== 各画面 =====
const PAGES = {}, TITLE = {}, GROUP = {};
MENU.forEach(m => (m.items || [m.solo]).forEach(([n, p]) => { TITLE[p] = n; GROUP[p] = m.g || 'データ'; }));

PAGES['/dashBoard/home'] = (st) => {
  const day = st.day || ymd(new Date()); const all = records(); const today = all.filter(r => inDay(r, day)); const a = agg(today);
  const prevDay = ymd(new Date(new Date(day).getTime() - 86400000)); const pa = agg(all.filter(r => inDay(r, prevDay)));
  const d14 = lastDays(14, day); const per14 = d14.map(d => agg(all.filter(r => inDay(r, d))));
  const rp = Object.entries(today.filter(r => r.rating).reduce((o, r) => (o[r.rating] = (o[r.rating] || 0) + 1, o), {})).sort((x, y) => x[0].localeCompare(y[0])).map(([k, n]) => [k, n, gColor(k)]);
  const from = st.from || ymd(new Date(Date.now() - 29 * 86400000)), to = st.to || ymd(new Date());
  const days = []; for (let d = new Date(from); d <= new Date(to) && days.length < 120; d.setDate(d.getDate() + 1)) days.push(ymd(d));
  const per = days.map(d => all.filter(r => inDay(r, d))); const ra = agg(per.flat());
  const m = st.m || 0;
  const S = [['接続率', '#06c755', rs => { const x = agg(rs); return [x.conn / Math.max(1, x.call) * 100, x.conn]; }], ['転送率', '#e98a06', rs => { const x = agg(rs); return [x.trans / Math.max(1, x.conn) * 100, x.trans]; }], ['見込み率（A〜C）', '#12a150', rs => { const x = agg(rs); return [x.intent / Math.max(1, x.conn) * 100, x.intent]; }], ['15秒以内に切られた', '#e5484d', rs => { const n = rs.filter(r => r.connected && r.sec < 15).length; return [n / Math.max(1, agg(rs).conn) * 100, n]; }]];
  const kpi = (t, ic, v, f, sp, col) => `<div class="stat"><div class="t">${ic}${t}</div><div class="v">${v}</div><div class="f">${f}</div>${sp ? spark(sp, col) : ''}</div>`;
  const c0 = cfg(); const SHORT = [['日別の発信', '/dashBoard/call', IP.call, '#06c755'], ['担当者別', '/dashBoard/seating', IP.user, '#2f80ed'], ['見込み度別', '/dashBoard/intent', IP.star, '#e98a06'], ['追いかけ', '/dashBoard/followUp', '<path d="M5 12h14M13 6l6 6-6 6"/>', '#14b8a6'], ['時間帯分析', '/dashBoard/dataAnalysis', IP.time, '#9b7bf0'], ['番号リスト', '/dashBoard/datacube', '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>', '#e5484d'], ['リアルタイム', '/operation', '<path d="M3 12h4l3-8 4 16 3-8h4"/>', '#0b8fd6'], ['発信ルール', '/tasks/setting', '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>', '#64748b']];
  const spHome = `<div class="sp"><div class="lprof"><div class="av">${esc((c0.owner || '伊').slice(0, 1))}</div><div><b>${esc(c0.owner || '伊藤')}</b><small>${esc(c0.company || 'AIコール')}・発信 ${c0.callSwitch ? 'ON' : 'OFF'}・残り <a href="#/account/recharge" style="color:#06c755;font-weight:700">${n0(balance())} クレジット</a></small>${c0.sample ? '<a class="tag o" href="#/account/settings" style="margin-top:6px;font-size:11px;line-height:20px">見本データを表示中 ›</a>' : ''}</div></div><div class="lgrid">${SHORT.map(([n, h, ic, col]) => `<a href="#${h}"><i style="background:${col}14;color:${col}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ic}</svg></i>${n}</a>`).join('')}</div></div>`;
  return spHome + demoBar() + `<div class="sp lsec" style="display:flex;align-items:center;justify-content:space-between"><span>${day === ymd(new Date()) ? '今日' : md(day)}の数字</span><input type="date" id="dDay2" value="${day}" style="border:0;background:#f2f3f5;border-radius:14px;height:28px;padding:0 10px;font-size:13px;color:#333"></div>` + '<div class="pc">' + ph('ダッシュボード', '今日の発信の結果と、この期間の流れ', `<label class="hint">表示する日</label>${dateInp('dDay', day)}`) + '</div>' +
  `<div class="grid g4">
    ${kpi('発信数', ICON(IP.call, '#06c755', '#e7f8ee'), `${n0(a.call)}<small>件</small>`, delta(a.call, pa.call), per14.map(x => x.call), '#06c755')}
    ${kpi('接続率', ICON(IP.link, '#0b8fd6', '#e6f4fc'), `${pct(a.conn, a.call)}`, `<span>接続 ${n0(a.conn)}件</span>`, per14.map(x => x.conn / Math.max(1, x.call)), '#0b8fd6')}
    ${kpi('見込み（A〜C）', ICON(IP.star, '#12a150', '#e8f7ee'), `${n0(a.intent)}<small>件</small>`, `<span>うちアポ ${a.appo}件・転送 ${a.trans}件</span>`, per14.map(x => x.intent), '#12a150')}
    ${kpi('利用額', ICON(IP.yen, '#e98a06', '#fff4e0'), yen(a.cost), `<span>通話 ${hmT(a.talk)}・課金 ${n0(a.bill)}分</span>`, per14.map(x => x.cost), '#e98a06')}
  </div>
  <div class="grid g2">
    <div class="card"><h3>発信と接続の推移<small>直近14日</small><span class="r lgd"><span><i style="background:#06c755"></i>発信</span><span><i style="background:#3b82f6"></i>接続</span></span></h3>${lineChart(d14.map(md), [{ name: '発信', color: '#06c755', data: per14.map(x => x.call), area: true }, { name: '接続', color: '#3b82f6', data: per14.map(x => x.conn), area: true }], { h: 230, w: 560 })}</div>
    <div class="card"><h3>見込み度の内訳<small>${md(day)}</small></h3><div class="donutwrap">${donut(rp, n0(rp.reduce((s, p) => s + p[1], 0)), '件')}${legend(rp)}</div></div>
  </div>
  <div class="card"><h3>期間の分析 <span class="r">${dateInp('dFrom', from)}<span class="hint">〜</span>${dateInp('dTo', to)}</span></h3>
    <div class="grid g4" style="margin-bottom:18px">${[['発信', n0(ra.call) + '件'], ['接続', n0(ra.conn) + '件'], ['接続率', pct(ra.conn, ra.call)], ['見込み（A〜C）', n0(ra.intent) + '件']].map(([k, v]) => `<div class="kg"><div class="t">${k}</div><div class="v">${v}</div></div>`).join('')}</div>
    ${tabs(['割合でくらべる', '件数でくらべる'], m, 'hm')}
    <div class="lgd" style="margin-bottom:8px">${S.map(s => `<span><i style="background:${s[1]}"></i>${s[0]}</span>`).join('')}</div>
    ${lineChart(days.map(md), S.map(s => ({ name: s[0], color: s[1], data: per.map(rs => s[2](rs)[m]) })), { pct: m === 0, h: 260, w: 1100 })}
  </div>
  <div class="grid g2">
    <div class="card"><h3>見込み度の推移<small>件数</small></h3><div class="lgd" style="margin-bottom:8px">${GRADES.filter(g => 'ABCDE'.includes(g[0])).map(g => `<span><i style="background:${g[2]}"></i>${g[0]}｜${g[1]}</span>`).join('')}</div>${lineChart(days.map(md), GRADES.filter(g => 'ABCDE'.includes(g[0])).map(g => ({ name: g[0] + '｜' + g[1], color: g[2], data: per.map(rs => rs.filter(r => gradeKey(r.rating) === g[0]).length), w: 1.8 })), { h: 240, w: 560 })}</div>
    <div class="card"><h3>利用額の推移<small>課金分 × ${cfg().perMin}円</small></h3>${barChart(days.map(md), per.map(rs => agg(rs).cost), '#2bd473', 262, '円', 560)}</div>
  </div>`;
};
PAGES['/dashBoard/home'].bind = (st) => { $('dDay').onchange = e => route({ ...st, day: e.target.value }); if ($('dDay2')) $('dDay2').onchange = e => route({ ...st, day: e.target.value }); $('dFrom').onchange = e => route({ ...st, from: e.target.value }); $('dTo').onchange = e => route({ ...st, to: e.target.value }); bindTabs('hm', i => route({ ...st, m: i })); };

PAGES['/dashBoard/call'] = (st) => {
  const end = st.day || ymd(new Date()); const all = records().filter(r => !st.user || r.seat === st.user);
  const rows = lastDays(14, end).reverse().map(d => { const a = agg(all.filter(r => inDay(r, d))); return [md(d) + '（' + '日月火水木金土'[new Date(d).getDay()] + '）', n0(a.call), n0(a.conn), pct(a.conn, a.call), Math.round(a.talk / 60) + '分', a.bill + '分', n0(a.silent), n0(a.intent), yen(a.cost)]; });
  return demoBar() + ph('日別の発信', '1日ごとの発信数・接続・見込み・利用額（直近14日）', `<select class="inp" id="fUser"><option value="">全員</option>${[...new Set(records().map(r => r.seat))].map(s => `<option ${st.user === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>${dateInp('fDay', end)}<button class="btn pc" id="exp">CSVで書き出す</button>`) +
    `<div class="card">${table(['日付', '発信', '接続', '接続率', '通話時間', '課金(分)', '5秒未満の通話', '見込み（A〜C）', '利用額'], rows)}</div>`;
};
PAGES['/dashBoard/call'].bind = (st) => { $('fUser').onchange = e => route({ ...st, user: e.target.value }); $('fDay').onchange = e => route({ ...st, day: e.target.value }); $('exp').onclick = () => tableCSV('日別の発信'); };

function seatRows(rs) {
  const by = {}; rs.forEach(r => (by[r.seat] = by[r.seat] || []).push(r));
  const mk = (name, arr) => { const a = agg(arr); return [esc(name), n0(a.call), `${n0(a.conn)} (${pct(a.conn, a.call)})`, `${a.trans} (${pct(a.trans, a.conn)})`, `${a.taken} (${pct(a.taken, a.trans)})`, `${a.appo} (${pct(a.appo, a.conn)})`, a.appo ? yen(a.cost / a.appo) : '-', a.sms, n0(a.opTalk), a.taken ? Math.round(a.opTalk / a.taken) : 0, n0(a.talk), `${a.intent} (${pct(a.intent, a.conn)})`, n0(a.bill)]; };
  const rows = Object.entries(by).sort((x, y) => y[1].length - x[1].length).map(([k, v]) => mk(k, v));
  if (rows.length > 1) rows.push({ _cls: 'sum', _cells: mk('合計', rs) });
  return rows;
}
PAGES['/dashBoard/seating'] = (st) => {
  const day = st.day || ymd(new Date()); const rs = records().filter(r => inDay(r, day));
  return demoBar() + ph('担当者別', 'AIと担当者ごとの成果（転送＝AIが担当者につないだ通話／引き継ぎ＝担当者が実際に話した通話）', `${dateInp('fDay', day)}<button class="btn pc" id="exp">CSVで書き出す</button>`) +
    `<div class="card">${table(['担当', '発信', '接続（率）', '転送（率）', '引き継ぎ（率）', 'アポ（率）', '1アポの費用', 'SMS', '担当者の通話(秒)', '平均の対応(秒)', '通話(秒)', '見込み（率）', '課金(分)'], seatRows(rs))}<p class="note">集計は約20秒遅れて反映されます。</p></div>`;
};
PAGES['/dashBoard/seating'].bind = (st) => { $('fDay').onchange = e => route({ ...st, day: e.target.value }); $('exp').onclick = () => tableCSV('担当者別'); };

PAGES['/dashBoard/intent'] = (st) => {
  const day = st.day || ymd(new Date()); const rs = records().filter(r => inDay(r, day)); const keys = GRADES.map(g => g[0] + '｜' + g[1]).filter(k => rs.some(r => r.rating === k));
  const by = {}; rs.forEach(r => (by[r.seat] = by[r.seat] || []).push(r));
  const rows = Object.entries(by).map(([k, v]) => { const c = agg(v).conn; return [esc(k), n0(v.length), n0(c)].concat(keys.map(x => { const n = v.filter(r => r.rating === x).length; return st.show ? `${n} (${pct(n, c)})` : n; })); });
  return demoBar() + ph('見込み度別', '担当ごとの見込み度の件数', `${dateInp('fDay', day)}<select class="inp" id="fShow"><option value="">件数だけ</option><option value="1" ${st.show ? 'selected' : ''}>割合も出す</option></select><button class="btn pc" id="exp">CSVで書き出す</button>`) +
    `<div class="card">${table(['担当', '発信', '接続'].concat(keys.map(k => `<span style="display:inline-flex;align-items:center;gap:6px"><i style="width:8px;height:8px;border-radius:2px;background:${gColor(k)}"></i>${esc(k)}</span>`)), rows)}</div>`;
};
PAGES['/dashBoard/intent'].bind = (st) => { $('fDay').onchange = e => route({ ...st, day: e.target.value }); $('fShow').onchange = e => route({ ...st, show: e.target.value }); $('exp').onclick = () => tableCSV('見込み度別'); };

PAGES['/dashBoard/followUp'] = () => {
  const fol = load(LSK.follow, {}); const rs = records().filter(r => isFollow(r.rating)); const seats = seatsOf();
  const by = {}; seats.forEach(u => by[u.name] = []); rs.forEach((r, i) => { const s = r.seat.startsWith('AI') || !by[r.seat] ? (seats[i % Math.max(1, seats.length)] || {}).name : r.seat; (by[s] = by[s] || []).push(r); });
  const rows = Object.entries(by).map(([k, v]) => { const st = v.map(r => fol[r.id] || ''); return [`<b>${esc(k)}</b>`, '<span class="tag g"><i style="background:#12a150"></i>オンライン</span>', n0(st.filter(x => !x).length), st.filter(x => x === '成功').length, st.filter(x => x === '後で').length, st.filter(x => x === '見送り').length, `<a class="btn link" href="#/tasks/record">追いかける</a>`]; });
  const tot = rs.length, done = rs.filter(r => fol[r.id]).length;
  return demoBar() + ph('追いかけ状況', '見込み度 A〜D の通話を、担当者が追いかけた状況', `<button class="btn" onclick="toast('追いかけ待ちを担当者に均等に割り振りました')">均等に割り振る</button>`) +
    `<div class="grid g3"><div class="stat"><div class="t">${ICON(IP.star, '#06c755', '#e7f8ee')}追いかけ対象</div><div class="v">${n0(tot)}<small>件</small></div></div><div class="stat"><div class="t">${ICON(IP.user, '#12a150', '#e8f7ee')}対応済み</div><div class="v">${n0(done)}<small>件</small></div><div class="f">${pct(done, tot)}</div></div><div class="stat"><div class="t">${ICON(IP.time, '#e98a06', '#fff4e0')}追いかけ待ち</div><div class="v">${n0(tot - done)}<small>件</small></div></div></div>
    <div class="card">${table(['担当者', '状態', '追いかけ待ち', '成功', '後で', '見送り', ''], rows)}<p class="note">通話履歴の「追いかけ」で状況を変えると、ここに反映されます。</p></div>`;
};

PAGES['/dashBoard/dataAnalysis'] = (st) => {
  const mode = st.m || 0; const day = st.day || ymd(new Date()); const all = records();
  let groups;
  if (mode === 0) groups = lastDays(14, day).map(d => [md(d), all.filter(r => inDay(r, d))]);
  else if (mode === 1) groups = Array.from({ length: 24 }, (_, h) => [h + '時', all.filter(r => inDay(r, day) && r.date.getHours() === h)]).filter(g => g[1].length);
  else { const ms = [...new Set(all.map(r => ymd(r.date).slice(0, 7)))].sort(); groups = ms.map(mn => [mn.replace('-', '年') + '月', all.filter(r => ymd(r.date).startsWith(mn))]); }
  const rows = groups.map(([k, rs]) => { const a = agg(rs); const seats = new Set(rs.map(r => r.seat)).size;
    return [k, seats, n0(a.call), n0(a.conn), pct(a.conn, a.call), a.trans, pct(a.trans, a.conn), a.fail, a.taken, pct(a.taken, a.trans), a.appo, pct(a.appo, a.conn), n0(a.opTalk), n0(a.talk), n0(a.bill), a.appo ? yen(a.cost / a.appo) : '-', a.intent ? yen(a.cost / a.intent) : '-', `${a.intent} (${pct(a.intent, a.conn)})`]; });
  return demoBar() + ph('時間帯・月別分析', 'つながりやすい時間・日・月を見つける', `${dateInp('fDay', day)}<button class="btn pc" id="exp">CSVで書き出す</button>`) +
    `<div class="card">${tabs(['日別', '時間帯別', '月別'], mode, 'da')}<div class="lgd" style="margin-bottom:6px"><span><i style="background:#2bd473"></i>発信</span><span><i style="background:#3b82f6"></i>接続率</span></div>
    ${barChart(groups.map(g => g[0]), groups.map(g => g[1].length), '#2bd473', 220, '件', 1100)}</div>
    <div class="card">${table([['日付', '時間帯', '月'][mode], '稼働', '発信', '接続', '接続率', '転送', '転送率', '転送の取りこぼし', '引き継ぎ', '引き継ぎ率', 'アポ', 'アポ率', '担当者の通話(秒)', '通話(秒)', '課金(分)', '1アポの費用', '1見込みの費用', '見込み（率）'], rows)}</div>`;
};
PAGES['/dashBoard/dataAnalysis'].bind = (st) => { bindTabs('da', i => route({ ...st, m: i })); $('fDay').onchange = e => route({ ...st, day: e.target.value }); $('exp').onclick = () => tableCSV('時間帯・月別分析'); };

function lineName() { const h = SERVER.health; return h && h.configured ? 'テスト回線（Twilio）' : 'テスト回線（未設定）'; }
PAGES['/dashBoard/segmentStat'] = (st) => {
  const day = st.day || ymd(new Date()); const rs = records().filter(r => inDay(r, day));
  const seg = f => agg(rs.filter(f)); const fx = seg(r => !isMobile(r.tel)), mb = seg(r => isMobile(r.tel));
  const card = (t, a, col, bg) => `<div class="stat"><div class="t">${ICON(IP.call, col, bg)}${t}</div><div class="v">${n0(a.call)}<small>件</small></div><div class="f"><span>接続率 ${pct(a.conn, a.call)}</span><span>課金 ${n0(a.bill)}分</span><span>${yen(a.cost)}</span></div></div>`;
  return demoBar() + ph('番号の種類別', '固定電話と携帯（070・080・090）で分けた通話と費用', `${dateInp('fDay', day)}<button class="btn pc" id="exp">CSVで書き出す</button>`) +
    `<div class="grid g2">${card('固定電話・その他', fx, '#06c755', '#e7f8ee')}${card('携帯（070・080・090）', mb, '#e98a06', '#fff4e0')}</div>
    <div class="card">${table(['回線', '番号の種類', '発信', '通話時間', '課金時間', '費用'], [[esc(lineName()), '固定電話・その他', n0(fx.call), Math.round(fx.talk / 60) + '分', fx.bill + '分', yen(fx.cost)], [esc(lineName()), '携帯（070・080・090）', n0(mb.call), Math.round(mb.talk / 60) + '分', mb.bill + '分', yen(mb.cost)]])}<p class="note">このブラウザに残る記録は、最新200件までです。</p></div>`;
};
PAGES['/dashBoard/segmentStat'].bind = (st) => { $('fDay').onchange = e => route({ ...st, day: e.target.value }); $('exp').onclick = () => tableCSV('番号の種類別'); };

function parseCSV(text) {
  // 1行＝1件。電話番号らしい列（数字9桁以上）を探し、ない行（見出し行など）は飛ばす
  return text.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => l.split(/,|\t/).map(x => x.trim().replace(/^"|"$/g, '')))
    .map(c => { const ti = c.findIndex(x => /^\+?[\d\-() ]+$/.test(x) && x.replace(/\D/g, '').length >= 9); if (ti < 0) return null; const rest = c.filter((_, i) => i !== ti); return { company: rest[0] || '', tel: c[ti], person: rest[1] || '' }; }).filter(Boolean);
}
PAGES['/dashBoard/datacube'] = () => {
  const sets = load(LSK.sets);
  const rows = sets.map((s, i) => [`<b>${esc(s.name)}</b>`, n0(s.rows.length), n0(s.rows.filter(r => isMobile(r.tel)).length), esc(s.at), `<button class="btn link" data-mk="${i}">タスクにする</button><button class="btn link" data-dl="${i}">書き出す</button><button class="btn link dng" data-del="${i}">削除</button>`]);
  return ph('番号リスト', '発信先の番号をまとめたリスト。CSVを入れて、タスクにすると順番に発信します', `<button class="btn" id="sm">見本のリストを作る</button><label class="btn pri">CSVを読み込む<input type="file" id="up" accept=".csv,.txt,.tsv" hidden></label>`) +
    `<div class="card">${table(['名前', '件数', 'うち携帯', '読み込んだ日時', ''], rows)}<p class="note">CSVは「会社名,電話番号,担当者名」の並び（見出し行はあってもなくてもOK）。発信禁止リストの番号は、タスクにするときに自動で外します。</p></div>`;
};
PAGES['/dashBoard/datacube'].bind = () => {
  const addSet = (name, rows) => { const sets = load(LSK.sets); sets.unshift({ id: 3000 + sets.length + 1, name, rows, at: ymdhm(new Date()) }); save(LSK.sets, sets); route(); toast(rows.length + '件のリストを追加しました'); };
  $('up').onchange = async e => { const f = e.target.files[0]; if (!f) return; const rows = parseCSV(await f.text()); if (!rows.length) return toast('電話番号が見つかりませんでした'); addSet(f.name.replace(/\.\w+$/, ''), rows); };
  $('sm').onclick = () => addSet('見本リスト_' + md(ymd(new Date())), [['見本商事株式会社', '03-0000-0001', '営業部'], ['株式会社サンプル物流', '06-0000-0002', '佐藤'], ['テスト工業株式会社', '052-000-0003', '鈴木'], ['見本不動産株式会社', '092-000-0004', ''], ['サンプル整骨院', '090-0000-0005', '院長']].map(([company, tel, person]) => ({ company, tel, person })));
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { if (!confirm('このリストを削除しますか？')) return; const s = load(LSK.sets); s.splice(+b.dataset.del, 1); save(LSK.sets, s); route(); });
  document.querySelectorAll('[data-dl]').forEach(b => b.onclick = () => { const s = load(LSK.sets)[+b.dataset.dl]; exportCSV(s.name, ['会社名', '電話番号', '担当者名'], s.rows.map(r => [r.company, r.tel, r.person])); });
  document.querySelectorAll('[data-mk]').forEach(b => b.onclick = () => taskForm(+b.dataset.mk));
};

PAGES['/operation'] = () => {
  const day = ymd(new Date()); const rs = records().filter(r => inDay(r, day)); const a = agg(rs); const seats = seatsOf();
  const K = [['接続率', pct(a.conn, a.call), `${n0(a.conn)} / ${n0(a.call)}`], ['転送率', pct(a.trans, a.conn), `${a.trans} / ${n0(a.conn)}`], ['転送の取りこぼし', pct(a.fail, a.trans), `${a.fail} / ${a.trans}`], ['見込み率（A〜C）', pct(a.intent, a.conn), `${a.intent} / ${n0(a.conn)}`], ['アポ率', pct(a.appo, a.conn), `${a.appo} / ${n0(a.conn)}`], ['1見込みの費用', a.intent ? yen(a.cost / a.intent) : '-', `${yen(a.cost)} / ${a.intent}`], ['1転送の費用', a.trans ? yen(a.cost / a.trans) : '-', `${yen(a.cost)} / ${a.trans}`], ['いま通話中', SERVER.calls.filter(c => !c.done).length, '本物の電話（テスト回線）']];
  const dist = [0, 0, 0, 0, 0]; rs.filter(r => r.connected).forEach(r => dist[r.sec < 10 ? 0 : r.sec < 30 ? 1 : r.sec < 60 ? 2 : r.sec < 180 ? 3 : 4]++);
  return demoBar() + ph('リアルタイム', '今日の数字と、担当者の状況', `<button class="btn" onclick="route()">更新</button>`) +
    `<div class="card"><h3>今日の数字</h3><div class="kgrid">${K.map(([t, v, f]) => `<div class="kg"><div class="t">${t}</div><div class="v num">${v}</div><div class="f num">${f}</div></div>`).join('')}</div></div>
    <div class="card"><h3>担当者 <small>${seats.length}人・全員待機中</small><span class="r"><label class="hint">同時に発信する数</label><input class="inp" style="width:70px;min-width:0" value="${cfg().concurrency}" id="conc2"><button class="btn sm" id="cOk">変更</button></span></h3>
    <div class="seat">${seats.map(u => { const v = rs.filter(r => r.seat === u.name); const tr = v.filter(r => r.transfer).length; return `<div><div class="h"><div class="who"><div class="av">${esc(u.name.replace(/^\d+-/, '').slice(0, 1))}</div><div><b>${esc(u.name)}</b><small>待機 ${Math.floor(Math.random() * 20 + 3)}分</small></div></div><span class="s">待機中</span></div><div class="nums"><div><b>${v.length}</b>対応</div><div><b>${tr}</b>転送</div><div><b>${pct(v.filter(r => r.transfer && r.sec >= 20).length, tr, 0)}</b>引き継ぎ</div></div></div>`; }).join('')}</div></div>
    <div class="card"><h3>通話の長さ<small>接続 ${n0(a.conn)}件</small></h3>${barChart(['10秒未満', '10〜30秒', '30〜60秒', '1〜3分', '3分以上'], dist, '#3b82f6', 210, '件', 1100)}</div>`;
};
PAGES['/operation'].bind = () => { $('cOk').onclick = () => { setCfg({ concurrency: Math.max(1, +$('conc2').value || 1) }); toast('同時に発信する数を変更しました'); }; };

// ----- 発信タスク -----
const tasks = () => load(LSK.tasks);
function taskStats(t) {
  const list = load(LSK.list); const rows = list.map((r, i) => ({ r, i })).filter(x => x.r.taskId === t.id);
  const called = rows.filter(x => x.r.result); const conn = called.filter(x => x.r.result !== '不通');
  const ratings = {}; called.forEach(x => { const k = ratingOf(x.r.result); if (k) ratings[k] = (ratings[k] || 0) + 1; });
  return { rows, total: rows.length, called: called.length, conn: conn.length, left: rows.length - called.length, sms: called.filter(x => x.r.result === 'SMS送付OK').length, ratings, trans: called.filter(x => isTransfer(ratingOf(x.r.result))).length };
}
function taskForm(setIdx, editId) {
  const sets = load(LSK.sets); const t = editId ? tasks().find(x => x.id === editId) : null;
  modal(t ? 'タスクを編集' : 'タスクを作る', `<div class="fi"><label class="req">タスク名</label><input class="inp" id="tName" value="${esc(t ? t.name : (setIdx != null && sets[setIdx] ? sets[setIdx].name : 'タスク') + '_' + ymd(new Date()).replace(/-/g, '').slice(4))}"></div>
  <div class="fi"><label class="req">トークスクリプト</label><select class="inp" id="tScr">${scriptIndex().map(s => `<option value="${esc(s.file)}" ${t && t.script === s.file ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>
  <div class="fi"><label>回線</label><select class="inp" id="tLine"><option>${esc(lineName())}</option></select></div>
  ${t ? '' : `<div class="fi"><label class="req">番号リスト</label><select class="inp" id="tSet">${sets.map((s, i) => `<option value="${i}" ${i === setIdx ? 'selected' : ''}>${esc(s.name)}（${s.rows.length}件）</option>`).join('') || '<option value="">先に「番号リスト」で読み込んでください</option>'}</select></div>`}
  <div class="fi"><label>かけ方</label><select class="inp" id="tScen"><option value="reception">受付から（担当者につないでもらう）</option><option value="direct">担当者に直接</option></select></div>
  <div class="fi"><label>転送のしかた</label><select class="inp" id="tMode"><option>空いている担当者に転送</option><option>決まった担当者に転送</option><option>転送しない</option></select></div>
  <div class="fi"><label>責任者</label><select class="inp" id="tOwner">${users().map(u => `<option ${t && t.owner === u.name ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></div>
  <p class="hint">発信する曜日・時間は「発信ルール」に従います。発信禁止リストの番号は入れません。</p>`, () => {
    const name = $('tName').value.trim(); if (!name) { toast('タスク名を入れてください'); return false; }
    const all = tasks();
    if (t) { Object.assign(t, { name, script: $('tScr').value, owner: $('tOwner').value, mode: $('tMode').value, scen: $('tScen').value }); save(LSK.tasks, all.map(x => x.id === t.id ? t : x)); route(); return; }
    const s = sets[+$('tSet').value]; if (!s) { toast('番号リストを選んでください'); return false; }
    const dnc = new Set(load(LSK.dnc).map(d => String(d.tel).replace(/\D/g, '')));
    const id = 2000000 + Math.floor(Math.random() * 9e5); const scen = $('tScen').value;
    const add = s.rows.filter(r => !dnc.has(String(r.tel).replace(/\D/g, ''))).map(r => ({ company: r.company, tel: r.tel, person: r.person || '', scen: isMobile(r.tel) ? 'mobile' : scen, taskId: id }));
    save(LSK.list, load(LSK.list).concat(add));
    all.unshift({ id, name, script: $('tScr').value, line: lineName(), owner: $('tOwner').value, mode: $('tMode').value, scen, status: '実行中', start: ymdhm(new Date()), end: '' });
    save(LSK.tasks, all); localStorage.setItem('aicall-con-curtask', id); location.hash = '#/tasks/current'; route(); toast(`タスクを作りました（${add.length}件・発信禁止で除外 ${s.rows.length - add.length}件）`);
  }, '作成する');
}
const curTask = () => { const list = tasks().filter(t => t.status !== '終了'); return list.find(t => String(t.id) === String(localStorage.getItem('aicall-con-curtask'))) || list[0]; };
function spTasks(list, cur) {
  return `<div class="sp">${list.map(t => { const s = taskStats(t); const run = t.status === '実行中'; return `<div class="lrow" data-t="${t.id}" style="${cur && t.id === cur.id ? 'background:#f1fbf5' : ''}"><div class="av" style="background:${run ? '#06c755' : '#e98a06'}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${IP.call}</svg></div><div class="bd"><div class="nm">${esc(t.name)}</div><div class="ds">発信 ${s.called}/${s.total}・接続 ${s.conn}・転送 ${s.trans}</div></div><div class="rt"><small>${esc(t.start.slice(5).replace('-', '/'))}</small><span class="tag ${run ? 'g' : 'o'}" style="font-size:10.5px;line-height:18px;padding:0 7px">${t.status}</span></div></div>`; }).join('')}<button class="lbtn" id="tAdd2">＋ タスクを作る</button>${list.length ? '<div class="lsec" style="border-top:8px solid #f4f5f7">選んでいるタスク</div>' : ''}</div>`;
}
PAGES['/tasks/current'] = (st) => {
  const list = tasks().filter(t => t.status !== '終了'); const cur = curTask();
  const left = `<div class="tlist"><button class="btn pri" id="tAdd">＋ タスクを作る</button>${list.map(t => { const s = taskStats(t); return `<div class="tcard ${cur && t.id === cur.id ? 'on' : ''}" data-t="${t.id}"><span class="tag ${t.status === '実行中' ? 'g' : 'o'}"><i style="background:${t.status === '実行中' ? '#12a150' : '#e98a06'}"></i>${t.status}</span><div class="nm">${esc(t.name)}</div><div class="tm">${esc(t.start)} から</div><div class="bar"><i style="width:${s.total ? s.called / s.total * 100 : 0}%"></i></div></div>`; }).join('')}</div>`;
  if (!cur) return spTasks(list, cur) + ph('実行中のタスク', '番号リストに順番に発信している作業') + `<div class="taskwrap">${left}<div class="card">${table(['タスク'], [])}<p class="note">「番号リスト」でCSVを読み込み、「タスクにする」を押すと、ここに並びます。</p></div></div>`;
  const s = taskStats(cur); const sc = scriptIndex().find(x => x.file === cur.script); const m = st.m || 0; const sw = cfg().callSwitch; const next = s.rows.find(x => !x.r.result);
  const head = `<div class="thead"><div><small>タスク　#${cur.id}</small><b>${esc(cur.name)}</b></div><div><small>状態</small><b>${cur.status}</b></div><div><small>責任者</small><b>${esc(cur.owner)}</b></div><div><small>トークスクリプト</small><b>${esc(sc ? sc.name : '-')}</b></div><div><small>回線</small><b>${esc(cur.line)}</b></div><div><small>開始</small><b>${esc(cur.start)}</b></div></div>`;
  const bar = `<div class="tbar">${tabs(['概要', '発信した相手', 'すべての番号', '発信前のチェック', '時間帯'], m, 'tk')}<span style="flex:1"></span><button class="btn" id="tEdit">編集</button>${cur.status === '実行中' ? '<button class="btn warn" id="tPause">一時停止</button>' : '<button class="btn pri" id="tRun">再開</button>'}<button class="btn dng" id="tEnd">終了</button><button class="btn" onclick="route()">更新</button></div>`;
  const nextBox = `<div class="nextcall"><div class="ic">${SVG(IP.call).replace('<svg', '<svg width="20" height="20"')}</div><div class="who"><small>次の発信先</small><b>${next ? esc(next.r.company) + '　' + esc(next.r.tel) : 'すべて発信しました'}</b></div><div class="act">${next ? `<button class="btn pri" id="dial" ${!sw || cur.status !== '実行中' ? 'disabled' : ''}>${!cur.script || cur.script === 'aicall-standard.json' ? '電話ごっこで発信' : 'テスト通話で発信'}</button><button class="btn" id="dialC" ${!sw || cur.status !== '実行中' ? 'disabled' : ''}>発信コンソールで</button>` : ''}${!sw ? '<span class="tag r">発信がオフです</span>' : ''}${cur.status !== '実行中' ? '<span class="tag o">一時停止中</span>' : ''}</div></div>`;
  let body = '';
  if (m === 0) {
    const tr = Object.entries(s.ratings).sort((a, b) => a[0].localeCompare(b[0])).map(([k, n]) => [k, n, gColor(k)]);
    body = `<div class="grid g3"><div class="card" style="display:flex;align-items:center;gap:18px">${ring(s.called ? s.conn / s.called : 0, '#0b8fd6', '接続率')}<div><div class="hint">接続</div><div style="font-size:24px;font-weight:700">${s.conn}<small class="hint"> / ${s.called}件</small></div></div></div>
    <div class="card"><div class="hint">発信の進み具合</div><div style="font-size:34px;font-weight:700;margin:6px 0 10px">${s.total ? Math.round(s.called / s.total * 100) : 0}%</div><div class="bar"><i style="width:${s.total ? s.called / s.total * 100 : 0}%"></i></div><div class="hint" style="margin-top:10px">発信 ${s.called}件 ／ 残り ${s.left}件 ／ 全 ${s.total}件</div></div>
    <div class="card"><div class="hint">送ったSMS</div><div style="font-size:34px;font-weight:700;margin:6px 0">${s.sms}<small class="hint"> 件</small></div><div class="hint">担当者への転送 ${s.trans}件</div></div></div>
    <div class="card"><h3>見込み度の内訳</h3><div class="donutwrap">${donut(tr, s.conn, '接続')}${legend(tr)}</div></div>`;
  } else if (m === 1 || m === 2) {
    body = `<div class="card">${table(['電話', '会社名', '見込み度', '状況', '取れた情報', '発信日時', ''], s.rows.filter(x => m === 1 ? x.r.result : true).map(x => [esc(x.r.tel), esc(x.r.company), x.r.result ? gradeTag(ratingOf(x.r.result)) : '-', x.r.result ? (x.r.result === '不通' ? '<span class="tag">つながらず</span>' : '<span class="tag c">通話済み</span>') : '<span class="tag">未発信</span>', esc(x.r.info || ''), esc(x.r.at || ''), '']), { total: m === 1 ? s.called : s.total })}</div>`;
  } else if (m === 3) {
    body = `<div class="card"><div class="kgrid"><div class="kg"><div class="t">読み込んだ件数</div><div class="v">${s.total}</div></div><div class="kg"><div class="t">発信禁止リスト</div><div class="v">${load(LSK.dnc).length}</div><div class="f">この番号は自動で外す</div></div><div class="kg"><div class="t">携帯（SMSの流れ）</div><div class="v">${s.rows.filter(x => isMobile(x.r.tel)).length}</div></div><div class="kg"><div class="t">発信待ち</div><div class="v">${s.left}</div></div></div></div>`;
  } else {
    const hrs = Array.from({ length: 10 }, (_, i) => i + 9); body = `<div class="card"><h3>時間帯ごとの発信（このタスク）</h3>${barChart(hrs.map(h => h + '時'), hrs.map(h => s.rows.filter(x => x.r.at && +String(x.r.at).split(' ')[1]?.split(':')[0] === h).length), '#2bd473', 210, '件', 860)}</div>`;
  }
  return spTasks(list, cur) + ph('実行中のタスク', '番号リストに順番に発信している作業') + `<div class="taskwrap">${left}<div>${head}${nextBox}${bar}${body}</div></div>`;
};
PAGES['/tasks/current'].bind = (st) => {
  $('tAdd').onclick = () => { if (!load(LSK.sets).length) { location.hash = '#/dashBoard/datacube'; toast('先に番号リストを作ってください'); return; } taskForm(0); };
  if ($('tAdd2')) $('tAdd2').onclick = () => $('tAdd').onclick();
  document.querySelectorAll('[data-t]').forEach(c => c.onclick = () => { localStorage.setItem('aicall-con-curtask', c.dataset.t); route(); });
  bindTabs('tk', i => route({ ...st, m: i }));
  const cur = curTask(); if (!cur) return;
  const upd = p => { save(LSK.tasks, tasks().map(t => t.id === cur.id ? Object.assign(t, p) : t)); route(st); };
  $('tEdit').onclick = () => taskForm(null, cur.id);
  if ($('tPause')) $('tPause').onclick = () => upd({ status: '一時停止中' });
  if ($('tRun')) $('tRun').onclick = () => upd({ status: '実行中' });
  $('tEnd').onclick = () => { if (confirm('このタスクを終了しますか？（タスク履歴に移ります）')) upd({ status: '終了', end: ymdhm(new Date()) }); };
  const next = taskStats(cur).rows.find(x => !x.r.result);
  if ($('dial')) $('dial').onclick = () => {
    if (!cur.script || cur.script === 'aicall-standard.json') { location.href = './?row=' + next.i; return; }
    sessionStorage.setItem('aicall-con-dial', JSON.stringify({ file: cur.script, row: next.i, task: cur.name }));
    location.hash = '#/designer/' + encodeURIComponent(cur.script);
  };
  if ($('dialC')) $('dialC').onclick = () => { location.href = './bridge.html'; };
};
PAGES['/tasks/history'] = () => {
  const rows = tasks().map(t => { const s = taskStats(t); const sc = scriptIndex().find(x => x.file === t.script);
    return [t.id, `<b>${esc(t.name)}</b>`, esc(sc ? sc.name : '-'), `<span class="tag ${t.status === '実行中' ? 'g' : t.status === '終了' ? '' : 'o'}">${t.status}</span>`, s.total, s.called, s.conn, s.trans, s.sms, pct(s.conn, s.called, 0), pct(s.trans, s.conn, 0), (s.total ? Math.round(s.called / s.total * 100) : 0) + '%', esc(t.start), esc(t.end || '-'), esc(t.owner), `<button class="btn link" data-re="${t.id}">もう一度かける</button><button class="btn link dng" data-rm="${t.id}">削除</button>`]; });
  return ph('タスク履歴', 'これまでのタスクと結果', `<button class="btn pc" onclick="tableCSV('タスク履歴')">CSVで書き出す</button>`) +
    `<div class="card">${table(['ID', 'タスク名', 'スクリプト', '状態', '件数', '発信', '接続', '転送', 'SMS', '接続率', '転送率', '進み具合', '開始', '終了', '責任者', ''], rows, { total: rows.length })}<p class="note">「もう一度かける」は、つながらなかった・かけ直しの相手だけを発信待ちに戻します。</p></div>`;
};
PAGES['/tasks/history'].bind = () => {
  document.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { if (!confirm('タスクを削除しますか？（番号と結果は架電リストに残ります）')) return; const id = +b.dataset.rm; save(LSK.tasks, tasks().filter(t => t.id !== id)); route(); });
  document.querySelectorAll('[data-re]').forEach(b => b.onclick = () => { const id = +b.dataset.re; const list = load(LSK.list); let n = 0; list.forEach(r => { if (r.taskId === id && (/不通|不在|折り返し|聞き取れず|途中/.test(r.result || '') || /^[DGHZ]｜/.test(r.result || ''))) { r.result = ''; n++; } }); save(LSK.list, list); save(LSK.tasks, tasks().map(t => t.id === id ? Object.assign(t, { status: '実行中', end: '' }) : t)); toast(`${n}件をもう一度かけるようにしました`); route(); });
};
PAGES['/tasks/record'] = (st) => {
  const m = st.m || 0; const fol = load(LSK.follow, {}); let rs = records();
  if (st.tel) rs = rs.filter(r => String(r.tel).includes(st.tel) || r.company.includes(st.tel));
  if (st.rating) rs = rs.filter(r => r.rating === st.rating);
  if (st.conn === '1') rs = rs.filter(r => r.connected); if (st.conn === '0') rs = rs.filter(r => !r.connected);
  if (m === 1) rs = rs.filter(r => fol[r.id]);
  const shown = rs.slice(0, 50);
  const rows = shown.map(r => [`<b>${esc(r.company)}</b><div class="hint">${esc(r.tel || '-')}</div>`, gradeTag(r.rating), esc(r.task || '-'), r.sec + '秒', r.connected ? '<span class="tag c">通話済み</span>' : '<span class="tag">つながらず</span>', ymdhm(r.date), fol[r.id] ? `<span class="tag g">${esc(fol[r.id])}</span>` : '<span class="hint">未対応</span>', esc(r.seat), `<button class="btn link" data-det="${esc(r.id)}">詳細</button><select class="inp" style="min-width:0;height:28px;padding:0 26px 0 8px;font-size:12px;background-position:right 7px center" data-fol="${esc(r.id)}"><option value="">追いかけ</option><option>成功</option><option>後で</option><option>見送り</option></select>`]);
  const hhmm = d => inDay({ date: d }, ymd(new Date())) ? d.getHours() + ':' + pad2(d.getMinutes()) : md(ymd(d));
  const spList = `<div class="sp"><div class="lsearch"><input id="spQ" placeholder="会社名・電話番号で検索" value="${esc(st.tel || '')}"></div><div class="lchips"><a data-gk="" class="${!st.rating ? 'on' : ''}">すべて</a>${GRADES.map(g => `<a data-gk="${esc(g[0] + '｜' + g[1])}" class="${st.rating === g[0] + '｜' + g[1] ? 'on' : ''}">${g[0]} ${g[1]}</a>`).join('')}</div>
    ${shown.map(r => { const k = gradeKey(r.rating); return `<div class="lrow" data-det="${esc(r.id)}"><div class="av" style="background:${r.rating ? gColor(r.rating) : '#c4c8cf'}">${k || '–'}</div><div class="bd"><div class="nm">${esc(r.company)}</div><div class="ds">${r.rating ? esc(r.rating.split('｜')[1]) : 'つながらず'}・${esc(r.task || r.seat)}・${r.sec}秒</div></div><div class="rt"><small>${hhmm(r.date)}</small>${fol[r.id] ? `<span class="tag g" style="font-size:10.5px;line-height:18px;padding:0 7px">${esc(fol[r.id])}</span>` : isFollow(r.rating) ? '<span class="badge">!</span>' : ''}</div></div>`; }).join('') || '<p class="hint" style="text-align:center;padding:40px 0">通話がありません</p>'}</div>`;
  return spList + demoBar() + '<div class="pc">' + ph('通話履歴', 'すべての通話の結果。見込み度で絞り込んで、追いかけの状況を付けられます', `<button class="btn" onclick="toast('点検しました：転送の取りこぼし・短すぎる通話は見つかりませんでした')">自動点検</button><button class="btn" onclick="tableCSV('通話履歴')">CSVで書き出す</button>`) + '</div>' +
    `<div class="card pc">${tabs(['すべて', '追いかけ中'], m, 'rc')}<div class="filters"><input class="inp" id="fTel" value="${esc(st.tel || '')}" placeholder="会社名・電話番号で探す" style="min-width:240px"><select class="inp" id="fRat"><option value="">見込み度：すべて</option>${GRADES.map(g => g[0] + '｜' + g[1]).map(k => `<option ${st.rating === k ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select><select class="inp" id="fConn"><option value="">状況：すべて</option><option value="1" ${st.conn === '1' ? 'selected' : ''}>通話済み</option><option value="0" ${st.conn === '0' ? 'selected' : ''}>つながらず</option></select><button class="btn pri" id="fGo">絞り込む</button><button class="btn" id="fRs">クリア</button></div>
    ${table(['相手', '見込み度', 'タスク', '通話', '状況', '日時', '追いかけ', '担当', ''], rows, { total: rs.length, shown: shown.length })}</div>`;
};
PAGES['/tasks/record'].bind = (st) => {
  bindTabs('rc', i => route({ ...st, m: i }));
  $('fGo').onclick = () => route({ ...st, tel: $('fTel').value.trim(), rating: $('fRat').value, conn: $('fConn').value });
  $('fTel').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) $('fGo').onclick(); };
  $('fRs').onclick = () => route({});
  const all = records();
  if ($('spQ')) $('spQ').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) route({ ...st, tel: $('spQ').value.trim() }); };
  document.querySelectorAll('[data-gk]').forEach(a => a.onclick = () => route({ ...st, rating: a.dataset.gk }));
  document.querySelectorAll('[data-det]').forEach(b => b.onclick = () => { const r = all.find(x => x.id === b.dataset.det); modal(r.company, `<div class="srow"><span>相手</span><b>${esc(r.company)}　${esc(r.tel)}</b></div><div class="srow"><span>結果</span><b>${esc(r.result)}</b></div><div class="srow"><span>見込み度</span><b>${gradeTag(r.rating)}</b></div><div class="srow"><span>通話時間</span><b>${r.sec}秒（課金 ${billMin(r)}分）</b></div><div class="srow"><span>取れた情報</span><b>${esc(r.info || 'なし')}</b></div><div class="srow"><span>担当</span><b>${esc(r.seat)}</b></div>${r.sample ? '<p class="hint">見本データ（架空）です</p>' : ''}<div style="display:flex;gap:6px;margin-top:14px">${['成功', '後で', '見送り'].map(v => `<button class="btn" style="flex:1" data-fset="${v}">${v}</button>`).join('')}</div>`);
    document.querySelectorAll('[data-fset]').forEach(x => x.onclick = () => { const f = load(LSK.follow, {}); f[r.id] = x.dataset.fset; save(LSK.follow, f); $('mask').classList.remove('show'); toast('追いかけを「' + x.dataset.fset + '」にしました'); route(st); }); });
  document.querySelectorAll('[data-fol]').forEach(s => s.onchange = () => { const f = load(LSK.follow, {}); f[s.dataset.fol] = s.value; save(LSK.follow, f); toast('追いかけを「' + s.value + '」にしました'); route(st); });
};
PAGES['/tasks/setting'] = (st) => {
  const m = st.m || 0; const c = cfg(); const W = ['月', '火', '水', '木', '金', '土', '日'];
  let body;
  if (m === 0) body = `<div class="fi"><label>発信する曜日</label><div style="display:flex;gap:8px;flex-wrap:wrap">${W.map((w, i) => `<label class="btn sm" style="gap:6px"><input type="checkbox" data-day="${(i + 1) % 7}" ${c.days.includes((i + 1) % 7) ? 'checked' : ''}>${w}</label>`).join('')}</div></div>
    <div class="fi"><label>発信する時間</label><div>${c.hours.map((h, i) => `<div style="margin-bottom:8px;display:flex;gap:8px;align-items:center"><input type="time" class="inp" data-h="${i}-0" value="${h[0]}"><span class="hint">〜</span><input type="time" class="inp" data-h="${i}-1" value="${h[1]}"></div>`).join('')}<button class="btn sm" id="addH">＋ 時間を追加</button></div></div>
    <div class="fi"><label>止める時間</label><div style="display:flex;gap:8px;align-items:center"><input type="time" class="inp" id="p0" value="${(c.pause[0] || [])[0] || ''}"><span class="hint">〜</span><input type="time" class="inp" id="p1" value="${(c.pause[0] || [])[1] || ''}"></div></div>
    <div class="fi"><label>自動で始める</label><div><label><input type="radio" name="ar" value="1" ${c.autoRun ? 'checked' : ''}> はい</label>　<label><input type="radio" name="ar" value="0" ${!c.autoRun ? 'checked' : ''}> いいえ</label></div></div>`;
  else if (m === 1) body = `<div class="fi"><label>同じ番号</label><div><input class="inp" id="fq1" style="width:90px;min-width:0" value="${c.freq.sameNumberDays}"> 日以内はかけない</div></div><div class="fi"><label>1日の上限</label><div><input class="inp" id="fq2" style="width:90px;min-width:0" value="${c.freq.dailyMax}"> 件</div></div><p class="hint">いまのテスト回線は、サーバー側で1日20本・自分の携帯だけに制限しています。</p>`;
  else if (m === 2) body = `<div class="fi"><label>送り先メール</label><input class="inp" id="pm" value="${esc(c.push.email)}" placeholder="通話の結果を送るメールアドレス"></div><div class="fi"><label>Webhook URL</label><input class="inp" id="pw" value="${esc(c.push.webhook)}" placeholder="https://"></div><p class="hint">見込み度が付いた通話を、終わるたびに送ります（いまは保存のみ。本番回線のときに有効）。</p>`;
  else if (m === 3) body = `<div class="fi"><label>残高のお知らせ</label><div><input class="inp" id="lb" style="width:120px;min-width:0" value="${c.lowBalance}"> 円を下回ったら知らせる</div></div>`;
  else body = `<div class="fi"><label>アポの目標</label><div><input class="inp" id="g1" style="width:90px;min-width:0" value="${c.goal.appo}"> 件／月</div></div><div class="fi"><label>資料送付の目標</label><div><input class="inp" id="g2" style="width:90px;min-width:0" value="${c.goal.doc}"> 件／月</div></div>
    <div class="grid g2" style="margin-top:8px">${[['アポ（A）', records().filter(r => gradeKey(r.rating) === 'A' && ymd(r.date).slice(0, 7) === ymd(new Date()).slice(0, 7)).length, c.goal.appo], ['資料送付（C）', records().filter(r => gradeKey(r.rating) === 'C' && ymd(r.date).slice(0, 7) === ymd(new Date()).slice(0, 7)).length, c.goal.doc]].map(([k, v, g]) => `<div class="kg"><div class="t">今月の${k}</div><div class="v">${v}<small class="hint"> / ${g}</small></div><div class="bar"><i style="width:${Math.min(100, g ? v / g * 100 : 0)}%"></i></div></div>`).join('')}</div>`;
  return ph('発信ルール', '発信する曜日・時間、同じ番号へのかけ直し、結果の送り先') + `<div class="card">${tabs(['曜日と時間', 'かけ直しの間隔', '結果の送り先', '残高のお知らせ', '目標'], m, 'ts')}<div style="max-width:760px">${body}<div class="fi"><label></label><div style="display:flex;gap:8px"><button class="btn pri" id="sv">保存する</button><button class="btn" id="rst">元に戻す</button></div></div></div></div>`;
};
PAGES['/tasks/setting'].bind = (st) => {
  const m = st.m || 0; bindTabs('ts', i => route({ ...st, m: i }));
  if ($('addH')) $('addH').onclick = () => { setCfg({ hours: cfg().hours.concat([['09:00', '18:00']]) }); route(st); };
  $('rst').onclick = () => route(st);
  $('sv').onclick = () => { const c = cfg();
    if (m === 0) { const hours = c.hours.map((h, i) => [document.querySelector(`[data-h="${i}-0"]`).value, document.querySelector(`[data-h="${i}-1"]`).value]).filter(h => h[0] && h[1]); setCfg({ days: [...document.querySelectorAll('[data-day]')].filter(x => x.checked).map(x => +x.dataset.day), hours, pause: $('p0').value && $('p1').value ? [[$('p0').value, $('p1').value]] : [], autoRun: document.querySelector('[name=ar]:checked').value === '1' }); }
    if (m === 1) setCfg({ freq: { sameNumberDays: +$('fq1').value || 0, dailyMax: +$('fq2').value || 0 } });
    if (m === 2) setCfg({ push: { email: $('pm').value.trim(), webhook: $('pw').value.trim() } });
    if (m === 3) setCfg({ lowBalance: +$('lb').value || 0 });
    if (m === 4) setCfg({ goal: { appo: +$('g1').value || 0, doc: +$('g2').value || 0 } });
    toast('保存しました'); route(st); };
};
PAGES['/tasks/form'] = () => {
  const forms = load(LSK.forms);
  return ph('聞き取りフォーム', '通話中に担当者が聞き取って記入する項目（希望日時・資料の送り先など）', `<button class="btn pri" id="fNew">＋ フォームを作る</button>`) +
    `<div class="card">${table(['名前', '項目', '作成日時', ''], forms.map((f, i) => [`<b>${esc(f.name)}</b>`, f.fields.map(x => `<span class="tag" style="margin:2px">${esc(x)}</span>`).join(''), esc(f.at), `<button class="btn link dng" data-fd="${i}">削除</button>`]), { wrap: true })}<p class="note">トークスクリプト一覧の「フォーム」で、台本に付けられます。</p></div>`;
};
PAGES['/tasks/form'].bind = () => {
  $('fNew').onclick = () => modal('フォームを作る', `<div class="fi"><label class="req">名前</label><input class="inp" id="nfN" value="アポの聞き取り"></div><div class="fi"><label>項目（1行に1つ）</label><textarea class="inp" id="nfF">会社名\n担当者名\n希望日時\n資料の送り先\nメモ</textarea></div>`, () => { const f = load(LSK.forms); f.unshift({ id: 100 + f.length + 1, name: $('nfN').value.trim() || 'フォーム', fields: $('nfF').value.split(/\n/).map(x => x.trim()).filter(Boolean), at: ymdhm(new Date()) }); save(LSK.forms, f); route(); });
  document.querySelectorAll('[data-fd]').forEach(b => b.onclick = () => { const f = load(LSK.forms); f.splice(+b.dataset.fd, 1); save(LSK.forms, f); route(); });
};

// ----- 設定 -----
PAGES['/account/center'] = (st) => {
  const m = st.m || 0; const us = users();
  const body = m === 0 ? table(['名前', 'ログイン名', '役割', '番号の表示', '同時発信', '書き出し', '状態', '有効期限', ''], us.map((u, i) => [`<div style="display:flex;align-items:center;gap:10px"><div class="av" style="width:30px;height:30px;border-radius:50%;background:#e3f7eb;color:#04a447;display:grid;place-items:center;font-weight:700;font-size:13px">${esc(u.name.replace(/^\d+-/, '').slice(0, 1))}</div><b>${esc(u.name)}</b></div>`, esc(u.login), `<span class="tag ${u.role === '管理者' ? 'b' : ''}">${esc(u.role)}</span>`, u.show, u.conc, u.exp, `<span class="tag g"><i style="background:#12a150"></i>${u.status}</span>`, esc(u.valid), `<button class="btn link" data-ue="${i}">編集</button>${i ? `<button class="btn link dng" data-ud="${i}">削除</button>` : ''}`]), { keys: [2, 6] })
    : m === 1 ? table(['グループ', '担当者', ''], [['営業チーム', seatsOf().map(u => esc(u.name)).join('・'), '<button class="btn link">編集</button>']])
      : m === 2 ? table(['担当者', '転送先', '同時に受ける数'], seatsOf().map(u => [esc(u.name), u.name.includes('伊藤') ? '自分の携帯（' + esc(SERVER.health?.toMask || '未設定') + '）' : '未設定', 1]))
        : table(['日時', 'アカウント', '内容'], load(LSK.notices).slice(0, 20).map(n => [esc(n.at), esc(cfg().owner), esc(n.text)]));
  return ph('メンバー', `管理者と担当者のアカウント。いまのアカウント：${esc(cfg().owner)}`, m === 0 ? `<button class="btn pri" id="uNew">＋ メンバーを追加</button>` : '') + `<div class="card">${tabs(['メンバー', 'グループ', '転送先', '操作の記録'], m, 'ac')}${body}</div>`;
};
PAGES['/account/center'].bind = (st) => {
  bindTabs('ac', i => route({ ...st, m: i }));
  const form = (u, i) => modal(u ? 'メンバーを編集' : 'メンバーを追加', `<div class="fi"><label class="req">名前</label><input class="inp" id="aN" value="${esc(u ? u.name : '03-担当')}"></div><div class="fi"><label class="req">ログイン名</label><input class="inp" id="aL" value="${esc(u ? u.login : '03-staff')}"></div><div class="fi"><label>役割</label><select class="inp" id="aR"><option ${u && u.role === '管理者' ? 'selected' : ''}>管理者</option><option ${!u || u.role !== '管理者' ? 'selected' : ''}>担当者</option></select></div><div class="fi"><label>同時発信</label><input class="inp" id="aC" value="${u ? u.conc : 0}"></div>`, () => {
    const all = users(); const v = { id: u ? u.id : 1000 + all.length + 1, name: $('aN').value.trim(), login: $('aL').value.trim(), role: $('aR').value, show: '表示', conc: +$('aC').value || 0, exp: $('aR').value === '管理者' ? 'はい' : 'いいえ', status: '正常', valid: '2027-12-31' };
    if (!v.name) return false; if (u) all[i] = v; else all.push(v); save(LSK.users, all); if (i === 0) setCfg({ owner: v.name }); route(st); header(); });
  if ($('uNew')) $('uNew').onclick = () => form(null);
  document.querySelectorAll('[data-ue]').forEach(b => b.onclick = () => form(users()[+b.dataset.ue], +b.dataset.ue));
  document.querySelectorAll('[data-ud]').forEach(b => b.onclick = () => { const all = users(); all.splice(+b.dataset.ud, 1); save(LSK.users, all); route(st); });
};
PAGES['/account/seatingMon'] = () => {
  const seats = seatsOf(); const rs = records().filter(r => inDay(r, ymd(new Date())));
  return ph('担当者の状況', '担当者ごとの今日の対応', `<button class="btn" onclick="route()">更新</button>`) + `<div class="seat">${seats.map(u => { const v = rs.filter(r => r.seat === u.name); const inb = v.filter(r => r.transfer).length; return `<div><div class="h"><div class="who"><div class="av">${esc(u.name.replace(/^\d+-/, '').slice(0, 1))}</div><div><b>${esc(u.name)}</b><small>ID ${u.id}</small></div></div><span class="s">待機中</span></div><div class="nums"><div><b>${v.length}</b>対応</div><div><b>${inb}</b>転送</div><div><b>${pct(v.filter(r => r.transfer && r.sec >= 20).length, inb, 0)}</b>引き継ぎ</div></div></div>`; }).join('')}</div>`;
};
PAGES['/account/line'] = () => {
  const h = SERVER.health;
  return ph('電話回線', '発信に使う回線。本番の回線を契約したら、ここに追加します', `<a class="btn pri" href="#/account/cost">回線と原価をくらべる</a>`) + `<div class="card"><h3>いまの組み方<small>返事を待たずに、いまできる形（${md(ymd(new Date()))}時点）</small></h3><div class="kgrid one">${[
      ['① AIの一次架電', 'Twilio（いまのテスト回線）', '有料に切り替えると、自分の携帯以外にもかけられる。日本の番号は本人確認の書類で取得。1分 約12円・携帯あて約29円と高めなので、まずは少ない件数で試す', '#06c755', 'いまできる'],
      ['② 興味ありの相手を追いかけ', '担当者の080かけ放題（人の手で1本ずつ）', '通話履歴の「追いかけ」と、管理画面の「SMSを送る／電話する」ボタンから。人がかけるので規約上の問題なし', '#2f80ed', 'いまできる'],
      ['③ 本番の安い回線に切り替え', 'クラコール（03番号・1分約3円）', '見積もり待ち（個人で契約できるか・自動音声OKか・Twilioとつなぐ手順）。つながれば今の仕組みのまま回線だけ差し替え', '#e98a06', '問い合わせ待ち'],
      ['④ 080で自動発信（いちばん安い）', 'Comdesk Lead（携帯回線のかけ放題）', 'AIの声の自動発信が定額の対象になるか、森さん（Widsley）の返事待ち。OKなら080表示で原価が半分以下', '#9b7bf0', '返事待ち']
    ].map(([t, n, d, col, st]) => `<div class="kg" style="border-left:4px solid ${col}"><div class="t" style="display:flex;justify-content:space-between;gap:8px"><b style="color:#111">${t}</b><span class="tag" style="color:${col};background:${col}14">${st}</span></div><div style="font-weight:700;margin:6px 0 4px;font-size:14px">${n}</div><div class="f" style="line-height:1.7">${d}</div></div>`).join('')}</div></div><div class="card">${table(['回線', '種類', '同時通話', '参考の単価', '状態', '今日', '発信できる先', ''], [[`<b>${esc(lineName())}</b>`, 'Twilio お試し（米国の一時番号）', 1, cfg().perMin + '円/分', h ? (h.configured ? '<span class="tag g"><i style="background:#12a150"></i>つながっています</span>' : '<span class="tag o">未設定</span>') : '<span class="tag">確認中</span>', h ? `${h.todayCalls} / ${h.limit}本` : '-', esc(h ? `自分の携帯（${h.toMask}）だけ` : '-'), '<button class="btn link" id="lDet">詳細</button>']], { keys: [4, 5, 3] })}</div>`;
};
PAGES['/account/line'].bind = () => { $('lDet').onclick = () => modal('回線の詳細', `<div class="srow"><span>種類</span><b>Twilio お試しアカウント（2027-01-12まで）</b></div><div class="srow"><span>発信元</span><b>+1 737-250-8034（米国の一時番号）</b></div><div class="srow"><span>発信できる先</span><b>確認済みの自分の携帯だけ</b></div><div class="srow"><span>制限</span><b>1日20本・1本5分まで</b></div>`); };
PAGES['/account/recharge'] = (st) => {
  const S = creditState(), R = S.R, m = st.m || 0;
  const head = `<div class="grid g4">
    <div class="stat"><div class="t">${ICON(IP.yen, '#06c755', '#e7f8ee')}クレジットの残り</div><div class="v" style="color:${S.bal <= 0 ? '#e5484d' : S.bal < R.low ? '#e98a06' : '#111'}">${n0(S.bal)}<small>cr</small></div><div class="f">1クレジット＝1円</div></div>
    <div class="stat"><div class="t">${ICON(IP.time, '#2f80ed', '#eaf2fd')}あと何日分</div><div class="v">${S.left == null ? '-' : S.left}<small>日</small></div><div class="f">直近7日の平均 ${n0(S.avg)} cr／日</div></div>
    <div class="stat"><div class="t">${ICON(IP.call, '#e98a06', '#fff4e0')}今月の利用</div><div class="v">${n0(S.usedMonth)}<small>cr</small></div><div class="f">固定 ${R.fix}・携帯 ${R.mob} cr／分（${R.unit}秒ごと）</div></div>
    <div class="stat"><div class="t">${ICON(IP.star, '#9b7bf0', '#f3efff')}これまでの購入</div><div class="v">${n0(S.bought)}<small>cr</small></div><div class="f">${S.buys.filter(b => b.status !== '完了').length ? '入金待ち ' + S.buys.filter(b => b.status !== '完了').length + '件' : 'すべて反映済み'}</div></div></div>`;
  let body;
  if (m === 0) {
    const ev = S.buys.map(b => ({ at: b.at, t: 'buy', b })).concat(Object.entries(S.byDay).filter(([, d]) => d.credits).map(([k, d]) => ({ at: k + ' 23:59', t: 'use', k, d }))).sort((a, b) => a.at < b.at ? -1 : 1);
    let run = 0; const rows = ev.map(e => { if (e.t === 'buy') { if (e.b.status === '完了') run += e.b.credits; return [`<b>${esc(e.b.pack)}を購入</b>${e.b.sample ? ' <span class="tag">見本</span>' : ''}`, esc(e.at.slice(0, 16)), `<span style="color:#06c755;font-weight:700">＋${n0(e.b.credits)}</span>`, n0(run), `${esc(e.b.method)}・${e.b.status === '完了' ? '<span class="tag g">完了</span>' : '<span class="tag o">' + esc(e.b.status) + '</span>'}`]; }
      run -= e.d.credits; return [`<b>通話料</b>　<span class="hint">${e.d.calls}件・${Math.round(e.d.min)}分${e.d.sms ? '・SMS ' + e.d.sms + '通' : ''}</span>`, md(e.k), `<span style="color:#e5484d;font-weight:700">−${n0(e.d.credits)}</span>`, n0(run), '1日分のまとめ']; }).reverse();
    body = `<div class="card"><h3>購入と利用の履歴<small>新しい順・利用は1日ごとにまとめて差し引き</small></h3>${table(['内容', '日付', '増減', '残り', '方法・状態'], rows.slice(0, 60), { total: rows.length, shown: Math.min(60, rows.length), keys: [2, 3] })}</div>`;
  } else if (m === 1) {
    body = `<div class="card"><h3>料金表<small>1クレジット＝1円・つながった通話だけ差し引き（呼び出し中・つながらない電話は0）</small></h3>
      <div class="fi"><label>固定電話あて</label><div>${'<input class="inp" id="rFix" style="width:90px;min-width:0" value="' + R.fix + '">'} <span class="hint">クレジット／分</span></div></div>
      <div class="fi"><label>携帯あて（070・080・090）</label><div><input class="inp" id="rMob" style="width:90px;min-width:0" value="${R.mob}"> <span class="hint">クレジット／分</span></div></div>
      <div class="fi"><label>SMS（資料のリンク）</label><div><input class="inp" id="rSms" style="width:90px;min-width:0" value="${R.sms}"> <span class="hint">クレジット／通</span></div></div>
      <div class="fi"><label>課金の単位</label><select class="inp" id="rUnit" style="width:auto">${[[1, '1秒ごと'], [6, '6秒ごと（おすすめ）'], [30, '30秒ごと'], [60, '1分ごと']].map(([v, l]) => `<option value="${v}" ${+R.unit === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="fi"><label>クレジットの有効期限</label><div><input class="inp" id="rExp" style="width:90px;min-width:0" value="${R.expiryMonths}"> <span class="hint">か月（購入日から）</span></div></div>
      <div class="fi"><label>無料のもの</label><div class="hint">録音・文字起こし・見込み度の判定・台本の編集・テスト通話・担当者への転送の案内</div></div>
      <div class="fi"><label></label><button class="btn pri" id="rSave">保存する</button></div>
      <p class="note">例：固定電話に45秒話した → 6秒ごとに切り上げて48秒 → 48÷60×${R.fix} ＝ ${Math.round(48 / 60 * R.fix)}クレジット。</p></div>
      <div class="card"><h3>クレジットのパック<small>まとめて買うほどおまけが増えます</small></h3><div class="kgrid">${PACKS.map(p => `<div class="kg"><div class="t" style="font-weight:700;color:#111;font-size:14px">${p.name}</div><div class="v">${yen(p.yen)}</div><div class="f">${n0(p.yen + p.bonus)} クレジット${p.bonus ? `（＋${n0(p.bonus)} おまけ）` : ''}<br>${p.note}</div></div>`).join('')}</div></div>`;
  } else {
    body = `<div class="card"><h3>お知らせ・自動の設定</h3>
      <div class="fi"><label>残りが少ないとき</label><div><input class="inp" id="rLow" style="width:110px;min-width:0" value="${R.low}"> <span class="hint">クレジットを下回ったら知らせる</span></div></div>
      <div class="fi"><label>なくなったとき</label><label><input type="checkbox" id="rStop" ${R.autoStop ? 'checked' : ''}> 0になったら発信を自動で止める（使いすぎ防止）</label></div>
      <div class="fi"><label>自動チャージ</label><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><label><input type="checkbox" id="rAuto" ${R.autoCharge ? 'checked' : ''}> 残りが少なくなったら自動で買う</label><select class="inp" id="rAutoPack" style="width:auto">${PACKS.map(p => `<option value="${p.id}" ${R.autoPack === p.id ? 'selected' : ''}>${p.name}（${yen(p.yen)}）</option>`).join('')}</select></div></div>
      <div class="fi"><label></label><button class="btn pri" id="rSave2">保存する</button></div>
      <p class="note">自動チャージは、決済サービスとつないでから有効になります（いまは設定の保存だけ）。</p></div>`;
  }
  return ph('クレジット', '前払いのクレジットで通話料を払う仕組み（デモ：実際の決済はまだ行いません）', `<button class="btn pri" id="buyBtn">＋ クレジットを購入</button>`) + head  + `<div style="padding:0">${tabs(['履歴', '料金表とパック', 'お知らせ・自動'], m, 'cr')}</div>` + body;
};
PAGES['/account/recharge'].bind = (st) => {
  bindTabs('cr', i => route({ ...st, m: i }));
  const saveRate = p => { setCfg({ rate: Object.assign({}, cfg().rate || {}, p) }); toast('保存しました'); route(st); header(); };
  if ($('rSave')) $('rSave').onclick = () => saveRate({ fix: +$('rFix').value || 0, mob: +$('rMob').value || 0, sms: +$('rSms').value || 0, unit: +$('rUnit').value || 6, expiryMonths: +$('rExp').value || 12 });
  if ($('rSave2')) $('rSave2').onclick = () => saveRate({ low: +$('rLow').value || 0, autoStop: $('rStop').checked, autoCharge: $('rAuto').checked, autoPack: $('rAutoPack').value });
  $('buyBtn').onclick = () => {
    modal('クレジットを購入', `<div class="kgrid" style="grid-template-columns:repeat(2,minmax(0,1fr))">${PACKS.map((p, i) => `<label class="kg" style="cursor:pointer;display:block;${i === 1 ? 'border-color:#06c755' : ''}"><input type="radio" name="pk" value="${p.id}" ${i === 1 ? 'checked' : ''} style="float:right"><div class="t" style="font-weight:700;color:#111">${p.name}</div><div class="v" style="font-size:20px">${yen(p.yen)}</div><div class="f">${n0(p.yen + p.bonus)} cr${p.bonus ? `（＋${n0(p.bonus)}）` : ''}</div></label>`).join('')}</div>
      <div class="fi" style="margin-top:14px"><label>払い方</label><select class="inp" id="pm"><option>クレジットカード</option><option>銀行振込（入金を確認してから反映）</option><option>請求書払い（法人）</option></select></div>
      <p class="hint">デモのため、実際の決済は行われません。本番は決済サービス（Stripe・UnivaPay など）とつなぎます。</p>`, () => {
      const p = PACKS.find(x => x.id === (document.querySelector('[name=pk]:checked') || {}).value) || PACKS[1]; const pm = $('pm').value; const wait = /振込|請求書/.test(pm);
      const c = load(LSK.charges); c.unshift({ at: ymdhm(new Date()), pack: p.name, yen: p.yen, credits: p.yen + p.bonus, method: pm.replace(/（.*/, ''), status: wait ? '入金待ち' : '完了' }); save(LSK.charges, c);
      toast(wait ? '受け付けました（入金を確認したら反映されます）' : `${n0(p.yen + p.bonus)} クレジットを追加しました`); route(st); header();
    }, '購入する');
  };
};
PAGES['/account/blacklist'] = () => {
  const d = load(LSK.dnc);
  return ph('発信禁止リスト', '「もうかけないで」と言われた番号は、自動でここに入ります。タスクを作るときに外します', `<button class="btn pri" id="bAdd">＋ 番号を追加</button>`) +
    `<div class="card">${table(['登録日時', '会社名', '電話番号', ''], d.map((x, i) => [esc(x.at), `<b>${esc(x.company)}</b>`, esc(x.tel), `<button class="btn link dng" data-bd="${i}">外す</button>`]), { total: d.length })}</div>`;
};
PAGES['/account/blacklist'].bind = () => {
  $('bAdd').onclick = () => modal('発信禁止リストに追加', `<div class="fi"><label>会社名</label><input class="inp" id="bC"></div><div class="fi"><label class="req">電話番号</label><input class="inp" id="bT"></div>`, () => { if (!$('bT').value.trim()) return false; const d = load(LSK.dnc); d.unshift({ at: new Date().toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }), company: $('bC').value.trim(), tel: $('bT').value.trim() }); save(LSK.dnc, d); route(); });
  document.querySelectorAll('[data-bd]').forEach(b => b.onclick = () => { const d = load(LSK.dnc); d.splice(+b.dataset.bd, 1); save(LSK.dnc, d); route(); });
};
PAGES['/account/settings'] = (st) => {
  const m = st.m || 0; const c = cfg();
  const body = [
    `<div class="fi"><label>表示名</label><input class="inp" id="sO" value="${esc(c.owner)}"></div><div class="fi"><label>名乗る会社名</label><input class="inp" id="sCo" value="${esc(c.company)}"></div><div class="fi"><label>参考の単価</label><div><input class="inp" id="sP" style="width:100px;min-width:0" value="${c.perMin}"> 円／分</div></div><div class="fi"><label>見本データ</label><label><input type="checkbox" id="sS" ${c.sample ? 'checked' : ''}> 見本データ（架空）を混ぜて表示する</label></div>`,
    `<div class="fi"><label>管理キー</label><input class="inp" id="sK" type="password" value="${esc(localStorage.getItem(LSK.key) || '')}" placeholder="本物の電話（サーバー）を使うための鍵"></div><p class="hint">キーはMacのキーチェーン aicall-admin-key にあります。</p>`,
    `<div class="fi"><label>同時に発信する数</label><input class="inp" id="sC" value="${c.concurrency}" style="width:100px;min-width:0"></div><p class="hint">テスト回線では1本ずつです。</p>`,
    `<div class="fi"><label>携帯への発信</label><div><input type="time" class="inp" id="sI" value="${esc(c.intercept.blockMobileAfter)}"> 以降は携帯（070/080/090）にかけない</div></div><div class="fi"><label>許可するIP</label><input class="inp" id="sIp" value="${esc(c.security.ipLimit)}" placeholder="空欄＝制限なし"></div>`
  ][m];
  return ph('アカウント設定', '表示名・単価・管理キー・発信の制限') + `<div class="card">${tabs(['基本', '管理キー', '同時発信', '制限'], m, 'ps')}<div style="max-width:640px">${body}<div class="fi"><label></label><div><button class="btn pri" id="sSv">保存する</button></div></div></div></div>`;
};
PAGES['/account/settings'].bind = (st) => {
  const m = st.m || 0; bindTabs('ps', i => route({ ...st, m: i }));
  $('sSv').onclick = () => {
    if (m === 0) { setCfg({ owner: $('sO').value.trim() || '伊藤', company: $('sCo').value.trim(), perMin: +$('sP').value || 0, sample: $('sS').checked }); const u = load(LSK.users, null); if (u && u[0]) { u[0].name = cfg().owner; save(LSK.users, u); } }
    if (m === 1) { localStorage.setItem(LSK.key, $('sK').value.trim()); pollServer(); }
    if (m === 2) setCfg({ concurrency: Math.max(1, +$('sC').value || 1) });
    if (m === 3) setCfg({ intercept: { blockMobileAfter: $('sI').value }, security: { ipLimit: $('sIp').value.trim() } });
    header(); toast('保存しました'); };
};
PAGES['/account/noticeIcon'] = (st) => {
  const m = st.m || 0; const n = load(LSK.notices); const v = m === 0 ? n.filter(x => !x.read) : m === 1 ? n.filter(x => x.read) : n.filter(x => x.file);
  return ph('お知らせ', '書き出したファイル・システムからのお知らせ', `<button class="btn" id="nAll">すべて既読にする</button>`) + `<div class="card">${tabs(['未読', '既読', '書き出し'], m, 'nt')}${table(['日時', '種類', '内容', ''], v.map(x => [esc(x.at), `<span class="tag b">${esc(x.type)}</span>`, esc(x.text), `${x.read ? '' : `<button class="btn link" data-nr="${x.id}">既読にする</button>`}<button class="btn link dng" data-nd="${x.id}">削除</button>`]))}</div>`;
};
PAGES['/account/noticeIcon'].bind = (st) => {
  bindTabs('nt', i => route({ ...st, m: i }));
  $('nAll').onclick = () => { save(LSK.notices, load(LSK.notices).map(x => Object.assign(x, { read: true }))); route(st); bell(); };
  document.querySelectorAll('[data-nr]').forEach(b => b.onclick = () => { save(LSK.notices, load(LSK.notices).map(x => x.id === +b.dataset.nr ? Object.assign(x, { read: true }) : x)); route(st); bell(); });
  document.querySelectorAll('[data-nd]').forEach(b => b.onclick = () => { save(LSK.notices, load(LSK.notices).filter(x => x.id !== +b.dataset.nd)); route(st); bell(); });
};

const ITEM_IC = {
  '/dashBoard/home': '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>', '/dashBoard/call': '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>', '/dashBoard/seating': '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4.5 4.5-7 8-7s7 2.5 8 7"/>',
  '/dashBoard/intent': '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>', '/dashBoard/followUp': '<path d="M5 12h14M13 6l6 6-6 6"/>', '/dashBoard/dataAnalysis': '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  '/dashBoard/segmentStat': '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>', '/dashBoard/datacube': '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  '/tasks/current': '<circle cx="12" cy="12" r="9"/><path d="M10 8l6 4-6 4z"/>', '/tasks/history': '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>', '/tasks/record': '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
  '/tasks/setting': '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>', '/tasks/form': '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  '/scene/setting': '<path d="M4 5h16v11H8l-4 4z"/><path d="M8 9h8M8 12h5"/>', '/scene/intent': '<path d="M20 12l-8 8-9-9V3h8z"/><circle cx="7.5" cy="7.5" r="1.5"/>', '/scene/share': '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>',
  '/account/center': '<circle cx="9" cy="8" r="4"/><path d="M2 21c1-4 4-6 7-6s6 2 7 6M16 4a4 4 0 0 1 0 8M22 21c-.5-3-2-5-4-6"/>', '/account/seatingMon': '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="2" y="14" width="5" height="6" rx="2"/><rect x="17" y="14" width="5" height="6" rx="2"/>',
  '/account/line': '<path d="M2 12h3l3-7 4 14 3-7h7"/>', '/account/cost': '<path d="M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>', '/account/recharge': '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>', '/account/blacklist': '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
  '/account/settings': '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>', '/account/noticeIcon': '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>'
};
PAGES['/menu'] = () => {
  const COL = { 'データ': '#06c755', '発信': '#2f80ed', 'トークスクリプト': '#e98a06', '設定': '#64748b' };
  const ICO = { 'データ': IC.data, '発信': IC.task, 'トークスクリプト': IC.script, '設定': IC.acc };
  const c0 = cfg();
  return `<div class="lprof"><div class="av">${esc((c0.owner || '伊').slice(0, 1))}</div><div><b>${esc(c0.owner || '伊藤')}</b><small>${esc(c0.company || 'AIコール')}・${esc(lineName())}</small></div></div>` + (c0.sample ? '<a class="lrow" href="#/account/settings" style="background:#fff8eb"><div class="bd"><div class="nm" style="font-size:13.5px;font-weight:600;color:#a35f00">見本データ（架空）を表示中</div><div class="ds">設定 → 基本 で外せます</div></div><svg class="chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 6l6 6-6 6"/></svg></a>' : '') +
    MENU.map(m => m.solo ? `<a class="lrow" href="#${m.solo[1]}"><div class="av" style="background:#0b8fd614;color:#0b8fd6;width:38px;height:38px;border-radius:12px">${IC.live}</div><div class="bd"><div class="nm" style="font-weight:600">${m.solo[0]}</div></div><svg class="chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 6l6 6-6 6"/></svg></a>`
      : `<div class="lsec" style="border-top:8px solid #f4f5f7">${m.g}</div>` + m.items.map(([n, h]) => `<a class="lrow" href="#${h}"><div class="av" style="background:${COL[m.g]}14;color:${COL[m.g]};width:38px;height:38px;border-radius:12px">${ITEM_IC[h] ? SVG(ITEM_IC[h]) : ICO[m.g]}</div><div class="bd"><div class="nm" style="font-weight:600">${n}</div></div><svg class="chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 6l6 6-6 6"/></svg></a>`).join('')).join('') + '<div style="height:12px"></div>';
};
TITLE['/menu'] = 'メニュー'; GROUP['/menu'] = '';

// ===== 回線と原価（2026-12-15〜17 に公開情報・検索結果で調べた目安。契約前に必ず見積もりで確認）=====
// fix/mob＝1分あたりの円（null＝未確認）。monthly＝1回線（1ch・1ID）あたりの月額。cap＝1回線で1か月にかけられる上限回数（決まりがあるもの）
const LINES = [
  { id: 'clocall', cat: '固定・050', name: 'クラコール（三通テレコム）', show: '03など固定・050', fix: 2.7, mob: 16, monthly: 980, init: 0, auto: '要確認', ok: 1, note: 'Twilioとつなげる（BYOC）と明記。固定 8円/3分・携帯 16円/分（掲載情報）' },
  { id: 'lipse', cat: '固定・050', name: 'LIPSE SIPトランク', show: '03など固定・050', fix: 3.6, mob: 15, monthly: 1300, init: 10000, auto: '要確認', ok: 1, note: '秒課金（固定0.06円/秒・携帯0.25円/秒）・1ch 月1,200円＋番号100円・自前の交換機（Asterisk）が要る' },
  { id: 'ringing', cat: '固定・050', name: 'Ringing', show: '固定・050', fix: 3.8, mob: 15.9, monthly: 0, init: 0, auto: '要確認', ok: 1, note: '最低5チャンネルから' },
  { id: 'sbsc', cat: '固定・050', name: 'ソフトバンク スマートコーリング', show: '固定・050', fix: null, mob: null, monthly: 600, init: 0, auto: '要確認', ok: 1, note: '基本500円/契約・番号100円・1ch 500円。通話料は公式で要確認（代理店経由で聞ける）' },
  { id: 'twilio', cat: '固定・050', name: 'Twilio（いまのテスト回線）', show: '050・固定（日本の番号は書類が要る）', fix: 11.6, mob: 28.7, monthly: 740, init: 0, auto: 'OK（API前提）', ok: 2, note: '$0.0746/分・携帯 $0.185/分（1ドル155円）。手軽だが高い' },
  { id: 'housou', cat: '固定・050', name: '電話放送局 APIオートコール', show: '固定・050', fix: 21, mob: 32, monthly: 0, init: 0, auto: 'OK（自動発信の商品）', ok: 2, note: '応答した分だけ課金・単位（1分か1件か）は要確認' },
  { id: 'comdesk', cat: '携帯番号', name: 'Comdesk Lead（携帯回線）', show: '080・090（原則新しい番号）', fix: 0, mob: 0, monthly: 8500, init: 0, auto: '要確認（中身はソフトバンク回線。機械的な発信は定額の対象外の恐れ）', ok: 1, note: 'システム月6,000円/ID＋携帯回線のかけ放題は別料金で見積もり（ここでは目安2,500円を足して8,500円）。0570・国際などは対象外。年間契約・全件録音・1IDで同時1本' },
  { id: 'miitel', cat: '携帯番号', name: 'MiiTel Phone（携帯回線）', show: '070・080・090', fix: 0, mob: 0, monthly: 9000, init: 15000, auto: '要確認', ok: 1, note: '携帯回線プラン 月9,000円/席＋初期15,000円（第三者情報）' },
  { id: 'nttbm', cat: '携帯番号', name: 'NTTコム ビジネスモバイル（かけ放題）', show: '080・090（法人携帯）', fix: 0, mob: 0, monthly: 2178, init: 0, cap: 300, auto: '△ 機械的な発信は対象外の可能性', ok: 0, note: '頭に0035-43を付けて国内かけ放題・月2,178円（税込）・1回120分・月300回まで' },
  { id: 'rakuten', cat: '携帯番号', name: '楽天モバイル法人＋Link Office', show: '080・090', fix: 0, mob: 0, monthly: 3278, init: 0, auto: '× 事前の承諾がないと禁止（規約に明記）', ok: 0, note: '国内通話無料・縛りなし・法人書類が要る' },
  { id: 'sbmob', cat: '携帯番号', name: 'ソフトバンク法人（従量）', show: '080・090', fix: 40, mob: 40, monthly: 0, init: 0, auto: '△ 書面で承諾をもらえれば', ok: 0, note: '20円/30秒。定額プランは「機械的な発信」が対象外。小林さん経由で聞ける' },
  { id: 'povo', cat: '携帯番号', name: '個人向けかけ放題（povo等）', show: '080・090', fix: 0, mob: 0, monthly: 1650, init: 0, auto: '× 規約違反の恐れ（人が1本ずつ押すだけ）', ok: 0, note: '役割分担の「人がかけ直す」用なら可' },
  { id: 'simgw', cat: '携帯番号', name: 'SIMゲートウェイ（SIMを機械に挿す）', show: '080・090', fix: 0, mob: 0, monthly: 1650, init: 30000, auto: '× 規約違反・止められる', ok: 0, note: '使わない' }
];
const ASRS = [
  { id: 'ami', name: 'AmiVoice（話している所だけ課金）', yen: 1.32, note: '汎用 1時間79.2円（税込）〜・月60分無料' },
  { id: 'dg', name: 'Deepgram Nova-3（日本語）', yen: 1.43, note: '$0.0092/分（通常）' },
  { id: 'dgp', name: 'Deepgram Nova-3（キャンペーン価格）', yen: 0.9, note: '$0.0058/分・終わる日は未発表' },
  { id: 'azure', name: 'Azure・Googleの音声認識', yen: 2.5, note: '約$0.016/分' },
  { id: 'self', name: '自前（Whisperなどを自分のサーバーで）', yen: 0, note: 'サーバー代は別（月の固定費に入れる）' }
];
const COSTK = 'aicall-con-costsim2';
const COST_DEF = { line: 'clocall', asr: 'ami', calls: 400, conn: 65, talk: 45, mob: 20, days: 22, hours: 8, vad: true, mode: 'min', pFix: 12, pMob: 28, pCall: 18, extra: 0 };
function costCalc(L, A, c) {
  const conn = c.calls * c.conn / 100, min = conn * c.talk / 60, mob = c.mob / 100;
  const lineMin = L.fix == null ? null : min * (L.fix * (1 - mob) + L.mob * mob);
  const perCh = Math.max(1, Math.floor(c.hours * 3600 / (c.talk * c.conn / 100 + 25)));
  let ch = Math.max(1, Math.ceil(c.calls / perCh)); if (L.cap) ch = Math.max(ch, Math.ceil(c.calls * c.days / L.cap));
  const fixed = ch * (L.monthly || 0) + (c.extra || 0);
  const asr = min * A.yen * (c.vad ? .5 : 1);
  const month = lineMin == null ? null : (lineMin + asr) * c.days + fixed;
  const rev = c.mode === 'min' ? min * (c.pFix * (1 - mob) + c.pMob * mob) * c.days : conn * c.pCall * c.days;
  return { conn, min, ch, fixed, month, rev, profit: month == null ? null : rev - month, perMin: month == null ? null : month / Math.max(1, min * c.days), perCall: month == null ? null : month / Math.max(1, conn * c.days) };
}
PAGES['/account/cost'] = () => {
  const c = Object.assign({}, COST_DEF, load(COSTK, {})); const L = LINES.find(x => x.id === c.line) || LINES[0]; const A = ASRS.find(x => x.id === c.asr) || ASRS[0]; const r = costCalc(L, A, c);
  const num = (id, v, unit, w = 90) => `<span style="display:inline-flex;align-items:center;gap:6px"><input class="inp" id="${id}" value="${v}" inputmode="decimal" style="width:${w}px;min-width:0"><span class="hint">${unit}</span></span>`;
  const okTag = x => x.ok === 2 ? '<span class="tag g">自動発信OK</span>' : x.ok === 1 ? '<span class="tag o">要確認</span>' : '<span class="tag r">向かない</span>';
  const rank = LINES.map(x => ({ x, r: costCalc(x, A, c) })).filter(o => o.r.month != null).sort((a, b) => (a.x.ok === 0) - (b.x.ok === 0) || a.r.month - b.r.month);
  return ph('回線と原価', '回線と聞き取りの組み合わせで、月の原価と儲けを計算します（料金は公開情報の目安・契約前に見積もりで確認）') +
  `<div class="grid g4">
    <div class="stat"><div class="t">${ICON(IP.yen, '#06c755', '#e7f8ee')}売上（月）</div><div class="v">${yen(r.rev)}</div><div class="f">${c.mode === 'min' ? `1分 ${c.pFix}円・携帯 ${c.pMob}円` : `つながった1件 ${c.pCall}円`}</div></div>
    <div class="stat"><div class="t">${ICON(IP.yen, '#e5484d', '#fdecec')}原価（月）</div><div class="v">${r.month == null ? '要確認' : yen(r.month)}</div><div class="f">${r.month == null ? '通話料が未確認の回線です' : `1分 ${r.perMin.toFixed(1)}円・1件 ${r.perCall.toFixed(1)}円`}</div></div>
    <div class="stat"><div class="t">${ICON(IP.star, '#2f80ed', '#eaf2fd')}粗利（月）</div><div class="v" style="color:${r.profit != null && r.profit < 0 ? '#e5484d' : '#111'}">${r.profit == null ? '-' : yen(r.profit)}</div><div class="f">${r.profit == null || !r.rev ? '' : '利益率 ' + Math.round(r.profit / r.rev * 100) + '%'}</div></div>
    <div class="stat"><div class="t">${ICON(IP.call, '#e98a06', '#fff4e0')}必要な回線数</div><div class="v">${r.ch}<small>本</small></div><div class="f">1日 ${n0(c.calls)}件・課金 ${n0(r.min)}分</div></div>
  </div>
  <div class="card"><h3>条件を入れる<small>入れるとすぐ計算し直します（このブラウザに保存）</small></h3>
    <div class="fi"><label>回線</label><select class="inp" id="cLine">${['固定・050', '携帯番号'].map(cat => `<optgroup label="${cat}">${LINES.filter(x => x.cat === cat).map(x => `<option value="${x.id}" ${x.id === c.line ? 'selected' : ''}>${esc(x.name)}${x.ok === 0 ? '（向かない）' : ''}</option>`).join('')}</optgroup>`).join('')}</select></div>
    <div class="fi"><label>聞き取り</label><select class="inp" id="cAsr">${ASRS.map(x => `<option value="${x.id}" ${x.id === c.asr ? 'selected' : ''}>${esc(x.name)}（1分 約${x.yen}円）</option>`).join('')}</select></div>
    <div class="fi"><label>1日の発信</label><div style="display:flex;gap:14px;flex-wrap:wrap">${num('cCalls', c.calls, '件')}${num('cConn', c.conn, '％つながる', 70)}${num('cTalk', c.talk, '秒（平均の通話）', 70)}</div></div>
    <div class="fi"><label>携帯あての割合</label><div style="display:flex;gap:14px;flex-wrap:wrap">${num('cMob', c.mob, '％', 70)}${num('cDays', c.days, '日／月', 70)}${num('cHours', c.hours, '時間／日', 70)}</div></div>
    <div class="fi"><label>売り方</label><div style="display:flex;gap:14px;flex-wrap:wrap;align-items:center"><select class="inp" id="cMode" style="width:auto"><option value="min" ${c.mode === 'min' ? 'selected' : ''}>1分ごと</option><option value="call" ${c.mode === 'call' ? 'selected' : ''}>つながった1件ごと</option></select>${c.mode === 'min' ? num('cPFix', c.pFix, '円／分（固定）', 70) + num('cPMob', c.pMob, '円／分（携帯）', 70) : num('cPCall', c.pCall, '円／件', 70)}</div></div>
    <div class="fi"><label>その他の固定費</label><div style="display:flex;gap:14px;flex-wrap:wrap;align-items:center">${num('cExtra', c.extra, '円／月（サーバー代など）', 100)}<label style="display:flex;gap:6px;align-items:center;font-size:13px;color:#555"><input type="checkbox" id="cVad" ${c.vad ? 'checked' : ''}> 黙っている所は聞き取りに送らない（半分になる目安）</label></div></div>
  </div>
  <div class="card"><h3>回線ごとの原価<small>いまの条件で安い順・自動発信に向かないものは下に灰色で</small></h3>${table(['回線', '原価（月）', '粗利（月）', '1分あたり', '回線数', '番号', '自動発信', ''], rank.map(o => [`<b style="${o.x.ok === 0 ? 'color:#9aa0ae;font-weight:500' : ''}">${o.x.id === c.line ? '▶ ' : ''}${esc(o.x.name)}</b>`, yen(o.r.month), `<span style="color:${o.r.profit < 0 ? '#e5484d' : 'inherit'}">${yen(o.r.profit)}</span>`, o.r.perMin.toFixed(1) + '円', o.r.ch + '本', esc(o.x.show), okTag(o.x), `<button class="btn link" data-pick="${o.x.id}">この回線で計算</button>`]), { keys: [1, 2, 3] })}
    <p class="note">「向かない」は規約で自動発信が禁止・対象外のもの（ばれると止められる・通常料金になる）。080・090で出したい場合は「Comdesk・MiiTelの携帯回線（要確認）」か、下の「役割分担」がおすすめです。</p></div>
  <div class="card"><h3>回線の選択肢（080・090も含む）</h3>${table(['回線', '種類', '表示される番号', '固定あて', '携帯あて', '月額・初期', '自動発信', 'ひとこと'], LINES.map(x => [`<b>${esc(x.name)}</b>`, `<span class="tag ${x.cat === '携帯番号' ? 'o' : 'b'}">${x.cat}</span>`, esc(x.show), x.fix == null ? '要確認' : x.fix + '円/分', x.mob == null ? '要確認' : x.mob + '円/分', `${x.monthly ? yen(x.monthly) + '/月' : '-'}${x.init ? '・初期' + yen(x.init) : ''}${x.cap ? '・月' + x.cap + '回まで' : ''}`, okTag(x) + `<div class="hint">${esc(x.auto)}</div>`, `<span class="hint">${esc(x.note)}</span>`]), { wrap: true, keys: [3, 4, 5] })}</div>
  <div class="card"><h3>聞き取り（音声認識）の選択肢</h3>${table(['サービス', '1分あたり', 'ひとこと'], ASRS.map(x => [`<b>${esc(x.name)}</b>`, '約' + x.yen + '円', `<span class="hint">${esc(x.note)}</span>`]), { wrap: true })}<p class="note">声は録音（作り置き）を流すので、話すための費用は通話ごとにはかかりません。</p></div>
  <div class="card"><h3>原価を下げるコツ</h3><div class="kgrid">${[['安い固定回線＋役割分担', 'AIは1分3円前後の固定回線で一次架電 → 興味ありの相手だけ、担当者が080のかけ放題から人の手でかけ直す（規約上も問題なし）'], ['秒課金の回線を選ぶ', '3分・1分単位より、短い通話（断り・留守電）が多い営業電話では安くなる'], ['留守電・自動音声はすぐ切る', '台本の「留守電・自動音声」で話さずに切る＝課金を最小に'], ['黙っている所は聞き取りに送らない', '相手が話している所だけ送ると、聞き取り代が約半分'], ['呼び出しは20〜25秒で切る', 'つながらない電話は多くが無料。長く鳴らしても出る率はほぼ上がらない'], ['同じ番号に何度もかけない', '発信ルールの「◯日以内はかけない」で、むだな発信を減らす'], ['携帯あては後回し', '携帯あては1分15円前後と高い。固定あてを先に、携帯は見込みが高い相手だけ'], ['080表示は「出てもらう率」のため', '原価ではなく接続率を上げる手段。上がる分と回線代を、上の表で比べて決める']].map(([t, d]) => `<div class="kg"><div class="t" style="font-weight:700;color:#111;font-size:13.5px">${t}</div><div class="f" style="margin-top:4px;line-height:1.7">${d}</div></div>`).join('')}</div>
    <p class="note">出典：<a href="https://www.twilio.com/ja-jp/voice/pricing/jp" target="_blank" rel="noopener">Twilio料金（日本）</a>・<a href="https://saas.imitsu.jp/cate-pbx/service/5095/price" target="_blank" rel="noopener">クラコールPBXの料金</a>・<a href="https://www.ntt.com/business/services/mobile/discount-byod/business-mobile.html" target="_blank" rel="noopener">NTTコム ビジネスモバイル</a>・<a href="https://www.softbank.jp/business/service/voice/smartcalling/price" target="_blank" rel="noopener">ソフトバンク スマートコーリング</a>・<a href="https://line-works.com/aicall/column/ivr-cost/" target="_blank" rel="noopener">IVRの費用（電話放送局）</a>・<a href="https://www.issoh.co.jp/tech/details/5839/" target="_blank" rel="noopener">AmiVoiceの料金</a>・<a href="https://deepgram.com/pricing" target="_blank" rel="noopener">Deepgram料金</a>／LIPSE・Ringing・Comdesk・MiiTel・楽天モバイルは12/15の調べ。いずれも2026年12月時点の目安で、契約前に必ず見積もりで確認。</p></div>`;
};
PAGES['/account/cost'].bind = () => {
  const c = Object.assign({}, COST_DEF, load(COSTK, {}));
  const upd = p => { save(COSTK, Object.assign(c, p)); route(STATE); };
  const n = id => { const v = parseFloat(String($(id).value).replace(/[^\d.]/g, '')); return isNaN(v) ? 0 : v; };
  $('cLine').onchange = e => upd({ line: e.target.value }); $('cAsr').onchange = e => upd({ asr: e.target.value }); $('cMode').onchange = e => upd({ mode: e.target.value }); $('cVad').onchange = e => upd({ vad: e.target.checked });
  [['cCalls', 'calls'], ['cConn', 'conn'], ['cTalk', 'talk'], ['cMob', 'mob'], ['cDays', 'days'], ['cHours', 'hours'], ['cPFix', 'pFix'], ['cPMob', 'pMob'], ['cPCall', 'pCall'], ['cExtra', 'extra']].forEach(([id, k]) => { if ($(id)) $(id).onchange = () => upd({ [k]: n(id) }); });
  document.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => { upd({ line: b.dataset.pick }); window.scrollTo(0, 0); toast('回線を変えて計算しました'); });
};

// ===== 画面の切り替え =====
let STATE = {}; let LASTPATH = '';
function route(st) {
  const path = (location.hash || '#/dashBoard/home').slice(1).split('?')[0] || '/dashBoard/home';
  if (path !== LASTPATH) { STATE = {}; LASTPATH = path; window.scrollTo(0, 0); }
  if (st) STATE = st;
  $('drawer').classList.remove('show'); navOpen(false); drawBnav(path);
  if (path.startsWith('/designer/')) { document.body.classList.add('designer'); drawMenu('/scene/setting'); $('ttl').textContent = 'スクリプトの編集'; $('crumbP').textContent = 'トークスクリプト'; header(); return window.SceneUI && SceneUI.designer(decodeURIComponent(path.slice(10)), STATE); }
  document.body.classList.remove('designer');
  const page = PAGES[path] || (window.SceneUI && SceneUI.pages[path]);
  if (!page) { location.hash = '#/dashBoard/home'; return; }
  const g = MENU.find(m => m.items && m.items.some(i => i[1] === path)); if (g && !openGroups.has(g.g)) openGroups.add(g.g);
  drawMenu(path); $('ttl').textContent = TITLE[path] || 'AIコール'; $('crumbP').textContent = GROUP[path] || '';
  document.title = (TITLE[path] || '') + '｜AIコール';
  $('main').innerHTML = page(STATE); if (page.bind) page.bind(STATE); creditGuard(); header();
}
window.addEventListener('hashchange', () => route());
setInterval(pollServer, 15000); pollServer();

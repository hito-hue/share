// AIコール コンソール：トークスクリプト（一覧・会話の流れの編集・キーワード・よくある質問・設定・テスト通話）
// 台本の形式：scenes（場面）→ nodes（play＝話す部品／jump＝別の場面へ・切断）→ outs（キーワードごとの行き先）
// intents（キーワード＝正規表現の文のリスト）・knowledge（よくある質問）・settings.ratings（見込み度）・rules・event_rules
'use strict';
(function () {
  const SK = 'aicall-con-scripts', MK = 'aicall-con-scriptmeta', SHK = 'aicall-con-share';
  const SCENES = window.SCENES = { index: [], cache: {} };
  const overrides = () => load(SK, {});
  const meta = () => load(MK, {});
  const setMeta = (file, p) => { const m = meta(); m[file] = Object.assign(m[file] || {}, p); save(MK, m); };
  const OWN_RATINGS = () => Object.fromEntries(GRADES.map(([k, n]) => [GRADE_CODES[k], k + '｜' + n]));
  async function loadIndex() {
    let idx = [];
    try { idx = await (await fetch('scripts/index.json', { cache: 'no-cache' })).json(); } catch (e) { }
    const ov = overrides();
    Object.entries(ov).forEach(([file, sc]) => { const x = idx.find(i => i.file === file); if (!x) idx.push({ file, id: String(sc.id), name: sc.name, createdAt: sc._createdAt || '', source: 'custom' }); else x.name = sc.name; });
    SCENES.index = idx;
  }
  async function getScene(file) {
    const ov = overrides(); if (ov[file]) return JSON.parse(JSON.stringify(ov[file]));
    if (!SCENES.cache[file]) { const r = await fetch('scripts/' + file, { cache: 'no-cache' }); if (!r.ok) throw new Error('not found'); SCENES.cache[file] = await r.json(); }
    return JSON.parse(JSON.stringify(SCENES.cache[file]));
  }
  function putScene(file, sc) {
    const ov = overrides(); ov[file] = sc;
    try { save(SK, ov); } catch (e) { toast('保存できませんでした（ブラウザの保存容量がいっぱい）'); return false; }
    const i = SCENES.index.find(x => x.file === file); if (i) i.name = sc.name; else SCENES.index.push({ file, id: String(sc.id), name: sc.name, createdAt: sc._createdAt || ymdhms(new Date()), source: 'custom' });
    return true;
  }
  function download(name, obj) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 1)], { type: 'application/json' })); a.download = name; a.click(); }
  const nid = (sc, p) => { const all = [...sc.scenes.flatMap(f => f.nodes.map(n => n.id)), ...sc.scenes.flatMap(f => f.nodes.flatMap(n => (n.outs || []).map(o => o.id))), ...sc.scenes.flatMap(f => f.nodes.flatMap(n => (n.voices || []).map(v => v.id))), ...sc.scenes.map(f => f.id), ...sc.intents.map(i => i.id), ...(sc.knowledge || []).map(k => k.id)].filter(x => String(x).startsWith(p)).map(x => parseInt(String(x).slice(1), 10) || 0); return p + String(Math.max(0, ...all) + 1).padStart(5, '0'); };

  // ===== 台本を動かす仕組み（テスト通話用）=====
  function Engine(sc) {
    const N = {}, SCN = {}; sc.scenes.forEach(f => f.nodes.forEach(n => { N[n.id] = n; SCN[n.id] = f; }));
    const I = {}; sc.intents.forEach(i => I[i.id] = i);
    const rx = s => { try { return new RegExp(s, 'i'); } catch (e) { return { test: t => t.includes(s) }; } };
    const comp = new Map();
    const pats = it => { if (!comp.has(it)) comp.set(it, (it.sentences || []).filter(s => s && !/!!$/.test(s)).map(s => [s, rx(s)])); return comp.get(it); };
    const match = (it, t) => { for (const [s, r] of pats(it)) if (r.test(t)) return s; return null; };
    const g = (sc.settings && sc.settings.general) || {};
    const st = { cur: null, tags: [], transfer: false, ended: false, timeouts: 0 };
    function resolve(id, depth = 0) {
      const n = N[id]; if (!n || depth > 30) return { end: true, why: '行き先なし' };
      if (n.type === 'jump') {
        if (n.action === 'hangup') return { end: true, why: '切断' };
        const p = String(n.action_data || '').split(',')[1]; if (p) return resolve(p, depth + 1);
        return { end: true, why: '行き先なし' };
      }
      return { node: n };
    }
    function enter(n) {
      st.cur = n; if (n.tag) st.tags.push(n.tag); if (n.hmc_remind) st.transfer = true;
      const r = { say: (n.voices || []).map(v => v.text).join('\n'), voice: (n.voices || [])[0]?.voice || '', node: n, scene: SCN[n.id] };
      // 締めのセリフ（何を言われても切断に進むノード）は、話し終えたら切る
      const hang = o => { if (!N[o.target_id]) return false; const z = resolve(o.target_id); return z.end && z.why === '切断'; };
      const tg = (n.outs || []).filter(o => o.target_id && N[o.target_id]);
      const any = (n.outs || []).some(o => I[o.intent_id] && (I[o.intent_id].sentences || []).includes('.*') && hang(o));
      const faq = (n.outs || []).some(o => o.intent_id === '_knowledge');
      if (tg.length && tg.every(hang) && (any || !faq)) { st.ended = true; r.end = true; r.why = '話し終えて切断'; }
      return r;
    }
    function go(target, info) { const r = resolve(target); if (r.end) { st.ended = true; return Object.assign({ end: true, why: r.why }, info); } return Object.assign(enter(r.node), info); }
    function startNode(pro) {
      const mp = (sc.settings && sc.settings.multi_prologue) || {};
      const s = (pro && mp[pro]) || sc.settings?.start || '';
      const p = String(s).split(',')[1]; if (p && N[p]) return p;
      return (sc.scenes[0].nodes.find(n => n.type === 'play') || {}).id;
    }
    return {
      st,
      start(pro) { st.cur = null; st.tags = []; st.transfer = false; st.ended = false; st.timeouts = 0; return go(startNode(pro), { intent: '（通話開始）' }); },
      input(text) {
        const n = st.cur; if (!n || st.ended) return { end: true };
        const t = String(text || '').replace(/\s+/g, '');
        if (!t) { st.timeouts++; if (st.timeouts >= (g.max_timeouts || 3)) { st.ended = true; return { end: true, why: '無言が続いたので終了', intent: '（無言）' }; } const tv = (g.timeout_voices || [])[0]; return { say: tv ? tv.text : 'もしもし', voice: tv?.voice || '', node: n, scene: SCN[n.id], intent: '（無言）', stay: true }; }
        st.timeouts = 0;
        for (const o of n.outs || []) {
          if (String(o.intent_id).startsWith('_')) continue; const it = I[o.intent_id]; if (!it) continue;
          const m = match(it, t); if (m != null) return go(o.target_id, { intent: it.name, by: m });
        }
        if ((n.outs || []).some(o => o.intent_id === '_knowledge')) for (const k of sc.knowledge || []) {
          const m = match(k, t); if (m != null) { if (k.action === 'hangup') st.ended = true; return { say: (k.responses || []).map(r => r.text).join('\n'), voice: (k.responses || [])[0]?.voice || '', node: n, scene: SCN[n.id], intent: 'よくある質問：' + k.name, by: m, stay: true, end: k.action === 'hangup' }; }
        }
        const miss = (n.outs || []).find(o => o.intent_id === '_miss');
        if (miss && miss.target_id) return go(miss.target_id, { intent: '（どれにも当てはまらない）' });
        return { node: n, scene: SCN[n.id], intent: '（当てはまらない・待機）', stay: true, say: '' };
      },
      rating() {
        const R = (sc.settings && sc.settings.ratings) || {}; const labels = new Set(Object.values(R));
        let best = null;
        for (const t of st.tags) { if (labels.has(t)) best = t; for (const ru of sc.rules || []) if (ru.action === 'rate' && (ru.conditions || []).some(c => c.rule === 'sys:tags' && c.value === t) && R[ru.action_data]) best = R[ru.action_data]; }
        return best || (st.tags.length ? st.tags[st.tags.length - 1] : '');
      }
    };
  }

  // ===== スクリプト一覧 =====
  const P = {};
  P['/scene/setting'] = (s) => {
    const m = meta(); const q = (s.q || '').trim();
    const rows = SCENES.index.filter(x => !q || x.name.includes(q)).map(x => [`<a href="#/designer/${encodeURIComponent(x.file)}" style="color:var(--tx)"><b>${esc(x.name)}</b></a>${overrides()[x.file] ? ' <span class="tag o">編集済み</span>' : ''}`, m[x.file]?.published ? '<span class="tag g"><i style="background:#12a150"></i>公開中</span>' : '<span class="tag">下書き</span>', esc(x.createdAt || '-'),
      `<a class="btn sm pri" href="#/designer/${encodeURIComponent(x.file)}">編集</a> <button class="btn link" data-test="${esc(x.file)}">テスト通話</button><button class="btn link" data-pub="${esc(x.file)}">${m[x.file]?.published ? '公開をやめる' : '公開する'}</button><button class="btn link" data-rec="${esc(x.file)}">録音</button><button class="btn link" data-sms="${esc(x.file)}">SMS</button><button class="btn link" data-form="${esc(x.file)}">フォーム</button><button class="btn link" data-exp="${esc(x.file)}">書き出す</button>${x.source === 'custom' ? `<button class="btn link dng" data-del="${esc(x.file)}">削除</button>` : overrides()[x.file] ? `<button class="btn link dng" data-reset="${esc(x.file)}">元に戻す</button>` : ''}`]);
    const sp = `<div class="sp"><div class="lsearch"><input id="sQ2" placeholder="検索" value="${esc(q)}"></div>${SCENES.index.filter(x => !q || x.name.includes(q)).map(x => `<div class="lrow" data-open="${esc(x.file)}"><div class="av" style="background:${x.source === 'sample' ? '#14b8a6' : x.source === 'custom' ? '#e98a06' : '#06c755'}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v11H8l-4 4z"/><path d="M8 9h8M8 12h5"/></svg></div><div class="bd"><div class="nm">${esc(x.name)}</div><div class="ds">${m[x.file]?.published ? '公開中' : '下書き'}${overrides()[x.file] ? '・編集済み' : ''}・${esc(String(x.createdAt || '').slice(0, 10))}</div></div><div class="lmore" data-more="${esc(x.file)}" style="padding:10px 4px 10px 10px;color:#b0b4bb;font-size:20px;line-height:1">⋯</div></div>`).join('')}<button class="lbtn" onclick="document.getElementById('sNew').click()">＋ 新しく作る</button></div>`;
    return sp + '<div class="pc">' + ph('トークスクリプト', 'AIが話す台本。場面ごとに「相手の答え → 次に話すこと」をつないで作ります', `<input class="inp" id="sQ" placeholder="名前で探す" value="${esc(q)}"><label class="btn">JSONを読み込む<input type="file" id="sImp" accept=".json" hidden></label><button class="btn pri" id="sNew">＋ 新しく作る</button>`) + '</div>' +
      `<div class="card pc">${table(['名前', '状態', '作成日時', ''], rows, { total: rows.length })}<p class="note">「書き出す」で保存したJSONは、「JSONを読み込む」で別のブラウザに移せます。録音ファイルの置き場所は読み込みません（セリフの文字・分岐・キーワード・見込み度だけ）。</p></div>`;
  };
  P['/scene/setting'].bind = (s) => {
    $('sQ').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) route({ q: $('sQ').value }); };
    if ($('sQ2')) $('sQ2').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) route({ q: $('sQ2').value }); };
    document.querySelectorAll('[data-open]').forEach(r => r.onclick = e => { if (e.target.closest('[data-more]')) return; location.hash = '#/designer/' + encodeURIComponent(r.dataset.open); });
    document.querySelectorAll('[data-more]').forEach(b => b.onclick = () => { const f = b.dataset.more; const x = SCENES.index.find(i => i.file === f) || {}; const A = [['test', 'テスト通話'], ['pub', meta()[f]?.published ? '下書きに戻す' : '公開する'], ['rec', '録音を聞く'], ['sms', 'SMSの文面'], ['form', '聞き取りフォームを付ける'], ['exp', '書き出す']].concat(x.source === 'custom' ? [['del', '削除']] : overrides()[f] ? [['reset', '元に戻す']] : []);
      modal(x.name || '', A.map(([k, l]) => `<div class="lrow" data-act="${k}" style="padding:13px 4px"><div class="bd"><div class="nm" style="font-weight:600;${k === 'del' || k === 'reset' ? 'color:#e5484d' : ''}">${l}</div></div></div>`).join(''));
      document.querySelectorAll('[data-act]').forEach(r => r.onclick = () => { $('mask').classList.remove('show'); const el = document.querySelector(`.pc [data-${r.dataset.act}="${CSS.escape(f)}"]`); if (el) el.click(); }); });
    $('sNew').onclick = () => modal('トークスクリプトを新しく作る', `<div class="fi"><label class="req">名前</label><input class="inp" id="nN" value="新しいトークスクリプト"></div><div class="fi"><label>もとにする台本</label><select class="inp" id="nT"><option value="">白紙（あいさつだけ）</option>${SCENES.index.map(x => `<option value="${esc(x.file)}">${esc(x.name)} をコピー</option>`).join('')}</select></div>`, async () => {
      const name = $('nN').value.trim() || '新しいトークスクリプト'; const tpl = $('nT').value; const file = 'custom-' + Date.now() + '.json';
      const sc = tpl ? await getScene(tpl) : { version: '2.2', scenes: [{ id: 'F00001', name: 'あいさつ', nodes: [{ id: 'P00001', name: 'あいさつ', type: 'play', tag: '', voices: [{ id: 'V00001', text: 'お忙しいところ失礼いたします。', voice: '' }], outs: [{ id: 'O00001', intent_id: '_knowledge' }, { id: 'O00002', intent_id: '_miss', target_id: '' }], top: 100, left: 520, can_break: true, hmc_remind: false }] }], intents: [], knowledge: [], rules: [], event_rules: [], settings: { ratings: OWN_RATINGS(), general: { input_timeout: 8000, max_timeouts: 3, max_talk_time: 600, call_timeout: 30, is_record: true, timeout_voices: [{ id: 'V09999', text: 'もしもし、聞こえますでしょうか。', voice: '' }] }, tts: { engine: 'elevenlabs', speed: 50, volume: 50, pitch: 0 }, transfer: { transfer_timeout: 5 } } };
      sc.id = 90000 + Math.floor(Math.random() * 9999); sc.name = name; sc.source = 'custom'; sc._createdAt = ymdhm(new Date());
      if (putScene(file, sc)) location.hash = '#/designer/' + encodeURIComponent(file);
    }, '作る');
    $('sImp').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      try {
        let raw = JSON.parse(await f.text()); if (raw.data && raw.data.sceneJson) raw = JSON.parse(raw.data.sceneJson);
        if (!raw.scenes || !raw.intents) throw new Error('台本の形式ではありません');
        const strip = o => { if (Array.isArray(o)) o.forEach(strip); else if (o && typeof o === 'object') for (const k of Object.keys(o)) { if (k === 'voice' && typeof o[k] === 'string' && !/^audio\//.test(o[k])) o[k] = ''; else strip(o[k]); } };
        strip(raw); if (raw.settings?.asr) delete raw.settings.asr.app_id; raw.source = 'custom'; raw._createdAt = ymdhm(new Date());
        if (putScene('custom-' + Date.now() + '.json', raw)) { route(s); toast('読み込みました：' + raw.name); }
      } catch (err) { toast('読み込めませんでした：' + err.message); }
    };
    document.querySelectorAll('[data-test]').forEach(b => b.onclick = () => { sessionStorage.setItem('aicall-con-tab', JSON.stringify({ file: b.dataset.test, tab: 6 })); location.hash = '#/designer/' + encodeURIComponent(b.dataset.test); });
    document.querySelectorAll('[data-pub]').forEach(b => b.onclick = () => { const f = b.dataset.pub; setMeta(f, { published: !meta()[f]?.published }); toast(meta()[f].published ? '公開しました（タスクで使えます）' : '下書きに戻しました'); route(s); });
    document.querySelectorAll('[data-exp]').forEach(b => b.onclick = async () => { const sc = await getScene(b.dataset.exp); download((sc.name || 'script') + '.json', sc); });
    document.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { if (!confirm('このトークスクリプトを削除しますか？')) return; const ov = overrides(); delete ov[b.dataset.del]; save(SK, ov); SCENES.index = SCENES.index.filter(x => x.file !== b.dataset.del); route(s); });
    document.querySelectorAll('[data-reset]').forEach(b => b.onclick = () => { if (!confirm('編集した内容を消して、元の台本に戻しますか？')) return; const ov = overrides(); delete ov[b.dataset.reset]; save(SK, ov); loadIndex().then(() => route(s)); });
    document.querySelectorAll('[data-rec]').forEach(b => b.onclick = async () => {
      const sc = await getScene(b.dataset.rec); const vs = []; sc.scenes.forEach(f => f.nodes.forEach(n => (n.voices || []).forEach(v => vs.push([f.name, n.name, v])))); (sc.knowledge || []).forEach(k => (k.responses || []).forEach(v => vs.push(['よくある質問', k.name, v])));
      modal('録音（' + sc.name + '）', `<p class="hint" style="margin-top:0">セリフごとの録音です。▶があるものは録音済み（伊藤の声）。ないものはブラウザの読み上げで試せます。</p>${table(['場面', '部品', 'セリフ', ''], vs.map(([a, n, v]) => [esc(a), esc(n), `<div style="white-space:pre-wrap;max-width:300px">${esc(v.text)}</div>`, v.voice ? `<button class="btn sm" data-play="${esc(v.voice)}">▶ 録音</button>` : '<span class="tag">録音なし</span>']), { wrap: true })}`);
      document.querySelectorAll('[data-play]').forEach(p => p.onclick = () => new Audio(p.dataset.play).play().catch(() => toast('再生できませんでした')));
    });
    document.querySelectorAll('[data-sms]').forEach(b => b.onclick = () => { const f = b.dataset.sms; const mm = meta()[f] || {};
      modal('SMSの文面', `<div class="fi"><label>通話のあと</label><textarea class="inp" id="smsE" style="min-height:110px">${esc(mm.sms_end ?? '先ほどはお電話ありがとうございました。資料はこちらからご覧いただけます。\nhttps://（資料のリンク）\n配信停止をご希望の方は「停止」とご返信ください。')}</textarea></div><div class="fi"><label>お知らせ</label><textarea class="inp" id="smsN">${esc(mm.sms_notice ?? '【ご案内】{会社名}様、本日お電話いたしました件のご連絡です。')}</textarea></div><p class="hint">送るのは同意をもらった携帯あてだけです（特定電子メール法）。いまは文面の保存だけで、送るのは担当者のスマホから人の手で行います。</p>`, () => { setMeta(f, { sms_end: $('smsE').value, sms_notice: $('smsN').value }); toast('保存しました'); }); });
    document.querySelectorAll('[data-form]').forEach(b => b.onclick = () => { const f = b.dataset.form; const forms = load(LSK.forms); modal('聞き取りフォームを付ける', `<div class="fi"><label>フォーム</label><select class="inp" id="bf"><option value="">（付けない）</option>${forms.map(x => `<option value="${esc(x.id)}" ${meta()[f]?.form == x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>${forms.length ? '' : '<p class="hint">先に「聞き取りフォーム」でフォームを作ってください。</p>'}`, () => { setMeta(f, { form: $('bf').value }); toast('保存しました'); }); });
  };

  P['/scene/intent'] = (s) => {
    const file = s.file || (SCENES.index[0] || {}).file;
    return ph('キーワード', '相手の言葉を聞き分けるためのキーワード（台本ごと）', `<select class="inp" id="kS">${SCENES.index.map(x => `<option value="${esc(x.file)}" ${x.file === file ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select><a class="btn pri" href="#/designer/${encodeURIComponent(file || '')}">台本で編集する</a>`) + `<div class="card" id="kBody"><p class="hint">読み込み中…</p></div>`;
  };
  P['/scene/intent'].bind = async (s) => {
    $('kS').onchange = e => route({ ...s, file: e.target.value });
    if (!SCENES.index.length) { $('kBody').innerHTML = table(['キーワード'], []); return; }
    const sc = await getScene(s.file || SCENES.index[0].file);
    $('kBody').innerHTML = table(['キーワード', '文の数', '例（上ほど優先して判定）'], sc.intents.map(i => [`<b>${esc(i.name)}</b>`, (i.sentences || []).length, `<span class="hint" style="font-size:12.5px">${esc((i.sentences || []).slice(0, 5).join(' ／ '))}</span>`]), { total: sc.intents.length });
  };

  P['/scene/share'] = () => {
    const sh = load(SHK);
    return ph('共有ルール', '決めた見込み度になった通話を、決めた担当者に自動で知らせます', `<button class="btn pri" id="shNew">＋ ルールを作る</button>`) + `<div class="card">${table(['トークスクリプト', '見込み度', '知らせる担当者', ''], sh.map((x, i) => [esc(x.script), gradeTag(x.rating), esc(x.user), `<button class="btn link dng" data-shd="${i}">削除</button>`]))}</div>`;
  };
  P['/scene/share'].bind = () => {
    $('shNew').onclick = () => modal('共有ルールを作る', `<div class="fi"><label>トークスクリプト</label><select class="inp" id="shS">${SCENES.index.map(x => `<option>${esc(x.name)}</option>`).join('')}</select></div><div class="fi"><label>見込み度</label><select class="inp" id="shR">${GRADES.map(g => `<option>${esc(g[0] + '｜' + g[1])}</option>`).join('')}</select></div><div class="fi"><label>知らせる担当者</label><select class="inp" id="shU">${users().map(u => `<option>${esc(u.name)}</option>`).join('')}</select></div>`, () => { const sh = load(SHK); sh.push({ id: sh.length + 1, script: $('shS').value, rating: $('shR').value, user: $('shU').value }); save(SHK, sh); route(); }, '作る');
    document.querySelectorAll('[data-shd]').forEach(b => b.onclick = () => { const sh = load(SHK); sh.splice(+b.dataset.shd, 1); save(SHK, sh); route(); });
  };

  // ===== 会話の流れの編集 =====
  let D = null; // { file, sc, flow, sel, dirty, tab, dial }
  async function designer(file, s) {
    if (!D || D.file !== file) { $('main').innerHTML = '<div class="dpage"><div class="card">読み込み中…</div></div>'; try { D = { file, sc: await getScene(file), flow: 0, sel: null, dirty: false, tab: 0 }; } catch (e) { $('main').innerHTML = '<div class="dpage"><div class="card">トークスクリプトが見つかりません。<a href="#/scene/setting">一覧へ戻る</a></div></div>'; return; } }
    if (s.tab != null) D.tab = s.tab;
    try { const t = JSON.parse(sessionStorage.getItem('aicall-con-tab') || 'null'); if (t && t.file === file) { sessionStorage.removeItem('aicall-con-tab'); D.tab = t.tab; } } catch (e) { }
    try { const dl = JSON.parse(sessionStorage.getItem('aicall-con-dial') || 'null'); if (dl && dl.file === file) { sessionStorage.removeItem('aicall-con-dial'); D.dial = dl; D.tab = 6; } } catch (e) { }
    const T = ['会話の流れ', '通話の設定', 'キーワード', 'よくある質問', 'つながらない時', '自動ルール', 'テスト通話'];
    $('main').innerHTML = `<div class="dz"><div class="dtabs">${T.map((t, i) => `<a class="${i === D.tab ? 'on' : ''}" data-dt="${i}">${t}</a>`).join('')}<span class="nm"><b>${esc(D.sc.name)}</b>${D.dirty ? '<span class="tag o">未保存</span>' : ''}<button class="btn sm" id="dExp">書き出す</button><a class="btn sm" href="#/scene/setting">一覧へ</a></span></div><div class="body" id="dBody"></div></div>`;
    document.querySelectorAll('[data-dt]').forEach(a => a.onclick = () => { D.tab = +a.dataset.dt; designer(file, {}); });
    $('dExp').onclick = () => download((D.sc.name || 'script') + '.json', D.sc);
    [flowView, processView, kwView, faqView, offlineView, eventView, debugView][D.tab]();
  }
  function markDirty() { if (!D.dirty) { D.dirty = true; const nm = document.querySelector('.dtabs .nm b'); if (nm && !document.querySelector('.dtabs .nm .tag')) nm.insertAdjacentHTML('afterend', '<span class="tag o">未保存</span>'); } }
  function saveD() { if (putScene(D.file, D.sc)) { D.dirty = false; toast('保存しました'); const t = document.querySelector('.dtabs .nm .tag'); if (t) t.remove(); } }
  const startOf = () => { const mp = D.sc.settings?.multi_prologue || {}; return D.sc.settings?.start || Object.values(mp)[0] || (D.sc.scenes[0].id + ',' + (D.sc.scenes[0].nodes.find(n => n.type === 'play') || {}).id); };
  function nodeName(id) { for (const f of D.sc.scenes) for (const n of f.nodes) if (n.id === id) return [f, n]; return [null, null]; }
  const intentName = id => id === '_miss' ? 'それ以外' : (D.sc.intents.find(i => i.id === id) || {}).name || id;

  function flowView() {
    const f = D.sc.scenes[D.flow] || D.sc.scenes[0]; const start = startOf();
    const nodeHtml = n => {
      const isStart = start === f.id + ',' + n.id; const pos = `left:${+n.left || 0}px;top:${+n.top || 0}px`;
      const icons = `<div class="ic"><span data-a="dup" title="複製">⧉</span><span data-a="edit" title="編集">✎</span><span data-a="del" title="削除">✕</span>${n.type === 'jump' ? '' : '<span data-a="play" title="声を聞く">▶</span>'}</div>`;
      if (n.type === 'jump') {
        let to = '<b>電話を切る</b>'; if (n.action !== 'hangup') { const p = String(n.action_data || '').split(','); const [tf, tn] = nodeName(p[1]); to = tf && tn && tf.name === tn.name ? `場面「<b>${esc(tf.name)}</b>」へ` : `場面「<b>${esc(tf ? tf.name : '?')}</b>」の ${esc(tn ? tn.name : '?')} へ`; }
        return `<div class="nd jump ${n.action === 'hangup' ? 'hang' : ''} ${D.sel === n.id ? 'sel' : ''}" data-n="${esc(n.id)}" style="${pos}"><div class="nh">${esc(n.name)}${icons}</div><div class="go">→ ${to}</div></div>`;
      }
      const outs = (n.outs || []).filter(o => o.intent_id !== '_knowledge');
      const toName = id => { const t = f.nodes.find(x => x.id === id); if (!t) return '（つながっていない）'; if (t.type !== 'jump') return t.name; if (t.action === 'hangup') return '電話を切る'; const [tf] = nodeName(String(t.action_data || '').split(',')[1]); return tf ? '場面「' + tf.name + '」' : t.name; };
      return `<div class="nd ${n.hmc_remind ? 'hmc' : ''} ${D.sel === n.id ? 'sel' : ''}" data-n="${esc(n.id)}" style="${pos}"><div class="nh">${esc(n.name)} ${isStart ? '<span class="st">最初</span>' : '<a data-a="start">最初にする</a>'}${icons}</div><div class="tx">${esc((n.voices || []).map(v => v.text).join('\n'))}</div><div class="outs">${outs.map(o => `<span class="${o.intent_id === '_miss' ? 'miss' : ''}" data-o="${esc(o.id)}">${esc(intentName(o.intent_id))}<em class="to">→ ${esc(toName(o.target_id))}</em></span>`).join('')}</div>${n.tag ? `<span class="tg">${gradeTag(n.tag)}</span>` : ''}</div>`;
    };
    $('dBody').innerHTML = `<div class="flows"><button class="add" id="fAdd">＋ 場面を追加</button><div class="fl">${D.sc.scenes.map((x, i) => `<div class="${i === D.flow ? 'on' : ''}" data-f="${i}" data-no="${i + 1}">${esc(x.name)}</div>`).join('')}</div></div>
    <div class="cwrap"><div class="tool"><div id="addP"><i>＋</i>話す部品</div><div id="addJ"><i>↪</i>移動・切断</div></div><button class="savebtn" id="dSave">保存する</button><div class="canvas" id="cvs"><div class="cv" id="cv"><svg class="links" id="links"></svg>${f.nodes.map(nodeHtml).join('')}</div></div></div>`;
    const cv = $('cv'); cv.style.width = Math.max(1600, ...f.nodes.map(n => (+n.left || 0) + 480)) + 'px'; cv.style.height = Math.max(1200, ...f.nodes.map(n => (+n.top || 0) + 420)) + 'px';
    document.querySelectorAll('[data-f]').forEach(d => d.onclick = () => { D.flow = +d.dataset.f; D.sel = null; flowView(); });
    $('fAdd').onclick = () => { const name = prompt('場面の名前', '新しい場面'); if (!name) return; const id = nid(D.sc, 'F'); const pid = nid(D.sc, 'P'); D.sc.scenes.push({ id, name, nodes: [{ id: pid, name, type: 'play', tag: '', voices: [{ id: nid(D.sc, 'V'), text: '', voice: '' }], outs: [{ id: nid(D.sc, 'O'), intent_id: '_knowledge' }], top: 100, left: 520, can_break: true, hmc_remind: false }] }); D.flow = D.sc.scenes.length - 1; markDirty(); flowView(); };
    $('addP').onclick = () => { const id = nid(D.sc, 'P'); const o1 = nid(D.sc, 'O'); f.nodes.push({ id, name: '新しい部品', type: 'play', tag: '', voices: [{ id: nid(D.sc, 'V'), text: '', voice: '' }], outs: [{ id: o1, intent_id: '_knowledge' }, { id: o1 + 'm', intent_id: '_miss', target_id: '' }], top: 240, left: 560, can_break: true, hmc_remind: false }); markDirty(); D.sel = id; flowView(); editNode(id); };
    $('addJ').onclick = () => { const id = nid(D.sc, 'J'); f.nodes.push({ id, name: '電話を切る', type: 'jump', action: 'hangup', action_data: '', tag: '', voices: [], outs: [], top: 240, left: 1100 }); markDirty(); D.sel = id; flowView(); editNode(id); };
    $('dSave').onclick = saveD;
    cv.querySelectorAll('.nd').forEach(el => {
      const n = f.nodes.find(x => x.id === el.dataset.n);
      el.addEventListener('mousedown', e => {
        if (e.target.closest('[data-a]')) return; e.preventDefault();
        const sx = e.clientX, sy = e.clientY, ox = +n.left || 0, oy = +n.top || 0; let moved = false;
        const mv = ev => { const dx = ev.clientX - sx, dy = ev.clientY - sy; if (Math.abs(dx) + Math.abs(dy) > 3) moved = true; n.left = Math.max(0, ox + dx); n.top = Math.max(0, oy + dy); el.style.left = n.left + 'px'; el.style.top = n.top + 'px'; drawLinks(f); };
        const up = () => { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); if (moved) markDirty(); else { D.sel = n.id; cv.querySelectorAll('.nd').forEach(x => x.classList.toggle('sel', x === el)); editNode(n.id); } };
        document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
      });
      el.querySelectorAll('[data-a]').forEach(a => a.onclick = e => {
        e.stopPropagation(); const act = a.dataset.a;
        if (act === 'edit') editNode(n.id);
        if (act === 'start') { D.sc.settings = D.sc.settings || {}; D.sc.settings.start = f.id + ',' + n.id; D.sc.settings.multi_prologue = {}; markDirty(); flowView(); }
        if (act === 'del') { if (!confirm('「' + n.name + '」を削除しますか？')) return; f.nodes = f.nodes.filter(x => x.id !== n.id); f.nodes.forEach(x => (x.outs || []).forEach(o => { if (o.target_id === n.id) o.target_id = ''; })); markDirty(); flowView(); }
        if (act === 'dup') { const c = JSON.parse(JSON.stringify(n)); c.id = nid(D.sc, n.type === 'jump' ? 'J' : 'P'); c.left = (+n.left || 0) + 40; c.top = (+n.top || 0) + 40; const ob = nid(D.sc, 'O'); (c.outs || []).forEach((o, i) => o.id = ob + '_' + i); f.nodes.push(c); markDirty(); flowView(); }
        if (act === 'play') speak(n.voices && n.voices[0]);
      });
    });
    requestAnimationFrame(() => drawLinks(f));
  }
  function drawLinks(f) {
    const cv = $('cv'), svg = $('links'); if (!cv || !svg) return; const base = cv.getBoundingClientRect(); let h = '';
    for (const n of f.nodes) for (const o of n.outs || []) {
      if (!o.target_id) continue; const src = cv.querySelector(`[data-n="${CSS.escape(n.id)}"] [data-o="${CSS.escape(o.id)}"]`), dst = cv.querySelector(`[data-n="${CSS.escape(o.target_id)}"]`); if (!src || !dst) continue;
      const a = src.getBoundingClientRect(), b = dst.getBoundingClientRect();
      const x1 = a.left + a.width / 2 - base.left, y1 = a.bottom + 4 - base.top, x2 = b.left + b.width / 2 - base.left, y2 = b.top - base.top;
      const dy = Math.max(60, Math.abs(y2 - y1) / 2); const col = o.intent_id === '_miss' ? '#b4b9c6' : '#5fd893';
      h += `<path d="M${x1},${y1} C${x1},${y1 + dy} ${x2},${y2 - dy} ${x2},${y2}" fill="none" stroke="${col}" stroke-width="1.5" opacity=".85"${o.intent_id === '_miss' ? ' stroke-dasharray="4 4"' : ''}/><circle cx="${x2}" cy="${y2}" r="4" fill="#fff" stroke="${col}" stroke-width="1.5"/>`;
    }
    svg.innerHTML = h;
  }
  function speak(v) {
    if (!v) return; if (v.voice && /^audio\//.test(v.voice)) return new Audio(v.voice).play().catch(() => toast('再生できませんでした'));
    if ('speechSynthesis' in window) { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(String(v.text || '').replace(/[(（][^)）]*[)）]/g, '')); u.lang = 'ja-JP'; u.rate = 1.1; speechSynthesis.speak(u); }
  }
  function editNode(id) {
    const f = D.sc.scenes[D.flow]; const n = f.nodes.find(x => x.id === id); if (!n) return;
    const dr = $('drawer'); const R = Object.values(D.sc.settings?.ratings || {});
    const nodeOpts = sel => `<option value="">（つながない）</option>` + f.nodes.filter(x => x.id !== n.id).map(x => `<option value="${esc(x.id)}" ${sel === x.id ? 'selected' : ''}>${x.type === 'jump' ? '↪ ' : ''}${esc(x.name)}</option>`).join('');
    if (n.type === 'jump') {
      const p = String(n.action_data || '').split(',');
      dr.innerHTML = `<div class="dh">移動・切断<span class="x" id="drx">✕</span></div><div class="db"><div class="fi"><label>名前</label><input class="inp" id="jN" value="${esc(n.name)}"></div><div class="fi"><label>動き</label><select class="inp" id="jA"><option value="jump" ${n.action !== 'hangup' ? 'selected' : ''}>別の場面へ進む</option><option value="hangup" ${n.action === 'hangup' ? 'selected' : ''}>電話を切る</option></select></div><div class="fi"><label>場面</label><select class="inp" id="jF">${D.sc.scenes.map(x => `<option value="${esc(x.id)}" ${x.id === p[0] ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div><div class="fi"><label>部品</label><select class="inp" id="jP"></select></div></div><div class="df"><button class="btn" id="drc">閉じる</button><button class="btn pri" id="drs">反映する</button></div>`;
      const fillP = () => { const sf = D.sc.scenes.find(x => x.id === $('jF').value); $('jP').innerHTML = (sf ? sf.nodes.filter(x => x.type === 'play') : []).map(x => `<option value="${esc(x.id)}" ${x.id === p[1] ? 'selected' : ''}>${esc(x.name)}</option>`).join(''); };
      fillP(); $('jF').onchange = fillP;
      $('drs').onclick = () => { n.name = $('jN').value.trim() || n.name; n.action = $('jA').value; n.action_data = n.action === 'hangup' ? '' : $('jF').value + ',' + $('jP').value; markDirty(); flowView(); editNode(id); };
    } else {
      const ints = D.sc.intents.map(i => [i.id, i.name]).concat([['_miss', 'それ以外（当てはまらない）']]);
      const outs = (n.outs || []).filter(o => o.intent_id !== '_knowledge');
      dr.innerHTML = `<div class="dh">話す部品<span class="x" id="drx">✕</span></div><div class="db">
      <div class="fi"><label>名前</label><input class="inp" id="pN" value="${esc(n.name)}"></div>
      ${(n.voices && n.voices.length ? n.voices : [{ text: '' }]).map((v, i) => `<div class="fi"><label>セリフ${(n.voices || []).length > 1 ? i + 1 : ''}</label><textarea class="inp" data-v="${i}" style="min-height:110px">${esc(v.text)}</textarea></div>`).join('')}
      <div class="fi"><label>見込み度</label><select class="inp" id="pT"><option value="">（付けない）</option>${[...new Set(R.concat(n.tag ? [n.tag] : []))].map(r => `<option ${r === n.tag ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select></div>
      <div class="fi"><label>動き</label><div style="display:flex;flex-direction:column;gap:4px"><label><input type="checkbox" id="pH" ${n.hmc_remind ? 'checked' : ''}> 担当者に知らせる（転送）</label><label><input type="checkbox" id="pB" ${n.can_break ? 'checked' : ''}> 話の途中で割り込みOK</label><label><input type="checkbox" id="pK" ${(n.outs || []).some(o => o.intent_id === '_knowledge') ? 'checked' : ''}> よくある質問に答える</label></div></div>
      <div style="font-weight:600;margin:14px 0 8px">相手の答え → 次の部品<span class="hint" style="font-weight:400">（上から順に判定）</span></div>
      <table class="otbl"><tbody>${outs.map((o, i) => `<tr><td><select class="inp" data-oi="${i}">${ints.map(([k, v]) => `<option value="${esc(k)}" ${k === o.intent_id ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></td><td><select class="inp" data-ot="${i}">${nodeOpts(o.target_id)}</select></td><td style="width:36px"><button class="btn link dng" data-or="${i}">✕</button></td></tr>`).join('')}</tbody></table>
      <button class="btn sm" id="oAdd" style="margin-top:10px">＋ 分かれ道を追加</button></div><div class="df"><button class="btn" id="drc">閉じる</button><button class="btn pri" id="drs">反映する</button></div>`;
      const collect = () => {
        n.name = $('pN').value.trim() || n.name; n.voices = n.voices && n.voices.length ? n.voices : [{ id: nid(D.sc, 'V'), text: '', voice: '' }]; document.querySelectorAll('[data-v]').forEach(t => { n.voices[+t.dataset.v].text = t.value; }); n.tag = $('pT').value; n.hmc_remind = $('pH').checked; n.can_break = $('pB').checked;
        const no = []; if ($('pK').checked) no.push({ id: ((n.outs || []).find(o => o.intent_id === '_knowledge') || {}).id || nid(D.sc, 'O'), intent_id: '_knowledge' });
        const ob = nid(D.sc, 'O'); document.querySelectorAll('[data-oi]').forEach(s => { const i = +s.dataset.oi; no.push({ id: outs[i] ? outs[i].id : ob + '_' + i, intent_id: s.value, target_id: document.querySelector(`[data-ot="${i}"]`).value, conditions: [], force_break: true }); });
        n.outs = no.filter(o => o.intent_id !== '_miss').concat(no.filter(o => o.intent_id === '_miss'));
      };
      $('oAdd').onclick = () => { collect(); n.outs.push({ id: nid(D.sc, 'O'), intent_id: D.sc.intents[0]?.id || '_miss', target_id: '' }); markDirty(); editNode(id); };
      document.querySelectorAll('[data-or]').forEach(b => b.onclick = () => { collect(); const o = outs[+b.dataset.or]; n.outs = n.outs.filter(x => x.id !== o.id); markDirty(); editNode(id); });
      $('drs').onclick = () => { collect(); markDirty(); flowView(); editNode(id); };
    }
    dr.classList.add('show'); $('drx').onclick = $('drc').onclick = () => dr.classList.remove('show');
  }
  function pageWrap(h) { $('dBody').innerHTML = `<div class="dpage">${h}</div>`; }
  function processView() {
    const s = D.sc.settings = D.sc.settings || {}; const g = s.general = s.general || {}; const t = s.tts = s.tts || {}; const tr = s.transfer = s.transfer || {}; const R = s.ratings = s.ratings || {};
    pageWrap(`<div class="card"><h3>通話の設定</h3><div style="max-width:720px">
    <div class="fi"><label>返事を待つ時間</label><div><input class="inp" id="g1" style="width:100px;min-width:0" value="${(g.input_timeout || 8000) / 1000}"> 秒（黙っていたら下のセリフ）</div></div>
    <div class="fi"><label>無言のときのセリフ</label><input class="inp" id="g5" value="${esc((g.timeout_voices || [])[0]?.text || 'もしもし')}"></div>
    <div class="fi"><label>無言で切るまで</label><div><input class="inp" id="g2" style="width:100px;min-width:0" value="${g.max_timeouts || 3}"> 回</div></div>
    <div class="fi"><label>通話の上限</label><div><input class="inp" id="g3" style="width:100px;min-width:0" value="${g.max_talk_time || 600}"> 秒</div></div>
    <div class="fi"><label>呼び出し時間</label><div><input class="inp" id="g4" style="width:100px;min-width:0" value="${g.call_timeout || 30}"> 秒（出なければ「つながらず」）</div></div>
    <div class="fi"><label>録音</label><label><input type="checkbox" id="g6" ${g.is_record !== false ? 'checked' : ''}> 通話を録音する</label></div>
    <div class="fi"><label>声</label><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><select class="inp" id="t1">${['elevenlabs', '録音のみ', 'ブラウザの読み上げ'].map(x => `<option ${t.engine === x ? 'selected' : ''}>${x}</option>`).join('')}</select><span class="hint">速さ</span><input class="inp" id="t2" style="width:70px;min-width:0" value="${t.speed ?? 50}"><span class="hint">音量</span><input class="inp" id="t3" style="width:70px;min-width:0" value="${t.volume ?? 50}"></div></div>
    <div class="fi"><label>転送を待つ時間</label><div><input class="inp" id="tr1" style="width:100px;min-width:0" value="${tr.transfer_timeout ?? 5}"> 秒</div></div>
    <div class="fi"><label></label><div><button class="btn pri" id="pSv">保存する</button></div></div></div></div>
    <div class="card"><h3>見込み度<small>部品に付けた見込み度が、そのまま通話の結果になります</small><span class="r"><button class="btn sm" id="rAdd">＋ 追加</button></span></h3>${table(['点数', '見込み度', '使っている部品', ''], Object.entries(R).sort((a, b) => +b[0] - +a[0]).map(([c, l]) => [c, `<input class="inp" data-rl="${esc(c)}" value="${esc(l)}" style="min-width:260px">`, D.sc.scenes.reduce((a, f) => a + f.nodes.filter(n => n.tag === l).length, 0), `<button class="btn link dng" data-rd="${esc(c)}">削除</button>`]))}</div>`);
    $('pSv').onclick = () => { g.input_timeout = (+$('g1').value || 8) * 1000; g.max_timeouts = +$('g2').value || 3; g.max_talk_time = +$('g3').value || 600; g.call_timeout = +$('g4').value || 30; g.timeout_voices = [Object.assign((g.timeout_voices || [])[0] || { id: 'V09999', voice: '' }, { text: $('g5').value })]; g.is_record = $('g6').checked; t.engine = $('t1').value; t.speed = +$('t2').value; t.volume = +$('t3').value; tr.transfer_timeout = +$('tr1').value;
      document.querySelectorAll('[data-rl]').forEach(i => R[i.dataset.rl] = i.value); saveD(); };
    $('rAdd').onclick = () => { const c = prompt('点数（大きいほど見込みが高い）', '60'); if (!c) return; const l = prompt('見込み度の名前', 'D｜新しい分類'); if (!l) return; R[c] = l; markDirty(); processView(); };
    document.querySelectorAll('[data-rd]').forEach(b => b.onclick = () => { delete R[b.dataset.rd]; markDirty(); processView(); });
  }
  function kwView() {
    pageWrap(`<div class="card"><h3>キーワード<small>相手の言葉に1つでも当てはまれば、そのキーワードとして分かれます</small><span class="r"><button class="btn pri sm" id="kAdd">＋ キーワードを追加</button></span></h3>${table(['キーワード', '文の数', '例（正規表現）', '使っている分かれ道', ''], D.sc.intents.map((i, x) => [`<b>${esc(i.name)}</b>`, (i.sentences || []).length, `<span class="hint" style="font-size:12.5px">${esc((i.sentences || []).slice(0, 5).join(' ／ '))}</span>`, D.sc.scenes.reduce((a, f) => a + f.nodes.reduce((b, n) => b + (n.outs || []).filter(o => o.intent_id === i.id).length, 0), 0), `<button class="btn link" data-ke="${x}">編集</button><button class="btn link dng" data-kd="${x}">削除</button>`]), { total: D.sc.intents.length })}
    <p class="note">文は1行に1つ。正規表現が使えます（例：<code>いら(ない|ん)</code>＝「いらない」「いらん」）。</p></div>`);
    const edit = (i) => { const it = i == null ? { id: nid(D.sc, 'I'), name: '', sentences: [], key_words: '' } : D.sc.intents[i];
      modal(i == null ? 'キーワードを追加' : 'キーワードを編集', `<div class="fi"><label class="req">名前</label><input class="inp" id="kN" value="${esc(it.name)}"></div><div class="fi"><label>文（1行に1つ）</label><textarea class="inp" id="kT" style="min-height:240px">${esc((it.sentences || []).join('\n'))}</textarea></div><div class="fi"><label>試す</label><div><input class="inp" id="kTry" placeholder="相手の言葉を入れると、当てはまるか分かります" style="width:100%"><div class="hint" id="kRes" style="margin-top:6px"></div></div></div>`, () => {
        it.name = $('kN').value.trim(); if (!it.name) return false; it.sentences = $('kT').value.split('\n').map(x => x.trim()).filter(Boolean); if (i == null) D.sc.intents.push(it); markDirty(); kwView(); });
      $('kTry').oninput = () => { const t = $('kTry').value.replace(/\s+/g, ''); const hit = $('kT').value.split('\n').map(x => x.trim()).filter(Boolean).find(s => { try { return new RegExp(s, 'i').test(t); } catch (e) { return t.includes(s); } }); $('kRes').textContent = t ? (hit ? '当てはまる：' + hit : '当てはまらない') : ''; };
    };
    $('kAdd').onclick = () => edit(null);
    document.querySelectorAll('[data-ke]').forEach(b => b.onclick = () => edit(+b.dataset.ke));
    document.querySelectorAll('[data-kd]').forEach(b => b.onclick = () => { const it = D.sc.intents[+b.dataset.kd]; if (!confirm('「' + it.name + '」を削除しますか？（分かれ道からも外れます）')) return; D.sc.intents.splice(+b.dataset.kd, 1); D.sc.scenes.forEach(f => f.nodes.forEach(n => n.outs = (n.outs || []).filter(o => o.intent_id !== it.id))); markDirty(); kwView(); });
  }
  function faqView() {
    const K = D.sc.knowledge = D.sc.knowledge || [];
    pageWrap(`<div class="card"><h3>よくある質問<small>会話のどこで聞かれても答えて、元の話に戻ります</small><span class="r"><button class="btn pri sm" id="qAdd">＋ 追加</button></span></h3>${table(['質問', '聞かれ方（例）', '答え', '答えたあと', ''], K.map((k, i) => [`<b>${esc(k.name)}</b>`, `<span class="hint" style="font-size:12.5px">${esc((k.sentences || []).slice(0, 3).join(' ／ '))}</span>`, `<div style="white-space:pre-wrap;max-width:420px">${esc((k.responses || []).map(r => r.text).join('\n'))}</div>`, k.action === 'hangup' ? '電話を切る' : '元の話に戻る', `<button class="btn link" data-qe="${i}">編集</button><button class="btn link dng" data-qd="${i}">削除</button>`]), { wrap: true })}</div>`);
    const edit = i => { const k = i == null ? { id: nid(D.sc, 'K'), name: '', type: 'normal', sentences: [], responses: [{ id: nid(D.sc, 'V'), text: '', voice: '' }], action: '', action_data: '' } : K[i];
      modal(i == null ? 'よくある質問を追加' : 'よくある質問を編集', `<div class="fi"><label class="req">質問</label><input class="inp" id="qN" value="${esc(k.name)}"></div><div class="fi"><label>聞かれ方（1行に1つ）</label><textarea class="inp" id="qS">${esc((k.sentences || []).join('\n'))}</textarea></div><div class="fi"><label>答え</label><textarea class="inp" id="qR" style="min-height:120px">${esc((k.responses || []).map(r => r.text).join('\n'))}</textarea></div><div class="fi"><label>答えたあと</label><select class="inp" id="qA"><option value="">元の話に戻る</option><option value="hangup" ${k.action === 'hangup' ? 'selected' : ''}>電話を切る</option></select></div>`, () => {
        k.name = $('qN').value.trim(); if (!k.name) return false; k.sentences = $('qS').value.split('\n').map(x => x.trim()).filter(Boolean); k.responses = [Object.assign((k.responses || [])[0] || { id: nid(D.sc, 'V'), voice: '' }, { text: $('qR').value })]; k.action = $('qA').value; if (i == null) K.push(k); markDirty(); faqView(); }); };
    $('qAdd').onclick = () => edit(null); document.querySelectorAll('[data-qe]').forEach(b => b.onclick = () => edit(+b.dataset.qe)); document.querySelectorAll('[data-qd]').forEach(b => b.onclick = () => { K.splice(+b.dataset.qd, 1); markDirty(); faqView(); });
  }
  function offlineView() {
    const s = D.sc.settings = D.sc.settings || {}; const o = s.offline = s.offline || { retry: 1, retryAfterMin: 60, smsOnMiss: false };
    pageWrap(`<div class="card"><h3>つながらない時</h3><div style="max-width:720px"><div class="fi"><label>もう一度かける</label><div><input class="inp" id="o1" style="width:80px;min-width:0" value="${o.retry}"> 回まで・<input class="inp" id="o2" style="width:80px;min-width:0" value="${o.retryAfterMin}"> 分あけて</div></div><div class="fi"><label>留守電・自動音声</label><label><input type="checkbox" id="o3" ${o.smsOnMiss ? 'checked' : ''}> 携帯なら、担当者の追いかけリストに入れる</label></div><div class="fi"><label></label><div><button class="btn pri" id="oSv">保存する</button></div></div></div></div>`);
    $('oSv').onclick = () => { o.retry = +$('o1').value || 0; o.retryAfterMin = +$('o2').value || 0; o.smsOnMiss = $('o3').checked; saveD(); };
  }
  function eventView() {
    const E = D.sc.event_rules = D.sc.event_rules || [];
    const label = c => c.map(x => ({ 'sys:duration': '通話時間', 'sys:takeover-duration': '担当者の通話時間' }[x.rule] || x.rule) + ' が ' + x.value + '秒' + ({ gte: '以上', equals: 'ちょうど', lte: '以下' }[x.op] || x.op)).join(' かつ ');
    pageWrap(`<div class="card"><h3>自動ルール<small>条件になったら、自動で動きます</small><span class="r"><button class="btn pri sm" id="eAdd">＋ 追加</button></span></h3>${table(['条件', '動き', ''], E.map((e, i) => [esc((e.conditions || []).map(label).join(' または ')), e.action === 'hangup' ? '電話を切る' : esc(e.action), `<button class="btn link dng" data-ed="${i}">削除</button>`]))}<p class="note">例：通話時間が300秒以上になったら切る（AIだけで長話にならないように）。</p></div>`);
    $('eAdd').onclick = () => modal('自動ルールを追加', `<div class="fi"><label>条件</label><div style="display:flex;gap:8px;align-items:center"><select class="inp" id="eR"><option value="sys:duration">通話時間</option><option value="sys:takeover-duration">担当者の通話時間</option></select><span class="hint">が</span><input class="inp" id="eV" style="width:90px;min-width:0" value="300"><span class="hint">秒以上</span></div></div><div class="fi"><label>動き</label><select class="inp"><option>電話を切る</option></select></div>`, () => { E.push({ action: 'hangup', first_valid: true, action_data: '', conditions: [[{ op: 'gte', rule: $('eR').value, value: $('eV').value }]] }); markDirty(); eventView(); }, '追加する');
    document.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => { E.splice(+b.dataset.ed, 1); markDirty(); eventView(); });
  }
  // ----- テスト通話（文字・声で台本を試す）-----
  let EN = null, REC = null;
  function debugView() {
    const mp = D.sc.settings?.multi_prologue || {}; const PRO = { direct: '担当者に直接', reception: '受付から', mobile: '携帯に直接' };
    const quick = ['はい', 'どちら様ですか', '少々お待ちください', '私が担当です', '担当は外出しています', '結構です', '資料を送ってください', 'いくらですか', 'いま忙しいので', 'AIですか'];
    $('dBody').innerHTML = `<div class="dpage"><div class="dbg"><div class="chat"><div class="top"><div class="av">AI</div><div><b>${esc(D.sc.name)}</b><small id="cst">「通話を始める」を押してください</small></div></div><div class="log" id="lg"><div class="msg sys">相手のつもりで、文字を入れるか 🎤 で話してください</div></div><div class="qr">${quick.map(q => `<button data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div><div class="in"><button class="btn mic" id="mic" title="声で答える" style="width:40px;padding:0;border-radius:50%">🎤</button><input class="inp" id="say" placeholder="メッセージを入力" disabled><button class="btn" id="sil" disabled title="黙っている" style="border-radius:19px">無言</button><button class="btn send" id="send" disabled title="送る"><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M3 20.5l18-8.5L3 3.5l2.5 8.5zM5.5 12h8"/></svg></button></div></div>
    <div class="side2"><div class="card"><div class="fi" style="grid-template-columns:64px 1fr;margin-bottom:12px"><label>始め方</label><select class="inp" id="pro">${Object.keys(mp).length ? Object.keys(mp).map(k => `<option value="${esc(k)}">${esc(PRO[k] || k)}</option>`).join('') : '<option value="">最初の部品から</option>'}</select></div><div style="display:flex;gap:8px"><button class="btn pri" id="go" style="flex:1">通話を始める</button><button class="btn dng" id="end" disabled>切る</button></div><label style="display:block;margin-top:12px;font-size:12.5px;color:var(--sub)"><input type="checkbox" id="tts" checked> 声を出す（録音があれば録音・なければ読み上げ）</label></div>
    <div class="card" id="stat"><div class="hint">いまの場面・判定・見込み度がここに出ます</div></div>
    </div></div></div>`;
    const row = D.dial ? load(LSK.list)[D.dial.row] : null;
    if (row) { $('lg').insertAdjacentHTML('beforebegin', `<div class="demo info" style="margin:0;border-radius:0;border-left:0;border-right:0">相手：<b>${esc(row.company)}</b>（${esc(row.tel)}）／タスク「${esc(D.dial.task)}」。終わると結果がタスクに入ります。</div>`); if (mp[row.scen]) $('pro').value = row.scen; }
    let t0 = 0;
    const lg = $('lg'); const now = () => { const d = new Date(); return d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0'); };
    const add = (cls, t, sm) => {
      let h;
      if (cls === 'ai') h = `<div class="mrow ai"><div class="av">AI</div><div class="col"><div class="who">AIアシスタント</div><div class="msg ai">${esc(t)}${sm ? `<small>${esc(sm)}</small>` : ''}</div></div><span class="tm">${now()}</span></div>`;
      else if (cls === 'me') h = `<div class="mrow me"><div class="msg me">${esc(t)}</div><span class="tm">既読<br>${now()}</span></div>`;
      else h = `<div class="msg ${cls}">${esc(t)}</div>`;
      lg.insertAdjacentHTML('beforeend', h); lg.scrollTop = lg.scrollHeight; };
    const record = () => { if (!D.dial || !EN) return; const list = load(LSK.list); const r = list[D.dial.row]; if (!r) return; const res = EN.rating() || 'Z｜その他'; const at = new Date().toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }); const sec = Math.round((Date.now() - t0) / 1000);
      r.result = res; r.at = at; r.calls = (r.calls || 0) + 1; save(LSK.list, list); const h = load(LSK.hist); h.unshift({ t: at, w: r.company, r: res, c: '', d: Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'), s: r.scen, via: 'scene', task: D.dial.task, tel: r.tel }); save(LSK.hist, h.slice(0, 200)); add('sys', '結果をタスクに入れました：' + res); D.dial = null; };
    const cut = x => String(x).length > 40 ? String(x).slice(0, 40) + '…' : x;
    const stat = r => { const s = EN.st; $('stat').innerHTML = `<div style="font-weight:600;margin-bottom:6px">いまの状態</div><div class="srow"><span>場面</span><b>${esc(r && r.scene ? r.scene.name : '-')}</b></div><div class="srow"><span>部品</span><b>${esc(s.cur ? s.cur.name : '-')}</b></div><div class="srow"><span>判定</span><b>${esc(r && r.intent || '-')}${r && r.by ? `<div class="hint" style="font-weight:400">当てはまった文：${esc(cut(r.by))}</div>` : ''}</b></div><div class="srow"><span>見込み度</span><b>${gradeTag(EN.rating())}</b></div><div class="srow"><span>転送</span><b>${s.transfer ? '<span class="tag o">担当者に知らせる</span>' : 'なし'}</b></div>`; };
    const out = r => {
      if (r.say) { add('ai', r.say, (r.scene ? r.scene.name + ' ／ ' : '') + (r.node ? r.node.name : '')); if ($('tts').checked) speak({ text: r.say, voice: r.voice }); }
      if (r.node && r.node.hmc_remind && !r.stay) add('sys hot', '担当者に知らせました（本番はここで担当者が通話に入ります）');
      if (r.end) { add('sys', '通話終了（' + (r.why || '切断') + '）・見込み度：' + (EN.rating() || 'なし')); lock(true); record(); $('cst').textContent = '通話は終わりました'; }
      stat(r);
    };
    const lock = off => { ['say', 'send', 'sil'].forEach(i => $(i).disabled = off); $('end').disabled = off; $('go').disabled = !off; };
    const send = t => { if (!EN || EN.st.ended) return; if (t) add('me', t); const r = EN.input(t); if (r.intent) add('sys', '判定：' + r.intent + (r.by ? '（' + cut(r.by) + '）' : '')); out(r); };
    $('go').onclick = () => { EN = Engine(D.sc); t0 = Date.now(); lg.innerHTML = ''; lock(false); $('cst').textContent = '通話中'; out(EN.start($('pro').value)); $('say').focus(); };
    $('end').onclick = () => { if (EN) { EN.st.ended = true; add('sys', '切りました・見込み度：' + (EN.rating() || 'なし')); record(); } lock(true); $('cst').textContent = '通話は終わりました'; if (window.speechSynthesis) speechSynthesis.cancel(); };
    $('send').onclick = () => { const t = $('say').value.trim(); $('say').value = ''; send(t); };
    $('say').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) $('send').onclick(); };
    $('sil').onclick = () => send('');
    document.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { if (!EN || EN.st.ended) $('go').onclick(); send(b.dataset.q); });
    $('mic').onclick = () => {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition; if (!SR) return toast('このブラウザは音声認識が使えません（Chrome・Safariで開いてください）');
      if (REC) { REC.stop(); return; }
      REC = new SR(); REC.lang = 'ja-JP'; REC.interimResults = false; $('mic').classList.add('on');
      REC.onresult = e => { const t = Array.from(e.results).map(x => x[0].transcript).join(''); if (!EN || EN.st.ended) $('go').onclick(); send(t); };
      REC.onend = () => { REC = null; $('mic').classList.remove('on'); }; REC.start();
    };
  }

  window.SceneUI = { pages: P, designer, Engine };
  window.SceneEngine = Engine;
  loadIndex().then(() => route());
})();

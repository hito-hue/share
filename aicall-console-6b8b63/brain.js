// AIコールの「頭脳」：相手の答えを判定して、次に流す録音を決める。
// ブラウザの電話ごっこ（site/index.html）と、本物の電話のサーバー（server/server.js）の両方がこのファイルを使う。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Brain = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // 判定の順番が大事：上にあるものほど優先
  const RULES = [
    ['dnc', /かけてこない|かけないで|二度と|もう(電話|かけ)|リストから|削除して|やめて/],
    ['src', /どこで|どうやって.*(知|番号)|番号.*(どこ|調べ|知っ)|なんで.*番号|名簿/],
    ['ai', /AI|ＡＩ|エーアイ|えーあい|ロボット|機械|自動音声|録音/i],
    ['no', /結構|けっこう|いらない|要らない|間に合って|まにあって|興味(は)?(ない|ありません)|お断り|必要ない|必要ありません|いいです(?![よね])/],
    ['busy', /忙しい|いそがしい|今ちょっと|いまちょっと|後で|あとで|会議|手が離せ|時間がない|時間ない|運転中|移動中|また今度|取り込み中|立て込/],
    ['absent', /不在|おりません|居ません|いません|いない|居ない|おらん|いてない|席を外|外出|出かけ|出張|休み|帰(った|りました|られ)|戻(り|ら|って(い|お)りません)|出て(おります|います|ます|て)/],
    ['staff', /代わりました|かわりました|替わりました|お電話かわ|担当の|担当者?です|私が担当|わたしが担当|(私|わたし|わたくし|僕|ぼく|俺|おれ|自分|本人)(です|だけど|ですけど|が(担当|聞きます|伺います|対応))|^(私|わたし|わたくし|僕|ぼく|俺|おれ|自分)[。．!！?？]*$|責任者です|社長です|代表です/],
    ['connect', /お待ちください|おまちください|おつなぎ|お繋ぎ|つなぎます|繋ぎます|代わります|かわります|回します|少々/],
    ['think', /うーん|考え|検討|迷っ|悩|どうしよう|相談/],
    ['doc', /資料|パンフ|カタログ|メールで|送って/],
    ['price', /いくら|料金|費用|値段|金額|価格|コスト|月額|高い/],
    ['who', /どちら|どなた|誰|だれ|何の会社|なんの会社|どこの|何の電話|なんの電話|何のサービス|どういう|どういった|どのような|どんな|ご?用件|要件|何の用|なんの用|なんですか|何ですか|もう一度お名前/],
    ['ok', /^(はい、?|ええ、?|あ、?)?(い|居|おり)ます(よ|けど|が)?[。．!！]*$|いらっしゃいます|そうです|もちろん|なんでしょう|はい|どうぞ|いいですよ|いいよ|お願い|ぜひ|是非|聞きたい|詳しく|くわしく|オッケー|ok|構いません|かまいません|いいですね|興味あ|わかりました|分かりました|了解|うん|ええ|てみます|てみる|見たい|知りたい/i]
  ];
  const OPEN_NODES = ['open', 'who', 'r_open', 'r_who'];

  function classify(text, nodeId) {
    const t = String(text || '').replace(/\s/g, '');
    if (!t) return { intent: 'unknown', why: '無音' };
    // 「大丈夫です」は、時間を聞いた場面ならOK、興味を聞いた場面ならお断り
    if (/大丈夫/.test(t) && !RULES.filter(([k]) => k !== 'ok').some(([, re]) => re.test(t))) {
      const ok = OPEN_NODES.includes(nodeId);
      return { intent: ok ? 'ok' : 'no', why: '「大丈夫」＝' + (ok ? '時間を聞いた場面なので OK' : '興味を聞いた場面なので お断り') };
    }
    for (const [k, re] of RULES) { const m = t.match(re); if (m) return { intent: k, why: '「' + m[0] + '」' }; }
    return { intent: 'unknown', why: '当てはまる言葉なし' };
  }

  // 場面ごとの行き先 → なければ共通の行き先（よくある質問・もうかけないで）→ 近い意味の行き先
  // ctx.mobile＝携帯（070/080/090）あての電話。資料はメールでなくSMSでリンクを送る（小林さん案 12/15）
  function isMobile(tel) { return /^(\+?81|0)[789]0/.test(String(tel || '').replace(/[^\d+]/g, '')); }
  function route(flow, nodeId, intent, text, ctx) {
    const nx = flow.nodes[nodeId].next || {};
    let next = nx[intent] || (flow.global || {})[intent] || ((intent === 'connect' || intent === 'staff') && nx.ok) ||
      ({ think: 'think', doc: 'shiryo_ask' })[intent] || nx.ok || 'pitch';
    // 「資料もいらない」とはっきり断られたら、資料をすすめずに終える
    if (intent === 'no' && /資料/.test(String(text || '')) && (next === 'shiryo' || next === 'sms')) next = 'ng';
    // SMSをすすめた場面で「メールで」と言われたら、メールアドレスを聞く
    if (nodeId === 'sms' && /メール|アドレス/.test(String(text || '')) && intent !== 'no') return 'shiryo_ask';
    // 携帯あてなら、資料はSMSで（同意をもらってから送る）
    if (ctx && ctx.mobile && flow.nodes.sms && (next === 'shiryo' || next === 'shiryo_ask')) next = 'sms';
    return next;
  }

  // 1回の答えを処理して、次にどうするかを返す（ブラウザと電話で共通）
  // 戻り値: { kind:'capture'|'go'|'faq'|'repeat'|'giveup', next, intent, why, captured }
  function step(flow, nodeId, text, unknownCount, ctx) {
    const node = flow.nodes[nodeId];
    if (node.next && node.next['*']) {
      if (!String(text || '').trim()) return unknownCount + 1 >= 2 ? { kind: 'giveup', next: 'repeat_end', intent: 'unknown', why: '無音' } : { kind: 'repeat', next: 'repeat', intent: 'unknown', why: '無音' };
      const c = classify(text, nodeId);
      if (c.intent === 'dnc') return { kind: 'go', next: flow.global.dnc, intent: 'dnc', why: c.why };
      return { kind: 'capture', next: node.next['*'], intent: '*', why: node.capture + 'を記録', captured: node.capture + '：' + text };
    }
    const c = classify(text, nodeId);
    if (c.intent === 'unknown') {
      const heard = !!String(text || '').trim();
      // 言葉は聞こえたが判断できないとき：場面ごとの「とりあえずの行き先」があれば、聞き返さずに進む（受付なら用件の説明へ）
      const fb = (node.next || {}).unknown;
      if (heard && fb && unknownCount === 0) return { kind: 'go', next: fb, intent: 'unknown', why: c.why + '→聞き返さずに進む' };
      if (unknownCount + 1 >= 2) return { kind: 'giveup', next: 'repeat_end', intent: 'unknown', why: c.why };
      // 無音なら「お電話が遠い」、言葉が聞こえていたら「もう一度お願いできますか」
      return { kind: 'repeat', next: heard && flow.nodes.pardon ? 'pardon' : 'repeat', intent: 'unknown', why: c.why };
    }
    const next = route(flow, nodeId, c.intent, text, ctx);
    return { kind: flow.nodes[next].faq ? 'faq' : 'go', next, intent: c.intent, why: c.why };
  }

  return { RULES, classify, route, step, isMobile };
});

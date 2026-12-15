/* 素材庫、自動分類、第 2 頁「差分」。共用 index.html 的函式，由它最後呼叫 initDiff() */
const CATS = ['共用', '表情', '服裝', '姿勢'];
const VCATS = CATS.slice(1);
const LIB_KEY = 'a1111tool.library';
let lib = { materials: [], memory: {}, exclusions: '' };
try { lib = Object.assign(lib, JSON.parse(localStorage.getItem(LIB_KEY) || '{}')); } catch (e) {}
const saveLib = () => { try { localStorage.setItem(LIB_KEY, JSON.stringify(lib)); } catch (e) { toast('瀏覽器無法儲存素材庫，請匯出備份', true); } };

/* ---- 自動分類 ---- */
const memKey = (sec, t) => `${sec}|${norm(t.word)}|${cleanW(t.weight) ? Number(t.weight) : ''}`;
function learn() {                               // 記住目前已分組的詞
  for (const [sec] of SECS) for (const i of state.right[sec]) {
    const g = i.group && state.groups[sec].find(x => x.id === i.group);
    if (!g || !i.word.trim()) continue;
    const k = memKey(sec, i), v = { group: g.name, category: g.category || '共用' };
    delete lib.memory[k]; lib.memory[k] = v;     // 放到最後＝最新
  }
  saveLib();
}
const forget = (sec, t) => { delete lib.memory[memKey(sec, t)]; saveLib(); };
function classify(sec, t) {                      // 詞＋權重相同 → 原組；只有詞相同 → 原組並標記新權重
  let hit = lib.memory[memKey(sec, t)], newWeight = false;
  if (!hit) {
    const prefix = `${sec}|${norm(t.word)}|`;
    const k = Object.keys(lib.memory).filter(x => x.startsWith(prefix)).pop();
    if (k) { hit = lib.memory[k]; newWeight = true; }
  }
  if (!hit) {                                    // 沒分過類：看素材庫裡有沒有這個詞
    const m = lib.materials.find(x => x[sec].some(w => norm(w.word) === norm(t.word)));
    if (m) { hit = { group: m.name, category: m.category }; newWeight = !m[sec].some(w => memKey(sec, w) === memKey(sec, t)); }
  }
  if (!hit) return { group: '', newWeight: false };
  const g = state.groups[sec].find(x => x.name === hit.group && (x.category || '共用') === hit.category)
    || addGroup(sec, hit.group, hit.category);
  return { group: g.id, newWeight };
}

/* ---- 素材庫 ---- */
const slim = arr => arr.filter(t => t.word.trim()).map(t => ({ word: t.word.trim(), weight: String(t.weight || '') }));
const content = m => JSON.stringify([m.prompt, m.negative]);
function addMaterial(m) {                        // 不覆蓋：同名不同內容另存 名稱-2、-3…
  const same = lib.materials.find(x => x.category === m.category && content(x) === content(m) && x.name.replace(/-\d+$/, '') === m.name.replace(/-\d+$/, ''));
  if (same) return same;
  const base = m.name.replace(/-\d+$/, ''); let name = m.name, n = 1;
  while (lib.materials.some(x => x.category === m.category && x.name === name)) name = `${base}-${++n}`;
  const saved = { ...m, name }; lib.materials.push(saved); saveLib(); return saved;
}
function saveGroupAsMaterial(sec, g) {
  const category = g.category || '共用';
  if (category === '共用') return toast('請先把這組的大類改成 表情／服裝／姿勢', true);
  const words = s => slim(state.right[s].filter(i => state.groups[s].some(x => x.id === i.group && x.name === g.name && x.category === category)));
  const m = { name: g.name, category, prompt: words('prompt'), negative: words('negative') };
  if (!m.prompt.length && !m.negative.length) return toast('這組沒有詞', true);
  const saved = addMaterial(m);
  if (saved.name !== m.name) for (const [s] of SECS) {
    state.groups[s].filter(x => x.name === m.name && x.category === category).forEach(x => { x.name = saved.name; });
    renderRight(s);
  }
  learn();
  toast(`已存成素材：${category}／${saved.name}（正向 ${m.prompt.length}、反向 ${m.negative.length}）`);
}
function mergeLibrary(o) {
  let n = 0;
  for (const m of o.library || o.materials || []) {
    if (!m || !VCATS.includes(m.category) || !Array.isArray(m.prompt)) continue;
    const before = lib.materials.length;
    addMaterial({ name: String(m.name), category: m.category, prompt: slim(m.prompt), negative: slim(m.negative || []) });
    n += lib.materials.length - before;
  }
  lib.memory = Object.assign({}, o.memory || {}, lib.memory);
  const lines = new Set([...lib.exclusions.split('\n'), ...String(o.exclusions || '').split('\n')].map(x => x.trim()).filter(Boolean));
  lib.exclusions = [...lines].join('\n'); saveLib(); return n;
}

/* ---- 讀回批次格式（模擬 Python shlex） ---- */
function shSplit(s) {
  const out = []; let cur = null, q = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === q) q = '';
      else if (c === '\\' && q === '"' && (s[i + 1] === '"' || s[i + 1] === '\\')) cur += s[++i];
      else cur += c;
    } else if (/\s/.test(c)) { if (cur !== null) { out.push(cur); cur = null; } }
    else if (c === '"' || c === "'") { q = c; cur = cur ?? ''; }
    else if (c === '\\') cur = (cur ?? '') + (s[++i] ?? '');
    else cur = (cur ?? '') + c;
  }
  if (cur !== null) out.push(cur);
  return out;
}
function parseBatchLine(line) {
  const a = shSplit(line), v = {};
  for (let i = 0; i < a.length; i++) if (a[i].startsWith('--')) v[a[i].slice(2)] = a[i + 1] ?? '';
  const map = { steps: 'Steps', cfg_scale: 'CFG scale', seed: 'Seed', sampler_name: 'Sampler' };
  const params = Object.entries(map).filter(([k]) => v[k] !== undefined).map(([k, key]) => ({ key, value: v[k] }));
  if (v.width && v.height) params.push({ key: 'Size', value: `${v.width}x${v.height}` });
  return { prompt: parseTerms(v.prompt || ''), negative: parseTerms(v.negative_prompt || ''), params };
}

/* ---- 第 2 頁 ---- */
const diff = { selected: new Set(), temp: [], original: {}, skip: new Set() };
const allMaterials = () => [...lib.materials, ...diff.temp];

async function loadBase(e) {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const text = await f.text();
    const has = SECS.some(([s]) => state.right[s].some(i => i.word.trim()));
    if (has && !confirm('匯入底圖會取代第 1 頁編輯區的內容，確定嗎？')) return;
    if (/\.json$/i.test(f.name)) {
      const o = JSON.parse(text); applySnapshot(o); mergeLibrary(o);
    } else {
      const first = text.split(/\r?\n/).find(l => l.trim()) || '';
      const b = /(^|\s)--(prompt|negative_prompt)\s/.test(first) ? parseBatchLine(first) : parseTxt(text).blocks[0];
      if (!b || (!b.prompt.length && !b.negative.length)) throw new Error('empty');
      state.right = emptyRight(); state.groups = { prompt: [], negative: [] };
      SECS.forEach(([s]) => b[s].forEach(t => pushRight(s, t)));
      b.params.forEach(p => setParam(p.key, p.value));
    }
    $('#outName').value = f.name.replace(/\.(txt|json)$/i, '');
    SECS.forEach(([s]) => renderRight(s)); renderRightParams(); renderDiff();
    toast(`已載入底圖 ${f.name}`);
  } catch (err) { toast('匯入失敗：讀不懂這個檔案', true); }
}

const baseItems = (sec, cat) => orderedItems(sec).filter(i => {
  const g = state.groups[sec].find(x => x.id === i.group);
  return i.word.trim() && ((g && g.category) || '共用') === cat;
});

function buildCombo(choice) {
  const sides = {}, removed = [], warns = [];
  for (const [sec] of SECS) {
    const list = [];
    for (const cat of CATS) {
      const m = choice[cat];
      (m ? m[sec] : baseItems(sec, cat)).forEach(t => list.push({ word: t.word, weight: t.weight, variant: !!m }));
    }
    const byWord = new Map();                    // 重複的詞只留一個，素材的權重優先
    for (const t of list) {
      const k = norm(t.word), old = byWord.get(k);
      if (!old) byWord.set(k, t); else if (t.variant) Object.assign(old, t);
    }
    sides[sec] = byWord;
  }
  for (const [k, p] of [...sides.prompt]) {
    const n = sides.negative.get(k); if (!n) continue;
    if (p.variant && !n.variant) { sides.negative.delete(k); removed.push(`反向 ${n.word}`); }
    else if (n.variant && !p.variant) { sides.prompt.delete(k); removed.push(`正向 ${p.word}`); }
    else warns.push(`「${p.word}」同時在正反向`);
  }
  for (const line of lib.exclusions.split('\n')) {
    const [a, b] = line.split('|').map(x => norm(x || ''));
    const has = w => [...sides.prompt.keys()].some(k => k.split(',').some(x => x.trim() === w));
    if (a && b && has(a) && has(b)) warns.push(`互斥：${a} ／ ${b}`);
  }
  return { prompt: [...sides.prompt.values()], negative: [...sides.negative.values()], removed, warns };
}

function combos() {
  let out = [{ choice: {}, names: [] }], any = false;
  for (const cat of VCATS) {
    const picked = allMaterials().filter(m => m.category === cat && diff.selected.has(m));
    if (!picked.length) continue;
    any = true;
    const options = diff.original[cat] ? [null, ...picked] : picked;
    if (out.length * options.length > 500) return { list: [], tooMany: true };
    out = out.flatMap(c => options.map(m => ({ choice: { ...c.choice, [cat]: m }, names: [...c.names, m ? m.name : `原版${cat}`] })));
  }
  return { list: any ? out : [], tooMany: false };
}
const comboKey = c => c.names.join(' × ');

const words = arr => arr.map(termText).join(', ');
function renderCombos() {
  const box = $('#dCombos'); box.replaceChildren();
  const { list, tooMany } = combos();
  if (tooMany) return box.append(h('p', { class: 'hint' }, '組合超過 500 個，請減少勾選。'));
  if (!list.length) return box.append(h('p', { class: 'hint' }, '勾選上面的素材後，這裡會列出所有組合。'));
  const count = h('b');
  const update = () => { count.textContent = `將匯出 ${list.filter(c => !diff.skip.has(comboKey(c))).length} 行（共 ${list.length} 種組合）`; };
  box.append(h('div', {}, count)); update();
  const seed = state.right.params.find(p => p.key === 'Seed');
  if (!seed || !String(seed.value).trim()) box.append(h('div', { class: 'hint' }, '提醒：沒有設定 Seed。要比較差分，請固定 Seed 或在 Neo 勾「Use same random seed for all lines」。'));
  for (const c of list) {
    const key = comboKey(c), r = buildCombo(c.choice);
    const cb = h('input', { type: 'checkbox', checked: !diff.skip.has(key), onchange: e => { e.target.checked ? diff.skip.delete(key) : diff.skip.add(key); update(); } });
    box.append(h('details', { class: 'combo' },
      h('summary', {}, cb, ' ' + key, r.warns.length ? h('span', { class: 'warn' }, '　⚠ ' + r.warns.join('；')) : '',
        r.removed.length ? h('span', { class: 'note' }, '　已移除：' + r.removed.join('、')) : ''),
      h('pre', {}, `正向：${words(r.prompt)}\n反向：${words(r.negative)}`)));
  }
}

function manualForm(cat) {
  const name = h('input', { placeholder: '版本名稱' }), pos = h('input', { placeholder: '正向詞，逗號分隔', class: 'wide' }), neg = h('input', { placeholder: '反向詞（可空白）', class: 'wide' });
  const keep = h('input', { type: 'checkbox' });
  return h('div', { class: 'manual' }, name, pos, neg, h('label', {}, keep, ' 存成素材'),
    h('button', { class: 'small', onclick: () => {
      let m = { name: name.value.trim(), category: cat, prompt: slim(parseTerms(pos.value)), negative: slim(parseTerms(neg.value)) };
      if (!m.name || (!m.prompt.length && !m.negative.length)) return toast('請填版本名稱和至少一個詞', true);
      if (keep.checked) m = addMaterial(m); else diff.temp.push(m);
      diff.selected.add(m); renderDiff();
    } }, '＋ 加入'));
}

function renderDiff() {
  const box = $('#dCats'); box.replaceChildren();
  const base = CATS.map(cat => h('div', {}, h('b', {}, cat + '：'), words(baseItems('prompt', cat)) || '（無）'));
  $('#dBase').replaceChildren(...base);
  for (const cat of VCATS) {
    const items = allMaterials().filter(m => m.category === cat).map(m => h('span', { class: 'chip', title: `正向：${words(m.prompt)}\n反向：${words(m.negative)}` },
      h('label', {}, h('input', { type: 'checkbox', checked: diff.selected.has(m), onchange: e => { e.target.checked ? diff.selected.add(m) : diff.selected.delete(m); renderCombos(); } }),
        ' ' + m.name + (diff.temp.includes(m) ? '（暫時）' : '')),
      h('button', { class: 'small', title: '刪除素材', onclick: () => {
        if (!confirm(`刪除「${cat}／${m.name}」？`)) return;
        lib.materials = lib.materials.filter(x => x !== m); diff.temp = diff.temp.filter(x => x !== m); diff.selected.delete(m); saveLib(); renderDiff();
      } }, '×')));
    const noBase = !baseItems('prompt', cat).length && !baseItems('negative', cat).length;
    box.append(h('section', { class: 'cat' }, h('h3', {}, cat,
        h('label', { class: 'n' }, h('input', { type: 'checkbox', checked: !!diff.original[cat], onchange: e => { diff.original[cat] = e.target.checked; renderCombos(); } }), ' 包含底圖原版')),
      noBase ? h('div', { class: 'hint' }, `底圖沒有歸到「${cat}」的詞。若底圖裡其實有，請到第 1 頁改大類，否則換素材時舊詞不會移除。`) : '',
      h('div', {}, items.length ? items : h('span', { class: 'hint' }, '還沒有素材')), manualForm(cat)));
  }
  renderCombos();
}

function exportDiff() {
  const { list } = combos();
  const picked = list.filter(c => !diff.skip.has(comboKey(c)));
  const lines = picked.map(c => { const r = buildCombo(c.choice); return buildBatchLine(r.prompt, r.negative).line; }).filter(Boolean);
  if (!lines.length) return toast('沒有可匯出的組合', true);
  const name = outName() + '_diff';
  download(name + '.txt', lines.join('\r\n') + '\r\n');
  setTimeout(() => download(name + '.json', JSON.stringify({ ...snapshot(), library: lib.materials, exclusions: lib.exclusions, combos: picked.map(comboKey) }, null, 1)), 300);
  toast(`已匯出 ${lines.length} 行`);
}

function showPage(n) {
  $('#page1').style.display = n === 1 ? '' : 'none'; $('#page2').style.display = n === 2 ? '' : 'none';
  $('#tab1').className = n === 1 ? 'primary' : ''; $('#tab2').className = n === 2 ? 'primary' : '';
  if (n === 2) renderDiff();
}
function initDiff() {
  $('#tab1').onclick = () => showPage(1); $('#tab2').onclick = () => showPage(2);
  $('#baseIn').addEventListener('change', loadBase);
  const ex = $('#dExcl'); ex.value = lib.exclusions;
  ex.addEventListener('change', () => { lib.exclusions = ex.value; saveLib(); renderCombos(); });
  $('#dExport').onclick = exportDiff;
  $('#libOut').onclick = () => download('library.json', JSON.stringify({ materials: lib.materials, memory: lib.memory, exclusions: lib.exclusions }, null, 1));
  $('#libIn').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { const n = mergeLibrary(JSON.parse(await f.text())); ex.value = lib.exclusions; renderDiff(); toast(`已合併素材庫，新增 ${n} 個素材`); }
    catch (err) { toast('匯入失敗：不是有效的素材庫檔', true); }
  });
}

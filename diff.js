/* 素材庫、自動分類、第 2 頁「差分」。共用 index.html 的函式，由它最後呼叫 initDiff() */
const CATS = ['commons', 'expression', 'clothing', 'pose', 'framing'];
const VCATS = CATS.slice(1);
const LEGACY = { '共用': 'commons', '表情': 'expression', '服裝': 'clothing', '姿勢': 'pose' };   // 舊版中文大類自動轉換
const normCat = c => LEGACY[c] || c;
const catOf = g => { const c = normCat((g && g.category) || 'commons'); return CATS.includes(c) ? c : 'commons'; };
const LIB_KEY = 'a1111tool.library';
const slim = arr => (arr || []).filter(t => t && String(t.word || '').trim()).map(t => ({ word: String(t.word).trim(), weight: String(t.weight || '') }));
const content = m => JSON.stringify(m.words);
const normSize = v => { const m = String(v || '').trim().match(/^(\d+)\s*[x×*]\s*(\d+)$/i); return m ? `${m[1]}x${m[2]}` : ''; };

// 素材：{name, category, side: 'prompt'|'negative', words:[{word,weight}]}；一個組＝一個素材，正反向分開存放
function toNew(m) {                              // 舊版素材（同時有 prompt／negative）拆成兩個
  if (!m) return [];
  const category = normCat(m.category); if (!VCATS.includes(category)) return [];
  const name = String(m.name || '').trim(); if (!name) return [];
  if (Array.isArray(m.words)) return ['prompt', 'negative'].includes(m.side) ? [{ name, category, side: m.side, words: slim(m.words), ...(normSize(m.size) ? { size: normSize(m.size) } : {}) }] : [];
  const out = [];
  if (slim(m.prompt).length) out.push({ name, category, side: 'prompt', words: slim(m.prompt) });
  if (slim(m.negative).length) out.push({ name, category, side: 'negative', words: slim(m.negative) });
  return out;
}
let lib = { materials: [], memory: {}, exclusions: '', deleted: [] };
try { lib = Object.assign(lib, JSON.parse(localStorage.getItem(LIB_KEY) || '{}')); } catch (e) {}
function migrateLib() {
  lib.materials = (lib.materials || []).flatMap(toNew);
  Object.values(lib.memory || {}).forEach(v => { v.category = normCat(v.category); });
  if (!Array.isArray(lib.deleted)) lib.deleted = [];
}
migrateLib();
const saveLib = () => { try { localStorage.setItem(LIB_KEY, JSON.stringify(lib)); } catch (e) { toast('瀏覽器無法儲存素材庫，請匯出備份', true); } };

/* ---- 自動分類 ---- */
const memKey = (sec, t) => `${sec}|${norm(t.word)}|${cleanW(t.weight) ? Number(t.weight) : ''}`;
function learn() {                               // 記住目前已分組的詞，並把分好大類的組同步到素材庫
  for (const [sec] of SECS) for (const i of state.right[sec]) {
    const g = i.group && state.groups[sec].find(x => x.id === i.group);
    if (!g || !i.word.trim()) continue;
    const k = memKey(sec, i), v = { group: g.name, category: catOf(g) };
    delete lib.memory[k]; lib.memory[k] = v;     // 放到最後＝最新
  }
  syncLibrary(); saveLib();
}
function syncLibrary() {                         // 只新增：同名、同內容都已存在就不動（改權重要用「另存新版」）
  for (const [sec] of SECS) for (const g of state.groups[sec]) {
    const category = catOf(g); if (category === 'commons' || !g.name.trim()) continue;
    const words = slim(state.right[sec].filter(i => i.group === g.id)); if (!words.length) continue;
    const m = { name: g.name.trim(), category, side: sec, words };
    if (lib.deleted.includes(`${sec}|${category}|${m.name}|${content(m)}`)) continue;
    const mine = lib.materials.filter(x => x.side === sec && x.category === category);
    if (mine.some(x => x.name === m.name)) continue;
    const same = mine.find(x => content(x) === content(m));
    if (same) {                                  // 內容相同：視為改名，跟著更新（舊名稱沒有被其他組使用時）
      if (!state.groups[sec].some(x => x !== g && x.name === same.name && catOf(x) === category)) same.name = m.name;
      continue;
    }
    lib.materials.push(m);
  }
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
    const m = lib.materials.find(x => x.side === sec && x.words.some(w => norm(w.word) === norm(t.word)));
    if (m) { hit = { group: m.name, category: m.category }; newWeight = !m.words.some(w => memKey(sec, w) === memKey(sec, t)); }
  }
  if (!hit) return { group: '', newWeight: false };
  const cat = normCat(hit.category);
  const g = state.groups[sec].find(x => x.name === hit.group && catOf(x) === cat) || addGroup(sec, hit.group, cat);
  return { group: g.id, newWeight };
}

/* ---- 素材庫 ---- */
function addMaterial(m) {                        // 不覆蓋：同名不同內容另存 名稱-2、-3…
  const same = lib.materials.find(x => x.side === m.side && x.category === m.category && content(x) === content(m));
  if (same) return same;
  const base = m.name.replace(/-\d+$/, ''); let name = m.name, n = 1;
  while (lib.materials.some(x => x.side === m.side && x.category === m.category && x.name === name)) name = `${base}-${++n}`;
  const saved = { ...m, name }; lib.materials.push(saved); saveLib(); return saved;
}
function saveGroupAsMaterial(sec, g) {           // 另存新版：權重或內容改過、想保留舊版時用
  const category = catOf(g);
  if (category === 'commons') return toast('請先把這組的大類改成 expression／clothing／pose／framing', true);
  const words = slim(state.right[sec].filter(i => i.group === g.id));
  if (!words.length) return toast('這組沒有詞', true);
  const saved = addMaterial({ name: g.name, category, side: sec, words });
  if (saved.name !== g.name) { g.name = saved.name; renderRight(sec); }
  learn();
  toast(`素材庫：${category}／${saved.name}（${sec === 'prompt' ? '正向' : '反向'} ${words.length} 個詞）`);
}
function mergeLibrary(o) {
  let n = 0;
  for (const m of o.library || o.materials || []) for (const x of toNew(m)) { const b = lib.materials.length; addMaterial(x); n += lib.materials.length - b; }
  lib.memory = Object.assign({}, o.memory || {}, lib.memory);
  const lines = new Set([...lib.exclusions.split('\n'), ...String(o.exclusions || '').split('\n')].map(x => x.trim()).filter(Boolean));
  lib.exclusions = [...lines].join('\n'); migrateLib(); saveLib(); return n;
}

/* ---- 第 2 頁：和第 1 頁共用同一份內容 ---- */
const diff = { selected: new Set(), temp: [], original: {}, skip: new Set() };
const allMaterials = () => [...lib.materials, ...diff.temp];
const matsFor = (sec, cat) => allMaterials().filter(m => m.side === sec && m.category === cat);
const words = arr => arr.map(termText).join(', ');
const itemsOf = (sec, g) => state.right[sec].filter(i => i.group === g.id && i.word.trim());
const refresh = sec => { renderRight(sec); renderDiff(); };
function moveGroupTo(sec, dg, target) {
  if (dg === target) return;
  const gs = state.groups[sec]; gs.splice(gs.indexOf(dg), 1); gs.splice(gs.indexOf(target), 0, dg); refresh(sec);
}
function moveGroupBy(sec, g, dir) {
  const gs = state.groups[sec], i = gs.indexOf(g), j = i + dir; if (j < 0 || j >= gs.length) return;
  [gs[i], gs[j]] = [gs[j], gs[i]]; refresh(sec);
}
function groupHead(sec, g, ...kids) {
  const handle = h('span', { class: 'handle', title: '拖曳排序', draggable: true, textContent: '⋮⋮' });
  dragSource(handle, { type: 'group', sec, g });
  const head = h('div', { class: 'ghead' }, handle, ...kids,
    h('button', { class: 'small', title: '上移', onclick: () => moveGroupBy(sec, g, -1) }, '▲'),
    h('button', { class: 'small', title: '下移', onclick: () => moveGroupBy(sec, g, 1) }, '▼'));
  dropTarget(head, sec, ['group'], d => moveGroupTo(sec, d.g, g));
  return head;
}

function manualForm(sec, cat) {
  const name = h('input', { placeholder: '素材名稱' }), txt = h('input', { placeholder: '提示詞，逗號分隔', class: 'wide' });
  const keep = h('input', { type: 'checkbox' });
  const sz = h('input', { placeholder: '尺寸，例如 720x1280', class: 'size' });
  return h('div', { class: 'manual' }, name, txt, cat === 'framing' && sec === 'prompt' ? sz : '', h('label', {}, keep, ' 存進素材庫'),
    h('button', { class: 'small', onclick: () => {
      let m = { name: name.value.trim(), category: cat, side: sec, words: slim(parseTerms(txt.value)) };
      if (!m.name || !m.words.length) return toast('請填素材名稱和至少一個詞', true);
      if (sz.value.trim() && !normSize(sz.value)) return toast('尺寸格式請寫成 720x1280', true);
      if (normSize(sz.value)) m.size = normSize(sz.value);
      if (keep.checked) m = addMaterial(m); else diff.temp.push(m);
      diff.selected.add(m); renderDiff();
    } }, '＋ 加入'));
}

function slotBox(sec, cat, g) {                  // 一個大類在內容中的「位置」：g 是該大類第一個組，沒有的話接在最後
  const mine = state.groups[sec].filter(x => catOf(x) === cat);
  const orig = mine.flatMap(x => itemsOf(sec, x));
  const okey = sec + '|' + cat;
  const title = [h('b', {}, cat), h('span', { class: 'n' }, g ? '' : '（目前內容沒有這類的組，素材會接在最後）')];
  const head = g ? groupHead(sec, g, ...title) : h('div', { class: 'ghead' }, ...title,
    h('button', { class: 'small', title: '新增一個空的組，用來決定位置', onclick: () => { addGroup(sec, cat, cat); refresh(sec); } }, '＋ 新增位置'));
  const chips = matsFor(sec, cat).map(m => h('span', { class: 'chip', title: words(m.words) },
    h('label', {}, h('input', { type: 'checkbox', checked: diff.selected.has(m), onchange: e => { e.target.checked ? diff.selected.add(m) : diff.selected.delete(m); renderCombos(); } }),
      ' ' + m.name + (diff.temp.includes(m) ? '（暫時）' : '')),
    cat === 'framing' && sec === 'prompt' ? h('input', { class: 'size', placeholder: '尺寸', title: '選到這個鏡頭時，這行用這個尺寸；空白＝沿用第 1 頁的 Size', value: m.size || '',
      onchange: e => { const v = normSize(e.target.value); if (e.target.value.trim() && !v) toast('尺寸格式請寫成 720x1280', true); if (v) m.size = v; else delete m.size; e.target.value = m.size || ''; saveLib(); renderCombos(); } }) : '',
    h('button', { class: 'small', title: '從素材庫刪除', onclick: () => {
      if (!confirm(`刪除素材「${cat}／${m.name}」？`)) return;
      lib.deleted.push(`${m.side}|${m.category}|${m.name}|${content(m)}`);
      lib.materials = lib.materials.filter(x => x !== m); diff.temp = diff.temp.filter(x => x !== m); diff.selected.delete(m); saveLib(); renderDiff();
    } }, '×')));
  return h('div', { class: 'slot' }, head,
    h('div', { class: 'note' }, '目前內容：' + (words(orig) || '（無）')),
    h('label', { class: 'n' }, h('input', { type: 'checkbox', checked: !!diff.original[okey], onchange: e => { diff.original[okey] = e.target.checked; renderCombos(); } }), ' 包含目前內容（原版）'),
    h('div', {}, chips.length ? chips : h('span', { class: 'hint' }, '素材庫還沒有素材：在第 1 頁把組設成這個大類就會自動加入，或在下面手動輸入')),
    manualForm(sec, cat));
}

function renderSide(sec) {
  const box = $('#dSide-' + sec); box.replaceChildren();
  const ung = state.right[sec].filter(i => !i.group && i.word.trim());
  if (ung.length) box.append(h('div', { class: 'blk' }, h('b', {}, '未分組（排在最前面）：'), words(ung)));
  const seen = {};
  for (const g of state.groups[sec]) {
    const cat = catOf(g);
    if (cat === 'commons') { box.append(h('div', { class: 'blk' }, groupHead(sec, g, h('b', {}, g.name), h('span', { class: 'wide' }, words(itemsOf(sec, g)) || '（空）')))); continue; }
    if (seen[cat]) { box.append(h('div', { class: 'blk sub' }, `└ ${g.name}（${cat}，同大類，替換時一併移除）：${words(itemsOf(sec, g))}`)); continue; }
    seen[cat] = true; box.append(slotBox(sec, cat, g));
  }
  for (const cat of VCATS) if (!seen[cat] && (sec === 'prompt' || matsFor(sec, cat).length)) box.append(slotBox(sec, cat, null));
}

/* ---- 組合與衝突處理 ---- */
function buildCombo(choice) {                    // choice：{'prompt|expression': 素材或 null, …}；沒有的鍵＝維持原樣
  const sides = {}, removed = [], warns = [];
  for (const [sec] of SECS) {
    const list = [], push = (arr, variant) => arr.forEach(t => { if (t.word && t.word.trim()) list.push({ word: t.word, weight: t.weight || '', variant }); });
    push(state.right[sec].filter(i => !i.group), false);
    const placed = {};
    for (const g of state.groups[sec]) {
      const cat = catOf(g), m = cat === 'commons' ? null : choice[sec + '|' + cat];
      if (!m) { push(state.right[sec].filter(i => i.group === g.id), false); continue; }
      if (!placed[cat]) { placed[cat] = true; push(m.words, true); }   // 素材放在該大類第一個組的位置，同大類其他組整組移除
    }
    for (const cat of VCATS) { const m = choice[sec + '|' + cat]; if (m && !placed[cat]) push(m.words, true); }
    const byWord = new Map();                    // 重複的詞只留一個，素材的權重優先
    for (const t of list) {
      const k = norm(t.word), old = byWord.get(k);
      if (!old) byWord.set(k, t); else if (t.variant) Object.assign(old, t);
    }
    sides[sec] = byWord;
  }
  for (const [k, p] of [...sides.prompt]) {      // 同一個詞正反向都有：素材優先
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
  const fm = choice['prompt|framing'];
  return { prompt: [...sides.prompt.values()], negative: [...sides.negative.values()], removed, warns, size: (fm && fm.size) || '' };
}

function combos() {
  let out = [{ choice: {}, names: [] }], any = false;
  for (const [sec] of SECS) for (const cat of VCATS) {
    const picked = matsFor(sec, cat).filter(m => diff.selected.has(m));
    if (!picked.length) continue;
    any = true;
    const options = diff.original[sec + '|' + cat] ? [null, ...picked] : picked, tag = sec === 'negative' ? '反向 ' : '';
    if (out.length * options.length > 500) return { list: [], tooMany: true };
    out = out.flatMap(c => options.map(m => ({ choice: { ...c.choice, [sec + '|' + cat]: m }, names: [...c.names, tag + (m ? m.name : `原版 ${cat}`)] })));
  }
  return { list: any ? out : [], tooMany: false };
}
const comboKey = c => c.names.join(' × ');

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
      h('pre', {}, `正向：${words(r.prompt)}\n反向：${words(r.negative)}` + (r.size ? `\n尺寸：${r.size}` : ''))));
  }
}

function renderDiff() { SECS.forEach(([s]) => renderSide(s)); renderCombos(); }

function exportDiff() {
  const picked = combos().list.filter(c => !diff.skip.has(comboKey(c)));
  const lines = picked.map(c => { const r = buildCombo(c.choice); return buildBatchLine(r.prompt, r.negative, r.size ? { Size: r.size } : {}).line; }).filter(Boolean);
  if (!lines.length) return toast('沒有可匯出的組合', true);
  if (lines.length > 100 && !confirm(`將匯出 ${lines.length} 行，確定嗎？`)) return;
  learn();
  const name = outName() + '_diff';
  download(name + '.txt', lines.join('\r\n') + '\r\n');
  setTimeout(() => download(name + '.json', JSON.stringify({ ...snapshot(), library: lib.materials, exclusions: lib.exclusions, combos: picked.map(comboKey) }, null, 1)), 300);
  toast(`已匯出 ${lines.length} 行`);
}

function showPage(n) {
  $('#page1').style.display = n === 1 ? '' : 'none'; $('#page2').style.display = n === 2 ? '' : 'none';
  $('#tab1').className = n === 1 ? 'primary' : ''; $('#tab2').className = n === 2 ? 'primary' : '';
  if (n === 2) { learn(); renderDiff(); }
}
function initDiff() {
  $('#tab1').onclick = () => showPage(1); $('#tab2').onclick = () => showPage(2);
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

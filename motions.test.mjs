import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as lib from './supabase/functions/brain-agents/lib.ts';

function load({ fetchImpl, token = 'jwt' } = {}) {
  const nodes = new Map(), calls = [], listeners = { click: [], change: [], input: [] }, toasts = [];
  const node = s => { if (!nodes.has(s)) nodes.set(s, { value: '', style: {}, dataset: {}, classList: { toggle() {} }, scrollIntoView() {}, showModal() {}, close() {}, addEventListener() {} }); return nodes.get(s); };
  const ctx = { console, crypto: globalThis.crypto, localStorage: { getItem: () => null, setItem() {} }, document: { querySelector: node, querySelectorAll: () => [], addEventListener(t, f) { if (listeners[t]) listeners[t].push(f); } }, setTimeout: () => {}, Blob, URL, AbortSignal, navigator: { clipboard: { writeText: async t => { ctx.__copied = t; } } }, FormData: class { [Symbol.iterator]() { return [][Symbol.iterator](); } } };
  ctx.GTM_AUTH_CONFIG = { url: 'https://proj.supabase.co', key: 'k' };
  ctx.GTM_ACCOUNT = { projectUrl: () => 'https://proj.supabase.co', accessToken: async () => token };
  ctx.fetch = async (url, opts) => { calls.push({ url, body: JSON.parse(opts.body) }); return fetchImpl(JSON.parse(opts.body), run); };
  vm.createContext(ctx);
  for (const f of ['dist/app.js', 'dist/entities.js', 'dist/layers.js', 'dist/agents.js', 'dist/motions.js']) vm.runInContext(fs.readFileSync(f, 'utf8'), ctx);
  const run = s => vm.runInContext(s, ctx), j = s => JSON.parse(vm.runInContext('JSON.stringify(' + s + ')', ctx));
  run("toast=t=>{(globalThis.__toasts=globalThis.__toasts||[]).push(t)}");
  const click = (action, data = {}) => listeners.click.forEach(f => f({ target: { closest: () => ({ dataset: { action, ...data } }) } }));
  const modalHTML = () => { let h = ''; ctx.document.querySelector = s => (s === '#modalContent' ? { set innerHTML(v) { h = v; } } : node(s)); return () => h; };
  return { run, j, calls, click, ctx, toasts: () => ctx.__toasts || [] };
}
const seed = h => h.run(`(()=>{
  const c=current(),E=Entities,s={type:'manual'};
  const seg=E.applyEntity(c,'segments',{name:'Mid-market shippers',summary:'200-2000 staff'},{source:s});
  const seg2=E.applyEntity(c,'segments',{name:'Retail',summary:'Stores'},{source:s});
  const per=E.applyEntity(c,'personas',{name:'VP Operations',summary:'Owns delivery',fields:{pains:'Slow onboarding'}},{source:s});
  const per2=E.applyEntity(c,'personas',{name:'CFO',summary:'Owns budget'},{source:s});
  const off=E.applyEntity(c,'offerings',{name:'Freight Flow',summary:'Software'},{source:s});
  const off2=E.applyEntity(c,'offerings',{name:'Add-on',summary:'Extra'},{source:s});
  const uc=E.applyEntity(c,'usecases',{name:'Faster onboarding',summary:'Cut ramp time'},{source:s});
  const pr=E.applyEntity(c,'proof',{name:'Northwind 31%',summary:'Cut onboarding 31%'},{source:s});
  E.setLinks(c,'personas',per.id,[{layer:'usecases',id:uc.id},{layer:'segments',id:seg.id}],{source:s});
  E.setLinks(c,'offerings',off.id,[{layer:'proof',id:pr.id}],{source:s});
  return {seg:seg.id,seg2:seg2.id,per:per.id,per2:per2.id,off:off.id,off2:off2.id,uc:uc.id,pr:pr.id};
})()`);
const ids = h => JSON.parse(JSON.stringify(seed(h)));
const answer = (h, i, over = {}) => ({
  ok: true, action: 'generate_icp_cell',
  result: { angle: 'Onboarding drags for ops leaders.', pains: [{ point: 'Slow onboarding', refs: [{ layer: 'personas', id: i.per, name: 'VP Operations' }] }], value_props: [{ point: 'Faster ramp', refs: [] }], proof: [{ point: 'Northwind: 31%', refs: [{ layer: 'proof', id: i.pr, name: 'Northwind 31%' }] }], objections: [{ objection: 'Too expensive', response: 'Show total cost', refs: [] }], openers: ['Hi'], discovery_questions: ['How long does onboarding take?'], missing_info: ['Pricing'], ungrounded_figures: [], warnings: [], dropped_refs: 0 },
  basis: null, ...over,
});
// The "server" half of a stand-in: real basis computed by the real lib on the same brain the browser has.
const serverBasis = (h, req) => { const c = h.j('current()'); const x = lib.cellInputs(c, req.segmentId, req.personaId, req.offeringIds); return [...x.roots, ...x.linked]; };

test('the browser and the server compute identical hashes', () => {
  const h = load();
  for (const t of ['', 'a', 'hello world', 'naïve café — “quotes”', '日本語テキスト', '😀 emoji 👩‍💻', 'x'.repeat(5000)]) {
    assert.equal(h.run(`Motions.hashText(${JSON.stringify(t)})`), lib.hashText(t), t.slice(0, 20));
  }
  const items = [{ id: 'a', name: 'A', summary: 's', details: 'd', confidence: 'high', active: true, fields: { b: '2', a: '1' } }, { id: 'b', name: 'é', active: false }, { id: 'c', name: 'C', fields: { x: '  ', y: 5 } }, { id: 'd', name: 'D', fields: null }];
  for (const it of items) assert.equal(h.run(`Motions.itemHash(${JSON.stringify(it)})`), lib.itemHash(it), JSON.stringify(it));
});

test('a cell built from the server\'s record is fresh, and the server and browser agree on what it is built from', () => {
  const h = load(), i = ids(h);
  h.run(`Motions.createMotion(current(),{name:'Outbound',goal:'Pilots',offeringIds:['${i.off}'],segmentIds:['${i.seg}'],personaIds:['${i.per}']})`);
  const req = { segmentId: i.seg, personaId: i.per, offeringIds: [i.off] };
  const basis = serverBasis(h, req);
  assert.deepEqual(basis.map(b => b.layer).sort(), ['offerings', 'personas', 'proof', 'segments', 'usecases']);
  const mid = h.run('current().motions[0].id');
  h.run(`Motions.saveCell(current(),'${mid}','${i.seg}','${i.per}',${JSON.stringify({ content: answer(h, i).result, basis, offeringIds: [i.off] })})`);
  assert.deepEqual(h.j('Motions.cellStatus(current(),current().motions[0],current().motions[0].cells[0])'), { state: 'fresh', reasons: [] });
  // Editing bookkeeping (sources, timestamps) does not make it stale
  h.run(`(()=>{const p=current().layers.personas.find(x=>x.id==='${i.per}');p.updated='2030-01-01';p.origin='research';p.sources=[{url:'https://x.test',title:'x'}]})()`);
  assert.equal(h.j('Motions.cellStatus(current(),current().motions[0],current().motions[0].cells[0])').state, 'fresh');
});

test('a cell goes stale, with a reason, when something it was built from changes', () => {
  const setup = () => {
    const h = load(), i = ids(h);
    h.run(`Motions.createMotion(current(),{name:'Outbound',goal:'Pilots',offeringIds:['${i.off}'],segmentIds:['${i.seg}','${i.seg2}'],personaIds:['${i.per}']})`);
    const mid = h.run('current().motions[0].id');
    h.run(`Motions.saveCell(current(),'${mid}','${i.seg}','${i.per}',${JSON.stringify({ content: answer(h, i).result, basis: serverBasis(h, { segmentId: i.seg, personaId: i.per, offeringIds: [i.off] }), offeringIds: [i.off] })})`);
    const st = () => h.j('Motions.cellStatus(current(),current().motions[0],current().motions[0].cells[0])');
    return { h, i, st };
  };
  const cases = [
    ['an input changes', (h, i) => h.run(`Entities.applyEntity(current(),'personas',{name:'VP Operations',summary:'Now owns cost too'},{id:'${i.per}',source:{type:'manual'}})`), /persona “VP Operations” changed/],
    ['a field of a linked item changes', (h, i) => h.run(`Entities.applyEntity(current(),'usecases',{name:'Faster onboarding',summary:'Cut ramp time',fields:{outcome:'Half the time'}},{id:'${i.uc}',source:{type:'manual'}})`), /use case “Faster onboarding” changed/],
    ['an input is switched off', (h, i) => h.run(`Entities.toggleEntity(current(),'segments','${i.seg}',{source:{type:'manual'}})`), /segment “Mid-market shippers” was switched off/],
    ['a linked item is deleted', (h, i) => h.run(`Entities.removeEntity(current(),'proof','${i.pr}',{source:{type:'manual'}})`), /proof point “Northwind 31%” was deleted/],
    ['a new related item appears', (h, i) => h.run(`(()=>{const o=Entities.applyEntity(current(),'objections',{name:'Too costly',summary:'x'},{source:{type:'manual'}});Entities.setLinks(current(),'objections',o.id,[{layer:'personas',id:'${i.per}'}],{source:{type:'manual'}})})()`), /New related objection “Too costly”/],
    ['the motion gains an offering', (h, i) => h.run(`Motions.updateMotion(current(),current().motions[0].id,{name:'Outbound',goal:'Pilots',offeringIds:['${i.off}','${i.off2}'],segmentIds:['${i.seg}','${i.seg2}'],personaIds:['${i.per}']})`), /Offering “Add-on” is now part of this motion/],
    ['the motion loses an offering', (h, i) => h.run(`Motions.updateMotion(current(),current().motions[0].id,{name:'Outbound',goal:'Pilots',offeringIds:[],segmentIds:['${i.seg}','${i.seg2}'],personaIds:['${i.per}']})`), /Offering “Freight Flow” was removed from this motion/],
    ['the goal changes', (h) => h.run(`Motions.updateMotion(current(),current().motions[0].id,{name:'Outbound',goal:'Expansion',offeringIds:current().motions[0].offeringIds,segmentIds:current().motions[0].segmentIds,personaIds:current().motions[0].personaIds})`), /goal of this motion changed/],
  ];
  for (const [name, change, re] of cases) {
    const { h, i, st } = setup();
    assert.equal(st().state, 'fresh', name + ' (before)');
    change(h, i);
    const s = st();
    assert.equal(s.state, 'stale', name);
    assert.ok(s.reasons.some(r => re.test(r)), name + ': ' + JSON.stringify(s.reasons));
  }
  // A linked item switched off does not leave a ghost reason that cannot be fixed, and unrelated edits do nothing
  const { h, i, st } = setup();
  h.run(`Entities.applyEntity(current(),'segments',{name:'Retail',summary:'Changed'},{id:'${i.seg2}',source:{type:'manual'}})`);
  h.run(`Entities.applyEntity(current(),'personas',{name:'CFO',summary:'Changed'},{id:'${i.per2}',source:{type:'manual'}})`);
  assert.equal(st().state, 'fresh', 'unrelated items do not matter');
  h.run(`Entities.removeEntity(current(),'personas','${i.per}',{source:{type:'manual'}})`);
  assert.equal(st().state, 'orphaned');
});

test('regenerating after a change makes the cell fresh again', () => {
  const h = load(), i = ids(h);
  h.run(`Motions.createMotion(current(),{name:'M',offeringIds:[],segmentIds:['${i.seg}'],personaIds:['${i.per}']})`);
  const mid = h.run('current().motions[0].id'), save = () => h.run(`Motions.saveCell(current(),'${mid}','${i.seg}','${i.per}',${JSON.stringify({ content: answer(h, i).result, basis: serverBasis(h, { segmentId: i.seg, personaId: i.per, offeringIds: [] }), offeringIds: [] })})`);
  save();
  h.run(`Entities.applyEntity(current(),'personas',{name:'VP Operations',summary:'Changed'},{id:'${i.per}',source:{type:'manual'}})`);
  assert.equal(h.j('Motions.summary(current(),current().motions[0])').stale, 1);
  assert.equal(h.run('Motions.staleCount(current())'), 1);
  save();
  assert.deepEqual(h.j('Motions.summary(current(),current().motions[0])'), { ready: 1, stale: 0, empty: 1 - 1, total: 1 });
  assert.equal(h.j('current().motions[0].cells.length'), 1, 'replaced, not duplicated');
});

test('motions are validated, capped, and tidy up their cells', () => {
  const h = load(), i = ids(h);
  const mk = o => h.run(`Motions.createMotion(current(),${JSON.stringify({ name: 'M', segmentIds: [i.seg], personaIds: [i.per], ...o })})`);
  assert.equal(h.run('current().motions'), undefined, 'no motions key until one is created (the database guards new workspaces)');
  assert.equal(h.run('Motions.html(current()).length>0'), true);
  assert.equal(h.run('current().motions'), undefined, 'rendering does not create it either');
  for (const [bad, re] of [[{ name: '  ' }, /Enter a name/], [{ segmentIds: [] }, /at least one segment/], [{ personaIds: ['ghost'] }, /at least one persona/], [{ offeringIds: [i.off, i.off2, 'x', 'y'].slice(0, 2).concat([i.off, i.off2]) }, null]]) {
    if (re) assert.throws(() => mk(bad), re);
  }
  const m = JSON.parse(JSON.stringify(mk({ offeringIds: [i.off, 'ghost', i.off], name: 'x'.repeat(200), goal: 'g'.repeat(500) })));
  assert.deepEqual(m.offeringIds, [i.off], 'unknown and duplicate ids dropped');
  assert.equal(m.name.length, 120); assert.equal(m.goal.length, 300); assert.deepEqual(m.cells, []);
  // a persona list over the limit is refused
  h.run(`for(let n=0;n<5;n++)Entities.applyEntity(current(),'personas',{name:'P'+n,summary:'x'},{source:{type:'manual'}})`);
  const many = h.j("current().layers.personas.map(p=>p.id)");
  assert.throws(() => mk({ personaIds: many.slice(0, 6) }), /up to 5 personas/);
  for (let n = 0; n < 9; n++) mk({ name: 'm' + n });
  assert.throws(() => mk({}), /up to 10 motions/);
  // updating drops cells outside the new grid; removing deletes the motion
  const mid = h.run('current().motions[0].id');
  h.run(`Motions.saveCell(current(),'${mid}','${i.seg}','${i.per}',${JSON.stringify({ content: answer(h, i).result, basis: serverBasis(h, { segmentId: i.seg, personaId: i.per, offeringIds: [] }), offeringIds: [] })})`);
  h.run(`Motions.updateMotion(current(),'${mid}',{name:'M',segmentIds:['${i.seg2}'],personaIds:['${i.per}']})`);
  assert.equal(h.j(`current().motions[0].cells.length`), 0);
  h.run(`Motions.removeMotion(current(),'${mid}')`);
  assert.equal(h.j('current().motions.length'), 9);
  assert.throws(() => h.run(`Motions.removeMotion(current(),'${mid}')`), /no longer exists/);
});

test('saving a cell rejects answers that do not say what they were built from, and cleans the content', () => {
  const h = load(), i = ids(h);
  h.run(`Motions.createMotion(current(),{name:'M',segmentIds:['${i.seg}'],personaIds:['${i.per}']})`);
  const mid = h.run('current().motions[0].id'), good = serverBasis(h, { segmentId: i.seg, personaId: i.per, offeringIds: [] });
  const save = (a, s = i.seg, p = i.per) => h.run(`Motions.saveCell(current(),'${mid}','${s}','${p}',${JSON.stringify(a)})`);
  assert.throws(() => save({ content: {}, basis: [] }), /did not say what it was built from/);
  assert.throws(() => save({ content: {}, basis: [{ layer: 'segments', id: 'x', name: 'n', hash: 'nothex' }] }), /did not say/);
  assert.throws(() => save({ content: {}, basis: good }, i.seg2, i.per), /not part of this motion/);
  assert.throws(() => h.run(`Motions.saveCell(current(),'nope','${i.seg}','${i.per}',{})`), /no longer exists/);
  const cell = JSON.parse(JSON.stringify(save({ content: { angle: 'a'.repeat(900), pains: [{ point: 'p', refs: [{ layer: 'bogus', id: 'x', name: 'n' }, { layer: 'personas', id: i.per, name: 'VP' }] }, { point: '' }, 5], openers: ['1', '2', '3', '4', 7], objections: [{ objection: '', response: 'r' }], hacked: 'x', warnings: ['w'] }, basis: good, offeringIds: ['a', 'a', 5] })));
  assert.equal(cell.content.angle.length, 400);
  assert.deepEqual(cell.content.pains, [{ point: 'p', refs: [{ layer: 'personas', id: i.per, name: 'VP' }] }]);
  assert.deepEqual(cell.content.openers, ['1', '2', '3']); assert.deepEqual(cell.content.objections, []);
  assert.ok(!('hacked' in cell.content)); assert.deepEqual(cell.offeringIds, ['a']);
  assert.equal(cell.id, `${i.seg}:${i.per}`);
});

test('the workspace still validates with motions in it', () => {
  const h = load(), i = ids(h);
  h.run(`Motions.createMotion(current(),{name:'M',segmentIds:['${i.seg}'],personaIds:['${i.per}']})`);
  assert.equal(h.run('valid({version:1,selected:db.selected,companies:db.companies})'), true);
});

/* ---------- The tab ---------- */
const okFetch = (i, h) => async (req) => ({ ok: true, status: 200, json: async () => ({ ...answer(h, i), basis: serverBasis(h, req) }) });
const setupUI = (extra = {}) => {
  let i;
  const h = load({ fetchImpl: async (req, run) => okFetch(i, h)(req), ...extra });
  i = ids(h);
  h.run(`Motions.createMotion(current(),{name:'Outbound <b>x</b>',goal:'Pilots',offeringIds:['${i.off}'],segmentIds:['${i.seg}','${i.seg2}'],personaIds:['${i.per}','${i.per2}']})`);
  return { h, i, mid: h.run('current().motions[0].id') };
};
const tick = () => new Promise(r => setImmediate(r));

test('the tab explains what to do first, then shows a grid with a status for every persona and segment', () => {
  let h = load();
  assert.match(h.run('Motions.html(current())'), /Add at least one segment and one persona/);
  const { h: h2, i } = setupUI();
  const html = h2.run('Motions.html(current())');
  assert.ok(html.includes('Outbound &lt;b&gt;x&lt;/b&gt;') && !html.includes('<b>x</b>'));
  assert.equal((html.match(/Not generated/g) || []).length, 4);
  assert.ok(html.includes('aria-label="Generate VP Operations in Mid-market shippers"') && html.includes('Generate missing (4)'));
  assert.ok(h2.run("LayersExtra.map(x=>x.id)").includes('motions'));
  assert.equal(h2.run("LayersExtra.find(x=>x.id==='motions').badge(current())"), 0);
});

test('generating a cell sends the motion\'s choices only, saves the cell, and shows it', async () => {
  const { h, i, mid } = setupUI();
  h.click('motion-gen', { id: mid, key: `${i.seg}:${i.per}` });
  await tick(); await tick();
  assert.equal(h.calls.length, 1);
  assert.deepEqual(h.calls[0].body, { action: 'generate_icp_cell', company: h.run('current().id'), segmentId: i.seg, personaId: i.per, offeringIds: [i.off], goal: 'Pilots' });
  assert.equal(h.j('current().motions[0].cells.length'), 1);
  assert.deepEqual(h.j('current().motions[0].cells[0].offeringIds'), [i.off]);
  assert.equal(h.run('Motions.busy'), null);
  const html = h.run('Motions.html(current())');
  assert.ok(html.includes('Onboarding drags for ops leaders.') && html.includes('Slow onboarding') && html.includes('proof point: Northwind 31%') && html.includes('How long does onboarding take?'));
  assert.ok(html.includes('1 ready') && html.includes('3 not generated'));
  h.click('motion-copy', { id: mid, key: `${i.seg}:${i.per}` }); await tick();
  assert.match(h.ctx.__copied, /^VP Operations in Mid-market shippers \(Outbound <b>x<\/b>\)\nAngle: Onboarding drags/);
  assert.match(h.ctx.__copied, /\nPains:\n- Slow onboarding/);
});

test('a stale cell shows its reasons, flags the tab, and refreshing fixes it', async () => {
  const { h, i, mid } = setupUI();
  h.click('motion-gen', { id: mid, key: `${i.seg}:${i.per}` }); await tick(); await tick();
  h.run(`Entities.applyEntity(current(),'personas',{name:'VP <i>Ops</i>',summary:'Changed'},{id:'${i.per}',source:{type:'manual'}})`);
  assert.equal(h.run("LayersExtra.find(x=>x.id==='motions').badge(current())"), 1);
  let html = h.run('Motions.html(current())');
  assert.ok(html.includes('Needs refresh') && html.includes('This cell may be out of date.') );
  assert.ok(html.includes('persona “VP &lt;i&gt;Ops&lt;/i&gt;” changed.'), 'the reason names the item as it is now, escaped');
  assert.ok(!html.includes('<i>Ops</i>'));
  assert.ok(html.includes('Refresh stale (1)'));
  h.click('motion-refresh', { id: mid }); await tick(); await tick();
  html = h.run('Motions.html(current())');
  assert.ok(!html.includes('Refresh stale') && !html.includes('This cell may be out of date.'));
  assert.equal(h.run('Motions.staleCount(current())'), 0);
});

test('"generate missing" does cells one at a time, at most six per click, and stops at the first failure', async () => {
  let i, count = 0, failAt = Infinity;
  const h = load({ fetchImpl: async (req) => { count++; if (count >= failAt) return { ok: false, status: 429, json: async () => ({ error: 'Daily agent limit (40) reached. Try again tomorrow.' }) }; return okFetch(i, h)(req); } });
  i = ids(h);
  h.run(`for(let n=0;n<3;n++)Entities.applyEntity(current(),'personas',{name:'Extra '+n,summary:'x'},{source:{type:'manual'}})`);
  const ps = h.j("current().layers.personas.map(p=>p.id)");
  h.run(`Motions.createMotion(current(),{name:'Big',segmentIds:['${i.seg}','${i.seg2}'],personaIds:${JSON.stringify(ps.slice(0, 5))}})`);
  const mid = h.run('current().motions[0].id');
  assert.match(h.run('Motions.html(current())'), /Generate missing \(6 of 10\)/);
  failAt = 4;
  h.click('motion-gen-missing', { id: mid });
  h.click('motion-gen-missing', { id: mid });       // a second click while running does nothing
  for (let n = 0; n < 12; n++) await tick();
  assert.equal(h.calls.length, 4, 'three succeed, the fourth is refused, nothing after it is attempted');
  assert.equal(h.j('current().motions[0].cells.length'), 3);
  assert.match(h.run('Motions.notice'), /^3 cells saved\. Daily agent limit \(40\) reached/);
  assert.match(h.run('Motions.html(current())'), /Daily agent limit/);
  assert.equal(h.run('Motions.busy'), null);
  failAt = Infinity;
  h.click('motion-gen-missing', { id: mid });
  for (let n = 0; n < 20; n++) await tick();
  assert.equal(h.calls.length, 4 + 6, 'six more, the cap');
});

test('an answer that arrives after the workspace changed is discarded', async () => {
  let i;
  const h = load({ fetchImpl: async (req, run) => { run('db=JSON.parse(JSON.stringify(db))'); return okFetch(i, h)(req); } });
  i = ids(h);
  h.run(`Motions.createMotion(current(),{name:'M',segmentIds:['${i.seg}'],personaIds:['${i.per}']})`);
  const mid = h.run('current().motions[0].id');
  h.click('motion-gen', { id: mid, key: `${i.seg}:${i.per}` }); await tick(); await tick();
  assert.equal(h.j('current().motions[0].cells.length'), 0);
  assert.ok(h.toasts().some(t => /discarded/.test(t)));
  assert.equal(h.run('Motions.busy'), null);
});

test('a malformed answer is not saved and is reported', async () => {
  const { h, i, mid } = setupUI({ fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ ok: true, action: 'generate_icp_cell', result: { angle: 'x' }, basis: [] }) }) });
  h.click('motion-gen', { id: mid, key: `${i.seg}:${i.per}` }); await tick(); await tick();
  assert.equal(h.j('current().motions[0].cells.length'), 0);
  assert.match(h.run('Motions.notice'), /did not say what it was built from/);
});

test('deleting an item a cell was built from is reflected without crashing the grid', async () => {
  const { h, i, mid } = setupUI();
  h.click('motion-gen', { id: mid, key: `${i.seg}:${i.per}` }); await tick(); await tick();
  h.run(`Entities.removeEntity(current(),'personas','${i.per}',{source:{type:'manual'}})`);
  const html = h.run('Motions.html(current())');
  assert.ok(html.includes('CFO') && !html.includes('VP Operations in') && !html.includes('This cell may be out of date.'));
  assert.equal(h.run('Motions.staleCount(current())'), 0, 'orphaned cells are not counted as stale');
});

/* ---------- The MCP server must say the same as the browser ---------- */
import * as mcp from './supabase/functions/brain-mcp/lib.ts';

test('the MCP server and the browser agree on hashes and on whether, and why, a cell is stale', () => {
  for (const t of ['', 'abc', '日本語 😀', 'x'.repeat(3000)]) assert.equal(mcp.hashText(t), lib.hashText(t));
  const scenarios = [
    ['nothing changed', () => {}],
    ['an input changed', (h, i) => h.run(`Entities.applyEntity(current(),'personas',{name:'VP Operations',summary:'Changed'},{id:'${i.per}',source:{type:'manual'}})`)],
    ['a linked item changed', (h, i) => h.run(`Entities.applyEntity(current(),'usecases',{name:'Faster onboarding',summary:'Cut ramp time',fields:{outcome:'x'}},{id:'${i.uc}',source:{type:'manual'}})`)],
    ['an input switched off', (h, i) => h.run(`Entities.toggleEntity(current(),'segments','${i.seg}',{source:{type:'manual'}})`)],
    ['a linked item deleted', (h, i) => h.run(`Entities.removeEntity(current(),'proof','${i.pr}',{source:{type:'manual'}})`)],
    ['a new related item', (h, i) => h.run(`(()=>{const o=Entities.applyEntity(current(),'objections',{name:'Costly',summary:'x'},{source:{type:'manual'}});Entities.setLinks(current(),'objections',o.id,[{layer:'personas',id:'${i.per}'}],{source:{type:'manual'}})})()`)],
    ['a new item the persona itself links to', (h, i) => h.run(`(()=>{const o=Entities.applyEntity(current(),'competitors',{name:'FlowCo',summary:'x'},{source:{type:'manual'}});Entities.setLinks(current(),'personas','${i.per}',[{layer:'usecases',id:'${i.uc}'},{layer:'segments',id:'${i.seg}'},{layer:'competitors',id:o.id}],{source:{type:'manual'}})})()`)],
    ['an offering added to the motion', (h, i) => h.run(`Motions.updateMotion(current(),current().motions[0].id,{name:'O',goal:'Pilots',offeringIds:['${i.off}','${i.off2}'],segmentIds:['${i.seg}'],personaIds:['${i.per}']})`)],
    ['an offering removed from the motion', (h, i) => h.run(`Motions.updateMotion(current(),current().motions[0].id,{name:'O',goal:'Pilots',offeringIds:[],segmentIds:['${i.seg}'],personaIds:['${i.per}']})`)],
    ['the goal changed', (h, i) => h.run(`Motions.updateMotion(current(),current().motions[0].id,{name:'O',goal:'Other',offeringIds:['${i.off}'],segmentIds:['${i.seg}'],personaIds:['${i.per}']})`)],
    ['the persona deleted', (h, i) => h.run(`Entities.removeEntity(current(),'personas','${i.per}',{source:{type:'manual'}})`)],
    ['several things at once', (h, i) => { h.run(`Entities.applyEntity(current(),'segments',{name:'Mid-market shippers',summary:'New'},{id:'${i.seg}',source:{type:'manual'}})`); h.run(`Entities.removeEntity(current(),'usecases','${i.uc}',{source:{type:'manual'}})`); }],
  ];
  const seen = new Set();
  for (const [name, change] of scenarios) {
    const h = load(), i = ids(h);
    h.run(`Motions.createMotion(current(),{name:'O',goal:'Pilots',offeringIds:['${i.off}'],segmentIds:['${i.seg}'],personaIds:['${i.per}']})`);
    const mid = h.run('current().motions[0].id');
    h.run(`Motions.saveCell(current(),'${mid}','${i.seg}','${i.per}',${JSON.stringify({ content: answer(h, i).result, basis: serverBasis(h, { segmentId: i.seg, personaId: i.per, offeringIds: [i.off] }), offeringIds: [i.off] })})`);
    change(h, i);
    const company = h.j('current()'), motion = company.motions[0];
    const browser = h.j('Motions.cellStatus(current(),current().motions[0],current().motions[0].cells[0])');
    const server = mcp.cellState(company, motion, motion.cells[0]);
    assert.deepEqual(server, browser, name);
    seen.add(browser.state);
  }
  assert.deepEqual([...seen].sort(), ['fresh', 'orphaned', 'stale'], 'the scenarios cover every state');
});

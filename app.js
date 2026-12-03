/* KU Forestry Scopus Dashboard — standalone static build (GitHub Pages) */
(function () {
'use strict';
const FAC = 'คณะวนศาสตร์ (รวม)';
const COLORS = [getCss('--accent') || '#2f6b4f', getCss('--accent2') || '#b8742e'];
function getCss(v) { try { return getComputedStyle(document.documentElement).getPropertyValue(v).trim(); } catch (e) { return ''; } }

const fmt = {
  int: d3.format(','), f1: d3.format(',.1f'),
  pct: (v) => d3.format(',.1f')(v) + '%',
  pctsign: (v) => (v > 0 ? '+' : '') + d3.format(',.1f')(v) + '%',
  text: (v) => String(v),
  date: (v) => { const d = new Date(String(v) + 'T00:00:00Z'); return isNaN(d) ? String(v) : d3.utcFormat('%-d/%-m/')(d) + (d.getUTCFullYear() + 543); },
};
const f = (v, fn) => (v === null || v === undefined || v === '') ? '—' : fmt[fn || 'int'](v);
const enc = encodeURIComponent, dec = decodeURIComponent;
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
const cell = (tr, text, cls) => { const td = document.createElement('td'); if (cls) td.className = cls; td.textContent = (text === null || text === undefined || text === '') ? '—' : text; tr.append(td); return td; };

/* ---------------- data load + derive ---------------- */
let DATA = null; // {researchers, publications, pubLinks, deptAnnual, metricsHistory, people, depts, insights}

async function loadAll() {
  const [researchers, publications, pubLinks, deptAnnual, metricsHistory, journalMetrics] = await Promise.all([
    d3.csv('data/researchers.csv'),
    d3.csv('data/publications.csv'),
    d3.csv('data/pub_links.csv'),
    d3.csv('data/dept_annual.csv'),
    d3.csv('data/metrics_history.csv'),
    d3.csv('data/journal_metrics.csv').catch(() => []), // may not exist yet / be empty
  ]);
  const snap = (researchers.find((r) => r.snapshot_date) || {}).snapshot_date || '';
  CUR5 = (+String(snap).slice(0, 4)) || new Date().getUTCFullYear();
  const journalByIssn = new Map(journalMetrics.filter((j) => j.issn).map((j) => [j.issn, j]));
  const people = derivePeople(researchers, pubLinks, publications);
  const depts = deriveDepts(people, pubLinks, publications);
  const insights = deriveInsights(researchers, people, depts, publications, pubLinks);
  return { researchers, publications, pubLinks, deptAnnual, metricsHistory, journalByIssn, people, depts, insights };
}

function derivePeople(researchers, links, pubs) {
  const year = new Map(pubs.map((p) => [p.eid, +p.pub_year]));
  const agg = new Map();
  for (const l of links) {
    const a = agg.get(l.researcher_id) || { n: 0, first: 0, y5: 0, minY: null, maxY: null };
    const y = year.get(l.eid);
    a.n += 1; if (l.is_first_author === '1') a.first += 1;
    if (y >= CUR5 - 4 && y <= CUR5) a.y5 += 1;
    if (y) { a.minY = a.minY === null ? y : Math.min(a.minY, y); a.maxY = a.maxY === null ? y : Math.max(a.maxY, y); }
    agg.set(l.researcher_id, a);
  }
  const n = (v) => (v === null || v === undefined || v === '') ? null : +v;
  const rows = researchers.map((r) => {
    const a = agg.get(r.researcher_id);
    return { researcher_id: r.researcher_id, department: r.department, name_th: r.name_th, name_en: r.name_en,
      scopus_author_id: r.scopus_author_id || '', scopus_url: r.scopus_url || '', status: r.status,
      h_index: n(r.h_index), document_count: n(r.document_count), citation_count: n(r.citation_count), cited_by_count: n(r.cited_by_count),
      kuforest_h_index: n(r.kuforest_h_index), linked_pubs: a ? a.n : (r.scopus_author_id ? 0 : null),
      first_author: a ? a.first : null, first_share: a && a.n ? Math.round(1000 * a.first / a.n) / 10 : null,
      pubs_5y: a ? a.y5 : (r.scopus_author_id ? 0 : null), first_year: a ? a.minY : null, last_year: a ? a.maxY : null };
  });
  for (const r of rows) {
    if (r.h_index === null) { r.rank_dept_h = null; r.rank_fac_h = null; continue; }
    r.rank_fac_h = 1 + rows.filter((o) => o.h_index !== null && o.h_index > r.h_index).length;
    r.rank_dept_h = 1 + rows.filter((o) => o.department === r.department && o.h_index !== null && o.h_index > r.h_index).length;
  }
  return rows;
}

let CUR5 = new Date().getUTCFullYear(); // placeholder, refined once researchers loaded (snapshot year)

function deriveDepts(people, links, pubs) {
  const pub = new Map(pubs.map((p) => [p.eid, { y: +p.pub_year, c: +(p.cited_by_count_snapshot || 0) }]));
  const deptOf = new Map(people.map((p) => [p.researcher_id, p.department]));
  const order = [...new Set(people.map((p) => p.department))];
  const md = (a) => { const s = a.filter((x) => x !== null).sort((x, y) => x - y); if (!s.length) return null; const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const mn = (a) => { const s = a.filter((x) => x !== null); return s.length ? s.reduce((p, c) => p + c, 0) / s.length : null; };
  const rd = (v) => v === null ? null : Math.round(v * 10) / 10;
  const rows = [...order, FAC].map((d) => {
    const ppl = d === FAC ? people : people.filter((p) => p.department === d);
    const ids = ppl.filter((p) => p.scopus_author_id);
    const eids = new Set(links.filter((l) => d === FAC || deptOf.get(l.researcher_id) === d).map((l) => l.eid));
    let y5 = 0, prev = 0, cites = 0;
    for (const e of eids) { const p = pub.get(e); if (!p) continue; cites += p.c; if (p.y >= CUR5 - 4 && p.y <= CUR5) y5 += 1; if (p.y >= CUR5 - 9 && p.y <= CUR5 - 5) prev += 1; }
    const hs = ids.map((p) => p.h_index);
    const top = ids.slice().sort((a, b) => (b.h_index ?? -1) - (a.h_index ?? -1))[0];
    return { dept: d, staff: ppl.length, with_id: ids.length, coverage_pct: rd(100 * ids.length / ppl.length),
      mean_h: rd(mn(hs)), median_h: md(hs), max_h: top ? top.h_index : null, top_name: top ? top.name_th : '', top_rid: top ? top.researcher_id : '',
      unique_pubs: eids.size, pubs_5y: y5, pubs_prev5: prev, growth_pct: prev ? rd(100 * (y5 - prev) / prev) : null,
      pubs_per_person_5y: ids.length ? rd(y5 / ids.length) : null, citations: cites,
      mean_docs: rd(mn(ids.map((p) => p.document_count))), mean_cites: rd(mn(ids.map((p) => p.citation_count))), mean_pubs5: rd(mn(ids.map((p) => p.pubs_5y))) };
  });
  const ranked = rows.filter((r) => r.dept !== FAC);
  for (const r of rows) r.rank_mean_h = r.dept === FAC ? null : 1 + ranked.filter((o) => (o.mean_h ?? -1) > (r.mean_h ?? -1)).length;
  return rows;
}

function deriveInsights(researchers, people, depts, pubs, links) {
  const fac = depts.find((d) => d.dept === FAC) || {};
  const ds = depts.filter((d) => d.dept !== FAC);
  const snap = (researchers.find((r) => r.snapshot_date) || {}).snapshot_date || '';
  const lastFull = (+snap.slice(0, 4) || new Date().getFullYear()) - 1, base = lastFull - 5;
  const cnt = (y) => pubs.filter((p) => +p.pub_year === y).length;
  const per = {}; for (const l of links) per[l.eid] = (per[l.eid] || 0) + 1;
  const coauth = Object.values(per).filter((v) => v > 1).length;
  const top = pubs.slice().sort((a, b) => +(b.cited_by_count_snapshot || 0) - +(a.cited_by_count_snapshot || 0))[0] || {};
  const best = ds.slice().sort((a, b) => (b.mean_h ?? -1) - (a.mean_h ?? -1))[0] || {};
  const grow = ds.slice().sort((a, b) => (b.growth_pct ?? -1e9) - (a.growth_pct ?? -1e9))[0] || {};
  const low = ds.slice().sort((a, b) => a.coverage_pct - b.coverage_pct)[0] || {};
  const pl = cnt(lastFull), pb = cnt(base);
  return { snapshot_date: snap, researchers: people.length, with_id: fac.with_id, unique_pubs: pubs.length, citations: fac.citations,
    mean_h: fac.mean_h, median_h: fac.median_h, last_full_year: lastFull, pubs_last_full: pl, base_year: base, pubs_base: pb,
    change_pct: pb ? Math.round(1000 * (pl - pb) / pb) / 10 : null, coauth, coauth_pct: pubs.length ? Math.round(1000 * coauth / pubs.length) / 10 : null,
    top_title: top.title || '', top_cites: +(top.cited_by_count_snapshot || 0), top_year: top.pub_year || '', top_eid: top.eid || '',
    top_mean_dept: best.dept || '', top_mean_h: best.mean_h ?? null, growth_dept: grow.dept || '', growth_pct: grow.growth_pct ?? null,
    low_cov_dept: low.dept || '', low_cov_with: low.with_id, low_cov_staff: low.staff };
}

function personPubs(rid) {
  if (!rid) return [];
  const pub = new Map(DATA.publications.map((p) => [p.eid, p]));
  return DATA.pubLinks.filter((l) => l.researcher_id === rid).map((l) => {
    const p = pub.get(l.eid) || {};
    const vol = [p.volume, p.issue ? '(' + p.issue + ')' : ''].join('');
    const src = [p.source_title, vol, p.pages ? 'pp. ' + p.pages : ''].filter(Boolean).join(', ');
    const j = (DATA.journalByIssn && p.issn) ? DATA.journalByIssn.get(p.issn) : null;
    return { eid: l.eid, title: p.title || '', authors: p.authors || '', pub_year: +p.pub_year || null, source: src, doc_type: p.doc_type || '',
      cited_by: +(p.cited_by_count_snapshot || 0), author_position: +l.author_position || null, author_count: +p.author_count || null,
      scopus_url: p.scopus_url || '', doi: p.doi || '',
      quartile: j && j.highest_quartile ? j.highest_quartile : '', citescore: j && j.citescore ? j.citescore : null };
  }).sort((a, b) => (b.pub_year || 0) - (a.pub_year || 0) || b.cited_by - a.cited_by);
}
function personYears(pubs) {
  if (!pubs.length) return [];
  const ys = pubs.map((p) => p.pub_year).filter(Boolean);
  const out = [];
  for (let y = Math.min(...ys); y <= Math.max(...ys); y += 1) {
    const ps = pubs.filter((p) => p.pub_year === y);
    out.push({ pub_year: y, publications: ps.length, first_author: ps.filter((p) => p.author_position === 1).length, citations_to_date: ps.reduce((s, p) => s + p.cited_by, 0) });
  }
  return out;
}

/* ---------------- chart helpers ---------------- */
function tip(container) {
  const t = el('div', 'ku-tip'); t.hidden = true; container.append(t);
  return {
    show(ev, lines) {
      t.replaceChildren(...lines.map((s, i) => { const d = el('div', i === 0 ? 'ku-tip-h' : ''); d.textContent = s; return d; }));
      t.hidden = false;
      const b = container.getBoundingClientRect(); let x = ev.clientX - b.left + 12; const y = ev.clientY - b.top + 12;
      if (x + t.offsetWidth > b.width) x = Math.max(0, ev.clientX - b.left - t.offsetWidth - 12);
      t.style.left = x + 'px'; t.style.top = y + 'px';
    },
    hide() { t.hidden = true; },
  };
}
function emptyMsg(container, text) { container.replaceChildren(); container.append(el('p', 'ku-empty', text)); }
function barsV(container, rows, o) {
  container.replaceChildren(); container.style.position = 'relative';
  if (!rows.length) { emptyMsg(container, o.empty || 'ไม่มีข้อมูล'); return; }
  const W = Math.max(260, container.clientWidth || 600), H = 220, m = { t: 14, r: 6, b: 24, l: 36 };
  const svg = d3.select(container).append('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', o.label);
  const x = d3.scaleBand().domain(rows.map((r) => r.x)).range([m.l, W - m.r]).padding(0.18);
  const y = d3.scaleLinear().domain([0, d3.max(rows, (r) => r.y) || 1]).nice().range([H - m.b, m.t]);
  svg.append('g').attr('class', 'ku-grid').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(4).tickSize(-(W - m.l - m.r)).tickFormat(d3.format('~s')));
  const step = Math.ceil(rows.length / Math.max(1, Math.floor((W - m.l - m.r) / 38)));
  svg.append('g').attr('class', 'ku-axis').attr('transform', `translate(0,${H - m.b})`)
    .call(d3.axisBottom(x).tickSizeOuter(0).tickValues(x.domain().filter((d, i) => i % step === 0)));
  const tp = tip(container);
  svg.append('g').selectAll('rect').data(rows).join('rect')
    .attr('x', (r) => x(r.x)).attr('width', x.bandwidth()).attr('y', (r) => y(r.y)).attr('height', (r) => y(0) - y(r.y)).attr('rx', 2)
    .style('fill', (r) => r.muted ? '#b9b2a4' : (o.color || COLORS[0]))
    .on('pointerenter pointermove', (ev, r) => tp.show(ev, r.tip)).on('pointerleave', () => tp.hide());
}
function barsH(container, rows, o) {
  container.replaceChildren(); container.style.position = 'relative';
  if (!rows.length) { emptyMsg(container, o.empty || 'ไม่มีข้อมูล'); return; }
  const W = Math.max(260, container.clientWidth || 600), bh = 24, H = rows.length * bh + 28;
  const svg = d3.select(container).append('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', o.label);
  const probe = svg.append('g').attr('class', 'ku-axis');
  let lw = 0; for (const r of rows) { const t = probe.append('text').style('font-size', '12px').text(r.label); lw = Math.max(lw, t.node().getComputedTextLength()); }
  probe.remove();
  const m = { t: 4, r: 44, b: 22, l: Math.min(W * 0.45, lw + 10) };
  const x = d3.scaleLinear().domain([Math.min(0, d3.min(rows, (r) => r.v) || 0), d3.max(rows, (r) => r.v) || 1]).nice().range([m.l, W - m.r]);
  const y = d3.scaleBand().domain(rows.map((r) => r.key)).range([m.t, H - m.b]).padding(0.22);
  svg.append('g').attr('class', 'ku-grid').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(4).tickSize(-(H - m.b - m.t)).tickFormat(d3.format('~s')));
  const tp = tip(container);
  const g = svg.append('g').selectAll('g').data(rows).join('g').style('cursor', o.click ? 'pointer' : null)
    .on('click', (ev, r) => o.click && o.click(r)).on('pointerenter pointermove', (ev, r) => tp.show(ev, r.tip)).on('pointerleave', () => tp.hide());
  g.append('rect').attr('x', (r) => x(Math.min(0, r.v))).attr('y', (r) => y(r.key)).attr('height', y.bandwidth()).attr('width', (r) => Math.abs(x(r.v) - x(0))).attr('rx', 2)
    .style('fill', COLORS[0]);
  g.append('text').attr('x', m.l - 6).attr('y', (r) => y(r.key) + y.bandwidth() / 2).attr('dy', '0.35em').attr('text-anchor', 'end')
    .style('fill', 'var(--fg)').style('font-size', '12px').text((r) => r.label);
  g.append('text').attr('x', (r) => x(Math.max(0, r.v)) + 4).attr('y', (r) => y(r.key) + y.bandwidth() / 2).attr('dy', '0.35em')
    .style('fill', 'var(--fg-muted)').style('font-size', '11px').style('font-variant-numeric', 'tabular-nums').text((r) => r.vl);
  if (o.ref !== null && o.ref !== undefined) {
    svg.append('line').attr('x1', x(o.ref)).attr('x2', x(o.ref)).attr('y1', m.t).attr('y2', H - m.b).style('stroke', COLORS[1]).style('stroke-dasharray', '4 3');
  }
}

/* ---------------- router ---------------- */
function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const parts = h.split('/').filter(Boolean);
  const out = { dept: '', rid: '' };
  for (let i = 0; i < parts.length; i += 2) {
    if (parts[i] === 'dept') out.dept = dec(parts[i + 1] || '');
    if (parts[i] === 'r') out.rid = dec(parts[i + 1] || '');
  }
  return out;
}
function go(dept, rid) {
  let h = '#/';
  if (dept) h += 'dept/' + enc(dept) + '/';
  if (rid) h += 'r/' + enc(rid) + '/';
  location.hash = h;
  window.scrollTo({ top: 0 });
}

/* ---------------- render ---------------- */
function render() {
  const view = document.getElementById('view');
  const p = parseHash();
  const updated = DATA.insights.snapshot_date ? fmt.date(DATA.insights.snapshot_date) : '';
  document.getElementById('ku-updated').textContent = updated ? 'ข้อมูล ณ ' + updated : '';
  if (p.rid) renderProfile(view, p.dept, p.rid);
  else if (p.dept) renderDepartment(view, p.dept);
  else renderOverview(view);
}

function renderOverview(view) {
  const ins = DATA.insights, depts = DATA.depts;
  view.replaceChildren();
  const header = el('header', '', `
    <div class="ku-sub">คณะวนศาสตร์ มหาวิทยาลัยเกษตรศาสตร์ · ข้อมูล Scopus ณ ${f(ins.snapshot_date, 'date')}</div>
    <h1>ภาพรวมผลงานวิจัยคณะวนศาสตร์</h1>
    <p class="ku-lead">อาจารย์ <b>${f(ins.researchers)}</b> คน ใน 6 ภาควิชา มีโปรไฟล์ Scopus <b>${f(ins.with_id)}</b> คน รวมผลงานไม่ซ้ำกัน <b>${f(ins.unique_pubs)}</b> เรื่อง ภาควิชาที่ h-index เฉลี่ยสูงสุดคือ <b>${ins.top_mean_dept}</b> (${f(ins.top_mean_h, 'f1')})</p>`);
  view.append(header);

  const tiles = el('div', 'ku-tiles');
  const tileDefs = [
    ['อาจารย์ที่มี Scopus ID', `${f(ins.with_id)} <span class="ku-muted" style="font-size:16px"> / ${f(ins.researchers)}</span>`],
    ['ผลงานใน Scopus (ไม่ซ้ำ)', f(ins.unique_pubs)],
    ['การอ้างอิงสะสมของผลงานคณะ', f(ins.citations)],
    ['h-index เฉลี่ย / มัธยฐาน', `${f(ins.mean_h, 'f1')} <span class="ku-muted" style="font-size:16px"> / ${f(ins.median_h, 'f1')}</span>`],
    [`ผลงานปี ${ins.last_full_year}`, `${f(ins.pubs_last_full)} <span class="ku-muted" style="font-size:13px;display:block;margin-top:2px">เทียบปี ${ins.base_year}: ${f(ins.change_pct, 'pctsign')}</span>`],
  ];
  for (const [lab, big] of tileDefs) tiles.append(el('div', 'ku-card ku-tile', `<span class="ku-lab">${lab}</span><span class="ku-big">${big}</span>`));
  view.append(tiles);

  view.append(el('div', 'ku-card', `<h2>ข้อสังเกตสำคัญ</h2><ul class="ku-ins">
    <li>ผลงานปี ${ins.last_full_year} มี <b>${f(ins.pubs_last_full)}</b> เรื่อง เปลี่ยนแปลง <b>${f(ins.change_pct, 'pctsign')}</b> จากปี ${ins.base_year} (${f(ins.pubs_base)} เรื่อง)</li>
    <li>ภาควิชาที่ผลงานเติบโตมากที่สุด (5 ปีล่าสุดเทียบ 5 ปีก่อนหน้า) คือ <b>${ins.growth_dept}</b> ${f(ins.growth_pct, 'pctsign')}</li>
    <li>ผลงาน <b>${f(ins.coauth)}</b> เรื่อง (${f(ins.coauth_pct, 'pct')}) มีอาจารย์ของคณะร่วมเขียนมากกว่าหนึ่งคน — สะท้อนความร่วมมือภายในคณะ</li>
    <li>บทความที่ถูกอ้างอิงสูงสุด: <i>${esc(ins.top_title)}</i> (${ins.top_year}, อ้างอิง <b>${f(ins.top_cites)}</b> ครั้ง)</li>
    <li>ความครอบคลุมต่ำสุด: <b>${ins.low_cov_dept}</b> มี Scopus ID ${f(ins.low_cov_with)} จาก ${f(ins.low_cov_staff)} คน ค่าเฉลี่ยของภาควิชานี้จึงอาจไม่สะท้อนทุกคน</li>
  </ul>`));

  const deptWrap = el('div');
  deptWrap.append(el('h2', '', 'ภาควิชา — คลิกเพื่อดูอาจารย์ในภาค'));
  const cards = el('div', 'ku-depts');
  for (const d of depts.filter((d) => d.dept !== FAC)) {
    const b = el('button', 'ku-dept'); b.type = 'button';
    b.innerHTML = `<span class="ku-dn">${d.dept}</span>
      <span class="ku-muted">อาจารย์ ${d.staff} คน · มี Scopus ID ${d.with_id} คน</span>
      <div class="ku-kv">
        <div><b>${f(d.mean_h, 'f1')}</b><span>h-index เฉลี่ย</span></div>
        <div><b>${f(d.unique_pubs)}</b><span>ผลงานทั้งหมด</span></div>
        <div><b>${f(d.pubs_5y)}</b><span>ผลงาน 5 ปี</span></div>
      </div>
      <span class="ku-muted">h-index สูงสุด: ${esc(d.top_name) || '—'} (${f(d.max_h)})</span>`;
    b.addEventListener('click', () => go(d.dept, ''));
    cards.append(b);
  }
  deptWrap.append(cards); view.append(deptWrap);

  const grid2 = el('div', 'ku-grid2');
  const facYearsCard = el('div', 'ku-card', '<h2>ผลงานของคณะรายปี (ไม่นับซ้ำ)</h2>');
  const facChart = el('div', 'ku-chart'); facYearsCard.append(facChart);
  facYearsCard.append(el('p', 'ku-note', 'แถบสีจาง = ปีที่ยังไม่ครบปี หรือผลงานที่กำหนดตีพิมพ์ปีถัดไป'));
  grid2.append(facYearsCard);

  const cmpCard = el('div', 'ku-card');
  cmpCard.innerHTML = `<div class="ku-row"><h2>เปรียบเทียบภาควิชา</h2>
    <select class="ku-sel" id="dept-metric" aria-label="ตัวชี้วัด">
      <option value="mean_h">h-index เฉลี่ย</option>
      <option value="median_h">h-index มัธยฐาน</option>
      <option value="unique_pubs">ผลงานทั้งหมด (ไม่ซ้ำ)</option>
      <option value="pubs_5y">ผลงาน 5 ปีล่าสุด</option>
      <option value="growth_pct">การเติบโต 5 ปี (%)</option>
      <option value="citations">การอ้างอิงสะสม</option>
      <option value="pubs_per_person_5y">ผลงาน 5 ปีต่อคน</option>
      <option value="coverage_pct">สัดส่วนที่มี Scopus ID (%)</option>
    </select></div>`;
  const cmpChart = el('div', 'ku-chart'); cmpCard.append(cmpChart);
  cmpCard.append(el('p', 'ku-note', 'ภาควิชามีจำนวนอาจารย์ต่างกัน ควรดูค่าต่อคนหรือค่ามัธยฐานประกอบ · เส้นประ = ค่าของทั้งคณะ · คลิกแถบเพื่อเปิดภาควิชา'));
  grid2.append(cmpCard);
  view.append(grid2);

  const METRIC = { mean_h: ['h-index เฉลี่ย', 'f1'], median_h: ['h-index มัธยฐาน', 'f1'], unique_pubs: ['ผลงานทั้งหมด', 'int'], pubs_5y: ['ผลงาน 5 ปีล่าสุด', 'int'], growth_pct: ['การเติบโต 5 ปี', 'pctsign'], citations: ['การอ้างอิงสะสม', 'int'], pubs_per_person_5y: ['ผลงาน 5 ปีต่อคน', 'f1'], coverage_pct: ['มี Scopus ID', 'pct'] };
  function drawFacYears() {
    const snapY = +String(ins.snapshot_date).slice(0, 4);
    const rows = DATA.deptAnnual.filter((r) => r.unit === FAC).map((r) => ({ x: String(r.pub_year), y: +r.unique_publications, muted: +r.pub_year >= snapY,
      tip: [String(r.pub_year), `${f(+r.unique_publications)} เรื่อง (ไม่นับซ้ำ)`, `อาจารย์ที่มีผลงาน ${r.researchers_publishing} คน`] })).sort((a, b) => a.x - b.x);
    barsV(facChart, rows, { label: 'จำนวนผลงานของคณะต่อปี' });
  }
  function drawCmp() {
    const k = document.getElementById('dept-metric').value, [lab, fn] = METRIC[k];
    const rows = depts.filter((d) => d.dept !== FAC && d[k] !== null).map((d) => ({ key: d.dept, label: d.dept, v: d[k], vl: f(d[k], fn),
      tip: [d.dept, `${lab}: ${f(d[k], fn)}`, `อาจารย์ ${d.staff} คน (มี ID ${d.with_id})`], dept: d.dept })).sort((a, b) => b.v - a.v);
    const fac = depts.find((d) => d.dept === FAC);
    barsH(cmpChart, rows, { label: 'เปรียบเทียบภาควิชา: ' + lab, click: (r) => go(r.dept, ''), ref: ['mean_h', 'median_h', 'pubs_per_person_5y', 'coverage_pct', 'growth_pct'].includes(k) && fac ? fac[k] : null });
  }
  document.getElementById('dept-metric').addEventListener('change', drawCmp);
  drawFacYears(); drawCmp();

  const heatCard = el('div', 'ku-card', '<h2>ผลงานรายภาควิชา × ปี (10 ปีล่าสุด)</h2>');
  const heatWrap = el('div', 'ku-tw'); heatCard.append(heatWrap); view.append(heatCard);
  drawHeat(heatWrap, depts, DATA.deptAnnual, +String(ins.snapshot_date).slice(0, 4));

  const topCard = el('div', 'ku-card', '<h2>อาจารย์ที่มี h-index สูงสุด 10 อันดับ</h2>');
  const topWrap = el('div', 'ku-tw');
  const table = el('table', 'ku-t');
  table.innerHTML = '<thead><tr><th>#</th><th>อาจารย์</th><th>ภาควิชา</th><th class="n">h-index</th><th class="n">ผลงาน</th><th class="n">อ้างอิง</th><th class="n">5 ปีล่าสุด</th></tr></thead>';
  const tbody = el('tbody');
  DATA.people.filter((r) => r.h_index !== null).sort((a, b) => b.h_index - a.h_index || (b.citation_count || 0) - (a.citation_count || 0)).slice(0, 10).forEach((r, i) => {
    const tr = el('tr', 'ku-click');
    cell(tr, i + 1, 'ku-muted'); cell(tr, r.name_th); cell(tr, r.department, 'ku-muted'); cell(tr, f(r.h_index), 'n');
    cell(tr, f(r.document_count), 'n'); cell(tr, f(r.citation_count), 'n'); cell(tr, f(r.pubs_5y), 'n');
    tr.addEventListener('click', () => go(r.department, r.researcher_id));
    tbody.append(tr);
  });
  table.append(tbody); topWrap.append(table); topCard.append(topWrap); view.append(topCard);
}

function drawHeat(container, depts, deptAnnual, snapY) {
  const years = d3.range(snapY - 9, snapY + 1).map(String);
  const deptNames = depts.map((d) => d.dept);
  const val = new Map(deptAnnual.map((r) => [r.unit + '|' + r.pub_year, +r.unique_publications]));
  const max = d3.max(deptAnnual.filter((r) => r.unit !== FAC && years.includes(String(r.pub_year))), (r) => +r.unique_publications) || 1;
  const t = el('table', 'ku-t ku-heat');
  let thead = '<thead><tr><th>ภาควิชา</th>' + years.map((y) => `<th class="n">${y}</th>`).join('') + '</tr></thead>';
  t.innerHTML = thead;
  const tbody = el('tbody');
  for (const d of deptNames) {
    const tr = el('tr'); if (d !== FAC) { tr.className = 'ku-click'; tr.addEventListener('click', () => go(d, '')); }
    const td0 = el('td'); td0.textContent = d; if (d === FAC) td0.style.fontWeight = '600'; tr.append(td0);
    for (const y of years) {
      const v = val.get(d + '|' + y) || 0; const td = el('td', 'c'); td.textContent = v;
      if (d !== FAC && v) td.style.background = `color-mix(in srgb, ${COLORS[0]} ${Math.round(12 + 70 * v / max)}%, transparent)`;
      tr.append(td);
    }
    tbody.append(tr);
  }
  t.append(tbody); container.replaceChildren(t);
}

function renderDepartment(view, dept) {
  const depts = DATA.depts, ins = DATA.insights;
  const d = depts.find((x) => x.dept === dept);
  view.replaceChildren();
  if (!d) { view.append(el('p', 'ku-empty', 'ไม่พบภาควิชานี้')); return; }
  view.append(el('div', 'ku-crumbs', '<a class="ku-btn" href="#/">← ภาพรวมคณะ</a>'));
  view.append(el('header', '', `
    <div class="ku-sub">ภาควิชา</div>
    <h1>${dept}</h1>
    <p class="ku-lead">อาจารย์ <b>${f(d.staff)}</b> คน มี Scopus ID <b>${f(d.with_id)}</b> คน ผลงานไม่ซ้ำ <b>${f(d.unique_pubs)}</b> เรื่อง อาจารย์ที่ h-index สูงสุดคือ <b>${esc(d.top_name) || '—'}</b> (${f(d.max_h)})</p>`));

  const tiles = el('div', 'ku-tiles');
  const defs = [
    ['h-index เฉลี่ย', `${f(d.mean_h, 'f1')} <span class="ku-muted" style="font-size:13px;display:block;margin-top:2px">คณะ ${f(ins.mean_h, 'f1')}</span>`],
    ['h-index มัธยฐาน', f(d.median_h, 'f1')],
    ['ผลงาน 5 ปีล่าสุด', `${f(d.pubs_5y)} <span class="ku-muted" style="font-size:13px;display:block;margin-top:2px">เทียบ 5 ปีก่อน: ${f(d.growth_pct, 'pctsign')}</span>`],
    ['การอ้างอิงสะสม', f(d.citations)],
    ['อันดับ h-index เฉลี่ยในคณะ', `${f(d.rank_mean_h)} <span class="ku-muted" style="font-size:16px"> / 6</span>`],
  ];
  for (const [lab, big] of defs) tiles.append(el('div', 'ku-card ku-tile', `<span class="ku-lab">${lab}</span><span class="ku-big">${big}</span>`));
  view.append(tiles);

  const grid2 = el('div', 'ku-grid2');
  const yearsCard = el('div', 'ku-card', '<h2>ผลงานของภาควิชารายปี (ไม่นับซ้ำ)</h2>');
  const yearsChart = el('div', 'ku-chart'); yearsCard.append(yearsChart); grid2.append(yearsCard);
  const hCard = el('div', 'ku-card', '<h2>h-index ของอาจารย์ในภาค</h2>');
  const hChart = el('div', 'ku-chart'); hCard.append(hChart);
  hCard.append(el('p', 'ku-note', 'เส้นประ = ค่าเฉลี่ยของภาควิชา · คลิกชื่อเพื่อเปิดโปรไฟล์'));
  grid2.append(hCard);
  view.append(grid2);

  const snapY = +String(ins.snapshot_date).slice(0, 4);
  const yearRows = DATA.deptAnnual.filter((r) => r.unit === dept).map((r) => ({ x: String(r.pub_year), y: +r.unique_publications, muted: +r.pub_year >= snapY,
    tip: [String(r.pub_year), `${r.unique_publications} เรื่อง (ไม่นับซ้ำ)`, `อาจารย์ที่มีผลงาน ${r.researchers_publishing} คน`] })).sort((a, b) => a.x - b.x);
  barsV(yearsChart, yearRows, { label: 'ผลงานของภาควิชาต่อปี', empty: 'ภาควิชานี้ยังไม่มีผลงานใน Scopus' });

  const hRows = DATA.people.filter((r) => r.department === dept && r.h_index !== null).sort((a, b) => b.h_index - a.h_index)
    .map((r) => ({ key: r.researcher_id, label: r.name_th.replace(/^(ศ\.|รศ\.|ผศ\.|อ\.)?\s*(ดร\.)?\s*/, ''), v: r.h_index, vl: String(r.h_index),
      tip: [r.name_th, `h-index ${r.h_index}`, `ผลงาน ${f(r.document_count)} · อ้างอิง ${f(r.citation_count)}`], rid: r.researcher_id }));
  barsH(hChart, hRows, { label: 'h-index ของอาจารย์ในภาควิชา', click: (r) => go(dept, r.rid), ref: d.mean_h });

  const peopleCard = el('div', 'ku-card', '<h2>อาจารย์ในภาควิชา — คลิกเพื่อดูโปรไฟล์</h2>');
  const peopleWrap = el('div', 'ku-tw'); peopleCard.append(peopleWrap); view.append(peopleCard);
  let sortState = { key: 'h_index', dir: -1 };
  const table = el('table', 'ku-t');
  table.innerHTML = `<thead><tr>
    <th class="ku-s" data-k="name_th">อาจารย์ ↕</th><th class="n ku-s" data-k="h_index">h-index ↕</th>
    <th class="n ku-s" data-k="document_count">ผลงาน ↕</th><th class="n ku-s" data-k="citation_count">อ้างอิง ↕</th>
    <th class="n ku-s" data-k="pubs_5y">5 ปีล่าสุด ↕</th><th class="n ku-s" data-k="first_share">ผู้แต่งหลัก % ↕</th><th class="n ku-s" data-k="first_year">ปีแรก ↕</th></tr></thead>`;
  const tbody = el('tbody'); table.append(tbody); peopleWrap.append(table);
  function drawPeople() {
    const { key, dir } = sortState;
    const rows = DATA.people.filter((r) => r.department === dept).sort((a, b) => {
      const x = a[key], y = b[key]; if (x === null || x === undefined) return 1; if (y === null || y === undefined) return -1;
      return (typeof x === 'string' ? x.localeCompare(y, 'th') : x - y) * dir;
    });
    tbody.replaceChildren(...rows.map((r) => {
      const tr = el('tr', 'ku-click');
      const td = cell(tr, r.name_th);
      if (!r.scopus_author_id) { const p = el('span', 'ku-pill'); p.textContent = 'ไม่มี Scopus ID'; td.append(' ', p); }
      cell(tr, f(r.h_index), 'n'); cell(tr, f(r.document_count), 'n'); cell(tr, f(r.citation_count), 'n');
      cell(tr, f(r.pubs_5y), 'n'); cell(tr, f(r.first_share, 'f1'), 'n'); cell(tr, r.first_year === null ? '—' : String(r.first_year), 'n');
      tr.addEventListener('click', () => go(dept, r.researcher_id));
      return tr;
    }));
  }
  table.querySelectorAll('th[data-k]').forEach((th) => th.addEventListener('click', () => {
    const k = th.dataset.k; sortState = { key: k, dir: sortState.key === k ? -sortState.dir : (k === 'name_th' ? 1 : -1) }; drawPeople();
  }));
  drawPeople();
}

function renderProfile(view, dept, rid) {
  const p = DATA.people.find((r) => r.researcher_id === rid);
  view.replaceChildren();
  if (!p) { view.append(el('p', 'ku-empty', 'ไม่พบอาจารย์ท่านนี้')); return; }
  const dep = DATA.depts.find((d) => d.dept === p.department) || {};
  const fac = DATA.depts.find((d) => d.dept === FAC) || {};

  view.append(el('div', 'ku-crumbs', `<a class="ku-btn" href="#/">← ภาพรวมคณะ</a><a class="ku-btn" href="#/dept/${enc(p.department)}/">← ${p.department}</a>`));
  const scopusLink = /^https:\/\//.test(p.scopus_url) ? `<a class="ku-btn" href="${p.scopus_url}" target="_blank" rel="noopener">เปิดโปรไฟล์ใน Scopus ↗</a>` : '';
  view.append(el('header', '', `
    <div class="ku-sub">${p.department}</div>
    <h1>${p.name_th}</h1>
    <div class="ku-row"><span class="ku-muted">${esc(p.name_en)} · Scopus Author ID ${p.scopus_author_id || '—'}</span>${scopusLink}</div>
    ${!p.scopus_author_id ? '<p class="ku-lead">อาจารย์ท่านนี้ยังไม่มี Scopus Author ID ในระบบ KUforest จึงยังไม่มีข้อมูลผลงาน</p>' : ''}`));

  const tiles = el('div', 'ku-tiles');
  const defs = [
    ['h-index', `${f(p.h_index)} <span class="ku-muted" style="font-size:13px;display:block;margin-top:2px">อันดับ ${f(p.rank_dept_h)} ในภาค · ${f(p.rank_fac_h)} ในคณะ</span>`],
    ['ผลงานใน Scopus', `${f(p.document_count)} <span class="ku-muted" style="font-size:13px;display:block;margin-top:2px">5 ปีล่าสุด ${f(p.pubs_5y)} เรื่อง</span>`],
    ['การอ้างอิงสะสม', `${f(p.citation_count)} <span class="ku-muted" style="font-size:13px;display:block;margin-top:2px">จาก ${f(p.cited_by_count)} เอกสารที่อ้างอิง</span>`],
    ['เป็นผู้แต่งหลัก (ชื่อแรก)', `${f(p.first_share, 'pct')} <span class="ku-muted" style="font-size:13px;display:block;margin-top:2px">${f(p.first_author)} เรื่อง</span>`],
    ['ช่วงปีที่มีผลงาน', `${f(p.first_year, 'text')}–${f(p.last_year, 'text')} <span class="ku-muted" style="font-size:13px;display:block;margin-top:2px">KUforest h-index: ${f(p.kuforest_h_index)}</span>`],
  ];
  for (const [lab, big] of defs) tiles.append(el('div', 'ku-card ku-tile', `<span class="ku-lab">${lab}</span><span class="ku-big">${big}</span>`));
  view.append(tiles);

  const pubs = personPubs(rid);
  const years = personYears(pubs);
  const grid2 = el('div', 'ku-grid2');
  const yc = el('div', 'ku-card', '<h2>ผลงานรายปี</h2>'); const yChart = el('div', 'ku-chart'); yc.append(yChart); grid2.append(yc);
  const cc = el('div', 'ku-card', '<h2>การอ้างอิงสะสมของผลงานแยกตามปีที่ตีพิมพ์</h2>'); const cChart = el('div', 'ku-chart'); cc.append(cChart);
  cc.append(el('p', 'ku-note', 'ยอดอ้างอิงที่ผลงานแต่ละปีได้รับรวมถึงวันที่ดึงข้อมูล — ไม่ใช่จำนวนการอ้างอิงที่ได้รับในปีนั้น')); grid2.append(cc);
  view.append(grid2);
  const snapY = +String(DATA.insights.snapshot_date).slice(0, 4);
  barsV(yChart, years.map((r) => ({ x: String(r.pub_year), y: r.publications, muted: r.pub_year >= snapY, tip: [String(r.pub_year), `${r.publications} เรื่อง`, `เป็นผู้แต่งหลัก ${r.first_author} เรื่อง`] })), { label: 'จำนวนผลงานต่อปี', empty: 'ไม่มีผลงานใน Scopus' });
  barsV(cChart, years.map((r) => ({ x: String(r.pub_year), y: r.citations_to_date, tip: [`ผลงานปี ${r.pub_year}`, `อ้างอิงสะสม ${f(r.citations_to_date)} ครั้ง`, `จาก ${r.publications} เรื่อง`] })), { label: 'การอ้างอิงสะสมของผลงานแยกตามปีที่ตีพิมพ์', empty: 'ไม่มีผลงานใน Scopus', color: COLORS[1] });

  const cmpCard = el('div', 'ku-card');
  cmpCard.innerHTML = '<div class="ku-row"><h2>เปรียบเทียบ</h2><select class="ku-sel" id="cmp-select" aria-label="เลือกอาจารย์เพื่อเปรียบเทียบ"></select></div>';
  const cmpTableWrap = el('div', 'ku-tw'); cmpCard.append(cmpTableWrap); view.append(cmpCard);
  const sel = cmpCard.querySelector('#cmp-select');
  const others = DATA.people.filter((r) => r.scopus_author_id && r.researcher_id !== rid);
  const groups = d3.groups(others, (r) => r.department);
  sel.append(new Option('เทียบกับอาจารย์ท่านอื่น…', ''));
  for (const [dname, rs] of groups) { const og = el('optgroup'); og.label = dname; for (const r of rs) og.append(new Option(r.name_th, r.researcher_id)); sel.append(og); }
  function drawCompare() {
    const other = DATA.people.find((r) => r.researcher_id === sel.value);
    const cols = [['อาจารย์ท่านนี้', p, 'person'], ['เฉลี่ยภาควิชา', dep, 'avg'], ['เฉลี่ยคณะ', fac, 'avg']];
    if (other) cols.push([other.name_th, other, 'person']);
    const metrics = [['h-index', 'h_index', 'mean_h', 'f1'], ['ผลงานใน Scopus', 'document_count', 'mean_docs', 'f1'], ['การอ้างอิงสะสม', 'citation_count', 'mean_cites', 'f1'], ['ผลงาน 5 ปีล่าสุด', 'pubs_5y', 'mean_pubs5', 'f1']];
    const t = el('table', 'ku-t');
    t.innerHTML = '<thead><tr><th>ตัวชี้วัด</th>' + cols.map((c) => `<th class="n">${esc(c[0])}</th>`).join('') + '</tr></thead>';
    const tbody = el('tbody');
    for (const [lab, pf, af, fn] of metrics) {
      const tr = el('tr'); cell(tr, lab);
      for (const [, row, kind] of cols) { const v = row[kind === 'person' ? pf : af]; cell(tr, kind === 'person' ? f(v) : f(v, fn), 'n'); }
      tbody.append(tr);
    }
    t.append(tbody); cmpTableWrap.replaceChildren(t);
  }
  sel.addEventListener('change', drawCompare); drawCompare();

  const pubCard = el('div', 'ku-card');
  pubCard.innerHTML = `<div class="ku-row"><h2>รายการผลงาน (<span id="pub-count">${pubs.length}</span>)</h2><input class="ku-in" id="pub-q" type="search" placeholder="ค้นหาชื่อเรื่อง ผู้แต่ง แหล่งตีพิมพ์" aria-label="ค้นหาผลงาน"></div>`;
  const pubWrap = el('div', 'ku-tw'); pubCard.append(pubWrap); view.append(pubCard);
  const ptable = el('table', 'ku-t');
  ptable.innerHTML = `<thead><tr><th>#</th><th>ชื่อเรื่อง</th><th>ผู้แต่ง</th><th class="n ku-s" data-k="pub_year">ปี ↕</th><th>แหล่งตีพิมพ์</th><th>Quartile</th><th>ประเภท</th><th class="n ku-s" data-k="cited_by">Cited by ↕</th></tr></thead>`;
  const ptbody = el('tbody'); ptable.append(ptbody); pubWrap.append(ptable);
  let pstate = { key: 'pub_year', dir: -1, q: '' };
  function drawPubs() {
    const q = pstate.q;
    let rows = pubs.filter((r) => !q || (r.title + ' ' + r.authors + ' ' + r.source).toLowerCase().includes(q));
    rows = rows.slice().sort((a, b) => ((a[pstate.key] || 0) - (b[pstate.key] || 0)) * pstate.dir || (b.pub_year || 0) - (a.pub_year || 0));
    document.getElementById('pub-count').textContent = rows.length;
    if (!rows.length) { const tr = el('tr'); const td = cell(tr, q ? 'ไม่พบผลงานที่ตรงกับคำค้น' : 'ไม่มีผลงานใน Scopus', 'ku-muted'); td.colSpan = 8; ptbody.replaceChildren(tr); return; }
    ptbody.replaceChildren(...rows.map((r, i) => {
      const tr = el('tr'); cell(tr, i + 1, 'ku-muted');
      const td = el('td'); td.innerHTML = /^https:\/\//.test(r.scopus_url) ? `<a href="${r.scopus_url}" target="_blank" rel="noopener">${esc(r.title)}</a>` : esc(r.title); tr.append(td);
      const ta = cell(tr, r.authors);
      if (r.author_position) ta.append(el('div', 'ku-muted', `ผู้แต่งลำดับที่ ${r.author_position}${r.author_count ? ' จาก ' + r.author_count : ''}`));
      cell(tr, r.pub_year === null ? '—' : String(r.pub_year), 'n'); cell(tr, r.source);
      const qtd = el('td');
      if (r.quartile) {
        const qn = r.quartile.replace(/\D/g, '') || '0';
        const badge = el('span', `ku-q ku-q-${qn}`, esc(r.quartile));
        if (r.citescore) badge.title = `CiteScore ${r.citescore}`;
        qtd.append(badge);
      } else { qtd.textContent = '—'; qtd.className = 'ku-muted'; }
      tr.append(qtd);
      cell(tr, r.doc_type, 'ku-muted'); cell(tr, f(r.cited_by), 'n');
      return tr;
    }));
  }
  ptable.querySelectorAll('th[data-k]').forEach((th) => th.addEventListener('click', () => {
    const k = th.dataset.k; pstate = { ...pstate, key: k, dir: pstate.key === k ? -pstate.dir : -1 }; drawPubs();
  }));
  pubCard.querySelector('#pub-q').addEventListener('input', (e) => { pstate = { ...pstate, q: e.target.value.trim().toLowerCase() }; drawPubs(); });
  drawPubs();
}

function esc(s) { const d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; }

/* ---------------- boot ---------------- */
window.addEventListener('hashchange', render);
loadAll().then((data) => {
  DATA = data;
  render();
}).catch((err) => {
  document.getElementById('view').innerHTML = '<p class="ku-empty">โหลดข้อมูลไม่สำเร็จ: ' + esc(err.message) + '</p>';
  console.error(err);
});
})();

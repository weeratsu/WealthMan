/* WealthMan — Net Worth panel (Dec 4 2026)
 * WealthMan = single source of truth for total wealth. Pulls READ-ONLY from CashMan + LoanMan
 * (same endpoints as LegacyMan, js/config-sources.js = window.WM_SOURCES, gitignored),
 * adds WealthMan's own holdings (wm_holdings) + crypto THB cash, then saves snapshot 'wm_networth'
 * (auto-synced to Sheet Settings) for LegacyMan to read.
 */
DL.register('networth', function () {
  const money = DL.money, fmt = DL.fmt, el = document.getElementById('panel-networth');
  const n = v => { const x = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isNaN(x) ? 0 : x; };
  const cfg = window.WM_SOURCES || window.LM_SOURCES || {}, CK = 'wm_nw_src';
  const getJSON = async url => { const r = await fetch(url); const j = await r.json(); if (!j || j.ok === false) throw new Error((j && j.error) || 'API error'); return j; };

  async function cashman() {
    const c = cfg.cashman; if (!c || !c.endpoint) throw new Error('ไม่ได้ตั้งค่า');
    const D = (await getJSON(c.endpoint + '?token=' + encodeURIComponent(c.token))).data || {};
    const fx = {}; (D.fx_log || []).slice().sort((a, b) => (a.date || '') < (b.date || '') ? -1 : 1).forEach(r => { fx[r.cur] = n(r.rate); });
    const bk = {}; (D.banks || []).forEach(b => { bk[b.id] = b.name || b.id; });
    const acc = (D.accounts || []).filter(a => !a.deleted && !a.closed).map(a => { const cur = a.currency || 'THB', rate = cur === 'THB' ? 1 : (fx[cur] || 0);
      return { name: a.name, inst: bk[a.bank] || a.bank || '', cur, bal: n(a.balance), thb: n(a.balance) * rate, as_of: a.balance_date || '', debt: a.type === 'loan' }; });
    const cd = (D.card_due && D.card_due.cards) || {};
    const cards = (D.cards || []).filter(x => !x.deleted).map(x => { const s = cd[x.name]; return { name: x.name, inst: bk[x.bank] || '', bal: s ? n(s.due) + n(s.inst) : n(x.current_balance) }; });
    const R = D.retirement || {};
    const veh = (D.vehicles || []).filter(v => (v.status || 'active') === 'active').map(v => ({ id: v.id || v.plate || v.name, name: [v.name, v.year].filter(Boolean).join(' '), plate: v.plate || '' }));
    return { acc, cards, veh, pvd: { bal: n(R.epf_balance), at: R.epf_updated_at || '' }, sso: { acc: n(R.sso_accumulated), at: R.sso_updated_at || '' }, at: new Date().toISOString() };
  }
  async function loanman() {
    const c = cfg.loanman; if (!c || !c.endpoint) throw new Error('ไม่ได้ตั้งค่า');
    const D = (await getJSON(c.endpoint + '?token=' + encodeURIComponent(c.token))).data || {};
    const ppl = {}; (D.people || []).forEach(p => { ppl[p.id] = p.name; });
    const per = {}, ct = [];
    (D.debtors || []).filter(d => d.status !== 'closed').forEach(d => { let bal = n(d.openP);
      (D.txns || []).filter(t => t.did === d.id).forEach(t => { bal += t.type === 'borrow' ? n(t.amt) : -n(t.amt); });
      const v = (d.bal_now != null && d.bal_now !== '') ? n(d.bal_now) : Math.max(bal, 0), nm = ppl[d.pid] || d.name || '-';
      per[nm] = (per[nm] || 0) + v;
      if (v > 0.005) { let end = ''; if (d.start && +d.months > 0) { const s = new Date(d.start); s.setMonth(s.getMonth() + +d.months); end = s.toISOString().slice(0, 10); }
        ct.push({ name: nm, label: d.name || '', v, end, inst: +d.inst || 0 }); } });
    return { list: Object.entries(per).filter(([, v]) => Math.abs(v) > 0.005).map(([name, bal]) => ({ name, bal })), ct, at: new Date().toISOString() };
  }
  async function ipf() {
    const c = cfg.ipf; if (!c || !c.endpoint) throw new Error('ไม่ได้ตั้งค่า');
    const r = await fetch(c.endpoint, { method: 'POST', body: JSON.stringify({ token: c.token, action: 'get' }) }); const j = await r.json(); if (!j || j.ok === false) throw new Error((j && j.error) || 'API error');
    const list = [], today = new Date();
    (j.rows || []).filter(r => r.legacy === 'Y' || r.legacy === true).forEach(r => { let B = r.bought; if (typeof B === 'string') try { B = JSON.parse(B); } catch (e) { B = []; }
      (Array.isArray(B) ? B : [B]).filter(x => x && (x.kind || 'main') === 'main' && ['bought', 'active', '', undefined].includes(x.status) && x.date).forEach(x => {
        const st = new Date(x.date); let yr = 0; for (let y = 0; y < 120; y++) { if (new Date(st.getFullYear() + y, st.getMonth(), st.getDate()) <= today) yr = y + 1; else break; }
        const sv = Array.isArray(x.sv) ? (+x.sv[yr - 1] || 0) : (+x.sv || 0);
        list.push({ who: r.name || '', name: x.name || '-', no: x.no || '', v: sv, yr, div: +x.div_acc || 0, payouts: x.payouts || [], div_map: x.div || {}, end: x.end || '' }); }); });
    return { list, at: new Date().toISOString() };
  }
  function wmOwn() {
    let H = []; try { H = JSON.parse(localStorage.getItem('wm_holdings') || '[]') || []; } catch (e) {}
    const byCls = {}; H.forEach(h => { const k = h.cls || 'Other'; byCls[k] = (byCls[k] || 0) + (h.mv != null ? n(h.mv) : n(h.inv)); });
    const W = {}; DL.allTrades().filter(t => t.asset_class === 'crypto').forEach(t => { const w = DL.trxAmName(t) || t.exchange || '-', v = +t.total_thb || 0;
      if (t.type === 'DEP' || t.type === 'ADJ') W[w] = (W[w] || 0) + v; else if (t.type === 'WDR') W[w] = (W[w] || 0) - v - (+t.fee_thb || 0);
      else if (DL.isBuy(t)) W[w] = (W[w] || 0) - v; else if (DL.isSell(t)) W[w] = (W[w] || 0) + v; });
    return { byCls, cash: W };
  }

  let COL = {}; try { COL = JSON.parse(localStorage.getItem('wm_nw_col') || '{}') || {}; } catch (e) {}
  let SRC = {}; try { SRC = JSON.parse(localStorage.getItem(CK) || '{}') || {}; } catch (e) {}
  const ERR = {};
  const STAT = { msg: '', at: SRC._at || '' };
  const setStat = (m, cls) => { STAT.msg = m; const s = document.getElementById('nwStat'); if (s) { s.textContent = m; s.style.color = cls === 'err' ? 'var(--error,#d33)' : cls === 'ok' ? 'var(--success)' : 'var(--muted)'; } };
  async function pull() {
    setStat('⏳ กำลังดึง CashMan / LoanMan / IPF…');
    await Promise.all([['cashman', cashman], ['loanman', loanman], ['ipf', ipf]].map(async ([k, f]) => { try { SRC[k] = await f(); delete ERR[k]; } catch (e) { ERR[k] = String(e.message || e); } }));
    SRC._at = new Date().toISOString(); try { localStorage.setItem(CK, JSON.stringify(SRC)); } catch (e) {}
    draw();
    const ek = Object.keys(ERR); setStat(ek.length ? '⚠ ดึงไม่สำเร็จ: ' + ek.join(', ') : '✅ ดึงแล้ว ' + new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) + ' · กำลังบันทึกขึ้นชีต…', ek.length ? 'err' : 'ok');
    if (window.wmSheet && wmSheet.push) { try { await wmSheet.push(); setStat((ek.length ? '⚠ บางแหล่งดึงไม่สำเร็จ · ' : '✅ ดึงแล้ว · ') + '☁ บันทึกขึ้นชีตแล้ว ' + new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), ek.length ? 'err' : 'ok'); } catch (e) { setStat('⚠ บันทึกขึ้นชีตไม่สำเร็จ: ' + (e.message || e), 'err'); } }
  }

  function draw() {
    const TAB = localStorage.getItem('wm_nw_tab') || 'nw';
    const cm = SRC.cashman || {}, lm = SRC.loanman || {}, wm = wmOwn();
    const A = [], L = [];
    (cm.acc || []).forEach(x => (x.debt ? L : A).push({ g: x.debt ? 'หนี้เงินกู้' : 'เงินฝาก', name: x.name + (x.inst ? ' · ' + x.inst : ''), v: Math.abs(x.thb), src: 'CashMan', at: x.as_of }));
    (cm.cards || []).filter(x => x.bal).forEach(x => L.push({ g: 'บัตรเครดิต', name: x.name, v: Math.abs(x.bal), src: 'CashMan' }));
    if (cm.pvd && cm.pvd.bal) A.push({ g: 'เกษียณ', name: 'กองทุนสำรองเลี้ยงชีพ', v: cm.pvd.bal, src: 'CashMan', at: cm.pvd.at });
    if (cm.sso && cm.sso.acc) A.push({ g: 'เกษียณ', name: 'ประกันสังคม (ชราภาพสะสม)', v: cm.sso.acc, src: 'CashMan', at: cm.sso.at });
    Object.entries(wm.byCls).forEach(([k, v]) => A.push({ g: 'การลงทุน', name: k, v, src: 'WealthMan' }));
    Object.entries(wm.cash).filter(([, v]) => Math.abs(v) > 0.005).forEach(([k, v]) => A.push({ g: 'การลงทุน', name: 'เงินบาทใน ' + k, v, src: 'WealthMan' }));
    (lm.list || []).forEach(x => A.push({ g: 'ให้ยืม', name: x.name, v: x.bal, src: 'LoanMan' }));
    let MAN = []; try { MAN = JSON.parse(localStorage.getItem('wm_nw_manual') || '[]') || []; } catch (e) {}
    MAN.forEach(m => { if (+m.v) A.push({ g: m.g || 'อื่นๆ', name: m.name, v: +m.v, src: 'กรอกเอง', at: m.at });
      if (+m.loan) L.push({ g: 'หนี้ ' + (m.g || 'อื่นๆ'), name: m.name, v: +m.loan, src: 'กรอกเอง', at: m.at }); });
    ((SRC.ipf || {}).list || []).forEach(x => { if (x.v) A.push({ g: 'ประกันชีวิต', name: x.name + (x.no ? ' · ' + x.no : '') + ' (เวนคืนปีที่ ' + x.yr + ')', v: x.v, src: 'IPF' }); if (x.div) A.push({ g: 'ประกันชีวิต', name: 'ปันผลสะสม · ' + x.name, v: x.div, src: 'IPF' }); });
    const sa = A.reduce((s, x) => s + x.v, 0), sl = L.reduce((s, x) => s + x.v, 0), nw = sa - sl;
    const grp = arr => { const o = {}; arr.forEach(x => { (o[x.g] = o[x.g] || []).push(x); }); return Object.entries(o).map(([g, xs]) => ({ g, xs, v: xs.reduce((s, x) => s + x.v, 0) })).sort((a, b) => b.v - a.v); };
    const GA = grp(A), GL = grp(L), PAL = ['#9333ea', '#3b82f6', '#f59e0b', '#22c55e', '#ef4444', '#06b6d4'];
    const bar = GA.map((g, i) => `<div title="${g.g} ${sa ? fmt(g.v / sa * 100, 1) : 0}%" style="width:${sa ? g.v / sa * 100 : 0}%;background:${PAL[i % 6]}"></div>`).join('');
    const tbl = (G, tot, col) => `<table class="rpt"><thead><tr><th>รายการ</th><th>ที่มา</th><th style="text-align:right">มูลค่า (฿)</th><th style="text-align:right">สัดส่วน</th></tr></thead><tbody>` +
      G.map((g, i) => `<tr data-g="${g.g}" style="font-weight:600;cursor:pointer;background:var(--surface2,rgba(0,0,0,.03))"><td><span class="nw-car">${COL[g.g] ? '▸' : '▾'}</span> ${col ? `<span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${PAL[i % 6]};margin-right:8px"></span>` : ''}${g.g}</td><td></td><td style="text-align:right">${money(g.v, 2)}</td><td style="text-align:right">${tot ? fmt(g.v / tot * 100, 1) + '%' : ''}</td></tr>` +
        g.xs.sort((a, b) => b.v - a.v).map(x => `<tr data-p="${g.g}"${COL[g.g] ? ' style="display:none"' : ''}><td style="padding-left:28px">${x.name}</td><td style="color:var(--muted)">${x.src}${x.at ? ' · ' + DL.dmy(String(x.at).slice(0, 10)) : ''}</td><td style="text-align:right">${money(x.v, 2)}</td><td></td></tr>`).join('')).join('') + `</tbody></table>`;
    const errs = Object.entries(ERR).map(([k, e]) => `<div style="color:var(--error,#d33);font-size:12px">⚠ ${k}: ${e}</div>`).join('');
    const kp = (l, v, c) => `<div class="kpi"><div class="label">${l}</div><div class="value"${c ? ` style="color:${c}"` : ''}>${money(v, 0)} <span class="unit">THB</span></div></div>`;
    el.innerHTML = `<div class="top"><div><h1>Net Worth</h1><div class="sub">รวมทรัพย์สินทุกชนิด · CashMan ${cm.at ? DL.dmy(cm.at.slice(0, 10)) : '—'} · LoanMan ${lm.at ? DL.dmy(lm.at.slice(0, 10)) : '—'} · IPF ${(SRC.ipf||{}).at ? DL.dmy(SRC.ipf.at.slice(0, 10)) : '—'}</div></div><div style="display:flex;gap:6px"><button class="btn" id="nwExp">▾ Expand all</button><button class="btn" id="nwCol">▸ Collapse all</button><button class="btn" id="nwPull">🔄 ดึงข้อมูลใหม่</button></div></div><div id="nwStat" style="font-size:12px;margin:6px 0;color:var(--muted)">${STAT.msg || (SRC._at ? 'ดึงล่าสุด ' + new Date(SRC._at).toLocaleString('en-GB') : '')}</div>${errs}
      <div id="nwTabs" style="display:flex;gap:6px;margin:6px 0 12px">${[['nw', '🏦 Net Worth'], ['tl', '🕰️ Timeline ตามอายุ']].map(([k, l]) => `<button data-nt="${k}" style="height:32px;padding:0 14px;border-radius:16px;font-size:13px;cursor:pointer;border:1px solid var(--primary);${TAB === k ? 'background:var(--primary);color:#fff' : 'background:transparent;color:var(--primary)'}">${l}</button>`).join('')}</div>
      <div id="nwTlWrap" class="card" style="${TAB === 'tl' ? '' : 'display:none'}"><h2>🕰️ Timeline เงินที่จะได้รับตามอายุ</h2><div id="nwTl"></div></div><div id="nwMain" style="${TAB === 'tl' ? 'display:none' : ''}"><div class="kpis">${kp('ทรัพย์สินรวม', sa)}${kp('หนี้สินรวม', sl, 'var(--error,#d33)')}${kp('ทรัพย์สินสุทธิ', nw, nw >= 0 ? 'var(--success)' : 'var(--error,#d33)')}</div>
      <div class="card"><h2>ทรัพย์สิน</h2><div style="display:flex;height:14px;border-radius:7px;overflow:hidden;margin:0 0 12px">${bar}</div>${tbl(GA, sa, true)}</div>
      ${GL.length ? `<div class="card" style="margin-top:12px"><h2>หนี้สิน</h2>${tbl(GL, sl, false)}</div>` : ''}
      <div class="card" style="margin-top:12px"><h2>➕ ทรัพย์สินที่กรอกเอง <small style="font-weight:400;color:var(--muted)">บ้าน · ที่ดิน · รถ · ทองเก็บเอง ฯลฯ</small></h2><div id="nwMan"></div></div>
      <div style="font-size:11px;color:var(--muted);margin-top:8px">การลงทุน = ยอดจาก Dashboard ของ WealthMan (เปิด Dashboard ก่อนเพื่ออัปเดต) · ยอดนี้บันทึกเป็น wm_networth ให้ LegacyMan อ่าน</div></div>`;
    el.querySelectorAll('tr[data-g]').forEach(tr => tr.onclick = () => { const g = tr.dataset.g; COL[g] = !COL[g]; localStorage.setItem('wm_nw_col', JSON.stringify(COL));
      tr.querySelector('.nw-car').textContent = COL[g] ? '▸' : '▾'; el.querySelectorAll('tr[data-p]').forEach(r => { if (r.dataset.p === g) r.style.display = COL[g] ? 'none' : ''; }); });
    const setAll = v => { el.querySelectorAll('tr[data-g]').forEach(tr => { COL[tr.dataset.g] = v; tr.querySelector('.nw-car').textContent = v ? '▸' : '▾'; }); el.querySelectorAll('tr[data-p]').forEach(r => r.style.display = v ? 'none' : ''); localStorage.setItem('wm_nw_col', JSON.stringify(COL)); };
    document.getElementById('nwExp').onclick = () => setAll(false); document.getElementById('nwCol').onclick = () => setAll(true);
    (function timeline() {
      const by = +((DL.loadProfile() || {}).birthdate || '1981').slice(0, 4), E = [], now = new Date(), Y0 = now.getFullYear();
      const add = (d, v, what, src, sure) => { if (!d || !v) return; const y = +String(d).slice(0, 4); if (y < Y0) return; E.push({ y, age: y - by, d: String(d).slice(0, 10), v, what, src, sure }); };
      ((SRC.ipf || {}).list || []).forEach(x => { (x.payouts || []).forEach(p => add(p.d, +p.amt, '💵 ' + x.name + (p.note ? ' · ' + p.note : ''), 'IPF', true));
        const dF = Object.entries(x.div_map || {}).filter(([, v]) => v[1] !== 'a').reduce((s, [, v]) => s + v[0], 0) + (x.div || 0);
        const last = (x.payouts || []).map(p => p.d).sort().pop(); if (dF && last) add(last, dF, '🎁 ปันผลสะสม · ' + x.name, 'IPF', false); });
      const birth = (DL.loadProfile() || {}).birthdate || '';
      const lots = {}; DL.allTrades().filter(t => DL.isBuy(t) && t.sellable_date).forEach(t => { const k = t.sellable_date.slice(0, 4) + '|' + t.security; lots[k] = (lots[k] || { d: t.sellable_date, s: t.security, v: 0 }); lots[k].v += (+t.total_thb || 0); });
      let H = {}; try { (JSON.parse(localStorage.getItem('wm_holdings') || '[]') || []).forEach(h => H[h.s] = h); } catch (e) {}
      const _P = (() => { try { return JSON.parse(localStorage.getItem('dimelog_prices') || '{}') || {}; } catch (e) { return {}; } })(), _u = {};
      DL.allTrades().forEach(t => { const u = +t.units || 0; if (DL.isBuy(t)) _u[t.security] = (_u[t.security] || 0) + u; else if (DL.isSell(t)) _u[t.security] = (_u[t.security] || 0) - u; });
      const _lu = {}; DL.allTrades().filter(t => DL.isBuy(t) && t.sellable_date).forEach(t => { const k = t.sellable_date.slice(0, 4) + '|' + t.security; _lu[k] = (_lu[k] || 0) + (+t.units || 0); });
      Object.entries(lots).forEach(([k, l]) => { const pr = +_P[l.s], hu = _u[l.s] || 0, bu = _lu[k] || 0; const units = Math.min(bu, Math.max(hu, 0)); if (units <= 1e-6) return;
        const v = pr ? pr * units : l.v * (units / (bu || 1)); add(l.d, v, '📈 ขายได้ไม่เสียสิทธิ์ · ' + l.s + ' (' + (DL.typeOf(l.s) || '') + ')' + (pr ? '' : ' · ต้นทุน'), 'WealthMan', false); });
      const tY = new Date().toISOString().slice(0, 10);
      ((lm.ct) || []).forEach(x => add(x.end && x.end > tY ? x.end : tY, x.v, '🤝 เงินให้ยืมคืน · ' + x.name + (x.label ? ' (' + x.label + ')' : '') + (x.end ? ' · ครบงวด ' + DL.dmy(x.end) : ' · ไม่กำหนดวันคืน'), 'LoanMan', false));
      if (cm.sso && cm.sso.acc) add((by + 55) + '-01-01', cm.sso.acc, '🏥 ประกันสังคม ชราภาพ (ยอดสะสมตอนนี้)', 'CashMan', false);
      if (cm.pvd && cm.pvd.bal) add((by + 60) + '-01-01', cm.pvd.bal, '💼 กองทุนสำรองเลี้ยงชีพ (สมมติออกอายุ 60 · ยอดตอนนี้)', 'CashMan', false);
      E.sort((a, b) => a.d < b.d ? -1 : 1); let cum = 0;
      const ages = {}; E.forEach(e => { (ages[e.age] = ages[e.age] || []).push(e); });
      document.getElementById('nwTl').innerHTML = E.length ? `<style>#nwTl table{table-layout:fixed;width:100%}#nwTl th,#nwTl td{vertical-align:top;font-family:var(--font)!important;padding:8px 10px}#nwTl th:nth-child(1),#nwTl td:nth-child(1){width:48px;text-align:center}#nwTl th:nth-child(2),#nwTl td:nth-child(2){width:56px;text-align:center}#nwTl th:nth-child(3),#nwTl td:nth-child(3){text-align:left!important;white-space:normal;line-height:1.5}#nwTl th:nth-child(4),#nwTl td:nth-child(4){width:90px;text-align:left}#nwTl th:nth-child(5),#nwTl td:nth-child(5),#nwTl th:nth-child(6),#nwTl td:nth-child(6){width:110px;text-align:right;font-variant-numeric:tabular-nums}#nwTl td small{display:inline-block;margin-left:4px}</style><table class="rpt"><thead><tr><th>อายุ</th><th>ปี</th><th>รายการ</th><th>ที่มา</th><th style="text-align:right">บาท</th><th style="text-align:right">สะสม</th></tr></thead><tbody>` +
        Object.entries(ages).map(([a, es]) => es.map((e, i) => { cum += e.v; return `<tr><td>${i ? '' : '<b>' + a + '</b>'}</td><td>${i ? '' : e.y}</td><td>${e.what}${e.sure ? ' <small style="color:var(--success)">รับประกัน</small>' : ' <small style="color:var(--muted)">ประมาณ</small>'}</td><td style="color:var(--muted)">${e.src}</td><td style="text-align:right">${money(e.v, 0)}</td><td style="text-align:right;font-weight:600">${money(cum, 0)}</td></tr>`; }).join('')).join('') +
        `</tbody></table><div style="font-size:11px;color:var(--muted);margin-top:4px">RMF/SSF/ESG = มูลค่าตลาดปัจจุบัน (NAV ล่าสุด × หน่วยของ lot นั้น) · ประกันสังคม/PVD = ยอดสะสมตอนนี้ (ยังไม่รวมเงินเพิ่มในอนาคต) · ประกัน = จาก IPF (ลูกค้าที่ติ๊ก "แสดงใน LegacyMan")</div>` : '<div style="color:var(--muted)">ยังไม่มีข้อมูล</div>';
    })();
    (function manUI() {
      const box = document.getElementById('nwMan'); if (!box) return;
      let M = []; try { M = JSON.parse(localStorage.getItem('wm_nw_manual') || '[]') || []; } catch (e) {}
      const V = (cm.veh || []); V.forEach(v => { if (!M.some(m => m.cm === v.id)) M.push({ cm: v.id, g: 'รถ', name: v.name + (v.plate ? ' · ' + v.plate : ''), v: 0, loan: 0, at: '' }); });
      const G = ['บ้าน / ที่ดิน', 'รถ', 'ทองเก็บเอง', 'ของสะสม', 'อื่นๆ'], sv = () => { localStorage.setItem('wm_nw_manual', JSON.stringify(M)); draw(); };
      const inp = 'height:34px;box-sizing:border-box;padding:0 10px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--text);font:inherit;font-size:13px;width:100%';
      box.innerHTML = `<style>#nwMan .mt{width:100%;table-layout:fixed}#nwMan .mt th,#nwMan .mt td{padding:8px 10px;vertical-align:middle}#nwMan .mt th:nth-child(1){width:110px}#nwMan .mt th:nth-child(3),#nwMan .mt th:nth-child(4){width:130px;text-align:right}#nwMan .mt th:nth-child(5){width:100px}#nwMan .mt th:nth-child(6){width:96px}#nwMan .mt td:nth-child(3),#nwMan .mt td:nth-child(4){text-align:right;font-variant-numeric:tabular-nums}
        #nwMan .mf{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,2fr) minmax(0,1fr) minmax(0,1fr) minmax(0,1.1fr) max-content;gap:8px;margin-top:12px;align-items:center}#nwMan .mf>*{min-width:0}@media(max-width:1000px){#nwMan .mf{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}#nwMan .mf #nmN{grid-column:span 2}}</style>
        <table class="rpt mt"><thead><tr><th>กลุ่ม</th><th>รายการ</th><th>มูลค่า (฿)</th><th>หนี้คงค้าง (฿)</th><th>ณ วันที่</th><th></th></tr></thead><tbody>` +
        (M.length ? M.map((m, i) => `<tr><td>${m.g}</td><td>${m.name}${m.cm ? ' <small style="color:var(--muted)">· CashMan</small>' : ''}</td><td>${+m.v ? money(+m.v, 0) : '<span style="color:var(--error,#d33)">ยังไม่ใส่</span>'}</td><td>${+m.loan ? money(+m.loan, 0) : '-'}</td><td>${m.at ? DL.dmy(m.at) : '-'}</td><td style="white-space:nowrap;text-align:right"><button class="btn" data-e="${i}" title="แก้ไข">✏️</button>${m.cm ? '' : ` <button class="btn" data-d="${i}" title="ลบ">🗑</button>`}</td></tr>`).join('') : '<tr><td colspan="6" style="color:var(--muted)">ยังไม่มีรายการ</td></tr>') +
        `</tbody></table>
        <div class="mf"><select id="nmG" style="${inp}">${G.map(g => `<option>${g}</option>`).join('')}</select><input id="nmN" style="${inp}" placeholder="ชื่อรายการ เช่น บ้านนนทบุรี"><input id="nmV" type="number" style="${inp};text-align:right" placeholder="มูลค่าประเมิน"><input id="nmL" type="number" style="${inp};text-align:right" placeholder="หนี้คงค้าง (ถ้ามี)"><input id="nmA" type="date" style="${inp}"><button class="btn" id="nmAdd" style="height:34px;white-space:nowrap">➕ เพิ่ม</button></div>
        <div style="font-size:11px;color:var(--muted);margin-top:6px">รถดึงรายชื่อจาก CashMan อัตโนมัติ (ใส่มูลค่าเองด้วย ✏️) · มูลค่า = ราคาที่ขายได้จริง · หนี้คงค้าง (สินเชื่อบ้าน/รถ) ไปอยู่ฝั่งหนี้สิน</div>`;
      let EI = -1; const $ = id => document.getElementById(id);
      $('nmAdd').onclick = () => { const o = { g: $('nmG').value, name: $('nmN').value.trim(), v: +$('nmV').value || 0, loan: +$('nmL').value || 0, at: $('nmA').value || new Date().toISOString().slice(0, 10) };
        if (!o.name) { DL.toast('ใส่ชื่อรายการก่อน', 'err'); return; } const ed = EI >= 0; if (ed) M[EI] = Object.assign(M[EI], o); else M.push(o); sv(); DL.toast(ed ? 'แก้ไขแล้ว' : 'เพิ่มแล้ว'); };
      box.querySelectorAll('[data-e]').forEach(b => b.onclick = () => { const m = M[EI = +b.dataset.e]; $('nmG').value = m.g; $('nmN').value = m.name; $('nmV').value = m.v || ''; $('nmL').value = m.loan || ''; $('nmA').value = m.at || ''; $('nmAdd').textContent = '✓ บันทึก'; $('nmV').focus(); });
      box.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { if (!confirm('ลบ ' + M[+b.dataset.d].name + ' ?')) return; M.splice(+b.dataset.d, 1); sv(); });
    })();
    el.querySelectorAll('[data-nt]').forEach(b => b.onclick = () => { localStorage.setItem('wm_nw_tab', b.dataset.nt); draw(); });
    document.getElementById('nwPull').onclick = () => { document.getElementById('nwPull').textContent = 'กำลังดึง…'; pull(); };
    try { const snap = JSON.stringify({ at: new Date().toISOString().slice(0, 10), assets: sa, debts: sl, net: nw, items: A.concat(L.map(x => Object.assign({ debt: true }, x))).map(x => ({ g: x.g, name: x.name, v: Math.round(x.v * 100) / 100, src: x.src, debt: !!x.debt })) });
      const old = localStorage.getItem('wm_networth'); if (!old || JSON.stringify(Object.assign(JSON.parse(old), { at: '' })) !== JSON.stringify(Object.assign(JSON.parse(snap), { at: '' }))) localStorage.setItem('wm_networth', snap); } catch (e) {}
  }
  draw();
  if (!SRC.cashman || !SRC.at || Date.now() - new Date(SRC.cashman.at) > 10 * 60 * 1000) pull();
});

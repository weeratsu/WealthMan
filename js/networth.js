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
    return { acc, cards, veh, pvd: { bal: n(R.epf_balance), at: R.epf_updated_at || '', cashout: R.epf_cashout_date || '', action: R.epf_action || '', vest: R.epf_vesting_pct, pct: n(R.epf_pct || (D.payroll || {}).epf_pct), salary: n((D.payroll || {}).base_salary || (D.payroll || {}).salary || R.last_salary) }, sso: { acc: n(R.sso_accumulated), at: R.sso_updated_at || '', months: n(R.sso_contribution_months), avg: n(R.sso_avg_salary) }, at: new Date().toISOString() };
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
        list.push({ who: r.name || '', name: x.name || '-', no: x.no || '', v: sv, yr, div: +x.div_acc || 0, payouts: x.payouts || [], div_map: x.div || {}, end: x.end || '', date: x.date, py: +x.py || 0, prem: +x.prem || 0, paid: (x.pay || []).map(q => q.due || q.d), svAt: x.sv_at || '' }); }); });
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
    (function timeline() {   // Dec 25 2026: uses TLCore (js/timeline-core.js) — classified events, separate cumulative metrics, annual summary
      const box = document.getElementById('nwTl'); if (!box) return;
      if (!window.TLCore) { box.innerHTML = '<div style="color:var(--error,#d33)">ไม่พบ js/timeline-core.js</div>'; return; }
      const T = TLCore, dob = (DL.loadProfile() || {}).birthdate || '', today = T.todayBKK();
      const TO = (() => { try { return Object.assign({ view: 'all', mode: 'current', real: false, inflation: 3, guar: 'all', open: {} }, JSON.parse(localStorage.getItem('wm_tl_opt') || '{}')); } catch (e) { return { view: 'all', mode: 'current', real: false, inflation: 3, guar: 'all', open: {} }; } })();
      const PA = (() => { try { return JSON.parse(localStorage.getItem('wm_pvd_assump') || '{}') || {}; } catch (e) { return {}; } })();
      const sv = () => localStorage.setItem('wm_tl_opt', JSON.stringify(TO));
      // ---- build inputs from existing sources ----
      const _P = (() => { try { return JSON.parse(localStorage.getItem('dimelog_prices') || '{}') || {}; } catch (e) { return {}; } })(), _PD = (() => { try { return JSON.parse(localStorage.getItem('dimelog_price_dates') || '{}') || {}; } catch (e) { return {}; } })();
      const held = {}; DL.allTrades().forEach(t => { const u = +t.units || 0; if (DL.isBuy(t)) held[t.security] = (held[t.security] || 0) + u; else if (DL.isSell(t)) held[t.security] = (held[t.security] || 0) - u; });
      const lotsRaw = DL.allTrades().filter(t => DL.isBuy(t) && t.sellable_date && DL.typeIsSellable && DL.typeIsSellable(DL.typeOf(t.security) || '')).sort((a, b) => a.iso_date < b.iso_date ? -1 : 1);
      // FIFO: remove sold units from oldest lots so unlock reflects units still held
      const left = Object.assign({}, held), bought = {}; lotsRaw.forEach(t => bought[t.security] = (bought[t.security] || 0) + (+t.units || 0));
      const lots = lotsRaw.map(t => ({ t, u: +t.units || 0 })), soldLeft = {}; Object.keys(bought).forEach(s => soldLeft[s] = Math.max(0, bought[s] - Math.max(left[s] || 0, 0)));
      lots.forEach(l => { const s = l.t.security, cut = Math.min(l.u, soldLeft[s] || 0); l.u -= cut; soldLeft[s] -= cut; });
      const unlockIn = lots.filter(l => l.u > 1e-9).map(l => ({ security: l.t.security, fundType: DL.typeOf(l.t.security), units: l.u, price: +_P[l.t.security] || 0, priceDate: _PD[l.t.security] || '', cost: (+l.t.total_thb || 0) * (l.u / (+l.t.units || 1)), date: String(l.t.sellable_date).slice(0, 10), rule: 'ซื้อ ' + DL.dmy(l.t.effective_date || l.t.iso_date) }));
      const P = (SRC.ipf || {}).list || [];
      let E = [].concat(
        T.ssoEvents(cm.sso ? { months: cm.sso.months, avgSalary: cm.sso.avg, accumulated: cm.sso.acc } : null, dob),
        T.pvdEvents(cm.pvd ? { balance: cm.pvd.bal, cashoutDate: cm.pvd.cashout, action: cm.pvd.action, vestingPct: cm.pvd.vest, valuationDate: cm.pvd.at } : null,
          { mode: TO.mode, today, assump: { salary: +PA.salary || (cm.pvd || {}).salary || 0, employeePct: PA.employeePct != null ? +PA.employeePct : ((cm.pvd || {}).pct || 0), employerPct: +PA.employerPct || 0, salaryGrowth: +PA.salaryGrowth || 0, returnPct: +PA.returnPct || 0 } }),
        T.unlockEvents(unlockIn, today),
        T.loanEvents((lm.ct || []).map(x => ({ id: x.name + '|' + (x.label || ''), name: x.name + (x.label ? ' (' + x.label + ')' : ''), amount: x.v, expectedDate: x.end })), today),
        T.insuranceEvents(P.map(x => ({ name: x.name, no: x.no, date: x.date, payYears: x.py, premium: x.prem, end: x.end, payouts: x.payouts, divAcc: x.div, div: x.div_map, paidDues: x.paid })), today));
      E = T.finalize(E, dob, { today, real: TO.real, inflation: TO.inflation });
      const guarF = e => TO.guar === 'all' || (TO.guar === 'g' ? e.guarantee === 'Guaranteed' : e.guarantee !== 'Guaranteed');
      const V = E.filter(e => (T.VIEWS[TO.view] || T.VIEWS.all)(e) && guarF(e)), S = T.summarize(V), M = S.metrics;
      // ---- render ----
      const TB = { CASH_INFLOW: ['💵', 'เงินรับ', 'var(--success)'], CASH_OUTFLOW: ['💸', 'เงินจ่าย', 'var(--error,#d33)'], ASSET_UNLOCK: ['🔓', 'ขายได้/ถอนได้', 'var(--info,#3b82f6)'], RECURRING_INCOME: ['🔁', 'รายได้ประจำ', 'var(--primary)'], UNSCHEDULED_RECEIVABLE: ['⏳', 'รอรับ ไม่มีกำหนด', 'var(--warning,#f59e0b)'], FINANCIAL_MILESTONE: ['🏁', 'เหตุการณ์', 'var(--muted)'] };
      const badge = ty => { const b = TB[ty] || ['•', ty, 'var(--muted)']; return `<span style="display:inline-block;font-size:10px;padding:1px 6px;border-radius:8px;border:1px solid ${b[2]};color:${b[2]};margin-right:4px;white-space:nowrap">${b[0]} ${b[1]}</span>`; };
      const gb = g => `<small style="color:${g === 'Guaranteed' ? 'var(--success)' : 'var(--muted)'}">${{ Guaranteed: 'รับประกัน', 'Non-guaranteed': 'ไม่รับประกัน', Estimated: 'ประมาณ', Conditional: 'มีเงื่อนไข' }[g] || g}</small>`;
      const amt = e => e.pending ? '<span style="color:var(--warning,#f59e0b)">Pending</span>' : e.type === 'FINANCIAL_MILESTONE' ? '<span style="color:var(--muted)">—</span>' : e.type === 'RECURRING_INCOME' ? money(e.display, 0) + '<span style="color:var(--muted);font-size:11px">/เดือน</span>' : (e.type === 'CASH_OUTFLOW' ? '−' : '') + money(e.display, 0);
      const pill = (attr, on, l) => `<button ${attr} style="height:28px;padding:0 11px;border-radius:14px;font-size:12px;cursor:pointer;border:1px solid var(--primary);${on ? 'background:var(--primary);color:#fff' : 'background:transparent;color:var(--primary)'}">${l}</button>`;
      const VIEWS = [['all', 'ทั้งหมด'], ['cash', 'Cash Flow'], ['unlock', 'Asset Unlock'], ['retire', 'Retirement Income'], ['guaranteed', 'Guaranteed'], ['unscheduled', 'Unscheduled']];
      const kpi = (l, v, n, col) => `<div class="kpi"><div class="label">${l}</div><div class="value"${col ? ` style="color:${col}"` : ''}>${v}</div>${n ? `<div class="kpi-note" style="font-size:11px;color:var(--muted)">${n}</div>` : ''}</div>`;
      const unsched = E.filter(e => e.type === 'UNSCHEDULED_RECEIVABLE'), recurring = E.filter(e => e.type === 'RECURRING_INCOME');
      box.innerHTML = `<style>#nwTl .tlbar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:0 0 8px}#nwTl .tlbar .lb{font-size:12px;color:var(--muted);min-width:64px}#nwTl table.rpt td,#nwTl table.rpt th{vertical-align:top;font-family:var(--font)!important;padding:7px 9px}#nwTl td.n,#nwTl th.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}#nwTl td.l,#nwTl th.l{text-align:left!important}#nwTl tr.yr{cursor:pointer;font-weight:600;background:var(--surface2,rgba(0,0,0,.03))}</style>
        ${dob ? '' : '<div style="color:var(--warning,#f59e0b);margin-bottom:8px">⚠ ยังไม่ได้ใส่วันเกิดใน Settings → Profile — อายุจะไม่แสดง</div>'}
        <div class="tlbar"><span class="lb">มุมมอง</span>${VIEWS.map(([k, l]) => pill(`data-tv="${k}"`, TO.view === k, l)).join('')}</div>
        <div class="tlbar"><span class="lb">ความแน่นอน</span>${[['all', 'ทั้งหมด'], ['g', 'รับประกันเท่านั้น'], ['ng', 'ประมาณ/ไม่รับประกัน']].map(([k, l]) => pill(`data-tg="${k}"`, TO.guar === k, l)).join('')}
          <span style="width:1px;height:18px;background:var(--border);margin:0 6px"></span><span class="lb">มูลค่า</span>${pill('data-tm="current"', TO.mode === 'current', 'Current Value')}${pill('data-tm="projected"', TO.mode === 'projected', 'Projected')}
          <label style="font-size:12px;margin-left:8px;cursor:pointer"><input type="checkbox" id="tlReal" style="width:auto;margin:0"${TO.real ? ' checked' : ''}> อำนาจซื้อวันนี้ (เงินเฟ้อ</label><input id="tlInf" type="number" step="0.1" value="${TO.inflation}" style="width:52px;height:26px;margin:0 2px;text-align:right"><span style="font-size:12px">%/ปี)</span></div>
        <div class="kpis" style="margin:8px 0" title="ยอดสะสม ≠ Net Worth ในอนาคต หรือเงินสดคงเหลือ — เป็นผลรวมของเหตุการณ์ที่กรองไว้เท่านั้น">
          ${kpi('เงินรับตามกำหนด (สะสม)', money(M.inflow, 0), 'Scheduled Cash Inflow', 'var(--success)')}${kpi('เงินจ่ายตามกำหนด (สะสม)', money(M.outflow, 0), 'Scheduled Cash Outflow', 'var(--error,#d33)')}
          ${kpi('สุทธิ (สะสม)', (M.net >= 0 ? '+' : '') + money(M.net, 0), 'Inflow − Outflow', M.net >= 0 ? 'var(--success)' : 'var(--error,#d33)')}${kpi('สินทรัพย์ที่ขาย/ถอนได้', money(M.unlock, 0), 'Asset Unlock — ไม่ใช่เงินรับอัตโนมัติ')}
          ${kpi('รายได้ประจำ/เดือน', money(M.recurringMonthly, 0), 'ตลอดชีพ — ไม่รวมเป็นก้อน')}${kpi('รอรับ ไม่มีกำหนด', money(M.unscheduled, 0), 'ไม่รวมใน Scheduled')}</div>
        <div style="font-size:11px;color:var(--muted);margin:-4px 0 10px">ⓘ ยอดสะสมไม่ใช่ Net Worth ในอนาคตหรือเงินสดคงเหลือ · ${TO.mode === 'projected' ? 'Projected: เฉพาะ PVD ใช้สมมติฐาน (ตั้งใน Settings) · ประกันใช้ยอดตามสัญญา' : 'Current Value: มูลค่าปัจจุบันจากแหล่งข้อมูล'}${TO.real ? ' · หักเงินเฟ้อเฉพาะยอดเงินในอนาคต (ไม่หักมูลค่าปัจจุบัน)' : ''}</div>
        ${(() => { const dd = s => { const d = s ? new Date(String(s).slice(0, 10)) : null; return d && !isNaN(d) ? Math.floor((Date.now() - d) / 864e5) : null; };
          const pds = Object.values(_PD || {}).filter(Boolean).sort(), F = [['CashMan · PVD', (cm.pvd || {}).at, 90], ['CashMan · ประกันสังคม', (cm.sso || {}).at, 180], ['IPF · ประกัน', (SRC.ipf || {}).at, 7], ['LoanMan', (lm || {}).at, 7], ['WealthMan · ราคา NAV (เก่าสุด)', pds[0], 14]];
          const st = F.map(([n, at, lim]) => { const d = dd(at), bad = d == null || d > lim; return `<span style="display:inline-block;margin:2px 10px 2px 0;color:${bad ? 'var(--warning,#f59e0b)' : 'var(--muted)'}">${bad ? '⚠' : '🟢'} ${n}: ${at ? DL.dmy(String(at).slice(0, 10)) + (d != null ? ' (' + d + ' วัน)' : '') : 'ไม่มีวันที่'}</span>`; }).join('');
          return `<div style="font-size:11px;margin:0 0 8px">${st}</div>`; })()}
        <details id="tlPA" style="margin:0 0 10px;font-size:12px"${TO.paOpen ? ' open' : ''}><summary style="cursor:pointer;color:var(--primary)">⚙️ สมมติฐาน Projected (PVD)</summary>
          <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:6px">
          ${[['employerPct', 'นายจ้างสมทบ %', ''], ['employeePct', 'ลูกจ้างสมทบ % (ว่าง=CashMan)', ''], ['returnPct', 'ผลตอบแทน %/ปี', ''], ['salaryGrowth', 'เงินเดือนโต %/ปี', '0'], ['salary', 'เงินเดือน (ว่าง=CashMan)', '']].map(([k, l, ph]) => `<label>${l} <input data-pa="${k}" type="number" step="0.01" value="${PA[k] ?? ''}" placeholder="${ph}" style="width:90px;height:28px;text-align:right"></label>`).join('')}
          <button id="tlPASave" class="btn" style="height:28px">บันทึก</button></div>
          <div style="color:var(--muted);margin-top:4px">เงินเดือนปัจจุบันจาก CashMan: ${money((cm.pvd || {}).salary || 0, 0)} · ใช้เฉพาะโหมด Projected</div></details>
        ${(() => { // Phase 3: what-if scenarios — shown separately, never merged into the main timeline
          const SC = (() => { try { return JSON.parse(localStorage.getItem('wm_tl_scn') || '[]') || []; } catch (e) { return []; } })();
          const base = { name: 'Baseline (ตามแผน CashMan)', leave: (cm.pvd || {}).cashout || '' }, rows = [base].concat(SC);
          const mBetween = (a, b) => { const x = new Date(a), y = new Date(b); return Math.max(0, (y.getFullYear() - x.getFullYear()) * 12 + y.getMonth() - x.getMonth()); };
          const calc = s => { const lv = s.leave || '', addM = lv && lv > today ? mBetween(today, lv) : 0, months = ((cm.sso || {}).months || 0) + addM;
            const so = T.ssoEvents({ months, avgSalary: (cm.sso || {}).avg, accumulated: (cm.sso || {}).acc }, dob)[0] || {};
            const pv = T.pvdEvents(cm.pvd ? { balance: cm.pvd.bal, cashoutDate: lv, vestingPct: s.vest != null && s.vest !== '' ? s.vest : cm.pvd.vest } : null, { mode: 'projected', today, assump: { salary: +PA.salary || (cm.pvd || {}).salary || 0, employeePct: PA.employeePct != null ? +PA.employeePct : ((cm.pvd || {}).pct || 0), employerPct: +PA.employerPct || 0, salaryGrowth: +PA.salaryGrowth || 0, returnPct: +PA.returnPct || 0 } })[0] || {};
            const gap = lv && so.date && lv < so.date ? mBetween(lv, so.date) : 0;
            return { lv, age: lv && dob ? T.ageAt(dob, lv) : null, months, pen: so.pending ? null : so.monthly, lump: so.type === 'CASH_INFLOW' ? so.amount : null, pvd: pv.amount, gap }; };
          return `<details id="tlScn" style="margin:0 0 10px;font-size:12px"${TO.scnOpen ? ' open' : ''}><summary style="cursor:pointer;color:var(--primary)">🧪 Scenarios (เช่น ออกงานก่อน) — แยกจาก Timeline หลัก</summary>
            <table class="rpt" style="margin-top:6px"><thead><tr><th class="l">Scenario</th><th class="l">วันออกงาน</th><th class="n">อายุ</th><th class="n">เดือนประกันสังคม</th><th class="n">บำนาญ/เดือน</th><th class="n">PVD ถอนได้</th><th class="n">ช่วงไม่มีรายได้ถึงบำนาญ</th><th></th></tr></thead><tbody>
            ${rows.map((s, i) => { const R = calc(s); return `<tr><td class="l">${s.name}</td><td class="l">${R.lv ? DL.dmy(R.lv) : '<span style="color:var(--muted)">ไม่กำหนด</span>'}</td><td class="n">${R.age ?? '—'}</td><td class="n">${R.months}</td><td class="n">${R.pen != null ? money(R.pen, 0) : R.lump != null ? 'บำเหน็จ ' + money(R.lump, 0) : 'Pending'}</td><td class="n">${R.pvd != null ? money(R.pvd, 0) : '—'}</td><td class="n">${R.gap ? R.gap + ' เดือน' : '—'}</td><td>${i ? `<button data-sdel="${i - 1}" class="btn" style="height:24px;padding:0 8px">✕</button>` : ''}</td></tr>`; }).join('')}
            </tbody></table>
            <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:6px"><input id="scnName" placeholder="ชื่อ เช่น ออกงานอายุ 50" style="height:28px;width:180px"><input id="scnLeave" type="date" style="height:28px"><input id="scnVest" type="number" placeholder="vesting % (ว่าง=CashMan)" style="height:28px;width:160px"><button id="scnAdd" class="btn" style="height:28px">+ เพิ่ม Scenario</button></div>
            <div style="color:var(--muted);margin-top:4px">สมมติ: ส่งประกันสังคมต่อทุกเดือนจนวันออกงาน · PVD ใช้สมมติฐาน Projected · ไม่นับรวมในยอดสะสมด้านบน</div></details>`; })()}
        <div id="tlChart" style="height:240px;margin-bottom:10px"></div>
        <table class="rpt"><thead><tr><th class="l" style="width:52px">อายุ</th><th class="l" style="width:52px">ปี</th><th class="l">เหตุการณ์</th><th class="n">เงินรับ</th><th class="n">เงินจ่าย</th><th class="n">สุทธิ</th><th class="n">ขายได้</th><th class="n">รายได้ประจำ/ด.</th></tr></thead><tbody>` +
        S.years.map(Y => { const op = TO.open[Y.year] !== false; return `<tr class="yr" data-yo="${Y.year}"><td class="l">${Y.age == null ? '—' : Y.age}</td><td class="l">${Y.year}</td><td class="l">${op ? '▾' : '▸'} ${Y.events.length} เหตุการณ์</td><td class="n" style="color:var(--success)">${Y.inflow ? money(Y.inflow, 0) : ''}</td><td class="n" style="color:var(--error,#d33)">${Y.outflow ? '−' + money(Y.outflow, 0) : ''}</td><td class="n">${Y.inflow || Y.outflow ? (Y.net >= 0 ? '+' : '') + money(Y.net, 0) : ''}</td><td class="n">${Y.unlock ? money(Y.unlock, 0) : ''}</td><td class="n">${Y.recurring ? money(Y.recurring, 0) : ''}</td></tr>` +
          (op ? Y.events.map(e => `<tr><td></td><td style="color:var(--muted);font-size:11px">${e.date ? DL.dmy(e.date) : ''}</td><td class="l" colspan="1">${badge(e.type)}${e.name} ${gb(e.guarantee)}<div style="font-size:11px;color:var(--muted)">${[e.source, e.basis, e.conditions, e.valuationDate ? 'ณ ' + DL.dmy(String(e.valuationDate).slice(0, 10)) : '', e.remainDays != null ? 'อีก ' + Math.round(e.remainDays / 365.25 * 10) / 10 + ' ปี' : '', e.realAdjusted ? 'ปรับเงินเฟ้อแล้ว' : ''].filter(Boolean).join(' · ')}</div></td><td class="n" colspan="5" style="text-align:right">${amt(e)}</td></tr>`).join('') : ''); }).join('') +
        `</tbody></table>
        ${recurring.length ? `<h3 style="font-size:14px;margin:14px 0 4px">🔁 รายได้ประจำ (แยกจากเงินก้อน)</h3><table class="rpt"><thead><tr><th class="l">รายการ</th><th class="l">เริ่ม</th><th class="n">อายุ</th><th class="n">ต่อเดือน</th><th class="n">ต่อปี</th><th class="l">สิ้นสุด</th><th class="l">เงื่อนไข</th></tr></thead><tbody>${recurring.map(e => `<tr><td class="l">${e.name}</td><td class="l">${e.date ? DL.dmy(e.date) : '—'}</td><td class="n">${e.age ?? '—'}</td><td class="n">${e.pending ? 'Pending' : money(e.monthly, 0)}</td><td class="n">${e.pending ? '' : money(e.annual, 0)}</td><td class="l">${e.lifetime ? 'ตลอดชีพ (Lifetime Income)' : (e.endDate || '—')}</td><td class="l" style="font-size:11px;color:var(--muted)">${e.conditions}${e.basis ? '<br>' + e.basis : ''}</td></tr>`).join('')}</tbody></table>` : ''}
        ${unsched.length ? `<h3 style="font-size:14px;margin:14px 0 4px">⏳ Unscheduled Receivables (ไม่มีกำหนดวันคืน)</h3><table class="rpt"><tbody>${unsched.map(e => `<tr><td class="l">${e.name}<div style="font-size:11px;color:var(--muted)">${e.conditions}</div></td><td class="n">${money(e.amount, 0)}</td></tr>`).join('')}</tbody></table><div style="font-size:11px;color:var(--muted)">ไม่สมมติว่าได้รับปีนี้ · ใส่ Expected Repayment Date ใน LoanMan แล้วจะย้ายเข้า Timeline เอง</div>` : ''}
        <div style="font-size:11px;color:var(--muted);margin-top:8px">ข้อมูลเป็น Projection อ่านอย่างเดียว ไม่แก้ข้อมูลจริง · อายุคำนวณจากวันเกิด + วันที่เหตุการณ์ (Asia/Bangkok) · ประกัน: เงินคืน/ครบสัญญาตามตาราง IPF (รับประกัน) แยกจากปันผล (ไม่รับประกัน)</div>`;
      try { const C = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim(); Highcharts.chart('tlChart', { chart: { type: 'column', backgroundColor: 'transparent', style: { fontFamily: C('--font') } }, title: { text: null }, credits: { enabled: false },
        xAxis: { categories: S.years.map(Y => Y.year + (Y.age != null ? ' (' + Y.age + ')' : '')), labels: { style: { fontSize: '10px', color: C('--text2') } } }, yAxis: { title: { text: null }, labels: { enabled: !DL.isPrivate() }, gridLineColor: C('--border-light') },
        tooltip: { shared: true, valueDecimals: 0, enabled: !DL.isPrivate() }, plotOptions: { column: { borderRadius: 2, borderWidth: 0 } },
        series: [{ name: 'เงินรับ', data: S.years.map(Y => Math.round(Y.inflow)), color: C('--success') }, { name: 'เงินจ่าย', data: S.years.map(Y => -Math.round(Y.outflow)), color: C('--error') || '#d33' }, { name: 'ขายได้/ถอนได้', data: S.years.map(Y => Math.round(Y.unlock)), color: C('--info') || '#3b82f6' }] }); } catch (e) {}
      const rerun = () => { sv(); const m = document.querySelector('.main'), s = m ? m.scrollTop : 0; timeline(); if (m) m.scrollTop = s; };
      box.querySelectorAll('[data-tv]').forEach(b => b.onclick = () => { TO.view = b.dataset.tv; rerun(); });
      box.querySelectorAll('[data-tg]').forEach(b => b.onclick = () => { TO.guar = b.dataset.tg; rerun(); });
      box.querySelectorAll('[data-tm]').forEach(b => b.onclick = () => { TO.mode = b.dataset.tm; rerun(); });
      box.querySelectorAll('[data-yo]').forEach(b => b.onclick = () => { const y = b.dataset.yo; TO.open[y] = TO.open[y] === false; rerun(); });
      const pa = box.querySelector('#tlPA'); if (pa) pa.ontoggle = () => { TO.paOpen = pa.open; sv(); };
      const ps = box.querySelector('#tlPASave'); if (ps) ps.onclick = () => { const o = {}; box.querySelectorAll('[data-pa]').forEach(i => { if (i.value !== '') o[i.dataset.pa] = +i.value; }); localStorage.setItem('wm_pvd_assump', JSON.stringify(o)); try { window.wmSheet && wmSheet.push && wmSheet.push(); } catch (e) {} DL.toast && DL.toast('บันทึกสมมติฐานแล้ว'); TO.paOpen = true; rerun(); };
      const scn = box.querySelector('#tlScn'); if (scn) scn.ontoggle = () => { TO.scnOpen = scn.open; sv(); };
      const _sc = () => { try { return JSON.parse(localStorage.getItem('wm_tl_scn') || '[]') || []; } catch (e) { return []; } }, _scs = a => { localStorage.setItem('wm_tl_scn', JSON.stringify(a)); try { window.wmSheet && wmSheet.push && wmSheet.push(); } catch (e) {} TO.scnOpen = true; rerun(); };
      const sa = box.querySelector('#scnAdd'); if (sa) sa.onclick = () => { const n = box.querySelector('#scnName').value.trim(), l = box.querySelector('#scnLeave').value, v = box.querySelector('#scnVest').value; if (!l) { DL.toast && DL.toast('ใส่วันออกงานก่อน'); return; } const a = _sc(); a.push({ name: n || ('ออกงาน ' + DL.dmy(l)), leave: l, vest: v === '' ? null : +v }); _scs(a); };
      box.querySelectorAll('[data-sdel]').forEach(bt => bt.onclick = () => { const a = _sc(); a.splice(+bt.dataset.sdel, 1); _scs(a); });
      const rl = box.querySelector('#tlReal'); if (rl) rl.onchange = () => { TO.real = rl.checked; rerun(); };
      const inf = box.querySelector('#tlInf'); if (inf) inf.onchange = () => { TO.inflation = +inf.value || 0; rerun(); };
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

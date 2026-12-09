/**
 * WealthMan — Thai fund NAV from SEC Open API v2 (Dec 9 2026, v2)
 * Script property SEC_KEY required. Result -> Settings 'wm_nav_auto' {at, nav:{security:{nav,date,proj_id}}, missing:[...]}.
 * Step 1: map fund abbreviation -> proj_id via /v2/fund/general-info/profiles (cached in Script property SEC_PROJ_MAP, refreshed weekly).
 * Step 2: per fund, /v2/fund/daily-info/nav?proj_id=..&start..end (last 30 days) -> latest last_val.
 *   (class funds e.g. ASP-S&P500-A match by fund_class_name in the same response.)
 * Manual fix: Script property SEC_ALIAS = JSON {"WealthMan name":"SEC abbreviation or proj_id"}.
 * Run fetchNav() to test, then createNavTrigger() once (daily 09:00).
 */
var SEC_BASE = 'https://api.sec.or.th';
function secGet_(path, key) {
  for (var t = 0; t < 4; t++) {
    var r = UrlFetchApp.fetch(SEC_BASE + path, { headers: { 'Ocp-Apim-Subscription-Key': key }, muteHttpExceptions: true }), c = r.getResponseCode();
    if (c === 200) return JSON.parse(r.getContentText()); if (c === 204) return { items: [] };
    if (c === 421 || c === 429 || c >= 500) { Utilities.sleep(1000 * (t + 1) * 2); continue; }
    throw new Error(path + ' HTTP ' + c + ' ' + r.getContentText().slice(0, 200));
  } throw new Error(path + ' retry exhausted');
}
function norm_(s) { return String(s || '').toUpperCase().replace(/\s+/g, ''); }
function projMap_(key, force) {
  var P = PropertiesService.getScriptProperties(), raw = P.getProperty('SEC_PROJ_MAP');
  if (raw && !force) { try { var o = JSON.parse(raw); if (Date.now() - o.at < 7 * 864e5) return o.m; } catch (e) {} }
  var m = {}, cur = '', n = 0, sample = null;
  do { var j = secGet_('/v2/fund/general-info/profiles?page_size=100' + (cur ? '&next_cursor=' + encodeURIComponent(cur) : ''), key);
    (j.items || []).forEach(function (it) { if (!sample) sample = it; var id = it.proj_id; if (!id) return;
      Object.keys(it).forEach(function (k) { if (/abbr|class_name/i.test(k) && it[k]) m[norm_(it[k])] = id; }); m[norm_(id)] = id; });
    cur = j.next_cursor || ''; n++; Utilities.sleep(70); } while (cur && n < 400);
  Logger.log('profiles pages=' + n + ' keys=' + Object.keys(m).length + ' sample fields=' + (sample ? Object.keys(sample).join(',') : '-'));
  try { P.setProperty('SEC_PROJ_MAP', JSON.stringify({ at: Date.now(), m: m })); } catch (e) { Logger.log('cache too big, not cached: ' + e); }
  return m;
}
function heldFunds_() {
  var ss = SpreadsheetApp.getActive(), tr = ss.getSheetByName('Trades').getDataRange().getValues(), h = tr.shift(), c = function (n) { return h.indexOf(n); };
  var OUT = /^(SELL|SEL|RED|SWO)/i, u = {}, add = function (s, ty, un) { s = String(s || '').trim(); if (s) u[s] = (u[s] || 0) + (OUT.test(ty || '') ? -1 : 1) * (+un || 0); };
  tr.forEach(function (r) { if (r[c('deleted')] === 'Y' || /^SET$/i.test(String(r[c('exchange')] || '')) || !/mutual_fund/.test(r[c('asset_class')]) || String(r[c('ccy')] || 'THB') !== 'THB') return; add(r[c('security')], r[c('type')], r[c('units')]); });
  if (false) try { var st = ss.getSheetByName('Settings').getDataRange().getValues().filter(function (r) { return /^wm_manual_trx(#\d+)?$/.test(r[0]); })
      .sort(function (a, b) { return (+String(a[0]).split('#')[1] || 0) - (+String(b[0]).split('#')[1] || 0); });
    if (st.length) JSON.parse(st.map(function (r) { return String(r[1]); }).join('')).forEach(function (t) { if (t.asset_class === 'mutual_fund' && !/^SET$/i.test(t.exchange || '') && (t.ccy || 'THB') === 'THB') add(t.security, t.type, t.units); }); } catch (e) { Logger.log('manual trx: ' + e); }
  return Object.keys(u).filter(function (s) { return u[s] > 1e-6 && !/^VAYU/i.test(s); });   // listed closed-end funds (VAYU1) = SET market price, not NAV
}
function fetchNav(forceMap) {
  cleanAutoParts_();
  var P = PropertiesService.getScriptProperties(), key = P.getProperty('SEC_KEY'); if (!key) throw new Error('missing SEC_KEY');
  var alias = {}; try { alias = JSON.parse(P.getProperty('SEC_ALIAS') || '{}'); } catch (e) {}
  try { var ar = SpreadsheetApp.getActive().getSheetByName('Settings').getDataRange().getValues().filter(function (r) { return r[0] === 'wm_sec_alias'; })[0]; if (ar) { var am = JSON.parse(String(ar[1])); Object.keys(am).forEach(function (k) { if (!alias[k]) alias[k] = am[k]; }); } } catch (e) {}   // WealthMan Settings rename map
  var funds = heldFunds_(), map = projMap_(key, forceMap === true), tz = 'Asia/Bangkok';
  var d1 = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd'), d0 = Utilities.formatDate(new Date(Date.now() - 35 * 864e5), tz, 'yyyy-MM-dd');
  Logger.log('funds held: ' + funds.length);
  var got = {}, miss = [];
  funds.forEach(function (s) {
    var q = alias[s] || s, id = map[norm_(q)] || (/^M\d+_\d+$/.test(q) ? q : '');
    // class fund: try base name (drop -A/-R/(A) suffix) to find project
    if (!id) { var base = norm_(q).replace(/(\(.*\)|-[A-Z]{1,3})$/, ''); id = map[base] || ''; }
    if (!id) { miss.push(s + ' (no proj_id)'); return; }
    var j = secGet_('/v2/fund/daily-info/nav?page_size=100&proj_id=' + encodeURIComponent(id) + '&start_nav_date=' + d0 + '&end_nav_date=' + d1, key), best = null;
    (j.items || []).forEach(function (it) { var cn = norm_(it.fund_class_name); if (cn && cn !== norm_(q) && (j.items || []).some(function (x) { return norm_(x.fund_class_name) === norm_(q); })) return;
      if (+it.last_val && (!best || it.nav_date > best.nav_date)) best = it; });
    var cls = (j.items || []).map(function (x) { return x.fund_class_name || ''; }).filter(function (v, i, A) { return v && A.indexOf(v) === i; });
    if (cls.length > 1 && cls.map(norm_).indexOf(norm_(q)) < 0) { miss.push(s + ' (หลายชนิดหน่วย: ' + cls.join(' / ') + ' → ตั้ง SEC_ALIAS)'); return; }
    if (best) got[s] = { nav: +best.last_val, date: best.nav_date, proj_id: id, cls: best.fund_class_name || '' }; else miss.push(s + ' (no NAV ' + id + ')');
    Utilities.sleep(70);
  });
  Logger.log('found ' + Object.keys(got).length + ': ' + JSON.stringify(got));
  Logger.log('NOT found (' + miss.length + '): ' + miss.join(', '));
  try { if (new Date().getDay() === 1) fetchFundDividends(); } catch (e) { Logger.log('div: ' + e); }   // weekly (Mon) -> pending list in app
  upsert_('Settings', [{ key: 'wm_nav_auto', json: JSON.stringify({ at: new Date().toISOString(), nav: got, missing: miss }) }]);
}
function refreshProjMap() { fetchNav(true); }
function createNavTrigger() {
  ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'fetchNav'; }).forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('fetchNav').timeBased().everyDays(1).atHour(9).inTimezone('Asia/Bangkok').create();
}

/* Dec 9 2026: fund dividends from SEC /v2/fund/daily-info/dividend-history -> Settings 'wm_div_auto' (app merges into Dividends, estimate).
 * Amount = per-unit dividend x units held on XD/book-close date (from Trades + manual trx). Thai fund dividend WHT 10% assumed. */
function lotsByFund_() {
  var ss = SpreadsheetApp.getActive(), tr = ss.getSheetByName('Trades').getDataRange().getValues(), h = tr.shift(), c = function (n) { return h.indexOf(n); };
  var OUT = /^(SELL|SEL|RED|SWO)/i, L = {}, add = function (s, ty, un, d) { s = String(s || '').trim(); if (!s || !d) return; (L[s] = L[s] || []).push({ d: String(d).slice(0, 10), u: (OUT.test(ty || '') ? -1 : 1) * (+un || 0) }); };
  tr.forEach(function (r) { if (r[c('deleted')] === 'Y' || !/mutual_fund/.test(r[c('asset_class')])) return; var d = r[c('iso_date')]; add(r[c('security')], r[c('type')], r[c('units')], d instanceof Date ? Utilities.formatDate(d, 'Asia/Bangkok', 'yyyy-MM-dd') : d); });
  if (false) try { var st = ss.getSheetByName('Settings').getDataRange().getValues().filter(function (r) { return /^wm_manual_trx(#\d+)?$/.test(r[0]); }).sort(function (a, b) { return (+String(a[0]).split('#')[1] || 0) - (+String(b[0]).split('#')[1] || 0); });
    if (st.length) JSON.parse(st.map(function (r) { return String(r[1]); }).join('')).forEach(function (t) { if (t.asset_class === 'mutual_fund') add(t.security, t.type, t.units, t.effective_date || t.iso_date); }); } catch (e) {}
  return L;
}
function pick_(o, re) { var k = Object.keys(o).filter(function (k) { return re.test(k) && o[k] != null && o[k] !== ''; })[0]; return k ? o[k] : null; }
function fetchFundDividends() {
  cleanAutoParts_();
  var P = PropertiesService.getScriptProperties(), key = P.getProperty('SEC_KEY'); if (!key) throw new Error('missing SEC_KEY');
  var map = projMap_(key, false), L = lotsByFund_(), out = [], tz = 'Asia/Bangkok', sample = null;
  var d0 = '2015-01-01', d1 = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  Object.keys(L).forEach(function (s) {
    var first = L[s].map(function (l) { return l.d; }).sort()[0], id = map[norm_(s)] || map[norm_(s).replace(/(\(.*\)|-[A-Z]{1,3})$/, '')]; if (!id) return;
    var j; try { j = secGet_('/v2/fund/daily-info/dividend-history?page_size=100&proj_id=' + encodeURIComponent(id), key); } catch (e) { Logger.log(s + ' ' + e); return; }
    (j.items || []).forEach(function (it) { if (!sample) sample = it;
      var cnf = function (o) { return norm_(o.class_abbr_name || o.fund_class_name); }, cn = cnf(it), hasMine = (j.items || []).some(function (y) { return cnf(y) === norm_(s); }); if (cn && cn !== norm_(s) && (hasMine || (j.items || []).some(function (y) { return cnf(y) && cnf(y) !== cn; }))) return;
      var ps = +pick_(it, /(dividend|div).*(val|rate|amt|per)/i) || 0, xd = String(it.book_close_date || pick_(it, /(xd|book|close|record)/i) || '').slice(0, 10), pay = String(it.dividend_date || pick_(it, /pay/i) || xd).slice(0, 10);
      if (!ps || !xd || xd < first) return;
      var units = L[s].filter(function (l) { return l.d < xd; }).reduce(function (a, l) { return a + l.u; }, 0); if (units <= 1e-6) return;
      var gross = Math.round(ps * units * 100) / 100, wht = Math.round(gross * 0.10 * 100) / 100;
      out.push({ security: s, pay_date: pay, record_date: xd, per_share: ps, units: Math.round(units * 1e4) / 1e4, ccy: 'THB', gross: gross, wht: wht, fee: 0, net: Math.round((gross - wht) * 100) / 100, note: 'SEC API (ประมาณ: ' + ps + ' × ' + Math.round(units * 1e4) / 1e4 + ' หน่วย · WHT 10%)' }); });
    Utilities.sleep(70); });
  Logger.log('sample fields=' + (sample ? JSON.stringify(sample) : '-'));
  Logger.log('dividends found ' + out.length + ': ' + JSON.stringify(out.map(function (o) { return o.security + ' ' + o.pay_date + ' ' + o.gross; })));
  upsert_('Settings', [{ key: 'wm_div_auto', json: JSON.stringify({ at: new Date().toISOString(), items: out }) }]);
}

/* Dec 9 2026: remove stale split rows (wm_div_auto#N / wm_nav_auto#N) pushed by old browser code — they shadowed fresh script output */
function cleanAutoParts_() {
  var sh = SpreadsheetApp.getActive().getSheetByName('Settings'), v = sh.getDataRange().getValues(), n = 0;
  for (var i = v.length - 1; i >= 1; i--) if (/^wm_(div|nav)_auto#\d+$/.test(String(v[i][0]))) { sh.deleteRow(i + 1); n++; }
  Logger.log('removed stale parts: ' + n);
}

/* CalcMoM — حاسبة على شكل ملاحظات. يعمل دون إنترنت ويحفظ على جهازك. */
'use strict';
class DCLogic {
  constructor() { this.props = { persist: true, dark: false, seed: 'min' }; }
  setState(p) { Object.assign(this.state, p); if (!this.silent) this.schedule(); }
}

class Component extends DCLogic {
  past = [];
  future = [];

  state = this.initial();

  initial() {
    const now = Date.now();
    const rows = list => list.map((r, i) => r === 'sub' ? { id: i + 1, sub: true, label: '', expr: '' } : { id: i + 1, label: r[0], expr: r[1] });
    const doc = (id, name, list, ago) => {
      const rs = rows(list);
      rs.push({ id: rs.length + 1, label: '', expr: '' });
      return { id, kind: 'file', name, rows: rs, next: rs.length + 1, updated: now - ago };
    };
    let lib = [
      doc('f1', 'ميزانية الشهر', [['الإيجار', '1200'], ['الطعام', '45 × 30'], ['الفواتير', '180 + 95'], ['المواصلات', '22 × 12'], ['الإنترنت مع الضريبة', '80 + 15%'], ['الادخار', '$1 × 10%'], 'sub', ['الراتب', '4200'], ['المتبقي', '$8 − $7']], 0),
      doc('f2', 'مقارنة أسعار المتاجر', [['المتجر أ', '18 × 2 + 4'], ['المتجر ب', '19 × 2 + 8%'], ['المتجر ج', '18.3 × 2 + 5 − 2']], 86400000),
      doc('f3', 'تكلفة السفر', [['تذاكر', '3 × 450'], ['فندق', '4 × 220'], ['طعام', '5 × 60'], ['مواصلات', '150'], 'sub', ['احتياطي', '$5 × 10%']], 4 * 86400000),
      doc('f4', 'مصاريف البيت', [['الكهرباء', '85'], ['الماء', '30'], ['الغاز', '25 × 2'], ['الصيانة', '120']], 20 * 86400000)
    ];
    if (this.props.seed === 'min') { lib = [lib[0]]; lib[0].name = 'مثال: ميزانية الشهر'; }
    const cur = lib[0];
    return {
      lib, cur: cur.id, rows: cur.rows, next: cur.next, active: cur.rows[cur.rows.length - 1].id,
      resultW: 110, drawer: false, sheet: null, item: null, confirmDel: false,
      nameFor: null, nameText: '', helpMode: 'tutorial',
      findOpen: false, findQ: '', findAt: 0, allQ: '', mgrQ: '', sort: 'new',
      shareMsg: '', msg: '',
      settings: {
        theme: 'light', decimals: 'auto', rounding: 'round', thousands: true, digits: 'latin', size: 'M', vibrate: true,
        swipe: { plus: { up: 'none', down: 'none' }, minus: { up: 'none', down: 'none' }, times: { up: 'none', down: 'none' }, div: { up: 'none', down: 'none' } }
      }
    };
  }

  /* ---------- التخزين ---------- */
  componentDidMount() {
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
    if (this.props.persist === false) return;
    try {
      const raw = localStorage.getItem('calcmom.v2');
      if (!raw) return;
      const s = JSON.parse(raw);
      const ok = d => d && Array.isArray(d.rows) && d.rows.length;
      if (!s || !Array.isArray(s.lib) || !s.lib.every(ok)) return;
      const w = ok(s.cw) ? s.cw : null;
      let lib = s.lib.filter(d => !d.scratch);
      if (!lib.length && !w) return;
      let cur = lib.find(x => x.id === s.cur) || lib[0], rows = cur && cur.rows, next = cur && cur.next;
      if (w) {
        const same = lib.find(x => x.id === w.id);
        if (same) { cur = same; this.touched = w.updated; }
        else { cur = { ...w, scratch: true }; lib = lib.concat(cur); }
        rows = w.rows; next = w.next;
      }
      const st = s.settings || {};
      this.setState({
        lib, cur: cur.id, rows, next, active: rows[rows.length - 1].id,
        resultW: s.resultW || 110,
        settings: { ...this.state.settings, ...st, swipe: { ...this.state.settings.swipe, ...(st.swipe || {}) } }
      });
    } catch (e) {}
  }

  persist() {
    try {
      const cd = this.libNow().find(d => d.id === this.state.cur);
      localStorage.setItem('calcmom.v2', JSON.stringify({
        lib: this.state.lib.filter(d => !d.scratch), cur: this.state.cur, cw: cd || null,
        settings: this.state.settings, resultW: this.state.resultW
      }));
    } catch (e) {}
  }

  /* ---------- الحساب ---------- */
  calc(src) {
    let s = src.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
      .replace(/٫/g, '.').replace(/[٬,]/g, '')
      .replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
    const t = s.match(/\d+(\.\d*)?|\.\d+|[-+*\/^()%]/g) || [];
    for (let i = t.length - 2; i >= 0; i--) if (t[i] === '(' && t[i + 1] === ')') t.splice(i, 2);
    while (t.length && '+-*/^('.includes(t[t.length - 1])) t.pop();
    if (!t.length) return null;
    let i = 0, bad = false;
    const primary = () => {
      const k = t[i++];
      if (k === '-') { const p = primary(); return { v: -p.v, pct: p.pct }; }
      let v;
      if (k === '(') { v = expr(); if (t[i] === ')') i++; }
      else { v = parseFloat(k); if (isNaN(v)) bad = true; }
      if (t[i] === '%') { i++; return { v: v / 100, pct: true }; }
      return { v, pct: false };
    };
    const power = () => {
      const a = primary();
      if (t[i] === '^') { i++; return { v: Math.pow(a.v, power().v), pct: false }; }
      return a;
    };
    const term = () => {
      let a = power();
      while (t[i] === '*' || t[i] === '/') {
        const op = t[i++], b = power();
        a = { v: op === '*' ? a.v * b.v : a.v / b.v, pct: false };
      }
      return a;
    };
    const expr = () => {
      let v = term().v;
      while (t[i] === '+' || t[i] === '-') {
        const sign = t[i++] === '+' ? 1 : -1, b = term();
        v = b.pct ? v * (1 + sign * b.v) : v + sign * b.v;
      }
      return v;
    };
    const out = expr();
    return bad || i < t.length || !isFinite(out) ? null : out;
  }

  round(v, d, mode) {
    const f = Math.pow(10, d);
    let x = Number((v * f).toPrecision(12));
    if (mode === 'floor') x = Math.floor(x);
    else if (mode === 'ceil') x = Math.ceil(x);
    else if (mode === 'bank') x = Math.abs(x % 1) === 0.5 ? 2 * Math.round(x / 2) : Math.round(x);
    else x = x < 0 ? -Math.round(-x) : Math.round(x);
    return x / f;
  }

  fixed(v) {
    const { decimals, rounding } = this.state.settings;
    return decimals === 'auto' ? v : this.round(v, decimals, rounding);
  }

  fmt(n, plain) {
    if (n === null || n === undefined) return '';
    if (Math.abs(n) < 5e-11) n = 0;
    const st = this.state.settings;
    const d = st.decimals === 'auto' ? 4 : st.decimals;
    let s = n.toLocaleString('en-US', { maximumFractionDigits: d, useGrouping: plain ? true : st.thousands });
    if (!plain && st.digits === 'arabic') s = s.replace(/\d/g, x => '٠١٢٣٤٥٦٧٨٩'[x]).replace(/\./g, '٫').replace(/,/g, '٬');
    return s;
  }

  evaluate(rowsIn) {
    const rows = rowsIn || this.state.rows;
    const out = [], vars = [];
    let from = 0;
    rows.forEach((r, i) => {
      if (r.sub) {
        const value = this.fixed(out.slice(from, i).reduce((a, o) => a + (o.value === null || o.derived ? 0 : o.value), 0));
        out.push({ value, derived: true, bad: false });
        from = i + 1;
        return;
      }
      let s = r.expr, own = r.expr.replace(/\$(\d+|\?)/g, ''), linked = own !== r.expr, bad = false;
      [...vars].sort((a, b) => b.name.length - a.name.length).forEach(v => {
        const esc = v.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp('(?<![\\p{L}\\p{N}_])' + esc + '(?![\\p{L}\\p{N}_])', 'gu');
        if (re.test(s)) linked = true;
        s = s.replace(re, '(' + v.value + ')');
        own = own.replace(re, '');
      });
      s = s.replace(/\$(\d+|\?)/g, (m, n) => {
        const k = Number(n) - 1;
        const blankInput = k >= 0 && k < i && out[k].value === null && !out[k].bad && !rows[k].sub && rows[k].label.trim() && !rows[k].expr.trim();
        if (!(k >= 0 && k < i) || (out[k].value === null && !blankInput)) { bad = true; return ''; }
        return '(' + (blankInput ? 0 : out[k].value).toFixed(10) + ')';
      });
      let value = bad ? null : this.calc(s);
      if (value !== null) value = this.fixed(value);
      out.push({ value, bad, derived: linked && !/[\d٠-٩]/.test(own) });
      const name = r.label.trim();
      if (name && value !== null) vars.push({ name, value: value.toFixed(10) });
    });
    return out;
  }

  total(res, rows, totRow) {
    if (totRow && rows) {
      const k = rows.findIndex(r => r.id === totRow);
      if (k >= 0 && res[k] && res[k].value !== null) return res[k].value;
    }
    return this.fixed(res.reduce((a, o) => a + (o.value === null || o.derived ? 0 : o.value), 0));
  }

  totalLabel(rows, totRow) {
    const r = totRow && rows.find(x => x.id === totRow);
    return r && r.label.trim() ? r.label.trim() : 'الإجمالي';
  }

  /* ---------- التحرير والتاريخ ---------- */
  snap() { return { rows: this.state.rows, active: this.state.active, next: this.state.next }; }

  commit(partial, key) {
    if (partial.rows) {
      const now = Date.now();
      if (!(key && this.lastKey === key && now - this.lastT < 1200)) {
        this.past.push(this.snap());
        if (this.past.length > 100) this.past.shift();
        this.future = [];
      }
      this.lastKey = key || null;
      this.lastT = now;
      this.touched = now;
    }
    this.setState(partial);
  }

  undo() {
    if (!this.past.length) return;
    const p = this.past.pop();
    this.future.push(this.snap());
    this.lastKey = null;
    this.touched = Date.now();
    this.setState({ rows: p.rows, active: p.active, next: p.next });
  }

  redo() {
    if (!this.future.length) return;
    const p = this.future.pop();
    this.past.push(this.snap());
    this.lastKey = null;
    this.touched = Date.now();
    this.setState({ rows: p.rows, active: p.active, next: p.next });
  }

  patch(id, change) {
    this.commit({ rows: this.state.rows.map(r => r.id === id ? { ...r, ...change } : r) }, id + Object.keys(change)[0]);
  }

  renumber(rows, map) {
    return rows.map(r => ({ ...r, expr: r.expr.replace(/\$(\d+)/g, (m, n) => '$' + map(Number(n))) }));
  }

  say(msg) {
    clearTimeout(this.timer);
    this.setState({ msg });
    this.timer = setTimeout(() => this.setState({ msg: '' }), 2500);
  }

  buzz() {
    if (!this.state.settings.vibrate) return;
    try { if (navigator.vibrate) navigator.vibrate(8); } catch (e) {}
  }

  current() {
    const { rows, active } = this.state;
    const at = Math.max(0, rows.findIndex(r => r.id === active));
    return { rows, at, row: rows[at] };
  }

  addLine() {
    const { rows, at } = this.current();
    const { next } = this.state;
    const copy = this.renumber(rows, n => n > at + 1 ? n + 1 : n);
    copy.splice(at + 1, 0, { id: next, label: '', expr: '' });
    this.commit({ rows: copy, active: next, next: next + 1 });
  }

  deleteLine() {
    const { rows, at, row } = this.current();
    if (rows.length === 1) { this.patch(row.id, { sub: false, label: '', expr: '' }); return; }
    const copy = this.renumber(rows.filter((r, i) => i !== at), n => n === at + 1 ? '?' : n > at + 1 ? n - 1 : n);
    this.commit({ rows: copy, active: copy[Math.max(0, at - 1)].id });
  }

  addSubtotal() {
    const { rows, at, row } = this.current();
    const { next } = this.state;
    const reuse = !row.sub && !row.label.trim() && !row.expr.trim();
    const where = reuse ? at : at + 1;
    const added = reuse ? 1 : 2;
    const copy = this.renumber(rows, n => n > where + (reuse ? 1 : 0) ? n + added : n);
    copy.splice(where, reuse ? 1 : 0, { id: next, sub: true, label: '', expr: '' }, { id: next + 1, label: '', expr: '' });
    this.commit({ rows: copy, active: next + 1, next: next + 2 });
  }

  noteSel(id, el) {
    if (el && typeof el.selectionStart === 'number') this.sel = { id, s: el.selectionStart, e: el.selectionEnd };
  }

  caret(row) {
    const len = row.expr.length, c = this.sel;
    if (c && c.id === row.id) return { s: Math.min(c.s, len), e: Math.min(c.e, len) };
    return { s: len, e: len };
  }

  put(row, out, pos) {
    this.sel = { id: row.id, s: pos, e: pos };
    this.wantFocus = 'expr';
    this.wantPos = pos;
    this.patch(row.id, { expr: out });
  }

  insertRef(index) {
    const { at, row } = this.current();
    if (row.sub) { this.say('اختر سطر عملية أولًا'); return; }
    if (index >= at) { this.say('اختر رقم سطر سابق للسطر الحالي'); return; }
    const c = this.caret(row);
    let left = row.expr.slice(0, c.s).trimEnd();
    const right = row.expr.slice(c.e);
    if (/[\d٠-٩.)%?]$/.test(left)) left += ' + ';
    else if (left && !left.endsWith('(')) left += ' ';
    const ref = '$' + (index + 1);
    const sep = right && !/^[\s)%]/.test(right) ? ' ' : '';
    this.put(row, left + ref + sep + right, left.length + ref.length);
  }

  press(k) {
    if (k === '↵') return this.addLine();
    if (k === 'حذف') return this.deleteLine();
    if (k === 'فرعي') return this.addSubtotal();
    const { row } = this.current();
    if (row.sub) { this.say('لا يُكتب في سطر المجموع الفرعي'); return; }
    const e = row.expr, c = this.caret(row);
    let left = e.slice(0, c.s);
    const right = e.slice(c.e);
    if (k === '⌫') {
      if (c.s !== c.e) { this.put(row, left + right, left.length); return; }
      const lt = left.trimEnd(), m = lt.match(/(\$(\d+|\?)|.)$/u);
      if (!m) return;
      const op = /^[+\-−×÷*\/^]$/.test(m[0]);
      let l2 = lt.slice(0, lt.length - m[0].length);
      if (op) l2 = l2.trimEnd();
      const sep = (op || lt.length !== left.length) && /[\d٠-٩)%?]$/.test(l2) && /^[\d٠-٩($.]/.test(right) ? ' ' : '';
      this.put(row, l2 + sep + right, l2.length + sep.length);
      return;
    }
    if (k === 'مسح') { this.put(row, '', 0); return; }
    if ('+−×÷'.includes(k)) {
      if (c.s === c.e) {
        const lt = left.trimEnd(), prev = lt.slice(-1);
        if (lt && '+−×÷'.includes(prev) && !(k === '−' && '×÷'.includes(prev))) left = lt.slice(0, -1);
      }
      const l = left.trimEnd();
      const out = (l ? l + ' ' : '') + k + ' ' + right.trimStart();
      this.put(row, out, (l ? l.length + 1 : 0) + 2);
      return;
    }
    if (/^[\d.]+$/.test(k) && /\$(\d+|\?)$/.test(left)) { this.say('اختر عملية بعد رقم السطر'); return; }
    this.put(row, left + k + right, left.length + k.length);
  }

  act(a) {
    if (a === 'sub') this.addSubtotal();
    else if (a === 'enter') this.addLine();
    else if (a === 'del') this.deleteLine();
    else if (a === 'clear') this.press('مسح');
    else if (a === 'undo') this.undo();
    else if (a === 'redo') this.redo();
  }

  formatExpr(e) {
    const toks = e.match(/\$\d+|\$\?|[\d٠-٩]+(?:[.٫][\d٠-٩]*)?|\.[\d٠-٩]+|[()%^+\-−×÷*\/]|\s+|\S/gu) || [];
    const known = /^(\$\d+|\$\?|[\d٠-٩]+(?:[.٫][\d٠-٩]*)?|\.[\d٠-٩]+|[()%^+\-−×÷*\/])$/;
    const operand = t => t !== null && (/^(\$|[\d٠-٩.])/.test(t) || t === ')' || t === '%');
    let out = '', prev = null;
    for (const t of toks) {
      if (/^\s+$/.test(t)) continue;
      if (!known.test(t)) return e;
      const isOp = /^[+\-−×÷*\/^]$/.test(t);
      if (isOp && operand(prev)) out += ' ' + ({ '*': '×', '/': '÷', '-': '−' }[t] || t) + ' ';
      else if (isOp) out += t === '*' ? '×' : t === '/' ? '÷' : t;
      else {
        if (operand(prev) && (/^(\$|[\d٠-٩.])/.test(t) || t === '(')) out += ' ';
        out += t;
      }
      prev = t;
    }
    return out.replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').trim();
  }

  formatAll() {
    const rows = this.state.rows.map(r => r.sub ? r : { ...r, expr: this.formatExpr(r.expr) });
    if (rows.every((r, i) => r.expr === this.state.rows[i].expr)) { this.say('العمليات منسّقة بالفعل'); return; }
    this.commit({ rows });
    this.say('تم تنسيق العمليات');
  }

  /* ---------- اللصق ---------- */
  parseLine(raw) {
    let line = raw.replace(/[‎‏؜⁦-⁩‪-‮]/g, '')
      .replace(/^\s*\[[^\]]*\d[^\]]*\]\s*[^:]{1,40}:\s*/, '').trim();
    if (!line || /^CalcMoM\s*—/.test(line) || /^الإجمالي\s*:/.test(line)) return null;
    const isMath = t => /^[\d٠-٩\s.,٫٬()%^+\-−×÷*\/$?]+$/.test(t) && /[\d٠-٩$]/.test(t);
    const noResult = t => t.replace(/\s*=\s*(-?[\d٠-٩,.٫٬]*|؟)\s*$/, '').trim();
    const num = line.match(/^(\d{1,3})\)\s*(.*)$/);
    const n = num ? Number(num[1]) : undefined;
    line = num ? num[2].trim() : line.replace(/^(?:[-•*▪●–]|\d{1,3}[.\-])\s*(?=\p{L})/u, '');
    if (/^إجمالي فرعي\s*:/.test(line)) return { n, sub: true, label: '', expr: '' };
    if (isMath(noResult(line))) return { n, label: '', expr: noResult(line) };
    const cut = Math.max(line.lastIndexOf(':'), num ? -1 : line.indexOf('='));
    if (cut > 0) {
      const label = line.slice(0, cut).trim(), math = noResult(line.slice(cut + 1).trim());
      if (isMath(math) || (num && (!math || /[$×÷+−%]/.test(math)))) return { n, label, expr: math };
    }
    if (num && /\s=\s/.test(line) && /[$×÷+−%]/.test(line)) return { n, label: '', expr: noResult(line) };
    return { n, label: line, expr: '' };
  }

  typed(id, field, value) {
    if (!/[\r\n]/.test(value)) { this.patch(id, { [field]: value }); return; }
    const parts = value.split(/\r\n|\r|\n/).filter(t => t.trim());
    const { rows } = this.state;
    let next = this.state.next;
    const at = rows.findIndex(r => r.id === id);
    const blank = () => ({ id: next++, label: '', expr: '' });

    if (parts.length <= 1) {
      const copy = this.renumber(rows.map(r => r.id === id ? { ...r, [field]: parts[0] || '' } : r), n => n > at + 1 ? n + 1 : n);
      const line = blank();
      copy.splice(at + 1, 0, line);
      this.wantFocus = field;
      this.commit({ rows: copy, active: line.id, next });
      return;
    }

    const items = parts.map(t => this.parseLine(t)).filter(Boolean);
    if (!items.length) return;
    const place = {};
    items.forEach((it, i) => { if (it.n !== undefined) place[it.n] = at + i + 1; });
    const added = items.map(it => ({
      id: next++,
      sub: !!it.sub,
      label: it.label,
      expr: it.n === undefined ? it.expr : it.expr.replace(/\$(\d+)/g, (m, k) => '$' + (place[k] || '?'))
    }));
    const other = field === 'label' ? 'expr' : 'label';
    if (!added[0].sub && !added[0][other]) added[0][other] = rows[at][other];
    const copy = this.renumber(rows, n => n > at + 1 ? n + added.length - 1 : n);
    copy.splice(at, 1, ...added);
    if (at + added.length === copy.length) copy.push(blank());
    const after = copy[at + added.length];
    const empty = !after.sub && !after.label && !after.expr;
    this.commit({ rows: copy, active: empty ? after.id : added[added.length - 1].id, next });
    this.say('تم لصق ' + added.length + ' أسطر');
  }

  /* ---------- الملفات ---------- */
  uid() { return 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  isEmptyDoc(rows) { return rows.every(r => !r.sub && !r.label.trim() && !r.expr.trim()); }

  stamp(ts) {
    const d = new Date(ts), p = n => String(n).padStart(2, '0');
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
  }

  rel(ts) {
    const day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const d = new Date(ts), diff = Math.round((day(new Date()) - day(d)) / 86400000);
    if (diff <= 0) return 'اليوم';
    if (diff === 1) return 'أمس';
    return d.getDate() + '/' + (d.getMonth() + 1) + '/' + d.getFullYear();
  }

  linesText(n) {
    if (n === 0) return 'فارغ';
    if (n === 1) return 'سطر واحد';
    if (n === 2) return 'سطران';
    return n <= 10 ? n + ' أسطر' : n + ' سطرًا';
  }

  libNow() {
    const { lib, cur, rows, next } = this.state;
    return lib.map(d => d.id === cur ? { ...d, rows, next, updated: this.touched || d.updated } : d);
  }

  curDoc() { return this.libNow().find(d => d.id === this.state.cur) || this.libNow()[0]; }

  isDirty() {
    const d = this.state.lib.find(x => x.id === this.state.cur);
    if (!d) return false;
    const now = JSON.stringify(this.state.rows);
    return now !== (d.scratch ? d.base : JSON.stringify(d.rows));
  }

  openDoc(id, rowId, listIn) {
    let list = listIn || this.state.lib;
    const prev = list.find(d => d.id === this.state.cur);
    if (prev && prev.id !== id && prev.scratch) list = list.filter(d => d.id !== prev.id);
    const d = list.find(x => x.id === id);
    if (!d) return;
    this.past = []; this.future = []; this.touched = undefined; this.lastKey = null;
    const active = rowId && d.rows.some(r => r.id === rowId) ? rowId : d.rows[d.rows.length - 1].id;
    this.setState({ lib: list, cur: id, rows: d.rows, next: d.next, active, drawer: false, sheet: null, item: null, findOpen: false, findQ: '', leave: false });
  }

  /* فتح ملف من القوائم مع سؤال الحفظ عند وجود تغييرات */
  go(id, rowId) {
    if (id === this.state.cur) {
      const ok = rowId && this.state.rows.some(r => r.id === rowId);
      this.setState({ drawer: false, sheet: null, item: null, ...(ok ? { active: rowId } : {}) });
      return;
    }
    this.guard(() => this.openDoc(id, rowId));
  }

  guard(next) {
    if (!this.isDirty()) { next(); return; }
    this.pending = next;
    this.setState({ leave: true, item: null });
  }

  leaveChoice(kind) {
    const next = this.pending;
    this.pending = null;
    if (kind === 'cancel' || !next) { this.setState({ leave: false }); return; }
    const cd = this.curDoc();
    if (kind === 'save') {
      this.touched = Date.now();
      const list = this.libNow().map(d => d.id === cd.id ? { ...d, scratch: false, base: undefined } : d);
      this.setState({ lib: list, leave: false });
      this.say('تم الحفظ');
    } else if (kind === 'copy') {
      const copy = { ...cd, id: this.uid(), scratch: false, base: undefined, tpl: undefined, name: this.copyName(cd.name), rows: cd.rows.map(r => ({ ...r })), updated: Date.now() };
      this.setState({ lib: this.state.lib.concat(copy), leave: false });
      this.say('تم الحفظ كنسخة');
    } else this.setState({ leave: false });
    next();
  }

  copyName(base) {
    const taken = this.libNow().filter(x => !x.scratch).map(x => x.name);
    let name = base + ' (نسخة)', k = 2;
    while (taken.includes(name)) name = base + ' (نسخة ' + k++ + ')';
    return name;
  }

  startScratch(name, rows, tpl, tot) {
    const id = this.uid(), now = Date.now();
    const next = rows.reduce((m, r) => Math.max(m, r.id), 0) + 1;
    const d = { id, kind: 'draft', scratch: true, tpl: !!tpl, totRow: tot || undefined, name, rows, next, updated: now, base: JSON.stringify(rows) };
    this.openDoc(id, null, this.state.lib.concat(d));
  }

  blankRows() { return [{ id: 1, label: '', expr: '' }]; }

  newDraft() {
    const cd = this.curDoc();
    if (cd.scratch && this.isEmptyDoc(cd.rows)) { this.say('هذه الصفحة فارغة بالفعل'); this.setState({ drawer: false, sheet: null }); return; }
    this.guard(() => this.startScratch('مسودة ' + this.stamp(Date.now()), this.blankRows(), false));
  }

  fromTemplate(t) {
    const rows = t.rows.map((r, i) => r === 'sub' ? { id: i + 1, sub: true, label: '', expr: '' } : { id: i + 1, label: r[0], expr: r[1] });
    rows.push({ id: rows.length + 1, label: '', expr: '' });
    this.guard(() => this.startScratch(t.name, rows, true, t.tot));
  }

  deleteDoc(id) {
    const list = this.state.lib.filter(d => d.id !== id);
    this.setState({ item: null, confirmDel: false });
    if (id !== this.state.cur) { this.setState({ lib: list }); return; }
    const keep = list.filter(d => !d.scratch);
    if (!keep.length) {
      const now = Date.now(), nid = this.uid();
      const rows = this.blankRows();
      const d = { id: nid, kind: 'draft', scratch: true, name: 'مسودة ' + this.stamp(now), rows, next: 2, updated: now, base: JSON.stringify(rows) };
      this.openDoc(nid, null, [d]);
      return;
    }
    const best = keep.slice().sort((a, b) => b.updated - a.updated)[0];
    this.openDoc(best.id, null, keep);
  }

  duplicateDoc(id) {
    const d = this.libNow().find(x => x.id === id);
    if (!d) return;
    const copy = { ...d, id: this.uid(), kind: 'file', scratch: false, base: undefined, tpl: undefined, name: this.copyName(d.name), rows: d.rows.map(r => ({ ...r })), updated: Date.now() };
    this.setState({ lib: this.state.lib.concat(copy), item: null });
    this.say('تم نسخ الملف');
  }

  save() {
    const cd = this.curDoc();
    if (cd.kind === 'draft') { this.setState({ drawer: false, nameFor: { id: cd.id, mode: 'save' }, nameText: cd.tpl ? cd.name : '' }); return; }
    this.touched = Date.now();
    this.setState({ lib: this.libNow() });
    this.say('تم الحفظ');
  }

  nameError(name) {
    const nf = this.state.nameFor;
    if (!nf || !name) return '';
    return this.libNow().some(d => d.kind === 'file' && !d.scratch && d.id !== nf.id && d.name === name) ? 'يوجد ملف بهذا الاسم' : '';
  }

  commitName() {
    const { nameFor, nameText } = this.state;
    const name = nameText.trim();
    if (!nameFor || !name || this.nameError(name)) return;
    const live = nameFor.mode === 'save';
    if (live) this.touched = Date.now();
    const list = (live ? this.libNow() : this.state.lib).map(d => d.id === nameFor.id ? { ...d, kind: 'file', name, scratch: false, base: undefined, tpl: undefined } : d);
    this.setState({ lib: list, nameFor: null, nameText: '' });
    this.say(nameFor.mode === 'save' ? 'تم الحفظ باسم «' + name + '»' : 'تمت إعادة التسمية');
  }

  /* ---------- البحث ---------- */
  matchIdx(q) {
    const s = (q || '').trim().toLowerCase();
    if (!s) return [];
    return this.state.rows.map((r, i) => (r.label + ' ' + r.expr).toLowerCase().includes(s) ? i : -1).filter(i => i >= 0);
  }

  jumpFind(at, q) {
    const m = this.matchIdx(q === undefined ? this.state.findQ : q);
    if (!m.length) return;
    const k = ((at % m.length) + m.length) % m.length;
    this.setState({ findAt: k, active: this.state.rows[m[k]].id });
  }

  allHits(q) {
    const s = (q || '').trim().toLowerCase();
    if (!s) return [];
    const out = [];
    this.libNow().filter(d => !d.scratch || d.id === this.state.cur).forEach(d => {
      d.rows.forEach((r, i) => {
        const text = (r.label + ' ' + r.expr).trim();
        if (text.toLowerCase().includes(s) || (d.name.toLowerCase().includes(s) && i === 0)) out.push({ d, r, i, text: text || 'سطر فارغ' });
      });
    });
    return out.slice(0, 60);
  }

  /* ---------- النص والمشاركة ---------- */
  text() {
    const rows = this.state.rows, res = this.evaluate();
    const lines = ['CalcMoM — ' + this.curDoc().name, ''];
    rows.forEach((r, i) => {
      const v = res[i].bad ? '؟' : this.fmt(res[i].value, true);
      if (r.sub) lines.push((i + 1) + ') إجمالي فرعي: ⁦' + v + '⁩');
      else if (r.label.trim() || r.expr.trim()) {
        const math = r.expr.trim() ? r.expr.trim() + (v ? ' = ' + v : '') : '';
        lines.push((i + 1) + ') ' + (r.label.trim() ? r.label.trim() + ': ' : '') + '⁦' + math + '⁩');
      }
    });
    const cd = this.curDoc();
    lines.push('', this.totalLabel(rows, cd.totRow) + ': ⁦' + this.fmt(this.total(res, rows, cd.totRow), true) + '⁩');
    return lines.join('\n');
  }

  copyAll() {
    const done = ok => this.setState({ shareMsg: ok ? 'تم النسخ' : 'تعذّر النسخ تلقائيًا، حدّد النص وانسخه' });
    const fallback = () => {
      let ok = false;
      try { this.textEl.focus(); this.textEl.select(); ok = document.execCommand('copy'); } catch (e) {}
      done(ok);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(this.text()).then(() => done(true), fallback);
    else fallback();
  }

  shareText() {
    const t = this.text();
    if (!navigator.share) { this.setState({ shareMsg: 'المشاركة المباشرة غير متاحة في هذا المتصفح، استخدم «نسخ الكل»' }); return; }
    navigator.share({ title: this.curDoc().name, text: t }).catch(e => { if (e.name !== 'AbortError') this.setState({ shareMsg: 'تعذّرت المشاركة' }); });
  }

  fileSafe(name) { return (name || 'CalcMoM').replace(/[\\/:*?"<>|\u200e\u200f]/g, '').trim() || 'CalcMoM'; }

  async sendFile(blob, filename, mime, title) {
    const file = new File([blob], filename, { type: mime });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title, text: title }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    this.setState({ shareMsg: 'تم تنزيل الملف «' + filename + '» على جهازك' });
  }

  /* ---------- رسم الحسبة (صورة وPDF) ---------- */
  layoutPages(maxH) {
    const rows = this.state.rows, idx = [];
    rows.forEach((r, i) => { if (r.sub || r.label.trim() || r.expr.trim()) idx.push(i); });
    const HEAD = 150, MINI = 72, TOT = 116, FOOT = 64;
    const rh = i => { const r = rows[i]; return !r.sub && r.label.trim() && r.expr.trim() ? 88 : 66; };
    const pages = [];
    let cur = { rows: [], head: true, h: HEAD };
    idx.forEach(i => {
      if (maxH && cur.h + rh(i) + FOOT > maxH) { pages.push(cur); cur = { rows: [], head: false, h: MINI }; }
      cur.rows.push(i); cur.h += rh(i);
    });
    if (maxH && cur.h + TOT + FOOT > maxH) { pages.push(cur); cur = { rows: [], head: false, h: MINI }; }
    cur.total = true; cur.h += TOT;
    pages.push(cur);
    pages.forEach(p => { p.h += FOOT; p.rh = rh; });
    return pages;
  }

  drawPage(page, no, count, S, fixedH) {
    const W = 900, pad = 34, H = fixedH || page.h;
    const rows = this.state.rows, res = this.evaluate();
    const cv = document.createElement('canvas');
    cv.width = W * S; cv.height = Math.round(H * S);
    const x = cv.getContext('2d');
    x.scale(S, S);
    const SANS = "'Noto Sans Arabic','Segoe UI',Tahoma,system-ui,sans-serif", MONO = "ui-monospace,'Roboto Mono',Menlo,Consolas,monospace";
    const BLUE = '#2447D6', INK = '#14202B', MUTED = '#566273', LINE = '#E4E8EE';
    const name = this.curDoc().name;
    const put = (t, px, y, o) => {
      o = o || {};
      x.font = (o.w || 400) + ' ' + px + 'px ' + (o.mono ? MONO : SANS);
      x.fillStyle = o.c || INK;
      x.direction = o.dir || 'rtl';
      x.textAlign = o.align || 'right';
      x.textBaseline = 'middle';
      x.fillText(t, o.x === undefined ? W - pad : o.x, y, o.max);
    };
    x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
    let y = 0;
    if (page.head) {
      x.fillStyle = BLUE; x.fillRect(0, 0, W, 150);
      put(name, 46, 64, { w: 700, c: '#fff', max: W - 2 * pad });
      const dt = new Date().toLocaleDateString('ar-u-nu-' + (this.state.settings.digits === 'arabic' ? 'arab' : 'latn'), { year: 'numeric', month: 'long', day: 'numeric' });
      put(dt, 26, 112, { c: 'rgba(255,255,255,0.85)' });
      y = 150;
    } else {
      x.fillStyle = BLUE; x.fillRect(0, 0, W, 72);
      put(name, 28, 36, { w: 700, c: '#fff', max: W - 2 * pad });
      y = 72;
    }
    page.rows.forEach(i => {
      const r = rows[i], h = page.rh(i), mid = y + h / 2, v = res[i].bad ? '؟' : this.fmt(res[i].value);
      if (r.sub) { x.fillStyle = '#E8EEFF'; x.fillRect(0, y, W, h); }
      x.fillStyle = LINE; x.fillRect(0, y + h - 1, W, 1);
      put(String(i + 1), 22, mid, { mono: true, c: MUTED, x: W - pad });
      x.font = '700 32px ' + MONO;
      const rw = Math.min(x.measureText(v).width, 300);
      put(v, 32, mid, { mono: true, w: 700, c: BLUE, dir: 'ltr', align: 'left', x: pad, max: 300 });
      const tx = W - pad - 56, room = W - pad - 56 - pad - rw - 24;
      if (r.sub) put('إجمالي فرعي', 28, mid, { w: 700, c: BLUE, x: tx });
      else if (r.label.trim() && r.expr.trim()) {
        put(r.label.trim(), 25, mid - 18, { c: MUTED, x: tx, max: room });
        put(r.expr.trim(), 29, mid + 17, { mono: true, dir: 'ltr', x: tx, max: room });
      } else if (r.label.trim()) put(r.label.trim(), 30, mid, { x: tx, max: room });
      else put(r.expr.trim(), 30, mid, { mono: true, dir: 'ltr', x: tx, max: room });
      y += h;
    });
    if (page.total) {
      x.fillStyle = BLUE; x.fillRect(0, y, W, 116);
      const cdoc = this.curDoc();
      put(this.totalLabel(rows, cdoc.totRow), 32, y + 58, { w: 500, c: '#fff', max: 360 });
      put(this.fmt(this.total(res, rows, cdoc.totRow)), 52, y + 58, { mono: true, w: 700, c: '#fff', dir: 'ltr', align: 'left', x: pad, max: 520 });
    }
    put('CalcMoM' + (count > 1 ? ' · ' + no + ' / ' + count : ''), 22, H - 30, { c: MUTED, dir: 'ltr', align: 'center', x: W / 2 });
    return cv;
  }

  async shareImage() {
    try {
      const pages = this.layoutPages(0);
      const S = Math.min(2, 12000 / pages[0].h);
      const cv = this.drawPage(pages[0], 1, 1, S, 0);
      const blob = await new Promise(ok => cv.toBlob(ok, 'image/png'));
      const name = this.curDoc().name;
      await this.sendFile(blob, this.fileSafe(name) + '.png', 'image/png', name);
    } catch (e) { this.setState({ shareMsg: 'تعذّر إنشاء الصورة' }); }
  }

  async sharePdf() {
    try {
      const name = this.curDoc().name, W = 900, PH = Math.round(W * 1.4142);
      const pages = this.layoutPages(PH), imgs = [];
      pages.forEach((p, i) => {
        const cv = this.drawPage(p, i + 1, pages.length, 2, PH);
        const b64 = cv.toDataURL('image/jpeg', 0.92).split(',')[1], bin = atob(b64), bytes = new Uint8Array(bin.length);
        for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
        imgs.push({ bytes, w: cv.width, h: cv.height });
      });
      await this.sendFile(this.makePdf(imgs, name), this.fileSafe(name) + '.pdf', 'application/pdf', name);
    } catch (e) { this.setState({ shareMsg: 'تعذّر إنشاء ملف PDF' }); }
  }

  makePdf(imgs, title) {
    const enc = new TextEncoder(), parts = [], offs = [];
    let len = 0;
    const push = d => { const u = typeof d === 'string' ? enc.encode(d) : d; parts.push(u); len += u.length; };
    const obj = (n, body) => { offs[n] = len; push(n + ' 0 obj\n'); body.forEach(push); push('\nendobj\n'); };
    const n = imgs.length, info = 3 + n * 3;
    push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    obj(1, ['<< /Type /Catalog /Pages 2 0 R >>']);
    obj(2, ['<< /Type /Pages /Count ' + n + ' /Kids [' + imgs.map((_, i) => (3 + i * 3) + ' 0 R').join(' ') + '] >>']);
    imgs.forEach((im, i) => {
      const pg = 3 + i * 3, ct = pg + 1, ig = pg + 2, content = 'q 595.28 0 0 841.89 0 0 cm /Im0 Do Q';
      obj(pg, ['<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 ' + ig + ' 0 R >> >> /Contents ' + ct + ' 0 R >>']);
      obj(ct, ['<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream']);
      obj(ig, ['<< /Type /XObject /Subtype /Image /Width ' + im.w + ' /Height ' + im.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + im.bytes.length + ' >>\nstream\n', im.bytes, '\nendstream']);
    });
    let hex = 'FEFF';
    for (let k = 0; k < title.length; k++) hex += title.charCodeAt(k).toString(16).padStart(4, '0');
    obj(info, ['<< /Title <' + hex + '> /Producer (CalcMoM) >>']);
    const xref = len, total = info + 1;
    push('xref\n0 ' + total + '\n0000000000 65535 f \n');
    for (let k = 1; k < total; k++) push(String(offs[k]).padStart(10, '0') + ' 00000 n \n');
    push('trailer\n<< /Size ' + total + ' /Root 1 0 R /Info ' + info + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF');
    return new Blob(parts, { type: 'application/pdf' });
  }

  /* ---------- الطباعة ---------- */
  printNow() {
    const old = document.title;
    document.title = this.curDoc().name;
    const restore = () => { document.title = old; window.removeEventListener('afterprint', restore); };
    window.addEventListener('afterprint', restore);
    try { window.print(); } catch (e) { restore(); this.say('الطباعة غير متاحة هنا'); }
  }

  /* ---------- النسخ الاحتياطي ---------- */
  backupBlob() {
    const data = { app: 'CalcMoM', version: 2, exported: Date.now(), lib: this.libNow().filter(d => !d.scratch || d.id === this.state.cur).map(d => ({ id: d.id, kind: d.scratch ? 'draft' : d.kind, name: d.name, rows: d.rows, next: d.next, updated: d.updated, totRow: d.totRow })), settings: this.state.settings, resultW: this.state.resultW };
    return new Blob([JSON.stringify(data)], { type: 'application/json' });
  }

  backupName() {
    const d = new Date(), p = k => String(k).padStart(2, '0');
    return 'CalcMoM-backup-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '.json';
  }

  markBackup() { this.setState({ settings: { ...this.state.settings, lastBackup: Date.now() } }); }

  async sendBackup() {
    this.setState({ bmsg: '' });
    const file = new File([this.backupBlob()], this.backupName(), { type: 'application/json' });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'نسخة CalcMoM الاحتياطية' }); this.markBackup(); this.setState({ bmsg: 'تم إرسال النسخة. احتفظ بها في مكان آمن.' }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    this.downloadBackup();
  }

  downloadBackup() {
    const url = URL.createObjectURL(this.backupBlob()), a = document.createElement('a');
    a.href = url; a.download = this.backupName(); document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    this.markBackup();
    this.setState({ bmsg: 'تم تنزيل ملف النسخة الاحتياطية. انقله إلى مكان آمن (Google Drive مثلًا).' });
  }

  restoreFile(ev) {
    const f = ev.target.files && ev.target.files[0];
    if (!f) return;
    f.text().then(txt => {
      let b;
      try { b = JSON.parse(txt); } catch (e) { b = null; }
      if (!b || b.app !== 'CalcMoM' || !Array.isArray(b.lib)) { this.setState({ bmsg: 'هذا الملف ليس نسخة احتياطية من CalcMoM' }); return; }
      const mine = this.libNow(), base = this.state.lib.slice();
      let added = 0;
      b.lib.forEach(d => {
        if (!d || typeof d.name !== 'string' || !Array.isArray(d.rows) || !d.rows.length) return;
        const rows = d.rows.map((r, i) => r && r.sub ? { id: Number(r.id) || i + 1, sub: true, label: '', expr: '' } : { id: Number(r && r.id) || i + 1, label: String((r && r.label) || ''), expr: String((r && r.expr) || '') });
        const have = mine.find(x => x.id === d.id);
        if (have && JSON.stringify(have.rows) === JSON.stringify(rows)) return;
        const doc = { id: have || !d.id ? this.uid() : String(d.id), kind: d.kind === 'draft' ? 'draft' : 'file', name: d.name, rows, totRow: Number(d.totRow) || undefined, next: rows.reduce((m, r) => Math.max(m, r.id), 0) + 1, updated: Number(d.updated) || Date.now() };
        if (have) doc.name = this.copyName(d.name + ' — من النسخة الاحتياطية').replace(' (نسخة)', '');
        base.push(doc); mine.push(doc); added++;
      });
      this.setState({ lib: base, bmsg: added ? 'تمت استعادة ' + added + (added === 1 ? ' ملف' : ' ملفات') + ' (لم يُستبدل أي ملف موجود)' : 'كل ما في النسخة موجود لديك بالفعل' });
    });
  }

  /* ---------- القوالب ---------- */
  templates() {
    return [
      { name: 'ميزانية شهرية', tot: 9, desc: 'الراتب والمصاريف الثابتة والمتبقي آخر الشهر', rows: [['الإيجار', ''], ['الطعام', ''], ['الفواتير', ''], ['المواصلات', ''], ['الاتصالات والإنترنت', ''], ['مصاريف أخرى', ''], 'sub', ['الراتب', ''], ['المتبقي', '$8 − $7']] },
      { name: 'قرض', tot: 7, desc: 'الربح وإجمالي السداد والقسط الشهري', rows: [['المبلغ', ''], ['نسبة الربح السنوية %', ''], ['المدة بالسنوات', ''], ['إجمالي الربح', '$1 × $2% × $3'], ['المبلغ مع الربح', '$1 + $4'], ['عدد الأقساط بالأشهر', '$3 × 12'], ['القسط الشهري', '$5 ÷ $6']] },
      { name: 'مصاريف سفر', tot: 7, desc: 'تذاكر وإقامة وطعام ونصيب كل مسافر', rows: [['تذاكر', ''], ['فندق', ''], ['طعام', ''], ['مواصلات', ''], ['أنشطة', ''], ['هدايا ومشتريات', ''], 'sub', ['عدد المسافرين', '1'], ['نصيب الفرد', '$7 ÷ $8']] },
      { name: 'فاتورة', tot: 9, desc: 'أصناف وضريبة وإجمالي وتقسيم على الأشخاص', rows: [['الصنف 1', ''], ['الصنف 2', ''], ['الصنف 3', ''], ['الصنف 4', ''], ['الصنف 5', ''], 'sub', ['نسبة الضريبة %', ''], ['الضريبة', '$6 × $7%'], ['الإجمالي', '$6 + $8'], ['عدد الأشخاص', '1'], ['نصيب الفرد', '$9 ÷ $10']] }
    ];
  }

  setWidth(w) {
    this.setState({ resultW: Math.round(Math.min(200, Math.max(64, w))) });
  }

  setting(k, v) { this.setState({ settings: { ...this.state.settings, [k]: v } }); }

  setSwipe(id, dir, v) {
    const sw = this.state.settings.swipe;
    this.setState({ settings: { ...this.state.settings, swipe: { ...sw, [id]: { ...sw[id], [dir]: v } } } });
  }

  componentDidUpdate() {
    if (this.wantFocus) {
      const field = this.wantFocus === 'label' ? this.labelEl : this.exprEl;
      const pos = this.wantPos;
      this.wantFocus = null;
      this.wantPos = null;
      if (field) {
        field.focus({ preventScroll: true });
        try {
          if (typeof pos === 'number') field.setSelectionRange(pos, pos);
          else if (pos === 'end') field.setSelectionRange(field.value.length, field.value.length);
        } catch (e) {}
      }
    }
    if (this.props.persist !== false) {
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => this.persist(), 500);
    }
    if (!this.sheet || !this.activeEl || this.shown === this.state.active) return;
    this.shown = this.state.active;
    const top = this.activeEl.offsetTop, bottom = top + this.activeEl.offsetHeight;
    if (top < this.sheet.scrollTop) this.sheet.scrollTop = top;
    else if (bottom > this.sheet.scrollTop + this.sheet.clientHeight) this.sheet.scrollTop = bottom - this.sheet.clientHeight;
  }

  /* ---------- العرض ---------- */
  renderVals() {
    const S = this.state, st = S.settings;
    const dark = (this.props.dark ?? false) || st.theme === 'dark';
    const c = dark
      ? { bg: '#0F141A', surface: '#1A212A', ink: '#EEF2F6', muted: '#9AA7B6', line: '#2A333E', divider: '#4A5667', accent: '#93AEFF', activeBg: '#26344A', matchBg: '#4A4020', totalBg: '#2B47B8', key: '#222B36', op: '#2C3A5C', util: '#333D49', scrim: 'rgba(0,0,0,0.6)', danger: '#FF8A80' }
      : { bg: '#EDF0F5', surface: '#FFFFFF', ink: '#14202B', muted: '#566273', line: '#E4E8EE', divider: '#B9C2D0', accent: '#2447D6', activeBg: '#E8EEFF', matchBg: '#FFF3C4', totalBg: '#2447D6', key: '#FFFFFF', op: '#DCE4FF', util: '#D8DEE7', scrim: 'rgba(10,15,20,0.6)', danger: '#B3261E' };
    const fs = { S: 14, M: 16, L: 19 }[st.size] || 16;
    const labH = Math.round((fs - 3) * 1.5), exH = Math.round(fs * 1.6);
    const sz = {
      ex: fs + 'px', res: fs + 'px', resLine: Math.round(fs * 1.3) + 'px', exLine: Math.round(fs * 1.4) + 'px',
      lab: (fs - 3) + 'px', labH: labH + 'px', exH: exH + 'px',
      minIdle: Math.round(fs * 1.9), minEdit: labH + exH + 8
    };

    const res = this.evaluate();
    const { row: cur } = this.current();
    const used = (cur.expr.match(/\$\d+/g) || []).map(m => Number(m.slice(1)));
    const matches = S.findOpen ? this.matchIdx(S.findQ) : [];
    const rows = S.rows.map((r, i) => {
      const on = r.id === S.active;
      const referenced = used.includes(i + 1);
      return {
        ...r,
        n: i + 1,
        numAria: 'إدراج مرجع السطر ' + (i + 1),
        numBg: referenced ? c.totalBg : 'transparent',
        numFg: referenced ? '#FFFFFF' : c.muted,
        isSub: !!r.sub,
        editing: !r.sub && on,
        idle: !r.sub && !on,
        hasLabel: !!r.label,
        hasExpr: !!r.expr,
        labelSize: (r.expr ? fs - 4 : fs - 1) + 'px',
        labelLine: Math.round((r.expr ? fs - 4 : fs - 1) * 1.45) + 'px',
        labelColor: r.expr ? c.muted : c.ink,
        minH: (!r.sub && on ? sz.minEdit : sz.minIdle) + 'px',
        openAria: 'تعديل السطر ' + (i + 1),
        setRow: el => { if (el && on) this.activeEl = el; },
        deco: r.sub ? 'underline' : 'none',
        result: res[i].bad ? '؟' : this.fmt(res[i].value),
        bg: on ? c.activeBg : matches.includes(i) ? c.matchBg : 'transparent',
        ref: () => this.insertRef(i),
        focus: () => { this.wantFocus = 'expr'; this.wantPos = 'end'; this.setState({ active: r.id }); },
        noteSel: ev => this.noteSel(r.id, ev.target),
        editLabel: ev => this.typed(r.id, 'label', ev.target.value),
        editExpr: ev => this.typed(r.id, 'expr', ev.target.value)
      };
    });

    const OPIDS = { '+': 'plus', '−': 'minus', '×': 'times', '÷': 'div' };
    const layout = ['(', ')', '%', '^', '⌫', '7', '8', '9', '÷', 'مسح', '4', '5', '6', '×', 'حذف', '1', '2', '3', '−', 'فرعي', '0', '00', '.', '+', '↵'];
    const names = { '⌫': 'مسح حرف', '↵': 'سطر جديد', 'حذف': 'حذف السطر', 'مسح': 'مسح العملية', 'فرعي': 'إجمالي فرعي', '00': 'صفران' };
    const keys = layout.map(k => {
      const isOp = '+−×÷'.includes(k);
      const isUtil = ['(', ')', '%', '^', '⌫', 'مسح', 'فرعي', 'حذف'].includes(k);
      const enter = k === '↵';
      const sw = OPIDS[k] ? st.swipe[OPIDS[k]] : null;
      const has = !!sw && (sw.up !== 'none' || sw.down !== 'none');
      return {
        t: enter ? '' : k,
        aria: names[k] || k,
        isEnter: enter,
        touch: has ? 'none' : 'manipulation',
        bg: enter ? c.totalBg : isOp ? c.op : isUtil ? c.util : c.key,
        fg: enter ? '#FFFFFF' : c.ink,
        size: k.length > 2 ? '14px' : '20px',
        down: ev => {
          if (!has) return;
          this.swiped = false;
          this.startY = ev.clientY;
          try { ev.currentTarget.setPointerCapture(ev.pointerId); } catch (e) {}
        },
        up: ev => {
          if (!has || this.startY === undefined) return;
          const dy = this.startY - ev.clientY;
          this.startY = undefined;
          if (dy > 26 && sw.up !== 'none') { this.swiped = true; this.buzz(); this.act(sw.up); }
          else if (dy < -26 && sw.down !== 'none') { this.swiped = true; this.buzz(); this.act(sw.down); }
        },
        press: () => {
          if (has && this.swiped) { this.swiped = false; return; }
          this.buzz();
          this.press(k);
        }
      };
    });

    /* القائمة الجانبية */
    const lib = this.libNow();
    const curDoc = lib.find(d => d.id === S.cur) || lib[0];
    const hasContent = !this.isEmptyDoc(S.rows);
    
    const go = fn => () => { this.setState({ drawer: false }); fn(); };
    const mn = {
      newFile: go(() => this.newDraft()),
      save: go(() => this.save()),
      findAll: go(() => this.setState({ sheet: 'findAll', allQ: '' })),
      findCur: go(() => this.setState({ findOpen: true })),
      manager: go(() => this.setState({ sheet: 'manager', mgrQ: '' })),
      share: go(() => this.setState({ sheet: 'share', shareMsg: '' })),
      shortcut: go(() => this.say('اختصار الملف على الشاشة الرئيسية يتوفر في تطبيق أندرويد الأصلي')),
      undo: go(() => this.undo()),
      redo: go(() => this.redo()),
      format: go(() => this.formatAll()),
      print: go(() => this.printNow()),
      templates: go(() => this.setState({ sheet: 'templates' })),
      backup: go(() => this.setState({ sheet: 'backup', bmsg: '' })),
      settings: () => this.setState({ drawer: false, sheet: 'settings' }),
      tutorial: () => this.setState({ drawer: false, sheet: 'help', helpMode: 'tutorial' }),
      help: () => this.setState({ drawer: false, sheet: 'help', helpMode: 'help' })
    };
    const dShare = !hasContent, dUndo = !this.past.length, dRedo = !this.future.length;
    const dim = d => d ? '0.4' : '1';

    const byNew = (a, b) => b.updated - a.updated;
    const item = (d, extra) => {
      const rs = d.rows.filter(r => r.sub || r.label.trim() || r.expr.trim()).length;
      return {
        id: d.id, name: d.name,
        info: this.linesText(rs) + ' · ' + this.rel(d.updated),
        kindLabel: d.kind === 'draft' ? 'مسودة' : 'ملف محفوظ',
        total: extra ? this.fmt(this.total(this.evaluate(d.rows), d.rows, d.totRow)) : '',
        bg: d.id === S.cur ? c.activeBg : 'transparent',
        open: () => this.go(d.id),
        more: () => this.setState({ item: d.id, confirmDel: false })
      };
    };
    const draftDocs = lib.filter(d => d.kind === 'draft' && !d.scratch).sort(byNew);
    const fileDocs = lib.filter(d => d.kind === 'file').sort(byNew);

    /* مدير الملفات */
    const mq = S.mgrQ.trim().toLowerCase();
    let mgr = lib.filter(d => !d.scratch && (!mq || d.name.toLowerCase().includes(mq)));
    mgr = S.sort === 'name' ? mgr.sort((a, b) => a.name.localeCompare(b.name, 'ar')) : mgr.sort(byNew);
    const mgrItems = mgr.map(d => item(d, true));

    /* قائمة خيارات الملف */
    const itemDoc = S.item ? lib.find(d => d.id === S.item) : null;
    const itemActions = [];
    if (itemDoc) {
      itemActions.push({ label: 'فتح', run: () => this.go(itemDoc.id), fg: c.ink, weight: '500' });
      itemActions.push({ label: itemDoc.kind === 'draft' ? 'حفظ باسم' : 'إعادة تسمية', run: () => this.setState({ item: null, drawer: false, nameFor: { id: itemDoc.id, mode: itemDoc.kind === 'draft' ? 'save' : 'rename' }, nameText: itemDoc.kind === 'draft' ? '' : itemDoc.name }), fg: c.ink, weight: '500' });
      if (itemDoc.kind === 'file') itemActions.push({ label: 'نسخ الملف', run: () => this.duplicateDoc(itemDoc.id), fg: c.ink, weight: '500' });
      itemActions.push({ label: S.confirmDel ? 'اضغط مرة أخرى لتأكيد الحذف' : 'حذف', run: () => { if (S.confirmDel) this.deleteDoc(itemDoc.id); else this.setState({ confirmDel: true }); }, fg: c.danger, weight: '700' });
    }

    /* الإعدادات */
    const seg = (cur, list, key) => list.map(([v, label]) => ({ label, on: cur === v, bg: cur === v ? c.totalBg : c.bg, fg: cur === v ? '#FFFFFF' : c.ink, pick: () => this.setting(key, v) }));
    const swipeNames = { plus: '+', minus: '−', times: '×', div: '÷' };
    const gestures = ['plus', 'minus', 'times', 'div'].map(id => ({
      name: swipeNames[id], up: st.swipe[id].up, down: st.swipe[id].down,
      setUp: ev => this.setSwipe(id, 'up', ev.target.value),
      setDown: ev => this.setSwipe(id, 'down', ev.target.value)
    }));
    const previewVal = this.fmt(this.fixed(1234567.8915));

    /* البحث */
    const hits = S.sheet === 'findAll' ? this.allHits(S.allQ) : [];
    const allHits = hits.map(h => ({ doc: h.d.name, n: h.i + 1, text: h.text, open: () => this.go(h.d.id, h.r.id) }));

    /* الدليل */
    const tutorial = [
      { t: 'اكتب كملاحظة', d: 'اكتب في كل سطر وصفًا وعملية. تظهر النتيجة فورًا في العمود الأيسر دون زر "=".' },
      { t: 'استخدم نتائج الأسطر', d: 'اضغط رقم سطر سابق على اليمين لإدراجه في العملية الحالية، فتحصل على مثل $8 − $7.' },
      { t: 'تعديل جزء من العملية', d: 'اضغط داخل العملية لوضع المؤشر، أو ظلّل جزءًا منها، ثم استخدم الأزرار: الرقم أو العلامة الجديدة تحلّ محل المظلّل، وزر المسح ⌫ يحذف عند المؤشر. وإذا ضغطت علامة جديدة بعد علامة مباشرة فإنها تستبدلها.' },
      { t: 'الإجمالي الفرعي', d: 'زر «فرعي» يجمع الأسطر التي فوقه حتى الإجمالي الفرعي السابق. يمكنك أيضًا ربط السحب على أزرار العمليات به من الإعدادات.' },
      { t: 'عرض عمود النتائج', d: 'اسحب المقبض الأزرق بين الأسطر والنتائج لتوسيع العمود أو تضييقه.' },
      { t: 'الصق قائمة كاملة', d: 'الصق قائمة من واتساب أو نصًا منسوخًا من CalcMoM في حقل الوصف، فيتحول كل سطر إلى صف مستقل.' },
      { t: 'الحفظ', d: 'اضغط «حفظ» لإعطاء الحسبة اسمًا وحفظها. وعند فتح صفحة جديدة أو ملف آخر يسألك التطبيق: حفظ، أو عدم الحفظ، أو حفظ كنسخة تبقى معها النسخة القديمة كما هي. الحسابات العابرة التي لا تحتاجها اختر لها «عدم الحفظ».' },
      { t: 'قوالب جاهزة', d: 'من القائمة اختر «قوالب جاهزة» (ميزانية، قرض، سفر، فاتورة) واملأ الأرقام فقط، وتُحسب باقي النتائج تلقائيًا.' },
      { t: 'نسخة احتياطية', d: 'بياناتك محفوظة على هذا الهاتف فقط. من القائمة اختر «نسخة احتياطية» لإرسال ملف نسخة إلى Google Drive أو واتساب أو بريدك، ثم استعده في أي وقت أو على هاتف آخر.' },
      { t: 'مشاركة الحسبة', d: 'زر المشاركة أعلى الشاشة يرسل الحسبة كنص أو صورة أو ملف PDF، وكلها بعنوان الحسبة.' },
      { t: 'القائمة', d: 'اضغط الخطوط الثلاثة أعلى اليمين للوصول إلى الملفات والبحث والتراجع والإعادة والتنسيق والطباعة والإعدادات.' }
    ];
    const help = [
      { t: 'العمليات', d: 'الجمع + والطرح − والضرب × والقسمة ÷ والأس ^ والأقواس ( ).' },
      { t: 'النسبة المئوية', d: '80 + 15% تضيف 15% إلى 80 فتصبح 92. أما 200 × 15% فتساوي 30.' },
      { t: 'مرجع سطر', d: '$3 تعني نتيجة السطر الثالث. تتحدّث الأرقام تلقائيًا عند إضافة سطر أو حذفه.' },
      { t: 'اسم سطر', d: 'يمكن استخدام وصف سطر سابق داخل عملية، مثل الإيجار × 10%.' },
      { t: 'الأرقام العربية', d: 'تُقبل الأرقام ٠١٢٣ والفاصلة ٫ عند اللصق أو الكتابة.' },
      { t: 'الإجمالي السفلي', d: 'لا يشمل أسطر الإجمالي الفرعي ولا الأسطر المكوّنة من مراجع فقط، حتى لا يتكرر المبلغ.' },
      { t: 'سطر فيه خطأ', d: 'تظهر علامة ؟ إذا كانت العملية ناقصة أو أشارت إلى سطر غير موجود.' }
    ];
    const tabs = [['tutorial', 'الدليل التعليمي'], ['help', 'المساعدة']].map(([v, label]) => ({ label, on: S.helpMode === v, bg: S.helpMode === v ? c.totalBg : c.surface, fg: S.helpMode === v ? '#FFFFFF' : c.ink, pick: () => this.setState({ helpMode: v }) }));

    /* حوار التسمية */
    const nameTrim = S.nameText.trim();
    const nameErr = this.nameError(nameTrim);
    const nameBad = !nameTrim || !!nameErr;

    const shareText = S.sheet === 'share' ? this.text() : '';
    const fm = findCountText(matches, S.findAt, S.findQ);
    function findCountText(m, at, q) { if (!q.trim()) return ''; return m.length ? (Math.min(at, m.length - 1) + 1) + ' / ' + m.length : 'لا نتائج'; }

    return {
      c, sz, rows, keys, mn, dShare, dUndo, dRedo, dShareO: dim(dShare), dUndoO: dim(dUndo), dRedoO: dim(dRedo), gestures, hasDrafts: draftDocs.length > 0, allHits, mgrItems, itemActions,
      docName: curDoc.name + (this.isDirty() ? ' •' : ''),
      docTitle: curDoc.name,
      printDate: new Date().toLocaleDateString('ar-u-nu-' + (st.digits === 'arabic' ? 'arab' : 'latn'), { year: 'numeric', month: 'long', day: 'numeric' }),
      drawer: S.drawer,
      drafts: draftDocs.map(d => item(d)),
      files: fileDocs.map(d => item(d)),
      noFiles: fileDocs.length === 0,
      draftsTitle: 'المسودات (' + draftDocs.length + ')',
      filesTitle: 'الملفات المحفوظة (' + fileDocs.length + ')',
      openDrawer: () => this.setState({ drawer: true }),
      closeDrawer: () => this.setState({ drawer: false }),
      save: () => this.save(),
      newPage: () => this.newDraft(),
      shareNow: () => { if (hasContent) this.setState({ sheet: 'share', shareMsg: '' }); else this.say('لا توجد عمليات لمشاركتها'); },

      findOpen: S.findOpen, findQ: S.findQ, findCount: fm,
      editFind: ev => { this.setState({ findQ: ev.target.value, findAt: 0 }); this.jumpFind(0, ev.target.value); },
      findNext: () => this.jumpFind(S.findAt + 1),
      findPrev: () => this.jumpFind(S.findAt - 1),
      findClose: () => this.setState({ findOpen: false, findQ: '' }),

      isShare: S.sheet === 'share', isSettings: S.sheet === 'settings', isManager: S.sheet === 'manager', isFindAll: S.sheet === 'findAll', isHelp: S.sheet === 'help', isTemplates: S.sheet === 'templates', isBackup: S.sheet === 'backup',
      closeSheet: () => this.setState({ sheet: null }),
      shareText, shareMsg: S.shareMsg,
      copyAll: () => this.copyAll(),
      shareTextBtn: () => this.shareText(),
      shareImageBtn: () => this.shareImage(),
      sharePdfBtn: () => this.sharePdf(),
      setText: el => { this.textEl = el; },

      themeOpts: seg(st.theme, [['light', 'فاتح'], ['dark', 'داكن']], 'theme'),
      sizeOpts: seg(st.size, [['S', 'صغير'], ['M', 'متوسط'], ['L', 'كبير']], 'size'),
      decOpts: seg(st.decimals, [['auto', 'تلقائي'], [0, '0'], [1, '1'], [2, '2'], [3, '3'], [4, '4'], [6, '6']], 'decimals'),
      roundOpts: seg(st.rounding, [['round', 'عادي'], ['floor', 'للأسفل'], ['ceil', 'للأعلى'], ['bank', 'مصرفي']], 'rounding'),
      digitOpts: seg(st.digits, [['latin', '1 2 3'], ['arabic', '١ ٢ ٣']], 'digits'),
      thousandsOn: st.thousands, thousandsBg: st.thousands ? c.totalBg : c.divider, thousandsAlign: st.thousands ? 'flex-end' : 'flex-start',
      toggleThousands: () => this.setting('thousands', !st.thousands),
      vibrateOn: st.vibrate, vibrateBg: st.vibrate ? c.totalBg : c.divider, vibrateAlign: st.vibrate ? 'flex-end' : 'flex-start',
      toggleVibrate: () => this.setting('vibrate', !st.vibrate),
      preview: previewVal,
      resetSettings: () => this.setState({ settings: this.initial().settings }),

      mgrQ: S.mgrQ, editMgr: ev => this.setState({ mgrQ: ev.target.value }),
      mgrEmpty: mgrItems.length === 0,
      sortOpts: [['new', 'الأحدث'], ['name', 'الاسم']].map(([v, label]) => ({ label, on: S.sort === v, bg: S.sort === v ? c.totalBg : c.surface, fg: S.sort === v ? '#FFFFFF' : c.ink, pick: () => this.setState({ sort: v }) })),

      allQ: S.allQ, editAll: ev => this.setState({ allQ: ev.target.value }),
      allInfo: !S.allQ.trim() ? 'اكتب كلمة للبحث في أوصاف كل الملفات وعملياتها' : hits.length ? hits.length + ' نتيجة' : 'لا توجد نتائج',

      helpTitle: S.helpMode === 'tutorial' ? 'الدليل التعليمي' : 'المساعدة',
      helpTabs: tabs, helpItems: S.helpMode === 'tutorial' ? tutorial : help,

      itemOpen: !!itemDoc, itemName: itemDoc ? itemDoc.name : '',
      closeItem: () => this.setState({ item: null, confirmDel: false }),

      nameOpen: !!S.nameFor, nameText: S.nameText, nameErr, nameBad, nameOpacity: nameBad ? '0.45' : '1',
      nameTitle: S.nameFor && S.nameFor.mode === 'rename' ? 'إعادة تسمية الملف' : 'حفظ الملف',
      editName: ev => this.setState({ nameText: ev.target.value }),
      nameKey: ev => { if (ev.key === 'Enter') this.commitName(); },
      nameOk: () => this.commitName(),
      nameCancel: () => this.setState({ nameFor: null, nameText: '' }),

      tplItems: this.templates().map(t => ({ name: t.name, desc: t.desc, lines: this.linesText(t.rows.length), start: () => this.fromTemplate(t) })),
      bmsg: S.bmsg || '',
      lastBackup: st.lastBackup ? 'آخر نسخة احتياطية: ' + this.rel(st.lastBackup) : 'لم تحفظ نسخة احتياطية بعد',
      sendBackup: () => this.sendBackup(),
      downloadBackup: () => this.downloadBackup(),
      restoreFile: ev => this.restoreFile(ev),
      leaveOpen: !!S.leave,
      leaveScratch: !!curDoc.scratch,
      leaveTitle: curDoc.scratch ? 'حفظ هذه الحسبة؟' : 'حفظ التغييرات؟',
      leaveText: curDoc.scratch ? 'هذه الصفحة لم تُحفظ بعد. إذا لم تحفظها فستُحذف.' : 'أجريت تغييرات على «' + curDoc.name + '» لم تُحفظ بعد.',
      leaveSave: () => this.leaveChoice('save'),
      leaveDiscard: () => this.leaveChoice('discard'),
      leaveCopy: () => this.leaveChoice('copy'),
      leaveCancel: () => this.leaveChoice('cancel'),
      total: this.fmt(this.total(res, S.rows, curDoc.totRow)),
      barText: S.msg || this.totalLabel(S.rows, curDoc.totRow),
      setSheet: el => { this.sheet = el; },
      setLabel: el => { this.labelEl = el; },
      setExpr: el => { this.exprEl = el; },
      resultW: S.resultW + 'px',
      handleLeft: (S.resultW - 11) + 'px',
      dragStart: ev => {
        this.dragging = true;
        try { ev.currentTarget.setPointerCapture(ev.pointerId); } catch (e) {}
      },
      dragMove: ev => {
        if (!this.dragging) return;
        const box = ev.currentTarget.parentElement;
        const rect = box.getBoundingClientRect();
        this.setWidth((ev.clientX - rect.left) / (rect.width / box.offsetWidth || 1));
      },
      dragEnd: () => { this.dragging = false; },
      dragKey: ev => {
        if (ev.key === 'ArrowLeft') this.setWidth(S.resultW - 10);
        if (ev.key === 'ArrowRight') this.setWidth(S.resultW + 10);
      }
    };
  }
}

/* ======================================================================
   واجهة التطبيق: تعرض حالة Component كاملةً وتربط الأحداث
   ====================================================================== */
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const svg = (d, w, sw) => '<svg width="' + (w || 22) + '" height="' + (w || 22) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (sw || 1.8) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"></path></svg>';
const ICON = {
  menu: 'M4 6h16M4 12h16M4 18h16', plus: 'M12 5v14M5 12h14', save: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6',
  share: 'M12 15V3M7 8l5-5 5 5M5 13v8h14v-8', back: 'M9 5l7 7-7 7', up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6', close: 'M6 6l12 12M18 6L6 18',
  more: 'M12 5v.01M12 12v.01M12 19v.01', enter: 'M20 5v7H5M10 7l-5 5 5 5', units: 'M4 8h15l-4-4M20 16H5l4 4',
  install: 'M12 3v12M7 10l5 5 5-5M5 20h14',
  newFile: 'M12 5v14M5 12h14', findAll: 'M3 6h6l2 2h8v4M3 6v13h9M16 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18.5 18.5L21 21',
  findCur: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5L20 20', manager: 'M4 5h6l2 2h8v12H4z',
  shortcut: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1',
  undo: 'M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11', redo: 'M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13',
  format: 'M4 6h16M10 12h10M4 18h16', print: 'M7 9V3h10v6M7 17H4v-6h16v6h-3M7 14h10v7H7z',
  settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 4v6M8 14v6',
  tutorial: 'M5 4h14v12H9l-4 4zM10 8.5a2 2 0 1 1 2.5 1.9c-.4.2-.5.5-.5.9M12 13.5v.1',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.8 9.5a2.3 2.3 0 1 1 3.3 2c-.7.4-1.1.8-1.1 1.6M12 16.5v.1',
  tpl: 'M5 4h14v16H5zM9 4v16M13 9h3M13 13h3',
  backup: 'M7 18a4 4 0 0 1-.6-7.95A6 6 0 0 1 18 9.5 4.5 4.5 0 0 1 17.5 18zM12 17v-6M9.5 13.5L12 11l2.5 2.5'
};

class App extends Component {
  constructor(root) {
    super();
    this.root = root;
    this.reg = [];
    this.cv = { group: 0, from: 0, amount: '100' };
    this.bind();
  }

  schedule() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.render(); });
  }

  persistSoon() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.persist(), 500);
  }

  fake(e, el) {
    return { target: el, currentTarget: el, clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId, key: e.key, preventDefault() { if (e.preventDefault) e.preventDefault(); }, stopPropagation() {} };
  }

  bind() {
    const root = this.root;
    const call = (attr, e, extra) => {
      const el = e.target.closest ? e.target.closest('[' + attr + ']') : null;
      if (this.rendering || !el || !root.contains(el)) return null;
      const fn = this.reg[Number(el.getAttribute(attr))];
      if (fn) fn(this.fake(e, el));
      return el;
    };
    root.addEventListener('click', e => call('data-click', e));
    root.addEventListener('change', e => call('data-change', e));
    root.addEventListener('keydown', e => call('data-keydown', e));
    root.addEventListener('keyup', e => call('data-keyup', e));
    root.addEventListener('select', e => call('data-select', e), true);
    root.addEventListener('focusout', e => call('data-blur', e));
    root.addEventListener('pointerdown', e => call('data-pd', e));
    root.addEventListener('pointerup', e => { call('data-pu', e); });
    root.addEventListener('pointercancel', e => call('data-pc', e));
    root.addEventListener('pointermove', e => {
      const el = e.target.closest ? e.target.closest('[data-pm]') : null;
      if (!el) return;
      this.silent = true;
      try { this.reg[Number(el.getAttribute('data-pm'))](this.fake(e, el)); } finally { this.silent = false; }
      root.style.setProperty('--rw', this.state.resultW + 'px');
      this.persistSoon();
    });
    root.addEventListener('input', e => {
      const t = e.target;
      if (t.hasAttribute && t.hasAttribute('data-rinput')) {
        const fn = this.reg[Number(t.getAttribute('data-rinput'))];
        if (/[\r\n]/.test(t.value)) { fn(this.fake(e, t)); return; }
        this.silent = true;
        try { fn(this.fake(e, t)); } finally { this.silent = false; }
        this.refreshResults();
        this.persistSoon();
      } else if (t.hasAttribute && t.hasAttribute('data-ninput')) {
        this.state.nameText = t.value;
        this.updateName();
      } else if (t.hasAttribute && t.hasAttribute('data-input') && !e.isComposing) {
        this.reg[Number(t.getAttribute('data-input'))](this.fake(e, t));
      }
    });
    root.addEventListener('compositionend', e => {
      const t = e.target;
      if (t.hasAttribute && t.hasAttribute('data-input')) this.reg[Number(t.getAttribute('data-input'))](this.fake(e, t));
    });
    document.addEventListener('selectionchange', () => {
      const a = document.activeElement;
      if (a && a.dataset && a.dataset.ref === 'expr') {
        const id = Number((a.dataset.fk || '').split('-')[1]);
        this.noteSel(id, a);
      }
    });
    window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); this.installEv = e; this.schedule(); });
    window.addEventListener('appinstalled', () => { this.installEv = null; this.schedule(); });
    this.watchKeyboard();
  }

  /* لوحة مفاتيح النظام: أثناء الكتابة نخفي لوحة الأرقام حتى لا ترتفع وتزاحم الأسطر */
  sysTyping(el) {
    if (!el || !el.tagName || !this.root.contains(el)) return false;
    if (el.tagName === 'TEXTAREA') return !el.readOnly && !el.classList.contains('ex');
    if (el.tagName === 'INPUT') return !el.readOnly && el.type !== 'file';
    return false;
  }

  syncKeyboard() {
    const app = this.root;
    const vv = window.visualViewport;
    const kb = vv ? Math.max(0, Math.round(window.innerHeight - vv.height)) : 0;
    if (!this.sysTyping(document.activeElement) && kb < 60) {
      app.classList.remove('kbsys');
      app.style.removeProperty('--kb');
      return;
    }
    app.classList.add('kbsys');
    if (kb > 40) app.style.setProperty('--kb', kb + 'px');
    else app.style.removeProperty('--kb');
    this.revealFocus();
  }

  revealFocus() {
    const el = document.activeElement;
    if (!el || !this.root.contains(el)) return;
    const box = el.closest('.sheetbox') || el.closest('[data-scroll]');
    if (!box) return;
    const nudge = target => {
      const tr = target.getBoundingClientRect(), br = box.getBoundingClientRect();
      if (tr.bottom > br.bottom - 6) box.scrollTop += Math.ceil(tr.bottom - br.bottom + 6);
      else if (tr.top < br.top + 6) box.scrollTop -= Math.ceil(br.top - tr.top + 6);
    };
    const row = el.closest('.row');
    if (row && row.getBoundingClientRect().height <= box.getBoundingClientRect().height - 12) nudge(row);
    else nudge(el);
  }

  watchKeyboard() {
    const sync = () => this.syncKeyboard();
    const soon = () => { sync(); clearTimeout(this.kbTimer); this.kbTimer = setTimeout(sync, 140); setTimeout(sync, 380); };
    document.addEventListener('focusin', soon);
    document.addEventListener('focusout', () => { clearTimeout(this.kbTimer); this.kbTimer = setTimeout(sync, 80); });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', sync);
      window.visualViewport.addEventListener('scroll', sync);
    }
    window.addEventListener('orientationchange', () => setTimeout(sync, 250));
    sync();
  }

  updateName() {
    const name = this.state.nameText.trim(), err = this.nameError(name), bad = !name || !!err;
    const e = this.root.querySelector('[data-ref="nameErr"]'), b = this.root.querySelector('[data-ref="nameOk"]');
    if (e) e.textContent = err;
    if (b) { b.disabled = bad; b.style.opacity = bad ? '.45' : '1'; }
  }

  refreshResults() {
    const res = this.evaluate();
    this.state.rows.forEach((r, i) => {
      const el = this.root.querySelector('[data-rid="' + r.id + '"]');
      if (el) el.textContent = res[i].bad ? '؟' : this.fmt(res[i].value);
    });
    const t = this.root.querySelector('[data-ref="total"]');
    if (t) t.textContent = this.fmt(this.total(res, this.state.rows, this.curDoc().totRow));
  }

  /* وحدات التحويل */
  convertView() {
    const linear = (name, f) => ({ name, toBase: v => v * f, fromBase: v => v / f });
    const groups = [
      { name: 'الطول', units: [linear('متر', 1), linear('كيلومتر', 1000), linear('سنتيمتر', 0.01), linear('قدم', 0.3048), linear('بوصة', 0.0254)] },
      { name: 'الوزن', units: [linear('كيلوغرام', 1), linear('غرام', 0.001), linear('طن', 1000), linear('رطل', 0.45359237), linear('أونصة', 0.028349523125)] },
      { name: 'الحرارة', units: [
        { name: 'مئوية', toBase: v => v, fromBase: v => v },
        { name: 'فهرنهايت', toBase: v => (v - 32) * 5 / 9, fromBase: v => v * 9 / 5 + 32 },
        { name: 'كلفن', toBase: v => v - 273.15, fromBase: v => v + 273.15 }
      ] }
    ];
    const { group, from, amount } = this.cv;
    const list = groups[group].units;
    const clean = amount.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/٫/g, '.').replace(/[٬,]/g, '').trim();
    const n = clean === '' ? NaN : Number(clean);
    const base = list[from].toBase(n);
    return {
      fromName: list[from].name,
      tabs: groups.map((g, i) => ({ name: g.name, on: i === group, pick: () => { this.cv.group = i; this.cv.from = 0; this.schedule(); } })),
      units: list.map((u, i) => ({
        name: u.name, on: i === from,
        value: isFinite(n) ? u.fromBase(base).toLocaleString('en-US', { maximumFractionDigits: 4 }) : '—',
        pick: () => { this.cv.from = i; this.schedule(); }
      }))
    };
  }

  render() {
    const root = this.root, S = this.state;
    const ae = document.activeElement;
    let fk = null, fs = 0, fe = 0;
    if (ae && root.contains(ae) && ae.dataset && ae.dataset.fk) { fk = ae.dataset.fk; fs = ae.selectionStart; fe = ae.selectionEnd; }
    const scrolls = {};
    root.querySelectorAll('[data-scroll]').forEach(el => { scrolls[el.dataset.scroll] = el.scrollTop; });
    this.reg = [];
    const v = this.renderVals();
    const c = v.c;
    root.style.cssText = '--bg:' + c.bg + ';--surface:' + c.surface + ';--ink:' + c.ink + ';--muted:' + c.muted + ';--line:' + c.line + ';--divider:' + c.divider + ';--accent:' + c.accent + ';--activeBg:' + c.activeBg + ';--totalBg:' + c.totalBg + ';--key:' + c.key + ';--op:' + c.op + ';--util:' + c.util + ';--scrim:' + c.scrim + ';--danger:' + c.danger + ';--rw:' + S.resultW + 'px';
    document.documentElement.style.background = c.bg;
    document.body.style.background = c.bg;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', c.totalBg);
    this.rendering = true;
    try { root.innerHTML = this.template(v); } finally { this.rendering = false; }
    root.querySelectorAll('[data-scroll]').forEach(el => { if (scrolls[el.dataset.scroll] != null) el.scrollTop = scrolls[el.dataset.scroll]; });
    const q = r => root.querySelector('[data-ref="' + r + '"]');
    this.sheet = q('sheet'); this.activeEl = q('active'); this.labelEl = q('label'); this.exprEl = q('expr'); this.textEl = q('text');
    if (fk && !this.wantFocus) {
      const el = root.querySelector('[data-fk="' + fk + '"]');
      if (el) { el.focus({ preventScroll: true }); try { el.setSelectionRange(fs, fe); } catch (e) {} }
    }
    this.componentDidUpdate();
  }

  template(v) {
    const S = this.state, c = v.c, sz = v.sz;
    const H = fn => this.reg.push(fn) - 1;
    const ib = (label, icon, fn, flat) => '<button type="button" class="ib' + (flat ? ' flat' : '') + '" aria-label="' + esc(label) + '" data-click="' + H(fn) + '">' + svg(ICON[icon], icon === 'menu' ? 26 : 22, icon === 'menu' ? 2 : 1.8) + '</button>';
    const head = (title) => '<div class="phead"><button type="button" class="ib" aria-label="رجوع" data-click="' + H(v.closeSheet) + '">' + svg(ICON.back, 22, 2) + '</button><h1>' + esc(title) + '</h1></div>';
    const seg = list => list.map(o => '<button type="button" class="seg" aria-pressed="' + o.on + '" data-click="' + H(o.pick) + '" style="background:' + o.bg + ';color:' + o.fg + '">' + esc(o.label) + '</button>').join('');
    const sw = (label, on, bg, fn) => '<button type="button" class="sw" role="switch" aria-checked="' + on + '" data-click="' + H(fn) + '"><span>' + esc(label) + '</span><span class="track" style="background:' + bg + ';justify-content:' + (on ? 'flex-end' : 'flex-start') + '"><span class="knob"></span></span></button>';
    const kebab = fn => '<button type="button" class="ib flat kebab" aria-label="خيارات الملف" data-click="' + H(fn) + '">' + svg(ICON.more, 22, 3) + '</button>';
    let out = '';

    out += '<div class="printhead"><div class="pt">' + esc(v.docTitle) + '</div><div class="pd">' + esc(v.printDate) + ' · CalcMoM</div></div>';
    /* الشريط العلوي */
    out += '<div class="topbar noprint">' + ib('القائمة', 'menu', v.openDrawer, true)
      + '<div class="ttl"><div class="logo" dir="ltr">Calc<span>MoM</span></div><div class="docname">' + esc(v.docName) + '</div></div>'
      + ib('صفحة جديدة', 'plus', v.newPage) + ib('حفظ', 'save', v.save) + ib('مشاركة', 'share', v.shareNow) + '</div>';

    /* البحث في الملف */
    if (v.findOpen) {
      out += '<div class="findbar noprint"><input class="fi" data-fk="find" data-input="' + H(v.editFind) + '" aria-label="بحث في الملف الحالي" placeholder="ابحث في هذا الملف" value="' + esc(v.findQ) + '">'
        + '<span class="fc" role="status">' + esc(v.findCount) + '</span>'
        + '<button type="button" class="ib flat" aria-label="النتيجة السابقة" data-click="' + H(v.findPrev) + '">' + svg(ICON.up, 20, 2) + '</button>'
        + '<button type="button" class="ib flat" aria-label="النتيجة التالية" data-click="' + H(v.findNext) + '">' + svg(ICON.down, 20, 2) + '</button>'
        + '<button type="button" class="ib flat" aria-label="إغلاق البحث" data-click="' + H(v.findClose) + '">' + svg(ICON.close, 20, 2) + '</button></div>';
    }

    /* الأسطر */
    const rows = v.rows.map(row => {
      const on = row.id === S.active;
      let mid;
      if (row.editing) {
        mid = '<div class="fields"><textarea class="f" rows="1" wrap="off" data-ref="label" data-fk="label-' + row.id + '" data-rinput="' + H(row.editLabel) + '" aria-label="وصف السطر" placeholder="وصف" style="height:' + sz.labH + ';line-height:' + sz.labH + ';font-size:' + sz.lab + ';color:var(--muted)">' + esc(row.label) + '</textarea>'
          + '<textarea class="f ex" rows="1" wrap="off" dir="ltr" inputmode="none" data-ref="expr" data-fk="expr-' + row.id + '" data-rinput="' + H(row.editExpr) + '" data-select="' + H(row.noteSel) + '" data-keyup="' + H(row.noteSel) + '" data-click="' + H(row.noteSel) + '" data-pu="' + H(row.noteSel) + '" data-blur="' + H(row.noteSel) + '" aria-label="العملية الحسابية" placeholder="اكتب عملية" style="height:' + sz.exH + ';line-height:' + sz.exH + ';font-size:' + sz.ex + '">' + esc(row.expr) + '</textarea></div>';
      } else if (row.isSub) {
        mid = '<button type="button" class="subbtn" data-click="' + H(row.focus) + '">إجمالي فرعي</button>';
      } else {
        mid = '<button type="button" class="idle" aria-label="' + esc(row.openAria) + '" data-click="' + H(row.focus) + '">'
          + (row.hasLabel ? '<span class="il" style="font-size:' + row.labelSize + ';line-height:' + row.labelLine + ';color:' + row.labelColor + '">' + esc(row.label) + '</span>' : '')
          + (row.hasExpr ? '<span class="ie" dir="ltr" style="font-size:' + sz.ex + ';line-height:' + sz.exLine + '">' + esc(row.expr) + '</span>' : '') + '</button>';
      }
      return '<div class="row"' + (on ? ' data-ref="active"' : '') + ' style="min-height:' + row.minH + ';background:' + row.bg + '">'
        + '<button type="button" class="num" aria-label="' + esc(row.numAria) + '" data-click="' + H(row.ref) + '" style="background:' + row.numBg + ';color:' + row.numFg + '">' + row.n + '</button>' + mid
        + '<div class="res" dir="ltr" style="font-size:' + sz.res + ';line-height:' + sz.resLine + '"><span data-rid="' + row.id + '" style="text-decoration:' + row.deco + '">' + esc(row.result) + '</span></div></div>';
    }).join('');
    out += '<div class="sheetwrap"><div class="sheetbox" data-ref="sheet" data-scroll="sheet">' + rows + '</div>'
      + '<button type="button" class="handle noprint" aria-label="اسحب لتغيير عرض عمود النتائج" data-pd="' + H(v.dragStart) + '" data-pm="' + H(v.dragMove) + '" data-pu="' + H(v.dragEnd) + '" data-pc="' + H(v.dragEnd) + '" data-keydown="' + H(v.dragKey) + '"><span></span></button></div>';

    out += '<div class="totalbar"><div class="msg" role="status">' + esc(v.barText) + '</div><div class="tot" dir="ltr" data-ref="total">' + esc(v.total) + '</div></div>';

    /* لوحة الأزرار */
    out += '<div class="keypad noprint" dir="ltr">' + v.keys.map(k => '<button type="button" class="key" aria-label="' + esc(k.aria) + '" data-click="' + H(k.press) + '" data-pd="' + H(k.down) + '" data-pu="' + H(k.up) + '" style="background:' + k.bg + ';color:' + k.fg + ';font-size:' + k.size + ';touch-action:' + k.touch + '">' + (k.isEnter ? svg(ICON.enter, 26, 2.4) : esc(k.t)) + '</button>').join('') + '</div>';

    /* القائمة الجانبية */
    if (v.drawer) {
      const mi = (key, label, icon, dis) => '<button type="button" class="mi"' + (dis ? ' disabled' : '') + ' data-click="' + H(v.mn[key]) + '" style="opacity:' + (dis ? '.4' : '1') + '">' + svg(ICON[icon]) + '<span>' + esc(label) + '</span></button>';
      const docRow = d => '<div class="doc" style="background:' + d.bg + '"><button type="button" class="docb" data-click="' + H(d.open) + '"><div class="dn">' + esc(d.name) + '</div><div class="di">' + esc(d.info) + '</div></button>' + kebab(d.more) + '</div>';
      out += '<div class="overlay row-flex noprint"><div class="drawer"><div class="dhead"><svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"></rect><path d="M8 7h8M8.5 11h.01M12 11h.01M15.5 11h.01M8.5 14.5h.01M12 14.5h.01M15.5 14.5h.01M8.5 18h.01M12 18h.01M15.5 18h.01"></path></svg><div><div class="dlogo" dir="ltr">CalcMoM</div><div class="dsub">' + esc(v.docName) + '</div></div></div>'
        + '<div class="dlist" data-scroll="drawer">'
        + mi('settings', 'الإعدادات', 'settings') + mi('newFile', 'ملف جديد', 'newFile') + mi('templates', 'قوالب جاهزة', 'tpl') + mi('save', 'حفظ', 'save') + mi('manager', 'مدير الملفات', 'manager') + mi('backup', 'نسخة احتياطية', 'backup')
        + mi('share', 'مشاركة', 'share', v.dShare) + mi('findCur', 'بحث في الملف الحالي', 'findCur') + mi('findAll', 'بحث في الملفات', 'findAll') + mi('undo', 'تراجع', 'undo', v.dUndo) + mi('redo', 'إعادة', 'redo', v.dRedo) + mi('format', 'تنسيق العمليات', 'format') + mi('print', 'طباعة', 'print')
        + '<button type="button" class="mi" data-click="' + H(() => this.setState({ drawer: false, sheet: 'convert' })) + '">' + svg(ICON.units) + '<span>محوّل الوحدات</span></button>'
        + mi('shortcut', 'إنشاء اختصار للملف', 'shortcut') + mi('tutorial', 'الدليل التعليمي', 'tutorial') + mi('help', 'المساعدة', 'help')
        + (this.installEv ? '<button type="button" class="mi" data-click="' + H(() => { const ev = this.installEv; this.installEv = null; this.setState({ drawer: false }); ev.prompt(); }) + '">' + svg(ICON.install) + '<span>تثبيت التطبيق على هاتفك</span></button>' : '')
        + (v.hasDrafts ? '<div class="dsec">' + esc(v.draftsTitle) + '</div>' + v.drafts.map(docRow).join('') : '')
        + '<div class="dsec">' + esc(v.filesTitle) + '</div>' + (v.noFiles ? '<div class="dempty">لا توجد ملفات محفوظة بعد. اضغط حفظ لإعطاء الصفحة اسمًا.</div>' : '') + v.files.map(docRow).join('') + '<div style="height:24px"></div></div></div>'
        + '<button type="button" class="closer" aria-label="إغلاق القائمة" data-click="' + H(v.closeDrawer) + '"></button></div>';
    }

    /* المشاركة */
    if (v.isShare) {
      out += '<div class="overlay bottom noprint"><div class="sheet"><div class="sheethead"><div class="sh">نسخ ومشاركة العمليات</div><button type="button" class="btn-util" data-click="' + H(v.closeSheet) + '">إغلاق</button></div>'
        + '<textarea class="sharetext" readonly data-ref="text" aria-label="نص العمليات">' + esc(v.shareText) + '</textarea><div class="smsg" role="status">' + esc(v.shareMsg) + '</div>'
        + '<button type="button" class="btn-main wide" data-click="' + H(v.copyAll) + '">نسخ الكل</button><div class="cs">مشاركة الحسبة بعنوان «' + esc(v.docTitle) + '»</div>'
        + '<div class="grid3"><button type="button" class="btn-op" data-click="' + H(v.shareTextBtn) + '">نص</button><button type="button" class="btn-op" data-click="' + H(v.shareImageBtn) + '">صورة</button><button type="button" class="btn-op" data-click="' + H(v.sharePdfBtn) + '">PDF</button></div></div></div>';
    }

    if (v.isTemplates) {
      out += '<div class="overlay panel noprint">' + head('قوالب جاهزة') + '<div class="pbody" data-scroll="tpl"><div class="cs pad">اختر قالبًا واملأ الأرقام فقط، وتُحسب باقي النتائج تلقائيًا.</div>'
        + v.tplItems.map(t => '<button type="button" class="tplc" data-click="' + H(t.start) + '"><span class="dn big">' + esc(t.name) + '</span><span class="di">' + esc(t.desc) + ' · ' + esc(t.lines) + '</span></button>').join('') + '</div></div>';
    }

    if (v.isBackup) {
      out += '<div class="overlay panel noprint">' + head('نسخة احتياطية') + '<div class="pbody" data-scroll="bk"><div class="card"><div class="ct">احمِ حساباتك</div><div class="hd2">كل ملفاتك محفوظة على هذا الهاتف فقط. إذا ضاع الهاتف أو حُذف التطبيق تضيع معها. احتفظ بنسخة في مكان آمن مثل Google Drive أو رسائل واتساب لنفسك أو بريدك.</div><div class="cs" role="status">' + esc(v.lastBackup) + '</div></div>'
        + '<div class="card"><button type="button" class="btn-main wide" data-click="' + H(v.sendBackup) + '">إرسال نسخة احتياطية</button><div class="cs">يفتح قائمة المشاركة لاختيار Drive أو واتساب أو البريد.</div>'
        + '<button type="button" class="btn-op wide" data-click="' + H(v.downloadBackup) + '">تنزيل ملف النسخة</button></div>'
        + '<div class="card"><label class="btn-op wide filebtn">استعادة من ملف نسخة<input type="file" accept=".json,application/json" class="hidefile" data-change="' + H(v.restoreFile) + '"></label><div class="cs">تُضاف الملفات من النسخة إلى ملفاتك الحالية ولا يُستبدل أي ملف موجود.</div></div>'
        + '<div class="smsg" role="status">' + esc(v.bmsg) + '</div></div></div>';
    }

    /* الإعدادات */
    if (v.isSettings) {
      const opts = [['none', 'بدون'], ['sub', 'إجمالي فرعي'], ['enter', 'سطر جديد'], ['del', 'حذف السطر'], ['clear', 'مسح العملية'], ['undo', 'تراجع'], ['redo', 'إعادة']];
      const sel = (val, fn, label) => '<label class="gl"><span>' + label + '</span><select class="sel" data-change="' + H(fn) + '">' + opts.map(o => '<option value="' + o[0] + '"' + (val === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></label>';
      out += '<div class="overlay panel noprint">' + head('الإعدادات') + '<div class="pbody" data-scroll="settings">'
        + '<div class="card"><div class="ct">المظهر</div><div class="segs">' + seg(v.themeOpts) + '</div><div class="ct sp">حجم الخط في الأسطر</div><div class="segs">' + seg(v.sizeOpts) + '</div></div>'
        + '<div class="card"><div class="ct">الأرقام</div><div class="cs">أقصى عدد للخانات العشرية</div><div class="segs">' + seg(v.decOpts) + '</div><div class="cs">طريقة التقريب (عند تحديد عدد الخانات)</div><div class="segs">' + seg(v.roundOpts) + '</div><div class="cs">شكل الأرقام</div><div class="segs">' + seg(v.digitOpts) + '</div>'
        + sw('فاصل الآلاف', v.thousandsOn, v.thousandsBg, v.toggleThousands) + '<div class="preview" dir="ltr">1234567.8915 → <b>' + esc(v.preview) + '</b></div></div>'
        + '<div class="card">' + sw('اهتزاز عند ضغط الأزرار', v.vibrateOn, v.vibrateBg, v.toggleVibrate) + '</div>'
        + '<div class="card"><div class="ct">السحب على أزرار العمليات</div><div class="cs">اختر لكل زر ما يحدث عند الضغط عليه والسحب للأعلى أو للأسفل. الافتراضي بدون إجراء.</div>'
        + v.gestures.map(g => '<div class="gcard"><div class="gname" dir="ltr">' + esc(g.name) + '</div>' + sel(g.up, g.setUp, 'للأعلى ↑') + sel(g.down, g.setDown, 'للأسفل ↓') + '</div>').join('') + '</div>'
        + '<button type="button" class="btn-util wide" data-click="' + H(v.resetSettings) + '">إعادة الإعدادات الافتراضية</button></div></div>';
    }

    /* مدير الملفات */
    if (v.isManager) {
      out += '<div class="overlay panel noprint">' + head('مدير الملفات') + '<div class="phead2"><input class="fi big" data-fk="mgrq" data-input="' + H(v.editMgr) + '" aria-label="بحث بالاسم" placeholder="ابحث باسم الملف" value="' + esc(v.mgrQ) + '"><div class="segs">' + seg(v.sortOpts) + '</div></div>'
        + '<div class="pbody" data-scroll="mgr">' + v.mgrItems.map(d => '<div class="mcard"><button type="button" class="docb" data-click="' + H(d.open) + '"><div class="mtop"><span class="dn big">' + esc(d.name) + '</span><span class="mt" dir="ltr">' + esc(d.total) + '</span></div><div class="di">' + esc(d.kindLabel) + ' · ' + esc(d.info) + '</div></button>' + kebab(d.more) + '</div>').join('')
        + (v.mgrEmpty ? '<div class="empty">لا يوجد ملف بهذا الاسم.</div>' : '') + '</div></div>';
    }

    /* البحث في كل الملفات */
    if (v.isFindAll) {
      out += '<div class="overlay panel noprint"><div class="phead"><button type="button" class="ib" aria-label="رجوع" data-click="' + H(v.closeSheet) + '">' + svg(ICON.back, 22, 2) + '</button><input class="fi big grow" data-fk="allq" data-input="' + H(v.editAll) + '" aria-label="ابحث في كل الملفات" placeholder="ابحث في كل الملفات" value="' + esc(v.allQ) + '"></div>'
        + '<div class="ainfo" role="status">' + esc(v.allInfo) + '</div><div class="pbody" data-scroll="fa">' + v.allHits.map(h => '<button type="button" class="hit" data-click="' + H(h.open) + '"><div class="hd">' + esc(h.doc) + ' · سطر ' + h.n + '</div><div class="ht">' + esc(h.text) + '</div></button>').join('') + '</div></div>';
    }

    /* الدليل والمساعدة */
    if (v.isHelp) {
      out += '<div class="overlay panel noprint">' + head(v.helpTitle) + '<div class="phead2"><div class="segs">' + seg(v.helpTabs) + '</div></div><div class="pbody" data-scroll="help">'
        + v.helpItems.map(h => '<div class="hcard"><div class="ht2">' + esc(h.t) + '</div><div class="hd2">' + esc(h.d) + '</div></div>').join('') + '</div></div>';
    }

    /* محوّل الوحدات */
    if (S.sheet === 'convert') {
      const cv = this.convertView();
      out += '<div class="overlay panel noprint">' + head('محوّل الوحدات') + '<div class="phead2"><div class="segs">' + cv.tabs.map(t => '<button type="button" class="seg" aria-pressed="' + t.on + '" data-click="' + H(t.pick) + '" style="background:' + (t.on ? c.totalBg : c.surface) + ';color:' + (t.on ? '#fff' : c.ink) + '">' + esc(t.name) + '</button>').join('') + '</div></div>'
        + '<div class="pbody" data-scroll="cv"><div class="card"><div class="cs">القيمة بوحدة: ' + esc(cv.fromName) + '</div><input class="amount" dir="ltr" inputmode="decimal" data-fk="cvamount" data-input="' + H(ev => { this.cv.amount = ev.target.value; this.schedule(); }) + '" aria-label="القيمة المراد تحويلها" value="' + esc(this.cv.amount) + '"></div>'
        + '<div class="cs pad">اضغط على وحدة لتجعلها وحدة الإدخال</div>'
        + cv.units.map(u => '<button type="button" class="unit" aria-pressed="' + u.on + '" data-click="' + H(u.pick) + '" style="border-color:' + (u.on ? c.accent : c.surface) + '"><span>' + esc(u.name) + '</span><span class="uv" dir="ltr">' + esc(u.value) + '</span></button>').join('') + '</div></div>';
    }

    /* خيارات ملف */
    if (v.itemOpen) {
      out += '<div class="overlay bottom noprint"><div class="sheet slim"><div class="itemname">' + esc(v.itemName) + '</div>'
        + v.itemActions.map(a => '<button type="button" class="act" data-click="' + H(a.run) + '" style="color:' + a.fg + ';font-weight:' + a.weight + '">' + esc(a.label) + '</button>').join('')
        + '<button type="button" class="btn-util wide" data-click="' + H(v.closeItem) + '">إلغاء</button></div></div>';
    }

    if (v.leaveOpen) {
      out += '<div class="overlay center noprint lv"><div class="dialog" role="dialog" aria-label="' + esc(v.leaveTitle) + '"><div class="sh">' + esc(v.leaveTitle) + '</div><div class="cs nm">' + esc(v.leaveText) + '</div>'
        + '<button type="button" class="btn-main" data-click="' + H(v.leaveSave) + '">' + (v.leaveScratch ? 'حفظ كمسودة' : 'حفظ') + '</button>'
        + (v.leaveScratch ? '' : '<button type="button" class="btn-op" data-click="' + H(v.leaveCopy) + '">حفظ كنسخة</button>')
        + '<button type="button" class="btn-util" data-click="' + H(v.leaveDiscard) + '">عدم الحفظ</button>'
        + '<button type="button" class="btn-flat" data-click="' + H(v.leaveCancel) + '">إلغاء</button></div></div>';
    }

    /* تسمية الملف */
    if (v.nameOpen) {
      out += '<div class="overlay center noprint"><div class="dialog" role="dialog" aria-label="' + esc(v.nameTitle) + '"><div class="sh">' + esc(v.nameTitle) + '</div>'
        + '<input class="namein" data-fk="name" data-ninput="1" data-keydown="' + H(v.nameKey) + '" aria-label="اسم الملف" placeholder="اسم الملف" value="' + esc(v.nameText) + '"><div class="nerr" role="status" data-ref="nameErr">' + esc(v.nameErr) + '</div>'
        + '<div class="grid2"><button type="button" class="btn-util" data-click="' + H(v.nameCancel) + '">إلغاء</button><button type="button" class="btn-main" data-ref="nameOk"' + (v.nameBad ? ' disabled' : '') + ' data-click="' + H(v.nameOk) + '" style="opacity:' + v.nameOpacity + '">حفظ</button></div></div></div>';
    }
    return out;
  }
}

/* تشغيل التطبيق */
(function () {
  const app = new App(document.getElementById('app'));
  app.componentDidMount();
  app.render();
  window.calcmom = app;
  try {
    const q = new URLSearchParams(location.search).get('action');
    if (q) {
      history.replaceState(null, '', location.pathname);
      if (q === 'new') app.newDraft();
      else if (q === 'templates') app.setState({ sheet: 'templates' });
    }
  } catch (e) {}
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
  }
})();

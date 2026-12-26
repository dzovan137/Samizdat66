// Runs script/Code.gs on this computer with in-memory stand-ins for Google's services.
import vm from 'node:vm';
import fs from 'node:fs';
import crypto from 'node:crypto';

export function load() {
  const state = { mails: [], now: null, failMail: false, triggers: [], sheets: new Map(), props: new Map(), dialogs: [] };
  const store = v => (typeof v === 'string' && v.startsWith("'") ? v.slice(1) : v ?? '');
  const sheet = name => {
    let g = [];
    const cell = (r, c, v) => { while (g.length < r) g.push([]); g[r - 1][c - 1] = store(v); };
    return {
      grid: () => g, getName: () => name, getLastRow: () => g.length, setFrozenRows() {}, clear() { g = []; },
      appendRow(v) { g.push(v.map(store)); }, deleteRow(r) { g.splice(r - 1, 1); },
      getDataRange: () => ({ getValues: () => { const w = Math.max(1, ...g.map(r => r.length)); return g.length ? g.map(r => Array.from({ length: w }, (_, i) => r[i] ?? '')) : [['']]; } }),
      getRange: (r, c, nr = 1, nc = 1) => ({
        setFontWeight() {}, setValue: v => cell(r, c, v),
        setValues(vs) { if (vs.length !== nr || vs.some(x => x.length !== nc)) throw new Error('size'); vs.forEach((row, i) => row.forEach((v, j) => cell(r + i, c + j, v))); }
      })
    };
  };
  const ss = {
    setSpreadsheetTimeZone() {}, toast() {}, getSheetByName: n => state.sheets.get(n) ?? null,
    insertSheet: n => { const s = sheet(n); state.sheets.set(n, s); return s; }
  };
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...a) { a.length ? super(...a) : super(FakeDate.now()); }
    static now() { return state.now ? state.now.getTime() : RealDate.now(); }
  }
  const parts = (d, tz) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(p => [p.type, p.value]));
  const signed = buf => [...buf].map(b => (b > 127 ? b - 256 : b));
  const ctx = {
    Date: FakeDate, console: { error: m => state.errors?.push(m), log() {} },
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, flush() {}, getUi: () => ({ showModalDialog: h => state.dialogs.push(h.html) }) },
    HtmlService: { createHtmlOutput: html => ({ html, setWidth() { return this; }, setHeight() { return this; } }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => state.props.get(k) ?? null, setProperty: (k, v) => state.props.set(k, v) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'admin@example.com' }) },
    ScriptApp: {
      getProjectTriggers: () => state.triggers.map(f => ({ getHandlerFunction: () => f })), deleteTrigger: t => { state.triggers = state.triggers.filter(f => f !== t.getHandlerFunction()); },
      newTrigger: f => { const t = { timeBased: () => t, everyDays: () => t, atHour: () => t, inTimezone: () => t, create: () => state.triggers.push(f) }; return t; }
    },
    MailApp: { sendEmail: m => { if (state.failMail) throw new Error('quota'); state.mails.push(m); } },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: text => ({ text, setMimeType() { return this; } }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' }, getUuid: () => crypto.randomUUID(),
      computeDigest: (a, s) => signed(crypto.createHash(a).update(s).digest()),
      computeHmacSha256Signature: (s, k) => signed(crypto.createHmac('sha256', k).update(s).digest()),
      base64EncodeWebSafe: b => Buffer.from(b.map(x => x & 255)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      newBlob: (data, type, name) => ({ data, type, name }),
      formatDate: (d, tz, f) => { const p = parts(d, tz); return f === 'yyyy-MM-dd' ? `${p.year}-${p.month}-${p.day}` : `${p.year}${p.month}${p.day}T${p.hour}${p.minute}${p.second}Z`; },
      parseDate: (s, tz) => { const guess = new RealDate(s.replace(' ', 'T') + ':00Z'); return new FakeDate(guess.getTime() - (Number(parts(guess, tz).hour) - 12) * 3600000); }
    }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../script/Code.gs', import.meta.url), 'utf8'), ctx);
  const post = (action, data = {}) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ action, ...data }) } }).text);
  return { gs: ctx, state, post };
}

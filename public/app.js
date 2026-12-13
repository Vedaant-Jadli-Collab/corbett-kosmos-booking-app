// Corbett Kosmos Capsule House – team booking app (v2).
// Runs on Firebase: phone-OTP login (Authentication), live data (Firestore),
// menus and photos (Storage). Server-side protection lives in firestore.rules
// and storage.rules.
import { firebaseConfig, APP } from './firebase-config.js';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.10.0/firebase-app.js';
import { getAuth, connectAuthEmulator, RecaptchaVerifier, signInWithPhoneNumber, onAuthStateChanged, signOut }
  from 'https://www.gstatic.com/firebasejs/12.10.0/firebase-auth.js';
import { getFirestore, connectFirestoreEmulator, doc, collection, query, where, onSnapshot, getDoc, setDoc, updateDoc, deleteDoc,
  runTransaction, writeBatch, Timestamp, serverTimestamp, deleteField }
  from 'https://www.gstatic.com/firebasejs/12.10.0/firebase-firestore.js';
import { getStorage, connectStorageEmulator, ref as sref, uploadBytesResumable, getDownloadURL, deleteObject }
  from 'https://www.gstatic.com/firebasejs/12.10.0/firebase-storage.js';

// ── Helpers ────────────────────────────────────────────────────
const $ = s => document.querySelector(s), app = $('#app'), sheet = $('#sheet'), panel = $('#panel'), toastEl = $('#toast');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = n => '₹' + Math.round(+n || 0).toLocaleString('en-IN');
const num = n => Math.round(+n || 0).toLocaleString('en-IN');
const PLANS = [['EP', 'Room only'], ['CP', 'Room + breakfast'], ['MAP', 'Room + breakfast + 1 meal'], ['AP', 'Room + breakfast + 2 meals']];
const PL = Object.fromEntries(PLANS);
const STL = { hold: 'On hold', paid: 'Deposit paid · to verify', confirmed: 'Confirmed', cancelled: 'Cancelled', expired: 'Hold expired' };
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
const addD = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const nightsOf = (a, b) => { const r = []; for (let d = a; d < b && r.length < 62; d = addD(d, 1)) r.push(d); return r; };
const ms = t => t && typeof t.toMillis === 'function' ? t.toMillis() : typeof t === 'number' ? t : (Date.parse(t) || 0);
const fdx = s => { try { return parse(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); } catch { return String(s); } }, fd = s => esc(fdx(s));
const ftx = t => { try { return new Date(ms(t)).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }); } catch { return ''; } }, ft = t => esc(ftx(t));
const mlabel = m => parse(m + '-01').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const today = () => iso(new Date());
const ym = s => String(s).slice(0, 7);
const digits = s => String(s || '').replace(/\D/g, '').slice(-10);
const idOf = m => APP.countryCode + digits(m);
const shiftMonth = (m, n) => { const [y, mo] = m.split('-').map(Number); return iso(new Date(y, mo - 1 + n, 1)).slice(0, 7); };

// ── Firebase ───────────────────────────────────────────────────
const configured = !String(firebaseConfig.apiKey || '').startsWith('PASTE');
const hasBucket = configured && firebaseConfig.storageBucket && !String(firebaseConfig.storageBucket).startsWith('PASTE');
const EMU = new URLSearchParams(location.search).has('emu') && ['localhost', '127.0.0.1'].includes(location.hostname);
let auth = null, db = null, storage = null;
if (configured) {
  const fb = initializeApp(firebaseConfig);
  auth = getAuth(fb); db = getFirestore(fb); auth.languageCode = 'en';
  if (hasBucket) storage = getStorage(fb);
  if (EMU) { connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true }); connectFirestoreEmulator(db, '127.0.0.1', 8080); if (storage) connectStorageEmulator(storage, '127.0.0.1', 9199); }
}

// ── State & settings ───────────────────────────────────────────
const S = { phase: configured ? 'boot' : 'noconfig', user: null, me: null, cfg: null, users: {}, bk: {}, nights: {}, tariff: {}, media: {}, got: {},
  view: 'cal', month: today().slice(0, 7), filter: 'paid', payM: today().slice(0, 7), otp: null, otpPhone: '', err: '',
  busy: false, unsubs: [], nUnsub: null, waText: '', installEvt: null, cfgSeeded: false,
  setTab: 'rates', tUnit: null, tMonth: today().slice(0, 7), tSel: new Set(), uploading: '' };
const DEF_MEALS = { CP: 400, MAP: 900, AP: 1400 };
const defCfg = () => ({ units: [{ id: 'shunya', name: 'Shunya', active: true }, { id: 'ananta', name: 'Ananta', active: true }],
  prices: { shunya: { weekday: 2500, weekend: 3200 }, ananta: { weekday: 2500, weekend: 3200 } },
  meals: { ...DEF_MEALS }, weekendDays: [5, 6], depositPct: 30, holdHours: 2, commissionPct: 10, mealCommissionPct: 5, alerts: {} });
// Accepts settings saved by the first version (one price per meal plan) and converts them.
function normCfg(raw) {
  const c = structuredClone(raw && Array.isArray(raw.units) ? raw : defCfg());
  c.prices = c.prices || {};
  const first = (c.units[0] && c.prices[c.units[0].id]) || {};
  if (!c.meals) {
    const ep = +first.EP || 0;
    c.meals = first.CP != null ? { CP: Math.max(0, (+first.CP || 0) - ep), MAP: Math.max(0, (+first.MAP || 0) - ep), AP: Math.max(0, (+first.AP || 0) - ep) } : { ...DEF_MEALS };
  }
  c.units.forEach(u => { const p = c.prices[u.id] = { ...(c.prices[u.id] || {}) }; if (p.weekday == null) p.weekday = +p.EP || 2500; if (p.weekend == null) p.weekend = p.weekday; });
  if (!Array.isArray(c.weekendDays)) c.weekendDays = [5, 6];
  if (c.mealCommissionPct == null) c.mealCommissionPct = 5;
  if (c.commissionPct == null) c.commissionPct = 10;
  c.alerts = c.alerts || {};
  return c;
}
const cfg = () => S.cfg || normCfg(null);
const units = all => cfg().units.filter(u => all || u.active !== false);
const uname = id => (cfg().units.find(u => u.id === id) || { name: id }).name;
const glyph = id => id === 'shunya' ? '○' : id === 'ananta' ? '∞' : String(uname(id)).slice(0, 1).toUpperCase();
const mname = id => (S.users[id] || {}).name || id;
const isAdmin = () => !!S.me && S.me.role === 'admin';
const st = b => b.status === 'hold' && ms(b.holdUntil) <= Date.now() ? 'expired' : b.status;
const blocks = b => ['hold', 'paid', 'confirmed'].includes(st(b));
const nightFree = n => !n || n.status === 'cancelled' || (n.status === 'hold' && ms(n.holdUntil) <= Date.now());
const occ = (u, d) => { const n = S.nights[`${u}_${d}`]; return nightFree(n) ? null : n; };
const alertOn = k => ((cfg().alerts || {})[k]) !== false;

// Prices: room rate per night (date overrides → weekend → weekday) plus meal add-on per night.
const isWeekend = d => cfg().weekendDays.includes(parse(d).getDay());
const override = (u, d) => { const o = ((S.tariff[u] || {}).dates || {})[d]; return o && +o.p > 0 ? o : null; };
const roomRate = (u, d) => { const o = override(u, d); if (o) return +o.p; const p = cfg().prices[u] || {}; return isWeekend(d) ? +p.weekend || 0 : +p.weekday || 0; };
const mealRate = p => p === 'EP' ? 0 : +(cfg().meals || {})[p] || 0;
function quote(u, p, ns) { const rooms = ns.map(d => roomRate(u, d)), roomTotal = rooms.reduce((a, b) => a + b, 0), meal = mealRate(p), mealTotal = meal * ns.length; return { rooms, roomTotal, meal, mealTotal, total: roomTotal + mealTotal }; }

// Team share: separate % on room and on meals.
const pctVal = v => v != null && v !== '' && !Number.isNaN(+v);
const pctR = m => { const u = S.users[m] || {}; return pctVal(u.roomPct) ? +u.roomPct : pctVal(u.commissionPct) ? +u.commissionPct : +cfg().commissionPct || 0; };
const pctM = m => { const u = S.users[m] || {}; return pctVal(u.mealPct) ? +u.mealPct : +cfg().mealCommissionPct || 0; };
const roomPart = b => b.roomTotal != null ? +b.roomTotal : +b.total || 0;
const mealPart = b => b.mealTotal != null ? +b.mealTotal : 0;
// The share % is locked onto a booking when it is confirmed, so later changes don't rewrite past payouts.
const bR = b => pctVal(b.roomPct) ? +b.roomPct : pctR(b.memberId), bM = b => pctVal(b.mealPct) ? +b.mealPct : pctM(b.memberId);
const shareOf = b => roomPart(b) * bR(b) / 100 + mealPart(b) * bM(b) / 100;
const lockPct = b => ({ roomPct: pctR(b.memberId), mealPct: pctM(b.memberId) });
const pctTxt = m => `Room ${pctR(m)}% · Meals ${pctM(m)}%`;

function toast(m, keep) { toastEl.textContent = m; toastEl.hidden = false; clearTimeout(toast.t); if (!keep) toast.t = setTimeout(() => toastEl.hidden = true, 4500); }
function open(h) { panel.innerHTML = h; sheet.hidden = false; const f = panel.querySelector('input:not([type=radio]):not([type=checkbox]),select'); if (f) f.focus(); else panel.querySelector('button,a')?.focus(); }
function close() { sheet.hidden = true; panel.innerHTML = ''; }
function dbErr(e) {
  const c = e && e.code || '';
  toast(c === 'permission-denied' || c === 'storage/unauthorized' ? 'Not allowed. Your access may have changed. Log out and in again.'
    : c === 'unavailable' ? 'No connection. Check your internet and try again.'
    : c.startsWith('storage/') ? 'Upload failed. Check that Storage is set up (see the update guide) and try again.'
    : 'Couldn’t save. Please try again.');
  console.error(e);
}
async function save(fn, msg) { if (S.busy) return false; S.busy = true; try { await fn(); if (msg) toast(msg); return true; } catch (e) { if (e && e.message === 'taken') toast('Sorry, another member just took one of those nights.'); else if (e && e.message === 'expired') toast('This hold has expired. Please book again.'); else dbErr(e); return false; } finally { S.busy = false; } }

// ── WhatsApp ───────────────────────────────────────────────────
const waURL = (t, m) => 'https://wa.me/' + (m ? APP.countryCode.replace('+', '') + digits(m) : '') + '?text=' + encodeURIComponent(t);
const datesTxt = b => `${fdx(b.checkIn)} → ${fdx(b.checkOut)} (${+b.nights} night${b.nights > 1 ? 's' : ''})`;
const SIGN = `— ${APP.propertyName}`;
const MSG = {
  hold: b => `🟡 *On hold* – ${uname(b.unit)}\n${datesTxt(b)}\nBlocked until ${ftx(b.holdUntil)} while the deposit is collected. Please don't offer these dates.\n${SIGN}`,
  confirmed: b => `✅ *Confirmed* – ${uname(b.unit)}\n${datesTxt(b)}\nThese dates are booked and no longer available.\n${SIGN}`,
  cancelled: b => `🔓 *Free again* – ${uname(b.unit)}\n${datesTxt(b)}\nA booking was cancelled. These dates can be booked now.\n${SIGN}`,
  paid: b => `💳 *Deposit to verify* – ${uname(b.unit)}\n${datesTxt(b)}\n${S.me.name} recorded ${inr(b.deposit)} (${b.payMode || ''} ref ${b.payRef || ''}). Please verify in the app.\n${SIGN}`
};
function waSheet(title, text, who) {
  S.waText = text;
  const team = Object.values(S.users).filter(u => u.active !== false && u.id !== S.me.id && (who !== 'admins' || u.role === 'admin')).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  open(`<div class="sh"><h3>${esc(title)}</h3><button class="x" data-a="close" aria-label="Close">×</button></div>
  <p class="note" style="margin-top:0">Tap a button: WhatsApp opens with this message ready, then tap Send there.</p><pre class="wamsg">${esc(text)}</pre>
  ${who === 'admins' ? '' : `<a class="wa grp" href="${esc(waURL(text))}" target="_blank" rel="noopener" data-a="wa">Send to team WhatsApp group</a><h4 class="wah">Or send to each member</h4>`}
  <div class="walist">${team.map(u => `<a class="wa" href="${esc(waURL(text, u.mobile))}" target="_blank" rel="noopener" data-a="wa"><span>${esc(u.name)}<small>${esc(u.mobile)}</small></span><b>Send</b></a>`).join('') || '<p class="empty">No other team members yet.</p>'}</div>
  <div class="two" style="gap:10px"><button class="wide" data-a="copywa">Copy message</button><button class="wide" data-a="close">Done</button></div>`);
}
const alertFor = (k, b) => { if (alertOn(k) && b) waSheet({ hold: 'Alert team: dates on hold', confirmed: 'Alert team: booking confirmed', cancelled: 'Alert team: dates free again', paid: 'Tell the admin to verify' }[k], MSG[k](b), k === 'paid' ? 'admins' : ''); };
const rateAlert = lines => { if (lines.length && alertOn('price')) waSheet('Alert team: rate update', `💰 *Rate update*\n${lines.join('\n')}\nNew bookings use these rates from now.\n${SIGN}`); };
const dateList = ds => { const s = [...ds].sort(); return s.slice(0, 8).map(fdx).join(', ') + (s.length > 8 ? ` and ${s.length - 8} more` : ''); };

// ── Auth & live data ───────────────────────────────────────────
let verifier = null;
function getVerifier() { if (!verifier) verifier = new RecaptchaVerifier(auth, 'recap', { size: 'invisible' }); return verifier; }
function resetVerifier() { try { verifier && verifier.clear(); } catch {} verifier = null; $('#recap').innerHTML = ''; }
const authMsg = e => ({
  'auth/invalid-phone-number': 'That mobile number doesn’t look right.',
  'auth/too-many-requests': 'Too many attempts. Please wait a while and try again.',
  'auth/invalid-verification-code': 'That code is wrong. Check the SMS and try again.',
  'auth/code-expired': 'That code has expired. Send a new one.',
  'auth/billing-not-enabled': 'SMS login isn’t switched on yet. The admin must enable billing in Firebase (see setup guide).',
  'auth/quota-exceeded': 'Today’s SMS limit is reached. Try again later.',
  'auth/network-request-failed': 'No connection. Check your internet and try again.',
  'auth/captcha-check-failed': 'Security check failed. Reload the page and try again.'
}[e && e.code] || 'Something went wrong. Please try again.');

function stopAll() { S.unsubs.forEach(u => u()); S.unsubs = []; if (S.nUnsub) S.nUnsub(); S.nUnsub = null; S.got = {}; S.users = {}; S.bk = {}; S.nights = {}; S.tariff = {}; S.media = {}; S.cfg = null; }
const onErr = e => { if (e && e.code === 'permission-denied' && S.phase !== 'ready') { S.phase = 'denied'; render(); return; } S.err = 'Live updates stopped. Reload the app to reconnect.'; console.error(e); render(); };
const softErr = e => console.warn('Optional data unavailable', e); // tariff/media before rules are updated
function mark(k) { S.got[k] = 1; if (S.phase === 'loading' && S.got.c && S.got.u && S.got.b && S.got.n) S.phase = 'ready'; }

if (configured) onAuthStateChanged(auth, async u => {
  stopAll(); S.user = u; S.me = null; S.err = ''; S.view = 'cal'; S.setTab = 'rates'; S.tSel.clear();
  if (!u) { S.phase = 'login'; render(); return; }
  S.phase = 'boot'; render();
  try {
    const us = await getDoc(doc(db, 'users', u.phoneNumber));
    if (us.exists() && us.data().active !== false) { S.me = { ...us.data(), id: u.phoneNumber }; start(); return; }
    const cs = await getDoc(doc(db, 'config', 'main'));
    S.phase = cs.exists() ? 'denied' : 'setup'; render();
  } catch (e) { console.error(e); S.phase = 'denied'; render(); }
});

function start() {
  S.phase = 'loading'; render();
  S.unsubs.push(onSnapshot(doc(db, 'config', 'main'), s => {
    S.cfg = s.exists() ? normCfg(s.data()) : null; mark('c');
    if (!s.exists() && isAdmin() && !S.cfgSeeded) { S.cfgSeeded = true; setDoc(doc(db, 'config', 'main'), defCfg()).catch(dbErr); }
    paint();
  }, onErr));
  S.unsubs.push(onSnapshot(collection(db, 'users'), q => {
    const u = {}; q.docs.forEach(d => u[d.id] = { ...d.data(), id: d.id }); S.users = u;
    const m = u[S.me.id]; if (!m || m.active === false) { signOut(auth); return; }
    S.me = m; mark('u'); paint();
  }, onErr));
  const bq = isAdmin() ? collection(db, 'bookings') : query(collection(db, 'bookings'), where('memberId', '==', S.me.id));
  S.unsubs.push(onSnapshot(bq, q => { const b = {}; q.docs.forEach(d => b[d.id] = { ...d.data(), id: d.id }); S.bk = b; mark('b'); paint(); }, onErr));
  S.unsubs.push(onSnapshot(collection(db, 'tariff'), q => { const t = {}; q.docs.forEach(d => t[d.id] = d.data()); S.tariff = t; paint(); }, softErr));
  S.unsubs.push(onSnapshot(collection(db, 'media'), q => { const m = {}; q.docs.forEach(d => m[d.id] = { ...d.data(), id: d.id }); S.media = m; paint(); }, softErr));
  subNights();
}
function subNights() {
  if (S.nUnsub) S.nUnsub();
  const q = query(collection(db, 'nights'), where('date', '>=', S.month + '-01'), where('date', '<=', S.month + '-31'));
  S.nUnsub = onSnapshot(q, s => { const n = {}; s.docs.forEach(d => n[d.id] = d.data()); S.nights = n; mark('n'); paint(); }, onErr);
}
function paint() { const a = document.activeElement; if (a && app.contains(a) && a.matches('input,select,textarea')) return; if (S.phase === 'loading' || S.phase === 'ready') render(); }

// ── Screens ────────────────────────────────────────────────────
const POD = `<svg class="pods" viewBox="0 0 340 170" aria-hidden="true"><ellipse cx="170" cy="150" rx="160" ry="9" fill="#000" opacity=".28"/>${[[20, '0', 'Shunya'], [180, '∞', 'Ananta']].map(([x, g, n]) => `<g><rect x="${x}" y="22" width="140" height="120" rx="56" fill="#f3ede6"/><rect x="${x + 10}" y="30" width="120" height="44" rx="22" fill="#fff" opacity=".55"/><rect x="${x}" y="112" width="140" height="30" rx="14" fill="#d8cfc4"/><circle cx="${x + 70}" cy="78" r="28" fill="#2b1a3f" stroke="#d9472b" stroke-width="5"/><text x="${x + 70}" y="${g === '0' ? 88 : 89}" text-anchor="middle" font-family="Sora,sans-serif" font-size="${g === '0' ? 28 : 34}" font-weight="700" fill="#fff">${g}</text><text x="${x + 70}" y="134" text-anchor="middle" font-family="Inter,sans-serif" font-size="14" font-weight="600" fill="#2b1a3f">${n}</text></g>`).join('')}</svg>`;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent), standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const installHint = () => standalone ? '' : S.installEvt ? '<button class="install wide" data-a="install">Install the app on this phone</button>'
  : isIOS ? '<p class="note">Tip: in Safari tap Share → <b>Add to Home Screen</b> to install the app.</p>' : '';
const gate = (h, p, body) => `<div class="gate"><div class="box">${POD}<h1>${esc(h)}</h1><p>${p}</p>${body}</div></div>`;

function render() {
  const P = S.phase;
  if (P === 'noconfig') { app.innerHTML = gate(APP.propertyName, 'Almost there. Paste your Firebase settings into <b>firebase-config.js</b> (step 4 of the setup guide), then upload again.', ''); return; }
  if (P === 'boot' || P === 'loading') { app.innerHTML = `<div class="center"><p>${esc(S.err || 'Loading…')}</p></div>`; return; }
  if (P === 'login') {
    app.innerHTML = gate(APP.propertyName, 'Booking desk for Shunya and Ananta. Log in with your mobile number.', S.otp
      ? `<form data-f="code"><label for="oc">Enter the 6-digit code sent to ${esc(S.otpPhone)}</label><input id="oc" name="code" class="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required><button class="pri wide" type="submit">Verify and log in</button></form><button class="link" data-a="otpback">Change number or resend code</button>`
      : `<form data-f="phone"><label for="lm">Mobile number</label><input id="lm" name="mobile" inputmode="numeric" autocomplete="tel-national" required placeholder="10 digits"><button class="pri wide" type="submit">Send OTP</button></form><p class="note">Only numbers added by the admin can log in. You stay logged in on this phone.</p>${installHint()}`);
    return;
  }
  if (P === 'setup') {
    app.innerHTML = gate('First-time setup', `No admin exists yet. Make <b>${esc(S.user.phoneNumber)}</b> the admin of ${esc(APP.propertyName)}.`,
      `<form data-f="setup"><label for="sn">Your name</label><input id="sn" name="name" required autocomplete="name" maxlength="40"><button class="pri wide" type="submit">Make me the admin</button></form><button class="link" data-a="logout">Use a different number</button>`);
    return;
  }
  if (P === 'denied') {
    app.innerHTML = gate('Not on the team yet', `The number <b>${esc(S.user ? S.user.phoneNumber : '')}</b> hasn’t been added, or has been switched off. Ask the admin to add you, then log in again.`,
      `<button class="pri wide" data-a="logout">Log out</button>`);
    return;
  }
  const tabs = isAdmin() ? [['cal', 'Calendar'], ['all', 'Bookings'], ['pay', 'Payouts'], ['menu', 'Menu'], ['pics', 'Photos'], ['set', 'Settings']]
    : [['cal', 'Calendar'], ['mine', 'My bookings'], ['menu', 'Menu'], ['pics', 'Photos']];
  if (!tabs.some(t => t[0] === S.view)) S.view = 'cal';
  const body = { cal: calView, mine: mineView, all: allView, pay: payView, set: setView, menu: menuView, pics: picsView }[S.view]();
  app.innerHTML = `<header class="top"><div class="row"><div class="brand"><span class="g" style="background:#d9472b">○∞</span><div><h1>${esc(APP.shortName)}</h1><small>${esc(S.me.name)} · ${isAdmin() ? 'Admin' : 'Team member'}</small></div></div><div style="display:flex;gap:8px">${S.installEvt && !standalone ? '<button class="out" data-a="install">Install</button>' : ''}<button class="out" data-a="logout">Log out</button></div></div><nav>${tabs.map(([k, l]) => `<button data-a="tab" data-v="${k}" ${S.view === k ? 'aria-current="page"' : ''}>${l}</button>`).join('')}</nav></header>${S.err ? `<p class="demo">${esc(S.err)}</p>` : ''}${S.uploading ? `<p class="demo">${esc(S.uploading)}</p>` : ''}<main>${body}</main>`;
}

function calView() {
  const [y, m] = S.month.split('-').map(Number), first = new Date(y, m - 1, 1), lead = (first.getDay() + 6) % 7, days = new Date(y, m, 0).getDate(), t = today(), us = units();
  let cells = ''; for (let i = 0; i < lead; i++) cells += '<div></div>';
  for (let d = 1; d <= days; d++) {
    const ds = `${y}-${pad(m)}-${pad(d)}`;
    const bars = us.map(u => { const n = occ(u.id, ds), c = !n ? '' : n.status === 'hold' ? 'hold' : 'booked', mine = n && S.bk[n.bookingId] && S.bk[n.bookingId].memberId === S.me.id ? ' mine' : ''; return `<span class="bar ${c}${mine}">${esc(glyph(u.id))}<em> ${!n ? 'Free' : c === 'hold' ? 'Hold' : 'Booked'}</em></span>`; }).join('');
    cells += `<button class="day${ds < t ? ' past' : ''}${ds === t ? ' today' : ''}" data-a="day" data-d="${ds}" aria-label="${ds}"><span class="n">${d}</span>${bars}</button>`;
  }
  return `<div class="calhead"><h2>${esc(mlabel(S.month))}</h2><div class="mn"><button data-a="mon" data-n="-1" aria-label="Previous month">‹</button><button data-a="mon" data-n="0">Today</button><button data-a="mon" data-n="1" aria-label="Next month">›</button></div></div>
  <div class="legend">${us.map(u => `<span><b>${esc(glyph(u.id))}</b> ${esc(u.name)}</span>`).join('')}<span><i class="sw booked"></i>Booked</span><span><i class="sw hold"></i>On hold</span><span><i class="sw"></i>Free</span><span>• yours</span></div>
  <div class="cal">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(w => `<div class="wd">${w}</div>`).join('')}${cells}</div>
  <p class="note">Tap a date to see each capsule, tonight’s rate, and book it. Updates live as your team books.</p>`;
}
function dayView(ds) {
  const t = today();
  return `<div class="sh"><h3>${esc(parse(ds).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }))}</h3><button class="x" data-a="close" aria-label="Close">×</button></div>` + units().map(u => {
    const n = occ(u.id, ds), b = n && S.bk[n.bookingId], o = override(u.id, ds);
    const rate = `${inr(roomRate(u.id, ds))} room${o && o.l ? ' · ' + esc(o.l) : isWeekend(ds) ? ' · weekend' : ''}`;
    return `<div class="urow"><span class="g">${esc(glyph(u.id))}</span><div><b>${esc(u.name)}</b><small>${!n ? (ds < t ? 'Past date' : 'Available · ' + rate) : n.status === 'hold' ? 'On hold until ' + ft(n.holdUntil) : 'Booked'}${b ? ' · ' + esc(b.guestName) + (isAdmin() ? ' · by ' + esc(mname(b.memberId)) : '') : ''}</small></div>${!n && ds >= t ? `<button class="pri" data-a="book" data-u="${esc(u.id)}" data-d="${ds}">Book</button>` : ''}</div>`;
  }).join('');
}
function bookForm(u, d) {
  const c = cfg();
  return `<div class="sh"><h3>New booking</h3><button class="x" data-a="close" aria-label="Close">×</button></div>
  <form data-f="book" id="bf"><label for="bu">Capsule</label><select id="bu" name="unit">${units().map(x => `<option value="${esc(x.id)}" ${x.id === u ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
  <div class="two"><div><label for="bi">Check-in</label><input type="date" id="bi" name="in" value="${d}" min="${today()}" required></div><div><label for="bo">Check-out</label><input type="date" id="bo" name="out" value="${addD(d, 1)}" required></div></div>
  <fieldset><legend>Meal plan (per night, up to 2 guests)</legend>${PLANS.map(([k, l]) => `<label class="opt"><input type="radio" name="plan" value="${k}" ${k === 'EP' ? 'checked' : ''}><span>${l}</span><b>${k === 'EP' ? 'Room rate' : '+' + inr(mealRate(k))}</b></label>`).join('')}</fieldset>
  ${S.media && Object.values(S.media).some(m => m.kind === 'menu') ? '<p class="note" style="margin-top:4px">Guest asking about food? Send them the menu from the <b>Menu</b> tab.</p>' : ''}
  <div class="two"><div><label for="bg">Guest name</label><input id="bg" name="guest" required autocomplete="off" maxlength="80"></div><div><label for="bp">Guest mobile</label><input id="bp" name="phone" inputmode="tel" required maxlength="20"></div></div>
  <label for="bn">Guests</label><select id="bn" name="pax"><option>1</option><option selected>2</option></select>
  <div class="sum" id="bsum"></div><button class="pri wide" type="submit">Hold these dates</button>
  <p class="note">Dates are held for ${+c.holdHours || 2} hours. Collect the minimum deposit and record it to keep the booking.</p></form>`;
}
function bookCalc() {
  const f = $('#bf'); if (!f) return; const u = f.unit.value, p = (f.querySelector('[name=plan]:checked') || {}).value || 'EP';
  const ok = f.in.value && f.out.value && f.out.value > f.in.value, ns = ok ? nightsOf(f.in.value, f.out.value) : [];
  if (!ok) { $('#bsum').innerHTML = '<p class="warn">Check-out must be after check-in.</p>'; return; }
  const q = quote(u, p, ns), dep = Math.ceil(q.total * (+cfg().depositPct || 0) / 100), clash = ns.some(d => occ(u, d)), same = q.rooms.every(r => r === q.rooms[0]);
  const roomLines = same ? `<div><span>Room: ${ns.length} night${ns.length > 1 ? 's' : ''} × ${inr(q.rooms[0])}</span><b>${inr(q.roomTotal)}</b></div>`
    : ns.slice(0, 10).map((d, i) => `<div><span>Room ${WD[parse(d).getDay()]} ${fd(d)}${override(u, d)?.l ? ' · ' + esc(override(u, d).l) : ''}</span><b>${inr(q.rooms[i])}</b></div>`).join('') + (ns.length > 10 ? `<div><span>Room, other nights</span><b>${inr(q.rooms.slice(10).reduce((a, b) => a + b, 0))}</b></div>` : '');
  $('#bsum').innerHTML = `${roomLines}${q.meal ? `<div><span>Meals: ${ns.length} × ${inr(q.meal)}</span><b>${inr(q.mealTotal)}</b></div>` : ''}<div class="tot"><span>Total</span><b>${inr(q.total)}</b></div><div><span>Minimum deposit (${+cfg().depositPct || 0}%)</span><b>${inr(dep)}</b></div>${clash ? '<p class="warn">Some of these nights are already taken.</p>' : ''}`;
}
function card(b) {
  const s = st(b), own = b.memberId === S.me.id, a = [];
  if (s === 'hold' && (own || isAdmin())) a.push(`<button class="pri" data-a="pay" data-id="${esc(b.id)}">Record deposit</button>`);
  if (s === 'paid' && isAdmin()) a.push(`<button class="pri" data-a="verify" data-id="${esc(b.id)}">Verify &amp; confirm</button>`);
  if (isAdmin() && blocks(b)) a.push(`<button data-a="cancel" data-id="${esc(b.id)}">Cancel booking</button>`);
  return `<article class="bk"><div class="bkh"><span class="g">${esc(glyph(b.unit))}</span><div><b>${esc(b.guestName)}</b><small>${esc(uname(b.unit))} · ${fd(b.checkIn)} → ${fd(b.checkOut)} · ${+b.nights || 0} night${b.nights > 1 ? 's' : ''}</small></div><span class="badge ${esc(s)}">${esc(STL[s] || s)}</span></div>
  <div class="kv"><span>${esc(PL[b.plan] || b.plan)} · ${+b.pax || 1} guest${b.pax > 1 ? 's' : ''}</span><span>Total <b>${inr(b.total)}</b>${mealPart(b) ? ` (room ${inr(roomPart(b))} + meals ${inr(mealPart(b))})` : ''}</span><span>Deposit <b>${inr(b.deposit)}</b>${s === 'hold' ? ' (min ' + inr(b.minDeposit) + ')' : ''}</span>${s === 'hold' ? `<span>Hold ends <b>${ft(b.holdUntil)}</b></span>` : ''}${isAdmin() ? `<span>By <b>${esc(mname(b.memberId))}</b></span>` : ''}${s === 'confirmed' && (own || isAdmin()) ? `<span>${isAdmin() && !own ? 'Their' : 'Your'} share <b>${inr(shareOf(b))}</b></span>` : ''}<span>Guest ${esc(b.guestPhone)}</span>${b.payRef ? `<span>${esc(b.payMode || '')} ref ${esc(b.payRef)}</span>` : ''}${b.cancelReason ? `<span>Reason: ${esc(b.cancelReason)}</span>` : ''}</div>${a.length ? `<div class="acts">${a.join('')}</div>` : ''}</article>`;
}
function list(a, empty, desc) { a = [...a].sort((x, y) => (x.checkIn < y.checkIn ? -1 : x.checkIn > y.checkIn ? 1 : 0) * (desc ? -1 : 1)); return a.length ? `<div class="list">${a.map(card).join('')}</div>` : `<p class="empty">${empty}</p>`; }
function monthRows(bs) {
  const by = {}; bs.forEach(b => { const r = by[ym(b.checkIn)] ??= { n: 0, room: 0, meal: 0, pay: 0 }; r.n++; r.room += roomPart(b); r.meal += mealPart(b); r.pay += shareOf(b); });
  return Object.entries(by).sort((a, b) => a[0] < b[0] ? 1 : -1);
}
function mineView() {
  const mine = Object.values(S.bk).filter(b => b.memberId === S.me.id), cm = today().slice(0, 7), conf = mine.filter(b => st(b) === 'confirmed');
  const thisM = conf.filter(b => ym(b.checkIn) === cm), up = conf.filter(b => ym(b.checkIn) > cm), sum = a => a.reduce((x, b) => x + shareOf(b), 0), rows = monthRows(conf);
  return `<div class="stats"><div class="stat"><b>${conf.length}</b><span>Confirmed bookings to date</span></div><div class="stat"><b>${inr(sum(thisM))}</b><span>Your share this month</span></div><div class="stat"><b>${inr(sum(up))}</b><span>Upcoming months</span></div></div>
  <p class="note">Your share: ${esc(pctTxt(S.me.id))}. Earnings count in the month the guest checks in.</p>
  <h2 class="sec">My earnings by month</h2>${rows.length ? `<div class="scroll"><table class="tbl"><thead><tr><th>Month</th><th class="num">Bookings</th><th class="num hs">Room</th><th class="num hs">Meals</th><th class="num">Your share</th></tr></thead><tbody>${rows.map(([m, r]) => `<tr${m === cm ? ' class="cur"' : ''}><td>${esc(mlabel(m))}${m > cm ? ' <small>upcoming</small>' : m === cm ? ' <small>this month</small>' : ''}</td><td class="num">${r.n}</td><td class="num hs">${inr(r.room)}</td><td class="num hs">${inr(r.meal)}</td><td class="num"><b>${inr(r.pay)}</b></td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">No confirmed bookings yet.</p>'}
  <h2 class="sec">Needs your action</h2>${list(mine.filter(b => ['hold', 'paid'].includes(st(b))), 'Nothing pending. Tap a date on the calendar to book.')}
  <h2 class="sec">All my bookings</h2>${list(mine.filter(b => !['hold', 'paid'].includes(st(b))), 'No bookings yet.', true)}`;
}
function allView() {
  const all = Object.values(S.bk), G = { paid: ['To verify', b => st(b) === 'paid'], hold: ['On hold', b => st(b) === 'hold'], confirmed: ['Confirmed', b => st(b) === 'confirmed'], closed: ['Cancelled / expired', b => ['cancelled', 'expired'].includes(st(b))], all: ['All', () => true] };
  return `<div class="chips">${Object.entries(G).map(([k, [n, fn]]) => `<button data-a="filt" data-v="${k}" aria-pressed="${S.filter === k}">${n}<span>${all.filter(fn).length}</span></button>`).join('')}</div>${list(all.filter(G[S.filter][1]), 'Nothing here.', S.filter === 'closed' || S.filter === 'all')}`;
}
function payRows() {
  const by = {}; Object.values(S.bk).filter(b => st(b) === 'confirmed' && ym(b.checkIn) === S.payM).forEach(b => { const r = by[b.memberId] ??= { n: 0, ni: 0, room: 0, meal: 0, pay: 0 }; r.n++; r.ni += +b.nights || 0; r.room += roomPart(b); r.meal += mealPart(b); r.pay += shareOf(b); });
  return Object.entries(by).map(([id, r]) => ({ id, ...r })).sort((a, b) => b.pay - a.pay);
}
function payView() {
  const rows = payRows(), T = rows.reduce((a, r) => ({ n: a.n + r.n, room: a.room + r.room, meal: a.meal + r.meal, pay: a.pay + r.pay }), { n: 0, room: 0, meal: 0, pay: 0 });
  return `<div class="calhead"><h2>Team payouts</h2><div class="mn"><button data-a="paymon" data-n="-1" aria-label="Previous month">‹</button><input type="month" id="paym" value="${S.payM}" aria-label="Month"><button data-a="paymon" data-n="1" aria-label="Next month">›</button></div></div>
  <div class="stats"><div class="stat"><b>${T.n}</b><span>Confirmed bookings</span></div><div class="stat"><b>${inr(T.room + T.meal)}</b><span>Revenue (room ${inr(T.room)} + meals ${inr(T.meal)})</span></div><div class="stat"><b>${inr(T.pay)}</b><span>Total to pay team</span></div></div>
  ${rows.length ? `<div class="scroll"><table class="tbl"><thead><tr><th>Member</th><th class="num">Bookings</th><th class="num">Room</th><th class="num">Meals</th><th class="num">Payout</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(mname(r.id))}<small>${esc(pctTxt(r.id))}</small></td><td class="num">${r.n}</td><td class="num">${inr(r.room)}</td><td class="num">${inr(r.meal)}</td><td class="num"><b>${inr(r.pay)}</b></td></tr>`).join('')}</tbody><tfoot><tr><td>Total</td><td class="num">${T.n}</td><td class="num">${inr(T.room)}</td><td class="num">${inr(T.meal)}</td><td class="num">${inr(T.pay)}</td></tr></tfoot></table></div><button data-a="copy">Copy summary</button>` : '<p class="empty">No confirmed bookings with check-in in this month.</p>'}
  <p class="note">Counts confirmed bookings by check-in month, so future months show what's already booked. Cancelled and expired bookings are left out.</p>`;
}

// ── Menu & photos ──────────────────────────────────────────────
const mediaOf = k => Object.values(S.media).filter(m => m.kind === k && typeof m.url === 'string').sort((a, b) => (+a.order || ms(a.createdAt)) - (+b.order || ms(b.createdAt)));
const safeUrl = u => typeof u === 'string' && (u.startsWith('https://') || u.startsWith('blob:') || u.startsWith('http://127.0.0.1')) ? u : '#';
const noStore = () => hasBucket ? '' : '<p class="empty">Uploads aren’t set up yet. Follow “Set up Storage” in the update guide.</p>';
function menuView() {
  const items = mediaOf('menu');
  const up = isAdmin() ? `${noStore()}<form data-f="upmenu" class="ucard"><h3 class="sub" style="margin-top:0">Upload a menu</h3><label for="mt">Title</label><input id="mt" name="title" required maxlength="60" placeholder="e.g. Breakfast menu"><label for="mf">PDF or photo of the menu</label><input id="mf" name="file" type="file" accept="application/pdf,image/*" required><button class="pri wide" type="submit" ${hasBucket ? '' : 'disabled'}>Upload menu</button></form>` : '';
  return `<h2 class="sec" style="margin-top:0">Menus</h2><p class="note" style="margin-top:0">Open a menu or send it to a guest on WhatsApp while booking.</p>
  ${items.length ? `<div class="list">${items.map(m => `<article class="bk"><div class="bkh"><span class="g">${m.type === 'application/pdf' ? 'PDF' : 'IMG'}</span><div><b>${esc(m.title)}</b><small>${m.type === 'application/pdf' ? 'PDF' : 'Photo'} · ${(+m.size / 1048576).toFixed(1)} MB</small></div></div>
    ${m.type !== 'application/pdf' ? `<img class="mimg" src="${esc(safeUrl(m.url))}" alt="${esc(m.title)}" loading="lazy">` : ''}
    <div class="acts"><a class="btn" href="${esc(safeUrl(m.url))}" target="_blank" rel="noopener">Open</a><a class="btn wa-btn" href="${esc(waURL(`Here is the ${m.title} of ${APP.propertyName}:\n${m.url}`))}" target="_blank" rel="noopener">Send to guest on WhatsApp</a>${isAdmin() ? `<button data-a="delmedia" data-id="${esc(m.id)}">Delete</button>` : ''}</div></article>`).join('')}</div>`
    : `<p class="empty">${isAdmin() ? 'No menu yet. Upload your breakfast and meal menus below.' : 'No menu uploaded yet. Ask the admin.'}</p>`}${up}`;
}
function picsView() {
  const items = mediaOf('photo');
  const up = isAdmin() ? `${noStore()}<form data-f="uppics" class="ucard"><h3 class="sub" style="margin-top:0">Add photos</h3><label for="pf">Choose photos (you can pick several)</label><input id="pf" name="files" type="file" accept="image/*" multiple required><label for="pc">Caption (optional, used for all chosen photos)</label><input id="pc" name="caption" maxlength="80" placeholder="e.g. Shunya at sunrise"><button class="pri wide" type="submit" ${hasBucket ? '' : 'disabled'}>Upload photos</button><p class="note">Photos are resized to save data before uploading.</p></form>` : '';
  return `<h2 class="sec" style="margin-top:0">Property photos</h2><p class="note" style="margin-top:0">Tap a photo to open it or send it to a guest.</p>
  ${items.length ? `<div class="gallery">${items.map(m => `<button class="ph" data-a="photo" data-id="${esc(m.id)}" aria-label="${esc(m.title || 'Photo')}"><img src="${esc(safeUrl(m.url))}" alt="${esc(m.title || '')}" loading="lazy">${m.title ? `<span>${esc(m.title)}</span>` : ''}</button>`).join('')}</div>`
    : `<p class="empty">${isAdmin() ? 'No photos yet. Add some below.' : 'No photos uploaded yet. Ask the admin.'}</p>`}${up}`;
}
const photoSheet = m => `<div class="sh"><h3>${esc(m.title || 'Photo')}</h3><button class="x" data-a="close" aria-label="Close">×</button></div><img class="big" src="${esc(safeUrl(m.url))}" alt="${esc(m.title || '')}">
  <div class="acts"><a class="btn" href="${esc(safeUrl(m.url))}" target="_blank" rel="noopener">Open full size</a><a class="btn wa-btn" href="${esc(waURL(`${m.title ? m.title + ' – ' : ''}${APP.propertyName}\n${m.url}`))}" target="_blank" rel="noopener">Send on WhatsApp</a>${isAdmin() ? `<button data-a="delmedia" data-id="${esc(m.id)}">Delete</button>` : ''}</div>
  <p class="note">Tip: open full size, then use your phone’s share button to send the picture itself.</p>`;
async function compress(file) {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file;
  const bmp = await createImageBitmap(file).catch(() => null); if (!bmp) return file;
  const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)); if (s === 1 && file.size < 700e3) return file;
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise(r => c.toBlob(b => r(b || file), 'image/jpeg', 0.82));
}
async function uploadOne(kind, file, title, label) {
  if (file.size > 15 * 1048576) throw Object.assign(new Error('big'), { code: 'too-big' });
  const blob = await compress(file), type = blob.type || file.type, id = doc(collection(db, 'media')).id;
  const path = `media/${kind}/${id}.${type === 'application/pdf' ? 'pdf' : type === 'image/png' ? 'png' : 'jpg'}`, r = sref(storage, path);
  await new Promise((res, rej) => { const t = uploadBytesResumable(r, blob, { contentType: type }); t.on('state_changed', s => { S.uploading = `${label} ${Math.round(100 * s.bytesTransferred / (s.totalBytes || 1))}%`; render(); }, rej, res); });
  const url = await getDownloadURL(r);
  await setDoc(doc(db, 'media', id), { kind, title: title.slice(0, 80), path, url, type, size: blob.size, createdAt: serverTimestamp(), by: S.me.id });
}

// ── Settings ───────────────────────────────────────────────────
function setView() {
  const t = [['rates', 'Rates & tariff'], ['team', 'Team'], ['rules', 'Rules & alerts']];
  return `<div class="chips seg">${t.map(([k, l]) => `<button data-a="stab" data-v="${k}" aria-pressed="${S.setTab === k}">${l}</button>`).join('')}</div>${{ rates: ratesView, team: teamView, rules: rulesView }[S.setTab]()}`;
}
function ratesView() {
  const c = cfg();
  return `<h2 class="sec" style="margin-top:0">Standard room rates</h2><p class="note" style="margin-top:0">Per night for up to 2 guests, before meals. Use the tariff calendar below for holidays and special dates.</p>
  ${c.units.map(u => { const p = c.prices[u.id] || {}, i = esc(u.id); return `<div class="ucard"><div class="uh"><span class="g">${esc(glyph(u.id))}</span><input type="text" aria-label="Capsule name" id="n_${i}" value="${esc(u.name)}"><label class="tog"><input type="checkbox" id="a_${i}" ${u.active !== false ? 'checked' : ''}>Bookable</label></div><div class="two"><label>Weekday night (₹)<input type="number" min="0" step="50" inputmode="numeric" id="pw_${i}" value="${+p.weekday || 0}"></label><label>Weekend night (₹)<input type="number" min="0" step="50" inputmode="numeric" id="pe_${i}" value="${+p.weekend || 0}"></label></div></div>`; }).join('')}
  <h3 class="sub">Weekend nights</h3><p class="note" style="margin-top:0">Nights charged at the weekend rate (the night guests stay, e.g. Friday night).</p><div class="days7">${[1, 2, 3, 4, 5, 6, 0].map(d => `<label class="tog"><input type="checkbox" id="wk_${d}" ${c.weekendDays.includes(d) ? 'checked' : ''}>${WD[d]}</label>`).join('')}</div>
  <h3 class="sub">Meal add-ons per night</h3><p class="note" style="margin-top:0">Added to the room rate, for up to 2 guests. Members earn their meal share % on this part.</p>
  <div class="three">${PLANS.slice(1).map(([k, l]) => `<label>${{ CP: 'Breakfast', MAP: 'Breakfast + 1 meal', AP: 'Breakfast + 2 meals' }[k]} (₹)<input type="number" min="0" step="50" inputmode="numeric" id="ml_${k}" value="${+c.meals[k] || 0}"></label>`).join('')}</div>
  <button class="pri wide" data-a="savecfg">Save standard rates</button>
  ${tariffView()}`;
}
function tariffView() {
  const us = units(true); if (!us.find(x => x.id === S.tUnit)) S.tUnit = us[0] && us[0].id; const u = S.tUnit;
  const [y, m] = S.tMonth.split('-').map(Number), lead = (new Date(y, m - 1, 1).getDay() + 6) % 7, days = new Date(y, m, 0).getDate(), t = today();
  let cells = ''; for (let i = 0; i < lead; i++) cells += '<div></div>';
  for (let d = 1; d <= days; d++) {
    const ds = `${y}-${pad(m)}-${pad(d)}`, o = override(u, ds), cls = ['tday', isWeekend(ds) ? 'wk' : '', o ? 'ov' : '', S.tSel.has(ds) ? 'sel' : '', ds < t ? 'past' : ''].join(' ');
    cells += `<button class="${cls}" data-a="tday" data-d="${ds}" ${ds < t ? 'disabled' : ''} aria-pressed="${S.tSel.has(ds)}" aria-label="${ds} ${roomRate(u, ds)} rupees"><span class="n">${d}</span><span class="p">${num(roomRate(u, ds))}</span>${o && o.l ? `<span class="l">${esc(o.l)}</span>` : ''}</button>`;
  }
  const n = S.tSel.size, special = Object.entries((S.tariff[u] || {}).dates || {}).filter(([d, o]) => d >= t && +o.p > 0).sort();
  return `<h2 class="sec" id="tariff">Tariff calendar</h2><p class="note" style="margin-top:0">Tap the nights you want to price differently (holidays, long weekends, peak season), then set the price. Bookings already made keep their price.</p>
  <div class="chips">${us.map(x => `<button data-a="tunit" data-v="${esc(x.id)}" aria-pressed="${x.id === u}">${esc(glyph(x.id))} ${esc(x.name)}</button>`).join('')}</div>
  <div class="calhead"><h3>${esc(mlabel(S.tMonth))}</h3><div class="mn"><button data-a="tmon" data-n="-1" aria-label="Previous month">‹</button><button data-a="tmon" data-n="1" aria-label="Next month">›</button></div></div>
  <div class="legend"><span><i class="sw"></i>Weekday</span><span><i class="sw wkc"></i>Weekend</span><span><i class="sw ovc"></i>Special price</span><span><i class="sw selc"></i>Selected</span></div>
  <div class="cal">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(w => `<div class="wd">${w}</div>`).join('')}${cells}</div>
  <div class="selbar"><span>${n ? `<b>${n}</b> night${n > 1 ? 's' : ''} selected` : 'No nights selected'}</span><div class="acts" style="margin:0"><button class="pri" data-a="tset" ${n ? '' : 'disabled'}>Set price</button><button data-a="treset" ${n ? '' : 'disabled'}>Back to standard</button>${n ? '<button data-a="tclear">Clear</button>' : ''}</div></div>
  ${special.length ? `<h3 class="sub">Upcoming special prices · ${esc(uname(u))}</h3><div class="scroll"><table class="tbl"><tbody>${special.slice(0, 40).map(([d, o]) => `<tr><td>${WD[parse(d).getDay()]} ${fd(d)}</td><td>${esc(o.l || '')}</td><td class="num"><b>${inr(o.p)}</b></td></tr>`).join('')}</tbody></table></div>` : ''}`;
}
const tsetForm = () => { const others = units(true).filter(x => x.id !== S.tUnit); return `<div class="sh"><h3>Price for ${S.tSel.size} night${S.tSel.size > 1 ? 's' : ''}</h3><button class="x" data-a="close" aria-label="Close">×</button></div><p class="note" style="margin-top:0">${esc(uname(S.tUnit))}: ${esc(dateList(S.tSel))}</p><form data-f="tset"><label for="tp">Room price per night (₹)</label><input id="tp" name="price" type="number" min="1" step="1" inputmode="numeric" required><label for="tl">Label (optional)</label><input id="tl" name="label" maxlength="24" placeholder="e.g. Diwali, New Year"><div class="days7">${others.map(x => `<label class="tog"><input type="checkbox" name="also_${esc(x.id)}" checked>Also for ${esc(x.name)}</label>`).join('')}</div><button class="pri wide" type="submit">Save price</button></form>`; };
function teamView() {
  const team = Object.values(S.users).sort((a, b) => (a.role === b.role ? 0 : a.role === 'admin' ? -1 : 1) || String(a.name).localeCompare(String(b.name)));
  return `<h2 class="sec" style="margin-top:0">Team</h2><div class="list" style="gap:0">${team.map(u => `<div class="trow"><div><b>${esc(u.name)}</b><small>${esc(u.mobile)} · ${u.role === 'admin' ? 'Admin' : 'Member'} · ${esc(pctTxt(u.id))}${u.active === false ? ' · Switched off' : ''}</small></div><button data-a="edituser" data-id="${esc(u.id)}">Edit</button></div>`).join('')}</div>
  <h3 class="sub">Add a team member</h3><form data-f="adduser"><div class="two"><div><label for="an">Name</label><input id="an" name="name" required maxlength="40"></div><div><label for="am">Mobile number</label><input id="am" name="mobile" inputmode="numeric" required placeholder="10 digits"></div></div><div class="two"><div><label for="asr">Room share %</label><input id="asr" name="room" type="number" min="0" max="100" step="0.5" placeholder="Default ${+cfg().commissionPct || 0}"></div><div><label for="asm">Meal share %</label><input id="asm" name="meal" type="number" min="0" max="100" step="0.5" placeholder="Default ${+cfg().mealCommissionPct || 0}"></div></div><label for="ar">Role</label><select id="ar" name="role"><option value="member">Member</option><option value="admin">Admin</option></select><button class="pri wide" type="submit">Add member</button><p class="note">Leave a share blank to use the default from Rules. They log in with this mobile number and an SMS code.</p></form>`;
}
function rulesView() {
  const c = cfg();
  return `<h2 class="sec" style="margin-top:0">Booking rules</h2><div class="two"><label>Minimum deposit %<input type="number" id="r_dep" min="0" max="100" value="${+c.depositPct || 0}"></label><label>Hold time (hours)<input type="number" id="r_hold" min="1" max="48" value="${+c.holdHours || 2}"></label></div>
  <h3 class="sub">Default team share</h3><p class="note" style="margin-top:0">Used for members whose own share is left blank.</p><div class="two"><label>On room revenue %<input type="number" id="r_com" min="0" max="100" step="0.5" value="${+c.commissionPct || 0}"></label><label>On meal revenue %<input type="number" id="r_mcom" min="0" max="100" step="0.5" value="${+c.mealCommissionPct || 0}"></label></div>
  <h3 class="sub">WhatsApp alerts</h3><p class="note" style="margin-top:0">After each of these, the app offers a ready-made WhatsApp message for your team group or each member.</p><div class="alts">${[['hold', 'Dates put on hold'], ['confirmed', 'Booking confirmed'], ['cancelled', 'Booking cancelled'], ['price', 'Rates changed'], ['paid', 'Deposit recorded (to admins)']].map(([k, l]) => `<label class="tog"><input type="checkbox" id="w_${k}" ${alertOn(k) ? 'checked' : ''}>${l}</label>`).join('')}</div>
  <button class="pri wide" data-a="savecfg">Save rules &amp; alerts</button>
  <h2 class="sec">Add a capsule</h2><form data-f="addunit" class="inline"><input name="name" placeholder="New capsule name" required aria-label="New capsule name" maxlength="30"><button type="submit">Add capsule</button></form><p class="note">It starts with the same rates as ${esc(c.units[0] ? c.units[0].name : 'the first capsule')}; adjust them in Rates &amp; tariff.</p>`;
}
function collectCfg() {
  const c = structuredClone(cfg()), el = id => document.getElementById(id), n = (id, d) => el(id) ? Math.max(0, +el(id).value || 0) : d;
  c.units = c.units.map(u => ({ ...u, name: (el('n_' + u.id)?.value || '').trim().slice(0, 30) || u.name, active: el('a_' + u.id) ? el('a_' + u.id).checked : u.active !== false }));
  c.units.forEach(u => { const p = c.prices[u.id] || {}; c.prices[u.id] = { weekday: n('pw_' + u.id, +p.weekday || 0), weekend: n('pe_' + u.id, +p.weekend || 0) }; });
  if (el('wk_0')) c.weekendDays = [0, 1, 2, 3, 4, 5, 6].filter(d => el('wk_' + d).checked);
  PLANS.slice(1).forEach(([k]) => { c.meals[k] = n('ml_' + k, +c.meals[k] || 0); });
  c.depositPct = Math.min(100, n('r_dep', c.depositPct)); c.holdHours = Math.min(48, n('r_hold', c.holdHours)) || 2;
  c.commissionPct = Math.min(100, n('r_com', c.commissionPct)); c.mealCommissionPct = Math.min(100, n('r_mcom', c.mealCommissionPct));
  ['hold', 'confirmed', 'cancelled', 'price', 'paid'].forEach(k => { const i = el('w_' + k); if (i) c.alerts[k] = i.checked; });
  return c;
}
const userForm = u => { const self = u.id === S.me.id, v = x => pctVal(x) ? +x : ''; return `<div class="sh"><h3>Edit ${esc(u.name)}</h3><button class="x" data-a="close" aria-label="Close">×</button></div><form data-f="edituser" data-id="${esc(u.id)}"><p class="note" style="margin-top:0">${esc(u.mobile)}</p><label for="en">Name</label><input id="en" name="name" value="${esc(u.name)}" maxlength="40"><label for="er">Role</label><select id="er" name="role" ${self ? 'disabled' : ''}><option value="member">Member</option><option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin</option></select><div class="two"><div><label for="esr">Room share %</label><input id="esr" name="room" type="number" min="0" max="100" step="0.5" value="${v(pctVal(u.roomPct) ? u.roomPct : u.commissionPct)}" placeholder="Default ${+cfg().commissionPct || 0}"></div><div><label for="esm">Meal share %</label><input id="esm" name="meal" type="number" min="0" max="100" step="0.5" value="${v(u.mealPct)}" placeholder="Default ${+cfg().mealCommissionPct || 0}"></div></div><label class="tog" style="margin-top:14px"><input type="checkbox" name="active" ${u.active !== false ? 'checked' : ''} ${self ? 'disabled' : ''}>Can log in</label><button class="pri wide" type="submit">Save</button><p class="note">Share changes apply to bookings confirmed from now on; already-confirmed bookings keep the % they were confirmed with.${self ? '' : ' Role changes apply the next time they log in.'}</p></form>`; };
const payForm = b => `<div class="sh"><h3>Record deposit</h3><button class="x" data-a="close" aria-label="Close">×</button></div><form data-f="pay" data-id="${esc(b.id)}"><p>${esc(b.guestName)} · ${esc(uname(b.unit))} · ${fd(b.checkIn)} → ${fd(b.checkOut)}<br>Total ${inr(b.total)} · minimum ${inr(b.minDeposit)}</p><label for="pa">Amount received (₹)</label><input id="pa" name="amt" type="number" min="${+b.minDeposit || 0}" max="${+b.total || 0}" value="${+b.minDeposit || 0}" required><label for="pmo">Paid by</label><select id="pmo" name="mode"><option>UPI</option><option>Bank transfer</option><option>Cash</option></select><label for="pr">Transaction / UTR reference</label><input id="pr" name="ref" required maxlength="60"><button class="pri wide" type="submit">${isAdmin() ? 'Record and confirm' : 'Submit for confirmation'}</button>${isAdmin() ? '' : '<p class="note">The admin checks the payment and confirms the booking.</p>'}</form>`;
const cancelForm = b => `<div class="sh"><h3>Cancel booking</h3><button class="x" data-a="close" aria-label="Close">×</button></div><form data-f="cancel" data-id="${esc(b.id)}"><p>${esc(b.guestName)} · ${esc(uname(b.unit))} · ${fd(b.checkIn)} → ${fd(b.checkOut)}. The dates open up for booking again.</p><label for="cr">Reason</label><input id="cr" name="reason" required maxlength="120"><button class="pri wide" type="submit">Cancel this booking</button></form>`;

// Changes a booking's status and its night locks together, in one transaction.
async function setStatus(b, fields, nightStatus, check) {
  await runTransaction(db, async tx => {
    const bref = doc(db, 'bookings', b.id), bs = await tx.get(bref);
    if (!bs.exists()) throw new Error('gone');
    if (check) check(bs.data());
    const refs = nightsOf(b.checkIn, b.checkOut).map(n => doc(db, 'nights', `${b.unit}_${n}`)), snaps = [];
    for (const r of refs) snaps.push(await tx.get(r));
    tx.update(bref, fields);
    snaps.forEach((s, i) => { if (s.exists() && s.data().bookingId === b.id) tx.update(refs[i], { status: nightStatus }); });
  });
}

// ── Form handlers ──────────────────────────────────────────────
const pctIn = v => v === '' || v == null ? null : Math.min(100, Math.max(0, +v));
const F = {};
F.phone = async v => {
  const m = digits(v.mobile); if (m.length !== 10) return toast('Enter a 10-digit mobile number.');
  S.otpPhone = APP.countryCode + m;
  try { S.otp = await signInWithPhoneNumber(auth, S.otpPhone, getVerifier()); render(); toast('Code sent by SMS.'); }
  catch (e) { console.error(e); resetVerifier(); toast(authMsg(e)); }
};
F.code = async v => { try { await S.otp.confirm(String(v.code).trim()); S.otp = null; } catch (e) { toast(authMsg(e)); } };
F.setup = async v => {
  const ph = S.user.phoneNumber, me = { name: v.name.trim().slice(0, 40), mobile: digits(ph), role: 'admin', active: true, roomPct: 0, mealPct: 0, createdAt: serverTimestamp() };
  if (await save(async () => { const w = writeBatch(db); w.set(doc(db, 'config', 'main'), defCfg()); w.set(doc(db, 'users', ph), me); await w.commit(); }, 'You are now the admin.')) { S.me = { ...me, id: ph }; start(); }
};
F.book = async v => {
  const c = cfg(), u = v.unit, p = v.plan || 'EP';
  if (!v.in || !v.out || v.out <= v.in) return toast('Check-out must be after check-in.');
  if (v.in < today()) return toast('Check-in can’t be in the past.');
  const ns = nightsOf(v.in, v.out); if (ns.length > 30) return toast('Book at most 30 nights at a time.');
  if (ns.some(d => occ(u, d))) return toast('Some of these nights are already taken. Pick other dates.');
  const q = quote(u, p, ns); if (q.rooms.some(r => !r)) return toast('No room rate is set for some of these nights. Ask the admin.');
  const bref = doc(collection(db, 'bookings')), holdUntil = Timestamp.fromMillis(Date.now() + (+c.holdHours || 2) * 36e5);
  const b = { unit: u, checkIn: v.in, checkOut: v.out, nights: ns.length, plan: p, pax: +v.pax || 1, guestName: v.guest.trim().slice(0, 80), guestPhone: v.phone.trim().slice(0, 20),
    nightRates: q.rooms, roomTotal: q.roomTotal, mealRate: q.meal, mealTotal: q.mealTotal, rate: Math.round(q.total / ns.length), total: q.total,
    minDeposit: Math.ceil(q.total * (+c.depositPct || 0) / 100), deposit: 0, status: 'hold', memberId: S.me.id, createdAt: serverTimestamp(), holdUntil };
  const ok = await save(() => runTransaction(db, async tx => {
    const refs = ns.map(n => doc(db, 'nights', `${u}_${n}`)), snaps = [];
    for (const r of refs) snaps.push(await tx.get(r));
    if (snaps.some(s => s.exists() && !nightFree(s.data()))) throw new Error('taken');
    tx.set(bref, b);
    refs.forEach((r, i) => tx.set(r, { unit: u, date: ns[i], bookingId: bref.id, status: 'hold', holdUntil }));
  }));
  if (!ok) { close(); return; }
  S.lastHeld = { ...b, id: bref.id };
  open(`<div class="sh"><h3>Dates held</h3><button class="x" data-a="close" aria-label="Close">×</button></div><p><b>${esc(uname(u))}</b> is held for ${esc(b.guestName)}, ${fd(v.in)} → ${fd(v.out)}.</p><p>Collect at least <b>${inr(b.minDeposit)}</b> of ${inr(b.total)} before <b>${ft(holdUntil)}</b>, then record it here. If no deposit is recorded by then, the dates open up again.</p>${alertOn('hold') ? `<button class="wa grp wide" data-a="alert" data-k="hold" data-id="${esc(bref.id)}">Alert team on WhatsApp</button>` : ''}<button class="pri wide" data-a="pay" data-id="${esc(bref.id)}">Record deposit now</button><button class="wide" data-a="close">Later</button>`);
};
F.pay = async (v, f) => {
  const b = S.bk[f.dataset.id]; if (!b) return; const s = st(b);
  if (s !== 'hold') return toast(s === 'expired' ? 'This hold has expired. Please book again.' : 'This booking is no longer on hold.');
  const amt = +v.amt; if (!(amt >= (+b.minDeposit || 0))) return toast('Deposit must be at least ' + inr(b.minDeposit) + '.');
  const adm = isAdmin(), fields = { deposit: amt, payMode: String(v.mode).slice(0, 20), payRef: String(v.ref).trim().slice(0, 60), paidAt: serverTimestamp(), status: adm ? 'confirmed' : 'paid' };
  if (adm) Object.assign(fields, { verifiedAt: serverTimestamp(), verifiedBy: S.me.id }, lockPct(b));
  const ok = await save(() => setStatus(b, fields, adm ? 'confirmed' : 'paid', d => { if (d.status !== 'hold' || ms(d.holdUntil) <= Date.now()) throw new Error('expired'); }),
    adm ? 'Deposit recorded. Booking confirmed.' : 'Deposit recorded. The admin will confirm it.');
  if (ok) { close(); alertFor(adm ? 'confirmed' : 'paid', { ...b, deposit: amt, payMode: v.mode, payRef: v.ref }); }
};
F.cancel = async (v, f) => {
  const b = S.bk[f.dataset.id]; if (!b || !isAdmin()) return;
  if (await save(() => setStatus(b, { status: 'cancelled', cancelledAt: serverTimestamp(), cancelledBy: S.me.id, cancelReason: String(v.reason).trim().slice(0, 120) }, 'cancelled'), 'Booking cancelled. Dates are free again.')) { close(); alertFor('cancelled', b); }
};
F.addunit = async v => {
  const c = collectCfg(), name = v.name.trim().slice(0, 30); if (!name) return;
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'capsule'; let id = base, i = 2; while (c.units.some(u => u.id === id)) id = base + '-' + i++;
  c.units.push({ id, name, active: true }); c.prices[id] = { ...(c.prices[c.units[0].id] || { weekday: 0, weekend: 0 }) };
  if (await save(() => setDoc(doc(db, 'config', 'main'), c), name + ' added. Check its rates in Rates & tariff.')) { S.setTab = 'rates'; render(); }
};
F.adduser = async (v, f) => {
  const m = digits(v.mobile); if (m.length !== 10) return toast('Enter a 10-digit mobile number.');
  const id = idOf(m); if (S.users[id]) return toast('That mobile number is already on the team.');
  if (await save(() => setDoc(doc(db, 'users', id), { name: v.name.trim().slice(0, 40), mobile: m, role: v.role === 'admin' ? 'admin' : 'member', active: true, roomPct: pctIn(v.room), mealPct: pctIn(v.meal), createdAt: serverTimestamp() }), 'Added. They can now log in with their mobile number.')) f.reset();
};
F.edituser = async (v, f) => {
  const u = S.users[f.dataset.id]; if (!u) return; const self = u.id === S.me.id;
  const upd = { name: String(v.name).trim().slice(0, 40) || u.name, role: self ? u.role : (v.role === 'admin' ? 'admin' : 'member'), roomPct: pctIn(v.room), mealPct: pctIn(v.meal), commissionPct: deleteField(), active: self ? true : !!v.active };
  if (await save(() => updateDoc(doc(db, 'users', u.id), upd), 'Saved.')) close();
};
F.tset = async (v, f) => {
  const p = Math.round(+v.price); if (!(p > 0)) return toast('Enter a price.');
  const ds = [...S.tSel], targets = [S.tUnit, ...units(true).filter(x => x.id !== S.tUnit && f.querySelector(`[name="also_${x.id}"]`)?.checked).map(x => x.id)], l = String(v.label || '').trim().slice(0, 24);
  const ok = await save(async () => { for (const u of targets) await setDoc(doc(db, 'tariff', u), { dates: Object.fromEntries(ds.map(d => [d, l ? { p, l } : { p }])) }, { merge: true }); }, 'Special price saved.');
  if (ok) { S.tSel.clear(); close(); render(); rateAlert([`${targets.map(uname).join(' & ')}: ${dateList(ds)} → ${inr(p)} per night${l ? ` (${l})` : ''}`]); }
};
F.upmenu = async (v, f) => {
  const file = f.file.files[0]; if (!file) return;
  if (!(file.type === 'application/pdf' || file.type.startsWith('image/'))) return toast('Choose a PDF or a photo.');
  try { await uploadOne('menu', file, v.title.trim() || 'Menu', 'Uploading menu'); S.uploading = ''; toast('Menu uploaded.'); f.reset(); render(); }
  catch (e) { S.uploading = ''; render(); e.code === 'too-big' ? toast('That file is over 15 MB. Please use a smaller one.') : dbErr(e); }
};
F.uppics = async (v, f) => {
  const files = [...f.files.files].filter(x => x.type.startsWith('image/')); if (!files.length) return toast('Choose one or more photos.');
  let done = 0;
  try { for (const file of files) { await uploadOne('photo', file, String(v.caption || '').trim(), `Uploading photo ${done + 1} of ${files.length}:`); done++; } S.uploading = ''; toast(`${done} photo${done > 1 ? 's' : ''} uploaded.`); f.reset(); render(); }
  catch (e) { S.uploading = ''; render(); e.code === 'too-big' ? toast('One photo is over 15 MB and was skipped.') : dbErr(e); }
};

// ── Events ─────────────────────────────────────────────────────
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-a]'); if (!t || t.disabled) return; const d = t.dataset, b = d.id ? (S.bk[d.id] || (S.lastHeld && S.lastHeld.id === d.id ? S.lastHeld : null)) : null;
  switch (d.a) {
    case 'tab': S.view = d.v; render(); scrollTo(0, 0); break;
    case 'stab': S.setTab = d.v; render(); break;
    case 'logout': close(); S.otp = null; await signOut(auth); break;
    case 'otpback': S.otp = null; resetVerifier(); render(); break;
    case 'install': if (S.installEvt) { S.installEvt.prompt(); S.installEvt = null; render(); } break;
    case 'mon': S.month = d.n === '0' ? today().slice(0, 7) : shiftMonth(S.month, +d.n); subNights(); render(); break;
    case 'paymon': S.payM = shiftMonth(S.payM, +d.n); render(); break;
    case 'day': open(dayView(d.d)); break;
    case 'book': open(bookForm(d.u, d.d)); bookCalc(); break;
    case 'close': close(); break;
    case 'pay': if (S.bk[d.id]) open(payForm(S.bk[d.id])); else toast('Still saving. Try again in a moment.'); break;
    case 'verify': if (b && isAdmin() && await save(() => setStatus(b, { status: 'confirmed', verifiedAt: serverTimestamp(), verifiedBy: S.me.id, ...lockPct(b) }, 'confirmed'), 'Booking confirmed.')) alertFor('confirmed', b); break;
    case 'cancel': if (b) open(cancelForm(b)); break;
    case 'alert': if (b) alertFor(d.k, b); break;
    case 'wa': t.classList.add('sent'); { const x = t.querySelector('b'); if (x) x.textContent = 'Opened ✓'; } break;
    case 'copywa': try { await navigator.clipboard.writeText(S.waText || ''); toast('Message copied.'); } catch { toast('Copying was blocked by the browser.'); } break;
    case 'filt': S.filter = d.v; render(); break;
    case 'tunit': S.tUnit = d.v; S.tSel.clear(); render(); break;
    case 'tmon': S.tMonth = shiftMonth(S.tMonth, +d.n); render(); break;
    case 'tday': S.tSel.has(d.d) ? S.tSel.delete(d.d) : S.tSel.add(d.d); { const y = scrollY; render(); scrollTo(0, y); } break;
    case 'tclear': S.tSel.clear(); { const y = scrollY; render(); scrollTo(0, y); } break;
    case 'tset': if (S.tSel.size) open(tsetForm()); break;
    case 'treset': {
      const ds = [...S.tSel], u = S.tUnit;
      if (await save(() => setDoc(doc(db, 'tariff', u), { dates: Object.fromEntries(ds.map(x => [x, deleteField()])) }, { merge: true }), 'Back to standard rates.')) { S.tSel.clear(); render(); rateAlert([`${uname(u)}: ${dateList(ds)} → back to standard rates`]); }
      break;
    }
    case 'savecfg': {
      const old = cfg(), c = collectCfg(), ch = [];
      c.units.forEach(u => { const a = old.prices[u.id] || {}, n = c.prices[u.id]; if (+a.weekday !== +n.weekday) ch.push(`${u.name} weekday night: ${inr(a.weekday)} → ${inr(n.weekday)}`); if (+a.weekend !== +n.weekend) ch.push(`${u.name} weekend night: ${inr(a.weekend)} → ${inr(n.weekend)}`); });
      PLANS.slice(1).forEach(([k, l]) => { if (+old.meals[k] !== +c.meals[k]) ch.push(`${l.replace('Room + ', '')}: ${inr(old.meals[k])} → ${inr(c.meals[k])} per night`); });
      if (String(old.weekendDays.slice().sort()) !== String(c.weekendDays.slice().sort())) ch.push(`Weekend rate now applies to ${c.weekendDays.length ? c.weekendDays.map(x => WD[x]).join(', ') : 'no'} nights`);
      if (+old.depositPct !== +c.depositPct) ch.push(`Minimum deposit: ${+old.depositPct}% → ${+c.depositPct}%`);
      if (await save(() => setDoc(doc(db, 'config', 'main'), c), 'Saved.')) { render(); rateAlert(ch); }
      break;
    }
    case 'edituser': if (S.users[d.id]) open(userForm(S.users[d.id])); break;
    case 'photo': { const m = S.media[d.id]; if (m) open(photoSheet(m)); break; }
    case 'delmedia': {
      const m = S.media[d.id]; if (!m || !isAdmin()) break;
      if (t.dataset.sure !== '1') { t.dataset.sure = '1'; t.textContent = 'Tap again to delete'; t.classList.add('danger'); break; }
      if (await save(async () => { try { await deleteObject(sref(storage, m.path)); } catch (e) { if (e.code !== 'storage/object-not-found') throw e; } await deleteDoc(doc(db, 'media', m.id)); }, 'Deleted.')) close();
      break;
    }
    case 'copy': { const r = payRows(), txt = [`${APP.propertyName} – team payouts ${mlabel(S.payM)}`, ...r.map(x => `${mname(x.id)}: ${x.n} bookings, room ${inr(x.room)} + meals ${inr(x.meal)} → ${inr(x.pay)}`), `Total: ${inr(r.reduce((a, x) => a + x.pay, 0))}`].join('\n'); try { await navigator.clipboard.writeText(txt); toast('Summary copied.'); } catch { toast('Copying was blocked by the browser.'); } break; }
  }
});
document.addEventListener('submit', async e => {
  const f = e.target.closest('form[data-f]'); if (!f) return; e.preventDefault();
  const v = Object.fromEntries(new FormData(f)), btn = f.querySelector('[type=submit]'); if (btn) btn.disabled = true;
  try { await F[f.dataset.f](v, f); } finally { if (btn && btn.isConnected) btn.disabled = false; }
});
document.addEventListener('change', e => { if (e.target.id === 'paym') { S.payM = e.target.value || S.payM; e.target.blur(); render(); } else if (e.target.closest('#bf')) bookCalc(); });
document.addEventListener('input', e => { if (e.target.closest('#bf') && e.target.type === 'date') bookCalc(); });
sheet.addEventListener('click', e => { if (e.target === sheet) close(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !sheet.hidden) close(); });
addEventListener('beforeinstallprompt', e => { e.preventDefault(); S.installEvt = e; if (S.phase === 'login' || S.phase === 'ready') render(); });
setInterval(() => { if (S.phase === 'ready' && sheet.hidden && ['cal', 'mine', 'all'].includes(S.view)) render(); }, 60000);
if ('serviceWorker' in navigator && !EMU && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
render();

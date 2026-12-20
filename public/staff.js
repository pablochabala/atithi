import { html, $, set, money, time, plural, api as call, toast, icon, brand } from './common.js';

const app = $('#app'), dialog = $('#dialog');
const TABS = { orders: 'Orders', bills: 'Bills', menu: 'Menu', tables: 'Tables and QR codes', sales: 'Sales', settings: 'Settings' };
let live = null, skew = 0, stream = null, offline = false;
let menu = null, tables = null, sales = null, day = '';
let known = null; // order and call ids already announced

async function api(...args) {
  try { return await call(...args); } catch (e) {
    if (e.status === 401 && live) { signedOut(); toast('Please sign in again.', true); }
    throw e;
  }
}
// Runs an action, shows what went wrong if it fails, and stops double taps.
async function act(button, fn, done) {
  if (button) button.disabled = true;
  try { await fn(); if (done) toast(done); return true; } catch (e) { toast(e.message, true); return false; } finally { if (button) button.disabled = false; }
}

// ---------- sound ----------
let audio;
const wakeSound = async () => { try { audio ||= new AudioContext(); await audio.resume(); } catch { /* no sound on this device */ } drawAlerts(); };
function ring() {
  if (audio?.state !== 'running') return;
  [0, .22, .44].forEach((at, i) => {
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + at;
    o.frequency.value = [660, 880, 1100][i];
    g.gain.setValueAtTime(.35, t);
    g.gain.exponentialRampToValueAtTime(.001, t + .35);
    o.connect(g).connect(audio.destination);
    o.start(t);
    o.stop(t + .36);
  });
}
document.addEventListener('pointerdown', () => { if (live && audio?.state !== 'running') wakeSound(); });

// ---------- sign in ----------
function drawSign(setup) {
  document.title = 'Staff: Atithi';
  const code = new URLSearchParams(location.hash.slice(1)).get('setup') || '';
  set(app, html`<main class="sign"><img src="/img/logo.webp" alt="Atithi, multicuisine garden restaurant and bar" width="500" height="500"><h1>${setup ? 'Create the staff account' : 'Staff sign in'}</h1>
    <p class="hint">${setup ? 'One account for the whole restaurant team. You can sign in with it on several devices.' : 'For restaurant staff only.'}</p>
    <form id="sign">
      ${setup && html`<label class="field"><span>Setup code</span><input name="code" required value="${code}" autocomplete="off"><small>Shown where the website was started.</small></label>`}
      <label class="field"><span>Username</span><input name="username" required maxlength="40" autocomplete="username" autocapitalize="none"></label>
      <label class="field"><span>Password</span><input name="password" type="password" required minlength="${setup ? 8 : 1}" autocomplete="${setup ? 'new-password' : 'current-password'}">${setup && html`<small>At least 8 characters.</small>`}</label>
      <p class="error" role="alert"></p>
      <button class="btn main wide">${setup ? 'Create account' : 'Sign in'}</button>
    </form>${!setup && html`<p class="back"><a href="/">Back to the menu</a></p>`}</main>`);
  $('#sign').addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = $('button', e.target);
    b.disabled = true;
    wakeSound();
    try {
      await call(`/api/staff/${setup ? 'setup' : 'login'}`, Object.fromEntries(new FormData(e.target)));
      if (setup) history.replaceState(null, '', '/staff');
      await enter();
    } catch (err) { b.disabled = false; $('.error').textContent = err.message; }
  });
}
function signedOut() {
  stream?.close();
  live = known = menu = tables = sales = null;
  if (dialog.open) dialog.close();
  drawSign(false);
}

// ---------- live orders ----------
// One check at a time: anything that arrives meanwhile is picked up by the next one, so an older answer never replaces a newer one.
let checking = null, again = false;
function refresh() {
  if (checking) { again = true; return checking; }
  return checking = (async () => {
    do { again = false; await check(); } while (again);
  })().finally(() => { checking = null; });
}
async function check() {
  try {
    const data = await api('/api/staff/live');
    if (!live) return; // signed out meanwhile
    skew = data.now - Date.now();
    live = data;
    offline = false;
  } catch (e) {
    if (!live) return;
    offline = e.status === 0;
    return drawAlerts();
  }
  // Only a newly placed order rings. Waiter and bill calls show on screen without a sound.
  const ids = new Set(live.orders.filter((o) => o.status === 'new').map((o) => `o${o.id}`));
  if (known && [...ids].some((i) => !known.has(i))) ring();
  known = ids;
  redraw();
}

// New orders must not swap the button under a finger, or slide another order into its place.
let pressed = -1e9, waiting = false, moved = new Map();
const spots = () => new Map([...document.querySelectorAll('#view [data-order], #view [data-calldone], #view [data-pay]')].map((b) => {
  const r = b.getBoundingClientRect();
  return [spotName(b), `${Math.round(r.x)} ${Math.round(r.y)}`];
}));
const spotName = (b) => b.dataset.order ? `o${b.dataset.order}${b.dataset.to}` : b.dataset.pay ? `p${b.dataset.pay}` : `c${b.dataset.calldone}`;
function redraw() {
  if (performance.now() - pressed < 2000) { waiting = true; return; }
  waiting = false;
  drawNav();
  drawAlerts();
  if (tab() !== 'orders' && tab() !== 'bills') return;
  const out = String(VIEWS[tab()]());
  if (out === drawn) return;
  const before = spots(), focus = document.activeElement?.closest?.('#view [data-order], #view [data-calldone], #view [data-pay]');
  const name = focus && spotName(focus);
  draw(out);
  const now = Infinity, after = spots();
  for (const k of moved.keys()) if (!after.has(k)) moved.delete(k);
  for (const [k, at] of after) if (before.get(k) !== at) moved.set(k, now);
  // The clock starts once the new list can be seen, however long a slow tablet takes to show it.
  const seen = () => { for (const [k, t] of moved) if (t === Infinity) moved.set(k, performance.now()); };
  requestAnimationFrame(() => setTimeout(seen, 0));
  setTimeout(seen, 1000); // in case the page is in the background
  if (name) [...document.querySelectorAll('#view button')].find((b) => spotName(b) === name)?.focus({ preventScroll: true });
}
let touched = 0; // when the finger went down, not when a busy screen got round to it
const justMoved = (b) => touched - (moved.get(spotName(b)) ?? -1e9) < 400;
const release = () => setTimeout(() => { pressed = -1e9; if (waiting && live) redraw(); }, 0);
addEventListener('pointerdown', (e) => { touched = e.timeStamp; pressed = performance.now(); }, true);
addEventListener('pointerup', release, true);
addEventListener('pointercancel', release, true);
async function enter() {
  live = await call('/api/staff/live');
  skew = live.now - Date.now();
  known = null;
  set(app, html`<header class="bar">${brand}<nav aria-label="Staff pages"></nav></header><div id="alerts"></div><main id="view"></main>`);
  stream?.close();
  stream = new EventSource('/api/staff/events');
  stream.onmessage = refresh;
  stream.onopen = refresh;
  await show();
}
// Backup in case live updates are interrupted, and keeps the waiting times moving.
setInterval(() => { if (live) refresh(); }, 15000);
// Rings again until a waiting order is started.
setInterval(() => { if (live?.orders.some((o) => o.status === 'new')) ring(); }, 20000);

const tab = () => (TABS[location.hash.slice(1)] ? location.hash.slice(1) : 'orders');
function drawNav() {
  const fresh = live.orders.filter((o) => o.status === 'new').length + live.calls.length;
  document.title = `${fresh ? `(${fresh}) ` : ''}Staff: Atithi`;
  const nav = $('.bar nav'), left = nav.scrollLeft;
  set(nav, html`${Object.entries(TABS).map(([k, name]) => html`<a href="#${k}" ${k === tab() ? 'aria-current=page' : ''}>${name}${k === 'orders' && fresh > 0 && html`<span class="badge">${fresh}</span>`}</a>`)}`);
  nav.scrollLeft = left;
}
function drawAlerts() {
  if (!live || !$('#alerts')) return;
  set($('#alerts'), html`
    ${offline && html`<p class="alert bad">No connection. New orders will not show until the internet is back.</p>`}
    ${audio?.state !== 'running' && html`<div class="alert">Sound is off. <button class="btn" id="sound">Turn on sound for new orders</button></div>`}
    ${!live.open && html`<div class="alert">Customers cannot order right now. <button class="btn" id="reopen">Start taking orders</button></div>`}`);
}

const label = (t) => html`<b class="${t.length > 3 ? 'long' : ''}">${t}</b>`;
const plate = (t) => html`<div class="plate"><small>Table</small>${label(t)}</div>`;
const COLS = { new: ['New', 'preparing', 'Start cooking'], preparing: ['Cooking', 'ready', 'Mark ready'], ready: ['Ready to serve', 'served', 'Mark served'] };

function ticket(o, next, button) {
  const mins = Math.max(0, Math.floor((Date.now() + skew - o.created_at) / 6e4));
  return html`<li class="ticket"><div class="ticket-top">${plate(o.table_label)}<div><h3>Order ${o.number}</h3>
      <p>${o.customer && html`${o.customer}, `}<span class="${mins >= 20 ? 'late' : ''}">${mins < 1 ? 'just now' : `${mins} min ago`}</span>${o.paid_at && ' (paid)'}</p></div></div>
    <ul>${o.items.map((i) => html`<li><b>${i.qty}×</b><span>${i.name}</span>${i.note && html`<em>${i.note}</em>`}</li>`)}</ul>
    ${o.note && html`<p class="note">${o.note}</p>`}
    <div class="ticket-do"><button class="btn ${next === 'preparing' ? 'main' : 'blue'}" data-order="${o.id}" data-to="${next}">${button}</button>
    ${!o.paid_at && html`<button class="link danger" data-order="${o.id}" data-to="cancelled" aria-label="Cancel order ${o.number}">Cancel</button>`}</div></li>`;
}
function drawOrders() {
  return html`<div class="head"><h1>Orders</h1><label class="switch"><input type="checkbox" id="open" ${live.open ? 'checked' : ''}><span>Taking orders</span></label></div>
    ${live.calls.length > 0 && html`<ul class="calls">${live.calls.map((c) => html`<li>${icon(c.type === 'bill' ? 'bill' : 'bell')}<span>Table ${c.label} ${c.type === 'bill' ? 'wants the bill' : 'is calling a waiter'}, ${time(c.created_at)}</span><button class="btn" data-calldone="${c.id}">Done</button></li>`)}</ul>`}
    <div class="jump">${Object.entries(COLS).map(([s, [name]]) => html`<button data-jump="${s}">${name}<b>${live.orders.filter((o) => o.status === s).length}</b></button>`)}</div>
    <div class="board">${Object.entries(COLS).map(([s, [name, next, button]]) => {
      const list = live.orders.filter((o) => o.status === s);
      return html`<section class="col ${s}"><h2><span>${name}</span><span>${list.length}</span></h2><ul>${list.length ? list.map((o) => ticket(o, next, button)) : html`<li class="empty">${s === 'new' ? 'New orders appear here on their own.' : 'Nothing here.'}</li>`}</ul></section>`;
    })}</div>`;
}

// ---------- bills ----------
function drawBills() {
  const by = new Map();
  for (const o of live.orders) if (!o.paid_at) by.set(o.table_id, [...(by.get(o.table_id) || []), o]);
  return html`<div class="head"><h1>Bills</h1></div>
    ${by.size ? html`<div class="bills">${[...by.values()].map((os) => {
      const sum = os.reduce((s, o) => s + o.total, 0);
      const busy = os.filter((o) => o.status !== 'served').length;
      return html`<section class="bill"><div class="ticket-top">${plate(os[0].table_label)}<div><h3>${plural(os.length, 'order')}</h3><p>${busy ? `${busy} not served yet` : 'All served'}</p></div></div>
        ${os.map((o) => html`<ul><li><b>Order ${o.number}${o.customer && html`, ${o.customer}`}</b></li>${o.items.map((i) => html`<li>${i.qty}× <span>${i.name}</span><span class="num">${money(i.qty * i.price)}</span></li>`)}</ul>`)}
        <p class="sum"><span>Total</span><span class="num">${money(sum)}</span></p>
        <button class="btn main wide" data-pay="${os.map((o) => o.id).join()}" data-ask="Table ${os[0].table_label} paid ${money(sum)}?">Mark ${money(sum)} as paid</button></section>`;
    })}</div>` : html`<p class="empty">No unpaid bills. A table shows here as soon as it orders.</p>`}`;
}

// ---------- menu ----------
function drawMenu() {
  return html`<div class="head"><h1>Menu</h1><button class="btn" id="addcat">Add category</button><button class="btn main" id="additem">${icon('plus')}Add item</button></div>
    <p class="hint">Switch an item off when it runs out. Customers will see it as sold out and cannot order it.</p><br>
    ${menu.categories.map((c) => html`<section class="group"><div class="group-head"><h2>${c.name}</h2><button class="link" data-cat="${c.id}" aria-label="Rename or delete ${c.name}">Edit category</button></div>
      <ul>${c.items.map((i) => html`<li class="row ${i.available ? '' : 'off'}">${i.image && html`<img src="${i.image}" alt="">`}<span class="name">${i.name}</span><span class="num">${money(i.price)}</span>
        <label class="switch"><input type="checkbox" data-available="${i.id}" ${i.available ? 'checked' : ''} aria-label="${i.name} available"><span class="word">${i.available ? 'Available' : 'Sold out'}</span></label>
        <button class="link" data-item="${i.id}" aria-label="Edit ${i.name}">Edit</button></li>`)}</ul>
      ${!c.items.length && html`<p class="empty">No items yet. Customers will not see this category until it has one.</p>`}</section>`)}`;
}
const reloadMenu = async () => { menu = await api('/api/staff/menu'); draw(); };

function openForm(body, onSubmit) {
  set(dialog, html`<form>${body}<p class="error" role="alert"></p></form>`);
  const form = $('form', dialog);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = e.submitter;
    if (b) b.disabled = true;
    try { await onSubmit(new FormData(form), b?.value); dialog.close(); } catch (err) { $('.error', form).textContent = err.message; } finally { if (b) b.disabled = false; }
  });
  dialog.showModal();
}
const closeButton = html`<button type="button" class="btn" data-close>Close</button>`;

function itemForm(item) {
  let image = item?.image || '';
  const photo = () => {
    set($('.photo', dialog), html`${image && html`<img src="${image}" alt="Photo of this item">`}<label class="btn">${image ? 'Change photo' : 'Add a photo'}<input type="file" accept="image/*"></label>${image && html`<button type="button" class="link danger" id="nophoto">Remove photo</button>`}`);
    $('.photo input', dialog).onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try { image = await upload(file); photo(); } catch (err) { $('.error', dialog).textContent = err.message; }
    };
    if (image) $('#nophoto').onclick = () => { image = ''; photo(); };
  };
  openForm(html`<h2>${item ? 'Edit item' : 'Add item'}</h2>
    <label class="field"><span>Name</span><input name="name" required maxlength="80" value="${item?.name || ''}"></label>
    <label class="field"><span>Price in kwacha</span><input name="price" type="number" inputmode="decimal" min="0.01" step="0.01" required value="${item ? item.price / 100 : ''}"></label>
    <label class="field"><span>Category</span><select name="category_id">${menu.categories.map((c) => html`<option value="${c.id}" ${c.items.some((i) => i.id === item?.id) ? 'selected' : ''}>${c.name}</option>`)}</select></label>
    <label class="field"><span>Description (optional)</span><textarea name="description" maxlength="200">${item?.description || ''}</textarea><small>Say what is in it, including common allergens like nuts or milk.</small></label>
    <div class="photo"></div>
    <div class="dialog-do"><button class="btn main" value="save">Save item</button>${closeButton}${item && html`<button class="link danger" value="delete" formnovalidate>Delete item</button>`}</div>`,
  async (f, what) => {
    if (what === 'delete') {
      if (!confirm(`Delete ${item.name} from the menu?`)) throw new Error('');
      await api(`/api/staff/items/${item.id}`, undefined, 'DELETE');
    } else {
      await api(`/api/staff/items${item ? `/${item.id}` : ''}`, { ...Object.fromEntries(f), image }, item ? 'PUT' : 'POST');
    }
    await reloadMenu();
    toast(what === 'delete' ? 'Item deleted' : 'Item saved');
  });
  photo();
}
// Phone photos are large, so shrink them before sending.
async function upload(file) {
  const bmp = await createImageBitmap(file).catch(() => { throw new Error('That file is not a photo we can use. Try a JPG or PNG.'); });
  const size = Math.min(bmp.width, bmp.height), out = Math.min(size, 600);
  const c = Object.assign(document.createElement('canvas'), { width: out, height: out });
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, out, out);
  g.drawImage(bmp, (bmp.width - size) / 2, (bmp.height - size) / 2, size, size, 0, 0, out, out);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', .85));
  const res = await fetch('/api/staff/upload', { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data.url;
}
function categoryForm(c) {
  openForm(html`<h2>${c ? 'Edit category' : 'Add category'}</h2>
    <label class="field"><span>Name</span><input name="name" required maxlength="40" value="${c?.name || ''}"></label>
    <div class="dialog-do"><button class="btn main" value="save">Save category</button>${closeButton}${c && html`<button class="link danger" value="delete" formnovalidate>Delete category</button>`}</div>`,
  async (f, what) => {
    if (what === 'delete') await api(`/api/staff/categories/${c.id}`, undefined, 'DELETE');
    else await api(`/api/staff/categories${c ? `/${c.id}` : ''}`, Object.fromEntries(f), c ? 'PUT' : 'POST');
    await reloadMenu();
    toast(what === 'delete' ? 'Category deleted' : 'Category saved');
  });
}

// ---------- tables ----------
function drawTables() {
  const local = /\/\/(localhost|127\.|\[::1\])/.test(tables.base);
  return html`<div class="head"><h1>Tables and QR codes</h1><button class="btn" id="addtable">${icon('plus')}Add table</button><button class="btn main" id="printall">Print all codes</button></div>
    ${local && html`<p class="alert no-print">These codes only work on this computer. Put the website online first, then open this page at its web address and print.</p><br>`}
    <p class="hint">Print the codes, cut them out and put each one on its own table. Each code opens the menu for that table at ${tables.base}</p>
    <p class="hint">Customers must type the 4 digits on the card with every order. If someone orders from outside, give that table a new code and print its card again. <button class="link" data-newpin="">Change every table’s code</button></p>
    <div class="cards">${tables.tables.map((t) => html`<section class="qr" id="t${t.id}"><div class="qr-face">${brand}${plate(t.label)}<img class="qr-code" src="/api/staff/tables/${t.id}/qr.svg" alt="QR code for table ${t.label}"><p class="qr-say">Scan with your phone camera to order</p><p class="qr-pin"><span>Table code</span><b>${t.pin}</b></p></div>
      <div class="qr-do"><button class="link" data-print="${t.id}" aria-label="Print table ${t.label}">Print</button><a class="link" href="${t.url}" target="_blank" aria-label="Open table ${t.label}">Open</a><button class="link" data-newpin="${t.id}" data-label="${t.label}" aria-label="New code for table ${t.label}">New code</button><button class="link danger" data-deltable="${t.id}" data-label="${t.label}" aria-label="Remove table ${t.label}">Remove</button></div></section>`)}</div>`;
}
const reloadTables = async () => { tables = await api('/api/staff/tables'); draw(); };
async function printCodes(id) {
  document.body.classList.toggle('one', !!id);
  for (const q of document.querySelectorAll('.qr')) q.classList.toggle('printing', q.id === `t${id}`);
  await Promise.all([...document.querySelectorAll('.qr img')].map((i) => i.decode().catch(() => {})));
  print();
}

// ---------- sales ----------
const STATUS = { new: 'New', preparing: 'Cooking', ready: 'Ready', served: 'Served', cancelled: 'Cancelled' };
function drawSales() {
  const ok = sales.orders.filter((o) => o.status !== 'cancelled');
  const sum = (l) => money(l.reduce((s, o) => s + o.total, 0));
  return html`<div class="head"><h1>Sales</h1><label>Day <input type="date" id="day" value="${sales.day}" max="${sales.today}"></label></div>
    <dl class="figures"><div><dt>Paid</dt><dd>${sum(ok.filter((o) => o.paid_at))}</dd></div><div><dt>Not paid yet</dt><dd>${sum(ok.filter((o) => !o.paid_at))}</dd></div><div><dt>Orders</dt><dd>${ok.length}</dd></div></dl>
    <div class="split"><section><h2>Orders</h2>${sales.orders.length ? html`<ul>${sales.orders.map((o) => html`<li class="row"><span class="name">Order ${o.number}, table ${o.table_label}<small>${time(o.created_at)}. ${o.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}</small></span>
        <span>${o.status === 'cancelled' ? STATUS.cancelled : `${STATUS[o.status]}, ${o.paid_at ? 'paid' : 'not paid'}`}</span><span class="num">${money(o.total)}</span>${o.paid_at && html`<button class="link" data-unpay="${o.id}" aria-label="Undo payment for order ${o.number}">Undo paid</button>`}</li>`)}</ul>` : html`<p class="empty">No orders on this day.</p>`}</section>
      <section><h2>Most ordered</h2>${sales.top.length ? html`<ul>${sales.top.map((i) => html`<li class="row"><span class="name">${i.name}</span><span class="num">${i.qty} sold</span></li>`)}</ul>` : html`<p class="empty">Nothing yet.</p>`}</section></div>`;
}

// ---------- settings ----------
const drawSettings = () => html`<div class="head"><h1>Settings</h1></div>
  <section class="panel"><h2>Change password</h2><p class="hint">This signs out every other device.</p><form id="pw">
    <label class="field"><span>Current password</span><input name="current" type="password" required autocomplete="current-password"></label>
    <label class="field"><span>New password</span><input name="password" type="password" required minlength="8" autocomplete="new-password"><small>At least 8 characters.</small></label>
    <button class="btn blue">Change password</button></form></section>
  <section class="panel"><h2>This device</h2><button class="btn" id="logout">Sign out</button></section>`;

// ---------- moving between pages ----------
const VIEWS = { orders: drawOrders, bills: drawBills, menu: drawMenu, tables: drawTables, sales: drawSales, settings: drawSettings };
let drawn = '';
function draw(out = String(VIEWS[tab()]())) { if (live) { drawn = out; set($('#view'), out); } }
async function show() {
  drawNav();
  drawAlerts();
  $('.bar [aria-current]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  const t = tab();
  try {
    if (t === 'menu') menu = await api('/api/staff/menu');
    if (t === 'tables') tables = await api('/api/staff/tables');
    if (t === 'sales') sales = await api(`/api/staff/sales?day=${day}`);
    if (t === tab()) { draw(); scrollTo(0, 0); }
  } catch (e) { toast(e.message, true); }
}
addEventListener('hashchange', () => { if (dialog.open) dialog.close(); if (live) show(); });

document.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b || !live) return;
  const d = b.dataset;
  if ((d.order || d.calldone || d.pay) && e.detail && justMoved(b)) return toast('The list just moved. Check, then tap again.');
  if (d.jump) $(`.col.${d.jump}`).scrollIntoView({ behavior: 'smooth' });
  else if (d.order) {
    if (d.to === 'cancelled' && !confirm('Cancel this order? The customer will see that it was cancelled.')) return;
    await act(b, () => api(`/api/staff/orders/${d.order}/status`, { status: d.to }));
    refresh();
  } else if (d.calldone) {
    await act(b, () => api(`/api/staff/calls/${d.calldone}/done`, {}));
    refresh();
  } else if (d.pay) {
    if (!confirm(d.ask)) return;
    await act(b, () => api('/api/staff/pay', { orders: d.pay.split(',').map(Number) }), 'Marked as paid');
    refresh();
  } else if (d.unpay) {
    if (await act(b, () => api(`/api/staff/orders/${d.unpay}/unpay`, {}), 'Moved back to unpaid bills')) show();
  } else if (d.item) itemForm(menu.categories.flatMap((c) => c.items).find((i) => i.id === Number(d.item)));
  else if (d.cat) categoryForm(menu.categories.find((c) => c.id === Number(d.cat)));
  else if (b.id === 'additem') itemForm();
  else if (b.id === 'addcat') categoryForm();
  else if ('close' in d) dialog.close();
  else if (b.id === 'addtable') {
    openForm(html`<h2>Add table</h2><label class="field"><span>Table number or name</span><input name="label" required maxlength="12"></label><div class="dialog-do"><button class="btn main">Add table</button>${closeButton}</div>`,
      async (f) => { await api('/api/staff/tables', Object.fromEntries(f)); await reloadTables(); toast('Table added'); });
  } else if (d.deltable) {
    if (!confirm(`Remove table ${d.label}? Its printed QR code will stop working.`)) return;
    if (await act(b, () => api(`/api/staff/tables/${d.deltable}`, undefined, 'DELETE'), 'Table removed')) reloadTables();
  } else if ('newpin' in d) {
    if (!confirm(d.newpin ? `Give table ${d.label} a new code? The code on its printed card will stop working.` : 'Change the code for every table? The codes on all printed cards will stop working until you print them again.')) return;
    if (await act(b, () => api('/api/staff/tables/pins', { id: d.newpin }), 'Code changed. Print the new card.')) reloadTables();
  } else if (d.print) printCodes(d.print);
  else if (b.id === 'printall') printCodes();
  else if (b.id === 'sound') wakeSound().then(() => toast(audio?.state === 'running' ? 'Sound is on. It rings when an order comes in.' : 'This device cannot play sound.'));
  else if (b.id === 'reopen') { await act(b, () => api('/api/staff/open', { open: true }), 'Taking orders'); refresh(); }
  else if (b.id === 'logout') { if (await act(b, () => api('/api/staff/logout', {}))) signedOut(); }
});
document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.id === 'open') {
    await act(t, () => api('/api/staff/open', { open: t.checked }), t.checked ? 'Taking orders' : 'Orders are paused');
    drawn = ''; // puts the switch back if that failed
    refresh();
  } else if (t.dataset.available) {
    await act(t, () => api(`/api/staff/items/${t.dataset.available}/available`, { available: t.checked }));
    await reloadMenu();
    $(`[data-available="${t.dataset.available}"]`)?.focus({ preventScroll: true });
  } else if (t.id === 'day' && t.value) { day = t.value; show(); }
});
document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'pw') return;
  e.preventDefault();
  if (await act($('button', e.target), () => api('/api/staff/password', Object.fromEntries(new FormData(e.target))), 'Password changed')) e.target.reset();
});

(async () => {
  try {
    const s = await call('/api/staff/session');
    if (s.signedIn) await enter(); else drawSign(s.needsSetup);
  } catch (e) { set(app, html`<p class="loading">${e.message} Then refresh this page.</p>`); }
})();

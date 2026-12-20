import { html, $, set, money, time, plural, api, toast, icon, brand } from './common.js';
import { openScanner } from './scan.js';
import { askCode } from './ask.js';

const app = $('#app'), bar = $('#bar');
const code = location.pathname.match(/^\/t\/([a-z0-9]+)/i)?.[1] || null;
const DAY = 864e5;

let menu, table = null, codeError = '';
let orders = [], sending = false, query = '', pin = '';

// ---------- what this phone remembers ----------
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: keep going without it */ } };
const CART = `cart:${code}`, MINE = `orders:${code}`;
// cart = { t, key, items: { [itemId]: { qty, note } }, customer, note }
let cart = load(CART, null);
if (!cart?.items || Date.now() - cart.t > DAY / 4) cart = { items: {}, customer: cart?.customer || '', note: '' };
let mine = load(MINE, []).filter((o) => Date.now() - o.t < DAY / 2);
const saveCart = () => { cart.t = Date.now(); save(CART, cart); };
// Works on plain http too, where crypto.randomUUID is missing.
const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

const itemById = (id) => { for (const c of menu.categories) for (const i of c.items) if (i.id === Number(id)) return i; };
const lines = () => Object.entries(cart.items).map(([id, l]) => ({ ...l, item: itemById(id) })).filter((l) => l.item?.available);
const total = () => lines().reduce((s, l) => s + l.item.price * l.qty, 0);
const count = () => lines().reduce((s, l) => s + l.qty, 0);

function change(id, by) {
  const l = cart.items[id] || { qty: 0, note: '' };
  l.qty = Math.min(20, l.qty + by);
  if (l.qty > 0) cart.items[id] = l; else delete cart.items[id];
  cart.key = null; // an edited order is a new order
  saveCart();
}
function dropMissing() {
  for (const id of Object.keys(cart.items)) if (!itemById(id)?.available) delete cart.items[id];
  saveCart();
}

// ---------- pieces ----------
const label = (t) => html`<b class="${t.length > 3 ? 'long' : ''}">${t}</b>`;
const tablePlate = () => table && html`<div class="plate"><small>Table</small>${label(table)}</div>`;
const stepper = (item) => {
  const qty = cart.items[item.id]?.qty || 0;
  return qty
    ? html`<div class="step"><button data-less="${item.id}" aria-label="One less ${item.name}">${icon('minus')}</button><b aria-label="${qty} in your order">${qty}</b><button data-more="${item.id}" aria-label="One more ${item.name}" ${qty >= 20 ? 'disabled' : ''}>${icon('plus')}</button></div>`
    : html`<button class="add" data-more="${item.id}" aria-label="Add ${item.name}">${icon('plus')}Add</button>`;
};
const canOrder = () => table && menu.open;
const control = (item) => !item.available ? html`<span class="sold">Sold out</span>` : canOrder() ? stepper(item) : '';

function drawBar(view) {
  const n = count();
  let out = '';
  // On the menu, a table can always call a waiter, next to the order button.
  const waiter = html`<button class="btn waiter" data-call="waiter">${icon('bell')}<span>Call waiter</span></button>`;
  if (view === 'menu' && canOrder() && n) {
    out = html`<div class="duo">${waiter}<a class="btn main" href="#order"><span class="count">${n}</span><span>View your order</span><span>${money(total())}</span></a></div>`;
  } else if (view === 'menu' && table && mine.length) {
    out = html`<div class="duo">${waiter}<a class="btn blue" href="#status"><span>Track your order</span></a></div>`;
  } else if (view === 'menu' && table) {
    out = html`<div class="duo">${waiter}<button class="btn main" data-begin><span>Place an order</span></button></div>`;
  } else if (view === 'order' && canOrder() && n) {
    out = html`<button class="btn main wide" id="send" ${sending ? 'disabled' : ''}><span>${sending ? 'Sending…' : 'Send order to kitchen'}</span><span>${money(total())}</span></button>`;
  } else if (view === 'status' && table) {
    out = html`<a class="btn main" href="#menu"><span>${orders.length ? 'Order something else' : 'See the menu'}</span></a>`;
  }
  set(bar, out);
}

// ---------- menu ----------
// A drawn picture for a category without a photo, picked from its name.
const PICS = [[/non-veg/i, 'cloche'], [/veg/i, 'leaf'], [/main/i, 'cloche'], [/naan|roti|bread/i, 'bread'], [/dal|papad|raita|stir|rice/i, 'bowl'],
  [/grill|steak/i, 'flame'], [/fish|sea/i, 'fish'], [/burger|sandwich/i, 'burger'], [/side|chips/i, 'fries'], [/soft|juice/i, 'bottle'],
  [/hot drink|coffee|tea/i, 'cup'], [/beer|cider/i, 'mug'], [/wine|champagne/i, 'wine'], [/shisha/i, 'shisha'],
  [/cocktail|mocktail|shooter|spirit|liqu|whisk|gin|vodka|rum/i, 'cocktail']];
const catPic = (name) => icon(PICS.find(([re]) => re.test(name))?.[1] || 'cloche');

const itemRow = (i) => html`<li class="item ${i.available ? '' : 'off'}">
  ${i.image && html`<img src="${i.image}" alt="" loading="lazy" width="64" height="64">`}
  <div class="item-text"><h3>${i.name}</h3>${i.description && html`<p>${i.description}</p>`}<span class="price">${money(i.price)}</span></div>
  <div data-control="${i.id}">${control(i)}</div></li>`;

function drawList() {
  const q = query.trim().toLowerCase();
  const cats = menu.categories.map((c) => ({
    ...c, items: c.items.filter((i) => !q || `${i.name} ${i.description} ${c.name}`.toLowerCase().includes(q)),
  })).filter((c) => c.items.length);
  set($('#list'), cats.length ? html`${cats.map((c) => html`<section class="cat" id="c${c.id}" aria-labelledby="h${c.id}">
      <h2 id="h${c.id}">${c.name}</h2>
      <ul class="list">${c.items.map(itemRow)}</ul></section>`)}`
    : html`<p class="none">Nothing on the menu matches “${query}”. Try a shorter word, like “paneer”.</p>`);
  markCategory();
}

function drawMenu() {
  const cats = menu.categories.filter((c) => c.items.length);
  const [title, info] = codeError ? ['This table code did not work', codeError]
    : !table ? ['Welcome to Atithi', 'Scan the QR code on your table so we know where to bring your food and drinks.']
    : ['Order from your table', 'Choose your food and drinks here. We bring them to you.'];
  set(app, html`
    <header class="hero"><img class="hero-photo" src="/img/hero.webp" alt="">
      <div class="hero-top">${brand}${table && html`<div class="at-table"><button class="scan-btn" data-scan aria-label="Scan a table’s QR code">${icon('camera')}<small>Scan</small></button>${tablePlate()}</div>`}</div>
      <div class="hero-text"><h1>${title}</h1><p class="tagline">Good food · Great taste · Always fresh</p><p>${info}</p>
        <div class="hero-do">${!table && html`<button class="btn main" data-scan>${icon('camera')}Scan your table</button>`}<button class="btn ${table ? 'main' : ''}" id="begin">${canOrder() ? 'Choose your food' : 'See the menu'}</button></div></div></header>
    <div class="inner">
      ${table && !menu.open && html`<p class="notice">We are not taking orders right now. You can still look at the menu.</p>`}
      <nav class="tiles" aria-label="Menu categories">${cats.map((c) => html`<a href="#menu" data-cat="${c.id}">${c.image ? html`<img src="${c.image}" alt="" width="160" height="160">` : html`<span class="blank" aria-hidden="true">${catPic(c.name)}</span>`}${c.name}</a>`)}</nav>
      <label class="search">${icon('search')}<input type="search" id="q" placeholder="Search the menu" aria-label="Search the menu" value="${query}" autocomplete="off"></label>
      <div id="list"></div>
    </div>
    <nav class="strip" aria-label="Jump to a category"><div class="cats">${cats.map((c) => html`<a href="#menu" data-cat="${c.id}">${c.name}</a>`)}</div></nav>`);
  drawList();
  $('#q').addEventListener('input', (e) => { query = e.target.value; drawList(); });
}

function markCategory() {
  if (view() !== 'menu') return;
  $('.strip').classList.toggle('on', $('.tiles').getBoundingClientRect().bottom < 0);
  const heads = [...document.querySelectorAll('.cat')];
  const atEnd = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
  const now = (atEnd && scrollY > 0 ? heads.at(-1) : heads.filter((s) => s.getBoundingClientRect().top < 120).at(-1)) || heads[0];
  for (const a of document.querySelectorAll('.cats a')) {
    const on = now?.id === `c${a.dataset.cat}`;
    if (on === a.hasAttribute('aria-current')) continue;
    a.toggleAttribute('aria-current', on);
    if (on) a.parentElement.scrollTo({ left: a.offsetLeft - 60 });
  }
}
addEventListener('scroll', () => requestAnimationFrame(markCategory), { passive: true });

// ---------- your order ----------
const pageHead = (title, back) => html`<header class="page-head"><a href="${back}" aria-label="Back to the menu">${icon('back')}</a><h1 tabindex="-1">${title}</h1>${tablePlate()}</header>`;

function drawOrder() {
  const ls = lines();
  if (!ls.length) {
    return set(app, html`${pageHead('Your order', '#menu')}<div class="none"><p>Your order is empty.</p><p><a class="btn main" href="#menu">See the menu</a></p></div>`);
  }
  set(app, html`${pageHead('Your order', '#menu')}<div class="wrap narrow">
    ${!menu.open && html`<p class="notice">We are not taking orders right now. Please ask a member of staff.</p>`}
    <ul>${ls.map(({ item, qty, note }) => html`<li class="line">
      <div class="line-top"><div><h2>${item.name}</h2><span class="price">${money(item.price * qty)}</span></div>${stepper(item)}</div>
      ${note
        ? html`<label class="field"><span>Request for this item</span><input data-note="${item.id}" maxlength="140" value="${note}"></label>`
        : html`<button class="link" data-shownote="${item.id}">Add a request, like “no onions”</button>`}
    </li>`)}</ul>
    <p class="total"><span>Total</span><span>${money(total())}</span></p>
    <p class="hint">You pay a member of staff at your table or the counter.</p>
    <label class="field"><span>Your name (optional)</span><input id="customer" maxlength="40" autocomplete="given-name" value="${cart.customer}"></label>
    <label class="field"><span>Allergies or anything else for the kitchen (optional)</span><textarea id="note" maxlength="300">${cart.note}</textarea></label>
    <p class="notice code-note">Have your table code ready: the 4 digits at the bottom of the QR card on your table.</p>
    <p class="error" id="error" role="alert"></p></div>`);
}

// The code is asked for with every order. It is only kept while one order is being sent.
const send = () => {
  if (sending) return;
  if (pin) return placeOrder(pin).catch(() => askCode('Send order', placeOrder));
  askCode('Send order', placeOrder);
};
function remember(order) {
  if (mine.some((m) => m.key === order.key)) return;
  mine.push({ key: order.key, t: Date.now() });
  save(MINE, mine);
  orders.push(order);
}
async function placeOrder(typed) {
  if (sending) return;
  sending = true;
  // Kept until the order is confirmed, so trying again after a lost connection never orders twice.
  cart.key ||= newKey();
  saveCart();
  drawBar('order');
  $('#error').textContent = '';
  let problem = '';
  try {
    // An earlier try may have reached the kitchen even though its answer never reached this phone.
    if (cart.tried && cart.tried !== cart.key) {
      const [sent] = await api('/api/orders/lookup', { keys: [cart.tried] });
      cart.tried = null;
      saveCart();
      if (sent) {
        remember(sent);
        throw Object.assign(new Error(`Your first try did reach the kitchen as order ${sent.number}, for ${money(sent.total)}. Send again only if you want this order as well.`), { status: 409, data: {} });
      }
    }
    cart.tried = cart.key;
    saveCart();
    const order = await api(`/api/table/${code}/orders`, {
      pin: typed, key: cart.key, customer: cart.customer, note: cart.note, total: total(),
      items: lines().map((l) => ({ id: l.item.id, qty: l.qty, note: l.note })),
    });
    pin = '';
    remember(order);
    cart = { items: {}, customer: cart.customer, note: '' };
    saveCart();
    sending = false;
    return location.replace('#status'); // Back goes to the menu, not to an empty order
  } catch (e) {
    if (e.status && e.status < 500) { cart.tried = null; saveCart(); } // a clear no: nothing was ordered
    pin = e.data.pin || e.status === 429 ? '' : typed;
    if (!pin) {
      sending = false;
      drawBar(view());
      throw e; // shown beside the code box
    }
    problem = e.message;
    if (e.status === 409) {
      menu = await api('/api/menu').catch(() => menu);
      dropMissing();
    }
  }
  sending = false;
  if (view() === 'order') {
    drawOrder();
    drawBar('order');
    const el = $('#error');
    if (el) { el.textContent = problem; el.scrollIntoView({ block: 'center' }); }
  }
  toast(problem, true);
}

// ---------- order status, the last page ----------
const STEPS = ['new', 'preparing', 'ready', 'served'];
const STEP_NAMES = ['Sent', 'Cooking', 'Ready', 'Served'];
const HEAD = {
  new: ['The kitchen has your order', 'We will start on it shortly.'],
  preparing: ['Your food is being prepared', 'It will not be long now.'],
  ready: ['Your food is ready', 'We are bringing it to your table.'],
  served: ['Enjoy your meal', 'Ask for the bill below when you are done.'],
  cancelled: ['This order was cancelled', 'Nothing will be charged for it.'],
};

function orderCard(o) {
  const at = STEPS.indexOf(o.status);
  const [title, info] = HEAD[o.status];
  return html`<section class="status" aria-label="Order ${o.number}">
    <div class="plate progress" data-done="${at + 1}"><small>Order</small><b>${o.number}</b></div>
    <h2>${title}</h2><p>${o.paid && o.status === 'served' ? 'This order is paid. Thank you!' : info}</p>
    ${at >= 0 && html`<ol class="steps">${STEPS.map((s, i) => html`<li class="${i <= at ? 'done' : ''}" ${i === at ? 'aria-current=step' : ''}>${STEP_NAMES[i]}</li>`)}</ol>`}
    <ul class="sum">${o.items.map((i) => html`<li><b>${i.qty} ×</b><span>${i.name}${i.note && html`<small>${i.note}</small>`}</span><span>${money(i.price * i.qty)}</span></li>`)}
      <li class="grand"><span>Total</span><span></span><span>${money(o.total)}${o.paid && ' paid'}</span></li></ul>
    ${o.note && html`<p class="hint">For the kitchen: ${o.note}</p>`}
    <p class="hint">Sent at ${time(o.created_at)}</p>
    ${o.status === 'new' && !o.paid && html`<button class="link danger" data-cancel="${o.key}">Cancel this order</button>`}
  </section>`;
}

let drawn = '';
function drawStatus() {
  const list = orders.slice().sort((a, b) => b.created_at - a.created_at);
  const due = list.filter((o) => !o.paid && o.status !== 'cancelled');
  const out = html`${pageHead(list.length > 1 ? 'Your orders' : 'Order status', '#menu')}<div class="wrap narrow">
    ${list.length ? list.map(orderCard) : html`<p class="none">You have not ordered yet. Your order will show here once you send it.</p>`}
    ${due.length > 1 && html`<p class="total"><span>Total for ${plural(due.length, 'order')}</span><span>${money(due.reduce((s, o) => s + o.total, 0))}</span></p>`}
    ${table && html`<div class="actions"><button class="btn" data-call="waiter">${icon('bell')}Call a waiter</button>
      <button class="btn" data-call="bill" ${due.length ? '' : 'disabled'}>${icon('bill')}Ask for the bill</button></div>`}
    <p class="staff-link"><a href="/staff">Staff account</a></p></div>`;
  if (String(out) === drawn && $('.staff-link')) return; // nothing new: leave the page alone
  drawn = String(out);
  set(app, out);
}

async function call(type, typed) {
  await api(`/api/table/${code}/call`, { type, pin: typed, keys: mine.map((m) => m.key) });
  toast(type === 'bill' ? 'We are bringing your bill' : 'A waiter is on the way');
}

async function refreshOrders() {
  if (!mine.length) return;
  try {
    orders = await api('/api/orders/lookup', { keys: mine.map((m) => m.key) });
    if (view() === 'status') { drawStatus(); drawBar('status'); }
  } catch { /* offline for a moment: the next check will catch up */ }
}
setInterval(() => { if (view() === 'status' && !document.hidden) refreshOrders(); }, 5000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && view() === 'status') refreshOrders(); });

// ---------- scanning a table ----------
function moveTo(next) {
  if (next.code === code) return toast(`You are at Table ${next.label}`);
  // The food already chosen, and orders already sent, follow the customer to the new table.
  if (table) {
    if (count()) { save(`cart:${next.code}`, { ...cart, key: null, t: Date.now() }); localStorage.removeItem(CART); }
    const there = load(`orders:${next.code}`, []);
    save(`orders:${next.code}`, [...there, ...mine.filter((m) => !there.some((o) => o.key === m.key))]);
  }
  location.assign(`/t/${next.code}`);
}

// ---------- moving between pages ----------
function view() {
  const h = location.hash.slice(1);
  return table && (h === 'order' || h === 'status') ? h : 'menu';
}
let menuScroll = 0, shown = null;
function show() {
  const v = view();
  ({ menu: drawMenu, order: drawOrder, status: drawStatus })[v]();
  drawBar(v);
  if (shown !== null && v !== shown) {
    scrollTo(0, v === 'menu' ? menuScroll : 0);
    if (v !== 'menu') $('h1').focus({ preventScroll: true });
  }
  shown = v;
  if (v === 'status') refreshOrders();
}
history.scrollRestoration = 'manual';
addEventListener('hashchange', show);
addEventListener('scroll', () => { if (shown === 'menu' && view() === 'menu') menuScroll = scrollY; }, { passive: true });

document.addEventListener('click', async (e) => {
  const b = e.target.closest('button, a');
  if (!b) return;
  const d = b.dataset;
  if (d.cat) {
    e.preventDefault();
    if (query) { query = ''; $('#q').value = ''; drawList(); }
    $(`#c${d.cat}`).scrollIntoView();
    markCategory();
  } else if (d.more || d.less) {
    const id = d.more || d.less;
    change(id, d.more ? 1 : -1);
    const v = view();
    if (v === 'order') drawOrder();
    else set($(`[data-control="${id}"]`), control(itemById(id)));
    drawBar(v);
    $(`[data-${d.less ? 'less' : 'more'}="${id}"]`)?.focus({ preventScroll: true });
  } else if (d.shownote) {
    b.outerHTML = String(html`<label class="field"><span>Request for this item</span><input data-note="${d.shownote}" maxlength="140"></label>`);
    $(`[data-note="${d.shownote}"]`).focus();
  } else if ('scan' in d) {
    openScanner(moveTo);
  } else if (b.id === 'begin' || 'begin' in d) {
    $('.tiles').scrollIntoView({ behavior: 'smooth' });
  } else if (b.id === 'send') {
    send();
  } else if (d.cancel) {
    if (!confirm('Cancel this order?')) return;
    try { await api(`/api/orders/${d.cancel}/cancel`, {}); toast('Order cancelled'); } catch (err) { toast(err.message, true); }
    refreshOrders();
  } else if (d.call) {
    b.disabled = true;
    try {
      await call(d.call);
    } catch (err) {
      if (err.data.pin) askCode(d.call === 'bill' ? 'Ask for the bill' : 'Call a waiter', (typed) => call(d.call, typed));
      else toast(err.message, true);
    }
    setTimeout(() => { b.disabled = false; }, 5000);
  }
});
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.note) cart.items[t.dataset.note].note = t.value;
  else if (t.id === 'customer') cart.customer = t.value;
  else if (t.id === 'note') cart.note = t.value;
  else return;
  cart.key = null;
  saveCart();
});

async function start() {
  try {
    [menu, table] = await Promise.all([
      api('/api/menu'),
      code ? api(`/api/table/${code}`).then((t) => t.label, (e) => { if (e.status !== 404) throw e; codeError = e.message; return null; }) : null,
    ]);
    if (table) dropMissing();
    if (cart.tried) {
      // The page was closed before an answer came back. If the kitchen has the order, show it instead of offering to send it again.
      const [sent] = await api('/api/orders/lookup', { keys: [cart.tried] });
      if (sent) {
        remember(sent);
        cart = cart.tried === cart.key ? { items: {}, customer: cart.customer, note: '' } : { ...cart, tried: null };
        saveCart();
      }
    }
    show();
    refreshOrders();
  } catch (e) {
    set(app, html`<div class="none"><p>${e.message}</p><p><button class="btn main" id="retry">Try again</button></p></div>`);
    $('#retry').onclick = start;
  }
}
start();

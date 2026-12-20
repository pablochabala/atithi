// Shared by the customer and staff pages.
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const put = (v) => (v instanceof Safe ? v.s : Array.isArray(v) ? v.map(put).join('') : v === false || v == null ? '' : esc(v));

// Everything placed in an html`` template is escaped unless it came from html`` itself.
export const html = (parts, ...vals) => new Safe(parts.reduce((out, p, i) => out + put(vals[i - 1]) + p));
export const $ = (sel, el = document) => el.querySelector(sel);
export const set = (el, safe) => { el.innerHTML = String(safe); };

export const money = (ngwee) => `K${ngwee % 100 ? (ngwee / 100).toFixed(2) : (ngwee / 100).toLocaleString('en-ZM')}`;
export const time = (ms) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export async function api(url, body, method) {
  let res, data;
  // Weak signal can leave a request hanging, so give up after 15 seconds and let the person try again.
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 15000);
  try {
    res = await fetch(url, body === undefined && !method ? { signal: stop.signal } : {
      method: method || 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}), signal: stop.signal,
    });
    data = await res.json().catch((e) => { if (stop.signal.aborted) throw e; return {}; });
  } catch {
    throw Object.assign(new Error('The connection dropped. Check your signal and try again.'), { status: 0, data: {} });
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Please try again.'), { status: res.status, data });
  return data;
}

let timer;
export function toast(message, bad = false) {
  const t = $('#toast');
  t.textContent = message;
  t.className = bad ? 'show bad' : 'show';
  clearTimeout(timer);
  timer = setTimeout(() => { t.className = ''; }, bad ? 6000 : 3000);
}

const paths = {
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  back: 'M15 5l-7 7 7 7',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16.5 16.5L21 21',
  close: 'M6 6l12 12M18 6L6 18',
  camera: 'M3.5 8h4L9 5.5h6L16.5 8h4v11h-17zM12 10a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 21h4',
  bill: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  // Category pictures for sections that have no photo
  cloche: 'M3 18h18M5 18a7 7 0 0 1 14 0M12 11V9M10.5 9h3',
  leaf: 'M5 19C5 10 10 5 19 5c0 9-5 14-14 14zM5 19l8-8',
  flame: 'M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-3 2-4 2-6 1 1 2 2 2 3 0-3 0-5 1-7z',
  fish: 'M3 12c3-4 7-5 11-5 3 0 5 2 7 5-2 3-4 5-7 5-4 0-8-1-11-5zM16 11v.5',
  bread: 'M4 15c0-5 4-8 8-8s8 3 8 8c0 2-2 3-4 3H8c-2 0-4-1-4-3zM9 11l1 2M13 10l1 2',
  bowl: 'M3 11h18a9 9 0 0 1-18 0zM9 7.5c0-1 1-2 1-3.5M14 7.5c0-1 1-2 1-3.5',
  burger: 'M4 11a8 5.5 0 0 1 16 0zM3.5 14h17M5 17h14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z',
  fries: 'M6 10h12l-1.5 10h-9zM8 10V4.5M11 10V3.5M14 10V4.5M16.5 10V5.5',
  bottle: 'M10 3h4v3l1.5 3v11h-7V9L10 6zM8.5 13h7',
  cup: 'M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 10h1.5a2 2 0 0 1 0 4H16M8.5 3.5v3M12 3.5v3',
  cocktail: 'M5 4h14l-7 8zM12 12v8M8.5 20h7M8 7h8',
  mug: 'M6 8h9v12H6zM15 11h2.5a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5H15M6 8a2.5 2.5 0 0 1 4.5-1.5A2.5 2.5 0 0 1 15 8',
  wine: 'M8 3h8l-.5 6a3.5 3.5 0 0 1-7 0zM12 12.5V20M8.5 20h7',
  shisha: 'M9 21h6M10 21v-6h4v6M8 15h8M12 15v-5M10 10h4M12 10c0-2 3-3 2-6',
};
export const brand = html`<span class="brand"><img src="/img/mark.webp" alt="" width="46" height="46"><span>Atithi<small>Taste of town</small></span></span>`;
export const icon = (n) => new Safe(`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[n]}"/></svg>`);

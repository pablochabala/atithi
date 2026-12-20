// Asks for the code printed on the table's QR card.
import { html, $, set, icon } from './common.js';

// Stays open until submit(code) succeeds, showing what went wrong beside the box.
export function askCode(action, submit) {
  const box = document.createElement('dialog');
  box.className = 'scan';
  box.setAttribute('aria-labelledby', 'code-title');
  set(box, html`<div class="scan-head"><h2 id="code-title">Enter your table code</h2><button id="code-close" aria-label="Close">${icon('close')}</button></div>
    <form novalidate><label for="code">Type the 4 digits at the bottom of the QR card on your table.</label>
      <input id="code" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" aria-describedby="code-error" autofocus>
      <p class="error" id="code-error" role="alert"></p>
      <button class="btn main">${action}</button></form>`);
  document.body.append(box);
  const input = $('#code', box), error = $('#code-error', box), button = $('.btn', box);
  input.oninput = () => { input.value = input.value.replace(/\D/g, ''); error.textContent = ''; };
  $('form', box).onsubmit = async (e) => {
    e.preventDefault();
    if (button.disabled) return;
    if (input.value.length !== 4) { error.textContent = 'Type all 4 digits.'; return input.focus(); }
    button.disabled = true;
    button.textContent = 'Sending…';
    try {
      await submit(input.value);
      box.close();
    } catch (err) {
      error.textContent = err.message;
      button.disabled = false;
      button.textContent = action;
      input.select();
      input.focus();
    }
  };
  const close = () => box.close();
  addEventListener('hashchange', close);
  box.addEventListener('close', () => { removeEventListener('hashchange', close); box.remove(); });
  $('#code-close', box).onclick = close;
  box.showModal();
}

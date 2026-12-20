// Reads a table's QR code with the phone's camera. Pictures stay on the phone: nothing is uploaded.
import { html, $, set, api, icon } from './common.js';

const WIDTH = 720; // enough detail to read a code, small enough for older phones
let reader;
const loadReader = () => reader ||= new Promise((ok, fail) => {
  const s = document.createElement('script');
  s.src = '/jsQR.js';
  s.onload = () => ok(window.jsQR);
  s.onerror = () => { reader = null; s.remove(); fail(new Error('The scanner did not load. Check your connection and try again.')); };
  document.head.append(s);
});

// Only the table code is used. A scanned link is never opened, so a stranger's QR code cannot send anyone elsewhere.
export const tableCode = (text) => {
  try { return new URL(text).pathname.match(/^\/t\/([a-z0-9]+)\/?$/i)?.[1] || null; } catch { return null; }
};

const PHONE = 'You can also close this page and scan the code with your phone’s own camera app.';
const cameraProblem = (e) => ({
  NotAllowedError: `The camera is blocked. Allow the camera for this site in your browser settings, then try again. ${PHONE}`,
  NotFoundError: 'No camera was found on this device.',
  NotReadableError: 'Another app is using the camera. Close it, then try again.',
})[e.name] || (e.name === 'Error' ? e.message : `The camera could not start. ${PHONE}`);

// Calls found({ code, label }) once a working table code has been read.
export function openScanner(found) {
  const box = document.createElement('dialog');
  box.className = 'scan';
  box.setAttribute('aria-labelledby', 'scan-title');
  set(box, html`<div class="scan-head"><h2 id="scan-title">Scan your table</h2><button id="scan-close" aria-label="Close the camera">${icon('close')}</button></div>
    <div class="scan-view"><video muted playsinline></video><span class="scan-frame" aria-hidden="true"></span></div>
    <p id="scan-say" role="status"></p><button class="btn main" id="scan-retry" hidden>Try again</button>`);
  document.body.append(box);

  const video = $('video', box), retry = $('#scan-retry', box);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let stream, open = true, rejected = '';
  const say = (text) => { const p = $('#scan-say', box); if (p.textContent !== text) p.textContent = text; };
  const stop = () => { stream?.getTracks().forEach((t) => t.stop()); stream = null; box.classList.remove('live'); };

  async function start() {
    retry.hidden = true;
    say('Starting the camera…');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error(`This browser cannot use the camera here. ${PHONE}`);
      const [got, read] = await Promise.allSettled([
        navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1280 } } }), loadReader(),
      ]);
      stream = got.value;
      if (!open) return stop();
      if (got.reason || read.reason) throw got.reason || read.reason;
      video.srcObject = stream;
      await video.play();
      box.classList.add('live');
      say('Point the camera at the QR code on your table.');
      look(read.value);
    } catch (e) {
      stop();
      if (!open) return;
      say(cameraProblem(e));
      retry.hidden = false;
    }
  }

  async function look(jsQR) {
    while (open && stream) {
      if (video.videoWidth) {
        const scale = Math.min(1, WIDTH / video.videoWidth);
        canvas.width = video.videoWidth * scale;
        canvas.height = video.videoHeight * scale;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const text = jsQR(data, width, height, { inversionAttempts: 'dontInvert' })?.data;
        if (text && text !== rejected && await use(text)) return;
      }
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  // True when the code belongs to a table, which ends the scan.
  async function use(text) {
    const code = tableCode(text);
    if (!code) {
      rejected = text;
      say('That is not a table code. Scan the QR code on your table.');
      return false;
    }
    say('Finding your table…');
    try {
      const { label } = await api(`/api/table/${code}`);
      if (!open) return true;
      box.close();
      found({ code, label });
      return true;
    } catch (e) {
      if (e.status === 404) rejected = text; // anything else, such as a lost connection, is worth trying again
      else await new Promise((r) => setTimeout(r, 1500));
      say(e.message);
      return false;
    }
  }

  box.addEventListener('close', () => { open = false; stop(); box.remove(); });
  $('#scan-close', box).onclick = () => box.close();
  retry.onclick = start;
  box.showModal();
  start();
}

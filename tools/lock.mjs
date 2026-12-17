// Password-protects a case study page (Ro, 17 Dec 2026).
//
//   LOCK_PASSWORD=... node tools/lock.mjs projectlegaldoc projectclimate
//
// The readable source of each page lives OUTSIDE this public repo, in
// ~/Documents/Portfolio/locked-src/<page>.html. Edit it there, then run this.
// Images it uses are kept in locked-src/img/ (not served). The script takes that page's <main class="case">, puts its images inside it
// as data URIs, encrypts it with AES-GCM (key from the password via PBKDF2,
// SHA-256, 600,000 rounds) and writes <page>.html here with only the
// ciphertext and a password form. The browser decrypts it with Web Crypto.
// The password is never written to any file.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { webcrypto as crypto } from 'node:crypto';
import { homedir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = process.env.LOCK_SRC || join(homedir(), 'Documents/Portfolio/locked-src');
const PASSWORD = process.env.LOCK_PASSWORD;
const ROUNDS = 600000;
if (!PASSWORD) { console.error('Set LOCK_PASSWORD.'); process.exit(1); }

const b64 = (buf) => Buffer.from(buf).toString('base64');

async function encrypt(text) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(PASSWORD), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ROUNDS, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text));
  return { salt: b64(salt), iv: b64(iv), data: b64(data), rounds: ROUNDS };
}

const LOCK_ICON = '<svg class="icon" viewBox="0 -960 960 960" aria-hidden="true" focusable="false"><path d="M240-80q-33 0-56.5-23.5T160-160v-400q0-33 23.5-56.5T240-640h40v-80q0-83 58.5-141.5T480-920q83 0 141.5 58.5T680-720v80h40q33 0 56.5 23.5T800-560v400q0 33-23.5 56.5T720-80H240Zm0-80h480v-400H240v400Zm240-120q33 0 56.5-23.5T560-360q0-33-23.5-56.5T480-440q-33 0-56.5 23.5T400-360q0 33 23.5 56.5T480-280ZM360-640h240v-80q0-50-35-85t-85-35q-50 0-85 35t-35 85v80Z"/></svg>';

for (const name of process.argv.slice(2)) {
  let html = readFileSync(join(SRC, `${name}.html`), 'utf8');
  const start = html.indexOf('<main class="case">');
  const end = html.indexOf('</main>', start);
  if (start < 0 || end < 0) throw new Error(`${name}: no <main class="case">`);
  let inner = html.slice(start + '<main class="case">'.length, end);
  // Images go inside the encrypted content, so they are not served as files.
  inner = inner.replace(/src="(assets\/img\/[^"?]+)(\?[^"]*)?"/g, (m, p) => {
    const type = p.endsWith('.png') ? 'image/png' : p.endsWith('.jpg') ? 'image/jpeg' : 'image/webp';
    const kept = join(SRC, 'img', p.split('/').pop());
    return `src="data:${type};base64,${b64(readFileSync(existsSync(kept) ? kept : join(ROOT, p)))}"`;
  });
  // The reveal animation only watches elements present at load.
  inner = inner.replace(/\s+data-reveal(="[^"]*")?/g, '');
  const box = await encrypt(inner);
  const lock = `<main class="case case--locked" id="locked" data-lock='${JSON.stringify(box)}'>
    <section class="lock">
      <p class="case__eyebrow">${LOCK_ICON} Password protected</p>
      <h1 class="lock__title">This case study is password protected.</h1>
      <p class="lock__text">It covers client work that isn’t public. Ask Ro for access: <a class="link" href="mailto:rowenabaulch@outlook.com">rowenabaulch@outlook.com</a></p>
      <form class="lock__form" autocomplete="off">
        <label class="lock__label" for="lock-pass">Password</label>
        <div class="lock__row">
          <input class="lock__input" id="lock-pass" type="password" autocomplete="current-password" required>
          <button class="lock__go" type="submit">Open</button>
        </div>
        <p class="lock__error" role="alert" hidden>That password didn’t work. Check it and try again.</p>
      </form>
    </section>
  </main>
  <script>
  (function () {
    var main = document.getElementById('locked');
    var box = JSON.parse(main.getAttribute('data-lock'));
    var form = main.querySelector('.lock__form'), input = main.querySelector('.lock__input'), err = main.querySelector('.lock__error');
    function bytes(s) { return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); }
    function open(pass) {
      var enc = new TextEncoder();
      return crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey']).then(function (base) {
        return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: bytes(box.salt), iterations: box.rounds, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
      }).then(function (key) {
        return crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(box.iv) }, key, bytes(box.data));
      }).then(function (plain) {
        main.className = 'case';
        main.removeAttribute('data-lock');
        main.innerHTML = new TextDecoder().decode(plain);
        try { localStorage.setItem('case-pass', pass); } catch (e) {}
      });
    }
    form.addEventListener('submit', function (ev) {
      ev.preventDefault(); err.hidden = true;
      open(input.value).catch(function () { err.hidden = false; input.select(); });
    });
    var saved = null;
    try { saved = localStorage.getItem('case-pass'); } catch (e) {}
    if (saved) open(saved).catch(function () { try { localStorage.removeItem('case-pass'); } catch (e) {} });
  })();
  </script>`;
  html = html.slice(0, start) + lock + html.slice(end + '</main>'.length);
  // Keep it out of search.
  if (!html.includes('name="robots"')) html = html.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n  <meta name="robots" content="noindex, nofollow">');
  writeFileSync(join(ROOT, `${name}.html`), html);
  console.log(`${name}.html locked (${Math.round(box.data.length / 1024)} KB)`);
}

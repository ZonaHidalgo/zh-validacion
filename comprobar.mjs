import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const dominio = 'https://zonahidalgo.github.io';
const base = dominio + '/zh-validacion/';
const acceso = base + 'admin/';
const estable = '64414ac779330755c862a030f56b4613ae578377fa73e3d2fcf32b5eeb19d0bf';

async function obtener(url, estado = 200) {
  const r = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  assert.equal(r.status, estado, 'Estado HTTP inesperado en ' + url);
  return r.text();
}

// Comparar solo el documento. No ejecutar scripts ni el contador de la portada.
const portada = await obtener(dominio + '/zona-hidalgo/');
assert.equal(createHash('sha256').update(portada).digest('hex'), estable);
await obtener(base, 404);
const html = await obtener(acceso);
assert(html.includes("default-src 'none'; script-src 'self'") && html.includes("form-action 'none'"));
const recurso = html.match(/src="(\/zh-validacion\/_astro\/admin\.[\w.-]+\.js)"/);
assert(recurso);
const js = await obtener(dominio + recurso[1]);
assert(js.includes('zh-temporal-editor-v1-code-verifier') && !js.includes('zh-editor-v1'));
for (const texto of ['Usa un enlace HTTPS', 'Usa horas y minutos', 'Demasiados intentos'])
  assert(js.includes(texto));
if (process.env.GITHUB_EVENT_NAME === 'push')
  assert(js.includes('QA-F6') && js.includes('exactamente dos'));
assert(js.includes(acceso) && /sb_publishable_[\w-]{20,}/.test(js));
assert(!/sb_secret_[a-zA-Z0-9_-]+|sbp_[\w-]{20,}|eyJ[\w-]+\.eyJ[\w-]+\.|PRIVATE KEY-----|[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(html + js));
console.log('Mantenimiento idéntico, raíz temporal sin portada, HTML y módulo del panel verificados.');

const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const width of [390, 1440]) {
    const p = await browser.newPage({
      viewport: { width, height: 850 },
      isMobile: width === 390, hasTouch: width === 390, serviceWorkers: 'block',
    });
    let errores = 0;
    p.on('pageerror', () => errores++);
    p.on('response', (r) => { if (!r.ok()) errores++; });
    await p.route('**/*', (r) => {
      const req = r.request();
      if (req.method() === 'GET' && (req.url() === acceso || req.url().startsWith(base + '_astro/')))
        return r.continue();
      errores++;
      return r.abort();
    });
    await p.addInitScript(() => {
      sessionStorage.setItem('zh-editor-v1', 'control');
      localStorage.setItem('zh-editor-v1-code-verifier', 'control');
    });
    const respuesta = await p.goto(acceso);
    assert.equal(respuesta.status(), 200);
    assert.equal(p.url(), acceso);
    await p.getByRole('button', { name: 'Iniciar sesión' }).waitFor({ timeout: 8000 });
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.getByRole('button', { name: 'Olvidé mi contraseña' }).click({ timeout: 5000 });
    await p.getByRole('button', { name: 'Enviar enlace' }).waitFor({ timeout: 5000 });
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      document.querySelector('meta[name=robots]').content.includes('noindex') &&
      document.querySelector('meta[name=referrer]').content === 'no-referrer' &&
      sessionStorage.getItem('zh-editor-v1') === 'control' &&
      localStorage.getItem('zh-editor-v1-code-verifier') === 'control'));
    // Interceptar antes del envío. El resto de los destinos externos sigue bloqueado.
    const email = p.locator('input[type=email]');
    const enviar = p.getByRole('button', { name: 'Enviar enlace' });
    await email.fill('incompleto');
    await enviar.click();
    assert(await email.evaluate(el => !el.validity.valid));
    let liberar;
    const pausa = new Promise(resolve => { liberar = resolve; });
    let solicitudes = 0;
    await p.route('**/auth/v1/recover**', async ruta => {
      assert.equal(ruta.request().method(), 'POST');
      solicitudes++;
      await pausa;
      await ruta.fulfill({ json: {}, headers: { 'Access-Control-Allow-Origin': dominio } });
    });
    await p.emulateMedia({ reducedMotion: width === 390 ? 'reduce' : 'no-preference' });
    await email.fill('prueba@example.invalid');
    await enviar.click();
    const capa = p.locator('#precarga[data-variante="blanca"]');
    try {
      await capa.waitFor({ state: 'visible', timeout: 5000 });
      assert.equal(solicitudes, 1);
      assert(await capa.evaluate(el => el.querySelector('img').naturalWidth > 0));
      const movimiento = await capa.evaluate(el => el.querySelector('path').getAnimations().length);
      assert(width === 390 ? movimiento === 0 : movimiento > 0);
    } finally {
      liberar();
    }
    await capa.waitFor({ state: 'hidden', timeout: 4000 });
    await p.getByText(/Si la cuenta/).waitFor({ timeout: 5000 });
    assert.equal(errores, 0);
    await p.close();
    console.log(width, 'Acceso y recuperación sin envío, desbordamientos ni solicitudes externas.');
  }
} finally {
  await browser.close();
}

// Se ejecuta dentro de la copia de trabajo de la candidata. No publica ni consulta Supabase.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const ruta = '/zh-validacion/';
export const retorno = 'https://zonahidalgo.github.io' + ruta + 'admin/';
export const candidato = '70464b300531d4baec91439bc04287e1119f5449';

export async function preparar(destino, clave) {
  assert(/^sb_publishable_[A-Za-z0-9_-]{20,150}$/.test(clave), 'Se requiere la clave publicable.');
  mkdirSync('dist-privada', { recursive: true });
  const sitio = mkdtempSync(join(process.cwd(), 'dist-privada', 'solo-panel-'));
  try {
    execFileSync(
      process.execPath,
      ['node_modules/astro/bin/astro.mjs', 'build', '--base', ruta, '--outDir', sitio],
      {
        stdio: 'inherit',
        env: {
          ...process.env,
          ASTRO_TELEMETRY_DISABLED: '1',
          PUBLIC_VISTA_PRIVADA: '',
          PUBLIC_QA_F6: process.env.ZH_QA === '1' ? '1' : '',
          PUBLIC_SUPABASE_ANON_KEY: '',
          PUBLIC_SUPABASE_PUBLISHABLE_KEY: clave,
        },
      },
    );
    const archivos = new Map();
    const html = readFileSync(join(sitio, 'admin/index.html'), 'utf8');
    assert(html.includes('noindex,nofollow') && html.includes('no-referrer'));
    assert(
      html.includes("default-src 'none'; script-src 'self';") &&
        html.includes("form-action 'none'"),
    );
    assert(!html.includes('/zona-hidalgo/') && !html.includes('data-espera'));
    const recursos = new Set();
    function incluir(url) {
      assert(/^\/zh-validacion\/_astro\/[\w.-]+\.(js|css|webp|woff2)$/.test(url));
      recursos.add(url.slice(ruta.length));
    }
    for (const m of html.matchAll(/(?:src|href|data-fondo)="([^"]+)"/g)) incluir(m[1]);
    // Solo el árbol del módulo administrativo. No copiar _astro completo.
    for (const nombre of recursos) {
      const archivo = join(sitio, nombre);
      if (nombre.endsWith('.js')) {
        assert(nombre.startsWith('_astro/admin.'));
        const compilado = await build({
          entryPoints: [archivo],
          bundle: true,
          write: false,
          format: 'esm',
          legalComments: 'inline',
          minify: true,
          platform: 'browser',
        });
        assert.equal(compilado.outputFiles.length, 1);
        // El origen es compartido. Separar también el canal del SDK y el verificador
        // PKCE evita colisiones involuntarias con una futura sesión del sitio definitivo.
        const claves = ['zh-editor-v1', 'zh-cambio-pendiente', 'zh-aviso-cierre'];
        let js = compilado.outputFiles[0].text;
        for (const k of claves) {
          assert(js.includes(k), 'Revisar las claves del panel fijado');
          js = js.replaceAll(k, 'zh-temporal-' + k.slice(3));
        }
        assert(!claves.some((k) => js.includes(k)));
        js =
          `if(self!==top||location.origin+location.pathname!==${JSON.stringify(retorno)})throw Error("Ruta de activación incorrecta");\n` +
          js;
        assert(js.includes(clave) && js.includes('xqakbslqwrujbiezzvqm.supabase.co'));
        assert.equal(js.includes('QA-F6'), process.env.ZH_QA === '1', 'Modo de QA incorrecto');
        archivos.set(nombre, js);
      } else {
        const datos = readFileSync(archivo);
        if (nombre.endsWith('.css')) {
          if (!nombre.startsWith('_astro/admin.')) {
            assert(nombre.startsWith('_astro/portada.') && datos.toString().includes('#precarga'));
          }
          for (const m of datos.toString().matchAll(/url\(["']?([^"')]+)["']?\)/g)) if (m[1] !== '#oro') incluir(m[1]);
        }
        archivos.set(nombre, datos);
      }
    }
    assert.deepEqual([...recursos].map((r) => r.split('.').at(-1)).sort(), [
      'css',
      'css',
      'js',
      'webp',
      'webp',
      'woff2',
    ]);
    archivos.set('admin/index.html', html);
    archivos.set('archivo-OFL.txt', readFileSync(join(sitio, 'archivo-OFL.txt')));
    for (const [nombre, datos] of archivos) {
      if (/\.(woff2|webp)$/.test(nombre)) continue;
      const texto = datos.toString();
      assert(
        !/sb_secret_[\w-]{10,}|sbp_[\w-]{20,}|eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+|PRIVATE KEY-----|sb_publishable_local|zh-publica|api\.counterapi\.dev/.test(
          texto,
        ),
      );
      assert((texto.match(/sb_publishable_[\w-]{20,}/g) ?? []).every((k) => k === clave));
    }
    // Nunca mezclar la entrega con un directorio anterior.
    mkdirSync(destino);
    for (const d of ['admin', '_astro']) mkdirSync(join(destino, d));
    for (const [nombre, datos] of archivos)
      writeFileSync(join(destino, nombre), datos, { flag: 'wx' });
    console.log('Artefacto exclusivo del panel, ocho archivos. Retorno previsto', retorno);
  } finally {
    rmSync(sitio, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), candidato);
  await preparar('dist', process.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY);
}

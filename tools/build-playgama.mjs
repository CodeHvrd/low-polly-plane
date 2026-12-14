/**
 * PAPERCRASH / FLY OR CRASH — tools/build-playgama.mjs
 * ============================================================
 * Genera un paquete `.zip` autocontenido listo para subir a Playgama.com
 * (y distribuir a portales web, mobile, Telegram y YouTube Playables).
 *
 * Qué hace:
 *   1. Copia únicamente los archivos de runtime a `dist/playgama/`
 *      (index.html, style.css, playgama-bridge-config.json, js/, assets/, fonts/, icons/).
 *   2. Inyecta el script oficial de Playgama Bridge v2 como PRIMER <script>
 *      en <head> (sin async) + flag `window.__PLAYGAMA_BUILD__ = true`.
 *   3. Elimina el `<link rel="manifest">` innecesario dentro de iframes.
 *   4. Valida automáticamente el checklist de moderación de Playgama:
 *      - index.html y playgama-bridge-config.json en la raíz
 *      - JSON de configuración válido
 *      - Todos los nombres de archivo estrictamente ASCII latinos
 *      - Tamaño total < 300 MB
 *   5. Empaqueta `dist/FlyOrCrash-Playgama-v<BUILD>.zip` con `index.html` en la raíz.
 *
 * Uso:
 *   node tools/build-playgama.mjs
 * ============================================================
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, relative, resolve } from 'node:path';
import { BUILD } from '../js/core/version.js';

const ROOT = resolve(import.meta.dirname, '..');
const DIST_DIR = join(ROOT, 'dist');
const STAGE_DIR = join(DIST_DIR, 'playgama');
const ZIP_NAME = `FlyOrCrash-Playgama-v${BUILD}.zip`;
const ZIP_PATH = join(DIST_DIR, ZIP_NAME);

const BRIDGE_SCRIPT_TAG =
  '  <script src="https://bridge.playgama.com/v2/stable/playgama-bridge.js"></script>\n' +
  '  <script>window.__PLAYGAMA_BUILD__ = true;</script>';

const RUNTIME_FILES = [
  'style.css',
  'playgama-bridge-config.json',
];

const RUNTIME_DIRS = [
  'js',
  'assets',
  'fonts',
  'icons',
];

function walkFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else out.push(full);
  }
  return out;
}

function main() {
  console.log(`\n=== Build Playgama — Fly or Crash v.${BUILD} ===`);

  const configPath = join(ROOT, 'playgama-bridge-config.json');
  if (!existsSync(configPath)) {
    throw new Error('Falta playgama-bridge-config.json en la raíz del proyecto.');
  }
  // Validar JSON antes de empaquetar
  JSON.parse(readFileSync(configPath, 'utf8'));

  // 1) Limpiar carpeta de staging
  rmSync(STAGE_DIR, { recursive: true, force: true });
  mkdirSync(STAGE_DIR, { recursive: true });

  // 2) Preparar index.html para Playgama (Bridge como primer script en <head>)
  let html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  html = html.replace(/^\s*<link rel="manifest"[^>]*>\r?\n?/m, '');

  if (!/<head[^>]*>/i.test(html)) {
    throw new Error('No se encontró etiqueta <head> en index.html');
  }
  html = html.replace(/<head[^>]*>/i, (match) => `${match}\n${BRIDGE_SCRIPT_TAG}`);
  writeFileSync(join(STAGE_DIR, 'index.html'), html, 'utf8');

  // 3) Copiar archivos y carpetas de runtime
  for (const f of RUNTIME_FILES) {
    const src = join(ROOT, f);
    if (!existsSync(src)) throw new Error(`Falta archivo requerido: ${f}`);
    cpSync(src, join(STAGE_DIR, f));
  }

  for (const d of RUNTIME_DIRS) {
    const src = join(ROOT, d);
    if (!existsSync(src)) continue;
    cpSync(src, join(STAGE_DIR, d), { recursive: true });
  }

  // 3b) Eliminar URLs externas en el build de Playgama (requisito 1.2.5):
  //     reemplazar apiClient.js por stub 100% offline y limpiar referencia a Google GSI en Game.js.
  const offlineApiStub = `export function getStoredAuth(){return {displayName:'Pilot',provider:'guest'};}
export async function initRemoteBackend(){return {online:false,reason:'playgama'};}
export async function startRemoteRun(){return null;}
export async function submitRemoteRun(){return {ok:false};}
export async function fetchGlobalLeaderboard(){return null;}
export function getGoogleClientId(){return null;}
export async function updatePilotDisplayName(){return {ok:false};}
export async function registerLocalUser(){return {ok:false};}
export async function loginLocalUser(){return {ok:false};}
export async function loginGoogleToken(){return {ok:false};}
export async function switchToFreshGuest(){return {ok:true};}
export async function fetchCloudProfile(){return null;}
export async function syncCloudProfile(){return {ok:false};}
export function reportRunTelemetry(){}
export function reportTelemetryEvent(){}
export async function fetchAdminAnalytics(){return {ok:false};}
`;
  writeFileSync(join(STAGE_DIR, 'js', 'net', 'apiClient.js'), offlineApiStub, 'utf8');

  const stagedGamePath = join(STAGE_DIR, 'js', 'game', 'Game.js');
  let stagedGame = readFileSync(stagedGamePath, 'utf8');
  stagedGame = stagedGame.replace(/https:\/\/accounts\.google\.com\/gsi\/client/g, '');
  writeFileSync(stagedGamePath, stagedGame, 'utf8');

  // 4) Validaciones de moderación de Playgama
  const files = walkFiles(STAGE_DIR);
  const nonAscii = [];
  let totalBytes = 0;

  for (const f of files) {
    const rel = relative(STAGE_DIR, f).replace(/\\/g, '/');
    if (/[^\x20-\x7E]/.test(rel)) nonAscii.push(rel);
    totalBytes += statSync(f).size;
  }

  if (nonAscii.length) {
    throw new Error(`Archivos con caracteres no latinos detectados: ${nonAscii.join(', ')}`);
  }

  const totalMb = totalBytes / (1024 * 1024);
  if (totalMb >= 300) {
    throw new Error(`El paquete supera el límite de 300 MB (${totalMb.toFixed(1)} MB)`);
  }

  // Verificar orden de script de Bridge en index.html generado
  const firstScriptMatch = html.match(/<script\b[^>]*>/i);
  if (!firstScriptMatch || !firstScriptMatch[0].includes('playgama-bridge.js')) {
    throw new Error('playgama-bridge.js debe ser el primer <script> de index.html');
  }

  console.log(`  ✓ archivos empaquetados: ${files.length} (${totalMb.toFixed(2)} MB sin comprimir)`);
  console.log('  ✓ index.html y playgama-bridge-config.json en la raíz');
  console.log('  ✓ playgama-bridge.js es el primer <script> en <head>');
  console.log('  ✓ todos los nombres de archivo son ASCII latinos');

  // 5) Crear archivo ZIP con index.html en la raíz
  if (existsSync(ZIP_PATH)) rmSync(ZIP_PATH, { force: true });

  if (process.platform === 'win32') {
    const psCmd = `Compress-Archive -Path '${STAGE_DIR}\\*' -DestinationPath '${ZIP_PATH}' -Force`;
    execFileSync('powershell.exe', ['-NoProfile', '-Command', psCmd], { stdio: 'inherit' });
  } else {
    execFileSync('zip', ['-r', '-q', ZIP_PATH, '.'], { cwd: STAGE_DIR, stdio: 'inherit' });
  }

  const zipMb = statSync(ZIP_PATH).size / (1024 * 1024);
  console.log(`\n✓ ZIP listo para subir a Playgama:\n  ${ZIP_PATH} (${zipMb.toFixed(2)} MB)\n`);
}

main();

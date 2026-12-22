/**
 * Instala o APK no emulador ligado, pareia com um servidor web de verdade (banco fictício) e confere
 * a sincronização nos dois sentidos. Uso, da raiz, com a web já compilada (`npm run build`):
 *   node apps/mobile/ci/e2e-android.mjs caminho/do/app.apk
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@libsql/client';

const APP = 'io.github.jpsdm.finanzas';
const apk = resolve(process.argv[2]);
const shots = resolve('out/telas');
const dbFile = resolve('data/e2e.db');
const KEY = 'ab'.repeat(32);
const PORT = 3217;

const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8', maxBuffer: 32e6 });
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const step = (message) => console.log(`> ${message}`);

let server;
function startServer() {
  server = spawn(process.execPath, [resolve('node_modules/next/dist/bin/next'), 'start', '-H', '127.0.0.1', '-p', String(PORT)], {
    cwd: resolve('apps/web'),
    env: { ...process.env, FINANZAS_DB: `file:${dbFile}`, PLUGGY_CLIENT_ID: '', PLUGGY_CLIENT_SECRET: '', AI_API_KEY: '', AI_MODEL: '', AI_BASE_URL: '' },
    stdio: 'inherit',
  });
}
const stopServer = () => new Promise((done) => (server.exitCode === null ? (server.once('exit', done), server.kill()) : done()));

async function until(what, check, seconds = 60) {
  for (let i = 0; i < seconds; i++) {
    const value = await check().catch(() => undefined);
    if (value) return value;
    await sleep(1000);
  }
  throw new Error(`não aconteceu: ${what}`);
}

/** Centro do primeiro elemento cujo texto ou descrição é o procurado. */
async function find(label) {
  return until(`aparecer "${label}" na tela`, async () => {
    adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml');
    const xml = adb('shell', 'cat', '/sdcard/ui.xml');
    const nodes = (xml.match(/<node [^>]*>/g) ?? []).map((node) => {
      const attr = (name) => node.match(new RegExp(` ${name}="([^"]*)"`))?.[1] ?? '';
      return { labels: [attr('text'), attr('content-desc')].map((t) => t.toLowerCase()), bounds: attr('bounds') };
    });
    const wanted = label.toLowerCase();
    // o texto exato primeiro: "Copiar" é o botão, não o título "Copiar os dados…"
    const node = nodes.find((n) => n.labels.includes(wanted)) ?? nodes.find((n) => n.labels.some((t) => t.startsWith(wanted)));
    if (!node) return;
    const [x1, y1, x2, y2] = node.bounds.match(/\d+/g).map(Number);
    return [(x1 + x2) / 2, (y1 + y2) / 2];
  });
}
const tap = async (label) => {
  const [x, y] = await find(label);
  adb('shell', 'input', 'tap', String(Math.round(x)), String(Math.round(y)));
  await sleep(800);
};
const type = async (text) => {
  adb('shell', 'input', 'text', text.replaceAll(' ', '%s'));
  await sleep(500);
};
const back = async () => {
  adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
  await sleep(1000);
};
const syncNow = async () => {
  await tap('Mais');
  await tap('Sincronizar com o computador');
  await tap('Sincronizar agora');
};
const hideKeyboard = async () => {
  if (/mInputShown=true/.test(adb('shell', 'dumpsys', 'input_method'))) adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
  await sleep(800);
};
const shot = (name) => writeFileSync(`${shots}/${name}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 32e6 }));

async function main() {
  mkdirSync(shots, { recursive: true });
  mkdirSync('data', { recursive: true });
  for (const suffix of ['', '-wal', '-shm']) rmSync(dbFile + suffix, { force: true });

  step('preparando o computador com dados fictícios');
  startServer();
  await until('o servidor subir', async () => (await fetch(`http://127.0.0.1:${PORT}/configuracoes`)).ok);
  await stopServer();
  const pc = createClient({ url: `file:${dbFile}` });
  await pc.execute('CREATE TABLE IF NOT EXISTS sync_pairing (id INTEGER PRIMARY KEY CHECK (id = 1), key TEXT NOT NULL, host TEXT)');
  await pc.execute({ sql: 'INSERT INTO sync_pairing VALUES (1, ?, NULL)', args: [KEY] });
  await pc.execute("INSERT INTO accounts (id, name, kind) VALUES (1, 'Conta Exemplo', 'account')");
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  await pc.execute({ sql: "INSERT INTO entries (id, type, description, amount_cents, date, account_id, paid) VALUES (1, 'expense', 'Mercado Exemplo', 4590, ?, 1, 1)", args: [today] });
  // histórico de meses anteriores, grande o bastante para a primeira cópia ser um teste de verdade
  const [{ id: category }] = (await pc.execute("SELECT id FROM categories WHERE type = 'expense' AND parent_id IS NULL ORDER BY id LIMIT 1")).rows;
  const month = today.slice(0, 7);
  const history = [];
  for (let i = 0; i < 3000; i++) {
    const date = `${2024 + Math.floor(i / 1500)}-${String((i % 11) + 1).padStart(2, '0')}-10`;
    history.push({ sql: "INSERT INTO entries (id, type, description, amount_cents, date, account_id, category_id, paid) VALUES (?, 'expense', ?, ?, ?, 1, ?, 1)", args: [100 + i, `Compra Exemplo ${i}`, 100 + (i % 90), date, category] });
    history.push({ sql: "INSERT INTO bank_transactions (pluggy_id, account_id, date, amount_cents, description, status, entry_id) VALUES (?, 1, ?, ?, 'x', 'POSTED', ?)", args: [`e2e-${i}`, date, -100 - (i % 90), 100 + i] });
  }
  await pc.batch(history, 'write');
  await pc.execute({ sql: 'INSERT INTO budgets (category_id, month, limit_cents) VALUES (?, ?, 20000)', args: [category, month] });
  await pc.execute({ sql: 'UPDATE entries SET category_id = ? WHERE id = 1', args: [category] });
  startServer();
  await until('o servidor voltar', async () => (await fetch(`http://127.0.0.1:${PORT}/configuracoes`)).ok);

  step('instalando e abrindo o app');
  adb('install', '-r', apk);
  adb('shell', 'pm', 'clear', APP);
  adb('logcat', '-c');
  adb('shell', 'monkey', '-p', APP, '-c', 'android.intent.category.LAUNCHER', '1');
  await find('Início');
  await until('o banco abrir', async () => adb('logcat', '-d', '-s', 'ReactNativeJS').includes('banco pronto'));
  shot('1-inicio');

  step('pareando pelo link, como a câmera do sistema faria');
  // 10.0.2.2 é o computador visto de dentro do emulador
  adb('shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', `'finanzas://sync?host=10.0.2.2&port=3211&key=${KEY}'`, APP);
  const started = Date.now();
  await tap('Copiar');
  await find('Dados do computador copiados');
  console.log(`primeira cópia: ${Math.round((Date.now() - started) / 1000)}s`);
  shot('2-pareado');
  await back();
  await tap('Lançamentos');
  await find('Mercado Exemplo');

  const count = async (description) => Number((await pc.execute({ sql: 'SELECT count(*) FROM entries WHERE description = ?', args: [description] })).rows[0][0]);
  // duas seguidas: a segunda pega o que só falha quando já existe uma cópia de antes
  for (const [name, cents] of [['Padaria Exemplo', 1290], ['Cinema Exemplo', 3000]]) {
    step(`lançando "${name}" no celular e sincronizando`);
    await tap('Lançamentos');
    await tap('Novo lançamento');
    await tap('Texto da descrição');
    await type(name);
    await hideKeyboard();
    await tap('Valor');
    if (name === 'Padaria Exemplo') shot('3-formulario');
    for (const digit of String(cents)) await tap(`Tecla ${digit}`);
    await tap('Salvar');
    await find(name);
    await syncNow();
    await until(`"${name}" chegar ao computador`, async () => (await count(name)) === 1);
    await back();
  }

  step('mudando no computador e trazendo para o celular');
  await pc.execute("UPDATE entries SET description = 'Feira Exemplo' WHERE id = 1");
  await syncNow();
  await sleep(2000);
  await back();
  await tap('Lançamentos');
  await find('Feira Exemplo');
  shot('4-lancamentos');
  await tap('Feira Exemplo');
  await find('Editar');
  shot('5-detalhe');
  await back();
  for (const [tab, seen, name] of [['Início', 'Saldo geral', '6-inicio'], ['Relatórios', 'Despesas', '7-relatorios'], ['Limites', 'Total disponível', '8-limites'], ['Mais', 'Configure', '9-mais']]) {
    await tap(tab);
    await find(seen);
    shot(name);
  }
  pc.close();
  console.log('celular e computador sincronizados nos dois sentidos');
}

main()
  .catch((error) => {
    try {
      shot('falha');
      console.error(adb('logcat', '-d', '-s', 'ReactNativeJS:V', 'AndroidRuntime:E').split('\n').slice(-30).join('\n'));
    } catch {}
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => server && stopServer());

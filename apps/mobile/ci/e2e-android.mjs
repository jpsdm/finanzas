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
// fora da porta padrão, para não bater num finanzas que já esteja rodando na máquina
const SYNC_PORT = 3219;

const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8', maxBuffer: 32e6 });
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const step = (message) => console.log(`> ${message}`);

let server;
function startServer() {
  server = spawn(process.execPath, [resolve('node_modules/next/dist/bin/next'), 'start', '-H', '127.0.0.1', '-p', String(PORT)], {
    cwd: resolve('apps/web'),
    env: { ...process.env, FINANZAS_DB: `file:${dbFile}`, PLUGGY_CLIENT_ID: '', PLUGGY_CLIENT_SECRET: '', AI_API_KEY: '', AI_MODEL: '', AI_BASE_URL: '', FINANZAS_SYNC_PORT: String(SYNC_PORT) },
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
    // a descrição é a do elemento que responde ao toque; o texto pode ser só o título do campo
    const node = nodes.find((n) => n.labels[1] === wanted) ?? nodes.find((n) => n.labels.includes(wanted)) ?? nodes.find((n) => n.labels.some((t) => t.startsWith(wanted)));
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
const swipe = async (x, from, to) => {
  adb('shell', 'input', 'swipe', ...[x, from, x, to, 300].map((n) => String(Math.round(n))));
  await sleep(800);
};
const swipeUp = async () => {
  const [width, height] = adb('shell', 'wm', 'size').match(/(\d+)x(\d+)/).slice(1).map(Number);
  await swipe(width / 2, height * 0.72, height * 0.3);
};
const onScreen = () => {
  adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml');
  return adb('shell', 'cat', '/sdcard/ui.xml').toLowerCase();
};
/** Abre o formulário novo já com descrição e valor. */
const newEntry = async (name, cents, shotName) => {
  await tap('Lançamentos');
  await tap('Novo lançamento');
  await tap('Texto da descrição');
  await type(name);
  await hideKeyboard();
  await tap('Valor');
  if (shotName) shot(shotName);
  for (const digit of String(cents)) await tap(`Tecla ${digit}`);
  await tap('Pronto');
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
  adb('shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', `'finanzas://sync?host=10.0.2.2&port=${SYNC_PORT}&key=${KEY}'`, APP);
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
    await newEntry(name, cents, name === 'Padaria Exemplo' ? '3-formulario' : null);
    await tap('Salvar');
    await find(name);
    await syncNow();
    await until(`"${name}" chegar ao computador`, async () => (await count(name)) === 1);
    await back();
  }

  const scalar = async (sql, ...args) => Number((await pc.execute({ sql, args })).rows[0][0]);

  step('categoria criada pela busca, numa compra parcelada e dividida');
  await newEntry('Notebook Exemplo', 30000);
  await tap('Categoria');
  await tap('Buscar na lista');
  await type('Oficina');
  await hideKeyboard();
  shot('10-buscar-categoria');
  await tap('Criar Oficina');
  await tap('Mais opções');
  await tap('Parcelada');
  await swipeUp();
  await tap('Nome de quem divide');
  await type('Ana');
  adb('shell', 'input', 'keyevent', 'KEYCODE_ENTER');
  await sleep(800);
  await hideKeyboard();
  shot('11-parcelas-e-divisao');
  await tap('Salvar');
  await find('Fluxo de caixa');

  step('conta fixa');
  await newEntry('Aluguel Exemplo', 100000);
  await tap('Mais opções');
  await tap('Conta fixa');
  await tap('Salvar');
  await find('Aluguel Exemplo');

  step('filtrando as despesas não pagas');
  await tap('Filtros');
  await tap('Tipo');
  await tap('Despesas não pagas');
  await swipeUp();
  await tap('Aplicar');
  await find('Aluguel Exemplo');
  shot('12-filtrado');
  await tap('Filtros');
  await swipeUp();
  await tap('Limpar filtros');

  step('rolando a lista de categorias dentro do filtro');
  await tap('Filtros');
  await tap('Categoria');
  const [x, y] = await find('Buscar na lista');
  for (let i = 0; i < 10 && !onScreen().includes('"oficina"'); i++) await swipe(x, y + 450, y + 150);
  await find('Oficina');
  shot('12b-lista-rolada');
  await tap('Fechar');

  step('trocando a categoria pelo ícone, no detalhe');
  await tap('Padaria Exemplo');
  await tap('Trocar categoria');
  await tap('Buscar na lista');
  await type('Oficina');
  await hideKeyboard();
  await tap('Oficina');
  await find('Editar');
  shot('13-categoria-trocada');
  await back();

  await syncNow();
  await until('as parcelas chegarem', async () => (await scalar("SELECT count(*) FROM entries WHERE description = 'Notebook Exemplo'")) === 2);
  await until('a divisão chegar', async () => (await scalar('SELECT count(*) FROM shares')) === 2);
  await until('a conta fixa chegar', async () => (await scalar('SELECT count(*) FROM recurrences')) === 1);
  await until('a categoria chegar', async () =>
    (await scalar("SELECT count(*) FROM entries e JOIN categories c ON c.id = e.category_id WHERE c.name = 'Oficina'")) === 3);
  // escolha sua tem de chegar marcada como sua, senão o banco a desfaz depois
  await until('a escolha valer como sua', async () =>
    (await scalar("SELECT count(*) FROM entries WHERE description = 'Padaria Exemplo' AND category_source = 'user'")) === 1);
  await back();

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
  for (const [tab, seen, name] of [['Início', 'Saldo geral', '6-inicio'], ['Relatórios', 'Despesas', '7-relatorios'], ['Limites', 'Total disponível', '8-limites'], ['Mais', 'Mais opções', '9-mais']]) {
    await tap(tab);
    await find(seen);
    shot(name);
  }
  step('abrindo as telas novas');
  for (const [item, seen, name] of [
    ['Meu salário', 'Cadastrar salário', '14-salario'],
    ['Agenda', 'Agenda', '15-agenda'],
    ['Pessoas e reembolsos', 'Ana', '16-pessoas'],
    ['Categorias', 'Oficina', '17-categorias'],
    ['Conexões com o banco', 'Informar chaves', '18-conexoes'],
    ['Ajustes', 'Informar chaves da Pluggy', '19-ajustes'],
    ['Sincronizar com o computador', 'Sincronizar agora', '20-sincronizar'],
  ]) {
    await tap('Mais');
    await tap(item);
    await find(seen);
    shot(name);
    await back();
  }
  step('chaves cifradas no aparelho');
  await tap('Mais');
  await tap('Ajustes');
  await tap('Informar chaves da Pluggy');
  for (const field of ['Client ID', 'Client Secret']) {
    await tap(field);
    await type('mock');
    await hideKeyboard();
  }
  await tap('Salvar');
  await find('Chaves da Pluggy salvas');
  await back();
  await tap('Mais');
  await tap('Conexões com o banco');
  await tap('Conectar banco');
  await tap('itemId');
  await type('item-exemplo');
  await hideKeyboard();
  await tap('Conectar');
  await find('Sincronizar');
  shot('21-banco-conectado');
  await back();
  await tap('Lançamentos');
  shot('22-fluxo-com-banco');

  step('conciliando o reembolso com o PIX do banco');
  await tap('Lançamentos para conciliar');
  await find('Escolher outro');
  shot('23-conciliar');
  await tap('Escolher outro');
  await tap('PIX recebido Ana Exemplo');
  await sleep(1500);
  shot('24-conciliado');
  await back();
  await syncNow();
  await until('a quitação chegar', async () => (await scalar('SELECT count(*) FROM settlements')) === 1);
  await back();

  step('cartão, compra e fatura');
  await tap('Mais');
  await tap('Cartões de crédito');
  await tap('Adicionar');
  for (const [field, value] of [['Nome', 'Cartao Exemplo'], ['Dia do fechamento', '1'], ['Dia do vencimento', '10']]) {
    await tap(field);
    await type(value);
    await hideKeyboard();
  }
  await tap('Salvar');
  await find('Cartao Exemplo');
  await back();
  await newEntry('Livro Exemplo', 5000);
  await tap('Pago com');
  await tap('Cartao Exemplo');
  if (onScreen().includes('marcar como')) throw new Error('compra no cartão não deveria ter pago ou previsto');
  shot('25-compra-no-cartao');
  await tap('Salvar');
  await tap('Mais');
  await tap('Cartões de crédito');
  await tap('Cartao Exemplo');
  await find('Informar pagamento');
  await swipeUp();
  await tap('Livro Exemplo');
  await find('Editar');
  if (onScreen().includes('marcar pago')) throw new Error('o detalhe da compra no cartão não deveria pagar');
  shot('26-fatura-detalhe');
  await back();
  await back();
  await back();

  step('salário e ciclos');
  await tap('Mais');
  await tap('Meu salário');
  await tap('Cadastrar salário');
  await tap('Valor líquido');
  await type('500000');
  await hideKeyboard();
  await tap('Salvar');
  await find('sobra ao fim do ciclo');
  shot('27-ciclos');
  await back();

  step('exportando o backup');
  await tap('Mais');
  await tap('Ajustes');
  await swipeUp();
  await tap('Exportar backup');
  await until('a planilha de compartilhar', async () => onScreen().includes('finanzas-'));
  shot('28-backup');
  await back();
  await back();

  step('o computador pede uma sincronização');
  const phone = async () => (await pc.execute('SELECT device, kind, model, ip, last_sync_at, wanted FROM sync_phones WHERE forgotten = 0')).rows;
  const [before, ...others] = await phone();
  if (others.length || !before.model || !before.ip) throw new Error(`aparelho mal registrado: ${JSON.stringify([before, ...others])}`);
  console.log(`aparelho: ${before.kind}, ${before.model}, ${before.ip}`);
  await pc.execute('UPDATE sync_phones SET wanted = 1');
  // sem tocar em nada no celular
  await until('o celular sincronizar sozinho', async () => {
    const [now] = await phone();
    return Number(now.wanted) === 0 && now.last_sync_at > before.last_sync_at;
  });

  step('esquecendo o aparelho');
  await pc.execute('UPDATE sync_phones SET forgotten = 1');
  await syncNow();
  await find('Este aparelho foi esquecido');
  shot('29-esquecido');
  await back();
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

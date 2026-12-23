// CVEs altas e críticas no que a web usa de fato (o que vai na imagem Docker).
// As do app mobile são só avisadas: hoje vêm das ferramentas de build do Expo, que não vão no APK.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const json = (command) => {
  try {
    return JSON.parse(execSync(command, { encoding: 'utf8', maxBuffer: 64e6 }));
  } catch (error) {
    // o npm sai com erro quando encontra algo, mas o relatório vem na saída
    return JSON.parse(error.stdout);
  }
};

// segue só o que cada pacote declara: pares opcionais (o Drizzle aceita expo-sqlite) ficam de fora
const { packages } = JSON.parse(readFileSync('package-lock.json', 'utf8'));
/** mesma busca do Node: a pasta do pacote e depois as de cima */
const locate = (from, name) => {
  for (let dir = from; ; dir = dir.slice(0, Math.max(dir.lastIndexOf('/node_modules/'), 0))) {
    const key = dir ? `${dir}/node_modules/${name}` : `node_modules/${name}`;
    if (packages[key]) return packages[key].link ? packages[key].resolved : key;
    if (!dir) return undefined;
  }
};
const shipped = new Set();
const seen = new Set();
const queue = ['apps/web', 'packages/core'];
while (queue.length) {
  const key = queue.pop();
  if (seen.has(key)) continue;
  seen.add(key);
  const { dependencies, optionalDependencies } = packages[key];
  for (const name of Object.keys({ ...dependencies, ...optionalDependencies })) {
    const found = locate(key, name);
    if (!found) continue;
    shipped.add(name);
    queue.push(found);
  }
}

const serious = Object.values(json('npm audit --omit=dev --json').vulnerabilities).filter((v) => ['high', 'critical'].includes(v.severity));
const blocking = serious.filter((v) => shipped.has(v.name));
for (const v of serious) console.log(`${shipped.has(v.name) ? 'BLOQUEIA' : 'aviso   '} ${v.severity} ${v.name}`);
console.log(`${blocking.length} vulnerabilidade(s) no que a web usa`);
process.exit(blocking.length ? 1 : 0);

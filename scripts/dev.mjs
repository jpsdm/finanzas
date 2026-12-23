// `npm run dev`: a web (Next) e o app (Expo) no mesmo terminal.
import { spawn, spawnSync } from 'node:child_process';

// Pede ao Expo Go para abrir sem o botão flutuante, que fica sobre o canto do topo e engole o toque dali.
// Nem sempre ele obedece: aí desligue "Tools button" no menu de desenvolvedor (chacoalhe o celular).
const env = { ...process.env, EXPO_NO_DEV_MENU: process.env.EXPO_NO_DEV_MENU ?? '1' };

const run = (script, workspace, stdin) =>
  spawn(process.execPath, [process.env.npm_execpath, 'run', script, '-w', workspace], { env, stdio: [stdin, 'inherit', 'inherit'] });

// o teclado fica com o Expo, que precisa dele para o QR code e os atalhos
const only = process.argv[2];
const children = [...(only === 'mobile' ? [] : [run('dev', '@finanzas/web', 'ignore')]), run('start', '@finanzas/mobile', 'inherit')];

let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode !== null) continue;
    // no Windows, matar o npm deixaria o servidor de pé
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
    else child.kill('SIGTERM');
  }
  process.exitCode = code ?? 0;
}

for (const child of children) child.on('exit', stop);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop(0));

const { spawn } = require('node:child_process');
const path = require('node:path');
let stopping = false;
const children = new Set();
function launch(name, args) {
  if (stopping) return;
  const child = spawn(process.execPath, args, { stdio: 'inherit', windowsHide: true, env: { ...process.env, NODE_ENV: 'production' } });
  children.add(child);
  child.on('error', error => console.error(`[${name}]`, error.message));
  child.on('exit', code => {
    children.delete(child);
    if (!stopping) {
      console.error(`[${name}] exited (${code}); restarting in 5s`);
      setTimeout(() => launch(name, args), 5000);
    }
  });
}
launch('web', [require.resolve('next/dist/bin/next'), 'start', ...process.argv.slice(2)]);
launch('worker', [path.join(__dirname, 'worker.cjs')]);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
  stopping = true;
  for (const child of children) child.kill(signal);
});

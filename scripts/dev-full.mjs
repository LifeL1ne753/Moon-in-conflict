import { spawn } from 'node:child_process';
import os from 'node:os';

const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

function getLanIps() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const list of Object.values(nets)) {
    if (!list) continue;
    for (const net of list) {
      if (net.family === 'IPv4' && !net.internal) ips.push(net.address);
    }
  }
  return ips;
}

console.log('===============================================================');
console.log(' Moon in Conflict – Client (Vite) + 1v1 WebSocket-Server');
console.log('===============================================================');
console.log(' Lokal:   http://localhost:5173   |   WS: ws://localhost:8080');
for (const ip of getLanIps()) {
  console.log(` WLAN:    http://${ip}:5173   |   WS: ws://${ip}:8080`);
}
console.log('===============================================================\n');

const serverProc = spawn(npmCmd, ['run', 'dev:server'], {
  stdio: 'inherit',
  shell: isWin
});

const clientProc = spawn(npmCmd, ['run', 'dev:client'], {
  stdio: 'inherit',
  shell: isWin
});

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (!serverProc.killed) serverProc.kill();
  if (!clientProc.killed) clientProc.kill();
  process.exit(code);
}

serverProc.on('exit', (code) => {
  if (!shuttingDown) shutdown(code ?? 0);
});
clientProc.on('exit', (code) => {
  if (!shuttingDown) shutdown(code ?? 0);
});

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

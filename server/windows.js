import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const script = fileURLToPath(new URL('./windows-toast.ps1', import.meta.url));

export async function windowsToast(payload, ttl) {
  const { stdout } = await execute('powershell.exe',
    ['-NoProfile', '-NonInteractive', '-File', script], {
      env: { SystemRoot: process.env.SystemRoot, USERPROFILE: process.env.USERPROFILE, LOCALAPPDATA: process.env.LOCALAPPDATA, PATH: process.env.PATH, TEMP: process.env.TEMP, DEUDAS_TOAST: payload ? JSON.stringify({ ...payload, ttl }) : '' },
      windowsHide: true, timeout: 15000
    });
  return stdout.trim();
}

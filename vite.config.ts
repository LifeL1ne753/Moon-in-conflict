import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

function readVersionPatch(): string {
  try {
    const pkgPath = resolve(process.cwd(), 'package.json');
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8')) as { version?: string };
    const raw = (pkg.version ?? '3.6.0').trim();
    const parts = raw.split('.');
    if (parts.length >= 2) {
      return `${parts[0]}.${parts[1]}`;
    }
    return raw;
  } catch {
    return '3.6';
  }
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(readVersionPatch())
  },
  server: {
    host: true,
    port: 5173
  }
});

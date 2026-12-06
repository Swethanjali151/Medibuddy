import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const clientDir = path.resolve(process.cwd(), 'client');
const vitePkg = path.join(clientDir, 'node_modules', 'vite', 'package.json');
const tscPkg = path.join(clientDir, 'node_modules', 'typescript', 'package.json');

if (!fs.existsSync(vitePkg) || !fs.existsSync(tscPkg)) {
  console.log('[MediBuddy Build] Installing frontend build dependencies in ./client...');
  try {
    execSync('npm --prefix client ci --include=dev --no-audit --no-fund', {
      stdio: 'inherit',
    });
  } catch {
    execSync('npm --prefix client install --include=dev --no-audit --no-fund', {
      stdio: 'inherit',
    });
  }
}

console.log('[MediBuddy Build] Compiling TypeScript + Vite production bundle...');
execSync('npm --prefix client run build', { stdio: 'inherit' });

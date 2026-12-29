// Renders each source.html to paper.png with headless Chrome. Run: npm run papers:make
import { execFileSync } from 'node:child_process';
import { readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const chrome = ['google-chrome', 'chromium', 'chromium-browser'].find((c) => { try { execFileSync('which', [c]); return true; } catch { return false; } });
if (!chrome) throw new Error('Chrome or Chromium is needed to make the sample papers.');
const SIZES = { '01-policy-card': '860,540', '02-photo-id': '860,540', '03-doctor-note': '820,1100', '04-test-report-photo': '880,1100' };
for (const name of readdirSync(dir).filter((n) => existsSync(path.join(dir, n, 'source.html')))) {
  const out = path.join(dir, name, 'paper.png');
  execFileSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--window-size=${SIZES[name] ?? '900,1100'}`, `--screenshot=${out}`, pathToFileURL(path.join(dir, name, 'source.html')).href], { stdio: 'ignore' });
  console.log('made', path.relative(process.cwd(), out));
}

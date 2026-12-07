// Usage: node tools/collect_codes.js   -> writes all_app_codes.txt at project root
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'all_app_codes.txt');
const EXTS = new Set(['.js', '.html', '.css', '.json', '.md', '.webmanifest']);
const SKIP_DIRS = new Set(['node_modules', '.git', 'tmp', 'dist', 'build', '.venv', 'venv', '__pycache__']);
const SKIP_FILES = new Set(['all_app_codes.txt', '.env']);

const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(full); }
    else if (e.isFile() && !SKIP_FILES.has(e.name) && EXTS.has(path.extname(e.name).toLowerCase())) files.push(full);
  }
})(ROOT);

const out = fs.createWriteStream(OUT, 'utf8');
for (const f of files) {
  const rel = path.relative(ROOT, f).split(path.sep).join('/');
  out.write(`\n${'='.repeat(80)}\nFILE: ${rel}\n${'='.repeat(80)}\n`);
  out.write(fs.readFileSync(f, 'utf8'));
  out.write('\n');
}
out.end(() => console.log(`Wrote ${files.length} files to ${OUT}`));

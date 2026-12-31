import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'public');

const PUBLIC_EXACT_FILES = [
  'index.html',
  '404.html',
  'robots.txt',
  'data/companies.json',
];

const PUBLIC_DIRS = [
  {
    dir: 'assets/dist',
    exts: new Set(['.css', '.js', '.mjs', '.svg', '.png', '.jpg', '.jpeg', '.webp', '.avif', '.ico']),
  },
  {
    dir: 'assets/fonts',
    exts: new Set(['.woff2', '.woff']),
  },
  {
    dir: 'assets/icons',
    exts: new Set(['.svg', '.png', '.webp', '.avif', '.ico']),
  },
];

function extractExecutableInlineScripts(html) {
  const scripts = [];
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs = match[1] || '';
    const body = match[2] || '';
    if (/\bsrc\s*=/i.test(attrs)) continue;
    const typeMatch = attrs.match(/\btype\s*=\s*["']([^"']+)["']/i);
    if (typeMatch && typeMatch[1].toLowerCase() === 'application/ld+json') continue;
    if (body.trim().length > 0) scripts.push(body);
  }
  return scripts;
}

function verifyCspHashes() {
  const vercelConfig = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  const globalHeaders = (vercelConfig.headers || []).find((h) => h.source === '/(.*)');
  const cspEntry = (globalHeaders?.headers || []).find((h) => h.key.toLowerCase() === 'content-security-policy');
  if (!cspEntry) {
    throw new Error('Missing global Content-Security-Policy header in vercel.json');
  }
  if (/'unsafe-inline'/i.test(cspEntry.value)) {
    throw new Error('CSP unexpectedly contains unsafe-inline');
  }
  const scriptSrcMatch = cspEntry.value.match(/script-src\s+([^;]+)/i);
  const allowedHashes = new Set(
    [...(scriptSrcMatch?.[1] || '').matchAll(/'(sha256-[A-Za-z0-9+/=]+)'/g)].map((m) => m[1])
  );

  for (const htmlFile of ['index.html', '404.html']) {
    const html = fs.readFileSync(path.join(ROOT, htmlFile), 'utf8');
    const inlineScripts = extractExecutableInlineScripts(html);
    for (const body of inlineScripts) {
      const digest = `sha256-${crypto.createHash('sha256').update(body, 'utf8').digest('base64')}`;
      if (!allowedHashes.has(digest)) {
        throw new Error(`Inline script hash mismatch in ${htmlFile}: ${digest} is not allowlisted in vercel.json CSP`);
      }
    }
  }
}

function copyFileToPublic(relPosix) {
  const src = path.join(ROOT, ...relPosix.split('/'));
  if (!fs.existsSync(src) || !fs.statSync(src).isFile()) {
    throw new Error(`Required public file missing: ${relPosix}`);
  }
  const dest = path.join(OUT_DIR, ...relPosix.split('/'));
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  return relPosix;
}

function verifyHtmlAssetRefs(htmlFile) {
  const html = fs.readFileSync(path.join(OUT_DIR, htmlFile), 'utf8');
  for (const match of html.matchAll(/(?:href|src|content)=["'](\.?\/(?:assets|data)\/[^"']+)["']/gi)) {
    const rel = match[1].startsWith('./') ? match[1].slice(2) : match[1].slice(1);
    const full = path.join(OUT_DIR, ...rel.split('/'));
    if (!fs.existsSync(full)) {
      throw new Error(`Missing asset referenced by ${htmlFile}: ${match[1]}`);
    }
  }
}

function buildPublicDir() {
  verifyCspHashes();
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const copied = [];
  for (const rel of PUBLIC_EXACT_FILES) {
    copied.push(copyFileToPublic(rel));
  }

  for (const { dir, exts } of PUBLIC_DIRS) {
    const fullDir = path.join(ROOT, ...dir.split('/'));
    if (!fs.existsSync(fullDir)) continue;
    for (const entry of fs.readdirSync(fullDir, { withFileTypes: true })) {
      if (!entry.isFile() || entry.name.startsWith('.')) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!exts.has(ext)) continue;
      copied.push(copyFileToPublic(`${dir}/${entry.name}`));
    }
  }

  verifyHtmlAssetRefs('index.html');
  verifyHtmlAssetRefs('404.html');
  console.log(`Prepared public/ with ${copied.length} allowlisted files (CSP hashes and HTML asset references verified).`);
}

buildPublicDir();

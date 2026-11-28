#!/usr/bin/env node
/*
 * fetch-brand-images.js
 * ---------------------
 * Downloads a brand's variant images from its wiki and encodes them to webp.
 * Unlike the Hot Wheels fetcher, MB/MJ variants already carry `_img` (the wiki
 * File: name) from the scrape, so no page re-parsing is needed — we resolve the
 * File: to a URL, download, and write images/<brand>/{id}.webp + a 256px preview/.
 *
 * Globally-unique ids mean these sit alongside the Hot Wheels images.
 * Resumable: a variant whose webp already exists is skipped.
 *
 * Usage: node scripts/images/fetch-brand-images.js <hw|mb|mj|ma|we> [maxImages]
 * Maisto downloads require curl on PATH.
 */

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const sharp = require('sharp');
const { getBrand } = require('../lib/brands');

const HEADERS = { 'User-Agent': process.env.HWDB_UA || 'HWDB-research/1.0' };
const SLEEP_MS = 400;
const MAX = 800;
const QUALITY = 80;
const THUMB = 256;
const MIN_DIMENSION = 250;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isPlaceholder = (f) => /image[\s_]*not[\s_]*available|no[\s_]*image|placeholder|^(?:\?|unknown)$/i.test(f);
const execFileAsync = promisify(execFile);

function wikiFileTitle(file) {
  try {
    return 'File:' + decodeURIComponent(file);
  } catch {
    return 'File:' + file;
  }
}

async function downloadImage(brand, url) {
  if (brand.key === 'ma') {
    // Fandom serves Maisto's public images to curl with these image request headers.
    const { stdout } = await execFileAsync('curl', [
      '--fail', '--silent', '--show-error', '--location', '--globoff', '--max-time', '45',
      '--header', 'Accept: image/webp,image/png,image/*;q=0.8',
      '--referer', new URL(brand.wiki).origin + '/', '--', url,
    ], { encoding: 'buffer', maxBuffer: 32 * 1024 * 1024 });
    return stdout;
  }
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
  return Buffer.from(await res.arrayBuffer());
}

async function resolveUrls(api, files) {
  const result = {};
  for (let i = 0; i < files.length; i += 50) {
    const chunk = files.slice(i, i + 50);
    const titles = chunk.map(wikiFileTitle);
    try {
      const res = await fetch(
        `${api}?` + new URLSearchParams({ action: 'query', titles: titles.join('|'), prop: 'imageinfo', iiprop: 'url', format: 'json' }),
        { headers: HEADERS }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status} from ${api}`);
      const data = await res.json();
      if (data.error) throw new Error(data.error.info ?? data.error.code);
      const q = data.query ?? {};
      const norm = {};
      for (const n of q.normalized ?? []) norm[n.from] = n.to;
      const byTitle = {};
      for (const p of Object.values(q.pages ?? {})) if (p.imageinfo?.[0]) byTitle[p.title] = p.imageinfo[0].url;
      for (const [index, title] of titles.entries()) {
        const url = byTitle[norm[title] ?? title];
        if (url) result[chunk[index]] = url;
      }
    } catch (err) {
      console.warn(`Could not resolve wiki filenames ${i + 1}–${i + chunk.length}: ${err.message}`);
      process.exitCode = 1;
    }
    process.stdout.write(`\r  resolving ${Math.min(i + 50, files.length)}/${files.length}   `);
    await sleep(SLEEP_MS);
  }
  process.stdout.write('\n');
  return result;
}

async function main() {
  const brand = getBrand(process.argv[2]);
  const limit = process.argv[3] ? Number(process.argv[3]) : Infinity;
  // The Maisto wiki has genuine variant photos below the usual size cutoff.
  const minDimension = brand.key === 'ma' ? 0 : MIN_DIMENSION;
  // Each brand in its own folder: images/<brand>/ + images/<brand>/preview/.
  const WEBP_DIR = path.join('images', brand.key);
  const PREV_DIR = path.join(WEBP_DIR, 'preview');
  for (const d of [WEBP_DIR, PREV_DIR]) fs.mkdirSync(d, { recursive: true });
  const localIds = new Set(fs.readdirSync(WEBP_DIR).filter((f) => f.endsWith('.webp')).map((f) => f.replace(/\.webp$/, '')));

  const db = JSON.parse(fs.readFileSync(brand.dataFile, 'utf8'));
  const jobs = [];
  for (const c of db) {
    for (const v of c.d ?? []) {
      if (!v.id || !v._img || isPlaceholder(v._img) || localIds.has(v.id)) continue;
      jobs.push({ id: v.id, file: v._img });
    }
  }
  const slice = jobs.slice(0, limit);
  console.log(`${brand.name}: ${slice.length} image jobs (of ${jobs.length} missing)`);

  // Wiki brands resolve File: -> URL via the API; Welly's `_img` is already a
  // direct path on its site, so just prefix the base URL.
  const urlMap = brand.api
    ? await resolveUrls(brand.api, [...new Set(slice.map((j) => j.file))])
    : Object.fromEntries(slice.map((j) => [j.file, brand.wiki + j.file.replace('/middle/', '/large/')]));
  let done = 0, small = 0, skip = 0;
  for (const j of slice) {
    const url = urlMap[j.file];
    if (!url) { skip++; continue; }
    try {
      const buf = await downloadImage(brand, url);
      const meta = await sharp(buf).metadata();
      if (Math.max(meta.width ?? 0, meta.height ?? 0) < minDimension) { small++; continue; }
      await sharp(buf).resize({ width: MAX, height: MAX, fit: 'inside', withoutEnlargement: true }).webp({ quality: QUALITY }).toFile(path.join(WEBP_DIR, `${j.id}.webp`));
      await sharp(buf).resize({ width: THUMB, height: THUMB, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).webp({ quality: 72 }).toFile(path.join(PREV_DIR, `${j.id}.webp`));
      done++;
    } catch (err) {
      if (err.code === 'ENOENT' && err.syscall === 'spawn curl') {
        throw new Error('The Maisto image downloader requires curl on PATH.', { cause: err });
      }
      console.warn(`Could not save ${j.file}: ${String(err.stderr ?? '').trim() || err.message}`);
      skip++;
    }
    if ((done + skip + small) % 50 === 0) process.stdout.write(`\r  downloaded ${done} | small ${small} | skip ${skip} / ${slice.length}   `);
    await sleep(200);
  }
  process.stdout.write('\n');
  console.log(`[+] ${brand.name}: downloaded ${done} (webp + preview), placeholder/small ${small}, skipped ${skip}`);
}

main().catch((e) => { console.error('Fatal:', e); process.exit(1); });

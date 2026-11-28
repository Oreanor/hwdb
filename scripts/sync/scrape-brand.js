#!/usr/bin/env node
/*
 * scrape-brand.js
 * ---------------
 * Proof-of-concept multi-brand scraper. Pulls a few castings of ANY brand into
 * scripts/output/parsed/<brand>/, each stamped with `brand`, WITHOUT touching
 * the main database. Proves that Matchbox / Majorette pages map onto our schema
 * with the same header-driven parser.
 *
 * Usage:
 *   node scripts/sync/scrape-brand.js <hw|mb|mj|ma> <slug> [slug...]
 *   node scripts/sync/scrape-brand.js mb Mustang_Fastback "Mustang Cobra"
 *   node scripts/sync/scrape-brand.js mj --discover 20   # scrape 20 real pages
 */

const fs = require('fs');
const path = require('path');
const { getBrand } = require('../lib/brands');
const { fetchWikitext, parseCasting, parseWheelTypes } = require('../lib/parse-casting');

const HEADERS = { 'User-Agent': process.env.HWDB_UA || 'HWDB-research/1.0' };

// Pull the first `n` content-namespace page titles from a brand's wiki. A
// rough way to sample castings without a curated title list; non-casting pages
// (no versions table) simply parse to 0 variants and are skipped at merge.
async function discoverPages(brand, limit) {
  const titles = [];
  let cont;
  do {
    const params = { action: 'query', list: 'allpages', apnamespace: '0', apfilterredir: 'nonredirects', aplimit: '500', format: 'json' };
    if (cont) params.apcontinue = cont;
    const res = await fetch(`${brand.api}?${new URLSearchParams(params)}`, { headers: HEADERS });
    if (!res.ok) throw new Error(`allpages API ${res.status}`);
    const data = await res.json();
    for (const p of data.query.allpages) titles.push(p.title.replace(/ /g, '_'));
    cont = data.continue && data.continue.apcontinue;
    if (limit !== 'all' && titles.length >= limit) return titles.slice(0, limit);
  } while (cont);
  return titles;
}

// Per-slug output file. Wikis have case-only twins ("Honda s2000" / "Honda
// S2000") that share a name on case-insensitive filesystems, so a taken name
// (held by another slug) gets a short hash of the slug appended.
function outPathFor(outDir, slug) {
  const base = path.join(outDir, slug.replace(/[^A-Za-z0-9_-]/g, '_'));
  const plain = `${base}.json`;
  if (!fs.existsSync(plain)) return plain;
  try {
    if (JSON.parse(fs.readFileSync(plain, 'utf8')).lnk === slug) return plain;
  } catch { /* unreadable: treat as taken */ }
  const hash = require('crypto').createHash('sha1').update(slug).digest('hex').slice(0, 8);
  return `${base}_${hash}.json`;
}

async function main() {
  const [brandKey, ...rest] = process.argv.slice(2);
  if (!brandKey || rest.length === 0) {
    console.error('usage: node scripts/sync/scrape-brand.js <hw|mb|mj> <slug...> | --discover <N>');
    process.exit(1);
  }
  const brand = { ...getBrand(brandKey) };
  if (brand.wheelTypesPage) {
    brand.wheelMap = parseWheelTypes(await fetchWikitext(brand.wheelTypesPage, brand));
    console.log(`wheel key: ${Object.keys(brand.wheelMap).length} wheel pictures named`);
  }
  const slugs = rest[0] === '--discover'
    ? await discoverPages(brand, rest[1] === 'all' ? 'all' : Number(rest[1] || 20))
    : rest;
  const outDir = path.join('scripts', 'output', 'parsed', brand.key);
  fs.mkdirSync(outDir, { recursive: true });

  let ok = 0;
  for (const slug of slugs) {
    const outPath = outPathFor(outDir, slug);
    if (fs.existsSync(outPath)) { ok++; continue; } // resume: already scraped, skip the fetch
    try {
      const wt = await fetchWikitext(slug, brand);
      const r = parseCasting(wt, brand, slug);
      // Same shape as a casting record, with the brand stamp up front.
      const rec = {
        brand: brand.key,
        lnk: slug,
        ...(r.designer ? { ds: r.designer } : {}),
        ...(r.number ? { num: r.number } : {}),
        ...(r.description ? { dsc: r.description } : {}),
        d: r.variants,
      };
      fs.writeFileSync(outPath, JSON.stringify(rec, null, 2));
      ok++;
      console.log(`✓ ${brand.key}:${slug} — ${r.variants.length} variants` +
        `${r.totalMismatch ? `, ${r.totalMismatch} column-mismatch rows` : ''} -> ${outPath}`);
      for (const v of r.variants.slice(0, 2)) console.log('   ', JSON.stringify(v));
    } catch (e) {
      console.log(`✗ ${brand.key}:${slug} — ${e.message}`);
    }
    await new Promise((res) => setTimeout(res, 400));
  }
  console.log(`\n${ok}/${slugs.length} castings parsed for ${brand.name}.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

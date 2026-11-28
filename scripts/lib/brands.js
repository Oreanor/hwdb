#!/usr/bin/env node
/*
 * brands.js
 * ---------
 * Single source of per-brand specifics for the scraping pipeline (SRP). Every
 * brand-dependent value lives here; the parser, scraper and (later) the loader
 * depend on this `BrandConfig` abstraction rather than on hard-coded Hot Wheels
 * constants — so adding a brand is adding a config entry, not editing logic.
 *
 * Fields:
 *   key      short id, also the `brand` stamp on records and the data filename
 *   name     human label
 *   api      MediaWiki api.php endpoint
 *   wiki     page base (for "view on fandom" links)
 *   dataFile where this brand's castings are stored
 *   tableRequiresWikitableClass
 *            HW/Matchbox version tables carry class="wikitable"; Majorette's
 *            tables don't, so its table detection must not require the class.
 *   extraHeaderRules
 *            optional [regex, key] pairs checked before the shared header rules.
 *   requireCastingInfobox
 *            pages without a {{casting}} infobox parse to 0 variants.
 *   infoboxFallback
 *            a casting with no versions table gets one variant from its infobox.
 */

const BRANDS = {
  hw: {
    key: 'hw',
    name: 'Hot Wheels',
    api: 'https://hotwheels.fandom.com/api.php',
    wiki: 'https://hotwheels.fandom.com/wiki/',
    dataFile: 'data/hw.json',
    tableRequiresWikitableClass: true,
  },
  mb: {
    key: 'mb',
    name: 'Matchbox',
    api: 'https://matchbox.fandom.com/api.php',
    wiki: 'https://matchbox.fandom.com/wiki/',
    dataFile: 'data/mb.json',
    tableRequiresWikitableClass: true,
  },
  mj: {
    key: 'mj',
    name: 'Majorette',
    api: 'https://majorette-model-cars.fandom.com/api.php',
    wiki: 'https://majorette-model-cars.fandom.com/wiki/',
    dataFile: 'data/mj.json',
    tableRequiresWikitableClass: false,
  },
  ma: {
    key: 'ma',
    name: 'Maisto',
    api: 'https://maisto.fandom.com/api.php',
    wiki: 'https://maisto.fandom.com/wiki/',
    dataFile: 'data/ma.json',
    // ~6% of Maisto version tables are plain border="1" tables (no wikitable
    // class); the Year+Color guard keeps the loose match to versions tables.
    tableRequiresWikitableClass: false,
    // Maisto tables label the item number "Card #" (-> toy number, not Nt).
    extraHeaderRules: [[/card\s*#|card\s*no/i, 'Tn']],
    // Only pages with a {{casting}} infobox are castings (skips series/list
    // pages); infobox-only castings (no versions table, ~115 pages) become a
    // single variant from the infobox's years/series/number/image.
    requireCastingInfobox: true,
    infoboxFallback: true,
    // Many Maisto rows leave Year blank but are real versions (color, series).
    keepYearlessRows: true,
    // Wheel Type cells are pictures; this page maps each picture to a name.
    wheelTypesPage: 'Maisto_Wheel_Types',
  },
  // Welly is a manufacturer catalog (HTML), not a Fandom wiki — scraped by
  // scripts/sync/scrape-welly.js; only dataFile is used by the shared pipeline.
  we: {
    key: 'we',
    name: 'Welly',
    wiki: 'https://www.wellydiecast.com/',
    dataFile: 'data/we.json',
  },
};

function getBrand(key) {
  const b = BRANDS[key];
  if (!b) throw new Error(`unknown brand "${key}" (expected one of: ${Object.keys(BRANDS).join(', ')})`);
  return b;
}

module.exports = { BRANDS, getBrand };

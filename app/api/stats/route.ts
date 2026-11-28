import { loadCarsData } from '../../lib/carsData';
import { BRANDS, brandOf } from '../../lib/brands';
import { variantYears } from '../../lib/years';
import { staticJson } from '../../lib/http';
import { BrandStats } from '../../types';

// Per-brand catalog sizes (castings + variants) and the years each brand's
// variants cover — so the year picker offers exactly the years with data
// (Matchbox from 1953, Welly from 2012) instead of one fixed range.
export async function GET() {
  const years = new Map(BRANDS.map((b) => [b.key, new Set<string>()]));
  const stats: BrandStats = Object.fromEntries(BRANDS.map((b) => [b.key, { castings: 0, variants: 0, years: [] }]));
  for (const c of await loadCarsData()) {
    const brand = brandOf(c);
    const s = stats[brand];
    s.castings++;
    s.variants += c.d.length;
    for (const v of c.d) for (const y of variantYears(v.y)) years.get(brand)?.add(y);
  }
  for (const [brand, set] of years) stats[brand].years = [...set].sort();
  return staticJson(stats);
}

import fs from 'node:fs';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import preact from '@astrojs/preact';
import { SITE, SUPABASE } from './src/config/site';

type Listing = { slug: string; status: string; area: string; updated_at: string | null; created_at: string };
async function listings(): Promise<Listing[]> {
  if (process.env.SKIP_SUPABASE === '1') return [];
  try {
    const res = await fetch(`${SUPABASE.url}/rest/v1/properties?select=slug,status,area,updated_at,created_at&status=neq.hidden`, {
      headers: { apikey: SUPABASE.publishableKey },
      signal: AbortSignal.timeout(20_000),
    });
    return res.ok ? ((await res.json()) as Listing[]) : [];
  } catch {
    return [];
  }
}
const all = await listings();

/* Sold / rented property pages stay online (so shared links keep working) but are "noindex",
   so they are left out of the sitemap. */
const closed = new Set(all.filter((r) => r.status === 'sold' || r.status === 'rented').map((r) => `/properties/${r.slug}/`));

/* "Last changed" date of each page in the sitemap, so Google re-reads the pages that really changed.
   (A date that changes on every build for every page is ignored by Google.) Pages without a real
   date have none. */
const changed = (r: Listing) => r.updated_at ?? r.created_at;
const latest = (rows: Listing[]) => rows.map(changed).sort().at(-1);
const live = all.filter((r) => r.status === 'available');
const lastmod = new Map<string, string | undefined>([
  ['/', latest(live)],
  ['/properties/', latest(live)],
  ['/real-estate-rawalpindi/', latest(live)],
  ['/real-estate-islamabad/', latest(live)],
  ...live.map((r): [string, string] => [`/properties/${r.slug}/`, changed(r)]),
  ...[...new Set(live.map((r) => r.area))].map((a): [string, string | undefined] => [`/areas/${a}/`, latest(live.filter((r) => r.area === a))]),
]);
// Guides: the "updated" (or "date") line at the top of each article
for (const file of fs.readdirSync('./src/content/guides')) {
  const head = fs.readFileSync(`./src/content/guides/${file}`, 'utf8').split(/^---$/m)[1] ?? '';
  const date = head.match(/^updated:\s*['"]?([\d-]+)/m)?.[1] ?? head.match(/^date:\s*['"]?([\d-]+)/m)?.[1];
  if (date) lastmod.set(`/guides/${file.replace(/\.md$/, '')}/`, date);
}

// https://docs.astro.build/en/reference/configuration-reference/
export default defineConfig({
  site: SITE.url,
  trailingSlash: 'always',
  integrations: [
    preact(),
    sitemap({
      filter: (page) => !/\/(404|thank-you|admin)\b/.test(page) && !closed.has(new URL(page).pathname),
      serialize(item) {
        const date = lastmod.get(new URL(item.url).pathname);
        return date ? { ...item, lastmod: new Date(date).toISOString() } : item;
      },
    }),
  ],
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
  build: { inlineStylesheets: 'always' },
  compressHTML: true,
  image: { remotePatterns: [{ protocol: 'https', hostname: new URL(SUPABASE.url).hostname }] },
});

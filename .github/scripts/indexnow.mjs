/* Tells Bing (and Yahoo, DuckDuckGo, ChatGPT search — they use Bing's index) about pages that changed.
   Reads the LIVE sitemap, so a page is only sent once its new version is really online.
   Usage: node indexnow.mjs [hours]   — pages changed in the last [hours] (default 3; 0 = every page)
          DRY_RUN=1 node indexnow.mjs — only list the pages, send nothing */
const SITE = 'https://www.bangashrealestate.com';
const KEY = 'a02ce89c0d005600faccbcb7ad000680'; // the same key as public/<key>.txt on the website
const hours = Number(process.argv[2] ?? 3);
const since = hours > 0 ? Date.now() - hours * 3600_000 : 0;

async function get(url) {
  const res = await fetch(url, { headers: { 'cache-control': 'no-cache' } });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.text();
}

const index = await get(`${SITE}/sitemap-index.xml`);
const sitemaps = [...index.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const pages = [];
for (const sm of sitemaps) {
  for (const [, entry] of (await get(sm)).matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const loc = entry.match(/<loc>([^<]+)<\/loc>/)?.[1];
    const lastmod = entry.match(/<lastmod>([^<]+)<\/lastmod>/)?.[1];
    if (loc) pages.push({ loc, changed: lastmod ? Date.parse(lastmod) : 0 });
  }
}
const urls = pages.filter((p) => since === 0 || p.changed >= since).map((p) => p.loc);
console.log(`${pages.length} pages on the website, ${urls.length} changed${hours > 0 ? ` in the last ${hours} h` : ''}`);
urls.forEach((u) => console.log(`  ${u}`));

if (!urls.length || process.env.DRY_RUN) process.exit(0);
const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'content-type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: new URL(SITE).host, key: KEY, keyLocation: `${SITE}/${KEY}.txt`, urlList: urls }),
});
console.log(`IndexNow answered HTTP ${res.status}`);
if (res.status !== 200 && res.status !== 202) {
  console.log(await res.text());
  process.exit(1);
}

/* Tells Bing (and Yahoo, DuckDuckGo, ChatGPT search — they use Bing's index) about pages that changed.
   Reads the LIVE sitemap, so a page is only sent once its new version is really online.

   Which pages: those changed since the last successful run of this job (GitHub often starts scheduled
   jobs hours late, so a fixed time window could miss a page). 30 minutes of overlap cover a website
   update that was still in progress during the last run.

   Usage: node indexnow.mjs            — pages changed since the last successful run
          node indexnow.mjs 0          — every page
          node indexnow.mjs 48         — pages changed in the last 48 hours
          DRY_RUN=1 node indexnow.mjs  — only list the pages, send nothing */
const SITE = 'https://www.bangashrealestate.com';
const KEY = 'a02ce89c0d005600faccbcb7ad000680'; // the same key as public/<key>.txt on the website
const OVERLAP = 30 * 60_000;
const FIRST_RUN = 48 * 3600_000; // no earlier run: the last 48 hours
const MAX = 14 * 24 * 3600_000; // never look back more than 14 days

async function get(url, headers = {}) {
  const res = await fetch(url, { headers: { 'cache-control': 'no-cache', ...headers } });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.text();
}

/** Start time of the last successful run of this job (GitHub Actions only) */
async function lastRun() {
  const { GITHUB_REPOSITORY: repo, GITHUB_TOKEN: token, GITHUB_RUN_ID: current } = process.env;
  if (!repo) return null;
  const url = `https://api.github.com/repos/${repo}/actions/workflows/bing-indexnow.yml/runs?status=success&per_page=5`;
  const { workflow_runs: runs = [] } = JSON.parse(await get(url, token ? { authorization: `Bearer ${token}` } : {}));
  const prev = runs.find((r) => String(r.id) !== current);
  return prev ? Date.parse(prev.run_started_at ?? prev.created_at) : null;
}

const arg = process.argv[2];
let since;
if (arg !== undefined && arg !== '') {
  since = Number(arg) > 0 ? Date.now() - Number(arg) * 3600_000 : 0;
} else {
  const last = await lastRun().catch((e) => (console.log(`Could not read the last run (${e.message})`), null));
  since = Math.max(last ? last - OVERLAP : Date.now() - FIRST_RUN, Date.now() - MAX);
}
console.log(since ? `Sending pages changed since ${new Date(since).toISOString()}` : 'Sending every page');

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
console.log(`${pages.length} pages on the website, ${urls.length} to send`);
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

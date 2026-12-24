//// Neoffice — added file (no upstream equivalent). The till's own page, kept so that a cut network, or one slower than the 3 s of
//// vite.config.js, still opens the till.
//// Upstream keeps it with `cache.add("/pos/")`. Our servers answer /pos/ by a redirect to /pos: the copy is then marked `redirected`, and a
//// browser refuses such a copy for a page it opens (net::ERR_FAILED, « This site can't be reached »). Until a second opening with a quick
//// network replaced it, the till did not open offline (seen on osiris, 24.12.2026). Asked at its real address, and a spoilt copy is replaced.
//// To remove when upstream keeps a page that was not redirected.

const CACHE = "pos-page-cache";
const PAGE = "/pos";
// The one entry every /pos route is answered from (`cacheKeyWillBeUsed` in vite.config.js)
const KEY = "/pos/";

/** Keeps the till's page unless a copy a browser accepts is there already. */
export async function keepTheTillPage({
	caches = globalThis.caches,
	fetch = globalThis.fetch,
} = {}) {
	const shell = await caches.open(CACHE);
	const kept = await shell.match(KEY);
	if (kept?.status === 200 && !kept.redirected) return;

	const page = await fetch(PAGE);
	if (!page.ok || !new URL(page.url).pathname.startsWith(PAGE)) return;
	//// Neoffice — never the page of a training: offline, its frame would outlive it (utils/trainingBorder.js; vite.config.js refuses it too)
	if (page.headers.get("X-Neoffice-Training")) return;
	const { status, statusText, headers } = page;
	await shell.put(
		KEY,
		page.redirected ? new Response(await page.blob(), { status, statusText, headers }) : page
	);
}

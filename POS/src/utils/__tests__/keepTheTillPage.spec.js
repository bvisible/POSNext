//// Neoffice — added file (no upstream equivalent). The till's own page is kept in a form a browser accepts to open: a copy that followed a
//// redirect is refused for a navigation (net::ERR_FAILED), so the till did not open on a cut or slow network after its first opening.
import { describe, expect, it } from "vitest";
import { keepTheTillPage } from "../keepTheTillPage";

/** A page as `fetch` gives it: `redirected` and `url` are read-only on a real Response. */
function answer(
	text,
	{ url = "https://shop.test/pos", redirected = false, status = 200, headers = {} } = {}
) {
	const page = new Response(text, {
		status,
		headers: { "Content-Type": "text/html; charset=utf-8", ...headers },
	});
	Object.defineProperty(page, "url", { value: url });
	Object.defineProperty(page, "redirected", { value: redirected });
	return page;
}

function storage(kept) {
	const entries = new Map(kept ? [["/pos/", kept]] : []);
	const cache = {
		match: async (key) => entries.get(key),
		put: async (key, page) => void entries.set(key, page),
	};
	return { entries, open: async (name) => (name === "pos-page-cache" ? cache : null) };
}

const setup = (kept, page) => {
	const caches = storage(kept);
	const asked = [];
	const fetch = async (url) => (asked.push(url), page);
	return { caches, asked, keep: () => keepTheTillPage({ caches, fetch }) };
};

describe("the till's page kept for a cut or slow network", () => {
	it("is kept at the first opening, under the entry every /pos route is answered from", async () => {
		const { caches, asked, keep } = setup(undefined, answer("the till"));
		await keep();
		expect(asked).toEqual(["/pos"]);
		expect(await caches.entries.get("/pos/").text()).toBe("the till");
	});

	it("is never a copy that followed a redirect, which a browser refuses to open", async () => {
		const { caches, keep } = setup(undefined, answer("the till", { redirected: true }));
		await keep();
		const kept = caches.entries.get("/pos/");
		expect(kept.redirected).toBe(false);
		expect(kept.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
		expect(await kept.text()).toBe("the till");
	});

	it("replaces the spoilt copy an earlier version left", async () => {
		const { caches, keep } = setup(answer("spoilt", { redirected: true }), answer("the till"));
		await keep();
		expect(await caches.entries.get("/pos/").text()).toBe("the till");
	});

	it("leaves a good copy alone and asks nothing", async () => {
		const good = answer("the till of the last opening");
		const { caches, asked, keep } = setup(good, answer("the till"));
		await keep();
		expect(asked).toEqual([]);
		expect(caches.entries.get("/pos/")).toBe(good);
	});

	it("replaces a kept redirect, which holds no page", async () => {
		const { caches, keep } = setup(
			{ status: 0, type: "opaqueredirect", redirected: false },
			answer("the till")
		);
		await keep();
		expect(await caches.entries.get("/pos/").text()).toBe("the till");
	});

	it.each([
		["the server is away", answer("Maintenance", { status: 502 })],
		[
			"the session ended and the login page answers",
			answer("Login", { url: "https://shop.test/login?redirect-to=/pos", redirected: true }),
		],
		[
			"the shop is in a training: offline, its frame would outlive it",
			answer("the till, framed", { headers: { "X-Neoffice-Training": "TRN-00001" } }),
		],
	])("keeps nothing when %s", async (_why, page) => {
		const { caches, keep } = setup(undefined, page);
		await keep();
		expect(caches.entries.size).toBe(0);
	});
});

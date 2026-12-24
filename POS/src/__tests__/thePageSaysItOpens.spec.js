//// Neoffice — the till's page says that it opens before a line of its program ran (asked on 24.12.2026, after ten minutes without the Internet in a restaurant: « un écran blanc »). The page was
//// empty until its token, its user and its program had come: seconds on a slow network, half a minute with a server that stays silent.
// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (s) => s;
});

const html = readFileSync(path.resolve(process.cwd(), "index.html"), "utf8");
/** What the server makes of the template: `_()` gives the person's language. */
const served = html.replace(/\{\{\s*_\("([^"]+)"\)\s*\}\}/g, "$1").replace(/\{%[\s\S]*?%\}|\{\{[\s\S]*?\}\}/g, "");
const page = new DOMParser().parseFromString(served, "text/html");
const app = page.querySelector("#app");

describe("the page before its program", () => {
	it("shows that it opens, in the person's language", () => {
		expect(html).toContain('{{ _("Loading...") }}');
		expect(app.querySelector("[role=status]")).toBeTruthy();
		expect(app.textContent).toContain("Loading...");
	});

	it("looks like the waiting screen that follows it: nothing jumps when the program takes over", async () => {
		const { default: LoadingSpinner } = await import("@/components/common/LoadingSpinner.vue");
		const next = mount(LoadingSpinner).find(".fixed").element;
		const classesOf = (node) => [...node.classList].sort().join(" ");
		const first = app.firstElementChild;
		expect(classesOf(first)).toBe(classesOf(next));
		expect(classesOf(first.querySelector(".animate-spin"))).toBe(classesOf(next.querySelector(".animate-spin")));
		expect(classesOf(first.querySelector("p"))).toBe(classesOf(next.querySelector("p")));
	});

	it("says after a few seconds that it is the network it waits for", () => {
		const slow = app.querySelector("[data-test=slow-network]");
		expect(html).toContain('{{ _("The network is slow or cut off. One moment...") }}');
		expect(slow.textContent.trim()).toBe("The network is slow or cut off. One moment...");
		expect(slow.getAttribute("style")).toMatch(/animation:[^;]*\b6s\b/);
	});
});

//// Neoffice — the app was mounted before the files of its first screen were there: the waiting words left, and the page was white until they came (24.12.2026)
describe("the page once its program runs", () => {
	const main = readFileSync(path.resolve(process.cwd(), "src/main.js"), "utf8");
	const placeOf = (words) => {
		expect(main).toContain(words);
		return main.indexOf(words);
	};

	it("still says that it opens until its first screen is there", () => {
		expect(placeOf("await router.isReady()")).toBeGreaterThan(placeOf("app.use(router)"));
		expect(placeOf("app.mount(")).toBeGreaterThan(placeOf("await router.isReady()"));
	});

	it("is never left white by a screen that fails", () => {
		expect(placeOf("app.mount(")).toBeGreaterThan(placeOf("neverAWhitePage(app, "));
	});
});

describe("the page opens in the look of the device", () => {
	const script = [...page.querySelectorAll("script")].find((tag) => tag.textContent.includes("neocockpit-colormode"));
	const run = (mode, systemIsDark) => {
		document.documentElement.className = "";
		localStorage.clear();
		if (mode) localStorage.setItem("neocockpit-colormode", mode);
		vi.stubGlobal("matchMedia", () => ({ matches: systemIsDark }));
		new Function(script.textContent)();
		return document.documentElement.classList.contains("dark");
	};
	beforeEach(() => vi.unstubAllGlobals());

	it("before its program, from the mode every page of the suite shares", () => {
		expect(script).toBeTruthy();
		expect(run("dark", false)).toBe(true);
		expect(run("light", true)).toBe(false);
		expect(run("system", true)).toBe(true);
		expect(run(null, true)).toBe(true);
		expect(run(null, false)).toBe(false);
	});

	it("and never fails for it", () => {
		vi.stubGlobal("matchMedia", undefined);
		expect(() => new Function(script.textContent)()).not.toThrow();
	});
});

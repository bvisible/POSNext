/**
 * //// Neoffice — added file (no upstream equivalent). Which pages a visitor with no session opens, where the till asks the server nothing that
 * //// wants a session (maintenance#1975).
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { hasNoSession, isAVisitorWithoutSession, isCustomersPage, isVisitorPage, keepTheWords } from "@/utils/visitorPage";

describe("a visitor's page", () => {
	it("is the sign-in page and the pages of the customers", () => {
		for (const path of [
			"/pos/account/login",
			"/pos/order",
			"/pos/reservation",
			"/pos/guest/abc",
			"/pos/menu/Bistro",
			"/pos/shop/k1",
		])
			expect(isVisitorPage(path), path).toBe(true);
	});

	it("is never the till, the kitchen, the runner nor a screen a device pairs with", () => {
		for (const path of [
			"/pos",
			"/pos/",
			"/pos/kds",
			"/pos/runner",
			"/pos/display",
			"/pos/cfd",
			"/pos/pair",
			"/pos/takeaway",
			"/pos/orders",
		])
			expect(isVisitorPage(path), path).toBe(false);
	});
});

// 28.12.2026: on a phone that speaks another language than the site, Chrome lays « Translate page? » over the tables of the installed till
describe("the browser's offer to translate the page", () => {
	it("stays on the pages of the customers: a tourist reads the card in his own language", () => {
		for (const path of ["/pos/order", "/pos/reservation", "/pos/guest/abc", "/pos/menu/Bistro", "/pos/shop/k1"]) expect(isCustomersPage(path), path).toBe(true);
	});

	it("never comes over the till, its sign-in page nor the screens of its devices", () => {
		for (const path of ["/pos", "/pos/", "/pos/account/login", "/pos/pair", "/pos/kds", "/pos/runner", "/pos/display"]) expect(isCustomersPage(path), path).toBe(false);
		expect(readFileSync("src/main.js", "utf8")).toContain("if (!isCustomersPage()) keepTheWords();");

		keepTheWords();
		expect(document.documentElement.getAttribute("translate")).toBe("no");
		expect(document.head.querySelector("meta[name=google]").content).toBe("notranslate");
	});
});

describe("no session", () => {
	it("is a browser with no user, or Frappe's Guest", () => {
		expect(hasNoSession("")).toBe(true);
		expect(hasNoSession("user_id=Guest; system_user=no")).toBe(true);
		expect(hasNoSession("full_name=Ana; user_id=ana%40example.com; system_user=yes")).toBe(
			false
		);
	});

	it("on a visitor's page asks nothing that wants a session; a signed-in cashier on it is asked as before", () => {
		expect(isAVisitorWithoutSession({ pathname: "/pos/order", cookie: "user_id=Guest" })).toBe(
			true
		);
		expect(
			isAVisitorWithoutSession({
				pathname: "/pos/account/login",
				cookie: "user_id=ana%40example.com",
			})
		).toBe(false);
		expect(isAVisitorWithoutSession({ pathname: "/pos/kds", cookie: "user_id=Guest" })).toBe(
			false
		);
	});
});

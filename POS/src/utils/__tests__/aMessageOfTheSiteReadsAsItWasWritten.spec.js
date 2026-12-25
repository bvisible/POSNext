/**
 * //// Neoffice — added file (no upstream equivalent). A message of the site reads on the till as it was written, on Frappe 16 as on Frappe 15 (seen on 25.12.2026 on a Frappe 16
 * //// site: « Un groupe d'options porte déjà le nom «&nbsp;Sirop&nbsp;». »). Frappe 16 hands each message through an HTML cleaner, which writes a no-break space and « & » as
 * //// entities, and every French message with a quotation holds one. The till shows a message as text, wherever it reads it from the answer.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (text) => text;
});
vi.mock("frappe-ui", () => ({ request: vi.fn(), getConfig: vi.fn() }));
vi.mock("@/utils/offline/db", () => ({ db: {} }));

const { asWritten } = await import("../siteMessage");
const { errorFromAnswer } = await import("../frappeRequest");
const { serverMessage } = await import("../shopScan");
const { receiptError } = await import("../offline/cashMovements");
const { guestFetch } = await import("@/stores/guestOrder");

const NB = "\u00a0";
const WRITTEN = `Le nom «${NB}Fish & Chips${NB}» est déjà pris.`;
const CLEANED = "Le nom «&nbsp;Fish &amp; Chips&nbsp;» est déjà pris.";
const body = (message) => ({ exc_type: "ValidationError", _server_messages: JSON.stringify([JSON.stringify({ message })]) });

/** A function of a page run as it is written, with what it reads of the page given. */
function ofTheFile(path, name) {
	const page = readFileSync(fileURLToPath(new URL(`../../${path}`, import.meta.url)), "utf8");
	const start = page.indexOf(`function ${name}(`);
	// It ends at the brace that stands under its first letter
	const under = page.slice(page.lastIndexOf("\n", start), start);
	return new Function("asWritten", `return ${page.slice(start, page.indexOf(`${under}}`, start) + under.length + 1)}`)(asWritten);
}

const READERS = {
	"a refusal of a call": (message) => errorFromAnswer("a.method", { status: 417 }, JSON.stringify(body(message))).messages[0],
	"a refusal of the shop's page": (message) => serverMessage(body(message)),
	"a receipt the site did not take": (message) => receiptError({ status: 417 }, body(message)).message,
	"a refusal of a guest's page": async (message) => {
		vi.stubGlobal("fetch", async () => new Response(JSON.stringify(body(message)), { status: 417 }));
		return guestFetch("a.method").catch((error) => error.message);
	},
	"a refusal of a booking": (message) => ofTheFile("pages/GuestReservation.vue", "refusalOf")({ ok: false }, body(message)),
	"a device that is not paired": (message) => ofTheFile("pages/PairDevice.vue", "serverMessage")(body(message)),
	"a display that is not let in": (message) => ofTheFile("stores/customerDisplay.js", "errorText")(new Error(JSON.parse(body(message)._server_messages)[0])),
	"a receipt of an expense": (message) => ofTheFile("components/sale/ExpenseDialog.vue", "extractAttachErrorMessage")(body(message), "receipt.jpg"),
};

describe.each(Object.entries(READERS))("%s", (_reader, read) => {
	it("reads the same whether Frappe 16 cleaned it or Frappe 15 sent it as it was", async () => {
		expect(await read(CLEANED)).toBe(WRITTEN);
		expect(await read(WRITTEN)).toBe(WRITTEN);
	});
});

describe("a message of the site", () => {
	it("keeps the signs that would make a tag as the site wrote them: some readers give the text to the page as HTML, to take its tags off", () => {
		expect(asWritten("&lt;img src=x onerror=alert(1)&gt;")).toBe("&lt;img src=x onerror=alert(1)&gt;");
		expect(asWritten("&amp;lt;b&amp;gt;")).toBe("&lt;b&gt;");
	});

	it("that is no text is left alone", () => {
		expect([asWritten(undefined), asWritten(null), asWritten(7)]).toEqual([undefined, null, 7]);
	});
});

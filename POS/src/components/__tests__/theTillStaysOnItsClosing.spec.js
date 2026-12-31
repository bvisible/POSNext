// @vitest-environment jsdom
//// Neoffice — added file (no upstream equivalent). Once a session is closed the till stays on it (validated on 28.12.2026): its figures, its Z as many times as it takes, then sign out
//// or open a session, whichever is tapped. The window of the next session opened by itself half a second after the closing, the evening itself.
import { flushPromises, mount } from "@vue/test-utils";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => {
	globalThis.__ = (text, args) => (args ? text.replace(/\{(\d+)\}/g, (_, i) => String(args[i])) : text);
	return { end: null, asked: [], printed: [], mailed: [], printer: null, fails: false, job: null, lacks: null };
});
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn(async (method, args) => {
		if (method.endsWith("get_closed_session")) {
			state.asked.push(args.opening_shift);
			if (state.end instanceof Error) throw state.end;
			return { message: state.end && structuredClone(state.end) };
		}
		if (method.endsWith("get_eod_email_defaults")) return { message: { recipients: "office@shop.test" } };
		// What the printer did of the Z (31.12.2026)
		if (method.endsWith("ticket_status")) return state.job;
		return {};
	}),
}));
vi.mock("@/utils/printEod", () => ({
	EOD_TILL_PRINTER: "__till__",
	getSavedEodPrinter: () => "",
	printEODReport: vi.fn(async (...args) => {
		if (state.fails) throw new Error("no paper");
		state.printed.push(args);
		return { job_token: "J-1" };
	}),
	emailPaper: vi.fn(async (paper, to) => state.mailed.push([paper.closingShift, paper.withTickets, to])),
	emailDefaultsArgsOf: () => ({}),
	pdfUrlOf: ({ closingShift }) => `/pdf/${closingShift}`,
}));
vi.mock("@/utils/qzTray", () => ({ getSavedPrinterName: () => "" }));
vi.mock("@/stores/cloudPrnt", () => ({
	useCloudPrntStore: () => ({
		get receiptPrinter() {
			return state.printer;
		},
		get receiptTrouble() {
			return state.lacks;
		},
		load: vi.fn(),
	}),
}));
vi.mock("../NeoDrawer.vue", () => ({
	default: {
		name: "NeoDrawer",
		props: ["modelValue", "title", "eyebrow", "cardStays"],
		emits: ["update:modelValue"],
		template: `<section v-if="modelValue"><h2>{{ title }}</h2><p data-test="eyebrow">{{ eyebrow }}</p><slot /><aside><slot name="card-head" /><slot name="card" /></aside><footer><slot name="foot" /></footer></section>`,
	},
}));

const { default: SessionEndDrawer } = await import("../SessionEndDrawer.vue");
const { useSessionEnd } = await import("@/composables/useSessionEnd");
const sessionEnd = useSessionEnd();

const TILES = [
	{ label: "Sales", value: "2'480.00 CHF", note: "Average ticket 25.85" },
	{ label: "Tickets", value: "96", note: "1 till session" },
	{ label: "Tips", value: "40.00 CHF", note: "" },
	{ label: "Cash Withdrawal", value: "780.00 CHF", note: "Left in the drawer 500.00" },
	{ label: "Cash difference", value: "0.00 CHF", note: "Balanced" },
];
const END = {
	opening_shift: "OS-1", pos_profile: "Till", closing_shift: "CS-1", person: "Sophie", closed_by: "", closed_on: "2026-12-26 22:41:07.5",
	tiles: TILES, people: [], without_float: false, in_hand: [], can_reopen: false,
};
const gap = (francs, euros) => [{ symbol: "", amount: francs }, ...(euros === undefined ? [] : [{ symbol: "€", amount: euros }])];
const at = (hours, minutes = 0, day = 26) => vi.setSystemTime(new Date(2026, 11, day, hours, minutes));

let wrapper;
async function open(end = {}, room = true) {
	window.matchMedia = () => ({ matches: room, addEventListener() {}, removeEventListener() {} });
	state.end = end instanceof Error ? end : { ...END, ...end };
	wrapper = mount(SessionEndDrawer, { global: { mocks: { __: globalThis.__ } } });
	await sessionEnd.show("OS-1");
	await flushPromises();
}
const has = (what) => wrapper.find(`[data-test="${what}"]`);
const said = (what) => has(what).text().replace(/\s+/g, " ");
const ways = () => wrapper.findAll('[data-test="session-end-sign-out"], [data-test="session-end-open-session"]').map((way) => way.attributes("data-test").replace("session-end-", ""));

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	at(22, 45);
	localStorage.clear();
	Object.assign(state, { asked: [], printed: [], mailed: [], printer: { label: "Star" }, fails: false, job: { status: "Printed" }, lacks: null });
});
afterEach(() => {
	wrapper?.unmount();
	sessionEnd.forget();
	vi.useRealTimers();
});

describe("the end of a session", () => {
	it("says that the till is closed, when, and the figures of its Z", async () => {
		await open();
		expect(wrapper.get("h2").text()).toBe("The till is closed");
		expect(said("eyebrow")).toBe("Closing · Till");
		expect(said("session-end-when")).toMatch(/^Closed on .*26.* at 22:41$/);
		for (const { label, value } of TILES) expect(said("session-end-figures").replace(/\s/g, "")).toContain(`${label}${value}`.replace(/\s/g, ""));
		expect(has("session-end-people").exists()).toBe(false);
	});

	it("offers to sign out first in the evening, and to open first the next day, on the same page", async () => {
		await open();
		expect(ways()).toEqual(["sign-out", "open-session"]);
		at(8, 0, 27);
		document.dispatchEvent(new Event("visibilitychange"));
		await flushPromises();
		expect(ways()).toEqual(["open-session", "sign-out"]);
		await has("session-end-open-session").trigger("click");
		expect(wrapper.emitted("open-session")).toHaveLength(1);
	});

	it("names each person when several sessions were closed together, a gap with them", async () => {
		await open({ people: [{ name: "Sophie", tickets: 1, sales: 80, differences: gap(0) }, { name: "Lou", tickets: 31, sales: 842, differences: gap(-5) }] });
		expect(said("session-end-people")).toMatch(/Sophie ?1 ticket ?80\.00 ?Balanced ?Lou ?31 tickets ?842\.00 ?gap -5\.00/);
	});

	// Seen on osiris on 28.12.2026: five euros missing were « gap -4.75 », their worth in francs, and no currency said
	it("says each money by itself, in the gap of a person as in what is handed in", async () => {
		await open({ people: [{ name: "Ana", tickets: 2, sales: 25, differences: gap(0, -5) }, { name: "Maud", tickets: 0, sales: 0, differences: gap(1, -5) }] });
		expect(said("session-end-people").replace(/\u00a0/g, " ")).toMatch(/Ana.*gap -5\.00 €.*Maud.*gap \+1\.00 · -5\.00 €/);
		wrapper.unmount();
		await open({ without_float: true, in_hand: [{ symbol: "", amount: 312.5 }, { symbol: "€", amount: 20 }] });
		expect(said("session-end-figures")).toMatch(/Cash to hand in ?312\.50 ?CHF ?20\.00 ?€/);
	});

	it("offers to open the day again only where the server says it may be", async () => {
		await open();
		expect(has("session-end-reopen").exists()).toBe(false);
		wrapper.unmount();
		await open({ can_reopen: true });
		await has("session-end-reopen").trigger("click");
		expect(wrapper.emitted("reopen")).toHaveLength(1);
	});

	it("keeps both ways on when the figures could not be read, and reads them again", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		await open(new Error("down"));
		expect(wrapper.get('[role="alert"]').text()).toContain("Its figures could not be read.");
		expect(ways()).toHaveLength(2);
		state.end = END;
		await wrapper.get('[role="alert"] button').trigger("click");
		await flushPromises();
		expect(has("session-end-figures").exists()).toBe(true);
	});
});

describe("a pad", () => {
	const PAD = { without_float: true, in_hand: [{ symbol: "", amount: 312.5 }], closed_by: "Marc", person: "Lou" };

	it("says who closed its session, and what its person hands in", async () => {
		await open(PAD, false);
		expect(wrapper.get("h2").text()).toBe("Your session is closed");
		expect(said("session-end-when")).toMatch(/ at 22:41 by Marc$/);
		expect(said("session-end-figures")).toMatch(/^Cash to hand in ?312\.50 ?CHF ?to the main till ?Sales/);
		// What left the drawer is the main till's to say
		expect(said("session-end-figures")).not.toContain("Cash Withdrawal");
		expect(said("session-end-open-session")).toContain("nothing to count: one tap");
	});

	it("has its two ways at the foot of the screen, once", async () => {
		await open(PAD, false);
		expect(wrapper.findAll("footer [data-test^='session-end-']")).toHaveLength(2);
		expect(wrapper.findAll("aside [data-test^='session-end-']")).toHaveLength(0);
	});
});

describe("its Z", () => {
	// « Printed » is said once the printer says it (31.12.2026): until then the Z is sent, or held by a printer that is away
	const theNextLook = async () => {
		await vi.advanceTimersByTimeAsync(1500);
		await flushPromises();
	};
	const lines = () => ["z-on-its-way", "z-done", "z-problem"].filter((name) => has(name).exists());

	it("is printed as many times as it takes, and says when, once the printer says so", async () => {
		await open();
		vi.useFakeTimers({ now: Date.now() });
		await has("z-print").trigger("click");
		await flushPromises();
		expect(said("z-on-its-way")).toBe("Sent to Star…");
		expect(lines()).toEqual(["z-on-its-way"]);
		expect(has("z-print").attributes("disabled")).toBeDefined();
		await theNextLook();
		expect(lines()).toEqual(["z-done"]);
		expect(said("z-done")).toBe("Printed at 22:45 on Star. Nothing came out? Tap again.");
		await wrapper.findAll("[data-z-tickets]")[1].trigger("click");
		await has("z-print").trigger("click");
		await flushPromises();
		expect(lines()).toEqual(["z-on-its-way"]);
		expect(state.printed).toEqual([["CS-1", "__till__", false], ["CS-1", "__till__", true]]);
	});

	it("is never said printed while the printer is away: it says what it waits for, and is asked for once", async () => {
		state.lacks = "off";
		state.job = { status: "Pending", printer_online: false };
		await open();
		vi.useFakeTimers({ now: Date.now() });
		await has("z-print").trigger("click");
		await theNextLook();
		expect(said("z-on-its-way")).toBe("Printer offline: the ticket will come out when it is back (60 min)");
		expect(lines()).toEqual(["z-on-its-way"]);
		await has("z-print").trigger("click");
		expect(state.printed).toHaveLength(1);
		// The PDF and the e-mail do not wait for the printer
		expect(has("z-pdf").attributes("disabled")).toBeUndefined();
		expect(has("z-email").attributes("disabled")).toBeUndefined();
		state.job = { status: "Expired", reason: "Not printed in time" };
		await theNextLook();
		expect(said("z-problem")).toBe("Not printed: Not printed in time");
		expect(lines()).toEqual(["z-problem"]);
		expect(has("z-print").attributes("disabled")).toBeUndefined();
	});

	it("says that it did not print, and can be asked again", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		await open();
		state.fails = true;
		await has("z-print").trigger("click");
		await flushPromises();
		expect(said("z-problem")).toContain("The report did not print.");
		state.fails = false;
		await has("z-print").trigger("click");
		await flushPromises();
		expect(has("z-problem").exists()).toBe(false);
		expect(state.printed).toHaveLength(1);
	});

	it("is sent to the address of the till, or to the one typed", async () => {
		await open();
		await has("z-email").trigger("click");
		await flushPromises();
		expect(has("z-address").element.value).toBe("office@shop.test");
		await wrapper.get("form").trigger("submit");
		await flushPromises();
		expect(state.mailed).toEqual([["CS-1", false, "office@shop.test"]]);
		expect(said("z-done")).toBe("Sent at 22:45 to office@shop.test.");
	});

	it("leaves the PDF and the e-mail to a till with no receipt printer", async () => {
		state.printer = null;
		await open();
		expect(has("z-print").attributes("disabled")).toBeDefined();
		expect(said("z-no-printer")).toContain("no receipt printer");
		const opened = vi.spyOn(window, "open").mockReturnValue(null);
		await has("z-pdf").trigger("click");
		expect(opened).toHaveBeenCalledWith("/pdf/CS-1", "_blank", "noopener");
	});
});

describe("the page read again", () => {
	it("comes back to the end it had left", async () => {
		await open();
		wrapper.unmount();
		sessionEnd.shown.value = false;
		expect(await sessionEnd.restore()).toBe(true);
		expect(sessionEnd.shown.value).toBe(true);
	});

	it("does not when the day was opened again, when somebody else signed in, or when nothing was closed", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		await open();
		state.end = null;
		expect(await sessionEnd.restore()).toBe(false);
		expect(localStorage.getItem("pos_session_end")).toBeNull();
		state.end = END;
		await sessionEnd.show("OS-1");
		state.end = new Error("Not permitted");
		expect(await sessionEnd.restore()).toBe(false);
		state.asked = [];
		expect(await sessionEnd.restore()).toBe(false);
		expect(state.asked).toEqual([]);
	});

	// Seen on osiris on 28.12.2026, on a till two people share: the server was asked for the closing of the one before, and refused it
	it("asks nothing for the person who signs in after her on the same till, and comes back to it for her", async () => {
		document.cookie = "user_id=maud@example.com";
		await open();
		document.cookie = "user_id=ana@example.com";
		state.asked = [];
		expect(await sessionEnd.restore()).toBe(false);
		expect(state.asked).toEqual([]);
		document.cookie = "user_id=maud@example.com";
		expect(await sessionEnd.restore()).toBe(true);
		document.cookie = "user_id=; expires=Thu, 01 Jan 1970 00:00:00 GMT";
	});
});

describe("the page of the till", () => {
	const page = readFileSync(path.resolve(__dirname, "../../pages/POSSale.vue"), "utf8");
	const body = (name) => page.slice(page.indexOf(`function ${name}(`)).split("\n}\n")[0];

	it("goes to the end of the session after a closing, and opens nothing by itself", () => {
		expect(body("handleShiftClosed")).toContain("sessionEnd.show(closed?.opening_shift)");
		expect(body("handleShiftClosed")).not.toContain("showOpenShiftDialog");
		expect(body("leaveAClosedSession")).toContain("sessionEnd.show(left)");
		expect(body("leaveAClosedSession")).not.toContain("showOpenShiftDialog");
	});

	it("is told by the server that a session was closed from the main till, and asks when the screen wakes", () => {
		expect(page).toContain("realtime?.on?.(SESSION_CLOSED, onSessionClosed)");
		expect(page).toContain('document.addEventListener("visibilitychange", onScreenAwake)');
	});

	it("forgets the end when a session opens and when the person signs out", () => {
		expect(body("handleShiftOpened")).toContain("sessionEnd.forget()");
		expect(body("confirmLogout")).toContain("sessionEnd.forget()");
	});
});

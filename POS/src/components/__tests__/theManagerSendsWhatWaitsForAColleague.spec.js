/**
 * //// Neoffice — added file (no upstream equivalent). A manager closes every session on a device that still holds a colleague's cash movement (26.12.2026): she sends it from the line that says so, it
 * //// is booked in her colleague's session at the time the money moved, and the amounts to count are read again. The window, its state and the queue are the real ones; the site and the device are not.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";

vi.hoisted(() => {
	globalThis.__ = (s, args) =>
		args ? String(s).replace(/\{(\d+)\}/g, (m, i) => args[i] ?? m) : s;
});
const device = vi.hoisted(() => ({ rows: [], said: [], errors: [] }));
const site = vi.hoisted(() => ({ asked: [], booked: [], receipts: [], book: null, reads: 0 }));

vi.mock("@/utils/apiWrapper", () => ({
	call: async (method, args) => {
		if (method.endsWith("get_open_shifts_recap")) {
			site.reads += 1;
			return { message: recap() };
		}
		if (method.endsWith("close_open_shifts")) {
			site.asked.push(["close"]);
			return { message: { closed: [], failed: [] } };
		}
		if (!method.endsWith("create_cash_entry")) return null;
		site.asked.push([args.pos_opening_shift, args.offline_id, args.moved_at]);
		return site.book(args);
	},
}));
vi.mock("@/utils/logger", () => ({
	logger: { create: () => new Proxy({}, { get: () => vi.fn() }) },
}));
vi.mock("@/utils/offline/offlineState", () => ({ offlineState: { isOffline: false } }));
vi.mock("@/utils/offline/db", () => {
	const find = (id) => device.rows.find((row) => row.id === id);
	return {
		getSetting: async () => null,
		setSetting: async () => true,
		db: {
			cash_movement_queue: {
				filter: (wanted) => ({
					toArray: async () => device.rows.filter(wanted).map((row) => ({ ...row })),
					count: async () => device.rows.filter(wanted).length,
				}),
				get: async (id) => (find(id) ? { ...find(id) } : undefined),
				update: async (id, change) => Object.assign(find(id), change),
			},
		},
	};
});
vi.mock("@/utils/offline/sync", () => ({ getPendingExpenses: async () => [] }));
vi.mock("../../composables/useToast", () => ({
	useToast: () => ({
		showError: (words) => device.errors.push(words),
		showSuccess: (words) => device.said.push(words),
	}),
}));
vi.mock("../EodPrintDialog.vue", () => ({ default: { render: () => null } }));
vi.mock("../../composables/useFormatters", () => ({
	useFormatters: () => ({
		formatCurrency: (value) => `CHF ${Number(value).toFixed(2)}`,
		formatQuantity: String,
	}),
}));
vi.mock("frappe-ui", () => ({ Button: { render: () => null }, Dialog: { render: () => null } }));
vi.mock("../ClosingFoot.vue", () => ({
	default: {
		props: ["primaryDisabled"],
		template: "<button data-close :disabled='primaryDisabled' />",
	},
}));

const { default: AllShiftsClosingActions } = await import("../AllShiftsClosingActions.vue");
const { default: AllShiftsClosingBody } = await import("../AllShiftsClosingBody.vue");
const { useAllShiftsClosing } = await import("../../composables/useAllShiftsClosing");

const PEOPLE = [
	["OS-MAUD", "Maud"],
	["OS-ANA", "Ana"],
	["OS-BEA", "Bea"],
];
const account = (person) => `${person.toLowerCase()}@example.test`;
/** What each drawer should hold: the 200.00 it opened with, and what the site has booked since. */
const recap = () => ({
	pos_profile: "Till",
	cash_mode_of_payment: "Cash",
	totals: {},
	shifts: PEOPLE.map(([name, person]) => ({
		opening_shift: name,
		user: account(person),
		full_name: person,
		started: "2026-12-26 08:00:00",
		invoices: 0,
		grand_total: 0,
		payments: [
			{
				mode_of_payment: "Cash",
				opening_amount: 200,
				expected_amount: site.booked
					.filter((one) => one.shift === name)
					.reduce((sum, one) => sum + one.amount, 200),
			},
		],
	})),
});
const TWO_PM = new Date("2026-12-26T14:00:00").getTime();
const moved = (id, person, direction, amount, more = {}) => ({
	id,
	offline_id: `pos_cash_${id}`,
	user: account(person),
	data: {
		pos_opening_shift: `OS-${person.toUpperCase()}`,
		pos_profile: "Till",
		direction,
		amount,
		moved_at: TWO_PM,
	},
	synced: false,
	refused: false,
	retry_count: 0,
	...more,
});
const refusal = (words) =>
	Object.assign(new Error(words), {
		status: 417,
		messages: [words],
		_server_messages: JSON.stringify([JSON.stringify({ message: words })]),
	});

let model;
async function open() {
	const wrapper = mount(
		defineComponent({
			setup() {
				model = useAllShiftsClosing(() => "Till");
				model.load();
				return () => [
					h(AllShiftsClosingBody, { model, posProfile: "Till", ownShift: "OS-MAUD" }),
					h(AllShiftsClosingActions, { model }),
				];
			},
		}),
		{ global: { mocks: { __: globalThis.__ } } }
	);
	await flushPromises();
	return wrapper;
}
/** What is read on it, its parts told apart. */
const words = ({ element }) => {
	const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
	const parts = [];
	while (texts.nextNode()) parts.push(texts.currentNode.textContent.replace(/\s+/g, " ").trim());
	return parts.filter(Boolean).join(" ");
};
const lines = (wrapper) => wrapper.findAll('[data-test="waiting-elsewhere"] li');
const send = (wrapper, index = 0) =>
	wrapper.findAll('[data-test="send-waiting"]')[index].trigger("click");
const expected = () =>
	Object.fromEntries(
		model.recap.value.shifts.map((shift) => [
			shift.full_name,
			shift.payments[0].expected_amount,
		])
	);
const countEverybody = (amount) => {
	for (const shift of model.recap.value.shifts)
		model.setCounted(shift, shift.payments[0], amount);
};

beforeEach(() => {
	document.cookie = `user_id=${encodeURIComponent(account("Maud"))}; path=/`;
	device.rows = [
		moved(1, "Ana", "out", 20, { attachment: { name: "bill.jpg", blob: new Blob(["photo"]) } }),
		moved(2, "Ana", "out", 5),
		moved(3, "Bea", "in", 50),
	];
	device.said = [];
	device.errors = [];
	Object.assign(site, {
		asked: [],
		booked: [],
		receipts: [],
		reads: 0,
		book: ({ pos_opening_shift: shift, offline_id: id }) => {
			const { direction, amount } = device.rows.find((row) => row.offline_id === id).data;
			site.booked.push({ shift, amount: direction === "out" ? -amount : amount });
			return { name: `JE-${id}` };
		},
	});
	globalThis.fetch = async (_url, { body }) => {
		site.receipts.push([body.get("journal_entry"), body.get("file").name]);
		return { ok: true, status: 200, json: async () => ({ message: { name: "FILE-1" } }) };
	};
});

it("sends what one colleague left, in her session and at the time the money moved, with its receipt, and nothing else", async () => {
	const wrapper = await open();
	expect(lines(wrapper).map(words)).toEqual([
		"Ana · Cash Out CHF 25.00 Send",
		"Bea · Cash In CHF 50.00 Send",
	]);
	await send(wrapper);
	await flushPromises();

	expect(site.asked).toEqual([
		["OS-ANA", "pos_cash_1", TWO_PM],
		["OS-ANA", "pos_cash_2", TWO_PM],
	]);
	expect(site.receipts).toEqual([["JE-pos_cash_1", "bill.jpg"]]);
	expect(device.rows.map((row) => row.synced)).toEqual([true, true, false]);
	expect(device.said).toEqual(["Cash movement of Ana sent"]);
	expect(lines(wrapper).map(words)).toEqual(["Bea · Cash In CHF 50.00 Send"]);
});

it("reads the amounts to count again, once, and keeps what is already counted", async () => {
	const wrapper = await open();
	countEverybody("175");
	const before = site.reads;
	await send(wrapper);
	await flushPromises();

	expect(site.reads - before).toBe(1);
	expect(expected()).toEqual({ Maud: 200, Ana: 175, Bea: 200 });
	expect(model.everyoneCounted.value).toBe(true);
	const [maud, ana] = model.recap.value.shifts;
	expect(model.differenceOf(ana, ana.payments[0])).toBe(0);
	expect(model.differenceOf(maud, maud.payments[0])).toBe(-25);
});

it("says why the site refused it under its line, which stays, and leaves the row to its cashier as it was", async () => {
	const before = structuredClone(device.rows[2]);
	site.book = () => {
		throw refusal("Shift is not open");
	};
	const wrapper = await open();
	await send(wrapper, 1);
	await flushPromises();

	expect(words(lines(wrapper)[1])).toBe("Bea · Cash In Shift is not open CHF 50.00 Send");
	expect(words(lines(wrapper)[0])).not.toContain("Shift is not open");
	expect(device.rows[2]).toEqual(before);
	expect(device.said).toEqual([]);

	// Sent once what refused it is settled: the reason goes with the line
	site.book = () => ({ name: "JE-3" });
	await send(wrapper, 1);
	await flushPromises();
	expect(wrapper.text()).not.toContain("Shift is not open");
});

it("says so when the site does not answer: the line waits, and can be sent again", async () => {
	site.book = () => {
		throw new TypeError("Failed to fetch");
	};
	const wrapper = await open();
	await send(wrapper);
	await flushPromises();

	expect(words(lines(wrapper)[0])).toBe("Ana · Cash Out The site did not answer CHF 25.00 Send");
	expect(device.rows[0]).toMatchObject({ synced: false, refused: false, retry_count: 0 });
	expect(wrapper.findAll('[data-test="send-waiting"]')[0].attributes("disabled")).toBeUndefined();
});

it("says that a receipt did not follow its movement, and why", async () => {
	const refused = { _server_messages: JSON.stringify([JSON.stringify({ message: "File too big" })]) };
	globalThis.fetch = async () => ({ ok: false, status: 417, json: async () => refused });
	await send(await open());
	await flushPromises();
	expect(site.booked).toHaveLength(2);
	expect(device.errors).toEqual(["The photo of the receipt was not attached: File too big"]);

	device.errors = [];
	Object.assign(device.rows[0], { synced: false, server_journal_entry: null });
	device.rows[0].attachment = { name: "bill.jpg", blob: new Blob(["photo"]) };
	device.rows[0].attachment_error = null;
	globalThis.fetch = async () => {
		throw new TypeError("Failed to fetch");
	};
	await send(await open());
	await flushPromises();
	expect(device.errors).toEqual([
		"The photo of the receipt was not attached: The site did not answer",
	]);
});

it("sends once when it is pressed twice, and nobody closes the sessions meanwhile", async () => {
	let answer;
	const book = site.book;
	site.book = (asked) =>
		new Promise((resolve) => {
			answer = () => resolve(book(asked));
		});
	const wrapper = await open();
	countEverybody("200");
	// Her drawer holds the 50.00 the figures miss: a gap to explain, until the movement is booked
	const bea = model.recap.value.shifts[2];
	model.setCounted(bea, bea.payments[0], "250");
	model.setReason(bea, { reason: "Other" });
	await flushPromises();
	expect(wrapper.find("[data-close]").attributes("disabled")).toBeUndefined();

	send(wrapper, 1);
	send(wrapper, 1);
	await flushPromises();
	for (const button of wrapper.findAll('[data-test="send-waiting"]'))
		expect(button.attributes("disabled")).toBeDefined();
	expect(wrapper.find("[data-close]").attributes("disabled")).toBeDefined();
	await model.closeAll();
	answer();
	await flushPromises();

	expect(site.asked).toEqual([["OS-BEA", "pos_cash_3", TWO_PM]]);
	expect(wrapper.find("[data-close]").attributes("disabled")).toBeUndefined();
});

it("sends nothing by itself, however often the figures are read", async () => {
	await open();
	await model.refresh();
	expect(site.asked).toEqual([]);
});

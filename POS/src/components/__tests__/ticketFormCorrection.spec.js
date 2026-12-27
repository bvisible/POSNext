/**
 * //// Neoffice — added file (no upstream equivalent). « Correct the payment » on the form of a ticket, in the desk (asked on 2026-12-27): the till
 * //// manager corrects how a ticket was paid without opening a session. The server says what is offered (ticket_correction.before_correcting), and
 * //// it does the correction (correct_ticket). The desk script is run here with a desk of its own.
 */
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";

const SCRIPT = readFileSync(
	new URL("../../../../pos_next/public/js/sales_invoice.js", import.meta.url),
	"utf8"
);
const NAME = "FA-2026-00012";
const TICKET = {
	name: NAME,
	time: "14:32",
	correctable: true,
	why_not: "",
	closing: "",
	modes: ["Cash", "Card", "Twint"],
	payments: [{ mode_of_payment: "Cash", amount: 30 }],
};

// The desk as the script meets it: the theme's head when `withHead` is true, stock Frappe otherwise. `loads`: how many forms run the script
function desk({ ticket = TICKET, withHead = true, refuse = false, loads = 1 } = {}) {
	const { document } = new JSDOM().window;
	const calls = { called: [], alerts: [], dialogs: [], messages: [], routes: [], cleared: [] };
	const providers = [];
	const handlers = [];
	const answer = { ticket };
	const form = { on: (doctype, map) => doctype === "Sales Invoice" && handlers.push(map) };
	if (withHead)
		form.add_hero_step_action = (doctype, provider) =>
			doctype === "Sales Invoice" && providers.push(provider);
	class Dialog {
		constructor(options) {
			Object.assign(this, { options, open: false, busy: false, values: {} });
			const wrapper = document.createElement("div");
			wrapper.innerHTML = options.fields
				.map(
					(field) => `<div data-field="${field.fieldname}">${field.options || ""}</div>`
				)
				.join("");
			this.$wrapper = [wrapper];
			this.hidden = Object.fromEntries(
				options.fields.map((field) => [field.fieldname, field.hidden || 0])
			);
			for (const field of options.fields) this.values[field.fieldname] = field.default;
			calls.dialogs.push(this);
		}
		show() {
			this.open = true;
		}
		hide() {
			this.open = false;
		}
		// Only what frappe.ui.Dialog really has
		set_df_property(field, _property, value) {
			this.hidden[field] = value;
		}
		get_value(field) {
			return this.values[field];
		}
		disable_primary_action() {
			this.busy = true;
		}
		enable_primary_action() {
			this.busy = false;
		}
		type(field, value) {
			this.values[field] = value;
			this.options.fields.find((one) => one.fieldname === field).onchange?.();
		}
		pick(mode) {
			[...this.$wrapper[0].querySelectorAll("[role=radio]")]
				.find((one) => one.textContent.trim() === mode)
				.click();
		}
		chosen() {
			return [...this.$wrapper[0].querySelectorAll('[aria-checked="true"]')].map((one) =>
				one.textContent.trim()
			);
		}
		text() {
			return this.$wrapper[0].textContent.replace(/\s+/g, " ").trim();
		}
		async go() {
			this.options.primary_action(this.values);
			await settle();
		}
	}
	const world = {
		frappe: {
			ui: { form, Dialog },
			provide(path) {
				path.split(".").reduce((at, key) => (at[key] ??= {}), world);
			},
			xcall: (method, args) => {
				calls.called.push([method.split(".").pop(), { ...args }]);
				if (method.endsWith("before_correcting")) return Promise.resolve(answer.ticket);
				return refuse
					? Promise.reject(new Error("refused"))
					: Promise.resolve({ cancelled: args.invoice, corrected: `${args.invoice}-1` });
			},
			set_route: (...route) => {
				calls.routes.push(route);
				return Promise.resolve();
			},
			model: { clear_doc: (_doctype, name) => calls.cleared.push(name) },
			show_alert: (alert) => calls.alerts.push(alert.message),
			msgprint: (message) => calls.messages.push(message),
			utils: { escape_html: (text) => String(text).replace(/</g, "&lt;") },
		},
		format_currency: (value) => `CHF ${Number(value).toFixed(2)}`,
		flt: (value) => Number(value) || 0,
		__: (text, args = []) => text.replace(/\{(\d+)\}/g, (_, index) => args[index]),
	};
	world.window = world;
	vm.createContext(world);
	for (let load = 0; load < loads; load += 1) vm.runInContext(`(() => {${SCRIPT}\n})()`, world);
	const refresh = async (frm) => {
		for (const map of handlers) map.refresh(frm);
		await settle();
	};
	const actions = (frm) => providers.map((provider) => provider(frm)).filter(Boolean);
	return { calls, refresh, actions, answer };
}

const form = (doc = {}) => ({
	doctype: "Sales Invoice",
	docname: NAME,
	doc: { docstatus: 1, is_return: 0, posa_pos_opening_shift: "S-1", currency: "CHF", ...doc },
	buttons: [],
	drawn: 0,
	add_custom_button(label, action) {
		this.buttons.push({ label, action });
	},
	toolbar: {
		refresh_hero() {
			this.drawn = (this.drawn || 0) + 1;
		},
	},
});
const settle = () => new Promise((resolve) => setTimeout(resolve));
async function openWindow(options) {
	const world = desk(options);
	const frm = form();
	await world.refresh(frm);
	await world.actions(frm)[0].run();
	await settle();
	return { ...world, frm, dialog: world.calls.dialogs[0] };
}
const sent = (calls) =>
	calls.called.filter(([method]) => method === "correct_ticket").map(([, args]) => args);

describe("« Correct the payment » on a ticket's form", () => {
	it("is one button of the head, drawn once the server offers it, however many forms ran the script", async () => {
		const world = desk({ loads: 2 });
		const frm = form();
		expect(world.actions(frm)).toEqual([]);
		await world.refresh(frm);
		expect(world.actions(frm)).toHaveLength(1);
		expect(world.actions(frm)[0]).toMatchObject({
			label: "Correct the payment",
			icon: "edit",
		});
		expect(frm.toolbar.drawn).toBeGreaterThan(0);
		expect(frm.buttons).toEqual([]);
	});

	it("is a button of the page where Frappe has no head", async () => {
		const world = desk({ withHead: false });
		const frm = form();
		await world.refresh(frm);
		expect(frm.buttons.map((button) => button.label)).toEqual(["Correct the payment"]);
	});

	it("asks the server about the tickets of a session only: not a draft, a return, a cancelled sale nor an ordinary invoice", async () => {
		for (const doc of [
			{ docstatus: 0 },
			{ docstatus: 2 },
			{ is_return: 1 },
			{ posa_pos_opening_shift: "" },
		]) {
			const world = desk();
			await world.refresh(form(doc));
			expect(world.calls.called).toEqual([]);
			expect(world.actions(form(doc))).toEqual([]);
		}
	});

	it("is absent for who is offered nothing", async () => {
		const world = desk({ ticket: null });
		const frm = form();
		await world.refresh(frm);
		expect(world.actions(frm)).toEqual([]);
	});

	it("takes the right mode in one press, with why, and opens the ticket sold again", async () => {
		const { dialog, calls } = await openWindow();
		expect(dialog.open).toBe(true);
		expect(dialog.chosen()).toEqual(["Cash"]);
		dialog.pick("Card");
		expect(dialog.chosen()).toEqual(["Card"]);
		dialog.type("reason", "  wrong key  ");
		await dialog.go();
		expect(sent(calls)).toEqual([
			{
				invoice: NAME,
				payments: JSON.stringify([{ mode_of_payment: "Card", amount: 30 }]),
				reason: "wrong key",
			},
		]);
		expect(dialog.open).toBe(false);
		expect(calls.routes).toEqual([["Form", "Sales Invoice", `${NAME}-1`]]);
		// The cancelled ticket is read again when somebody goes back to it
		expect(calls.cleared).toEqual([NAME]);
		expect(calls.alerts[0]).toContain(`${NAME}-1`);
	});

	it("says what is missing and sends nothing: no other mode, no reason", async () => {
		const { dialog, calls } = await openWindow();
		await dialog.go();
		expect(calls.alerts).toEqual([
			"Nothing to correct: the payments are the ones of the ticket.",
		]);
		dialog.pick("Card");
		await dialog.go();
		expect(calls.alerts[1]).toBe("Say why the ticket is corrected.");
		expect(sent(calls)).toEqual([]);
		expect(dialog.open).toBe(true);
	});

	it("takes several modes, whose amounts add up to what was paid", async () => {
		const { dialog, calls } = await openWindow();
		expect(dialog.hidden).toMatchObject({ amount_0: 1, amount_1: 1, amount_2: 1 });
		dialog.pick("Several modes");
		expect(dialog.hidden).toMatchObject({ amount_0: 0, amount_1: 0, amount_2: 0 });
		dialog.type("reason", "split");
		dialog.type("amount_0", 10);
		expect(dialog.text()).toContain("Ticket paid CHF 30.00: CHF 20.00 still to place.");
		await dialog.go();
		expect(sent(calls)).toEqual([]);
		dialog.type("amount_1", 25);
		expect(dialog.text()).toContain("Ticket paid CHF 30.00: CHF 5.00 too much.");
		dialog.type("amount_1", 20);
		expect(dialog.text()).toContain("Ticket paid CHF 30.00.");
		await dialog.go();
		expect(JSON.parse(sent(calls)[0].payments)).toEqual([
			{ mode_of_payment: "Cash", amount: 10 },
			{ mode_of_payment: "Card", amount: 20 },
		]);
	});

	it("starts a ticket paid in two modes from its two amounts", async () => {
		const { dialog } = await openWindow({
			ticket: {
				...TICKET,
				payments: [
					{ mode_of_payment: "Cash", amount: 6 },
					{ mode_of_payment: "Card", amount: 4 },
				],
			},
		});
		expect(dialog.chosen()).toEqual(["Several modes"]);
		expect([dialog.values.amount_0, dialog.values.amount_1, dialog.values.amount_2]).toEqual([
			6, 4, 0,
		]);
		expect(dialog.hidden.amount_0).toBe(0);
	});

	it("stays open when the server refuses", async () => {
		const { dialog, calls } = await openWindow({ refuse: true });
		dialog.pick("Card");
		dialog.type("reason", "x");
		await dialog.go();
		expect(dialog.open).toBe(true);
		expect(dialog.busy).toBe(false);
		expect(calls.routes).toEqual([]);
	});

	it("says why a ticket is not corrected, and opens the closing of a day that can be reopened", async () => {
		const { calls, dialog } = await openWindow({
			ticket: {
				...TICKET,
				correctable: false,
				why_not: "The session is closed.",
				closing: "CS-1",
			},
		});
		expect(dialog).toBeUndefined();
		expect(calls.messages[0].message).toContain("The session is closed.");
		calls.messages[0].primary_action.action();
		expect(calls.routes).toEqual([["Form", "POS Closing Shift", "CS-1"]]);

		const provider = await openWindow({
			ticket: { ...TICKET, correctable: false, why_not: "Paid through a provider." },
		});
		expect(provider.calls.messages[0].primary_action).toBeUndefined();
	});

	it("asks again when pressed: the session may have been closed since the ticket was opened", async () => {
		const world = desk();
		const frm = form();
		await world.refresh(frm);
		const [action] = world.actions(frm);
		world.answer.ticket = null;
		await action.run();
		await settle();
		expect(world.calls.dialogs).toEqual([]);
		expect(world.calls.messages).toHaveLength(1);
	});

	it("writes a mode of payment as text, never as markup", async () => {
		const { dialog } = await openWindow({
			ticket: { ...TICKET, modes: ["Cash", "<img src=x>"] },
		});
		expect(dialog.$wrapper[0].querySelector("img")).toBeNull();
	});
});

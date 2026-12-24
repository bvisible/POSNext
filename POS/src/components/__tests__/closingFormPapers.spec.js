/**
 * //// Neoffice — added file (no upstream equivalent). The paper of a closed session, on the form of the closing (22.12.2026): ONE button in the
 * //// page, « Print the Z », and a window that asks whether the tickets are wanted, then how the sheet goes out. It takes the place of four
 * //// papers (the end-of-day report, the cash report, the recap of all sessions, the mail). The desk script is run here with a desk of its own.
 */
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";

const SCRIPT = readFileSync(
	new URL(
		"../../../../pos_next/pos_next/doctype/pos_closing_shift/pos_closing_shift.js",
		import.meta.url
	),
	"utf8"
);

// The desk as the script meets it: the theme's head when `withHead` is true, stock Frappe otherwise.
function desk(withHead, { refuse = false, mayCancelEntries = true } = {}) {
	const { document } = new JSDOM().window;
	const providers = [];
	const handlers = {};
	const calls = { opened: [], called: [], alerts: [], dialogs: [] };
	const form = {
		on: (doctype, map) => {
			handlers[doctype] = map;
		},
	};
	if (withHead) {
		form.add_hero_step_action = (doctype, provider) => {
			if (doctype === "POS Closing Shift") providers.push(provider);
		};
	}
	class Dialog {
		constructor(options) {
			Object.assign(this, {
				options,
				label: options.primary_action_label,
				values: {},
				open: false,
				busy: false,
			});
			const wrapper = document.createElement("div");
			wrapper.innerHTML = options.fields.map((field) => field.options || "").join("");
			this.$wrapper = [wrapper];
			this.hidden = Object.fromEntries(
				options.fields.map((field) => [field.fieldname, field.hidden || 0])
			);
			calls.dialogs.push(this);
		}
		show() {
			this.open = true;
		}
		hide() {
			this.open = false;
		}
		set_df_property(field, _property, value) {
			this.hidden[field] = value;
		}
		// Only what frappe.ui.Dialog really has: a method made up here passed the specs and broke the window on a site (22.12.2026)
		set_primary_action(label, click) {
			this.label = label;
			if (click) this.options.primary_action = click;
		}
		disable_primary_action() {
			this.busy = true;
		}
		enable_primary_action() {
			this.busy = false;
		}
		get_value(field) {
			return this.values[field];
		}
		set_value(field, value) {
			this.values[field] = value;
		}
		pick(selector) {
			this.$wrapper[0].querySelector(selector).click();
		}
		chosen() {
			return [...this.$wrapper[0].querySelectorAll('[aria-checked="true"]')].map(
				(button) => button.dataset.zWay ?? button.dataset.zTickets
			);
		}
		async go() {
			this.options.primary_action(this.values);
			await new Promise((resolve) => setTimeout(resolve));
		}
	}
	vm.runInNewContext(SCRIPT, {
		frappe: {
			boot: { lang: "fr" },
			ui: { form, Dialog },
			datetime: { str_to_user: (day) => day },
			model: { can_cancel: (doctype) => doctype === "Journal Entry" && mayCancelEntries },
			xcall: (method, args) => {
				calls.called.push([method, { ...args }]);
				if (method.endsWith("get_eod_email_defaults"))
					return Promise.resolve({ recipients: "boss@example.com" });
				return refuse ? Promise.reject(new Error("no printer")) : Promise.resolve({});
			},
			show_alert: (alert) => calls.alerts.push(alert.message),
		},
		__: (text) => text,
		window: { open: (url) => calls.opened.push(url) },
		encodeURIComponent,
	});
	return { providers, handlers, calls };
}

// `batch` is what the closings made in one « close every session » share (a closing made alone has none)
const closing = (docstatus = 1, batch = "") => ({
	docstatus,
	doctype: "POS Closing Shift",
	docname: "POSA-CS-26-0000068",
	doc: { docstatus, closing_batch: batch, pos_profile: "Till 1", posting_date: "2026-12-21" },
	buttons: [],
	add_custom_button(label, action, group) {
		this.buttons.push({ label, group, action });
	},
	change_custom_button_type() {},
});

function openWindow(options) {
	const { providers, calls } = desk(true, options);
	providers[0](closing()).run();
	return { dialog: calls.dialogs[0], calls };
}

describe("the paper of a closed session, on the form of the closing", () => {
	it("is one button of the head, kept in its row, and it takes the place of the theme's own Print", () => {
		const { providers } = desk(true);
		expect(providers).toHaveLength(1);
		expect(providers[0](closing())).toMatchObject({
			label: "Print the Z",
			primary: true,
			keep: true,
			prints: true,
		});
	});

	it("is there for a session closed alone as for one closed with the others", () => {
		const { providers } = desk(true);
		expect(providers[0](closing(1, ""))).not.toBeNull();
		expect(providers[0](closing(1, "1ef4ef434090"))).not.toBeNull();
	});

	it("is offered on a validated closing only", () => {
		const { providers, handlers } = desk(true);
		expect(providers[0](closing(0))).toBeNull();
		expect(providers[0](closing(2))).toBeNull();
		const draft = closing(0);
		handlers["POS Closing Shift"].refresh(draft);
		expect(draft.buttons).toEqual([]);
	});

	it("leaves nothing behind « … », and is a button of the page, in no group, where the theme's head is missing", () => {
		const withHead = closing();
		desk(true).handlers["POS Closing Shift"].refresh(withHead);
		expect(withHead.buttons).toEqual([]);

		const stock = closing();
		desk(false).handlers["POS Closing Shift"].refresh(stock);
		expect(stock.buttons.map(({ label, group }) => [label, group])).toEqual([
			["Print the Z", undefined],
		]);
	});
});

// The closing takes back its entries itself, and makes the one it shared again for the others: offered in Frappe's « Cancel all », that one was
// cancelled first and nothing made it again (24.12.2026)
describe("a closing cancelled from its form", () => {
	it("does not offer to cancel its entries apart from it", () => {
		const form = closing();
		desk(true).handlers["POS Closing Shift"].refresh(form);
		expect([...form.ignore_doctypes_on_cancel_all]).toEqual(["Journal Entry"]);
	});

	it("still says that they cannot be cancelled to a person who has no right to", () => {
		const form = closing();
		desk(true, { mayCancelEntries: false }).handlers["POS Closing Shift"].refresh(form);
		expect([...(form.ignore_doctypes_on_cancel_all || [])]).toEqual([]);
	});
});

describe("the window of the Z", () => {
	it("starts on the sheet alone, as a PDF, and names its action by what it does", async () => {
		const { dialog, calls } = openWindow();
		expect(dialog.open).toBe(true);
		expect(dialog.options.eyebrow).toBe("Closing · Till 1 · 2026-12-21");
		expect(dialog.chosen()).toEqual(["0", "pdf"]);
		expect(dialog.label).toBe("Open the PDF");

		await dialog.go();
		expect(calls.opened).toEqual([
			"/api/method/pos_next.api.open_shifts.get_closing_recap_pdf?closing_shift=POSA-CS-26-0000068&with_tickets=0",
		]);
		expect(dialog.open).toBe(false);
	});

	it("opens the sheet with its tickets when they are asked for", async () => {
		const { dialog, calls } = openWindow();
		dialog.pick('[data-z-tickets="1"]');
		expect(dialog.chosen()).toEqual(["1", "pdf"]);
		await dialog.go();
		expect(calls.opened[0]).toContain("with_tickets=1");
	});

	it("sends it to the receipt printer of the till", async () => {
		const { dialog, calls } = openWindow();
		dialog.pick('[data-z-way="roll"]');
		expect(dialog.label).toBe("Print");
		await dialog.go();
		expect(calls.called).toEqual([
			[
				"pos_next.api.eod_report.print_on_till_printer",
				{ closing_shift: "POSA-CS-26-0000068", with_tickets: 0 },
			],
		]);
		expect(calls.alerts).toEqual(["The Z was sent to the receipt printer."]);
	});

	it("mails it to the addresses of the till, asked for once the mail is chosen", async () => {
		const { dialog, calls } = openWindow();
		expect(dialog.hidden.recipients).toBe(1);
		dialog.pick('[data-z-way="email"]');
		await new Promise((resolve) => setTimeout(resolve));
		expect(dialog.hidden.recipients).toBe(0);
		expect(dialog.values.recipients).toBe("boss@example.com");

		await dialog.go();
		expect(calls.called.at(-1)).toEqual([
			"pos_next.api.eod_report.send_eod_email",
			{
				closing_shift: "POSA-CS-26-0000068",
				with_tickets: 0,
				recipients: "boss@example.com",
			},
		]);
	});

	it("asks for an address rather than sending to nobody", async () => {
		const { dialog, calls } = openWindow();
		dialog.pick('[data-z-way="email"]');
		await new Promise((resolve) => setTimeout(resolve));
		dialog.values.recipients = "  ";
		await dialog.go();
		expect(calls.called.map(([method]) => method)).not.toContain(
			"pos_next.api.eod_report.send_eod_email"
		);
		expect(dialog.open).toBe(true);
	});

	it("stays open, ready for another way, when the printer refuses", async () => {
		const { dialog, calls } = openWindow({ refuse: true });
		dialog.pick('[data-z-way="roll"]');
		await dialog.go();
		expect(dialog.open).toBe(true);
		expect(dialog.busy).toBe(false);
		expect(calls.alerts).toEqual([]);
	});
});

// The cash report of a closing is read by the one who runs the till: the report is open to the role of the till manager.
describe("the cash report of a closing", () => {
	it("is open to the till manager, who has the closing and the invoices already", () => {
		const report = JSON.parse(
			readFileSync(
				new URL(
					"../../../../pos_next/pos_next/report/neopos_register/neopos_register.json",
					import.meta.url
				),
				"utf8"
			)
		);
		expect(report.roles.map((entry) => entry.role)).toContain("POSNext Manager");
		// A standard report is synced again only when its file is newer than the row of the instance: the date moves with the roles.
		expect(report.modified >= "2026-12-20").toBe(true);
	});
});

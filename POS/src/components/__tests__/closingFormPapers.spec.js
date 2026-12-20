/**
 * //// Neoffice — added file (no upstream equivalent). The papers of a closed session, on the form of the closing (20.12.2026): the
 * //// end-of-day report and the cash report are pills of the theme's head, kept in its row, and the end-of-day report offers its two
 * //// ways (the ticket on the till's receipt printer, the PDF on an A4 sheet). The desk script is run here with a desk of its own.
 */
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

const SCRIPT = readFileSync(
	new URL("../../../../pos_next/pos_next/doctype/pos_closing_shift/pos_closing_shift.js", import.meta.url),
	"utf8"
);

// The desk as the script meets it: the theme's head when `withHead` is true, stock Frappe otherwise.
function desk(withHead) {
	const providers = [];
	const handlers = {};
	const calls = { opened: [], menus: [], called: [], buttons: [] };
	const form = {
		on: (doctype, map) => {
			handlers[doctype] = map;
		},
	};
	if (withHead) {
		form.add_hero_step_action = (doctype, provider) => {
			if (doctype === "POS Closing Shift") providers.push(provider);
		};
		form.show_hero_menu = (anchor, items) => calls.menus.push({ anchor, items });
	}
	const frappe = {
		boot: { lang: "fr" },
		ui: { form },
		call: (args) => calls.called.push(args),
		show_alert: () => {},
		utils: { print: () => {} },
	};
	vm.runInNewContext(SCRIPT, {
		frappe,
		__: (text) => text,
		window: { open: (url) => calls.opened.push(url) },
		encodeURIComponent,
		JSON,
	});
	return { frappe, providers, handlers, calls };
}

// `batch` is what the closings made in one « close every session » share (a closing made alone has none)
const closing = (docstatus = 1, batch = "") => ({
	docstatus,
	doctype: "POS Closing Shift",
	docname: "POSA-CS-26-0000068",
	doc: { docstatus, language: "fr", closing_batch: batch },
	buttons: [],
	add_custom_button(label, action, group) {
		this.buttons.push({ label, group, action });
	},
});

describe("the papers of a closed session, on the form of the closing", () => {
	it("are the pills the head keeps in its row: the report, the cash report, and the recap of every session", () => {
		const { providers } = desk(true);
		expect(providers).toHaveLength(3);
		const [report, cash, recap] = providers.map((provider) => provider(closing(1, "1ef4ef434090")));
		expect(report).toMatchObject({ label: "End-of-day report", menu: true, keep: true });
		expect(cash).toMatchObject({ label: "Cash report (PDF)", keep: true });
		expect(recap).toMatchObject({ label: "Recap of all sessions (PDF)", keep: true });
		// the head's pill is drawn from an icon name or an icon of its own
		expect(report.icon).toBe("print");
		expect(cash.icon_svg).toContain("<svg");
		expect(recap.icon_svg).toContain("<svg");
	});

	it("are offered on a validated closing only", () => {
		const { providers } = desk(true);
		for (const provider of providers) {
			expect(provider(closing(0, "1ef4ef434090"))).toBeNull();
			expect(provider(closing(2, "1ef4ef434090"))).toBeNull();
		}
	});

	it("offer the recap of every session on a closing made with the other sessions only", () => {
		const { providers, calls } = desk(true);
		const recap = providers[2];
		expect(recap(closing(1))).toBeNull();
		recap(closing(1, "1ef4ef434090")).run();
		expect(calls.opened).toHaveLength(1);
		expect(calls.opened[0]).toContain("pos_next.api.open_shifts.get_closing_recap_pdf");
		expect(calls.opened[0]).toContain("closing_shift=POSA-CS-26-0000068");
	});

	it("give the end-of-day report as a ticket on the till's printer or as a PDF on A4", () => {
		const { providers, calls } = desk(true);
		const frm = closing();
		const report = providers[0](frm);
		const anchor = {};
		report.run(anchor);
		expect(calls.menus).toHaveLength(1);
		expect(calls.menus[0].anchor).toBe(anchor);
		expect(calls.menus[0].items.map((item) => item.label)).toEqual(["Ticket", "PDF"]);

		calls.menus[0].items[0].run();
		expect(calls.called[0]).toMatchObject({
			method: "pos_next.api.eod_report.print_on_till_printer",
			args: { closing_shift: "POSA-CS-26-0000068" },
		});

		calls.menus[0].items[1].run();
		const url = calls.opened[0];
		expect(url).toContain("frappe.utils.print_format.download_pdf");
		expect(url).toContain("name=POSA-CS-26-0000068");
		expect(url).toContain("format=POS%20Next%20EOD%20Report");
		expect(url).toContain("paper=a4");
	});

	it("open the cash report as a PDF", () => {
		const { providers, calls } = desk(true);
		providers[1](closing()).run();
		expect(calls.opened[0]).toContain("export_cash_report_pdf");
		expect(calls.opened[0]).toContain(encodeURIComponent('"pos_closing_shift":"POSA-CS-26-0000068"'));
	});

	it("leave only the e-mail behind « … » when the head draws the pills", () => {
		const { handlers } = desk(true);
		const frm = closing();
		handlers["POS Closing Shift"].refresh(frm);
		expect(frm.buttons.map((button) => button.label)).toEqual(["Send the end-of-day report by e-mail"]);
	});

	it("keep the buttons of the Print group where the theme's head is missing", () => {
		const { handlers, providers } = desk(false);
		expect(providers).toHaveLength(0);
		const frm = closing();
		handlers["POS Closing Shift"].refresh(frm);
		expect(frm.buttons.map((button) => button.label)).toEqual([
			"Print EOD Report",
			"Cash report (PDF)",
			"Send the end-of-day report by e-mail",
		]);
		expect(new Set(frm.buttons.map((button) => button.group))).toEqual(new Set(["Print"]));
	});

	it("add the recap of every session to the Print group of a closing made with the other sessions", () => {
		const { handlers } = desk(false);
		const frm = closing(1, "1ef4ef434090");
		handlers["POS Closing Shift"].refresh(frm);
		const recap = frm.buttons.find((button) => button.label === "Recap of all sessions (PDF)");
		expect(recap.group).toBe("Print");
	});
});

// The cash report of a closing is read by the one who runs the till: the report is open to the role of the till manager.
describe("the cash report of a closing", () => {
	it("is open to the till manager, who has the closing and the invoices already", () => {
		const report = JSON.parse(
			readFileSync(
				new URL("../../../../pos_next/pos_next/report/neopos_register/neopos_register.json", import.meta.url),
				"utf8"
			)
		);
		expect(report.roles.map((entry) => entry.role)).toContain("POSNext Manager");
		// A standard report is synced again only when its file is newer than the row of the instance: the date moves with the roles.
		expect(report.modified >= "2026-12-20").toBe(true);
	});
});

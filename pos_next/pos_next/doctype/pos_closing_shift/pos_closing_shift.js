// Copyright (c) 2020, Youssef Restom and contributors
// For license information, please see license.txt

frappe.ui.form.on("POS Closing Shift", {
	onload: function (frm) {
		frm.set_query("pos_profile", function (doc) {
			return {
				filters: { user: doc.user },
			};
		});

		frm.set_query("user", function (doc) {
			return {
				query: "pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift.get_cashiers",
				filters: { parent: doc.pos_profile },
			};
		});

		frm.set_query("pos_opening_shift", function (doc) {
			return { filters: { status: "Open", docstatus: 1 } };
		});

		if (frm.doc.docstatus === 0)
			frm.set_value("period_end_date", frappe.datetime.now_datetime());
		if (frm.doc.docstatus === 1) set_html_data(frm);
	},

	refresh(frm) {
		if (frm.doc.docstatus !== 1) return;

		//// Neoffice — with the theme's head (20.12.2026) the end-of-day report and the cash report are two pills of the head,
		//// registered below, and no longer two lines behind its « … » menu; stock Frappe keeps the two buttons of the « Print » group.
		if (!papers_are_in_the_head()) {
			frm.add_custom_button(
				__("Print EOD Report"),
				() => {
					frappe.utils.print(
						frm.doctype,
						frm.docname,
						"POS Next EOD Report",
						frm.doc.letter_head,
						frm.doc.language || frappe.boot.lang
					);
				},
				__("Print")
			);

			//// Neoffice — the cash report of this closing on A4 paper: the register narrowed to what the closing
			//// counted (neopos_register.apply_closing) with the drawer's cash control. Upstream prints only the 80 mm EOD ticket,
			//// and its Payments and Cash Control report lists the closings without a sheet to print.
			frm.add_custom_button(
				__("Cash report (PDF)"),
				() => open_cash_report(frm),
				__("Print")
			);

			//// Neoffice — the recap of the whole till, found again from a closing made with the other sessions (20.12.2026).
			if (frm.doc.closing_batch) {
				frm.add_custom_button(__("Recap of all sessions (PDF)"), () => open_recap(frm), __("Print"));
			}
		}

		//// Neoffice — the same report by e-mail, as the till's window offers it (20.12.2026). It waits behind « … » with the
		//// linked documents: the head keeps its three gestures, and a menu of one line is no menu.
		frm.add_custom_button(
			__("Send the end-of-day report by e-mail"),
			() => send_report_by_email(frm),
			__("Print")
		);
	},

	pos_opening_shift(frm) {
		if (frm.doc.pos_opening_shift && frm.doc.user) {
			reset_values(frm);
			frappe.run_serially([
				() => frm.trigger("set_opening_amounts"),
				() => frm.trigger("get_pos_invoices"),
				() => frm.trigger("get_pos_payments"),
			]);
		}
	},

	set_opening_amounts(frm) {
		return frappe.db
			.get_doc("POS Opening Shift", frm.doc.pos_opening_shift)
			.then(({ balance_details }) => {
				balance_details.forEach((detail) => {
					frm.add_child("payment_reconciliation", {
						mode_of_payment: detail.mode_of_payment,
						opening_amount: detail.amount || 0,
						expected_amount: detail.amount || 0,
					});
				});
			});
	},

	get_pos_invoices(frm) {
		frappe.call({
			method: "pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift.get_pos_invoices",
			args: {
				pos_opening_shift: frm.doc.pos_opening_shift,
			},
			callback: (r) => {
				let pos_docs = r.message;
				set_form_data(pos_docs, frm);
				refresh_fields(frm);
				set_html_data(frm);
			},
		});
	},

	get_pos_payments(frm) {
		frappe.call({
			method: "pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift.get_payments_entries",
			args: {
				pos_opening_shift: frm.doc.pos_opening_shift,
			},
			callback: (r) => {
				let pos_payments = r.message;
				set_form_payments_data(pos_payments, frm);
				refresh_fields(frm);
				set_html_data(frm);
			},
		});
	},
});

//// Neoffice — the papers of a closed session, in the head of the document (20.12.2026). The end-of-day report was a line behind the
//// « … » menu that printed a small file in the format of a ticket (the 80 mm print format of the roll): it is now a pill with its two
//// ways, the ticket on the till's receipt printer (the same call as the till's window) and the PDF on an A4 sheet; the cash report (A4)
//// is the pill beside it. `keep` holds them in the row of the head, before « Linked documents » and next to « Print ».
const EOD_PRINT_FORMAT = "POS Next EOD Report";

function papers_are_in_the_head() {
	return Boolean(frappe.ui.form.add_hero_step_action && frappe.ui.form.show_hero_menu);
}

function open_eod_pdf(frm) {
	window.open(
		"/api/method/frappe.utils.print_format.download_pdf?doctype=" +
			encodeURIComponent(frm.doctype) +
			"&name=" +
			encodeURIComponent(frm.docname) +
			"&format=" +
			encodeURIComponent(EOD_PRINT_FORMAT) +
			"&no_letterhead=1&paper=a4&language=" +
			encodeURIComponent(frm.doc.language || frappe.boot.lang || ""),
		"_blank"
	);
}

function print_eod_on_the_till_printer(frm) {
	frappe.call({
		method: "pos_next.api.eod_report.print_on_till_printer",
		args: { closing_shift: frm.docname },
		freeze: true,
		callback: () =>
			frappe.show_alert({
				message: __("The report was sent to the receipt printer."),
				indicator: "green",
			}),
	});
}

function open_cash_report(frm) {
	window.open(
		"/api/method/pos_next.pos_next.report.neopos_register.neopos_register.export_cash_report_pdf?filters=" +
			encodeURIComponent(JSON.stringify({ pos_closing_shift: frm.docname })),
		"_blank"
	);
}

//// Neoffice — the recap sheet of every session closed together with this closing: the same A4 sheet the closing window printed.
function open_recap(frm) {
	window.open(
		"/api/method/pos_next.api.open_shifts.get_closing_recap_pdf?closing_shift=" + encodeURIComponent(frm.docname),
		"_blank"
	);
}

function send_report_by_email(frm) {
	frappe.call({
		method: "pos_next.api.eod_report.get_eod_email_defaults",
		args: { closing_shift: frm.docname },
		callback: (r) => {
			frappe.prompt(
				[
					{
						fieldname: "recipients",
						fieldtype: "Small Text",
						label: __("Recipients"),
						reqd: 1,
						default: (r.message || {}).recipients || "",
					},
				],
				(values) =>
					frappe.call({
						method: "pos_next.api.eod_report.send_eod_email",
						args: { closing_shift: frm.docname, recipients: values.recipients },
						freeze: true,
						callback: () =>
							frappe.show_alert({
								message: __("The report was sent by e-mail."),
								indicator: "green",
							}),
					}),
				__("Send by e-mail"),
				__("Send")
			);
		},
	});
}

if (papers_are_in_the_head()) {
	const FILE_ICON =
		'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h8"/></svg>';
	frappe.ui.form.add_hero_step_action("POS Closing Shift", (frm) =>
		frm.doc.docstatus === 1
			? {
					label: __("End-of-day report"),
					icon: "print",
					menu: true,
					keep: true,
					run: (anchor) =>
						frappe.ui.form.show_hero_menu(anchor, [
							{ label: __("Ticket"), run: () => print_eod_on_the_till_printer(frm) },
							{ label: __("PDF"), run: () => open_eod_pdf(frm) },
						]),
			  }
			: null
	);
	frappe.ui.form.add_hero_step_action("POS Closing Shift", (frm) =>
		frm.doc.docstatus === 1
			? {
					label: __("Cash report (PDF)"),
					icon_svg: FILE_ICON,
					keep: true,
					run: () => open_cash_report(frm),
			  }
			: null
	);
	//// Neoffice — a third pill when this closing was made with the other sessions of the till (20.12.2026): their recap sheet.
	frappe.ui.form.add_hero_step_action("POS Closing Shift", (frm) =>
		frm.doc.docstatus === 1 && frm.doc.closing_batch
			? {
					label: __("Recap of all sessions (PDF)"),
					icon_svg: FILE_ICON,
					keep: true,
					run: () => open_recap(frm),
			  }
			: null
	);
}

frappe.ui.form.on("POS Closing Shift Detail", {
	closing_amount: (frm, cdt, cdn) => {
		const row = locals[cdt][cdn];
		frappe.model.set_value(
			cdt,
			cdn,
			"difference",
			flt(row.expected_amount - row.closing_amount)
		);
	},
});

function set_form_data(data, frm) {
	data.forEach((d) => {
		const conversion_rate = get_conversion_rate(d);
		const is_return = d.is_return;

		// Credit returns with no payment rows were added to customer credit —
		// no money entered or left the drawer.  Skip entirely.
		if (is_return && (!d.payments || d.payments.length === 0)) {
			add_to_pos_transaction(d, frm, 0);
			return;
		}

		const base_grand = get_base_value(d, "grand_total", "base_grand_total", conversion_rate);
		const base_net = get_base_value(d, "net_total", "base_net_total", conversion_rate);

		// Cash-basis figures, mirroring _process_invoice() in the Python module.
		// paid_amount is the raw tendered total, so change handed back to the
		// customer must be netted out — it never stayed in the drawer.
		const base_change = get_base_value(
			d,
			"change_amount",
			"base_change_amount",
			conversion_rate
		);
		const base_paid =
			get_base_value(d, "paid_amount", "base_paid_amount", conversion_rate) - base_change;
		const collected = is_return ? base_grand : base_paid;
		const outstanding = is_return ? 0 : base_grand - base_paid;

		add_to_pos_transaction(d, frm, base_grand);
		frm.doc.grand_total += base_grand;
		frm.doc.net_total += base_net;
		frm.doc.total_quantity += flt(d.total_qty);
		frm.doc.collected_amount += collected;
		frm.doc.outstanding_total += outstanding;
		add_to_payments(d, frm, conversion_rate);
		add_to_taxes(d, frm, conversion_rate);
	});
}

function set_form_payments_data(data, frm) {
	data.forEach((d) => {
		add_to_pos_payments(d, frm);
		add_pos_payment_to_payments(d, frm);
	});
}

function add_to_pos_transaction(d, frm, base_grand_total) {
	if (base_grand_total === undefined) {
		base_grand_total = get_base_value(
			d,
			"grand_total",
			"base_grand_total",
			get_conversion_rate(d)
		);
	}
	const child = {
		posting_date: d.posting_date,
		grand_total: base_grand_total,
		transaction_currency: d.currency,
		transaction_amount: flt(d.grand_total),
		customer: d.customer,
	};
	if (d.doctype === "POS Invoice") {
		child.pos_invoice = d.name;
	} else {
		child.sales_invoice = d.name;
	}
	frm.add_child("pos_transactions", child);
}

function add_to_pos_payments(d, frm) {
	frm.add_child("pos_payments", {
		payment_entry: d.name,
		posting_date: d.posting_date,
		paid_amount: d.paid_amount,
		customer: d.party,
		mode_of_payment: d.mode_of_payment,
	});
}

function add_to_payments(d, frm, conversion_rate) {
	let cash_mode_of_payment = get_value(
		"POS Profile",
		frm.doc.pos_profile,
		"posa_cash_mode_of_payment"
	);
	if (!cash_mode_of_payment) {
		cash_mode_of_payment = "Cash";
	}

	// Cross-branch return safety net: collect known modes from opening balance
	// so we can remap foreign payment modes on return invoices.
	const known_modes = new Set(frm.doc.payment_reconciliation.map((pay) => pay.mode_of_payment));

	// Aggregate each payment row's amount into the reconciliation buckets.
	d.payments.forEach((p) => {
		let mode = p.mode_of_payment;

		// Remap foreign modes on return invoices to the profile's cash mode.
		if (d.is_return && !known_modes.has(mode)) {
			mode = cash_mode_of_payment;
		}

		aggregate_payment(frm, mode, get_base_value(p, "amount", "base_amount", conversion_rate));
	});

	// Subtract change_amount once from the cash mode.  change_amount is an
	// invoice-level field — handling it outside the loop avoids double-subtraction
	// when multiple payment rows share the same cash mode.
	const base_change = get_base_value(d, "change_amount", "base_change_amount", conversion_rate);
	if (base_change) {
		aggregate_payment(frm, cash_mode_of_payment, -base_change);
	}
}

function aggregate_payment(frm, mode_of_payment, amount) {
	const payment = frm.doc.payment_reconciliation.find(
		(pay) => pay.mode_of_payment === mode_of_payment
	);
	if (payment) {
		payment.expected_amount += flt(amount);
	} else {
		frm.add_child("payment_reconciliation", {
			mode_of_payment: mode_of_payment,
			opening_amount: 0,
			expected_amount: flt(amount),
		});
	}
}

function add_pos_payment_to_payments(p, frm) {
	aggregate_payment(
		frm,
		p.mode_of_payment,
		get_base_value(p, "paid_amount", "base_paid_amount")
	);
}

function add_to_taxes(d, frm, conversion_rate) {
	d.taxes.forEach((t) => {
		const tax_amount = get_base_value(t, "tax_amount", "base_tax_amount", conversion_rate);
		const tax = frm.doc.taxes.find(
			(tx) => tx.account_head === t.account_head && tx.rate === t.rate
		);
		if (tax) {
			tax.amount += flt(tax_amount);
		} else {
			frm.add_child("taxes", {
				account_head: t.account_head,
				rate: t.rate,
				amount: tax_amount,
			});
		}
	});
}

function reset_values(frm) {
	frm.set_value("pos_transactions", []);
	frm.set_value("payment_reconciliation", []);
	frm.set_value("pos_payments", []);
	frm.set_value("taxes", []);
	frm.set_value("grand_total", 0);
	frm.set_value("net_total", 0);
	frm.set_value("collected_amount", 0);
	frm.set_value("outstanding_total", 0);
	frm.set_value("total_quantity", 0);
}

function refresh_fields(frm) {
	frm.refresh_field("pos_transactions");
	frm.refresh_field("payment_reconciliation");
	frm.refresh_field("pos_payments");
	frm.refresh_field("taxes");
	frm.refresh_field("grand_total");
	frm.refresh_field("net_total");
	frm.refresh_field("collected_amount");
	frm.refresh_field("outstanding_total");
	frm.refresh_field("total_quantity");
}

function set_html_data(frm) {
	frappe.call({
		method: "get_payment_reconciliation_details",
		doc: frm.doc,
		callback: (r) => {
			frm.get_field("payment_reconciliation_details").$wrapper.html(r.message);
		},
	});
}

const get_value = (doctype, name, field) => {
	let value;
	frappe.call({
		method: "frappe.client.get_value",
		args: {
			doctype: doctype,
			filters: { name: name },
			fieldname: field,
		},
		async: false,
		callback: function (r) {
			if (!r.exc) {
				value = r.message[field];
			}
		},
	});
	return value;
};

const get_conversion_rate = (doc) =>
	doc.conversion_rate ||
	doc.exchange_rate ||
	doc.target_exchange_rate ||
	doc.plc_conversion_rate ||
	1;

const get_base_value = (doc, field, base_field, conversion_rate) => {
	const base_fieldname = base_field || `base_${field}`;
	const base_value = doc[base_fieldname];
	if (base_value !== undefined && base_value !== null && base_value !== "") {
		return flt(base_value);
	}

	const value = doc[field];
	if (value === undefined || value === null || value === "") {
		return 0;
	}

	if (!conversion_rate) {
		conversion_rate =
			doc.conversion_rate ||
			doc.exchange_rate ||
			doc.target_exchange_rate ||
			doc.plc_conversion_rate ||
			1;
	}

	return flt(value) * flt(conversion_rate || 1);
};

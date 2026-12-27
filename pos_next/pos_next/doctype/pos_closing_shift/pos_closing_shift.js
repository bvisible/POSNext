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

		//// Neoffice — cancelling a closing opens the day again (23.12.2026): « Cancel » asks why, as the till does, and the server refuses a
		//// cancellation without it. Upstream's answered « permanently cancel? », which said neither what happens nor to whom the session goes.
		frm.savecancel = () => ask_to_reopen(frm);
		read_the_reopening(frm);

		//// Neoffice — the closing takes its entries back itself and makes the one it shares with other closings again for them (on_cancel).
		//// Frappe's « Cancel all » offered to cancel them first: the money of the others was gone from the books (24.12.2026). A person who
		//// may not cancel an entry is still told so there, as before.
		if (frappe.model.can_cancel("Journal Entry"))
			frm.ignore_doctypes_on_cancel_all = ["Journal Entry"];

		//// Neoffice — one button in the page, « Print the Z » (22.12.2026), for the four papers that waited behind « … » or stood side by side (the
		//// end-of-day report, the cash report, the recap of all sessions, the mail): upstream has the first one only, in a « Print » group. The
		//// theme's head draws it as a pill (registered below); stock Frappe has it as a button of the page.
		if (!has_a_head()) {
			frm.add_custom_button(__("Print the Z"), () => print_the_z(frm));
			frm.change_custom_button_type(__("Print the Z"), null, "primary");
		}
		//// Neoffice — the mail, the cash report and the recap had each a button here: they are ways out of that window.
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

//// Neoffice — the Z of a closing (22.12.2026): the same A4 sheet for every closing, one session or several closed together. The window asks
//// whether the tickets are wanted, then how the sheet goes out: a PDF, the till's receipt printer, or an e-mail. The four papers it replaces
//// said the same figures in four layouts, and the sheet itself was offered only on closings made with the other sessions.
const Z_WAYS = [
	{ value: "pdf", label: () => __("PDF"), action: () => __("Open the PDF") },
	{ value: "roll", label: () => __("Receipt printer"), action: () => __("Print") },
	{ value: "email", label: () => __("E-mail"), action: () => __("Send") },
];

//// Neoffice — the head of a document is the theme's; without the theme the button is the page's own.
function has_a_head() {
	return Boolean(frappe.ui.form.add_hero_step_action);
}

//// Neoffice — what the three ways out send: the closing, and whether its tickets are wanted.
function z_args(frm, state) {
	return { closing_shift: frm.docname, with_tickets: state.tickets ? 1 : 0 };
}

//// Neoffice — the ways out, one function each: the PDF in a tab, the till's printer, the mail.
const Z_ROADS = {
	pdf(frm, state) {
		const args = z_args(frm, state);
		window.open(
			`/api/method/pos_next.api.open_shifts.get_closing_recap_pdf?closing_shift=${encodeURIComponent(
				args.closing_shift
			)}&with_tickets=${args.with_tickets}`,
			"_blank"
		);
		return Promise.resolve();
	},
	roll(frm, state) {
		return frappe
			.xcall("pos_next.api.eod_report.print_on_till_printer", z_args(frm, state))
			.then(() =>
				frappe.show_alert({
					message: __("The Z was sent to the receipt printer."),
					indicator: "green",
				})
			);
	},
	email(frm, state) {
		return frappe
			.xcall("pos_next.api.eod_report.send_eod_email", {
				...z_args(frm, state),
				recipients: state.recipients,
			})
			.then(() =>
				frappe.show_alert({ message: __("The Z was sent by e-mail."), indicator: "green" })
			);
	},
};

//// Neoffice — the drawing of a choice: one page, or the same page with the list behind it.
function z_drawing(with_tickets) {
	const page = (x, lines) =>
		`<g transform="translate(${x} 6)"><rect width="46" height="62" rx="2.5" class="z-page"/>${lines
			.map(
				([y, width, height]) =>
					`<rect x="6" y="${y}" width="${width}" height="${height}" rx="1" class="z-line"/>`
			)
			.join("")}</g>`;
	const sheet = [
		[7, 22, 3],
		[14, 34, 8],
		[27, 34, 1.6],
		[32, 34, 1.6],
		[40, 15, 1.6],
		[45, 15, 1.6],
		[50, 15, 1.6],
	];
	const list = [8, 14, 20, 26, 32, 38, 44, 50].map((y) => [y, 34, 1.6]);
	return `<svg viewBox="0 0 120 74" aria-hidden="true">${
		with_tickets ? page(58, list) + page(22, sheet) : page(37, sheet)
	}</svg>`;
}

//// Neoffice — the look of the two cards and of the ways out, in the variables of the theme's window model.
const Z_STYLE = `<style>
.z-choice { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); }
.z-choice button { padding: 12px; border: 1px solid var(--dlg-border, #dcd4c7); border-radius: 12px; background: var(--dlg-outline-bg, #fff);
	color: var(--text-color, #141414); font: inherit; text-align: start; }
.z-choice button[aria-checked="true"] { border-color: var(--dlg-ink, #141414); box-shadow: inset 0 0 0 1px var(--dlg-ink, #141414); }
.z-choice button:focus-visible { outline: 2px solid var(--dlg-step-now, #f55d1a); outline-offset: 2px; }
.z-choice svg { display: block; width: 100%; height: 92px; margin-bottom: 10px; border-radius: 8px; background: var(--dlg-step-done-bg, #f6f3ed); }
.z-choice .z-page { fill: var(--dlg-outline-bg, #fff); stroke: var(--dlg-border, #dcd4c7); }
.z-choice .z-line { fill: var(--dlg-step-todo, #dcd4c7); }
.z-choice b, .z-choice small { display: block; }
.z-choice small { color: var(--dlg-text-muted, #6f665a); font-size: 13px; }
.z-ways { grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); }
.z-ways button { min-height: 44px; padding: 8px 10px; text-align: center; font-weight: 600; }
.z-label { margin: 4px 0 8px; font-weight: 600; }
/* //// Neoffice — the three facts of the reopening window (24.12.2026) */
.z-facts { margin: 0; padding-inline-start: 18px; color: var(--dlg-text-muted, #6f665a); line-height: 1.5; }
</style>`;

//// Neoffice — the window of the Z: what is on the paper, then how it goes out.
function print_the_z(frm) {
	const state = { tickets: false, way: "pdf", recipients: "" };
	const card = (tickets, title, text) =>
		`<button type="button" role="radio" data-z-tickets="${tickets ? 1 : 0}">${z_drawing(
			tickets
		)}<b>${title}</b><small>${text}</small></button>`;
	const dialog = new frappe.ui.Dialog({
		title: __("Print the Z"),
		eyebrow: [
			__("Closing"),
			frm.doc.pos_profile,
			frappe.datetime.str_to_user(frm.doc.posting_date),
		]
			.filter(Boolean)
			.join(" · "),
		fields: [
			{
				fieldtype: "HTML",
				fieldname: "paper",
				options: `${Z_STYLE}<div class="z-choice" role="radiogroup" aria-label="${__(
					"What to print"
				)}">
					${card(false, __("Without the tickets"), __("One page: totals, cash drawer, payments, VAT"))}
					${card(true, __("With the tickets"), __("The same page, then the list of the tickets"))}
				</div>`,
			},
			{
				fieldtype: "HTML",
				fieldname: "way",
				options: `<div class="z-label">${__("How should it come out?")}</div>
					<div class="z-choice z-ways" role="radiogroup" aria-label="${__("How should it come out?")}">
					${Z_WAYS.map(
						(way) =>
							`<button type="button" role="radio" data-z-way="${
								way.value
							}">${way.label()}</button>`
					).join("")}
				</div>`,
			},
			{
				fieldtype: "Data",
				fieldname: "recipients",
				label: __("E-mail address(es), separated by commas"),
				hidden: 1,
			},
		],
		primary_action_label: Z_WAYS[0].action(),
		primary_action(values) {
			state.recipients = ((values && values.recipients) || "").trim();
			if (state.way === "email" && !state.recipients) {
				frappe.show_alert({
					message: __("Write an e-mail address first."),
					indicator: "orange",
				});
				return;
			}
			dialog.disable_primary_action();
			Z_ROADS[state.way](frm, state).then(
				() => dialog.hide(),
				() => dialog.enable_primary_action()
			);
		},
		//// Neoffice — the way out has its name, as every window of the desk.
		secondary_action_label: __("Cancel"),
		secondary_action: () => dialog.hide(),
	});
	//// Neoffice — a click on a card is drawn at once, and the main button takes the name of the way chosen.
	const body = dialog.$wrapper[0];
	const show = () => {
		body.querySelectorAll("[data-z-tickets]").forEach((button) =>
			button.setAttribute(
				"aria-checked",
				String(Boolean(Number(button.dataset.zTickets)) === state.tickets)
			)
		);
		body.querySelectorAll("[data-z-way]").forEach((button) =>
			button.setAttribute("aria-checked", String(button.dataset.zWay === state.way))
		);
		dialog.set_df_property("recipients", "hidden", state.way === "email" ? 0 : 1);
		//// The button takes the name of the way and keeps what it does: no second argument.
		dialog.set_primary_action(Z_WAYS.find((way) => way.value === state.way).action());
	};
	body.addEventListener("click", (event) => {
		const button = event.target.closest("[data-z-tickets], [data-z-way]");
		if (!button) return;
		if (button.dataset.zTickets) state.tickets = button.dataset.zTickets === "1";
		else state.way = button.dataset.zWay;
		show();
		//// The addresses the till is set to send to, read the first time the mail is chosen
		if (state.way === "email" && !state.asked) {
			state.asked = true;
			frappe
				.xcall("pos_next.api.eod_report.get_eod_email_defaults", {
					closing_shift: frm.docname,
				})
				.then((defaults) => {
					if (!dialog.get_value("recipients"))
						dialog.set_value("recipients", (defaults || {}).recipients || "");
				});
		}
	});
	dialog.show();
	show();
	return dialog;
}

//// Neoffice — a day closed by mistake is opened again from its closing too (23.12.2026, pos_next/reopening.py): the same question as in the
//// till's opening window. What can be said before asking (its tickets, its person, why it stays closed) is read once per closing on screen.
const REOPENING = {};

function read_the_reopening(frm) {
	const name = frm.docname;
	const known = name in REOPENING;
	const asked = known
		? Promise.resolve(REOPENING[name])
		: frappe.xcall("pos_next.reopening.before_reopening", { closing_shift: name });
	return asked.then((day) => {
		REOPENING[name] = day || null;
		if (!day || day.refused || frm.docname !== name) return day;
		//// The button of the head comes with the answer; stock Frappe has it as a button of the page, made again at each refresh.
		if (!has_a_head()) frm.add_custom_button(__("Reopen the day"), () => ask_to_reopen(frm));
		else if (!known && frm.toolbar && frm.toolbar.refresh_hero) frm.toolbar.refresh_hero();
		return day;
	});
}

//// Neoffice — why a day is reopened, as the closing keeps it (reopening.REASONS); the last one asks for a few words.
const REOPENING_REASONS = [
	{ value: "Closed too early", label: () => __("Closed too early") },
	{ value: "Counted wrong", label: () => __("Counted wrong") },
	{ value: "A ticket to correct", label: () => __("A ticket to correct") },
	{ value: "Other", label: () => __("Other") },
];

//// Neoffice — the window: why, and the three things it does.
function ask_to_reopen(frm) {
	//// What the till did since is asked again: somebody may have opened it while the closing was on screen.
	delete REOPENING[frm.docname];
	return read_the_reopening(frm).then((day) => {
		if (!day || day.refused) {
			frappe.msgprint({
				title: __("The day stays closed"),
				message: day
					? frappe.utils.escape_html(day.refused)
					: __("Only a till manager reopens a day."),
				indicator: "orange",
			});
			return null;
		}
		return reopening_window(frm, day);
	});
}

function reopening_window(frm, day) {
	const state = { reason: "" };
	const when = frappe.datetime.str_to_user(day.closed_on);
	const facts = [
		day.tickets === 1
			? __("The ticket and what was collected stay.")
			: __("The {0} tickets and what was collected stay.", [day.tickets]),
		__("The closing of {0} is cancelled, not deleted. Its count can still be read.", [when]),
		__("Its entries in the books are cancelled, then made again at the next closing."),
		__("{0} finds the session again when opening the till.", [
			frappe.utils.escape_html(day.person),
		]),
	];
	const dialog = new frappe.ui.Dialog({
		title: __("Reopen the day of {0}?", [frappe.datetime.str_to_user(frm.doc.posting_date)]),
		eyebrow: [__("Closing"), frm.doc.pos_profile].filter(Boolean).join(" · "),
		fields: [
			{
				fieldtype: "HTML",
				fieldname: "why",
				options: `${Z_STYLE}<div class="z-label">${__("Why?")}</div>
					<div class="z-choice z-ways" role="radiogroup" aria-label="${__("Why?")}">
					${REOPENING_REASONS.map(
						(reason) =>
							`<button type="button" role="radio" aria-checked="false" data-reason="${
								reason.value
							}">${reason.label()}</button>`
					).join("")}
				</div>`,
			},
			{ fieldtype: "Data", fieldname: "note", label: __("A note, if it helps") },
			{
				fieldtype: "HTML",
				fieldname: "facts",
				options: `<ul class="z-facts">${facts
					.map((fact) => `<li>${fact}</li>`)
					.join("")}</ul>`,
			},
		],
		primary_action_label: __("Reopen the day"),
		primary_action(values) {
			const note = ((values && values.note) || "").trim();
			if (!state.reason || (state.reason === "Other" && !note)) {
				frappe.show_alert({
					message: state.reason
						? __("Write in a few words why the day is reopened.")
						: __("Say why the day is reopened."),
					indicator: "orange",
				});
				return;
			}
			dialog.disable_primary_action();
			frappe
				.xcall("pos_next.reopening.reopen_the_day", {
					closing_shift: frm.docname,
					reason: state.reason,
					note,
				})
				.then(
					(session) => {
						delete REOPENING[frm.docname];
						dialog.hide();
						frappe.show_alert({
							message: __(
								"The day is open again: {0} finds the session at the till.",
								[frappe.utils.escape_html(session.person)]
							),
							indicator: "green",
						});
						return frm.reload_doc();
					},
					() => dialog.enable_primary_action()
				);
		},
		secondary_action_label: __("Cancel"),
		secondary_action: () => dialog.hide(),
	});
	const body = dialog.$wrapper[0];
	body.addEventListener("click", (event) => {
		const button = event.target.closest("[data-reason]");
		if (!button) return;
		state.reason = button.dataset.reason;
		body.querySelectorAll("[data-reason]").forEach((other) =>
			other.setAttribute("aria-checked", String(other === button))
		);
		dialog.set_df_property(
			"note",
			"label",
			state.reason === "Other" ? __("In a few words, why") : __("A note, if it helps")
		);
	});
	dialog.show();
	return dialog;
}

//// Neoffice — a day reopened says so in the head of both closings: the first one when, by whom and why, the next one which it replaces.
function reopening_row(frm) {
	const { reopened_on, reopened_by, reopened_reason, reopened_note, replaces_closing } = frm.doc;
	if (reopened_on) {
		return {
			label: __("Reopened Day"),
			//// Neoffice — three short facts: a pill holds about thirty characters, and the section « Reopened Day » below has the note in full.
			items: [
				frappe.datetime.str_to_user(reopened_on),
				frappe.user_info(reopened_by).fullname,
				reopened_reason === "Other" ? reopened_note : __(reopened_reason || ""),
			]
				.filter(Boolean)
				.map((text) => ({ text })),
		};
	}
	if (!replaces_closing) return null;
	return {
		label: __("Replaces the Closing"),
		items: [
			{
				text: replaces_closing,
				action: {
					label: __("Show"), //// Neoffice — « Open » is the status of a session in our catalogues (« Ouvert »)
					run: () => frappe.set_route("Form", "POS Closing Shift", replaces_closing),
				},
			},
		],
	};
}

if (frappe.ui.form.add_hero_row) frappe.ui.form.add_hero_row("POS Closing Shift", reopening_row); //// Neoffice

if (has_a_head()) {
	//// Neoffice — « Reopen the day » beside « Print the Z », for who reopens days and as long as nobody opened the till since.
	frappe.ui.form.add_hero_step_action("POS Closing Shift", (frm) => {
		const day = frm.doc.docstatus === 1 && REOPENING[frm.docname];
		if (!day || day.refused) return null;
		return {
			label: __("Reopen the day"),
			icon: "clock",
			keep: true,
			run: () => ask_to_reopen(frm),
		};
	});
	//// Neoffice — `keep` holds it in the row of the head, `prints` says to the theme that its own « Print » would be a second one.
	frappe.ui.form.add_hero_step_action("POS Closing Shift", (frm) =>
		frm.doc.docstatus === 1
			? {
					//// Neoffice — the ink button of the head, for a printed paper.
					label: __("Print the Z"),
					icon: "print",
					primary: true, //// Neoffice
					keep: true,
					prints: true, //// Neoffice
					run: () => print_the_z(frm),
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

		//// Neoffice — a return that gives no money back is counted like any other (27.12.2026), as _process_invoice() does; upstream skipped it whole.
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
		//// Neoffice — the money really given back, and what a return did not give back off what is owed (_process_invoice); upstream took the return's total
		const collected = base_paid;
		const owed = flt(base_grand - base_paid, 2);
		const outstanding = is_return && Math.abs(owed) <= 0.05 ? 0 : owed;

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
		frm.doc.collected_amount =
			flt(frm.doc.collected_amount) + get_base_value(d, "paid_amount", "base_paid_amount");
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

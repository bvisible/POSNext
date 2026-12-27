//// Neoffice — added file (no upstream equivalent). « Correct the payment » on the form of a ticket (asked on 2026-12-27): the till manager corrects
//// how a ticket was paid from the desk, without opening a session. The server says what is offered, to whom, and why not
//// (pos_next.api.ticket_correction.before_correcting), and it does the correction, the same as the till's (correct_ticket): the ticket is
//// cancelled and sold again with the modes chosen here. The form shows the button and asks the question, nothing else.

//// What the server offered for each ticket seen: shared, because Frappe runs this script again for each form it makes of a document.
frappe.provide("pos_next.ticket_correction");
const correction = window.pos_next.ticket_correction;
correction.offered = correction.offered || {};

const SEVERAL = "";
const MODES_STYLE = `<style>
.ticket-modes { display: flex; flex-wrap: wrap; gap: 8px; }
.ticket-modes button { min-height: 42px; padding: 8px 16px; border: 1px solid var(--dlg-outline-line, #bfb5a4); border-radius: 999px;
	background: var(--dlg-outline-bg, #fff); color: var(--dlg-outline-fg, #3a342c); font: inherit; font-weight: 600; }
.ticket-modes button[aria-checked="true"] { border-color: var(--dlg-ink, #141414); background: var(--dlg-ink, #141414); color: var(--dlg-ink-fg, #fffdf8); }
.ticket-modes button:focus-visible { outline: 2px solid var(--dlg-step-now, #f55d1a); outline-offset: 2px; }
.ticket-label { margin: 4px 0 8px; font-weight: 600; }
.ticket-says { margin: 0; color: var(--dlg-text-muted, #6f665a); line-height: 1.5; }
</style>`;

const cents = (value) => Math.round(flt(value) * 100);

frappe.ui.form.on("Sales Invoice", { refresh: (frm) => draw(frm) });

//// The head of a document is the theme's; without the theme the button is the page's own, made again at each refresh.
const has_a_head = () => Boolean(frappe.ui.form.add_hero_step_action);
if (has_a_head() && !correction.in_the_head) {
	correction.in_the_head = true;
	frappe.ui.form.add_hero_step_action("Sales Invoice", (frm) =>
		is_a_ticket(frm) && correction.offered[frm.docname]
			? {
					label: __("Correct the payment"),
					icon: "edit",
					step: 3,
					keep: true,
					run: () => correction.ask(frm),
			  }
			: null
	);
}
correction.ask = ask;

function is_a_ticket(frm) {
	return (
		frm.doc.docstatus === 1 && !frm.doc.is_return && Boolean(frm.doc.posa_pos_opening_shift)
	);
}

function read(frm) {
	const name = frm.docname;
	return frappe
		.xcall("pos_next.api.ticket_correction.before_correcting", { invoice: name })
		.then((ticket) => (correction.offered[name] = ticket || null));
}

function draw(frm) {
	if (!is_a_ticket(frm)) return;
	const name = frm.docname;
	const before = Boolean(correction.offered[name]);
	read(frm).then((ticket) => {
		if (frm.docname !== name) return;
		if (!has_a_head()) {
			if (ticket) frm.add_custom_button(__("Correct the payment"), () => ask(frm));
		} else if (before !== Boolean(ticket) && frm.toolbar && frm.toolbar.refresh_hero) {
			frm.toolbar.refresh_hero();
		}
	});
}

//// Asked again when pressed: the session may have been closed, or the ticket corrected at the till, since the form was opened.
function ask(frm) {
	return read(frm).then((ticket) => {
		if (ticket && ticket.correctable) return correction_window(frm, ticket);
		const closing = ticket && ticket.closing;
		const message = [
			ticket ? ticket.why_not : __("This ticket can no longer be corrected."),
			closing &&
				__("Reopen the day from its closing, correct the ticket, then close again."),
		]
			.filter(Boolean)
			.map((text) => `<p>${frappe.utils.escape_html(text)}</p>`)
			.join("");
		frappe.msgprint({
			title: __("The ticket is not corrected"),
			message,
			indicator: "orange",
			...(closing && {
				primary_action: {
					label: __("Show the closing"),
					action: () => {
						if (frappe.msg_dialog) frappe.msg_dialog.hide();
						frappe.set_route("Form", "POS Closing Shift", closing);
					},
				},
			}),
		});
		return null;
	});
}

function correction_window(frm, ticket) {
	const before = new Map(ticket.payments.map((row) => [row.mode_of_payment, cents(row.amount)]));
	const paid = [...before.values()].reduce((sum, amount) => sum + amount, 0);
	const modes = [...new Set([...ticket.modes, ...before.keys()])];
	const money = (amount) => format_currency(amount / 100, frm.doc.currency);
	//// One mode takes the whole ticket in one press; « Several modes » shows an amount for each.
	const state = { mode: before.size === 1 ? modes.indexOf([...before.keys()][0]) : SEVERAL };
	const chip = (value, label) =>
		`<button type="button" role="radio" aria-checked="${
			value === state.mode
		}" data-mode="${value}">${frappe.utils.escape_html(label)}</button>`;
	const wanted = () =>
		state.mode === SEVERAL
			? modes
					.map((mode, index) => [mode, cents(dialog.get_value(`amount_${index}`))])
					.filter(([, amount]) => amount !== 0)
			: [[modes[state.mode], paid]];
	const where_it_stands = () => {
		const left = paid - wanted().reduce((sum, [, amount]) => sum + amount, 0);
		if (left > 0)
			return __("Ticket paid {0}: {1} still to place.", [money(paid), money(left)]);
		if (left < 0) return __("Ticket paid {0}: {1} too much.", [money(paid), money(-left)]);
		return __("Ticket paid {0}.", [money(paid)]);
	};
	const show = () => {
		body.querySelectorAll("[data-mode]").forEach((button) =>
			button.setAttribute("aria-checked", String(button.dataset.mode === String(state.mode)))
		);
		modes.forEach((_mode, index) =>
			dialog.set_df_property(`amount_${index}`, "hidden", state.mode === SEVERAL ? 0 : 1)
		);
		body.querySelector("[data-stands]").textContent = where_it_stands();
	};
	//// What stops the correction, in words; nothing when it can be sent.
	const missing = (rows, reason) => {
		if (rows.reduce((sum, [, amount]) => sum + amount, 0) !== paid) return where_it_stands();
		if (rows.some(([, amount]) => amount < 0))
			return __("The amount of a payment must be above zero.");
		if (
			rows.length === before.size &&
			rows.every(([mode, amount]) => before.get(mode) === amount)
		)
			return __("Nothing to correct: the payments are the ones of the ticket.");
		return reason ? "" : __("Say why the ticket is corrected.");
	};
	const dialog = new frappe.ui.Dialog({
		title: __("Correct how a ticket was paid"),
		eyebrow: [ticket.name, ticket.time].filter(Boolean).join(" · "),
		fields: [
			{
				fieldtype: "HTML",
				fieldname: "modes",
				options: `${MODES_STYLE}<div class="ticket-label">${__("How was it paid?")}</div>
					<div class="ticket-modes" role="radiogroup" aria-label="${__("How was it paid?")}">
					${modes.map((mode, index) => chip(index, mode)).join("")}${chip(
					SEVERAL,
					__("Several modes")
				)}</div>`,
			},
			...modes.map((mode, index) => ({
				fieldtype: "Currency",
				fieldname: `amount_${index}`,
				label: mode,
				default: (before.get(mode) || 0) / 100,
				hidden: state.mode === SEVERAL ? 0 : 1,
				onchange: () => show(),
			})),
			{
				fieldtype: "HTML",
				fieldname: "stands",
				options: `<p class="ticket-says" data-stands role="status"></p>`,
			},
			{
				fieldtype: "Data",
				fieldname: "reason",
				label: __("Why is it corrected?"),
				placeholder: __("For example: chosen by mistake on the card terminal"),
				length: 140,
			},
			{
				fieldtype: "HTML",
				fieldname: "facts",
				options: `<p class="ticket-says">${__(
					"The ticket is cancelled and sold again, the same, with this payment. Nobody is refunded."
				)}</p>`,
			},
		],
		primary_action_label: __("Correct the payment"),
		primary_action(values) {
			const reason = ((values && values.reason) || "").trim();
			const rows = wanted();
			const stops = missing(rows, reason);
			if (stops) {
				frappe.show_alert({ message: stops, indicator: "orange" });
				return;
			}
			dialog.disable_primary_action();
			frappe
				.xcall("pos_next.api.ticket_correction.correct_ticket", {
					invoice: ticket.name,
					payments: JSON.stringify(
						rows.map(([mode_of_payment, amount]) => ({
							mode_of_payment,
							amount: amount / 100,
						}))
					),
					reason,
				})
				.then(
					(done) => {
						delete correction.offered[done.cancelled];
						dialog.hide();
						frappe.show_alert({
							message: __("Ticket {0} was cancelled and sold again as {1}.", [
								done.cancelled,
								done.corrected,
							]),
							indicator: "green",
						});
						//// The browser still holds the cancelled ticket as it was paid: it is read again when somebody goes back to it.
						return frappe
							.set_route("Form", "Sales Invoice", done.corrected)
							.then(() => frappe.model.clear_doc("Sales Invoice", done.cancelled));
					},
					() => dialog.enable_primary_action()
				);
		},
		secondary_action_label: __("Close"),
		secondary_action: () => dialog.hide(),
	});
	const body = dialog.$wrapper[0];
	body.addEventListener("click", (event) => {
		const button = event.target.closest("[data-mode]");
		if (!button) return;
		state.mode = button.dataset.mode === SEVERAL ? SEVERAL : Number(button.dataset.mode);
		show();
	});
	dialog.show();
	show();
	return dialog;
}

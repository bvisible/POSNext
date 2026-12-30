# //// Neoffice — added file (no upstream equivalent): upstream's till has no card terminal and no TWINT.
"""The card and TWINT payments of a sale of the till, and what its returns give back of them.

A payment goes through a Payment Intent of the `payments` app, made before the sale exists: it names no sale. When the sale is
submitted, its payments are linked to it; when a ticket is brought back, the provider that took the money is asked for the share of that
return (`payments.api.refunds`). Whether a row was paid by a provider is said by the POS Payment Driver Mapping of the till for its mode
of payment: cash has none, and the cashier hands it back. A provider that fails never undoes the credit note.
"""

import json

import frappe
from frappe import _
from frappe.utils import add_to_date, flt, fmt_money, get_datetime

SALE = "Sales Invoice"
_UNLINKED = {"status": "succeeded", "reference_name": ["is", "not set"]}
# What the till was told of a return, kept in the subject of the comment that says it
_CARD_REFUND = "card_refund:"


def provider_of(pos_profile, mode_of_payment):
	"""Return ``(provider, channel)`` when ``(pos_profile, mode_of_payment)`` maps
	to a payment-service-provider via an *enabled* POS Payment Driver Mapping,
	else ``None`` (e.g. cash, which is not refunded through a PSP)."""
	if not (pos_profile and mode_of_payment):
		return None
	row = frappe.db.get_value(
		"POS Payment Driver Mapping",
		{"pos_profile": pos_profile, "mode_of_payment": mode_of_payment, "enabled": 1},
		["provider", "channel"],
	)
	if not row or not row[0]:
		return None
	return row[0], row[1]


def link_to_the_sale(invoice_doc):
	"""After a POS sale, attach the just-succeeded Payment Intent(s) to this
	invoice so a future return can find and reverse them.

	POS intents are created before the invoice exists and carry no reference: the
	row names the one the terminal took (``card_payment_intent``). A row that names
	none takes the most recent unlinked ``succeeded`` intent of the same provider
	and amount. Best-effort — never blocks the sale."""
	pos_profile = invoice_doc.get("pos_profile")
	unnamed = []
	# The payments that are named first: another row of the same amount must not take one of them
	for p in invoice_doc.get("payments") or []:
		amount = flt(p.amount)
		if amount <= 0:
			continue
		psp = provider_of(pos_profile, p.mode_of_payment)
		if not psp:
			continue
		of_the_row = {**_UNLINKED, "provider": psp[0], "amount": int(round(amount * 100))}
		named = p.get("card_payment_intent")
		if named and frappe.db.exists("Payment Intent", {**of_the_row, "name": named}):
			_attach(named, invoice_doc.name)
		else:
			unnamed.append(of_the_row)
	for of_the_row in unnamed:
		candidates = frappe.get_all(
			"Payment Intent", filters=of_the_row, pluck="name", order_by="creation desc", limit=1
		)
		if candidates:
			_attach(candidates[0], invoice_doc.name)


def _attach(intent_name, sale):
	frappe.db.set_value(
		"Payment Intent",
		intent_name,
		{"reference_doctype": SALE, "reference_name": sale},
		update_modified=False,
	)


def find_the_one_never_linked(sale, provider, mode_of_payment):
	"""A sale made before its payment was linked to it: the one this provider took for one of its rows, within the hour before it.

	Anything less certain is given back by hand. The latest payment of the same amount was taken here, whoever had made it and
	whenever, and another customer's card was refunded (maintenance#2296, then 26.12.2026)."""
	if not sale or frappe.db.exists(
		"Payment Intent",
		{"reference_doctype": SALE, "reference_name": sale, "provider": provider},
	):
		return
	posted = frappe.db.get_value(SALE, sale, ["posting_date", "posting_time"], as_dict=True)
	if not posted:
		return
	sold = get_datetime(f"{posted.posting_date} {posted.posting_time}")
	for amount in frappe.get_all(
		"Sales Invoice Payment", {"parent": sale, "mode_of_payment": mode_of_payment}, pluck="amount"
	):
		found = frappe.get_all(
			"Payment Intent",
			filters={
				**_UNLINKED,
				"provider": provider,
				"amount": int(round(flt(amount) * 100)),
				"creation": ["between", [add_to_date(sold, hours=-1), add_to_date(sold, minutes=5)]],
			},
			pluck="name",
			limit=2,
		)
		if len(found) == 1:
			_attach(found[0], sale)


def give_back_for(invoice_doc):
	"""For a return invoice, ask the provider that took the card or TWINT of the sale (``return_against``) to give back the share of
	this return: ``[{mode_of_payment, amount, said, text}]``, ``said`` being ``refunded``, ``by_hand`` (nothing went back) or
	``unknown`` (it is to be checked there first), ``text`` what the till tells its cashier.

	The credit note is already submitted and is not rolled back over a provider: what it did not give back is said, on the return too.
	A row whose mode has no provider (cash) says nothing: the cashier hands the money back. A ticket can be brought back in several
	times: each return asks for its share, of the payments that still hold money (`payments.api.refunds`). The second one was refused
	without a word, its credit note saying the card had been refunded (26.12.2026)."""
	sale = invoice_doc.get("return_against")
	outcomes = []
	for row in invoice_doc.get("payments") or []:
		psp = provider_of(invoice_doc.get("pos_profile"), row.mode_of_payment)
		if flt(row.amount) >= 0 or not psp:  # refund lines are negative
			continue
		# Here, not above: a return in cash asks nothing of the payments app, which a site can have in a version without it
		from payments.api.refunds import NONE, REFUNDED, UNKNOWN, give_back_from, name_of

		provider = psp[0]
		find_the_one_never_linked(sale, provider, row.mode_of_payment)
		asked = int(round(-flt(row.amount) * 100))
		# Said before it is asked: a return the database undoes from here on is not sent again by itself (invoices._before_it_is_sent_again)
		invoice_doc.flags.asked_a_provider = name_of(provider)
		parts = give_back_from(SALE, sale, asked, provider=provider, purpose=f"{invoice_doc.name}/{row.idx}")
		went, unsure = (
			sum(part.amount for part in parts if part.said == said) for said in (REFUNDED, UNKNOWN)
		)
		refused = any(part.said == NONE for part in parts)
		for said, share, words in (
			("refunded", went, _("{0} gave back {1}.")),
			(
				"unknown",
				unsure,
				_(
					"{0} has not confirmed the refund of {1}: check there whether it went back before giving it back by hand."
				),
			),
			(
				"by_hand",
				asked - went - unsure,
				_("{0} did not accept the refund: {1} is to be given back by hand.")
				if refused
				else _("No payment by {0} is left on this sale for {1}: it is to be given back by hand."),
			),
		):
			if share <= 0:
				continue
			amount = flt(share / 100, 2)
			# The currency written apart: fmt_money with a currency loses it where the site hides the symbol
			money = f"{invoice_doc.currency} {fmt_money(amount, precision=2)}"
			outcomes.append(
				{
					"mode_of_payment": row.mode_of_payment,
					"amount": amount,
					"said": said,
					"text": words.format(name_of(provider), money),
				}
			)
	for outcome in outcomes:
		said_on_the_return = invoice_doc.add_comment("Comment", outcome["text"])
		said_on_the_return.db_set("subject", f"{_CARD_REFUND}{json.dumps(outcome)}", update_modified=False)
	return outcomes


def said_of(name):
	"""What the providers of a return did, as it was said when it was made: a press sent again is told the same."""
	kept = frappe.get_all(
		"Comment",
		{
			"reference_doctype": SALE,
			"reference_name": name,
			"subject": ["like", f"{_CARD_REFUND}%"],
		},
		pluck="subject",
		order_by="creation asc",
	)
	return {"card_refunds": [json.loads(row[len(_CARD_REFUND) :]) for row in kept]} if kept else {}

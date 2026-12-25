# //// Neoffice — added file (no upstream equivalent). The cash drawers of a till that are kept in another currency (asked on 2026-12-21):
# //// what a session opens them with, at which rate, and what its closing counts. The setting is pos_next.till_settings.currencies.
"""A session's drawers in another currency.

A till counts each drawer in its own currency. On the documents of a session, the amounts everything already reads (opening,
expected, counted, difference) stay in the COMPANY's currency; a drawer kept in another one carries, beside them, its currency, the
rate of the session and the same amounts in that currency. A report that adds modes therefore adds one currency only.

The rate is the server's, never the till's: read when the session opens (the one the till manager fixed, or ERPNext's of the day)
and written on the opening. A fixed rate a till manager changes meanwhile is for the sales that follow (`session_rates`); the rate of
the day moves for the next session only.
"""

import frappe
from frappe import _
from frappe.utils import cint, flt, get_datetime, get_datetime_str, now_datetime

from pos_next.pos_next.doctype.pos_till_currency.pos_till_currency import RATE_DECIMALS
from pos_next.till_settings import currencies

RECORD = currencies.RECORD
CENTS = 2
# What a line of a closing says of a drawer in another currency, in that currency
IN_CURRENCY = (
	"exchange_rate",
	"opening_in_currency",
	"expected_in_currency",
	"closing_in_currency",
	"difference_in_currency",
	"withdrawn_in_currency",
)
# The amounts of a line of a closing in the company's money, and the same ones in the currency of its drawer
IN_ITS_MONEY = {
	"opening_amount": "opening_in_currency",
	"expected_amount": "expected_in_currency",
	"closing_amount": "closing_in_currency",
	"difference": "difference_in_currency",
}
# What only such a drawer says, on an opening and on a closing
OF_A_CURRENCY = (*IN_CURRENCY, "rate_since", "amount_in_currency")


# ------------------------------------------------------------------------------------------------ what the till accepts
def accepted(pos_profile):
	"""The currencies a till takes now, by the mode of payment that holds each one; {} for a till with its own currency only."""
	if not pos_profile or not frappe.db.exists("DocType", RECORD):
		# The code is updated and the site is not migrated yet: no till takes another currency
		return {}
	fields = ["name", "currency", "mode_of_payment", "rate_source", "rate", "rate_since", "company"]
	rows = frappe.get_all(
		RECORD,
		filters={"pos_profile": pos_profile, "enabled": 1},
		fields=[*fields, *currencies.choice_fields()],
		order_by="currency asc",
	)
	return {row.mode_of_payment: row for row in rows}


def symbol_of(currency):
	return (frappe.get_cached_value("Currency", currency, "symbol") if currency else "") or currency or ""


@frappe.whitelist()
def get_opening_rates(pos_profile: str):
	"""The rate each currency of this till would be taken at by a session opened now, for whoever works at it. Only a till manager
	may change it, and only when it is fixed: a rate of the day comes by itself."""
	from pos_next.api.cash_entry import require_till_user
	from pos_next.till_settings.api import _rights

	require_till_user(pos_profile)
	drawers = accepted(pos_profile)
	if not drawers:
		return []
	manages = _rights(frappe.get_cached_doc("POS Profile", pos_profile), None)["till"]
	shown = []
	for mode, drawer in drawers.items():
		rate = _rate_to_open_with(pos_profile, drawer)
		shown.append(
			{
				"mode_of_payment": mode,
				"currency": drawer.currency,
				"symbol": symbol_of(drawer.currency),
				"company_currency": _home(drawer.company),
				"rate_source": drawer.rate_source,
				"rate": rate.rate,
				"since": get_datetime_str(rate.since),
				"read": rate.read,
				"may_change": bool(manages and drawer.rate_source == currencies.FIXED),
			}
		)
	return shown


def _home(company):
	return frappe.get_cached_value("Company", company, "default_currency")


def _rate_to_open_with(pos_profile, drawer):
	"""The rate a session opened now takes, since when it is known, and whether it could be read: a day whose rate does not answer
	takes the last one known, with the date it was read on."""
	if drawer.rate_source != currencies.DAY:
		return frappe._dict(rate=flt(drawer.rate, RATE_DECIMALS), since=drawer.rate_since, read=True)
	today = currencies.rate_of_the_day(drawer.currency, _home(drawer.company))
	if today:
		return frappe._dict(rate=flt(today, RATE_DECIMALS), since=now_datetime(), read=True)
	known = frappe._dict(rate=flt(drawer.rate, RATE_DECIMALS), since=drawer.rate_since, read=False)
	last = frappe.db.sql(
		"""select detail.exchange_rate as rate, detail.rate_since as since
		from `tabPOS Opening Shift Detail` detail
		join `tabPOS Opening Shift` shift on shift.name = detail.parent
		where shift.pos_profile = %s and shift.docstatus = 1 and detail.currency = %s and detail.exchange_rate > 0
		order by detail.rate_since desc limit 1""",
		(pos_profile, drawer.currency),
		as_dict=True,
	)
	if last and last[0].since and (not known.since or last[0].since > known.since):
		known.update({"rate": flt(last[0].rate, RATE_DECIMALS), "since": last[0].since})
	return known


# ------------------------------------------------------------------------------------------------ the opening
def write_the_opening(opening):
	"""Before an opening is saved: each drawer kept in another currency says its currency, its rate and both its amounts. What a till
	sends of a rate is not believed; a drawer it forgot opens at zero, so that the session knows its rate."""
	drawers = accepted(opening.pos_profile)
	listed = {row.mode_of_payment for row in opening.balance_details}
	for mode in drawers:
		if mode not in listed:
			opening.append("balance_details", {"mode_of_payment": mode, "amount": 0})
	for row in opening.balance_details:
		drawer = drawers.get(row.mode_of_payment)
		if not drawer:
			_in_the_company_s_money(row)
			continue
		rate = _rate_to_open_with(opening.pos_profile, drawer)
		counted = flt(row.get("amount_in_currency"), CENTS)
		if not counted and not flt(row.get("exchange_rate")):
			# Written at the desk in the company's money; once the row has its rate, zero is an amount too
			counted = flt(flt(row.amount) / rate.rate, CENTS)
		row.update(
			{
				"currency": drawer.currency,
				"exchange_rate": rate.rate,
				"rate_since": rate.since,
				"amount_in_currency": counted,
				"amount": flt(counted * rate.rate, CENTS),
			}
		)


def _in_the_company_s_money(row):
	"""A drawer of the company's own money says no currency at all. Frappe fills an empty « currency » of a new row with the site's
	default one: left there, the francs would read as a drawer in another currency, with nothing counted in it."""
	written = [field for field in (*OF_A_CURRENCY, "currency") if row.get(field)]
	if written:
		row.update(dict.fromkeys(written))


# ------------------------------------------------------------------------------------------------ the rates of a session
def session_rates(opening):
	"""{currency: [{rate, since}]} of a session, the first one first: the rate it opened at, then each other one a till manager set
	since (the same rate written again, from another source, is no change)."""
	return {
		row.get("currency"): _rates_since(
			opening.get("period_start_date"),
			row.get("exchange_rate"),
			_rates_set(opening.get("pos_profile"), row.get("currency")),
		)
		for row in opening.get("balance_details") or []
		if row.get("currency")
	}


def rates_of_sessions(names):
	"""{session: its `session_rates`} of these sessions, for a list of their sales; a session with no drawer in another currency is not in it."""
	rows = frappe.db.sql(
		"""select shift.name, shift.pos_profile, shift.period_start_date as started, detail.currency, detail.exchange_rate as rate
		from `tabPOS Opening Shift Detail` detail
		join `tabPOS Opening Shift` shift on shift.name = detail.parent and detail.parenttype = 'POS Opening Shift'
		where detail.currency > '' and shift.name in %(names)s
		order by shift.name, detail.idx""",
		{"names": tuple(names) or ("",)},
		as_dict=True,
	)
	changed = {(row.pos_profile, row.currency): None for row in rows}
	for till, currency in changed:
		changed[till, currency] = _rates_set(till, currency)
	rates = {}
	for row in rows:
		rates.setdefault(row.name, {})[row.currency] = _rates_since(
			row.started, row.rate, changed[row.pos_profile, row.currency]
		)
	return rates


def _rates_set(pos_profile, currency):
	"""Every rate a till manager set for a currency of this till, the first one first."""
	return frappe.get_all(
		"POS Till Currency Rate",
		filters={"parenttype": RECORD, "parent": ["in", _records(pos_profile, currency)]},
		fields=["rate", "valid_from"],
		order_by="valid_from asc, idx asc",
	)


def _rates_since(started, rate, later):
	"""The rate a session opened at, then each other one set after that (the same rate written again, from another source, is no change)."""
	said = [{"rate": flt(rate, RATE_DECIMALS), "since": get_datetime_str(started)}]
	for one in later:
		rate = flt(one.rate, RATE_DECIMALS)
		if one.valid_from and one.valid_from > get_datetime(started) and rate != said[-1]["rate"]:
			said.append({"rate": rate, "since": get_datetime_str(one.valid_from)})
	return said


def _records(pos_profile, currency):
	return frappe.get_all(
		RECORD, filters={"pos_profile": pos_profile, "currency": currency}, pluck="name"
	) or [""]


# ------------------------------------------------------------------------------------------------ the closing
def opened_with(detail, rates):
	"""What the closing of a session starts from for one drawer in another currency; {} for the company's own money."""
	if not detail.get("currency"):
		return {}
	opening = flt(detail.get("amount_in_currency"), CENTS)
	return {
		"currency": detail.get("currency"),
		# What a difference found at the closing is worth: the rate of the last sales
		"exchange_rate": rates[detail.get("currency")][-1]["rate"],
		"opening_in_currency": opening,
		"expected_in_currency": opening,
	}


def add_to_the_drawer(payment, amount, in_currency=None):
	"""An amount of the company's currency that enters or leaves a drawer counted in another one: what was handed over in that currency
	when it is known, else its worth at the rate of the session."""
	if not payment.get("currency"):
		return
	if in_currency is None:
		rate = flt(payment.get("exchange_rate"))
		in_currency = flt(amount) / rate if rate else 0
	payment.expected_in_currency = flt(flt(payment.get("expected_in_currency")) + flt(in_currency), CENTS)


def modes_that_give_change(pos_profile):
	"""The drawers in another currency the till gives change from (2026-12-24): they hold coins, and a float for the next day."""
	return [mode for mode, drawer in accepted(pos_profile).items() if cint(drawer.get(currencies.CHANGE))]


def shown_at_the_closing(opening, rates):
	"""The drawers of a session in another currency, for the closing window: the currency, how it is written, and every rate of the day."""
	return [
		{
			"mode_of_payment": row.get("mode_of_payment"),
			"currency": row.get("currency"),
			"symbol": symbol_of(row.get("currency")),
			"rates": rates[row.get("currency")],
		}
		for row in opening.get("balance_details") or []
		if row.get("currency")
	]


def reconcile(closing):
	"""Before a closing is saved: each drawer in another currency says what was counted, what is missing, and what that is worth. Its
	currency, its rate and its float are those of the session; a drawer counted right is worth what was expected, to the centime.

	A closing written at the desk counts every mode in the company's currency: the drawer's own amounts are then read from those."""
	opening = frappe.get_doc("POS Opening Shift", closing.pos_opening_shift)
	details = {row.mode_of_payment: row for row in opening.balance_details if row.get("currency")}
	rates = session_rates(opening) if details else {}
	for row in closing.payment_reconciliation:
		detail = details.get(row.mode_of_payment)
		if not detail:
			_in_the_company_s_money(row)
			continue
		session = opened_with(detail, rates)
		rate = session["exchange_rate"]
		expected = flt(row.get("expected_in_currency"), CENTS) or flt(flt(row.expected_amount) / rate, CENTS)
		counted = flt(row.get("closing_in_currency"), CENTS) or flt(flt(row.closing_amount) / rate, CENTS)
		row.update({**session, "expected_in_currency": expected})
		put_the_count_on(row, counted)


def put_the_count_on(row, counted):
	"""What was counted in a drawer kept in another currency, on its line of a closing: what is missing in it, and what that is worth."""
	counted = flt(counted, CENTS)
	missing = flt(counted - flt(row.get("expected_in_currency")), CENTS)
	expected = flt(row.get("expected_amount"))
	# An empty drawer is worth nothing, whatever the rate its money came in at
	worth = flt(expected + missing * flt(row.get("exchange_rate")), CENTS) if counted else 0
	row.update(
		{
			"closing_in_currency": counted,
			"difference_in_currency": missing,
			"closing_amount": worth,
			"difference": flt(worth - expected, CENTS),
		}
	)


def taken_out(row):
	"""What leaves the drawer of this line at the closing, in its currency; 0 for the company's money, which the closing itself says."""
	return flt(row.get("withdrawn_in_currency"), CENTS) if row.get("currency") else 0.0


def left_in(row):
	"""What stays in the drawer of this line once that is out, in its currency."""
	return flt(flt(row.get("closing_in_currency")) - taken_out(row), CENTS)


# ------------------------------------------------------------------------------------------------ what the screens and the sheets say
def said_in_currency(row):
	"""What a line of a closing says of a drawer in another currency, for a list that is not the document; {} for the company's."""
	if not row.get("currency"):
		return {}
	return {
		"currency": row.get("currency"),
		"symbol": symbol_of(row.get("currency")),
		**{field: flt(row.get(field)) for field in IN_CURRENCY},
	}


def in_its_money(row, field):
	"""An amount of a line of a closing in the money its drawer is counted in: what a person reads beside the notes (24.12.2026)."""
	return flt(row.get(IN_ITS_MONEY[field] if row.get("currency") else field), CENTS)


def came_in(rows):
	"""(the notes, what the books took them for) that these lines of one currency received since they were opened, refunds taken off."""
	notes = sum(flt(row.get("expected_in_currency")) - flt(row.get("opening_in_currency")) for row in rows)
	worth = sum(flt(row.get("expected_amount")) - flt(row.get("opening_amount")) for row in rows)
	return flt(notes, CENTS), flt(worth, CENTS)


def rates_on_paper(closings, currency, home):
	"""The rates these sessions took a currency at, as a paper says them: « 1 EUR = 0.93 CHF », then each change with its hour. A paper
	printed again later says the rates of its day: one set after the closing is not of it."""
	from pos_next.currency_payments import rate_as_read

	changes = []
	for closing in closings:
		opening = frappe.get_doc("POS Opening Shift", closing.get("pos_opening_shift"))
		until = closing.get("period_end_date")
		for one in session_rates(opening).get(currency) or []:
			since = get_datetime(one["since"])
			if not until or since <= get_datetime(until):
				changes.append((since, one["rate"]))
	said, last = [], None
	for since, rate in sorted(changes):
		if rate == last:
			continue
		line = f"1 {currency} = {rate_as_read(rate)} {home}"
		said.append(_("{0} from {1}").format(line, f"{since:%H:%M}") if said else line)
		last = rate
	return said


def differences(rows, home):
	"""The difference of a closing, one amount per currency, the company's first: they are never added."""
	totals = {home: 0.0}
	for row in rows:
		currency = row.get("currency")
		amount = row.get("difference_in_currency") if currency else row.get("difference")
		totals[currency or home] = totals.get(currency or home, 0) + flt(amount)
	return [
		{
			"currency": currency,
			"symbol": "" if currency == home else symbol_of(currency),
			"amount": flt(amount, CENTS),
		}
		for currency, amount in totals.items()
	]


def left_in_each_drawer(pos_profile, closing, home_mode, home_left):
	"""What a closing left in each cash drawer the till still has, by mode of payment and in the drawer's currency: what was counted in it
	less what was taken out. The next opening proposes it. A drawer counted in another currency then than now is left out."""
	drawers = accepted(pos_profile)
	modes = frappe.get_all(
		"POS Payment Method",
		filters={"parent": pos_profile, "parenttype": "POS Profile"},
		pluck="mode_of_payment",
	)
	cash = set(
		frappe.get_all("Mode of Payment", filters={"name": ["in", modes], "type": "Cash"}, pluck="name")
	) | {home_mode}
	fields = ["mode_of_payment", "closing_amount"]
	if drawers:
		fields += ["currency", "closing_in_currency", "withdrawn_in_currency"]
	left = {}
	for row in frappe.get_all(
		"POS Closing Shift Detail",
		filters={"parent": closing, "parenttype": "POS Closing Shift"},
		fields=fields,
		order_by="idx asc",
	):
		mode = row.mode_of_payment
		drawer = drawers.get(mode)
		if mode not in cash or (row.get("currency") or None) != (drawer.currency if drawer else None):
			continue
		amount = left_in(row) if drawer else home_left if mode == home_mode else row.closing_amount
		if flt(amount) > 0:
			left[mode] = flt(amount, CENTS)
	return left

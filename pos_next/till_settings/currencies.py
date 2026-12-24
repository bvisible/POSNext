# //// Neoffice — added file (no upstream equivalent). The currencies a till accepts besides its own (asked on 2026-12-21: take euros in
# //// notes near the border, give the change in francs or in euros). The product owner's rulings: prices, invoices and turnover stay in the
# //// company's currency, only the mode of payment is in the other one; the rate is the till manager's, fixed by him or read from ERPNext
# //// on the day; the accounts are made only when they are missing. This module is the setting; what the till does with it (opening, sale,
# //// closing) reads the same records.
"""Which currencies a till accepts, at which rate, and where they are booked.

One `POS Till Currency` per till and currency holds the rate, its history, the mode of payment the till offers, and two accounts: the
DRAWER, kept in the currency, and the TRANSIT account, kept in the company's. A sale books on the transit account, because ERPNext reads a
payment in the invoice's currency; the closing then moves what the sales wrote there into the drawer.

Who: a till manager of THIS till (`api._open`, its User Permissions included) reads all of it and sets the rate. Accepting a currency and
stopping it change the payment methods of the till and may make accounts: they also ask the ERP's own rights on those documents, as the
tab « Payments » does. A cashier, a restaurant's manager, a portal account and a visitor are refused.

A record and the till's table of payments say the same thing: `follow_the_payments` (after every save of a POS Profile) keeps them in step,
whichever of the two was changed, and gives a copied till the currencies of the one it was copied from.
"""

import frappe
from frappe import _
from frappe.utils import cint, cstr, flt, get_datetime_str

from pos_next.pos_next.doctype.pos_till_currency.pos_till_currency import RATE_DECIMALS
from pos_next.till_settings import api
from pos_next.till_settings.registry import POS_PROFILE

RECORD = "POS Till Currency"
FIXED = "Fixed"
DAY = "Rate of the day"
SOURCES = (FIXED, DAY)
# Whether the till gives the change in the currency; else in the company's, and it takes notes only (asked on 2026-12-22 and 2026-12-24)
CHANGE = "change_in_currency"
# Whether a sale paid in the currency is refunded in it; else in the company's (asked on 2026-12-24). What the refund window starts from:
# the cashier may take the other money for one refund
REFUND = "refund_in_currency"

# The rate service that does not answer is left alone for five minutes: ERPNext waits ten seconds for it, at each question
UNREAD_KEY = "pos_next_rate_unread:{0}:{1}"
UNREAD_SECONDS = 300
# How far a free account number is looked for after the one it follows
NUMBERS_TRIED = 60
# The number the books of a Swiss company give to the account money passes through between two others
TRANSFER_ACCOUNT_NUMBER = "1090"


# ------------------------------------------------------------------------------------------------ the doors
@frappe.whitelist()
def get_till_currencies(pos_profile: str):
	"""The currencies this till accepts, with the rate it takes each one at, those it could accept, and what the user may do."""
	till = _open(pos_profile)
	return _answer(till)


@frappe.whitelist()
def get_till_currency_rates(pos_profile: str, currency: str):
	"""Every rate this till took a currency at, the last one first: the rate, where it came from, from when, who set it."""
	_open(pos_profile)
	record = _record(pos_profile, currency)
	return [
		{
			"rate": flt(row.rate, RATE_DECIMALS),
			"source": row.source,
			"valid_from": get_datetime_str(row.valid_from),
			"set_by": row.set_by,
			"set_by_name": _person(row.set_by),
		}
		for row in reversed(record.rates)
	]


@frappe.whitelist()
def get_till_currency_day_rate(pos_profile: str, currency: str):
	"""What ERPNext says one unit of an accepted currency is worth today (None when it cannot say), beside the rate being changed."""
	till = _open(pos_profile)
	return rate_of_the_day(_record(pos_profile, currency).currency, till.home)


@frappe.whitelist()
def propose_till_currency(pos_profile: str, currency: str):
	"""What accepting a currency takes: the day's rate, and for the drawer, the transit account and the mode of payment, what the books
	already have or what would be made. Nothing is written."""
	till = _open(pos_profile)
	_require_the_office(till)
	_require_another_currency(till, currency)
	words = _words(currency)
	known = _known_in_the_company(till, currency)
	drawer = _proposed_drawer(till, currency, words, known)
	transit = _proposed_transit(till, words, known, taken=drawer["number"] if drawer["to_create"] else None)
	mode = known.mode_of_payment if known else ""
	proposal = {
		"currency": currency,
		"symbol": _symbol(currency),
		"company_currency": till.home,
		"words": words,
		"day_rate": rate_of_the_day(currency, till.home),
		"cash_account": drawer,
		"transit_account": transit,
		"mode_of_payment": {"value": mode or words["mode"], "to_create": not mode},
	}
	# Said before the last click, not after it: what is missing can only be made by whoever keeps the books
	proposal["may_create"] = bool(
		frappe.has_permission("Account", "create") and frappe.has_permission("Mode of Payment", "create")
	)
	return proposal


@frappe.whitelist(methods=["POST"])
def accept_till_currency(
	pos_profile: str,
	currency: str,
	rate_source: str,
	rate: float | str | None = None,
	cash_account: str | None = None,
	transit_account: str | None = None,
	mode_of_payment: str | None = None,
):
	"""Accept a currency at this till, and answer as `get_till_currencies` does. An account left empty is made (as the user: the ERP's
	rights on accounts decide), and so is the mode of payment when no mode has that name."""
	till = _open(pos_profile)
	_require_the_office(till)
	_require_another_currency(till, currency)
	rate = _chosen_rate(till, currency, rate_source, rate)
	words = _words(currency)
	known = _known_in_the_company(till, currency)
	drawer = cash_account or _make_account(till, _proposed_drawer(till, currency, words, known), currency)
	transit = transit_account or _make_account(till, _proposed_transit(till, words, known), till.home)
	mode = _mode_that_books_on(till, cstr(mode_of_payment).strip() or words["mode"], transit)

	name = frappe.db.get_value(RECORD, {"pos_profile": pos_profile, "currency": currency})
	record = (
		frappe.get_doc(RECORD, name)
		if name
		else frappe.get_doc({"doctype": RECORD, "pos_profile": pos_profile, "currency": currency})
	)
	record.update(
		{
			"enabled": 1,
			"rate_source": rate_source,
			"rate": rate,
			"cash_account": drawer,
			"transit_account": transit,
			"mode_of_payment": mode,
		}
	)
	_write(record)
	profile = frappe.get_doc(POS_PROFILE, pos_profile)
	if mode not in [row.mode_of_payment for row in profile.payments]:
		profile.append("payments", {"mode_of_payment": mode, "default": 0})
		_write_the_till(profile)
	return _answer(_open(pos_profile))


@frappe.whitelist(methods=["POST"])
def set_till_currency_rate(
	pos_profile: str, currency: str, rate_source: str, rate: float | str | None = None
):
	"""Change the rate a till takes a currency at, from now on: the sales already made keep theirs. The till manager's alone."""
	till = _open(pos_profile)
	record = _record(pos_profile, currency, accepted=True)
	record.rate = _chosen_rate(till, currency, rate_source, rate)
	record.rate_source = rate_source
	_write(record)
	return _answer(till)


@frappe.whitelist(methods=["POST"])
def set_till_currency_change(pos_profile: str, currency: str, in_currency: int | str):
	"""Give the change in the currency, or in the company's, from now on: the sales already made stay as they are. The till manager's alone."""
	return _choose(CHANGE, pos_profile, currency, in_currency)


@frappe.whitelist(methods=["POST"])
def set_till_currency_refund(pos_profile: str, currency: str, in_currency: int | str):
	"""Refund a sale paid in the currency in it, or in the company's money, from now on. The till manager's alone."""
	return _choose(REFUND, pos_profile, currency, in_currency)


def _choose(field, pos_profile, currency, in_currency):
	till = _open(pos_profile)
	record = _record(pos_profile, currency, accepted=True)
	record.set(field, 1 if cint(in_currency) else 0)
	_write(record)
	return _answer(till)


@frappe.whitelist(methods=["POST"])
def stop_till_currency(pos_profile: str, currency: str):
	"""Stop accepting a currency at this till: its mode of payment leaves the till, its accounts and its rates stay."""
	till = _open(pos_profile)
	_require_the_office(till)
	record = _record(pos_profile, currency, accepted=True)
	_refuse_while_counted(pos_profile, record.mode_of_payment)
	profile = frappe.get_doc(POS_PROFILE, pos_profile)
	profile.payments = [row for row in profile.payments if row.mode_of_payment != record.mode_of_payment]
	# The record follows the table of payments (`follow_the_payments`)
	_write_the_till(profile)
	return _answer(_open(pos_profile))


# ------------------------------------------------------------------------------------------------ the rate of the day
def rate_of_the_day(currency: str, home: str) -> float | None:
	"""What one unit of `currency` is worth in `home` today, as ERPNext says it (a Currency Exchange record, else its rate service, which it
	asks once every six hours); None when it cannot say, without the message ERPNext leaves on the screen."""
	from erpnext.setup.utils import get_exchange_rate

	unread = UNREAD_KEY.format(currency, home)
	if frappe.cache().get_value(unread, expires=True):
		return None
	said = len(frappe.local.message_log)
	rate = flt(get_exchange_rate(currency, home), RATE_DECIMALS)
	if rate > 0:
		return rate
	del frappe.local.message_log[said:]
	frappe.cache().set_value(unread, 1, expires_in_sec=UNREAD_SECONDS)
	return None


def _chosen_rate(till, currency, source, rate):
	"""The rate to write: the number the manager gives, or the day's when he leaves it to ERPNext."""
	if source not in SOURCES:
		frappe.throw(_("The rate is either fixed or the rate of the day."))
	if source == DAY:
		today = rate_of_the_day(currency, till.home)
		if not today:
			frappe.throw(_("The rate of the day cannot be read now. Fix a rate, or try again later."))
		return today
	return api._number(_("Rate"), rate, whole=False)


# ------------------------------------------------------------------------------------------------ in step with the till
def follow_the_payments(doc, method=None):
	"""After a POS Profile is saved: a currency is accepted if, and only if, its mode of payment is one of the till's.

	- a mode taken off the table of payments stops its currency (refused while a session counts that drawer);
	- a mode put back accepts it again, at the rate it had;
	- a mode another till of the company takes a currency with (a till copied, a line added by hand) brings that currency, its accounts and
	  its rate: without its record the till would count those notes as the company's own money."""
	if not frappe.db.exists("DocType", RECORD):
		# The code is updated and the site is not migrated yet: no till takes another currency
		return
	modes = {row.mode_of_payment for row in doc.get("payments") or []}
	records = frappe.get_all(
		RECORD, filters={"pos_profile": doc.name}, fields=["name", "currency", "mode_of_payment", "enabled"]
	)
	for record in records:
		wanted = 1 if record.mode_of_payment in modes else 0
		if cint(record.enabled) == wanted:
			continue
		if not wanted:
			_refuse_while_counted(doc.name, record.mode_of_payment)
		frappe.db.set_value(RECORD, record.name, "enabled", wanted)
		frappe.clear_document_cache(RECORD, record.name)

	held = {record.mode_of_payment for record in records}
	brought = set()
	for mode in sorted(mode for mode in modes - held if mode):
		other = frappe.db.get_value(
			RECORD,
			{"company": doc.company, "mode_of_payment": mode, "pos_profile": ["!=", doc.name]},
			["currency", "rate_source", "rate", "cash_account", "transit_account", *choice_fields()],
			as_dict=True,
			order_by="enabled desc, modified desc",
		)
		if not other:
			continue
		_write(
			frappe.get_doc(
				{
					"doctype": RECORD,
					"pos_profile": doc.name,
					"mode_of_payment": mode,
					"enabled": 1,
					**other,
				}
			)
		)
		brought.add(mode)

	change = doc.get("posa_cash_mode_of_payment")
	if change and change in (held & modes) | brought:
		frappe.throw(
			_("{0} is kept in another currency: choose the mode of payment of the till's own cash.").format(
				change
			)
		)


def choice_fields():
	"""The fields that say in which money the change and a refund are given, those the site has: none while the code is updated and the site
	is not migrated yet."""
	meta = frappe.get_meta(RECORD)
	return [field for field in (CHANGE, REFUND) if meta.has_field(field)]


def remove_with_the_till(pos_profile):
	"""The currencies of a till that is deleted go with it (its accounts and its modes of payment stay: other tills use them)."""
	if not frappe.db.exists("DocType", RECORD):
		return
	for name in frappe.get_all(RECORD, filters={"pos_profile": pos_profile}, pluck="name"):
		frappe.delete_doc(RECORD, name, ignore_permissions=True, force=True)


def _refuse_while_counted(pos_profile, mode):
	shift = frappe.db.sql(
		"""select shift.name from `tabPOS Opening Shift` shift
		join `tabPOS Opening Shift Detail` detail on detail.parent = shift.name
		where shift.pos_profile = %s and shift.docstatus = 1 and shift.status = 'Open'
		and detail.mode_of_payment = %s limit 1""",
		(pos_profile, mode),
	)
	if shift:
		frappe.throw(_("A session of this till is open and counts « {0} ». Close it first.").format(mode))


# ------------------------------------------------------------------------------------------------ who, and what
def _open(pos_profile):
	"""The till for its manager, or a refusal: `api._open` also lets a restaurant's manager in, for his restaurant's tabs; money is not
	in them."""
	found, can = api._open(pos_profile)
	if not can["till"]:
		frappe.throw(_("Only the till manager sets the currencies of the till"), frappe.PermissionError)
	return frappe._dict(
		name=found.pos_profile,
		profile=found.profile,
		settings=found.settings,
		company=found.profile.company,
		home=frappe.get_cached_value("Company", found.profile.company, "default_currency"),
	)


def _may_set_up():
	"""The payment methods of a till are the office's: the ERP's right to write a POS Profile, as for the table beside."""
	return bool(frappe.has_permission(POS_PROFILE, "write"))


def _require_the_office(till):
	if not _may_set_up():
		frappe.throw(
			_(
				"Accepting a currency changes the payment methods of the till: it needs the right to change {0}."
			).format(_(POS_PROFILE)),
			frappe.PermissionError,
		)


def _require_another_currency(till, currency):
	if not frappe.db.get_value("Currency", currency, "enabled"):
		frappe.throw(_("{0} is not a currency in use on this site.").format(currency))
	if currency == till.home:
		frappe.throw(_("{0} is the company's own currency: the till already takes it.").format(currency))


def _record(pos_profile, currency, accepted=False):
	filters = {"pos_profile": pos_profile, "currency": currency}
	if accepted:
		filters["enabled"] = 1
	name = frappe.db.get_value(RECORD, filters)
	if not name:
		frappe.throw(_("This till does not accept {0}.").format(currency), frappe.DoesNotExistError)
	return frappe.get_doc(RECORD, name)


def _write(doc):
	# Who writes was checked (`_open`, `_require_the_office`), or the document follows another one that was
	doc.flags.ignore_permissions = True
	doc.save()


def _write_the_till(profile):
	"""Save the till without what ERPNext says at each save of one (« User … doesn't have any default POS Profile »): nothing to do with a
	currency, and it covered the card that had just changed. A refusal is still said."""
	said = len(frappe.local.message_log)
	_write(profile)
	del frappe.local.message_log[said:]


def _symbol(currency):
	return frappe.db.get_value("Currency", currency, "symbol") or currency


def _person(user):
	return (frappe.db.get_value("User", user, "full_name") if user else "") or user or ""


def _answer(till):
	accepted = []
	for name in frappe.get_all(
		RECORD, filters={"pos_profile": till.name, "enabled": 1}, pluck="name", order_by="currency asc"
	):
		record = frappe.get_doc(RECORD, name)
		today = rate_of_the_day(record.currency, till.home) if record.rate_source == DAY else None
		last = record.rates[-1]
		accepted.append(
			{
				"currency": record.currency,
				"symbol": _symbol(record.currency),
				"words": _words(record.currency),
				"rate_source": record.rate_source,
				"rate": today or flt(record.rate, RATE_DECIMALS),
				# A rate of the day that could not be read: the last one known is shown, with its date
				"read": record.rate_source != DAY or bool(today),
				"since": get_datetime_str(last.valid_from),
				"set_by_name": _person(last.set_by),
				CHANGE: cint(record.get(CHANGE)),
				REFUND: cint(record.get(REFUND)),
				"mode_of_payment": record.mode_of_payment,
				"cash_account": _account_label(record.cash_account),
				"transit_account": _account_label(record.transit_account),
			}
		)
	taken = {row["currency"] for row in accepted} | {till.home}
	offered = [
		{"value": code, "label": _words(code)["label"]}
		for code in frappe.get_all("Currency", filters={"enabled": 1}, pluck="name", order_by="name asc")
		if code not in taken
	]
	# The euro first: it is the one asked for at the counter
	offered.sort(key=lambda choice: (choice["value"] != "EUR", choice["value"]))
	return {
		"pos_profile": till.name,
		"company_currency": till.home,
		# « Change is given in »: francs or euros
		"company_money": _("Francs") if till.home == "CHF" else till.home,
		"accepted": accepted,
		"offered": offered,
		"can": {"rate": True, "set_up": _may_set_up()},
	}


# ------------------------------------------------------------------------------------------------ the books
def _words(currency):
	"""How a currency is said on the screens and in the names of what is made for it. The euro has its own sentences; another currency
	takes its code."""
	if currency == "EUR":
		return {
			"name": _("Euro"),
			"label": _("Euro (EUR)"),
			"money": _("Euros"),
			"worth": _("1 euro is worth"),
			"accept": _("Accept the euro"),
			"where": _("Where do the euros go in the books?"),
			"drawer_label": _("The drawer in euros"),
			"drawer": _("Cash in euros", context="Name of an account"),
			"transit": _("Euros collected", context="Name of an account"),
			"mode": _("Cash in euros", context="Mode of payment"),
			"refund": _("An item paid in euros is refunded in"),
		}
	return {
		"name": currency,
		"label": currency,
		"money": currency,
		"worth": _("1 {0} is worth").format(currency),
		"accept": _("Accept {0}").format(currency),
		"where": _("Where do the {0} go in the books?").format(currency),
		"drawer_label": _("The drawer in {0}").format(currency),
		"drawer": _("Cash in {0}", context="Name of an account").format(currency),
		"transit": _("{0} collected", context="Name of an account").format(currency),
		"mode": _("Cash in {0}", context="Mode of payment").format(currency),
		"refund": _("An item paid in {0} is refunded in").format(currency),
	}


def _known_in_the_company(till, currency):
	"""What another till of the company (or this one, before it stopped) already books this currency with."""
	return frappe.db.get_value(
		RECORD,
		{"company": till.company, "currency": currency},
		["cash_account", "transit_account", "mode_of_payment"],
		as_dict=True,
		order_by="enabled desc, modified desc",
	)


def _account_label(account):
	row = frappe.db.get_value("Account", account, ["account_number", "account_name"], as_dict=True)
	return " ".join(part for part in (row.account_number, row.account_name) if part) if row else cstr(account)


def _home_drawer(till):
	"""The account of the till's own cash: the drawer in the other currency stands beside it in the books."""
	from pos_next import cash_movement

	return cash_movement.till_cash_account(till.name, till.company)


def _proposed(till, title, beside, choices, known, taken=None):
	"""One account as the window shows it: the one the books have, else the one that would be made (its number, its name, its place).
	`taken` is a number the same window already gives to another account."""
	model = frappe.db.get_value("Account", beside, ["parent_account", "account_number"], as_dict=True)
	offered = [choice["value"] for choice in choices]
	# An account known from another till and closed since is not offered again
	value = known if known in offered else (offered[0] if offered else None)
	return {
		"value": value,
		"to_create": not value,
		"number": _free_number(till.company, model.account_number, taken),
		"title": title,
		"parent": model.parent_account,
		"choices": choices,
	}


def _proposed_drawer(till, currency, words, known):
	rows = frappe.get_all(
		"Account",
		filters={
			"company": till.company,
			"account_currency": currency,
			"account_type": "Cash",
			"is_group": 0,
			"disabled": 0,
		},
		pluck="name",
		order_by="account_number asc, name asc",
	)
	choices = [{"value": name, "label": _account_label(name)} for name in rows]
	return _proposed(
		till, words["drawer"], _home_drawer(till), choices, known.cash_account if known else None
	)


def _proposed_transit(till, words, known, taken=None):
	"""The transit account stands beside the one the till's withdrawals go through, else beside the books' transfer account, else beside
	the drawer. Only an account another till already uses for this currency is offered: any other one may hold something else."""
	from pos_next import cash_movement

	drawer = _home_drawer(till)
	template = till.settings.get("closing_withdrawal_template")
	beside = (
		cash_movement.other_account(cash_movement.template_definition(template), drawer)
		if template and frappe.db.exists("Journal Entry Template", template)
		else None
	) or frappe.db.get_value(
		"Account",
		{"account_number": TRANSFER_ACCOUNT_NUMBER, "company": till.company, "is_group": 0},
		"name",
	)
	value = known.transit_account if known else None
	if value and frappe.db.get_value("Account", value, "disabled"):
		value = None
	choices = [{"value": value, "label": _account_label(value)}] if value else []
	return _proposed(till, words["transit"], beside or drawer, choices, value, taken)


def _free_number(company, number, taken=None):
	"""The first account number free after `number`, of the same length; None in books whose accounts have none."""
	number = cstr(number)
	if not number.isdigit():
		return None
	for step in range(1, NUMBERS_TRIED):
		candidate = str(int(number) + step).zfill(len(number))
		if len(candidate) != len(number):
			return None
		if candidate != taken and not frappe.db.exists(
			"Account", {"account_number": candidate, "company": company}
		):
			return candidate
	return None


def _make_account(till, proposal, currency):
	"""The account of a proposal: the one the books have, else a new one, made with the rights of whoever clicks. Both are cash accounts:
	what the sales collected is in the drawer already, and ERPNext gives a mode of payment no other type than Bank, Cash or Receivable."""
	if proposal["value"]:
		return proposal["value"]
	account = frappe.get_doc(
		{
			"doctype": "Account",
			"company": till.company,
			"parent_account": proposal["parent"],
			"account_number": proposal["number"],
			"account_name": proposal["title"],
			"account_currency": currency,
			"account_type": "Cash",
			"is_group": 0,
		}
	)
	account.insert()
	return account.name


def _mode_that_books_on(till, name, transit):
	"""The mode of payment of the currency: made when no mode has that name; an existing one is taken only when it is cash and books on the
	transit account, or on nothing yet, for this company."""
	if not frappe.db.exists("Mode of Payment", name):
		mode = frappe.get_doc(
			{
				"doctype": "Mode of Payment",
				"mode_of_payment": name,
				"type": "Cash",
				"enabled": 1,
				"accounts": [{"company": till.company, "default_account": transit}],
			}
		)
		mode.insert()
		return mode.name
	mode = frappe.get_doc("Mode of Payment", name)
	row = next((row for row in mode.accounts if row.company == till.company), None)
	if mode.type != "Cash" or (row and row.default_account and row.default_account != transit):
		frappe.throw(
			_(
				"The mode of payment « {0} » is already used for something else: give this one another name."
			).format(name)
		)
	if not row or not row.default_account or not cint(mode.enabled):
		row = row or mode.append("accounts", {"company": till.company})
		row.default_account = transit
		mode.enabled = 1
		mode.save()
	return mode.name

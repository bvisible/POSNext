# //// Neoffice — added file (no upstream equivalent). What a closing counted, in notes and coins or as a total, and what its cash
# //// drawers miss or hold too much (asked on 2026-12-23). Upstream keeps the difference on the closing and nowhere else: the books went
# //// on believing that the missing 2.90 were in the drawer, night after night.
"""The count of a cash drawer, and its gap.

**Notes and coins.** A drawer is counted as a total, or piece by piece: the line of the closing then keeps how many of each
(`pieces`, a JSON text by value in the cents of the drawer's currency, `{"10000": 3, "20": 7}`), and they add up to what was counted.
The till remembers the way it was counted last; `cash_count_way` of its POS Settings imposes one.

**The gap.** A closing whose cash is not what was expected says where the gap comes from (`gap_reason`, `gap_note`) and books it:

    Cash differences (debit)    2.90    /    Till (credit)    2.90        when 2.90 are missing

The account is chosen once: the tills of a company that have none of their own take the one of the others. While nobody chose it nothing
is booked, and the closing says so. The entry hangs on the closing (`posa_cash_movement_closing`), so that reopening the day takes it
back with the closing. A gap of a card terminal is not cash and is never booked here: the bank says what is right.

A till has to close whatever the books answer: an entry they refuse (a frozen period, an account closed since) leaves the closing made,
with the refusal written on it (`gap_unbooked`).
"""

import json

import frappe
from frappe import _
from frappe.utils import cstr, flt

from pos_next.currency_drawers import CENTS

# The ways to count a cash drawer a till may impose, as POS Settings writes them, and what the closing window calls them
FREE = "Free choice"
WAYS = {FREE: "", "The total": "total", "Notes and coins": "pieces"}

# Where a gap comes from, as the closing keeps it
REASONS = ("Change given wrong", "Expense not written down", "Not known")
NOTE_LENGTH = 280

SETTINGS = "POS Settings"
CLOSING = "POS Closing Shift"
# How many numbers after the one beside are tried for a new account
NUMBERS_TRIED = 60


# ------------------------------------------------------------------------------------------------ the notes and the coins
def read_pieces(value):
	"""The pieces of a drawer, `{value in cents: how many}`, the largest first; {} when it was counted as a total."""
	if isinstance(value, str) and value.strip():
		try:
			value = json.loads(value)
		except ValueError:
			_refuse_the_pieces()
	if not value:
		return {}
	if not isinstance(value, dict):
		_refuse_the_pieces()
	pieces = {}
	for kind, count in value.items():
		if not str(kind).isdigit() or not str(count).isdigit() or not int(kind):
			_refuse_the_pieces()
		if int(count):
			pieces[int(kind)] = int(count)
	return dict(sorted(pieces.items(), reverse=True))


def _refuse_the_pieces():
	frappe.throw(_("The notes and coins counted cannot be read."), title=_("Counted in the drawer"))


def worth_of(pieces):
	return flt(sum(kind * count for kind, count in pieces.items()) / 100, CENTS)


def said_in_pieces(pieces):
	"""How the sheets say a count: « 3 x 100, 2 x 20, 7 x 0.20 », with the signs of the trade."""
	return " \u00b7 ".join(
		f"{count} \u00d7 {kind // 100 if kind % 100 == 0 else f'{kind / 100:.2f}'}"
		for kind, count in read_pieces(pieces).items()
	)


def _is_cash(mode):
	return frappe.get_cached_value("Mode of Payment", mode, "type") == "Cash"


def check_the_pieces(closing):
	"""Before a closing is saved: the pieces of a drawer add up to what was counted in it, and only cash is counted in pieces."""
	for row in closing.payment_reconciliation:
		pieces = read_pieces(row.get("pieces")) if _is_cash(row.mode_of_payment) else {}
		counted = flt(row.get("closing_in_currency") if row.get("currency") else row.closing_amount, CENTS)
		if pieces and worth_of(pieces) != counted:
			frappe.throw(
				_("{0}: the notes and coins make {1}, not the {2} counted.").format(
					row.mode_of_payment, f"{worth_of(pieces):.2f}", f"{counted:.2f}"
				),
				title=_("Counted in the drawer"),
			)
		row.pieces = json.dumps(pieces) if pieces else None


def way_of(pos_profile):
	"""The way this till counts its cash: "" when whoever closes chooses."""
	if not frappe.db.has_column(SETTINGS, "cash_count_way"):
		return ""
	return WAYS.get(frappe.db.get_value(SETTINGS, {"pos_profile": pos_profile}, "cash_count_way"), "")


# ------------------------------------------------------------------------------------------------ the account
def _usable(account, company):
	"""Whether a gap can be booked on this account: open, of this company, of the profit and loss."""
	row = account and frappe.db.get_value(
		"Account", account, ["company", "is_group", "disabled", "report_type"], as_dict=True
	)
	return bool(
		row
		and row.company == company
		and not row.is_group
		and not row.disabled
		and row.report_type == "Profit and Loss"
	)


def account_of(pos_profile, company):
	"""The account of the cash differences of a till: its own, else the one another till of its company has; None while none was chosen."""
	if not frappe.db.has_column(SETTINGS, "cash_gap_account"):
		return None
	own = frappe.db.get_value(SETTINGS, {"pos_profile": pos_profile}, "cash_gap_account")
	if _usable(own, company):
		return own
	tills = frappe.get_all("POS Profile", filters={"company": company}, pluck="name")
	for account in frappe.get_all(
		SETTINGS,
		filters={"pos_profile": ["in", tills or [""]], "cash_gap_account": ["is", "set"]},
		pluck="cash_gap_account",
		order_by="modified desc",
	):
		if _usable(account, company):
			return account
	return None


def label_of(account):
	row = account and frappe.db.get_value(
		"Account", account, ["account_number", "account_name"], as_dict=True
	)
	return " ".join(part for part in (row.account_number, row.account_name) if part) if row else ""


def proposal_for(pos_profile, company):
	"""The account proposed while none was chosen: beside the rounding differences of the company, else beside the write-offs of the till."""
	beside = frappe.get_cached_value("Company", company, "round_off_account") or frappe.db.get_value(
		"POS Profile", pos_profile, "write_off_account"
	)
	model = beside and frappe.db.get_value(
		"Account", beside, ["parent_account", "account_number", "report_type"], as_dict=True
	)
	if not model or model.report_type != "Profit and Loss":
		return None
	title = _("Cash differences", context="Name of an account")
	known = frappe.db.get_value(
		"Account",
		{"company": company, "account_name": title, "is_group": 0, "disabled": 0},
		["name", "report_type"],
		as_dict=True,
	)
	if known and known.report_type == "Profit and Loss":
		return {"account": known.name, "label": label_of(known.name)}
	number = _free_number(company, model.account_number)
	return {
		"account": "",
		"label": " ".join(part for part in (number, title) if part),
		"number": number,
		"title": title,
		"parent": model.parent_account,
	}


def _free_number(company, number):
	"""The first account number free after `number`, of the same length; None in books whose accounts have none."""
	number = cstr(number)
	if not number.isdigit():
		return None
	for step in range(1, NUMBERS_TRIED):
		candidate = str(int(number) + step).zfill(len(number))
		if len(candidate) != len(number):
			return None
		if not frappe.db.exists("Account", {"account_number": candidate, "company": company}):
			return candidate
	return None


def offer(pos_profile, company):
	"""What a closing window needs to know of the gaps of this till: where they are booked, or the account proposed to a till manager while
	nobody chose one."""
	from pos_next.api.cash_entry import is_till_manager

	account = account_of(pos_profile, company)
	proposal = None if account else proposal_for(pos_profile, company)
	return {
		"account": label_of(account),
		"proposal": proposal["label"] if proposal else "",
		"may_choose": bool(not account and proposal and is_till_manager()),
	}


@frappe.whitelist(methods=["POST"])
def choose_gap_account(pos_profile: str):
	"""Take the account proposed for the cash differences, once for every till of the company; it is made when the books have none.

	Another account is chosen in the settings of the till."""
	from pos_next.api.cash_entry import require_till_access, require_till_manager
	from pos_next.till_settings.api import _till

	require_till_manager()
	require_till_access(pos_profile)
	company = frappe.db.get_value("POS Profile", pos_profile, "company")
	if not account_of(pos_profile, company):
		proposal = proposal_for(pos_profile, company)
		if not proposal:
			frappe.throw(
				_("Choose the account of the cash differences in the settings of the till."),
				title=_("Cash differences"),
			)
		settings = _till(pos_profile).settings
		settings.cash_gap_account = proposal["account"] or _make_the_account(company, proposal)
		settings.flags.ignore_permissions = True
		settings.save()
	return offer(pos_profile, company)


def _make_the_account(company, proposal):
	account = frappe.get_doc(
		{
			"doctype": "Account",
			"company": company,
			"parent_account": proposal["parent"],
			"account_number": proposal["number"],
			"account_name": proposal["title"],
			"is_group": 0,
		}
	)
	# Who chooses was checked (a manager of this till), as for the account of the tips (till_tips.ensure_tip_account)
	account.insert(ignore_permissions=True)
	return account.name


# ------------------------------------------------------------------------------------------------ the gap of a closing
def _gaps_of(closing):
	"""The cash drawers of a closing that miss money or hold too much, each with its gap in the company's money (below zero: missing)."""
	return [
		row
		for row in closing.payment_reconciliation
		if _is_cash(row.mode_of_payment) and flt(row.difference, CENTS)
	]


def prepare_closing(closing):
	"""Before a closing is saved: its pieces are checked, and it says the gap of its cash; what a till sends of the rest is not read."""
	check_the_pieces(closing)
	gaps = _gaps_of(closing)
	closing.cash_gap = flt(sum(flt(row.difference) for row in gaps), CENTS)
	closing.gap_account = closing.gap_unbooked = None
	closing.gap_note = cstr(closing.get("gap_note")).strip()[:NOTE_LENGTH] or None
	if not gaps:
		closing.gap_reason = closing.gap_note = None


def at_the_closing(closing):
	"""Once a closing is submitted: the entry of its gap. A refusal of the books never keeps a till open: it is written on the closing."""
	gaps = _gaps_of(closing)
	account = account_of(closing.pos_profile, closing.company) if gaps else None
	if not account:
		return
	savepoint = "cash_gap"
	frappe.db.savepoint(savepoint)
	said = len(frappe.local.message_log)
	try:
		_book(closing, gaps, account)
	except Exception as error:
		frappe.db.rollback(save_point=savepoint)
		del frappe.local.message_log[said:]
		frappe.log_error("Cash gap of a closing not booked", frappe.get_traceback())
		closing.db_set("gap_unbooked", frappe.utils.strip_html(cstr(error))[:NOTE_LENGTH] or _("Not booked"))
		return
	closing.db_set("gap_account", account)


def _drawer_account(closing, row):
	from pos_next.cash_movement import till_cash_account
	from pos_next.currency_conversion import drawer_account
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import _get_cash_mode_of_payment

	if row.get("currency"):
		return drawer_account(closing.pos_profile, row.currency)
	if row.mode_of_payment == _get_cash_mode_of_payment(closing.pos_profile):
		return till_cash_account(closing.pos_profile, closing.company)
	account = frappe.db.get_value(
		"Mode of Payment Account",
		{"parent": row.mode_of_payment, "company": closing.company},
		"default_account",
	)
	if not account:
		frappe.throw(_("The mode of payment {0} has no account.").format(row.mode_of_payment))
	return account


def _book(closing, gaps, account):
	"""One pair of rows for each drawer: the account of the differences, and the drawer in its own currency."""
	cost_center = frappe.db.get_value(
		"POS Profile", closing.pos_profile, "cost_center"
	) or frappe.get_cached_value("Company", closing.company, "cost_center")
	said = ": ".join(
		part for part in (_(closing.gap_reason) if closing.gap_reason else "", closing.gap_note) if part
	)
	entry = frappe.get_doc(
		{
			"doctype": "Journal Entry",
			"voucher_type": "Journal Entry",
			"company": closing.company,
			"posting_date": closing.posting_date,
			"cheque_no": closing.name,
			"cheque_date": closing.posting_date,
			"multi_currency": 1 if any(row.get("currency") for row in gaps) else 0,
			"user_remark": " \u2014 ".join(part for part in (_("Cash gap at the closing"), said) if part),
			# The closing this entry goes with: cancelled with it (POSClosingShift._cancel_withdrawal_journal_entry)
			"posa_cash_movement_closing": closing.name,
		}
	)
	for row in gaps:
		worth = abs(flt(row.difference, CENTS))
		missing = flt(row.difference) < 0
		entry.append(
			"accounts",
			{
				"account": account,
				"debit_in_account_currency" if missing else "credit_in_account_currency": worth,
				"cost_center": cost_center,
				"user_remark": row.mode_of_payment,
			},
		)
		notes = abs(flt(row.get("difference_in_currency"), CENTS)) if row.get("currency") else worth
		entry.append(
			"accounts",
			{
				"account": _drawer_account(closing, row),
				"credit_in_account_currency" if missing else "debit_in_account_currency": notes,
				"exchange_rate": worth / notes if notes else 1,
				"user_remark": row.mode_of_payment,
			},
		)
	# As the withdrawal of a drawer in another currency (cash_movement.book): the rate is the one of the session, never the day's
	entry.flags.ignore_exchange_rate = bool(entry.multi_currency)
	entry.flags.ignore_permissions = True
	entry.insert()
	entry.submit()
	return entry.name


# ------------------------------------------------------------------------------------------------ where it comes from, said afterwards
@frappe.whitelist(methods=["POST"])
def say_where_the_gap_comes_from(closing_shift: str, reason: str, note: str | None = None):
	"""The reason of a gap, said once the closing is made: a till that counts blind shows its gap only then. Whoever may close the session
	says it, once; the count and the entry do not move."""
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import require_shift_access

	closing = frappe.db.get_value(
		CLOSING, closing_shift, ["name", "docstatus", "pos_opening_shift", "gap_reason"], as_dict=True
	)
	require_shift_access(closing and closing.pos_opening_shift)
	if reason not in REASONS:
		frappe.throw(_("Say where the gap comes from."), title=_("Cash gap"))
	doc = frappe.get_doc(CLOSING, closing.name)
	if doc.docstatus != 1 or not _gaps_of(doc):
		frappe.throw(_("This closing has no cash gap to explain."), title=_("Cash gap"))
	if doc.gap_reason:
		frappe.throw(_("Where this gap comes from was already said."), title=_("Cash gap"))
	note = cstr(note).strip()[:NOTE_LENGTH] or None
	doc.db_set({"gap_reason": reason, "gap_note": note})
	return {"gap_reason": reason, "gap_note": note}


def get_closing_remarks(doc):
	"""What the paper of one closing says besides its figures: where its gap comes from, and the reopened closing it replaces. A line each."""
	from pos_next.reopening import what_it_replaces

	why = said_of_the_gap(doc)
	return [*([f"{_('Cash gap')}: {why}"] if why else []), *filter(None, [what_it_replaces(doc)])]


def said_of_the_gap(doc):
	"""« Change given wrong: a 20 note for a 10 »: the reason of a closing's gap, for its sheets; "" when none was said."""
	reason = doc.get("gap_reason")
	return ": ".join(part for part in (_(reason) if reason else "", doc.get("gap_note")) if part)

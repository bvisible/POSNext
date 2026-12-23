# //// Neoffice — added file (no upstream equivalent). The « Tips » tab of the restaurant's space (asked on 22.12.2026): what is left to hand
# //// out, to whom, and the trace of what was. The tips paid by card or Twint reach the bank: the manager gives them in cash later, by the
# //// week or by the month, to each person their own or shared between everybody, kitchen included.
"""The tips of a period, and their payout.

Everything is read from the tips the till wrote (`Restaurant Tip`), under the reader's own rights; a payout is a `Tip Payout`, made here and
nowhere else, that books the money out and marks the tips it paid (pos_next.tips_payout)."""

import json
from io import BytesIO

import frappe
from frappe import _
from frappe.utils import cint, cstr, escape_html, flt, formatdate, get_fullname, getdate, nowdate

from pos_next import cash_movement, tips_payout
from pos_next.api.cash_entry import _lock_shift, _shift_is_open, require_bound_company
from pos_next.closing_figures import CANCELLED, _who
from pos_next.tips_payout import EACH_THEIR_OWN, SHARED

PAYOUT = "Tip Payout"
# The people proposed to share the tips: past this many, nobody is ticked beforehand
MOST_PEOPLE_TICKED = 15


# ------------------------------------------------------------------------------------------------ what the period holds
def _period(from_date, to_date):
	start = getdate(from_date or getdate(nowdate()).replace(day=1))
	end = getdate(to_date or nowdate())
	if start > end:
		start, end = end, start
	return start, end


def _tips(filters, lock=False):
	"""The tips the reader may see, each with its company, the way it came in, and whose it is."""
	names = frappe.get_list(
		"Restaurant Tip",
		filters=filters,
		fields=["name"],
		order_by="tip_date asc, creation asc, name asc",
		limit_page_length=0,
		pluck="name",
	)
	if not names:
		return []
	tips = frappe.db.get_values(
		"Restaurant Tip",
		{"name": ["in", names]},
		[
			*tips_payout.FIELDS,
			"tip_date",
			"status",
			"pos_profile",
			"sales_invoice",
			"distribution_date",
			"payout",
			"paid_closing",
		],
		as_dict=True,
		for_update=lock,
		order_by="tip_date asc, creation asc, name asc",
	)
	till_of = _tills_of_the_sales([tip.sales_invoice for tip in tips if tip.sales_invoice])
	companies = {}
	for tip in tips:
		sale = till_of.get(tip.sales_invoice) or frappe._dict()
		tip.till = tip.pos_profile or sale.pos_profile
		if tip.till not in companies:
			companies[tip.till] = tip.till and frappe.db.get_value("POS Profile", tip.till, "company")
		tip.company = companies[tip.till] or sale.company
		tip.who = _who(tip) or _("No name")
	return tips_payout.with_way(tips)


def _tills_of_the_sales(invoices):
	if not invoices:
		return {}
	rows = frappe.get_all(
		"Sales Invoice",
		filters={"name": ["in", list(set(invoices))]},
		fields=["name", "pos_profile", "company"],
		limit_page_length=0,
	)
	return {row.name: row for row in rows}


def _company_of(tips, company=None):
	"""The company the page is about: the one asked, else the reader's own if it has tips, else the first that has."""
	companies = sorted({tip.company for tip in tips if tip.company})
	if company:
		return company, companies
	own = frappe.defaults.get_user_default("Company")
	return (own if own in companies or not companies else companies[0]), companies


def _by_person(tips):
	"""One line per person: how many tips, how much in cash and by each other mode, and the total; the largest first."""
	people = {}
	for tip in tips:
		row = people.setdefault(
			tip.who,
			{"who": tip.who, "count": 0, "total": 0.0, "cash": 0.0, "other": 0.0, "modes": {}},
		)
		mode = tip.payment_method or ""
		row["count"] += 1
		row["total"] = flt(row["total"] + flt(tip.amount), 2)
		row[tip.way] = flt(row[tip.way] + flt(tip.amount), 2)
		row["modes"][mode] = flt(row["modes"].get(mode, 0) + flt(tip.amount), 2)
	return sorted(people.values(), key=lambda row: (-row["total"], row["who"].lower()))


def _modes(tips):
	"""The modes of payment of these tips, the cash ones first: the columns of the table."""
	ways = {}
	for tip in tips:
		ways.setdefault(tip.payment_method or "", tip.way)
	return [
		{"mode": mode, "label": _(mode) if mode else _("Other"), "way": way}
		for mode, way in sorted(ways.items(), key=lambda item: (item[1] != tips_payout.CASH, item[0].lower()))
	]


def _sum(tips):
	return flt(sum(flt(tip.amount) for tip in tips), 2)


def _listed(value):
	"""A list as the browser sends it: its JSON, or an empty text where there is none."""
	return json.loads(value) if isinstance(value, str) and value.strip() else (value or [])


def _may_read_everybody():
	"""The tab names each person and what they received: it is for whoever may read the payouts, not for every cashier, who may read a tip
	(the till writes them under the cashier's rights)."""
	frappe.has_permission("Restaurant Tip", "read", throw=True)
	frappe.has_permission(PAYOUT, "read", throw=True)


def _may_hand_out():
	return bool(frappe.has_permission(PAYOUT, "submit"))


@frappe.whitelist()
def overview(from_date: str | None = None, to_date: str | None = None, company: str | None = None):
	"""What the « Tips » tab shows of a period: what waits, by person and by mode, what waits since before, and what was handed out."""
	_may_read_everybody()
	start, end = _period(from_date, to_date)
	every = _tips({"status": ["!=", CANCELLED], "tip_date": ["between", [start, end]]})
	before = _tips({"status": tips_payout.COLLECTED, "tip_date": ["<", start]})
	company, companies = _company_of([*every, *before], company)
	mine = [tip for tip in every if not company or tip.company == company]
	waits = [tip for tip in mine if tip.status == tips_payout.COLLECTED]
	handed = [tip for tip in mine if tip.status == tips_payout.DISTRIBUTED]
	older = [tip for tip in before if not company or tip.company == company]
	days = [tip.distribution_date for tip in handed if tip.distribution_date]
	return {
		"from_date": str(start),
		"to_date": str(end),
		"company": company,
		"companies": companies,
		"currency": (company and frappe.get_cached_value("Company", company, "default_currency")) or "",
		"waiting": {
			"count": len(waits),
			"total": _sum(waits),
			"cash": _sum([tip for tip in waits if tip.way == tips_payout.CASH]),
			"other": _sum([tip for tip in waits if tip.way == tips_payout.OTHER]),
			"modes": _modes(waits),
			"people": _by_person(waits),
		},
		"older": {"total": _sum(older), "since": str(older[0].tip_date) if older else None},
		"handed": {
			"total": _sum(handed),
			"last": str(max(days)) if days else None,
			"list": _payouts(handed),
		},
		"may_hand_out": _may_hand_out(),
	}


def _payouts(tips):
	"""How the tips of the period were handed out: at a closing (its Z tells it) or later, by a payout; the latest first."""
	groups = {}
	for tip in tips:
		kind, name = (PAYOUT, tip.payout) if tip.payout else ("POS Closing Shift", tip.paid_closing)
		row = groups.setdefault(
			(kind, name or ""),
			{
				"doctype": kind if name else None,
				"name": name,
				"day": str(tip.distribution_date or ""),
				"total": 0.0,
				"people": set(),
			},
		)
		row["total"] = flt(row["total"] + flt(tip.amount), 2)
		row["people"].add(tip.who)
	for row in groups.values():
		if row["doctype"] == PAYOUT:
			payout = frappe.db.get_value(
				PAYOUT,
				row["name"],
				["total", "handed_by", "share", "money_from", "signed_sheet"],
				as_dict=True,
			)
			row.update(
				total=flt(payout.total),
				by=get_fullname(payout.handed_by),
				count=frappe.db.count("Tip Payout Person", {"parent": row["name"], "parenttype": PAYOUT}),
				shared=payout.share == SHARED,
				money=_(payout.money_from),
				signed=payout.signed_sheet or "",
			)
		else:
			user = row["name"] and frappe.db.get_value("POS Closing Shift", row["name"], "user")
			row.update(
				by=get_fullname(user) if user else "",
				count=len(row["people"]),
				shared=False,
				money=_("At the closing") if row["name"] else "",
				signed="",
			)
		row.pop("people")
	return sorted(groups.values(), key=lambda row: (row["day"], row["name"] or ""), reverse=True)


# ------------------------------------------------------------------------------------------------ handing them out
@frappe.whitelist()
def ways(company: str):
	"""What the window of a payout proposes: the people who can share, the till sessions open now, and the choices of the last time."""
	frappe.has_permission(PAYOUT, "submit", throw=True)
	require_bound_company(company)
	last = frappe.db.get_value(
		PAYOUT,
		{"company": company, "docstatus": 1},
		["share", "money_from"],
		order_by="creation desc",
		as_dict=True,
	)
	account = frappe.db.get_value(
		PAYOUT,
		{"company": company, "docstatus": 1, "money_from": tips_payout.FROM_ACCOUNT},
		"account",
		order_by="creation desc",
	)
	return {
		"share": last.share if last else EACH_THEIR_OWN,
		"money_from": last.money_from if last else None,
		"account": account or _safe_of(company),
		"sessions": _open_sessions(company),
		"group": _group(company),
	}


def _group(company):
	"""Who can share the tips: those of the last shared payout first, ticked as they were, then the other active employees."""
	name = frappe.db.get_value(
		PAYOUT, {"company": company, "docstatus": 1, "share": SHARED}, order_by="creation desc"
	)
	group = [
		{
			"name": person.person_name,
			"employee": person.employee,
			"parts": flt(person.parts) or 1,
			"ticked": True,
		}
		for person in (
			frappe.get_all(
				"Tip Payout Person",
				filters={"parent": name, "parenttype": PAYOUT},
				fields=["person_name", "employee", "parts"],
				order_by="idx asc",
			)
			if name
			else []
		)
	]
	known = {person["employee"] for person in group}
	others = [
		{"name": row.employee_name or row.name, "employee": row.name, "parts": 1, "ticked": False}
		for row in frappe.get_all(
			"Employee",
			filters={"company": company, "status": "Active"},
			fields=["name", "employee_name"],
			order_by="employee_name asc",
			limit_page_length=0,
		)
		if row.name not in known
	]
	if not group and len(others) <= MOST_PEOPLE_TICKED:
		for person in others:
			person["ticked"] = True
	return group + others


def _open_sessions(company):
	"""The till sessions open now whose drawer can pay: their closing counts what is taken out. The reader's own come first (`mine`): the
	window never chooses a colleague's drawer for them."""
	sessions = []
	for shift in frappe.get_list(
		"POS Opening Shift",
		filters={"company": company, "docstatus": 1, "status": "Open"},
		fields=["name", "pos_profile", "user"],
		order_by="period_start_date asc",
		limit_page_length=0,
	):
		if cash_movement.till_cash_account(shift.pos_profile, company, required=False):
			sessions.append(
				{
					"name": shift.name,
					"label": f"{get_fullname(shift.user)} · {shift.pos_profile}",
					"mine": shift.user == frappe.session.user,
				}
			)
	return sorted(sessions, key=lambda session: not session["mine"])


def _safe_of(company):
	"""Where the takings go when a closing takes them out: the first account proposed when the money is not in a till."""
	for profile in frappe.get_all("POS Profile", filters={"company": company, "disabled": 0}, pluck="name"):
		template = frappe.db.get_value(
			"POS Settings", {"pos_profile": profile}, "closing_withdrawal_template"
		)
		cash_account = template and cash_movement.till_cash_account(profile, company, required=False)
		if cash_account and not cash_movement.withdrawal_problem(template, profile, company):
			return cash_movement.other_account(cash_movement.template_definition(template), cash_account)
	return frappe.db.get_value(
		"Account",
		{
			"company": company,
			"account_type": "Bank",
			"is_group": 0,
			"disabled": 0,
			"account_currency": frappe.get_cached_value("Company", company, "default_currency"),
		},
		order_by="account_number asc",
	)


@frappe.whitelist()
def shares(total: float | str, parts: str | list):
	"""How a sum is shared between so many parts, in amounts that can be given in coins."""
	frappe.has_permission(PAYOUT, "submit", throw=True)
	return tips_payout.share_out(flt(total), _listed(parts))


@frappe.whitelist(methods=["POST"])
def hand_out(
	from_date: str,
	to_date: str,
	company: str,
	who: str | list,
	total: float | str,
	share: str,
	money_from: str,
	group: str | list | None = None,
	opening_shift: str | None = None,
	account: str | None = None,
):
	"""Hand the tips that wait out, those of the people named (`who`): `total` is what the person was shown, and what is paid."""
	frappe.has_permission(PAYOUT, "submit", throw=True)
	require_bound_company(company)
	start, end = _period(from_date, to_date)
	who = set(_listed(who))
	tips = [
		tip
		for tip in _tips({"status": tips_payout.COLLECTED, "tip_date": ["between", [start, end]]}, lock=True)
		# Read again under the lock: one that somebody else paid meanwhile no longer waits
		if tip.status == tips_payout.COLLECTED and tip.company == company and tip.who in who
	]
	if not tips or _sum(tips) != flt(total, 2):
		frappe.throw(
			_("The tips changed meanwhile: {0} to hand out now. Look at them again.").format(
				f"{_sum(tips):.2f}"
			),
			title=_("Tips handed out"),
		)
	payout = frappe.new_doc(PAYOUT)
	payout.update(
		{
			"company": company,
			"posting_date": nowdate(),
			"handed_by": frappe.session.user,
			"from_date": start,
			"to_date": end,
			"share": share,
			"money_from": money_from,
		}
	)
	_name_the_money(payout, tips, opening_shift, account)
	payout.set("people", _people_of_the_payout(tips, share, _listed(group)))
	payout.flags.tips = tips
	payout.insert()
	payout.submit()
	return {"name": payout.name, "total": payout.total}


def _name_the_money(payout, tips, opening_shift, account):
	"""Where the money comes from, checked before anything is written; and the account each tip waits on."""
	if payout.money_from == tips_payout.GIVEN:
		return
	for tip in tips:
		tip.tip_account = tips_payout.tip_account(tip.till) or frappe.db.get_value(
			"Account", {"account_number": "2211", "company": payout.company, "is_group": 0}
		)
		if not tip.tip_account:
			frappe.throw(_("This till has no account for its tips."), title=tip.till)
	if payout.money_from == tips_payout.FROM_TILL:
		shift = opening_shift and frappe.db.get_value(
			"POS Opening Shift", opening_shift, ["name", "pos_profile", "company"], as_dict=True
		)
		if not shift or shift.company != payout.company or not _shift_is_open(_lock_shift(shift)):
			frappe.throw(_("This till session is no longer open: choose where the money comes from."))
		payout.opening_shift = shift.name
		payout.account = cash_movement.till_cash_account(shift.pos_profile, payout.company)
	else:
		named = account and frappe.db.get_value(
			"Account", account, ["name", "company", "is_group", "account_currency"], as_dict=True
		)
		if not named or named.company != payout.company or cint(named.is_group):
			frappe.throw(_("Choose the account the money comes from."))
		# The sum is in the company's money; the entry of an account in another one is refused by ERPNext in words of its own (2026-12-23)
		currency = frappe.get_cached_value("Company", payout.company, "default_currency")
		if named.account_currency != currency:
			frappe.throw(_("The account {0} is not kept in {1}.").format(named.name, currency))
		if named.name in {tip.tip_account for tip in tips}:
			frappe.throw(
				_("{0} is the account the tips wait on: the money comes from another one.").format(named.name)
			)
		payout.account = named.name


def _people_of_the_payout(tips, share, group):
	"""Who receives what: each person the tips that are theirs, or everybody a part of the sum."""
	if share != SHARED:
		employees = {}
		for tip in tips:
			employees.setdefault(tip.who, tips_payout.employee_of(tip))
		return [
			{
				"person_name": row["who"],
				"employee": employees[row["who"]],
				"parts": 1,
				"cash": row["cash"],
				"other": row["other"],
				"amount": row["total"],
			}
			for row in _by_person(tips)
		]
	people = [person for person in group if flt(person.get("parts")) > 0 and cstr(person.get("name")).strip()]
	if not people:
		frappe.throw(_("Tick the people who share the tips."))
	amounts = tips_payout.share_out(_sum(tips), [person["parts"] for person in people])
	return [
		{
			"person_name": cstr(person["name"]).strip(),
			"employee": person.get("employee") or None,
			"parts": flt(person["parts"]),
			"amount": amount,
		}
		for person, amount in zip(people, amounts, strict=True)
	]


@frappe.whitelist(methods=["POST"])
def file_the_signed_sheet(payout: str, file_url: str):
	"""Keep the sheet the staff signed with its payout."""
	doc = frappe.get_doc(PAYOUT, payout)
	doc.check_permission("write")
	if not frappe.db.exists(
		"File", {"file_url": file_url, "attached_to_doctype": PAYOUT, "attached_to_name": doc.name}
	):
		frappe.throw(_("Attach the signed sheet to this payout first."))
	doc.signed_sheet = file_url
	doc.save()
	return {"signed": doc.signed_sheet}


# ------------------------------------------------------------------------------------------------ on paper, and in a sheet
def _sheet(title, subtitle, company, heads, rows, total, sign=True):
	"""One A4 page in the look of the Z: a table of people, and the place where each of them signs."""
	from pos_next.api import closing_sheet

	def line(cells, tag="td", sign_cell=""):
		signature = f'<{tag} class="sign">{sign_cell}</{tag}>' if sign else ""
		return "".join(closing_sheet._cell(escape_html(cstr(cell)), tag=tag) for cell in cells) + signature

	return (
		f'<!doctype html><html><head><meta charset="utf-8"><style>{closing_sheet.FONTS}{closing_sheet.CSS}'
		".sign{width:32%} tbody tr:not(.total) td{padding-top:18px} tbody tr:not(.total) .sign:after{content:'';display:block;"
		"margin-left:18px;border-bottom:1px solid #6f665a}</style></head><body>"
		f'<header><div class="company">{escape_html(company or "")}</div><h1>{escape_html(title)}</h1>'
		f'<div class="sub">{escape_html(subtitle)}</div></header>'
		f"<table><thead><tr>{line(heads, 'th', escape_html(_('Signature')))}</tr></thead><tbody>"
		+ "".join(f"<tr>{line(row)}</tr>" for row in rows)
		+ f'<tr class="total">{line(total).replace(" class=\"sign\"", "")}</tr></tbody></table>'
		f"<footer>{escape_html(_('Printed on {0}').format(formatdate(nowdate())))} · {escape_html(get_fullname(frappe.session.user))}</footer>"
		"</body></html>"
	)


def _money(value):
	from pos_next.api.closing_sheet import money

	return money(value)


def _days(start, end):
	return formatdate(start) if str(start) == str(end) else f"{formatdate(start)} \u2013 {formatdate(end)}"


def payout_sheet_html(doc):
	"""The sheet of a payout, to be signed: who received how much, the day it was given and where the money came from."""
	shared = doc.share == SHARED
	equal = len({flt(person.parts) for person in doc.people}) == 1
	heads = [_("Person")]
	if shared:
		heads += [] if equal else [_("Parts", context="Tips")]
	else:
		heads += [_("In cash"), _("Card and Twint")]
	rows = [
		[
			person.person_name,
			*(
				([] if equal else [f"{flt(person.parts):g}"])
				if shared
				else [_money(person.cash), _money(person.other)]
			),
			_money(person.amount),
		]
		for person in doc.people
	]
	between = (
		([] if equal else [""])
		if shared
		else [_money(sum(flt(p.cash) for p in doc.people)), _money(sum(flt(p.other) for p in doc.people))]
	)
	said = [_days(doc.from_date, doc.to_date), _("handed out on {0}").format(formatdate(doc.posting_date))]
	if shared:
		said.append(_("{0} shared between {1} people").format(_money(doc.total), len(doc.people)))
	return _sheet(
		_("Tips handed out"),
		" · ".join([*said, doc.name]),
		doc.company,
		[*heads, _("Total")],
		rows,
		[_("Total"), *between, _money(doc.total)],
	)


@frappe.whitelist()
def payout_sheet(payout: str):
	"""The sheet of a payout as a PDF, one line per person to sign."""
	doc = frappe.get_doc(PAYOUT, payout)
	doc.check_permission("read")
	_answer_with_the_pdf(f"{doc.name}.pdf", payout_sheet_html(doc))


@frappe.whitelist()
def waiting_sheet(from_date: str | None = None, to_date: str | None = None, company: str | None = None):
	"""What is left to hand out, on paper: by person and by mode."""
	held = overview(from_date, to_date, company)
	waits = held["waiting"]
	modes = waits["modes"]
	html = _sheet(
		_("Tips to hand out"),
		_days(held["from_date"], held["to_date"]),
		held["company"],
		[_("Person"), _("Count", context="Tips"), *(mode["label"] for mode in modes), _("Total")],
		[
			[
				row["who"],
				row["count"],
				*(_money(row["modes"].get(mode["mode"], 0)) for mode in modes),
				_money(row["total"]),
			]
			for row in waits["people"]
		],
		[
			_("Total"),
			waits["count"],
			*(_money(sum(row["modes"].get(mode["mode"], 0) for row in waits["people"])) for mode in modes),
			_money(waits["total"]),
		],
		sign=False,
	)
	_answer_with_the_pdf(f"{_('Tips', context='Closing')}-{held['to_date']}.pdf", html)


def _answer_with_the_pdf(file_name, html):
	from pos_next.api import closing_sheet, eod_report

	eod_report.pdf_download(file_name, html, closing_sheet.PDF_OPTIONS)
	# Read on screen, then printed or saved
	frappe.local.response.display_content_as = "inline"


@frappe.whitelist()
def workbook(from_date: str | None = None, to_date: str | None = None, company: str | None = None):
	"""Every tip of the period in an Excel sheet: the day, whose, how it was paid, and when it was handed out."""
	from frappe.utils.xlsxutils import make_xlsx

	_may_read_everybody()
	start, end = _period(from_date, to_date)
	rows = [
		[
			_("Date"),
			_("Person"),
			_("Payment Method"),
			_("Amount"),
			_("Status"),
			_("Handed Out On"),
			_("Payout"),
			_("Sales Invoice"),
		]
	]
	for tip in _tips({"status": ["!=", CANCELLED], "tip_date": ["between", [start, end]]}):
		if company and tip.company != company:
			continue
		rows.append(
			[
				tip.tip_date,
				tip.who,
				_(tip.payment_method or ""),
				flt(tip.amount, 2),
				_("Handed out") if tip.status == tips_payout.DISTRIBUTED else _("To hand out"),
				tip.distribution_date,
				tip.payout or tip.paid_closing or "",
				tip.sales_invoice or "",
			]
		)
	held = make_xlsx(rows, _("Tips", context="Closing"))
	frappe.local.response.filename = f"{_('Tips', context='Closing')}-{start}-{end}.xlsx"
	frappe.local.response.filecontent = held.getvalue() if isinstance(held, BytesIO) else held
	frappe.local.response.type = "binary"

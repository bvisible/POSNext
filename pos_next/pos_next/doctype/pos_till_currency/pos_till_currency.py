# //// Neoffice — added file (no upstream equivalent). A currency a till accepts besides its own (cash only), the rate it is taken at
# //// and where it is booked (asked on 2026-12-21). A document of its own, not fields of POS Settings: a cashier may write POS
# //// Settings, and the rate is the till manager's alone. Written by pos_next.till_settings.currencies, which asks who and why.
"""A currency a till accepts: one record per till and currency, kept when the till stops accepting it (its rates stay)."""

import math

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import cint, flt, get_datetime, now_datetime

# A rate is kept and compared at this many decimals
RATE_DECIMALS = 6


class POSTillCurrency(Document):
	def validate(self):
		self._check_the_currency()
		self._check_the_rate()
		self._check_the_accounts()
		self._keep_every_rate()

	def _check_the_currency(self):
		till = frappe.db.get_value("POS Profile", self.pos_profile, ["company", "currency"], as_dict=True)
		if not till:
			frappe.throw(_("POS Profile not found"), frappe.DoesNotExistError)
		self.company = till.company
		home = frappe.get_cached_value("Company", till.company, "default_currency")
		if self.currency == home:
			frappe.throw(_("{0} is the company's own currency: the till already takes it.").format(home))
		if till.currency != home:
			# The accounts of this layer say what a unit is worth in the company's money, and so does the till
			frappe.throw(_("This till does not sell in the company's currency ({0}).").format(home))
		twin = frappe.db.get_value(
			self.doctype,
			{"pos_profile": self.pos_profile, "currency": self.currency, "name": ["!=", self.name or ""]},
		)
		if twin:
			frappe.throw(_("This till already has {0}.").format(self.currency), frappe.DuplicateEntryError)

	def _check_the_rate(self):
		rate = flt(self.rate)
		if not math.isfinite(rate) or flt(rate, RATE_DECIMALS) <= 0:
			frappe.throw(_("The rate is a number above zero."))
		self.rate = flt(rate, RATE_DECIMALS)

	def _check_the_accounts(self):
		"""The drawer is a cash account kept in the currency; the transit account is kept in the company's, and nothing else books
		on it, because the closing empties it into the drawer."""
		home = frappe.get_cached_value("Company", self.company, "default_currency")
		for field, currency in (("cash_account", self.currency), ("transit_account", home)):
			account = frappe.db.get_value(
				"Account",
				self.get(field),
				["company", "account_currency", "is_group", "disabled", "account_type"],
				as_dict=True,
			)
			if not account or account.company != self.company or account.is_group or cint(account.disabled):
				frappe.throw(_("{0} is not an account of {1} in use.").format(self.get(field), self.company))
			if (account.account_currency or home) != currency:
				frappe.throw(_("The account {0} is not kept in {1}.").format(self.get(field), currency))
			if field == "cash_account" and account.account_type != "Cash":
				frappe.throw(_("The account {0} is not a cash account.").format(self.get(field)))
		mode = frappe.db.get_value("Mode of Payment", self.mode_of_payment, ["type"], as_dict=True)
		if not mode or mode.type != "Cash":
			frappe.throw(_("The mode of payment {0} is not cash.").format(self.mode_of_payment))
		booked = {
			row.parent: row.default_account
			for row in frappe.get_all(
				"Mode of Payment Account",
				filters={"company": self.company, "parenttype": "Mode of Payment"},
				fields=["parent", "default_account"],
			)
		}
		if booked.get(self.mode_of_payment) != self.transit_account:
			frappe.throw(
				_("The mode of payment {0} does not book on {1}.").format(
					self.mode_of_payment, self.transit_account
				)
			)
		others = sorted(
			mode
			for mode, account in booked.items()
			if account == self.transit_account and mode != self.mode_of_payment
		)
		if others:
			frappe.throw(
				_("{0} already books on {1}: choose an account nothing else uses.").format(
					", ".join(others), self.transit_account
				)
			)

	def _keep_every_rate(self):
		"""A rate that changes adds a line to the history (rate, source, from when, by whom); a line already written stays as it is:
		each sale keeps the rate it was made at, and the history says where that rate came from."""
		before = None if self.is_new() else self.get_doc_before_save()
		if _lines(self) != (_lines(before) if before else []):
			frappe.throw(_("A rate already written is never rewritten: set a new one."))
		last = self.rates[-1] if self.rates else None
		if (
			last
			and flt(last.rate, RATE_DECIMALS) == flt(self.rate, RATE_DECIMALS)
			and last.source == self.rate_source
		):
			return
		moment = now_datetime()
		self.append(
			"rates",
			{
				"rate": self.rate,
				"source": self.rate_source,
				"valid_from": moment,
				"set_by": frappe.session.user,
			},
		)
		self.rate_since = moment


def _lines(record):
	"""The history of a record as values that compare: to the second, which is all a form of the desk sends back."""
	return [
		(
			row.name,
			flt(row.rate, RATE_DECIMALS),
			row.source,
			get_datetime(row.valid_from).replace(microsecond=0),
			row.set_by,
		)
		for row in record.rates
	]


def on_doctype_update():
	frappe.db.add_unique(
		"POS Till Currency", ["pos_profile", "currency"], constraint_name="unique_currency_of_a_till"
	)

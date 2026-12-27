# Copyright (c) 2025, Youssef Restom and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import cint, flt

from pos_next.api.security import ensure_desk_user, ensure_pos_user, is_pos_supervisor


# //// Neoffice — negative stock is one setting, the site's (Stock Settings), 13.10.2026. Upstream kept a copy per till
# //// and pushed it to the site with frappe.db.set_single_value: that skipped the Stock Settings' own save - ERPNext
# //// keeps negative stock or stock reservation, never both, and its page refuses the pair; its copy in the global
# //// defaults stayed behind -, and a till switched off left the site on while another till's stale copy said yes.
# //// A till now shows the site's setting and, when it is changed here, writes it through the Stock Settings document
# //// (where neoffice_theme switches the reservation off with it). The tills' screens read the site's setting too
# //// (bootstrap._get_pos_settings, get_pos_settings). Remove if upstream makes the setting the site's.
def _site_allows_negative_stock():
	return cint(frappe.db.get_single_value("Stock Settings", "allow_negative_stock") or 0)


class POSSettings(Document):
	def onload(self):
		from pos_next.integrations.otp import can_manage_verification

		# //// Neoffice — the site's negative stock, shown in the form (see _site_allows_negative_stock).
		self.allow_negative_stock = _site_allows_negative_stock()
		# The form lists providers (with admin-only health text) only for these users.
		self.set_onload("can_manage_verification", can_manage_verification())
	def validate(self):
		"""Validate POS Settings"""
		# //// Neoffice — a till's settings are its managers' (product owner, 30.10.2026) whatever the route: the till's
		# //// save (till_settings.api), the desk form, frappe.client, the REST API. A cashier holds write on POS Settings,
		# //// so the rule is checked on the document: lot 0's till managers only. A write our own code makes with
		# //// ignore_permissions (a patch, after_migrate, a test's set-up) is let through (#1967).
		if not self.flags.ignore_permissions:
			from pos_next.api.cash_entry import require_till_manager

			require_till_manager()
		# //// Neoffice — a till has ONE record (pos_profile is unique): a second one is refused in words, not as a duplicate entry of the
		# //// database (06.11.2026). The record made with the profile is the one the till settings page opens.
		if (
			self.is_new()
			and self.pos_profile
			and frappe.db.exists("POS Settings", {"pos_profile": self.pos_profile})
		):
			frappe.throw(
				_(
					"The till {0} already has its POS Settings: a till has one record, made with its profile. Set them on the till settings page."
				).format(self.pos_profile),
				frappe.DuplicateEntryError,
			)
		# //// Neoffice — unchanged here, the till says what the site says (see _site_allows_negative_stock).
		if self.is_new() or not self.has_value_changed("allow_negative_stock"):
			self.allow_negative_stock = _site_allows_negative_stock()
		# //// Neoffice — tips at a shop till (NeoCoiffeur study, product owner, 09.11.2026): switching them on makes the tip
		# //// account and the tip item of the till's company, the way a restaurant does when it is saved (pos_next.till_tips).
		from pos_next import till_tips

		till_tips.provision(self)
		# Guard against None values and validate discount percentage
		# //// Neoffice — upstream passed these validation and notification texts to frappe.throw /
		# //// frappe.msgprint as bare strings, which Frappe does not translate: they stayed English whatever
		# //// the user language. They go through _() (adjacent literals are joined before the lookup).
		max_discount = flt(self.max_discount_allowed)
		if max_discount < 0 or max_discount > 100:
			frappe.throw(_("Max Discount Allowed must be between 0 and 100"))

		# Guard against None values and validate search limit
		if self.use_limit_search:
			search_limit = cint(self.search_limit)
			if search_limit <= 0:
				# //// Neoffice — fix(i18n): translate validation messages, composed templates and the receipt footer (5a6f5a99, 2026-10-04).
				frappe.throw(_("Search Limit must be greater than 0"))

		# Validate use_exact_amount cannot be enabled with credit sale or partial payment
		if cint(self.use_exact_amount):
			if cint(self.allow_credit_sale):
				frappe.throw(
					# //// Neoffice — fix(i18n): translate validation messages, composed templates and the
					# //// receipt footer (5a6f5a99, 2026-10-04): the message goes through _().
					_(
						"'Use Exact Amount for Non-Cash' cannot be enabled together with 'Allow Credit Sale'. "
						"Please disable Credit Sale first."
					)
				)
			if cint(self.allow_partial_payment):
				frappe.throw(
					# //// Neoffice — fix(i18n): translate validation messages, composed templates and the
					# //// receipt footer (5a6f5a99, 2026-10-04): the message goes through _().
					_(
						"'Use Exact Amount for Non-Cash' cannot be enabled together with 'Allow Partial Payment'. "
						"Please disable Partial Payment first."
					)
				)

		self.validate_verification_provider()

		# 0 would read as "never expire" or "never apply offline": neither is what the POS
		# does, so at least an hour (None before the column is migrated: nothing to check)
		hours = self.get("offline_offer_validity_hours")
		if hours is not None and cint(hours) < 1:
			frappe.throw(_("Offline Offer Validity must be at least 1 hour"))
		# //// Neoffice — how long the till keeps its staff signed in (pos_next.api.session, NeoResto lot 1, product
		# //// owner, 01.11.2026): 0 to 90 days, and 30 for a till that becomes a restaurant till. Upstream has no such
		# //// setting.
		self.validate_keep_signed_in_days()
		# //// Neoffice — how long the kitchen's popup stays (NeoResto lot 1, Daniel, 01.11.2026): 0 to ten minutes. Upstream has no such setting.
		self.validate_kitchen_popup_seconds()
		# //// Neoffice — and how long the till's own popup stays when a guest orders (NeoResto lot 1, Daniel, 01.11.2026): the same range.
		self.validate_floor_popup_seconds()

	def validate_verification_provider(self):
		"""A set provider must be registered; blank means the built-in frappe_email."""
		if not self.verification_provider:
			return
		from pos_next.integrations.otp import get_providers

		if self.verification_provider not in get_providers():
			frappe.throw(
				_("Unknown verification provider: {0}").format(self.verification_provider),
				title=_("Invalid Verification Provider"),
			)

	# //// Neoffice — added method (no upstream equivalent). `keep_signed_in_days` is 0 (the site's session length) to 90.
	# //// A till that BECOMES a restaurant till in this save (a new one, or the tick turned on) and whose days were left
	# //// at 0 takes 30, the product owner's choice for the waiters' phones; any other save leaves the days as the manager
	# //// set them, 0 included (a stored 0 cannot be told from "never chosen", so the default is applied at that one
	# //// moment, and by the patch for the tills that already were). A counter till stays at 0: it follows the site.
	def validate_keep_signed_in_days(self):
		from pos_next.api.session import MAX_KEEP_SIGNED_IN_DAYS, RESTAURANT_KEEP_SIGNED_IN_DAYS

		days = cint(self.keep_signed_in_days)
		if days < 0 or days > MAX_KEEP_SIGNED_IN_DAYS:
			frappe.throw(
				_("Keep staff signed in (days) must be between 0 and {0}").format(MAX_KEEP_SIGNED_IN_DAYS)
			)
		becomes_a_restaurant_till = cint(self.enable_restaurant_mode) and (
			self.is_new() or self.has_value_changed("enable_restaurant_mode")
		)
		days_left_alone = self.is_new() or not self.has_value_changed("keep_signed_in_days")
		if becomes_a_restaurant_till and not days and days_left_alone:
			self.keep_signed_in_days = RESTAURANT_KEEP_SIGNED_IN_DAYS
		else:
			self.keep_signed_in_days = days

	# //// Neoffice — added method (no upstream equivalent). `kitchen_popup_seconds` is how long the notice "the next course is ordered" stays on the
	# //// kitchen screen: 0 (until somebody dismisses it) to ten minutes (pos_next.restaurant.kitchen_alerts holds the same range when it reads it).
	def validate_kitchen_popup_seconds(self):
		from pos_next.restaurant.kitchen_alerts import MAX_POPUP_SECONDS

		seconds = cint(self.kitchen_popup_seconds)
		if seconds < 0 or seconds > MAX_POPUP_SECONDS:
			frappe.throw(_("Popup stays (seconds) must be between 0 and {0}").format(MAX_POPUP_SECONDS))

	# //// Neoffice — added method (no upstream equivalent). `floor_popup_seconds` is how long the till's notice "a guest orders" stays: the kitchen's range, 0 (until dismissed) to ten minutes.
	def validate_floor_popup_seconds(self):
		from pos_next.restaurant.kitchen_alerts import MAX_POPUP_SECONDS

		seconds = cint(self.floor_popup_seconds)
		if seconds < 0 or seconds > MAX_POPUP_SECONDS:
			frappe.throw(_("Popup stays (seconds) must be between 0 and {0}").format(MAX_POPUP_SECONDS))
	def on_update(self):
		"""Sync allow_negative_stock with Stock Settings"""
		self.sync_negative_stock_setting()

	def sync_negative_stock_setting(self):
		"""
		Synchronize allow_negative_stock with Stock Settings.

		Note: Runs in the same transaction as the save, no manual commits.
		"""
		# //// Neoffice — one setting, written through the Stock Settings document when this till changed it
		# //// (see _site_allows_negative_stock). Upstream wrote it with frappe.db.set_single_value, and switched
		# //// the site off only when no other till's copy said yes.
		value = cint(self.allow_negative_stock)
		if _site_allows_negative_stock() == value:
			return
		stock_settings = frappe.get_single("Stock Settings")
		stock_settings.allow_negative_stock = value
		stock_settings.flags.ignore_permissions = True
		stock_settings.save()
		if value:
			# //// Neoffice — bare English string, see validate(); goes through _().
			frappe.msgprint(
				_("Stock Settings 'Allow Negative Stock' has been automatically enabled."),
				indicator="green",
				alert=True,
			)
		else:
			# //// Neoffice — bare English string, see validate(); goes through _().
			frappe.msgprint(
				_("Stock Settings 'Allow Negative Stock' has been automatically disabled."),
				indicator="orange",
				alert=True,
			)


_PROTECTED_KEYS = frozenset(
	{"name", "doctype", "modified", "modified_by", "owner", "creation", "docstatus", "idx", "pos_profile"}
)


def has_permission(doc, ptype=None, user=None, debug=False) -> bool:
	"""``has_permission`` hook: write only on rows of profiles the user works in.

	Users who can write POS Profile, verification admins (permlevel-1 write,
	who already manage every profile's settings) and Administrator are not
	restricted. Other permission types are left to the role permissions.
	"""
	from pos_next.integrations.otp import can_manage_verification

	user = user or frappe.session.user
	if ptype not in ("write", "submit", "cancel", "delete") or user == "Administrator":
		return True
	# //// Neoffice — and whoever runs every till (cash_entry.TILL_MANAGER_ROLES): the customer's own administrator, bound to no till, saves the settings of each
	if (
		frappe.has_permission("POS Profile", "write", user=user)
		or can_manage_verification(user)
		or is_pos_supervisor(user)
	):
		return True
	if not doc:
		return False
	if isinstance(doc, str):
		doc = frappe.get_doc("POS Settings", doc)
	# The in-memory doc may carry a new pos_profile (e.g. set_value moving the row
	# to the user's profile): the user must work in the stored profile too.
	profiles = {doc.get("pos_profile")}
	if not doc.is_new():
		profiles.add(frappe.db.get_value("POS Settings", doc.name, "pos_profile"))
	return all(
		profile and frappe.db.exists("POS Profile User", {"parent": profile, "user": user})
		for profile in profiles
	)


@frappe.whitelist()
def get_pos_settings(pos_profile: str | None = None) -> dict | None:
	"""
	Get POS Settings for a specific POS Profile.

	Also injects the current global Stock Settings value to show the actual
	source of truth, preventing confusion when the checkbox appears enabled
	but the global setting was changed elsewhere.
	"""
	ensure_desk_user()
	if not pos_profile:
		return None

	ensure_pos_user(pos_profile)

	from pos_next.api.constants import merge_pos_settings

	row = frappe.db.get_value("POS Settings", {"pos_profile": pos_profile}, "*", as_dict=True)

	# If no settings exist, create default settings
	if not row:
		row = create_default_settings(pos_profile)

	# Runtime flags (magento_loyalty_available) are not columns
	settings = merge_pos_settings(row)

	# Inject the current global Stock Settings value for transparency
	# This helps UI reflect the actual state even if multiple POS Settings exist
	settings["_global_allow_negative_stock"] = cint(
		frappe.db.get_single_value("Stock Settings", "allow_negative_stock") or 0
	)
	# //// Neoffice — the till sells below zero as the site allows it (see _site_allows_negative_stock).
	settings["allow_negative_stock"] = settings["_global_allow_negative_stock"]

	# //// Neoffice — derived from the POS Profile, as bootstrap._get_pos_settings already does. The
	# //// till falls back to this endpoint when a shift is opened on its page (the bootstrap knew no
	# //// profile at load), and without these two keys its store kept its defaults: rounding off
	# //// (disable_rounded_total: 1), so a whole CHF session charged 26.91 instead of 26.90 and its
	# //// returns refunded 0.01 (neoffice-maintenance#1157). Remove if upstream returns them here.
	profile = frappe.get_cached_doc("POS Profile", pos_profile)
	settings["disable_rounded_total"] = cint(profile.disable_rounded_total)
	# //// Neoffice — the till's « Block a sale beyond the stock » (its POS Profile's box), which its stock
	# //// guard reads where the site allows negative stock (NeoResto lot 1, task 13, ruling 82); no value:
	# //// blocks.
	block_sale = profile.get("posa_block_sale_beyond_available_qty")
	settings["posa_block_sale_beyond_available_qty"] = 1 if block_sale is None else cint(block_sale)
	settings["allow_write_off_change"] = (
		1 if (profile.write_off_account and flt(profile.write_off_limit) > 0) else 0
	)

	from pos_next.integrations.registry import extend_bootstrap_settings

	extend_bootstrap_settings(settings, pos_profile)

	return settings


# //// Neoffice — added function: whether the sales tax template a new till starts from holds its taxes in the price
# //// (create_default_settings).
def template_holds_its_taxes(pos_profile):
	"""1 when every row of the till's sales tax template that can be held in the price (all but « Actual », the rows
	apply_tax_inclusive leaves alone) is held in it; 0 otherwise. A till with no template of its own has the company's
	default one on its sales (ERPNext's set_taxes): that one is read. No template at all: 0."""
	profile = (
		frappe.db.get_value("POS Profile", pos_profile, ["company", "taxes_and_charges"], as_dict=True) or {}
	)
	company, template = profile.get("company"), profile.get("taxes_and_charges")
	if not template and company:
		template = frappe.db.get_value(
			"Sales Taxes and Charges Template", {"company": company, "is_default": 1, "disabled": 0}, "name"
		)
	if not template:
		return 0
	held = frappe.get_all(
		"Sales Taxes and Charges",
		filters={
			"parenttype": "Sales Taxes and Charges Template",
			"parent": template,
			"charge_type": ["!=", "Actual"],
		},
		pluck="included_in_print_rate",
	)
	return 1 if held and all(cint(row) for row in held) else 0


def create_default_settings(pos_profile):
	"""Create default POS Settings for a POS Profile"""
	doc = frappe.new_doc("POS Settings")
	doc.pos_profile = pos_profile
	doc.enabled = 1
	# //// Neoffice — a new till's « Tax Inclusive » says what its sales tax template says. Upstream left the default (0), and
	# //// sales_invoice_hooks.apply_tax_inclusive then turned every row of a template whose rates are held in the price into a
	# //// row added on top: a shop's second till, opened for the first time, charged its customers the VAT a second time over
	# //// the shelf price (neoffice-maintenance#3794). Changed afterwards on the settings page, it stays what was chosen.
	doc.tax_inclusive = template_holds_its_taxes(pos_profile)
	# //// Neoffice — the default row a till gets the first time it is opened (get_pos_settings) holds the defaults,
	# //// chosen by nobody: the server writes it, whoever opens the till. Inserted as the user, it failed for a cashier
	# //// (no create right on POS Settings) and, once validate() kept the settings to the till managers, for a Sales
	# //// Manager as well. Saving settings stays the till managers' (validate) (#1967).
	doc.insert(ignore_permissions=True)

	return doc.as_dict()


# //// Neoffice — no longer a web endpoint (NeoResto lot 1, task 13, fix round 1): the till's settings screen
# //// saves through pos_next.till_settings.api.save_till_settings, which checks each setting against the list
# //// (shown at this till, the user's to change, within what the screen offers). Upstream's dialog was the
# //// only caller of this door, which wrote any field of POS Settings, the office's included, with none of
# //// those checks. Kept for in-process callers (tests).
def update_pos_settings(pos_profile: str, settings: str | dict) -> dict:
	"""Update POS Settings for a POS Profile.

	Needs write on the row, and (unless the user is a supervisor or manages
	verification) to be a user of that POS Profile. Fields above permlevel 0
	(Customer Verification) are reset by ``Document.save`` for users without
	write at that level.
	"""
	ensure_desk_user()
	import json

	from frappe import _

	# //// Neoffice — a till's settings are its managers' (product owner, 30.10.2026): upstream let any user assigned to
	# //// the till, a cashier included, save them. Lot 0's till managers (cash_entry.TILL_MANAGER_ROLES) only; a
	# //// cashier, a portal account and a visitor get PermissionError before anything is read (#1967).
	from pos_next.api.cash_entry import require_till_manager

	require_till_manager()
	from pos_next.integrations.otp import can_manage_verification

	if isinstance(settings, str):
		settings = json.loads(settings)
	if not isinstance(settings, dict):
		frappe.throw(_("Invalid settings"))
	# Identity and audit fields are never taken from the client.
	settings = {k: v for k, v in settings.items() if k not in _PROTECTED_KEYS}
	if not pos_profile:
		frappe.throw(_("POS Profile is required."), frappe.PermissionError)
	# //// Neoffice — the tick that makes a till a restaurant till, and the restaurant it works for, are ticked and chosen
	# //// on the desk's POS Settings form and nowhere else (product owner, 30.10.2026; NeoResto lot 1, task 4). The till
	# //// reads its settings as they EFFECTIVELY are (pos_next.restaurant.mode: where the site does not run NeoResto a
	# //// ticked till reads as a counter till) and sends them back whole when one setting changes: writing the tick back
	# //// would switch it off at the first unrelated save. Upstream never had such a tick.
	from pos_next.restaurant.mode import DESK_ONLY_FIELDS

	settings = {key: value for key, value in settings.items() if key not in DESK_ONLY_FIELDS}

	# Only supervisors or users with POS Settings write permission may update settings
	if not is_pos_supervisor() and not frappe.has_permission("POS Settings", "write"):
		frappe.throw(_("You don't have permission to update POS Settings"), frappe.PermissionError)

	if not is_pos_supervisor() and not can_manage_verification():
		is_profile_user = frappe.db.exists(
			"POS Profile User", {"parent": pos_profile, "user": frappe.session.user}
		)
		if not is_profile_user:
			frappe.throw(_("You don't have permission to update this POS Profile"), frappe.PermissionError)

	# Check if settings exist
	existing = frappe.db.exists("POS Settings", {"pos_profile": pos_profile})

	if existing:
		doc = frappe.get_doc("POS Settings", existing)
		if not doc.has_permission("write"):
			frappe.throw(_("You don't have permission to update these POS Settings"), frappe.PermissionError)
		doc.update(settings)
		# A payload cannot move the row to another profile.
		doc.pos_profile = pos_profile
		doc.save()
	else:
		doc = frappe.new_doc("POS Settings")
		doc.update(settings)
		doc.pos_profile = pos_profile
		doc.insert()

	# //// Neoffice — the answer is the settings as the till reads them, through the same seam as the reads (the effective
	# //// restaurant mode, whether the site runs NeoResto, what the user may manage): the dialog merges it back into its
	# //// own state, and must never be handed the stored tick, which is the desk's (NeoResto lot 1, task 4).
	from pos_next.integrations.registry import extend_bootstrap_settings

	answer = doc.as_dict()
	extend_bootstrap_settings(answer, pos_profile)
	return answer

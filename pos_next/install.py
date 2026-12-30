"""
Installation and Migration hooks for POS Next

This module relies on Frappe's fixture system for:
- Custom fields (custom_field.json)
- Roles (role.json)
- Custom DocPerm (custom_docperm.json)  [//// Neoffice — no longer: see grant_cashier_permissions()]
- Print formats (print_format.json)

The fixtures are defined in hooks.py and synced automatically during install/migrate.
This module handles post-fixture tasks like setting defaults and clearing cache.
"""

import json  # //// Neoffice — grant_cashier_permissions() reads setup/custom_docperm.json
import logging

import frappe

# //// Neoffice — imported for the v15 / v16 split: _has_native_coupon_code_field() decides whether
# //// this app must create the Sales Invoice `coupon_code` Custom Field itself. It cannot ship in
# //// the fixture JSON — Frappe's import_doc reads the whole file and ignores the hooks.py
# //// filters, so a v16 site aborted the migration (3571c411, 2026-02-18).
# //// remove coupon_code from JSON, create programmatically for v15 — 3571c41
from pos_next.hooks import _has_native_coupon_code_field

# //// Neoffice — the field of an offered row (« Offert », NeoResto lot 1, task 24), made at install and at each migrate.
from pos_next.offered import ensure_offered_field

# Configure logger
logger = logging.getLogger(__name__)


# //// Neoffice — upstream's preserve_standard_permissions, keep_standard_permissions and unlock_fixture_role_profiles (develop 74d22c81) are not here: they stand guard over its Custom DocPerm
# //// and Role Profile fixtures, which we do not ship (hooks.py, `fixtures`). grant_cashier_permissions below copies the standard permissions first, then writes the till's own rows.


def after_install():
	"""Hook that runs after app installation"""
	try:
		log_message("POS Next: Running post-install setup", level="info")

		# //// Neoffice — the Sales Invoice `coupon_code` Custom Field is created here instead of being
		# //// shipped in the fixture JSON: ERPNext v16 has the field natively and a fixture of the same
		# //// name collides on install. Drop this call once the fleet is on v16
		# //// (3571c411, 2026-02-18 "fix(fixtures): remove coupon_code from JSON, create
		# //// programmatically for v15").
		# Ensure coupon_code custom field exists on v15 (native on v16+)
		ensure_coupon_code_field()

		# //// Neoffice — the field that flags an offered row (« Offert », NeoResto lot 1, task 24).
		ensure_offered_field()

		# Setup default print format for POS Profiles
		setup_default_print_format()

		# //// Neoffice — the cashier's permissions, formerly a fixture (see grant_cashier_permissions).
		grant_cashier_permissions()

		# //// Neoffice — the restaurant's roles and rules (NeoResto lot 1, task 3): see grant_restaurant_rights.
		grant_restaurant_rights()

		# Clear cache to ensure changes take effect
		frappe.clear_cache()
		frappe.db.commit()

		log_message("POS Next: Installation completed successfully", level="success")
	except Exception as e:
		frappe.db.rollback()
		frappe.log_error(title="POS Next Installation Error", message=frappe.get_traceback())
		log_message(f"POS Next: Installation error - {e!s}", level="error")
		raise


def after_migrate():
	"""Hook that runs after bench migrate"""
	try:
		# Reclaim POS Settings if ERPNext re-imported its Single on top of ours.
		# Must run in after_migrate (not as a one-shot patch) because ERPNext's
		# doctype sync runs after pos_next's and would overwrite anything we did
		# during pre/post-model-sync.
		reclaim_pos_settings_doctype(quiet=True)

		# //// Neoffice — v15 has no native Sales Invoice `coupon_code`, so this app creates it as a
		# //// Custom Field there; it cannot ship in the fixture JSON (see the import above, 3571c411,
		# //// 2026-02-18). after_migrate puts it back if a migrate dropped it.
		# Ensure coupon_code custom field exists on v15 (native on v16+)
		ensure_coupon_code_field(quiet=True)

		# //// Neoffice — the field that flags an offered row, put back if a migrate dropped it (task 24).
		ensure_offered_field()

		# Setup default print format
		setup_default_print_format(quiet=True)

		# //// Neoffice — the cashier's permissions, formerly a fixture (see grant_cashier_permissions).
		grant_cashier_permissions()

		# //// Neoffice — the restaurant's roles and rules (NeoResto lot 1, task 3): see grant_restaurant_rights.
		grant_restaurant_rights()

		# //// Neoffice — NeoResto's page and menu entry (NeoResto lot 1, task 6): see make_neoresto_menu_entry, which never
		# //// fails the migrate. Not at install: a new restaurant client's provisioning calls neoresto.setup itself.
		make_neoresto_menu_entry()

		# Clear cache
		frappe.clear_cache()
		frappe.db.commit()

		log_message("POS Next: Migration completed successfully", level="success")
	except Exception as e:
		frappe.db.rollback()
		frappe.log_error(title="POS Next Migration Error", message=frappe.get_traceback())
		log_message(f"POS Next: Migration error - {e!s}", level="error")
		raise


# //// Neoffice — added (no upstream equivalent, 3571c411): the coupon_code Custom Field ERPNext v15
# //// lacks on Sales Invoice, made here rather than in the fixtures, which v16 would refuse.
def ensure_coupon_code_field(quiet=False):
	"""Create coupon_code Custom Field on Sales Invoice for ERPNext v15 (not needed on v16+)."""
	if _has_native_coupon_code_field():
		if not quiet:
			log_message(
				"ERPNext has native coupon_code on Sales Invoice, skipping custom field", level="info"
			)
		# //// Neoffice — the field of ERPNext 16 is copied to the return of a sale and to the invoice of an order; the one made
		# //// below for 15 never was. A gift card already spent by its order would be spent again by the invoice.
		if not frappe.get_meta("Sales Invoice").get_field("coupon_code").no_copy:
			from frappe.custom.doctype.property_setter.property_setter import make_property_setter

			make_property_setter(
				"Sales Invoice", "coupon_code", "no_copy", 1, "Check", validate_fields_for_doctype=False
			)
		return

	# //// Neoffice — ours: the field is made once, on ERPNext 15 only
	if frappe.db.exists("Custom Field", "Sales Invoice-coupon_code"):
		if not quiet:
			log_message("Custom Field Sales Invoice-coupon_code already exists", level="info")
		return

	if not quiet:
		log_message("Creating coupon_code Custom Field on Sales Invoice (ERPNext v15)", level="info")

	from frappe.custom.doctype.custom_field.custom_field import create_custom_fields

	create_custom_fields(
		{
			"Sales Invoice": [
				{
					"fieldname": "coupon_code",
					"fieldtype": "Link",
					"label": "Coupon Code",
					"options": "Coupon Code",
					"insert_after": "additional_discount_percentage",
					"no_copy": 1,
					"print_hide": 1,
					"description": "Coupon Code used for this invoice",
				}
			]
		}
	)


# //// rebrand: rename POS Next to Neopos — 771950b
def setup_default_print_format(quiet=False):
	"""
	Set Neopos Receipt as default print format for POS Profiles if not already set.

	Args:
		quiet (bool): If True, suppress detailed logs
	"""
	try:
		# Check if the print format exists
		# //// Neoffice — the receipt print format is "Neopos Receipt": the fork is sold as Neopos, not
		# //// POS Next, and a Print Format's name IS its ID, so the string had to change here, in the
		# //// log message and in the value written onto every POS Profile below. Installs that already
		# //// carry the old document are renamed by patches/v2_0_0/rebrand_to_neopos.py
		# //// (771950bd, 2026-04-02 "rebrand: rename POS Next to Neopos").
		if not frappe.db.exists("Print Format", "Neopos Receipt"):
			if not quiet:
				log_message("Neopos Receipt print format not found, skipping default setup", level="warning")
			return

		# Get all POS Profiles without a print format
		pos_profiles = frappe.get_all(
			"POS Profile", filters={"print_format": ["in", ["", None]]}, fields=["name"]
		)

		if pos_profiles:
			updated_count = 0
			for profile in pos_profiles:
				try:
					frappe.db.set_value(
						"POS Profile",
						profile.name,
						"print_format",
						# //// Neoffice — the "Neopos Receipt" rebrand; see the marker above (771950bd, 2026-04-02).
						"Neopos Receipt",
						update_modified=False,
					)
					if not quiet:
						log_message(f"Set default print format for: {profile.name}", level="info", indent=1)
					updated_count += 1
				except Exception as e:
					log_message(f"Error updating POS Profile {profile.name}: {e!s}", level="error", indent=1)

			if updated_count > 0 and not quiet:
				log_message(
					f"Updated {updated_count} POS Profile(s) with default print format", level="success"
				)

	except Exception as e:
		log_message(f"Error setting up default print format: {e!s}", level="error")
		frappe.log_error(title="Default Print Format Setup Error", message=frappe.get_traceback())


# //// Neoffice — added function (no upstream equivalent). Upstream ships these rules as a Custom
# //// DocPerm fixture, and Frappe imports every file of fixtures/ at each migrate whatever hooks.py
# //// filters: the file's 58 rules — 48 of them copies of other roles' standard rules, taken on
# //// the author's site — landed next to a site's own rules as duplicates (which make
# //// add_permission() refuse the doctype), and on a doctype the site had never customized they
# //// froze its permissions on that snapshot. The file now lives in setup/ and only its POSNext
# //// Cashier rules are granted, the way add_permission() does: the doctype's standard rules are
# //// copied first when it has no custom rule yet. Idempotent: a rule already there is left as is.
CASHIER_ROLE = "POSNext Cashier"
# //// Neoffice — the till manager's rules are granted too (maintenance#2078): the file's Sales Invoice row of the manager
# //// is where cancelling and amending a sale went when the cashier lost them (maintenance#852), and a manager who holds
# //// only his own role read no invoice at all. A rule the site already has for the role is left as is, as for the cashier.
MANAGER_ROLE = "POSNext Manager"
GRANTED_ROLES = (CASHIER_ROLE, MANAGER_ROLE)


# //// Neoffice — added (no upstream equivalent): see the marker above CASHIER_ROLE.
def grant_cashier_permissions():
	"""Give the till's roles (POSNext Cashier, POSNext Manager) their rules from setup/custom_docperm.json."""
	from frappe.permissions import rights, setup_custom_perms
	from frappe.utils import cint

	# //// Neoffice — was the cashier's rules only, and nothing at all without the cashier role (maintenance#2078)
	roles = [role for role in GRANTED_ROLES if frappe.db.exists("Role", role)]
	if not roles:
		return
	with open(frappe.get_app_path("pos_next", "setup", "custom_docperm.json")) as f:
		# //// Neoffice — the rules of every granted role, the till manager's too (maintenance#2078)
		rules = [rule for rule in json.load(f) if rule.get("role") in roles]
	for rule in rules:
		# //// Neoffice — each rule is granted to its own role, looked for by that role (maintenance#2078)
		doctype, permlevel, role = rule["parent"], cint(rule.get("permlevel")), rule["role"]
		if not frappe.db.exists("DocType", doctype) or frappe.db.exists(
			"Custom DocPerm", {"parent": doctype, "role": role, "permlevel": permlevel}
		):
			continue
		try:
			setup_custom_perms(doctype)
			frappe.get_doc(
				{
					"doctype": "Custom DocPerm",
					"parent": doctype,
					"parenttype": "DocType",
					"parentfield": "permissions",
					# //// Neoffice — the rule's own role, the cashier's or the till manager's (maintenance#2078)
					"role": role,
					"permlevel": permlevel,
					"if_owner": cint(rule.get("if_owner")),
					**{right: cint(rule.get(right)) for right in rights},
				}
			).insert(ignore_permissions=True)
		except Exception:
			frappe.log_error(f"POS Next: cashier permission on {doctype}", frappe.get_traceback())


# //// Neoffice — added function (no upstream equivalent). Restaurant management is its managers' (NeoResto lot 1,
# //// task 3; maintenance#1967): the two roles of the restaurant (`Restaurant Manager`, `Restaurant Kitchen` with no
# //// desk access), and the rules its doctypes' JSON gives them carried over to a site that customized those doctypes.
# //// At every migrate and install, since a fresh site's doctype sync makes the roles with desk access.
def grant_restaurant_rights():
	"""Make the restaurant's roles and give them their rules (pos_next.restaurant.permissions)."""
	from pos_next.restaurant.permissions import (
		ensure_restaurant_roles,
		grant_restaurant_permissions,
		# //// Neoffice — the articles and their prices (asked on 30.12.2026)
		open_the_articles_to_the_manager,
		open_the_orders_to_the_manager,
	)

	ensure_restaurant_roles()
	grant_restaurant_permissions()
	# //// Neoffice — the manager of a restaurant orders from its suppliers, where the site runs one (22.12.2026)
	open_the_orders_to_the_manager()
	# //// Neoffice — and makes its articles, with their prices (asked on 30.12.2026)
	open_the_articles_to_the_manager()


# //// Neoffice — added function (no upstream equivalent). NeoResto's page and menu entry (NeoResto lot 1, task 6,
# //// pos_next.restaurant.neoresto.setup) are made at every migrate where the site runs NeoResto and has the theme, and a
# //// menu entry is never a reason to fail a migrate: whatever a migrate seeds must not raise, since an exception in this
# //// hook rolls the whole migrate back and exits it non-zero, and a fleet update stops on it. setup() itself stays loud (the
# //// provisioning of a restaurant client runs it with `bench execute` and wants to see a failure), so the guard is here, at
# //// its call: a savepoint, so that what a failed setup() half made (the page without its entry) is undone and never
# //// committed, and the next migrate makes both ("made once" repairs it), and an Error Log row that says why.
def make_neoresto_menu_entry():
	"""Make NeoResto's page and menu entry where the site runs it, and never fail the migrate for it."""
	save_point = "neoresto_menu_entry"
	frappe.db.savepoint(save_point)
	try:
		# //// Neoffice — the module is `neoresto` since NeoRestau became NeoResto (02.11.2026)
		from pos_next.restaurant import neoresto

		neoresto.setup()
	except Exception:
		# Undone before the Error Log row is written: a row written first would go with the rest
		frappe.db.rollback(save_point=save_point)
		# //// Neoffice — the Error Log title and the message follow the product's new name (02.11.2026)
		frappe.log_error("POS Next: NeoResto menu entry", frappe.get_traceback())
		log_message("POS Next: NeoResto menu entry not made, see the Error Log", level="warning")


def log_message(message, level="info", indent=0):
	"""
	Standardized logging function with consistent formatting.

	Args:
		message (str): The message to log
		level (str): Log level - info, success, warning, error
		indent (int): Indentation level (0, 1, 2, etc.)
	"""
	indent_str = "  " * indent

	prefixes = {
		"info": "[INFO]",
		"success": "[SUCCESS]",
		"warning": "[WARNING]",
		"error": "[ERROR]",
	}

	prefix = prefixes.get(level, "[INFO]")
	formatted_message = f"{indent_str}{prefix} {message}"

	# Print to console
	print(formatted_message)

	# Also log to frappe logger
	if level == "error":
		logger.error(message)
	elif level == "warning":
		logger.warning(message)
	else:
		logger.info(message)


def reclaim_pos_settings_doctype(quiet=False):
	"""Reclaim the `POS Settings` DocType from ERPNext.

	ERPNext ships a Single `POS Settings` (module Accounts) with only
	`invoice_fields` and `pos_search_fields`. POS Next ships its own
	non-Single `POS Settings` (module POS Next) with per-profile config
	and a `barcode_rules` child table. Because ERPNext is in our
	`required_apps` its doctype sync runs after ours during `bench
	migrate`, so its JSON wins on disk unless we re-install our version
	after both apps have finished syncing.

	Runs from `after_migrate`. Idempotent: if the live doctype already
	belongs to POS Next (module == 'POS Next' and not Single), exits
	without touching anything.
	"""
	if not frappe.db.exists("DocType", "POS Settings"):
		if not quiet:
			log_message("POS Settings DocType missing, skipping reclaim", level="warning")
		return

	row = frappe.db.get_value("DocType", "POS Settings", ["module", "issingle"], as_dict=True)
	if row and row.module == "POS Next" and not row.issingle:
		if not quiet:
			log_message("POS Settings already owned by POS Next, nothing to reclaim", level="info")
		return

	if not quiet:
		log_message(
			f"Reclaiming POS Settings DocType (was module={row.module if row else '?'}, "
			f"issingle={row.issingle if row else '?'})",
			level="warning",
		)

	try:
		# Commit any open transaction first — DROP TABLE is DDL and would
		# otherwise trigger ImplicitCommitError under Frappe's safety check.
		frappe.db.commit()
		frappe.db.sql("DROP TABLE IF EXISTS `tabPOS Settings`")
		frappe.db.commit()
		frappe.db.sql("DELETE FROM `tabSingles` WHERE doctype = 'POS Settings'")
		frappe.db.sql("DELETE FROM `tabDocField` WHERE parent = 'POS Settings'")
		frappe.db.sql("DELETE FROM `tabDocPerm` WHERE parent = 'POS Settings'")
		frappe.db.sql("DELETE FROM `tabDocType` WHERE name = 'POS Settings'")
		frappe.db.commit()
		log_message("Dropped legacy POS Settings meta + table", level="info", indent=1)
	except Exception:
		frappe.log_error(
			title="POS Settings Reclaim Error",
			message="Failed to drop legacy POS Settings\n\n" + frappe.get_traceback(),
		)
		raise

	try:
		frappe.reload_doc("pos_next", "doctype", "pos_settings", force=True)
		frappe.reload_doc("pos_next", "doctype", "pos_barcode_rules", force=True)
		frappe.reload_doc("pos_next", "doctype", "pos_allowed_locale", force=True)
		frappe.db.commit()
	except Exception:
		frappe.log_error(
			title="POS Settings Reclaim Error",
			message="Failed to reload pos_next doctypes\n\n" + frappe.get_traceback(),
		)
		raise

	after = frappe.db.get_value("DocType", "POS Settings", ["module", "issingle"], as_dict=True)
	if not after or after.module != "POS Next" or after.issingle:
		frappe.log_error(
			title="POS Settings Reclaim Error",
			message=(
				f"Reclaim ran but doctype still wrong: {after}. "
				"ERPNext may be re-importing POS Settings later in the migration."
			),
		)
		log_message(f"Reclaim verification FAILED — doctype is now {after}", level="error")
		return

	if not quiet:
		log_message(
			f"POS Settings reclaimed (module={after.module}, issingle={after.issingle})",
			level="success",
		)

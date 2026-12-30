# //// Neoffice — added file (no upstream equivalent). Who may manage a restaurant (NeoResto lot 1, task 3;
# //// maintenance#1967). Lot 0 made every till endpoint check WHO calls it: a portal account reaches nothing, a
# //// cashier works at a till of his. What he may DO there was still open: the floor plan and its tables, the
# //// preparation stations and workflows, the option groups, the cards, their prices, items, badges and design were
# //// every cashier's to change. They are the restaurant managers' now, checked here, on the server, whatever the
# //// till shows.
"""The rights of a restaurant: one rule for every endpoint, its two roles, and the rules of its doctypes.

A caller may do something to a restaurant when he is a desk account (a portal account never is, whatever roles it was
given) and his roles grant the right on the doctype concerned, as the doctype's permission rules say. An endpoint
then saves as that user, so that Frappe checks the same rules once more on the document itself.

Who holds which right is written in the doctypes' JSON: the restaurant's managers (`Restaurant Manager`, the
customer's `Admin`, the till manager `POSNext Manager`) read, write, create and delete everything; a cashier
(`POSNext Cashier`) reads it all, takes reservations, records tips and sets the status of a table; the kitchen
(`Restaurant Kitchen`) reads the preparation stations and workflows. That role has no desk access: an account that
holds it alone is a portal account, which every endpoint refuses. A kitchen's or a runner's tablet has an account of its
own, paired by a QR code shown at the till: a portal account with no role, which the kitchen's and the runner's
endpoints accept by its binding to one restaurant and one screen, and nothing else (pos_next.restaurant.devices).

The item sheet (description, image, colour) and the till's price list are the ERP's Item and Item Price: whoever
edits them from the till needs the ERP's own rights on them, which the restaurant's manager is given (MANAGER_ARTICLES). The badges and spice level of a dish, and its price and
availability on a card, are the restaurant's (`manage_cards`).
"""

import frappe
from frappe import _

# The roles that manage a restaurant: its own manager (who runs the dining room), the customer's administrator, and
# System Manager. A restaurant screen is never gated on System Manager alone: on the fleet only Administrator holds it.
MANAGER_ROLES = ("Restaurant Manager", "Admin", "System Manager")
MANAGER_ROLE = "Restaurant Manager"
KITCHEN_ROLE = "Restaurant Kitchen"
# The till manager role upstream ships (cash_entry.TILL_MANAGER_ROLES) manages the restaurant as well
TILL_MANAGER_ROLE = "POSNext Manager"
# The desk access of the roles this app defines: a kitchen device account has no business on the desk
ROLES = {MANAGER_ROLE: 1, KITCHEN_ROLE: 0}

# The doctypes of a restaurant's set-up and service, whose rules this app ships in their JSON
DOCTYPES = (
	"Restaurant",
	"Restaurant Area",
	"Restaurant Table",
	"Preparation Station",
	"Preparation Workflow",
	"Restaurant Card",
	"Restaurant Menu",
	"Restaurant Recipe",
	"Product Option Group",
	"Menu Badge",
	"Menu Design Template",
	"Restaurant Reservation",
	"Restaurant Tip",
)
# The roles whose rules grant_restaurant_permissions() carries over to a site that customized those doctypes
CASHIER_ROLE = "POSNext Cashier"
ADMIN_ROLE = "Admin"
GRANTED_ROLES = (*MANAGER_ROLES, TILL_MANAGER_ROLE, KITCHEN_ROLE, CASHIER_ROLE)

# What whoever runs a restaurant needs of the ERP to order from its suppliers (the product owner's decision of 22.12.2026): he reads the
# suppliers and writes none of them (their bank accounts are there), names a packaging, and makes orders; he reads every order and changes,
# submits, cancels or deletes his own. The articles and their prices: MANAGER_ARTICLES.
# Given only where the site runs NeoResto: the role comes with the till manager's level, in every shop. In a shop without a restaurant the
# theme gives the till manager's own role the orders of the salon's manager (24.12.2026, neoffice_theme access_model), and none of it here.
MANAGER_ORDERS = {
	"Supplier": ({"read": 1, "select": 1},),
	# An order shows where it is delivered: the ERP reads the company's address under his rights at every save, and refuses the order without
	"Address": ({"read": 1, "select": 1},),
	"UOM": ({"read": 1, "select": 1, "create": 1},),
	"Purchase Order": (
		{"read": 1, "select": 1, "create": 1, "print": 1, "email": 1},
		{"if_owner": 1, "read": 1, "write": 1, "submit": 1, "cancel": 1, "delete": 1, "amend": 1},
	),
}

# What he needs to make an article and to say what it costs (the product owner's request of 30.12.2026: « il peut pas créer un article »). He makes and
# changes the articles and their prices, and deletes neither; the item group and the price list are chosen, not written. Until then the prices
# stayed with whoever had them (22.12.2026): the till offered him « Create item » and the save was refused, for an article is made with its price.
MANAGER_ARTICLES = {
	"Item": ({"read": 1, "select": 1, "write": 1, "create": 1},),
	"Item Price": ({"read": 1, "select": 1, "write": 1, "create": 1},),
	"Item Group": ({"read": 1, "select": 1},),
	"Price List": ({"read": 1, "select": 1},),
}

# What the till is told the user may do, and the right on a doctype that decides it. The floor plan is the rooms':
# a cashier may write a table (its status), never a room. The item sheet and the price list are the ERP's.
RIGHTS = {
	"manage_floor": ("Restaurant Area", "write"),
	# The service's, not the layout's: a cashier writes a table's status. It is the right of `update_table_status`,
	# `mark_table_available` and `free_cleaning_tables`, and what the floor plan's menu shows its table items by
	"set_table_status": ("Restaurant Table", "write"),
	"manage_cards": ("Restaurant Card", "write"),
	# //// Neoffice — the menus (formulas) are edited at the till by whoever may write them (13.12.2026)
	"manage_menus": ("Restaurant Menu", "write"),
	# //// Neoffice — ordering from the card and from a recipe writes the shopping list (22.12.2026)
	"manage_shopping": ("Restaurant Shopping List", "write"),
	"manage_options": ("Product Option Group", "write"),
	"manage_workflows": ("Preparation Workflow", "write"),
	"manage_settings": ("Restaurant", "write"),
	"view_tips": ("Restaurant Tip", "read"),
	"edit_items": ("Item", "write"),
	"edit_prices": ("Item Price", "write"),
	"create_items": ("Item", "create"),
}


def require(doctype: str, ptype: str = "write", name: str | None = None) -> None:
	"""Refuse (frappe.PermissionError, a 403 over HTTP) whoever may not `ptype` the doctype, or the record named.

	A visitor and a portal account are refused before anything is looked up (cash_entry.require_system_user). Then
	the doctype's own rules decide, for the doctype and, when a record is named and exists, for that record. A name
	that does not exist is left to the endpoint, which reports it as it always did.
	"""
	from pos_next.api.cash_entry import require_system_user

	require_system_user()
	# A record is named by its name: anything else (a dict from a JSON body, which frappe.get_doc would read as
	# filters) would skip the record's own check below
	if name is not None and not isinstance(name, str):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	frappe.has_permission(doctype, ptype, throw=True)
	if name and frappe.db.exists(doctype, name):
		frappe.has_permission(doctype, ptype, doc=name, throw=True)


def require_floor_access(restaurant: str | None) -> None:
	"""Refuse whoever the floor of a restaurant is not shown to: the one rule of the floor, asked by the read of it (`get_tables`)
	and by the QR button of a table (`create_table_token`), so that whoever sees the floor may press QR for a table of it, no
	wider and no narrower (Ruling 80).

	`restaurant` is the one whose floor is asked: the one named, else the till's own (the restaurant of the till the press names).
	The floor is shown to a desk account (a visitor and a portal account never are, whatever roles they were given) that may
	read a `Restaurant`, as the doctype's rules say: the cashier, the managers (a kitchen tablet runs on a desk account that holds
	a till role, so it reads it), not a desk account whose roles have nothing to do with a restaurant. And it may read THAT
	restaurant: the per-restaurant User Permissions cut in, so that a user kept to restaurant B who names a till of restaurant A
	reads neither A's floor nor A's live code. It is the rule of the other reads of a restaurant's records (`require_restaurant`:
	the preparation stations, the tips, the settings, the workflows), plus the doctype-level right when no restaurant is named
	(a till that is none's).

	Nothing more is asked: not an assignment to the till (the kitchen screen's account and the managers read the floor without
	being users of the POS Profile), not a right on the table, not the right to make a token. A tighter rule for the floor is one
	change, here, for both.
	"""
	require("Restaurant", "read", restaurant or None)


def require_right(right: str) -> None:
	"""Refuse whoever may not do what the till's `right` (a key of RIGHTS) stands for."""
	doctype, ptype = RIGHTS[right]
	require(doctype, ptype)


def require_restaurant(restaurant: str | None) -> None:
	"""Refuse whoever may not read the restaurant whose records an endpoint answers (none named: nothing to check).

	It is where per-restaurant user permissions apply: a user restricted to one restaurant reads no other's.
	"""
	if restaurant:
		require("Restaurant", "read", restaurant)


def require_not_kept_out(restaurant: str | None) -> None:
	"""Refuse a user a User Permission keeps from `restaurant`; nothing more is asked of anyone else.

	For the reads that need no right on a Restaurant (the kitchen's screens answer any desk account, whose
	roles may have nothing to do with one): `require_restaurant` would refuse those accounts as well.
	"""
	# //// Neoffice — maintenance#2296: these reads go through `frappe.get_all`, which reads no User
	# //// Permission, so a user kept to one restaurant named another and was answered.
	from frappe.permissions import get_user_permissions

	allowed = [row.doc for row in get_user_permissions(frappe.session.user).get("Restaurant") or []]
	if restaurant and allowed and restaurant not in allowed:
		frappe.throw(_("Not permitted"), frappe.PermissionError)


def can(right: str) -> bool:
	"""Whether the session user may do what the till's `right` stands for (the check `require_right` makes)."""
	from pos_next.api.cash_entry import is_desk_account

	doctype, ptype = RIGHTS[right]
	try:
		return is_desk_account() and bool(frappe.has_permission(doctype, ptype))
	except frappe.DoesNotExistError:
		# The code is updated and the site is not migrated yet: the doctype is not there to be managed
		frappe.clear_last_message()
		return False


def rights_of_the_user() -> dict[str, bool]:
	"""Every right of RIGHTS for the session user, and whether he may save the till's settings: what the till shows him.

	The till's own settings (its POS Settings, its warehouse) are its managers' (product owner, 30.10.2026): lot 0's
	till managers (cash_entry.TILL_MANAGER_ROLES), whatever the restaurant's rights.
	"""
	from pos_next.api.cash_entry import is_till_manager

	rights = {right: can(right) for right in RIGHTS}
	rights["manage_till_settings"] = is_till_manager()
	return rights


def ensure_restaurant_roles() -> None:
	"""Make the two roles of the restaurant, `Restaurant Manager` and `Restaurant Kitchen`, with their desk access.

	Idempotent. Frappe makes every role a doctype's rules name when it syncs the doctype, always with desk access: the
	kitchen's is turned off here, at each migrate, since the role is this app's to define (an account that needs the
	desk is given another role).
	"""
	for role, desk_access in ROLES.items():
		if not frappe.db.exists("Role", role):
			frappe.get_doc({"doctype": "Role", "role_name": role, "desk_access": desk_access}).insert(
				ignore_permissions=True
			)
			continue
		if frappe.db.get_value("Role", role, "desk_access") != desk_access:
			doc = frappe.get_doc("Role", role)
			doc.desk_access = desk_access
			doc.save(ignore_permissions=True)


def grant_restaurant_permissions() -> list[str]:
	"""Carry the rules the doctypes' JSON gives the restaurant's roles over to the doctypes a site customized.

	Frappe reads a doctype's rules from its JSON until the site customizes it (one Custom DocPerm row), and from then on
	from the custom rules alone: a rule this app adds to its JSON later never reaches that site. On the fleet every
	restaurant doctype is customized (the customer's administrator was given read on every doctype), so the rules of
	GRANTED_ROLES are carried over here, for a role that has no rule at all on that doctype, as the JSON writes it.

	A rule the site has for a role is the site's, whatever it grants: it is never changed, never widened (a customer
	may have narrowed it on purpose), never removed. One exception, the customer's administrator (`Admin`), who manages
	everything (NeoResto spec, § C). His read-only rule on these doctypes is our theme's, which gives him read on
	every doctype, not the customer's choice, so it is widened to the rights the JSON grants him (never narrowed). A
	doctype the site did not customize reads its JSON: nothing to do. Returns the doctypes given or widened a rule.
	"""
	from frappe.permissions import rights

	changed = set()
	for doctype in DOCTYPES:
		if not frappe.db.exists("DocType", doctype) or not frappe.db.exists(
			"Custom DocPerm", {"parent": doctype}
		):
			continue
		standard = frappe.get_all(
			"DocPerm",
			filters={
				"parent": doctype,
				"parenttype": "DocType",
				"permlevel": 0,
				"if_owner": 0,
				"role": ["in", GRANTED_ROLES],
			},
			fields=["role", *rights],
		)
		for rule in standard:
			granted = {right: 1 for right in rights if rule.get(right)}
			if not granted or not frappe.db.exists("Role", rule.role):
				continue
			try:
				if rule.role == ADMIN_ROLE:
					# The administrator's rule is widened where he has one, added where he has none
					if _widen(doctype, rule.role, granted):
						changed.add(doctype)
					if frappe.db.exists("Custom DocPerm", _level_zero(doctype, rule.role)):
						continue
				# Any other role that already has a rule, at any level, keeps it as it is
				elif frappe.db.exists("Custom DocPerm", {"parent": doctype, "role": rule.role}):
					continue
				frappe.get_doc(
					{
						"doctype": "Custom DocPerm",
						"parent": doctype,
						"parenttype": "DocType",
						"parentfield": "permissions",
						"role": rule.role,
						"permlevel": 0,
						"if_owner": 0,
						**granted,
					}
				).insert(ignore_permissions=True)
				changed.add(doctype)
			except Exception:
				frappe.log_error(f"POS Next: restaurant permission on {doctype}", frappe.get_traceback())
	for doctype in changed:
		frappe.clear_cache(doctype=doctype)
	return sorted(changed)


def open_the_orders_to_the_manager() -> list[str]:
	"""Give the restaurant's manager what he orders with (MANAGER_ORDERS) where the site runs NeoResto, and take it back where it no longer
	does. Called at every migrate and when a restaurant is switched on; answers the doctypes whose rules changed.

	As everywhere here, a rule the site wrote for this role is the site's: a doctype where the role already has one is left alone, and only
	rules that are still exactly ours are taken back.
	"""
	return _open_to_the_manager(MANAGER_ORDERS)


def open_the_articles_to_the_manager() -> list[str]:
	"""Give the restaurant's manager the articles and their prices (MANAGER_ARTICLES), by the same rules and at the same moments as the orders."""
	return _open_to_the_manager(MANAGER_ARTICLES)


def _open_to_the_manager(wanted: dict) -> list[str]:
	changed = []
	if not frappe.db.exists("Role", MANAGER_ROLE):
		return changed
	for doctype, rules in wanted.items():
		if not frappe.db.exists("DocType", doctype):
			continue
		# A migrate never fails on a rule, and never leaves half of a doctype's: undone together, said in the Error Log
		save_point = "restaurant_manager_rules"
		frappe.db.savepoint(save_point)
		try:
			if _give_or_take_back(doctype, rules):
				changed.append(doctype)
		except Exception:
			frappe.db.rollback(save_point=save_point)
			frappe.log_error(
				f"POS Next: rules of the restaurant's manager on {doctype}", frappe.get_traceback()
			)
	for doctype in changed:
		frappe.clear_cache(doctype=doctype)
	return changed


def _give_or_take_back(doctype: str, rules: tuple) -> bool:
	from frappe.permissions import setup_custom_perms

	from pos_next.restaurant.mode import neoresto_active

	held = _rules_of(doctype, MANAGER_ROLE)
	if not neoresto_active():
		if not held or sorted(map(_signature, held)) != sorted(map(_signature, rules)):
			return False
		for rule in held:
			frappe.delete_doc("Custom DocPerm", rule.name, ignore_permissions=True, force=True)
		return True
	if held:
		return False
	# A doctype that reads its JSON would read the custom rules alone from the first one on: they are copied first
	setup_custom_perms(doctype)
	for rule in rules:
		frappe.get_doc(
			{
				"doctype": "Custom DocPerm",
				"parent": doctype,
				"parenttype": "DocType",
				"parentfield": "permissions",
				"role": MANAGER_ROLE,
				"permlevel": 0,
				# Named in full: a new rule is born with rights nobody gave it
				**_every_right(rule),
			}
		).insert(ignore_permissions=True)
	return True


def _every_right(rule: dict) -> dict:
	from frappe.permissions import rights

	return {right: rule.get(right, 0) for right in (*rights, "if_owner")}


def _signature(rule) -> tuple:
	return tuple(sorted(right for right, given in _every_right(rule).items() if given))


def _rules_of(doctype: str, role: str) -> list:
	from frappe.permissions import rights

	return frappe.get_all(
		"Custom DocPerm",
		filters={"parent": doctype, "role": role},
		fields=["name", "permlevel", "if_owner", *rights],
	)


def _widen(doctype: str, role: str, granted: dict) -> bool:
	"""Give the role's existing rule (permlevel 0, not owner-only) the rights the JSON grants; True when widened.

	Only rights are added, none is taken away. A role without such a rule is left to the caller (it gets one added).
	"""
	custom = frappe.get_all(
		"Custom DocPerm", filters=_level_zero(doctype, role), pluck="name", order_by="creation asc", limit=1
	)
	if not custom:
		return False
	doc = frappe.get_doc("Custom DocPerm", custom[0])
	missing = [right for right in granted if not doc.get(right)]
	if not missing:
		return False
	for right in missing:
		doc.set(right, 1)
	doc.save(ignore_permissions=True)
	return True


def _level_zero(doctype: str, role: str) -> dict:
	"""The filters of a role's main rule on a doctype: permission level 0, not owner-only."""
	return {"parent": doctype, "role": role, "permlevel": 0, "if_owner": 0}

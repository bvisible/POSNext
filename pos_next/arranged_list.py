# //// Neoffice — added file (no upstream equivalent)
"""The till sells from the price list the business arranged, where it keeps one (a salon, 23.12.2026): its categories, as on the card of a restaurant,
not ERPNext's « Price List », which holds the prices.

Upstream shows the item groups of the POS Profile (or fifty leaf groups) in alphabetical order, on one level. A business that arranged its price
list finds at the till the categories it made, in its order, with their sub-categories and their colours.

POS Next names neither the app that keeps the list nor its trade: it asks the hook `pos_next_price_list(pos_profile)`, whose first answer that is not
None counts:

- `groups`: `[{item_group, label, color, unfiled, groups, items, children: [{item_group, label, color, groups}]}]`: a category, the item groups
  that stand right under its title, its sub-categories, and `items`, `{article: [its place, its minutes]}`;
- `position_field`: the field of the Item that holds its place in its category (None: by name).

None from every hook, or no hook: the till keeps the groups and the order it had. The app that keeps the list calls the hook `price_list_changed`
when it changes: `forget`.
"""

import re

import frappe

HOOK = "pos_next_price_list"
KEPT_FOR = 300
NONE = "none"
# « = » before the name of a group: this group alone, without the ones under it (the articles left on the services' root)
ALONE = "="
# What the till is told when the list changes (POS/src/stores/itemSearch.js)
CHANGED = "price_list_updated"
FIELD_NAME = re.compile(r"[a-z][a-z0-9_]{0,60}")


def _key(pos_profile):
	return f"pos_price_list:{pos_profile}"


def of_the_till(pos_profile):
	"""The price list this till sells from, None where it has none. Kept five minutes, like the till's groups."""
	if not pos_profile or not isinstance(pos_profile, str):
		return None
	paths = frappe.get_hooks(HOOK)
	if not paths:
		return None
	kept = frappe.cache().get_value(_key(pos_profile))
	if kept is not None:
		return None if kept == NONE else kept
	found = None
	for path in paths:
		try:
			found = frappe.get_attr(path)(pos_profile)
		except Exception:
			# The till sells without the list rather than not at all
			frappe.log_error("The price list of the till failed", f"{path}\n{frappe.get_traceback()}")
		if found is not None:
			break
	if found is not None and not found.get("groups"):
		found = None
	frappe.cache().set_value(_key(pos_profile), found or NONE, expires_in_sec=KEPT_FOR)
	return found


def group_alone(item_group):
	"""The one group a name with « = » before it means, None for a plain name."""
	return item_group[len(ALONE) :] if isinstance(item_group, str) and item_group.startswith(ALONE) else None


def _sections(found):
	"""The groups of the list, title after title: the ones right under a category, then its sub-categories."""
	return [
		groups
		for entry in found["groups"]
		for groups in (entry["groups"], *[child["groups"] for child in entry["children"]])
		if groups
	]


def categories(pos_profile, own_groups):
	"""The till's filter as the price list has it, in the shape of `items.get_item_groups`, None where the till has no list. `own_groups` is what the till
	would show without one: a group the list knows nothing of (a kitchen's, another shop's) follows the categories."""
	found = of_the_till(pos_profile)
	if not found:
		return None
	out = []
	for entry in found["groups"]:
		sections = [{"label": "", "color": entry.get("color") or "", "groups": entry["groups"]}]
		sections += [
			{"label": child["label"], "color": child.get("color") or "", "groups": child["groups"]}
			for child in entry["children"]
		]
		held = [group for section in sections for group in section["groups"]]
		out.append(
			{
				"item_group": ALONE + entry["item_group"] if entry.get("unfiled") else entry["item_group"],
				"label": entry["label"],
				"is_group": len(held) > 1,
				"child_groups": held,
				"sections": sections,
				"items": entry.get("items") or {},
			}
		)
	known = {group for groups in _sections(found) for group in groups}
	out += [row for row in own_groups if not known & {row["item_group"], *(row.get("child_groups") or [])}]
	return out


def order_by(pos_profile):
	"""How the till's catalogue follows the list: `(the ORDER BY without its last word, the values it takes)`, (None, []) where the till has no list.
	An article of a group the list does not know comes after every one it knows."""
	found = of_the_till(pos_profile)
	if not found:
		return None, []
	cases, values = [], []
	for rank, groups in enumerate(_sections(found)):
		cases.append(f"WHEN i.item_group IN ({', '.join(['%s'] * len(groups))}) THEN {rank}")
		values += groups
	sql = f"CASE {' '.join(cases)} ELSE {len(cases)} END"
	field = found.get("position_field")
	if isinstance(field, str) and FIELD_NAME.fullmatch(field) and frappe.get_meta("Item").has_field(field):
		sql += f", IFNULL(MIN(i.`{field}`), 0) = 0, MIN(i.`{field}`)"
	return sql, values


def _clear():
	cache = frappe.cache()
	for start in (
		"pos_price_list:",
		"pos_item_groups:",
		"item_group_descendants:",
		"pos_profile_allowed_item_groups:",
	):
		cache.delete_keys(start)


def forget():
	"""The list changed: the next till that asks reads it again, and the open ones are told (stores/itemSearch.js reads its categories again)."""
	_clear()
	# Once more when the change is in the database: a till that asked in between kept the list as it was
	frappe.db.after_commit.add(_clear)
	for profile in frappe.get_all("POS Profile", filters={"disabled": 0}, pluck="name"):
		frappe.publish_realtime(
			"pos_profile_updated",
			{"pos_profile": profile, "change_type": CHANGED, "timestamp": frappe.utils.now()},
			after_commit=True,
		)

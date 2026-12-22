# //// Neoffice — added file (no upstream equivalent). The menu as a card of dishes, and the recipe behind each dish (NeoResto, 22.12.2026).
"""A menu is read as a card: its services (starter, main, dessert), the dishes of each, and for each dish the recipe behind it and what
that recipe says it costs. The same screens write the recipe of a dish and put what a menu needs on the shopping list.

Three rules hold here, as everywhere in the recipes:
- the link runs both ways: a dish sold can get its recipe (written, or taken from the free library), and a recipe can become a dish
  sold, or be linked to a dish that exists. What the dish carries (allergens, diets, qualities, spice) and what the recipe carries are
  one list, shown on both sides; nothing is guessed, what a fiche of the library names is offered to the person, never applied;
- a figure is shown only when it is worked out: a cost needs every ingredient linked to an article that has a price paid;
- nothing is written without the right of the thing written (the menu's, the recipe's, the dish's, the shopping list's).
"""

import json
import math

import frappe
from frappe import _
from frappe.utils import cint, flt

from pos_next.restaurant import (
	cuisine_knowledge,
	menu_plan,
	permissions,
	recipe_library,
	recipe_shopping,
	recipes,
	spoken_list,
)

MENU = "Restaurant Menu"
COURSE = "Restaurant Menu Course"
BADGE = "Menu Badge"
BADGE_ROW = "Item Badge"
BADGE_CONTEXT = "Menu Badge"
INGREDIENT = "Restaurant Recipe Ingredient"
MOST_COVERS = 500
MOST_INGREDIENTS = 200
MOST_STEPS_LENGTH = 20000
SPICE_LEVELS = (0, 1, 2, 3)
VEGETARIAN_BADGES = ("Vegetarian", "Vegan")


def _object(value, what="recipe") -> dict:
	"""What a screen sent as a JSON text or an object, and nothing else."""
	if isinstance(value, str):
		try:
			value = json.loads(value or "{}")
		except ValueError:
			frappe.throw(_("The {0} could not be read.").format(what))
	if not isinstance(value, dict):
		frappe.throw(_("The {0} could not be read.").format(what))
	return value


def _text(value, limit=140) -> str:
	return " ".join(str(value or "").split())[:limit]


def _menu_restaurant(menu: str, ptype="read") -> str | None:
	"""The restaurant of a menu, once the user may `ptype` the menu and read its restaurant (a user kept to one restaurant reads no other's)."""
	recipes.require_neoresto()
	if not isinstance(menu, str) or not frappe.db.exists(MENU, menu):
		frappe.throw(_("There is no menu named «{0}».").format(menu), frappe.DoesNotExistError)
	permissions.require(MENU, ptype, menu)
	restaurant = frappe.db.get_value(MENU, menu, "restaurant")
	permissions.require_not_kept_out(restaurant)
	permissions.require_restaurant(restaurant)
	return restaurant


# ─── The badges of a dish (allergens, diets, qualities), which a recipe shares ────────────────────────────────────────────────


def badge_catalogue() -> list[dict]:
	"""The active badges, allergens first: what the card editor offers on a dish."""
	return frappe.get_all(
		BADGE,
		filters={"is_active": 1},
		fields=["name", "badge_name", "badge_type", "icon", "color", "description"],
		order_by="badge_type asc, badge_name asc",
		limit_page_length=0,
	)


def _badges_of(items: list[str]) -> dict[str, list[str]]:
	"""The badges each dish carries (names of `Menu Badge`), in one read."""
	if not items or not frappe.get_meta("Item").has_field("custom_item_badges"):
		return {}
	out: dict[str, list[str]] = {}
	for row in frappe.get_all(
		BADGE_ROW,
		filters={"parent": ["in", items], "parenttype": "Item", "parentfield": "custom_item_badges"},
		fields=["parent", "menu_badge"],
		order_by="idx",
		limit_page_length=0,
	):
		out.setdefault(row.parent, []).append(row.menu_badge)
	return out


def _label(badge: dict, lang=None) -> str:
	return _(badge["badge_name"], lang=lang, context=BADGE_CONTEXT)


def badges_named_in(text, catalogue: list[dict]) -> list[str]:
	"""The allergen badges a text names, by the names of the catalogue in French and as they are stored (« Au moins : Lait, Œufs »).

	It reads the catalogue, not a list of words of its own: what it finds is offered to the person, never applied."""
	folded = f" {cuisine_knowledge.fold(text)} "
	found = []
	for badge in catalogue:
		if badge["badge_type"] != "Allergen":
			continue
		for name in {badge["badge_name"], _label(badge, "fr"), _label(badge)}:
			key = cuisine_knowledge.fold(name)
			if key and f" {key} " in folded:
				found.append(badge["name"])
				break
	return found


def allergen_text_of(names: list[str], catalogue: list[dict]) -> str:
	"""The allergens a dish carries, written as a recipe writes them (in the language of the person)."""
	by_name = {badge["name"]: badge for badge in catalogue}
	return ", ".join(
		_label(by_name[name])
		for name in names
		if name in by_name and by_name[name]["badge_type"] == "Allergen"
	)


def _spice_of(dish: str) -> int:
	if not frappe.get_meta("Item").has_field("custom_spice_level"):
		return 0
	return max(0, min(3, cint(frappe.db.get_value("Item", dish, "custom_spice_level"))))


# ─── The menu as a card ─────────────────────────────────────────────────────────────────────────────────────────────────────


def _course_columns() -> list[str]:
	meta = frappe.get_meta(COURSE)
	wanted = ("course_name", "item", "item_name", "sort_order", "days", "choose", "supplement")
	return [name for name in wanted if meta.has_field(name)]


def _recipe_figures(names: list[str]) -> dict[str, dict]:
	"""For each recipe: its state, its ingredients (how many, how many linked to an article, how many without a quantity) and its cost."""
	if not names:
		return {}
	docs = {
		row.name: row
		for row in frappe.get_all(
			recipes.DOCTYPE,
			filters={"name": ["in", names]},
			fields=[
				"name",
				"recipe_name",
				"status",
				"culinary_status",
				"base_portions",
				"allergens",
				"vegetarian",
			],
			limit_page_length=0,
		)
	}
	rows: dict[str, list] = {}
	for row in frappe.get_all(
		INGREDIENT,
		filters={"parent": ["in", names], "parenttype": recipes.DOCTYPE},
		fields=["parent", "item", "qty", "to_taste"],
		limit_page_length=0,
	):
		rows.setdefault(row.parent, []).append(row)
	out = {}
	for name, doc in docs.items():
		ingredients = rows.get(name, [])
		cost = recipe_shopping.cost_of(
			{"kind": "recipe", "recipe": name, "title": doc.recipe_name, "dish": None},
			cint(doc.base_portions) or 4,
		)
		linked = sum(1 for row in ingredients if row.item)
		out[name] = {
			"name": name,
			"title": doc.recipe_name,
			"status": doc.status,
			"tested": doc.culinary_status == "Tested",
			"portions": cint(doc.base_portions) or 4,
			"allergens": doc.allergens or None,
			"vegetarian": bool(cint(doc.vegetarian)),
			"ingredients": len(ingredients),
			"linked": linked,
			"to_complete": sum(1 for row in ingredients if recipes.to_complete(row)),
			"cost": {
				"per_portion": cost["per_portion"],
				"partial": bool(cost["partial"]),
				"missing": len(cost["missing"]),
			},
			"chip": _chip(len(ingredients), linked, cost),
		}
	return out


def _chip(count: int, linked: int, cost: dict) -> str:
	"""What the recipe chip of a dish says: `priced` (a cost is worked out), `unpriced` (linked, but some price is missing), `unlinked` (nothing is
	linked to an article yet), `empty` (a recipe with no ingredient)."""
	if not count:
		return "empty"
	if not linked:
		return "unlinked"
	return "unpriced" if cost["partial"] or cost["per_portion"] is None else "priced"


def _cost_range(courses: list[dict]) -> dict | None:
	"""What a cover costs at the least and at the most, from the costs of the dishes, a guest taking `choose` dishes of each service. Only when
	every dish of the menu has a cost that is whole: a range with a hole in it is no range."""
	low = high = 0.0
	for course in courses:
		costs = []
		for dish in course["items"]:
			figures = (dish.get("recipe") or {}).get("cost") or {}
			if figures.get("per_portion") is None or figures.get("partial"):
				return None
			costs.append(flt(figures["per_portion"]))
		costs.sort()
		take = min(course["choose"], len(costs))
		low += sum(costs[:take])
		high += sum(costs[len(costs) - take :])
	return {"low": round(low, 2), "high": round(high, 2)}


def overview(menu: str) -> dict:
	"""A menu as a card: its services, the dishes of each with their recipe, what a cover costs and earns, the recipes written, the allergens."""
	restaurant = _menu_restaurant(menu)
	permissions.require(recipes.DOCTYPE, "read")
	doc = frappe.db.get_value(
		MENU, menu, ["name", "menu_name", "price", "is_active", "description"], as_dict=True
	)
	rows = frappe.get_all(
		COURSE,
		filters={"parent": menu, "parenttype": MENU},
		fields=_course_columns(),
		order_by="sort_order, idx",
		limit_page_length=0,
	)
	items = sorted({row["item"] for row in rows if row.get("item")})
	dishes = (
		{
			row.name: row
			for row in frappe.get_all(
				"Item",
				filters={"name": ["in", items]},
				fields=["name", "item_name", recipes.ITEM_FIELD],
				limit_page_length=0,
			)
		}
		if items
		else {}
	)
	figures = _recipe_figures(
		sorted({d.get(recipes.ITEM_FIELD) for d in dishes.values() if d.get(recipes.ITEM_FIELD)})
	)
	catalogue = badge_catalogue()
	badges = _badges_of(items)
	courses: dict[str, dict] = {}
	for row in rows:
		course = courses.setdefault(
			row["course_name"],
			{
				"course_name": row["course_name"],
				"sort_order": row.get("sort_order") or 0,
				"choose": max(1, cint(row.get("choose")) or 1),
				"items": [],
			},
		)
		dish = dishes.get(row.get("item")) or {}
		course["items"].append(
			{
				"item": row.get("item"),
				"item_name": row.get("item_name") or dish.get("item_name"),
				"supplement": flt(row.get("supplement"), 2),
				"recipe": figures.get(dish.get(recipes.ITEM_FIELD)),
				"badges": badges.get(row.get("item"), []),
			}
		)
	ordered = sorted(courses.values(), key=lambda course: course["sort_order"])
	for course in ordered:
		course["choose"] = min(course["choose"], max(1, len(course["items"])))
	every = [dish for course in ordered for dish in course["items"]]
	distinct = {dish["item"] for dish in every if dish["item"]}
	written = {dish["item"] for dish in every if dish["recipe"]}
	cost = _cost_range(ordered)
	price = flt(doc.price, 2)
	by_name = {badge["name"]: badge for badge in catalogue}
	allergens = sorted(
		{
			name
			for dish in every
			for name in dish["badges"]
			if by_name.get(name, {}).get("badge_type") == "Allergen"
		}
	)
	return {
		"menu": doc.name,
		"menu_name": doc.menu_name,
		"restaurant": restaurant,
		"price": price,
		"is_active": cint(doc.is_active),
		"courses": ordered,
		"totals": {
			"dishes": len(distinct),
			"with_recipe": len(written),
			"cost": cost,
			"margin": {"low": round(price - cost["high"], 2), "high": round(price - cost["low"], 2)}
			if cost and price
			else None,
			"allergens": [by_name[name] for name in allergens],
		},
		"badges": catalogue,
		"can": _rights(),
		"currency": _currency(),
	}


def _currency() -> str | None:
	"""The currency the costs are told in: the one of the user's company (the articles are bought in it)."""
	company = frappe.defaults.get_user_default("Company") or frappe.db.get_single_value(
		"Global Defaults", "default_company"
	)
	if company and frappe.db.exists("Company", company):
		return frappe.get_cached_value("Company", company, "default_currency")
	return frappe.db.get_single_value("Global Defaults", "default_currency")


def _rights() -> dict[str, bool]:
	def has(doctype, ptype):
		try:
			return bool(frappe.has_permission(doctype, ptype))
		except frappe.DoesNotExistError:
			frappe.clear_last_message()
			return False

	return {
		"write_menu": has(MENU, "write"),
		"write_recipe": has(recipes.DOCTYPE, "write"),
		"create_recipe": has(recipes.DOCTYPE, "create"),
		"write_dish": has("Item", "write"),
		"create_dish": has("Item", "create"),
		"manage_badges": permissions.can("manage_cards"),
		"create_price": has("Item Price", "create"),
	}


# ─── A dish and its recipe ──────────────────────────────────────────────────────────────────────────────────────────────────


def _dish_row(dish: str) -> dict:
	if not isinstance(dish, str) or not frappe.db.exists("Item", dish):
		frappe.throw(_("There is no article named «{0}».").format(dish), frappe.DoesNotExistError)
	permissions.require("Item", "read", dish)
	return frappe.db.get_value(
		"Item", dish, ["name", "item_name", "item_group", recipes.ITEM_FIELD], as_dict=True
	)


def dish_sheet(dish: str) -> dict:
	"""A dish and the recipe behind it, with what the two share (allergens, diets, qualities, spice), shown on both sides.

	A dish with no recipe says what a new one starts from: its name, and what the dish already carries. Where the recipe names allergens the
	dish does not carry (or the dish carries some the recipe does not name) the sheet says which, to be taken over by one click."""
	recipes.require_neoresto()
	row = _dish_row(dish)
	catalogue = badge_catalogue()
	carried = _badges_of([dish]).get(dish, [])
	recipe = None
	if row.get(recipes.ITEM_FIELD):
		recipe = recipes.sheet(row[recipes.ITEM_FIELD])
		recipe["cost"] = _cost_of_recipe(recipe["name"], recipe["base_portions"])
	named = badges_named_in(recipe["allergens"] if recipe else "", catalogue)
	allergens_on_dish = [
		badge["name"] for badge in catalogue if badge["badge_type"] == "Allergen" and badge["name"] in carried
	]
	return {
		"dish": row.name,
		"dish_name": row.item_name,
		"item_group": row.item_group,
		"recipe": recipe,
		"badges": carried,
		"spice_level": _spice_of(dish),
		"catalogue": catalogue,
		# What the recipe names and the dish does not carry, and the other way round: the person takes them over, nothing is applied
		"named_by_recipe": [name for name in named if name not in carried],
		"missing_in_recipe": [name for name in allergens_on_dish if name not in named],
		"start": {
			"recipe_name": row.item_name,
			"allergens": allergen_text_of(carried, catalogue),
			"vegetarian": any(name in carried for name in VEGETARIAN_BADGES),
		},
		"can": _rights(),
		"currency": _currency(),
	}


def _cost_of_recipe(recipe: str, portions) -> dict:
	figures = recipe_shopping.cost_of(
		{"kind": "recipe", "recipe": recipe, "title": recipe, "dish": None}, cint(portions) or 4
	)
	return {
		"per_portion": figures["per_portion"],
		"partial": bool(figures["partial"]),
		"missing": figures["missing"],
	}


def library_fits(dish: str) -> dict:
	"""The fiches of the free library that fit a dish's name, nearest first (a few of them): what a dish with no recipe can take over."""
	recipes.require_neoresto()
	row = _dish_row(dish)
	permissions.require(recipes.DOCTYPE, "read")
	known = recipe_library.listing()
	fits = recipe_library.find(row.item_name, known)[:6]
	keys = (
		"id",
		"title",
		"subtitle",
		"family",
		"minutes",
		"portions",
		"ingredients",
		"author",
		"license",
		"vegetarian",
		"state",
		"recipe",
	)
	return {
		"dish": row.name,
		"fits": [{key: fit.get(key) for key in keys} for fit in fits],
		"provider": known["provider"],
		"note": known["note"],
	}


def article_suggestions(text) -> list[dict]:
	"""The articles the restaurant buys that an ingredient typed could be, the nearest first, so that a recipe written anywhere can link its
	ingredients to what is bought. Nothing is applied."""
	from pos_next.restaurant import menu_plan

	recipes.require_neoresto()
	permissions.require("Item", "read")
	words = _text(text, 140)
	if not words:
		return []
	pool = recipes._purchasable_pool()
	return [
		{"item": row["name"], "item_name": row["item_name"], "unit": row["stock_uom"]}
		for row in menu_plan._closest(words, pool)[: menu_plan.CANDIDATES]
	]


def _rows_of_sent(rows) -> list[dict]:
	if rows in (None, ""):
		return []
	if not isinstance(rows, list) or len(rows) > MOST_INGREDIENTS:
		frappe.throw(_("The ingredients are a list of at most {0} rows.").format(MOST_INGREDIENTS))
	out = []
	for row in rows:
		if not isinstance(row, dict):
			frappe.throw(_("An ingredient is {name, qty, unit}."))
		name = _text(row.get("ingredient_name") or row.get("name"))
		if not name:
			continue
		item = row.get("item") or None
		if item:
			if not isinstance(item, str) or not frappe.db.exists("Item", item):
				frappe.throw(_("There is no article named «{0}».").format(item), frappe.DoesNotExistError)
			permissions.require("Item", "read", item)
		out.append(
			{
				"ingredient_name": name,
				"qty": flt(row.get("qty")),
				"unit": _text(row.get("unit"), 60),
				"to_taste": 1 if cint(row.get("to_taste") or row.get("without_quantity")) else 0,
				"shelf": _text(row.get("shelf"), 140) or None,
				"item": item,
			}
		)
	return out


def _steps_text(value) -> str:
	if isinstance(value, list):
		value = "\n".join(str(line) for line in value)
	return "\n".join(line.strip() for line in str(value or "").splitlines() if line.strip())[
		:MOST_STEPS_LENGTH
	]


def save_dish_recipe(dish: str, recipe, badges=None, spice_level=None) -> dict:
	"""Write the recipe of a dish: a new one (its name is the dish's unless another is said), or the one the dish follows, all its ingredients as
	sent; link it to the dish. With `badges` (and `spice_level`) the dish's allergens, diets and qualities are written too, by whoever manages the
	card. Answers the sheet of the dish as it is now."""
	recipes.require_neoresto()
	data = _object(recipe)
	row = _dish_row(dish)
	permissions.require("Item", "write", dish)
	name = row.get(recipes.ITEM_FIELD)
	if name:
		permissions.require(recipes.DOCTYPE, "write", name)
		doc = frappe.get_doc(recipes.DOCTYPE, name)
	else:
		permissions.require(recipes.DOCTYPE, "create")
		doc = frappe.new_doc(recipes.DOCTYPE)
		doc.recipe_name = _text(data.get("recipe_name")) or row.item_name
		doc.source_kind = "Own"
	catalogue = badge_catalogue()
	carried = _badges_of([dish]).get(dish, [])
	if badges is not None:
		carried = _badges_asked(badges, catalogue)
	for field, limit in (("subtitle", 300), ("family", 140), ("tip", 2000)):
		if field in data:
			doc.set(field, _text(data[field], limit) or None)
	if "base_portions" in data:
		doc.base_portions = cint(data["base_portions"]) or 4
	if "total_minutes" in data:
		doc.total_minutes = cint(data["total_minutes"])
	if "steps" in data:
		doc.steps = _steps_text(data["steps"])
	if "vegetarian" in data:
		doc.vegetarian = 1 if cint(data["vegetarian"]) else 0
	if "status" in data and data["status"] in recipes.STATUSES:
		doc.status = data["status"]
	if "culinary_status" in data and data["culinary_status"] in ("Not tested", "Tested"):
		doc.culinary_status = data["culinary_status"]
	if "allergens" in data:
		doc.allergens = _text(data["allergens"], 1000) or None
	if not (doc.allergens or "").strip():
		# What the dish carries is what the recipe says, until the recipe says something else
		doc.allergens = allergen_text_of(carried, catalogue) or None
	if "ingredients" in data:
		doc.set("ingredients", [])
		for ingredient in _rows_of_sent(data["ingredients"]):
			doc.append("ingredients", ingredient)
	if not name and frappe.db.exists(recipes.DOCTYPE, doc.recipe_name):
		frappe.throw(
			_(
				"A recipe named «{0}» already exists: take it for this dish instead of writing it again."
			).format(doc.recipe_name)
		)
	doc.save() if name else doc.insert()
	recipes.set_dish_recipe(dish, doc.name)
	if badges is not None or spice_level is not None:
		_write_badges(dish, badges, spice_level, carried)
	return dish_sheet(dish)


def _badges_asked(badges, catalogue: list[dict]) -> list[str]:
	if isinstance(badges, str):
		try:
			badges = json.loads(badges or "[]")
		except ValueError:
			frappe.throw(_("The badges could not be read."))
	known = {badge["name"] for badge in catalogue}
	if not isinstance(badges, list) or any(name not in known for name in badges):
		frappe.throw(_("A badge is one of those the card offers."))
	return list(dict.fromkeys(badges))


def _write_badges(dish: str, badges, spice_level, carried: list[str]) -> None:
	"""The dish's badges and spice level, as the card editor writes them (the right of whoever manages the cards)."""
	from pos_next.api import restaurant as till

	permissions.require_right("manage_cards")
	if spice_level is not None and cint(spice_level) not in SPICE_LEVELS:
		frappe.throw(_("The spice level is from 0 to 3."))
	till._save_badges(
		frappe.get_doc("Item", dish),
		carried if badges is not None else None,
		None if spice_level in (None, "") else cint(spice_level),
	)


def take_over_badges(dish: str, badges) -> dict:
	"""Put on the dish the allergens (or other badges) the person ticked, keeping the ones it has: what its recipe names, taken over."""
	recipes.require_neoresto()
	_dish_row(dish)
	permissions.require("Item", "write", dish)
	catalogue = badge_catalogue()
	asked = _badges_asked(badges, catalogue)
	carried = _badges_of([dish]).get(dish, [])
	_write_badges(dish, True, None, list(dict.fromkeys([*carried, *asked])))
	return dish_sheet(dish)


def adopt_fiche(dish: str, fiche: str) -> dict:
	"""Give a dish the recipe of a fiche of the free library: the fiche is added « To review » (or the one already added is taken) and linked."""
	recipes.require_neoresto()
	row = _dish_row(dish)
	permissions.require("Item", "write", dish)
	if row.get(recipes.ITEM_FIELD):
		frappe.throw(_("«{0}» already follows a recipe.").format(row.item_name))
	known = recipe_library.listing()
	entry = next((fit for fit in known["recipes"] if fit["id"] == fiche), None)
	if not entry:
		frappe.throw(_("There is no such fiche in the library."), frappe.DoesNotExistError)
	if entry["state"] == "present":
		name = entry["recipe"]
	elif entry["state"] == "name_taken":
		frappe.throw(
			_("A recipe named «{0}» already exists: take it for this dish instead.").format(entry["title"])
		)
	else:
		added = recipe_library.add_to_restaurant([fiche])
		if not added["added"]:
			frappe.throw(_("The fiche could not be added."))
		name = added["added"][0]["recipe"]
	recipes.set_dish_recipe(dish, name)
	return dish_sheet(dish)


# ─── From a recipe to a dish sold ───────────────────────────────────────────────────────────────────────────────────────────


def sell_recipe(recipe: str, item_group: str, price=None, restaurant=None) -> dict:
	"""Make a dish to sell out of a recipe: an article of the family named, with the recipe's name, linked to the recipe, and its price when one is
	said. A dish of that name that exists and follows no recipe is linked instead of made twice."""
	recipes.require_neoresto()
	if not isinstance(recipe, str) or not frappe.db.exists(recipes.DOCTYPE, recipe):
		frappe.throw(_("There is no recipe named «{0}».").format(recipe), frappe.DoesNotExistError)
	permissions.require(recipes.DOCTYPE, "read", recipe)
	title = frappe.db.get_value(recipes.DOCTYPE, recipe, "recipe_name")
	existing = frappe.db.get_value(
		"Item", {"item_name": title, "disabled": 0}, ["name", recipes.ITEM_FIELD], as_dict=True
	)
	if existing:
		if existing.get(recipes.ITEM_FIELD) and existing[recipes.ITEM_FIELD] != recipe:
			frappe.throw(_("A dish named «{0}» already follows another recipe.").format(title))
		recipes.set_dish_recipe(existing.name, recipe)
		return {"dish": existing.name, "created": False, "price": None}
	permissions.require("Item", "create")
	if not isinstance(item_group, str) or not frappe.db.exists("Item Group", item_group):
		frappe.throw(_("Say the family of the dish."))
	if not frappe.db.get_value("Item Group", item_group, "parent_item_group"):
		frappe.throw(
			_("Cannot create items in the root group '{0}'. Please select a child group.").format(item_group)
		)
	rate = flt(price)
	if rate < 0:
		frappe.throw(_("The price cannot be negative."))
	if rate:
		permissions.require("Item Price", "create")
	code = menu_plan._make_item({"said": title, "family": item_group})
	if rate:
		_put_price(code, rate, restaurant or frappe.db.get_value(recipes.DOCTYPE, recipe, "restaurant"))
	recipes.set_dish_recipe(code, recipe)
	return {"dish": code, "created": True, "price": rate or None}


def _put_price(code: str, rate: float, restaurant) -> None:
	"""The dish's selling price, in the price list of the restaurant's till, as the card builder writes it."""
	from pos_next.restaurant import card_plan, item_prices

	price_list, currency = card_plan._selling_price_list(restaurant)
	if frappe.db.exists("Item Price", {"item_code": code, "price_list": price_list, "selling": 1}):
		return
	frappe.get_doc(
		{
			"doctype": "Item Price",
			"item_code": code,
			"price_list": price_list,
			"price_list_rate": rate,
			"currency": currency,
			"selling": 1,
		}
	).insert(ignore_permissions=True)
	item_prices.keep_standard_rate(code, rate)


# ─── From a menu to the shopping list ───────────────────────────────────────────────────────────────────────────────────────


def portions_for(menu_card: dict, covers: int, asked=None) -> list[dict]:
	"""The portions of each dish of a menu for `covers` guests: a service where a guest takes `choose` dishes among `n` makes `covers x choose / n`
	portions of each, rounded up; what the person typed for a dish replaces that."""
	asked = asked or {}
	out = []
	for course in menu_card["courses"]:
		count = max(1, len(course["items"]))
		share = math.ceil(covers * course["choose"] / count - 1e-9)
		for dish in course["items"]:
			if not dish["item"]:
				continue
			given = flt(asked.get(dish["item"]))
			portions = given if given > 0 else share
			out.append(
				{
					"item": dish["item"],
					"item_name": dish["item_name"],
					"course_name": course["course_name"],
					"portions": portions,
					"suggested": share,
					"has_recipe": bool(dish["recipe"]),
				}
			)
	return out


def _covers(value) -> int:
	covers = cint(value)
	if not 1 <= covers <= MOST_COVERS:
		frappe.throw(_("The number of guests is between 1 and {0}.").format(MOST_COVERS))
	return covers


def _portions_asked(portions) -> dict:
	if portions in (None, ""):
		return {}
	return {str(key): value for key, value in _object(portions, "portions").items()}


def shopping_plan(menu: str, covers, portions=None) -> dict:
	"""What a menu needs for `covers` guests, ingredient by ingredient, and nothing written: the portions of each dish, the lines the shopping list
	would get (the articles rounded up to their packaging) and what cannot be worked out. A dish with no recipe is left out and said."""
	permissions.require(recipes.DOCTYPE, "read")
	card = overview(menu)
	covers = _covers(covers)
	per_dish = portions_for(card, covers, _portions_asked(portions))
	named = [dish for dish in per_dish if dish["has_recipe"]]
	plan = None
	if named:
		plan = recipe_shopping.plan(
			[{"name": dish["item_name"], "portions": dish["portions"]} for dish in _distinct(named)]
		)
	return {
		"menu": card["menu"],
		"menu_name": card["menu_name"],
		"covers": covers,
		"dishes": per_dish,
		"without_recipe": [dish["item_name"] for dish in per_dish if not dish["has_recipe"]],
		"currency": _currency(),
		"plan": plan,
	}


def _distinct(dishes: list[dict]) -> list[dict]:
	"""A dish in two services counts once, its portions added."""
	by_item: dict[str, dict] = {}
	for dish in dishes:
		kept = by_item.setdefault(dish["item"], dict(dish, portions=0))
		kept["portions"] += dish["portions"]
	return list(by_item.values())


def add_to_shopping_list(menu: str, covers, portions=None, list_name=None) -> dict:
	"""Put what a menu needs on the shopping list in progress (or the list named; one is made when there is none), as worked out here again, never
	as a screen sent it."""
	worked = shopping_plan(menu, covers, portions)
	plan = worked["plan"]
	if not plan or not plan["lines"]:
		frappe.throw(_("No dish of this menu has a recipe to take the ingredients from."))
	if list_name is not None and not isinstance(list_name, str):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	written = spoken_list.add([line["line"] for line in plan["lines"]], list_name or None)
	return {**written, "estimated_total": plan["estimated_total"], "left_out": plan["left_out"]}

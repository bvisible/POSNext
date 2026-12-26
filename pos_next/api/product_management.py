import json
import re  # //// Neoffice — see `_name_a_dish`

import frappe
from frappe import _
from frappe.core.api.file import get_max_file_size
from frappe.model.naming import append_number_if_name_exists, make_autoname  # //// Neoffice — the first: see `_name_a_dish`
from frappe.utils import (  # //// Neoffice — getdate: the price in force today (see `_unit_prices`)
	cint,
	cstr,
	flt,
	getdate,
)

from pos_next import article_search  # //// Neoffice — an article is found in every way it is written (asked on 25.12.2026)
from pos_next import system_records  # //// Neoffice — the articles the site keeps for itself (asked on 26.12.2026)
from pos_next.api.items import _get_pos_profile_allowed_item_groups

# //// Neoffice — what an article is called, costs and is allowed to be read
from pos_next.restaurant import item_prices, item_references, item_texts, permissions
from pos_next.restaurant.door import restaurants_of_the_restaurant_tills

# Image types this screen can render. The site's own allowed_file_extensions
# list covers every file type (CSV, PDF, ...), so it is intersected with this
# rather than used directly — a PDF is a valid attachment but not a product
# image.
SUPPORTED_IMAGE_TYPES = {
	"JPG": "image/jpeg",
	"JPEG": "image/jpeg",
	"PNG": "image/png",
	"GIF": "image/gif",
	"WEBP": "image/webp",
}

# //// Neoffice — what the page reads of a product (upstream wrote the list inside `get_products`)
PRODUCT_FIELDS = ["name", "item_name", "item_group", "stock_uom", "is_stock_item", "image", "disabled"]

DEFAULT_PAGE_LENGTH = 20
MAX_PAGE_LENGTH = 100
POS_ITEM_CODE_SERIES = "POS-ITEM-.#####"
# Image sources that may be assigned to Item.image. Site-relative paths cover
# Frappe uploads; http(s) covers images synced from an external catalogue (the
# ecommerce_integrations Shopify sync stores cdn.shopify.com URLs, for example).
# The point of the check is to reject script-bearing schemes, not to force
# images to be local.
SAFE_IMAGE_PREFIXES = ("/", "http://", "https://")

# update_product_image() resolves the URL back to an attached File record, so it
# genuinely requires a local upload path — an external URL could never match.
LOCAL_FILE_PREFIXES = ("/files/", "/private/files/")


def _validate_pos_profile_access(pos_profile: str) -> None:
	"""Ensure the session user may act through this POS Profile.

	Every endpoint here scopes what the caller can read or change to the
	profile's allowed item groups, so an unvalidated profile name would let a
	caller pick any profile — including one with no group restriction at all,
	which disables the scoping entirely. Mirrors the check used in
	`api/invoices.py` and `api/credit_sales.py`.
	"""
	if not pos_profile:
		frappe.throw(_("POS Profile is required"))

	is_assigned = frappe.db.exists("POS Profile User", {"parent": pos_profile, "user": frappe.session.user})
	# Users who can administer POS Profiles are not constrained by them.
	if not is_assigned and not frappe.has_permission("POS Profile", "write"):
		frappe.throw(_("You don't have access to this POS Profile"))


@frappe.whitelist()
def get_product_management_permissions() -> dict:
	"""Return permissions required to show and use POS Product Management."""
	can_read_item = frappe.has_permission("Item", "read")
	can_create_item = frappe.has_permission("Item", "create")
	can_write_item = frappe.has_permission("Item", "write")
	can_read_price = frappe.has_permission("Item Price", "read")
	can_create_price = frappe.has_permission("Item Price", "create")
	can_write_price = frappe.has_permission("Item Price", "write")

	return {
		"read_item": can_read_item,
		"create_item": can_create_item,
		"write_item": can_write_item,
		"read_item_price": can_read_price,
		"create_item_price": can_create_price,
		"write_item_price": can_write_price,
		"can_access": can_read_item
		and can_read_price
		and (can_create_item or can_write_item)
		and (can_create_price or can_write_price),
	}


@frappe.whitelist()
def get_product_image_settings() -> dict:
	"""Report the site's own upload limits so the client matches the server.

	Both values come from System Settings:

	- `allowed_file_extensions` is newline-separated, uppercase and without
	  dots. Empty means the site imposes no restriction, in which case every
	  image type this screen supports is offered.
	- `max_file_size` is stored in MB; get_max_file_size() resolves it to
	  bytes, falling back to site_config and then to Frappe's 25 MB default.

	Hardcoding these client-side lets the picker accept a file the server will
	then reject, so they are read rather than assumed.
	"""
	allowed = cstr(frappe.get_system_settings("allowed_file_extensions") or "").strip()

	if allowed:
		site_extensions = {line.strip().upper().lstrip(".") for line in allowed.splitlines() if line.strip()}
		extensions = [ext for ext in SUPPORTED_IMAGE_TYPES if ext in site_extensions]
		restricted = True
	else:
		extensions = list(SUPPORTED_IMAGE_TYPES)
		restricted = False

	return {
		"extensions": extensions,
		"mime_types": sorted({SUPPORTED_IMAGE_TYPES[ext] for ext in extensions}),
		"max_file_size": get_max_file_size(),
		"restricted_by_system_settings": restricted,
	}


@frappe.whitelist()
def get_item_groups(pos_profile: str) -> list:
	"""Get leaf item groups allowed for product management in this POS Profile."""
	if not frappe.has_permission("Item", "read"):
		frappe.throw(_("Not permitted to read Item"))

	_validate_pos_profile_access(pos_profile)
	pos_profile_doc = frappe.get_cached_doc("POS Profile", pos_profile)
	allowed_item_groups = _get_pos_profile_allowed_item_groups(pos_profile_doc)

	filters = {"is_group": 0}
	if allowed_item_groups:
		filters["name"] = ["in", allowed_item_groups]

	return frappe.get_all(
		"Item Group",
		filters=filters,
		fields=["name", "parent_item_group", "is_group"],
		order_by="name asc",
	)


@frappe.whitelist()
def get_products(
	pos_profile: str,
	search_term: str | None = None,
	item_group: str | None = None,
	start: int = 0,
	limit: int = DEFAULT_PAGE_LENGTH,
) -> list:
	"""Get products for management"""
	if not frappe.has_permission("Item", "read"):
		frappe.throw(_("Not permitted to read Item"))

	_validate_pos_profile_access(pos_profile)
	pos_profile_doc = frappe.get_cached_doc("POS Profile", pos_profile)
	limit_start = max(cint(start), 0)
	page_length = min(max(cint(limit) or DEFAULT_PAGE_LENGTH, 1), MAX_PAGE_LENGTH)

	# //// Neoffice — an article the site keeps for itself (the tips, the default article) is not one of the shop's (asked on 26.12.2026)
	filters = {"is_sales_item": 1, **system_records.of_the_shop()}
	allowed_item_groups = _get_pos_profile_allowed_item_groups(pos_profile_doc)

	# //// Neoffice — upstream: `or_filters`, the letters as typed in the name or the code. In every way the word is written (« roe » and « rosti » find « Rœsti »), asked on
	# //// 18.12.2026 and 25.12.2026
	found = article_search.names_holding(search_term, ("item_name", "name"))
	if found is not None:
		if not found:
			return []
		filters["name"] = ["in", found]

	if item_group:
		if allowed_item_groups and item_group not in allowed_item_groups:
			return []
		filters["item_group"] = item_group
	elif allowed_item_groups:
		filters["item_group"] = ["in", allowed_item_groups]

	items = frappe.get_all(
		"Item",
		filters=filters,
		# //// Neoffice — the fields and what completes them are named apart: one product is read by them too (`get_product`)
		fields=PRODUCT_FIELDS,
		order_by="creation desc",
		limit_start=limit_start,
		limit_page_length=page_length + 1,
	)
	return _complete_products(items, pos_profile_doc)


# //// Neoffice — the second half of `get_products`, unchanged, on its own: the unit conversions and the price of the products read (asked on 23.12.2026)
def _complete_products(items: list, pos_profile_doc) -> list:
	item_codes = [d.name for d in items]

	if item_codes:
		conversions = frappe.get_all(
			"UOM Conversion Detail",
			filters={"parent": ["in", item_codes]},
			fields=["parent", "uom", "conversion_factor"],
			order_by="idx asc",
		)
		conversion_map = {}
		for row in conversions:
			conversion_map.setdefault(row.parent, []).append(
				{"uom": row.uom, "conversion_factor": row.conversion_factor}
			)
		for item in items:
			item.uom_conversions = conversion_map.get(item.name, [])

	# Fetch prices
	if items and pos_profile_doc.selling_price_list:
		# //// Neoffice — the price of the article itself (see `_unit_prices`): upstream took any line of the list, a carton's as well (23.12.2026)
		prices = _unit_prices(
			{item.name: item.stock_uom for item in items}, pos_profile_doc.selling_price_list
		)
		for item in items:
			item.price = prices[item.name].price_list_rate if item.name in prices else 0.0  # //// Neoffice — see above
	else:
		for item in items:
			item.price = 0.0

	return items


# //// Neoffice — the one line of a price list that is the article's: the page shows and changes that one (23.12.2026)
def _unit_prices(stock_uoms: dict, price_list: str | None) -> dict:
	"""The line of `price_list` that prices one stock unit of each item, for anybody (`stock_uoms`: item code -> its stock unit).

	The same list may hold the price of a carton, of a batch, or the one agreed with a supplier or a customer: those are left alone. Of several lines, the one in force today that started last;
	with none in force, the last to have started.
	"""
	if not (stock_uoms and price_list):
		return {}
	rows = frappe.get_all(
		"Item Price",
		filters={"item_code": ["in", list(stock_uoms)], "price_list": price_list},
		fields=[
			"name",
			"item_code",
			"price_list_rate",
			"uom",
			"customer",
			"supplier",
			"batch_no",
			"valid_from",
			"valid_upto",
		],
		order_by="valid_from asc, creation asc",
	)
	day = getdate()
	found = {}
	for in_force in (False, True):
		for row in rows:
			if (
				row.customer
				or row.supplier
				or row.batch_no
				or (row.uom and row.uom != stock_uoms[row.item_code])
			):
				continue
			started = not row.valid_from or getdate(row.valid_from) <= day
			if (started and (not row.valid_upto or getdate(row.valid_upto) >= day)) == in_force:
				found[row.item_code] = row
	return found


# //// Neoffice — one product, for the screen that opens the page on it (the card editor): an article is created and changed in this one place (asked on 23.12.2026)
@frappe.whitelist()
def get_product(pos_profile: str, item_code: str) -> dict:
	"""A product as `get_products` lists it, with what it is bought for. The same limits: the user's right on items, the item groups of the POS Profile."""
	if not isinstance(item_code, str) or not frappe.has_permission("Item", "read"):
		frappe.throw(_("Not permitted to read Item"), frappe.PermissionError)
	_validate_pos_profile_access(pos_profile)
	pos_profile_doc = frappe.get_cached_doc("POS Profile", pos_profile)
	found = frappe.get_all("Item", filters={"name": item_code}, fields=PRODUCT_FIELDS)
	if not found:
		frappe.throw(_("Item {0} not found").format(item_code), frappe.DoesNotExistError)
	if not frappe.has_permission("Item", "read", item_code):
		frappe.throw(_("Not permitted to read Item"), frappe.PermissionError)
	allowed_item_groups = _get_pos_profile_allowed_item_groups(pos_profile_doc)
	if allowed_item_groups and found[0].item_group not in allowed_item_groups:
		frappe.throw(_("This product belongs to an Item Group not allowed for this POS Profile"))
	product = _complete_products(found, pos_profile_doc)[0]
	product.buying_price = 0.0
	if frappe.has_permission("Item Price", "read"):
		bought = _unit_prices({item_code: product.stock_uom}, _buying_price_list()).get(item_code)
		product.buying_price = flt(bought and bought.price_list_rate)
	return product


# //// Neoffice — what the page needs of the site to start a product (asked on 23.12.2026)
@frappe.whitelist()
def get_product_defaults() -> dict:
	"""The unit and the item group the site gives a new item, whether it keeps purchase prices, and whether pictures can be searched for."""
	if not frappe.has_permission("Item", "read"):
		frappe.throw(_("Not permitted to read Item"), frappe.PermissionError)
	return {
		"stock_uom": frappe.db.get_single_value("Stock Settings", "stock_uom") or "Nos",
		"item_group": frappe.db.get_single_value("Stock Settings", "item_group") or "",
		"buying_prices": bool(_buying_price_list()) and bool(frappe.has_permission("Item Price", "read")),
		"image_search": bool(frappe.conf.get("pexels_api_key")) and permissions.can("manage_cards"),
	}


def _buying_price_list():
	"""The site's purchase price list, None when it has none."""
	name = frappe.db.get_single_value("Buying Settings", "buying_price_list")
	return name if name and frappe.db.exists("Price List", name) else None


# //// Neoffice — POST only: a write that commits, and a GET is not checked against CSRF, so a link followed
# //// from another site wrote with the session of whoever opened it. The till posts (frappe-ui's `call` and
# //// `createResource`) (maintenance#2296).
# //// Neoffice — the text of a product (its description) is read from the item
# //// itself when a product is opened, so that the screen shows and changes the same text as the card editor (asked on 19.12.2026).
@frappe.whitelist()
def get_product_texts(item_code: str | None = None) -> dict:
	"""The text of a product as plain text, for the screen that changes it; with no product (one being created), an empty text."""
	if not item_code:
		if not frappe.has_permission("Item", "create"):
			frappe.throw(_("Not permitted to create Item"), frappe.PermissionError)
		return item_texts.read({})
	if not frappe.has_permission("Item", "read", item_code):
		frappe.throw(_("Not permitted to read Item"), frappe.PermissionError)
	return item_texts.read(frappe.get_doc("Item", item_code))


@frappe.whitelist(methods=["POST"])
def save_product(pos_profile: str, data: str) -> dict:
	"""Create or update a product for POS"""
	data = json.loads(data)
	item_name = (data.get("item_name") or "").strip()
	item_group = (data.get("item_group") or "").strip()
	stock_uom = (data.get("stock_uom") or "").strip()

	if not item_name:
		frappe.throw(_("Product Name is required"))
	if not item_group:
		frappe.throw(_("Item Group is required"))
	if not stock_uom:
		frappe.throw(_("UOM is required"))

	is_new = not data.get("item_code")
	permission_type = "create" if is_new else "write"
	if not frappe.has_permission("Item", permission_type):
		frappe.throw(_("Not permitted to {0} Item").format(permission_type))

	_validate_pos_profile_access(pos_profile)
	pos_profile_doc = frappe.get_cached_doc("POS Profile", pos_profile)
	allowed_item_groups = _get_pos_profile_allowed_item_groups(pos_profile_doc)
	if allowed_item_groups and item_group not in allowed_item_groups:
		frappe.throw(_("Item Group is not allowed for this POS Profile"))

	if is_new:
		item = frappe.new_doc("Item")
		# //// Neoffice — a dish takes its name for its reference (asked on 23.12.2026)
		if restaurants_of_the_restaurant_tills([pos_profile]):
			_name_a_dish(item, item_name)
		else:
			item.item_code = _make_item_code()
		item.item_group = item_group
		item.stock_uom = stock_uom
		item.is_sales_item = 1
		item.is_stock_item = 1
	else:
		item = frappe.get_doc("Item", data.get("item_code"))
		system_records.refuse_a_change_of_the_article(item)  # //// Neoffice — see `get_products`
		# The incoming group is checked above, but the item's *existing* group
		# must be in scope too — otherwise an item can be pulled out of a
		# group this profile is not allowed to touch and into one it is.
		if allowed_item_groups and item.item_group not in allowed_item_groups:
			frappe.throw(_("This product belongs to an Item Group not allowed for this POS Profile"))

	# //// Neoffice — the standard rate the item had, for the card buttons that copied it (item_prices.follow)
	standard_rate_before = flt(item.get("standard_rate"))
	item.item_name = item_name

	item.item_group = item_group

	item.stock_uom = stock_uom

	if "is_stock_item" in data:
		item.is_stock_item = 1 if data.get("is_stock_item") else 0

	if "image" in data:
		image = cstr(data.get("image") or "").strip()
		current_image = cstr(item.image or "")
		# A data: URI means a new file is still pending upload; the real path is
		# written by the upload step afterwards, so there is nothing to store yet.
		if image.lower().startswith("data:"):
			pass
		elif image != current_image:
			# Only validate a value the caller is actually changing. Re-checking an
			# untouched image would reject products whose existing image predates
			# this screen — e.g. externally synced URLs — on an unrelated edit such
			# as a price change.
			if image and not image.lower().startswith(SAFE_IMAGE_PREFIXES):
				frappe.throw(_("Invalid image path"))
			item.image = image

	item.disabled = data.get("disabled", 0)
	# //// Neoffice — the description is written only when the screen sends it (it sends it when the person changed it)
	# //// Neoffice — a new article nobody described carries its name, as the ones a card plan makes: ERPNext 16 no longer writes it
	description = data.get("description")
	if is_new and not cstr(description).strip():
		description = item_name
	item_texts.apply(item, description)
	_save_uom_conversions(item, data.get("uom_conversions") or [])

	item.save()

	# Handle Price
	price_list = pos_profile_doc.selling_price_list
	if price_list and "price" in data:
		new_price = flt(data.get("price"))

		# Find existing price
		# //// Neoffice — the line the page shows (see `_unit_prices`): upstream changed the first of the list, a carton's as well (23.12.2026)
		existing_price = _unit_prices({item.name: item.stock_uom}, price_list).get(item.name, {}).get("name")

		if existing_price:
			if not frappe.has_permission("Item Price", "write"):
				frappe.throw(_("Not permitted to write Item Price"))
			price_doc = frappe.get_doc("Item Price", existing_price)
			# //// Neoffice — the price before the change, to move the buttons of the cards that followed it (asked on 19.12.2026)
			rate_before = flt(price_doc.price_list_rate)
			price_doc.price_list_rate = new_price
			price_doc.save()
			# //// Neoffice — a price changed here reaches the buttons of the cards that followed the old one (asked on 19.12.2026)
			if not is_new and rate_before != new_price:
				item_prices.follow(item.name, [rate_before, standard_rate_before], new_price)
		else:
			if not frappe.has_permission("Item Price", "create"):
				frappe.throw(_("Not permitted to create Item Price"))
			price_doc = frappe.new_doc("Item Price")
			price_doc.item_code = item.name
			price_doc.price_list = price_list
			price_doc.price_list_rate = new_price
			price_doc.selling = 1
			price_doc.save()

	# //// Neoffice — the purchase price, only when the page sends it (it sends it when it changed)
	if "buying_price" in data:
		_save_buying_price(item, flt(data.get("buying_price")))

	# No explicit frappe.db.commit() — the framework commits at the end of a
	# successful request and rolls back on exception. Committing here would
	# defeat that rollback and also commit unrelated pending work.
	return {"item_code": item.name}


@frappe.whitelist()
def update_product_image(pos_profile: str, item_code: str, file_url: str) -> dict:
	"""Update only the image, enforcing the same profile boundary as product saves."""
	_validate_pos_profile_access(pos_profile)
	item = frappe.get_doc("Item", item_code)
	system_records.refuse_a_change_of_the_article(item)  # //// Neoffice — see `get_products`
	item.check_permission("write")
	profile = frappe.get_cached_doc("POS Profile", pos_profile)
	groups = _get_pos_profile_allowed_item_groups(profile)
	if groups and item.item_group not in groups:
		frappe.throw(_("This product belongs to an Item Group not allowed for this POS Profile"))
	if not file_url or not file_url.startswith(LOCAL_FILE_PREFIXES):
		frappe.throw(_("Invalid image path"))
	file_name = frappe.db.get_value(
		"File",
		{"file_url": file_url, "attached_to_doctype": "Item", "attached_to_name": item.name},
		"name",
	)
	if not file_name:
		frappe.throw(_("Image must be attached to this product"))
	frappe.get_doc("File", file_name).check_permission("read")
	item.image = file_url
	item.save()
	return {"item_code": item.name}


# //// Neoffice — what an article is bought for (asked on 23.12.2026: the window that made a dish had it, this page did not)
def _save_buying_price(item, price: float) -> None:
	"""Write the price of an item in the site's purchase price list; a new item with none gets no line."""
	price_list = _buying_price_list()
	if not price_list:
		return
	existing = _unit_prices({item.name: item.stock_uom}, price_list).get(item.name, {}).get("name")
	if not existing and price <= 0:
		return
	if not frappe.has_permission("Item Price", "write" if existing else "create"):
		frappe.throw(_("Not permitted to write Item Price"), frappe.PermissionError)
	doc = frappe.get_doc("Item Price", existing) if existing else frappe.new_doc("Item Price")
	if not existing:
		doc.update({"item_code": item.name, "price_list": price_list, "uom": item.stock_uom, "buying": 1})
	doc.price_list_rate = price
	doc.save()


def _save_uom_conversions(item, rows: list) -> None:
	item.set("uoms", [])
	seen = set()
	stock_uom = item.stock_uom
	for row in rows:
		uom = (row.get("uom") or "").strip()
		conversion_factor = flt(row.get("conversion_factor") or 0)
		if not uom or uom == stock_uom or conversion_factor <= 0 or uom in seen:
			continue
		seen.add(uom)
		item.append(
			"uoms",
			{
				"uom": uom,
				"conversion_factor": conversion_factor,
			},
		)


# //// Neoffice — added (no upstream equivalent): on a restaurant till the reference of a new article is its name, as in the window of the card editor this page replaces, and it follows the name
# //// afterwards (`item_references`). Never a number of the series there: a second « Menu du jour » was made as POS-ITEM-00001, which nobody could read (asked on 24.12.2026).
def _name_a_dish(item, item_name: str) -> None:
	"""Give a new dish its reference. A name another article has is refused, and the message says where that article is.

	The name may be free and the reference not yet: an article renamed while a till is open keeps its own until the last one closes. The new dish then
	waits for it under the same name and a number, and takes it at the same moment."""
	holder = frappe.db.get_value("Item", {"item_name": item_name}, ["name", "item_group"], as_dict=True)
	if holder:
		frappe.throw(
			_("An article is already called {0}, in the group {1}: change that one, or give this one another name.").format(
				item_name, _(holder.item_group)
			)
		)
	reference = re.sub(r"[<>]", "", item_name).strip()
	item.item_code = append_number_if_name_exists("Item", reference)
	if item.item_code != reference:
		item.set(item_references.WAITING, 1)


def _make_item_code() -> str:
	return make_autoname(POS_ITEM_CODE_SERIES)

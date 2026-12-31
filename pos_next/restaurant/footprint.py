# //// Neoffice — added file (no upstream equivalent). What NeoResto, the restaurant's business application, owns, read by
# //// neoffice_theme's `neoffice_trade_footprint` hook so that a site that has not switched NeoResto on shows none of it
# //// (14.12.2026). The module « POS Next » is the till's as well (shared), so no module is declared: the restaurant's own
# //// kinds of document are listed. Upstream has no such hook; nothing here runs without the theme.
"""What NeoResto owns, for neoffice_theme's trade_footprint.py.

The restaurant lives in the point of sale's module, so only what is the restaurant's alone is listed: its floor, its cards
and menus, its recipes, its preparation stations, its reservations, its devices. The tips (``Restaurant Tip``), the guest
order tokens and every till doctype stay visible: the till uses them without a restaurant. The restaurant's custom
fields on the base's forms are listed too: the forms hide them by themselves (hidden, or their ``depends_on`` on the
flag of the boot), the list of custom fields did not. Hidden, never deleted: it all comes back with
``neoresto_active``. Plain data.
"""


def footprint():
	return [
		{
			"name": "neoresto",
			"owns": {
				# the model of « New space » that is this trade (neoffice_theme)
				"space_models": ["restaurant"],
				"doctypes": [
					"Restaurant",
					"Restaurant Area",
					"Restaurant Table",
					"Restaurant Card",
					"Restaurant Menu",
					"Restaurant Menu Reading",
					"Restaurant Portion",
					"Restaurant Recipe",
					"Restaurant Reservation",
					"Restaurant Service Closing",
					"Restaurant Settlement",
					"Restaurant Shopping List",
					"Restaurant Ticket Counter",
					"Restaurant Device",
					"Restaurant Device Pairing",
					"Restaurant Settings",
					"Preparation Station",
					"Preparation Workflow",
					"Product Option Group",
					"Menu Badge",
					"Menu Design Template",
					# their tables
					"Restaurant Card Item",
					"Restaurant Menu Course",
					"Restaurant Recipe Ingredient",
					"Restaurant Dish Ingredient",
					"Restaurant Reservation Table",
					"Restaurant Shopping List Line",
					"Restaurant Takeaway Day",
					"Restaurant Opening Hours",
					"Preparation Station Item",
					"Preparation Station Item Group",
					"Preparation Workflow Item",
					"Preparation Workflow Step",
					"Product Option Group Item",
					"Product Option Group Item Group",
					"Product Option",
					"Item Badge",
				],
				"roles": ["Restaurant Manager", "Restaurant Kitchen"],
				# What the restaurant puts on the forms of the base. Those forms hide them by themselves (hidden, or the
				# flag of the boot); declared, the list of custom fields leaves them out too
				"custom_fields": [
					["Sales Invoice", "restaurant_table"],
					["Sales Invoice", "restaurant_covers"],
					["Sales Invoice", "restaurant_beeper"],
					["Sales Invoice", "restaurant_note"],
					["Sales Invoice", "restaurant_note_name"],
					["Sales Invoice Item", "preparation_station"],
					["Item", "preparation_station"],
					["Item", "is_restaurant_supply"],
					["Item", "supply_place"],
					["Item", "dish_ingredients_section"],
					["Item", "dish_ingredients"],
					["Item", "restaurant_recipe"],
					["Item Group", "service_family"],
					["Item Group", "service_color"],
					["Item Supplier", "supply_uom"],
					["Supplier", "restaurant_purchases_section"],
					["Supplier", "order_mode"],
					["Supplier", "order_email"],
					["Supplier", "usual_delivery"],
					["Item", "custom_spice_level"],
					["Sales Invoice", "kds_status"],
					["Sales Invoice", "is_takeaway"],
					["Sales Invoice", "takeaway_number"],
					["Sales Invoice Item", "kds_status"],
					["Sales Invoice Item", "kds_batch"],
					["Sales Invoice Item", "kds_ready_qty"],
					["Sales Invoice Item", "kds_delivered_qty"],
					["Sales Invoice Item", "kds_sent_at"],
					["Sales Invoice Item", "kds_ahead"],
					["Sales Invoice Item", "kds_called_at"],
					["Sales Invoice Item", "kds_step"],
					["Sales Invoice Item", "kds_passed"],
					["Sales Invoice Item", "service_family"],
					["Sales Invoice Item", "menu_group"],
					["Sales Invoice Item", "menu_supplement"],
				],
				"reports": ["Tips by Server"],
				# The purchases and shopping pages; the till settings page is the till's, shared
				"pages": ["neoresto-purchases", "neoresto-shopping"],
				"print_formats": ["Restaurant Shopping List"],
				# The accounts of the tablets and kitchen screens (restaurant/devices.py)
				"user_patterns": ["%@devices.localhost", "%@devices.invalid"],
			},
		}
	]

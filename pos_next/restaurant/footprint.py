# //// Neoffice — added file (no upstream equivalent). What NeoResto, the restaurant's business application, owns, read by
# //// neoffice_theme's `neoffice_trade_footprint` hook so that a site that has not switched NeoResto on shows none of it
# //// (14.12.2026). The module « POS Next » is the till's as well (shared), so no module is declared: the restaurant's own
# //// kinds of document are listed. Upstream has no such hook; nothing here runs without the theme.
"""What NeoResto owns, for neoffice_theme's trade_footprint.py.

The restaurant lives in the point of sale's module, so only what is the restaurant's alone is listed: its floor, its cards
and menus, its recipes, its preparation stations, its reservations, its devices. The tips (``Restaurant Tip``), the guest
order tokens and every till doctype stay visible: the till uses them without a restaurant. The restaurant's custom
fields on the base's forms already hide themselves with the flag of the boot (their ``depends_on``), one writer, so none
is declared. Hidden, never deleted: it all comes back with ``neoresto_active``. Plain data.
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
				"reports": ["Tips by Server"],
				# The purchases and shopping pages; the till settings page is the till's, shared
				"pages": ["neoresto-purchases", "neoresto-shopping"],
				"print_formats": ["Restaurant Shopping List"],
				# The accounts of the tablets and kitchen screens (restaurant/devices.py)
				"user_patterns": ["%@devices.invalid"],
			},
		}
	]

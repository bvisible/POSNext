# //// Neoffice — added file (no upstream equivalent). Where the seats stand around a table on the floor plan (asked on 20.12.2026: « quand on n'a qu'une table pour deux, il faudrait
# //// mettre les deux points l'un en face de l'autre […] des tables à 4 ou 6, c'est vraiment 2 en dessus, 2 en dessous, ou 2 à côté […] ou avoir un choix de table, choisir dans quel sens on le veut »).
"""The side of a table its seats stand on.

A rectangular table seats its people along its sides: two facing each other for a table of two, two above and two below for a long table of four, three and three for six. The
floor plan works that out from the table's proportions (`Automatic`), and the manager can say otherwise for one table: the seats above and below, to the left and to the right, or
all around. A round table always seats its people round it, whatever is chosen.

The choice lives on the table, in the Select `seat_layout`. A site that has not run `bench migrate` since it came has no such column: every table is `Automatic` there.
"""

import frappe
from frappe import _

FIELD = "seat_layout"
AUTOMATIC = "Automatic"
# The values stored, in the order the floor plan offers them (the words people read are translated by the till)
CHOICES = (AUTOMATIC, "Top and bottom", "Left and right", "All around")


def has_column() -> bool:
	"""Whether the site has the Select on its tables (the code can be updated before the site is migrated)."""
	return bool(frappe.db.has_column("Restaurant Table", FIELD))


def fields() -> list[str]:
	"""The field to read with a table to know where its seats stand (none on a site not migrated yet)."""
	return [FIELD] if has_column() else []


def of(value) -> str:
	"""What a table stored, as the floor plan reads it: nothing stored is `Automatic`."""
	return value if value in CHOICES else AUTOMATIC


def checked(value) -> str:
	"""A choice sent by the floor plan's editor, or a refusal when it is none of the four."""
	if value not in CHOICES:
		frappe.throw(
			_("The seats of a table stand on one of: {0}").format(", ".join(_(choice) for choice in CHOICES)),
			frappe.ValidationError,
		)
	return value

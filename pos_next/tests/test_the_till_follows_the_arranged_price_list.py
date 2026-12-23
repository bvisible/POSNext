# //// Neoffice — added file (no upstream equivalent)
"""The till of a business that arranged its price list (pos_next/arranged_list.py): its filter and its catalogue follow the list the hook gives,
and a till without a list keeps the groups and the order it had. What the list is made of belongs to the app that keeps it: here a hook of the
test's own answers."""

from unittest import mock

import frappe
from frappe.tests.utils import FrappeTestCase

from pos_next import arranged_list
from pos_next.api import items

TILL = "_Test Arranged Till"
HAIR, WOMEN, MEN, CARE = "_Test AL Hair", "_Test AL Women", "_Test AL Men", "_Test AL Care"
LIST = {
	"groups": [
		{
			"item_group": CARE,
			"label": "Care",
			"color": "",
			"unfiled": False,
			"groups": [CARE],
			"items": {"_Test AL Mask": [0, 20]},
			"children": [],
		},
		{
			"item_group": HAIR,
			"label": "Hair",
			"color": "",
			"unfiled": False,
			"groups": [HAIR],
			"items": {},
			"children": [
				{"item_group": WOMEN, "label": "Women", "color": "#EC4899", "groups": [WOMEN]},
				{"item_group": MEN, "label": "Men", "color": "#3B82F6", "groups": [MEN]},
			],
		},
		{
			"item_group": "_Test AL Services",
			"label": "",
			"color": "",
			"unfiled": True,
			"groups": ["_Test AL Services"],
			"items": {},
			"children": [],
		},
	],
	"position_field": None,
}


def the_list(pos_profile):
	return LIST


def no_list(pos_profile):
	return None


def a_broken_list(pos_profile):
	raise RuntimeError("the app that keeps the list is broken")


class TestTheTillFollowsTheArrangedPriceList(FrappeTestCase):
	def setUp(self):
		arranged_list._clear()
		self.addCleanup(arranged_list._clear)

	def answered_by(self, *functions):
		"""The till of a site whose hook is answered by these functions."""
		paths = [f"{__name__}.{function.__name__}" for function in functions]
		real = frappe.get_hooks

		def hooks(hook=None, *args, **kwargs):
			return paths if hook == arranged_list.HOOK else real(hook, *args, **kwargs)

		self.enterContext(mock.patch.object(frappe, "get_hooks", side_effect=hooks))

	def test_a_till_without_a_list_keeps_its_groups_and_its_order(self):
		self.answered_by(no_list)
		self.assertIsNone(arranged_list.categories(TILL, [{"item_group": "Shoes"}]))
		self.assertEqual(arranged_list.order_by(TILL), (None, []))

	def test_a_broken_list_does_not_stop_the_till(self):
		self.answered_by(a_broken_list)
		with mock.patch.object(frappe, "log_error") as logged:
			self.assertIsNone(arranged_list.of_the_till(TILL))
		logged.assert_called_once()

	def test_the_filter_is_the_categories_in_their_order_then_the_groups_the_list_does_not_know(self):
		self.answered_by(no_list, the_list)
		own = [
			{"item_group": "Kitchen", "child_groups": []},
			{"item_group": HAIR, "child_groups": [WOMEN, MEN]},
		]
		found = arranged_list.categories(TILL, own)
		self.assertEqual([row["item_group"] for row in found], [CARE, HAIR, "=_Test AL Services", "Kitchen"])
		hair = found[1]
		self.assertEqual(hair["child_groups"], [HAIR, WOMEN, MEN])
		self.assertEqual([section["label"] for section in hair["sections"]], ["", "Women", "Men"])
		self.assertEqual(found[0]["items"], {"_Test AL Mask": [0, 20]})

	def test_the_list_is_kept_until_it_changes(self):
		self.answered_by(the_list)
		self.assertIsNotNone(arranged_list.of_the_till(TILL))
		with mock.patch.dict(LIST, {"groups": []}):
			self.assertIsNotNone(arranged_list.of_the_till(TILL))
			with mock.patch.object(frappe, "publish_realtime"):
				arranged_list.forget()
			self.assertIsNone(arranged_list.of_the_till(TILL))

	def test_the_open_tills_are_told(self):
		tills = frappe.get_all("POS Profile", filters={"disabled": 0}, pluck="name")
		with mock.patch.object(frappe, "publish_realtime") as told:
			arranged_list.forget()
		self.assertEqual([call.args[1]["pos_profile"] for call in told.call_args_list], tills)
		for call in told.call_args_list:
			self.assertEqual(call.args[1]["change_type"], arranged_list.CHANGED)
			self.assertTrue(call.kwargs["after_commit"])

	def test_the_catalogue_reads_title_after_title(self):
		self.answered_by(the_list)
		sql, values = arranged_list.order_by(TILL)
		self.assertEqual(sql.count("%s"), len(values))
		self.assertEqual(values, [CARE, HAIR, WOMEN, MEN, "_Test AL Services"])
		rows = frappe.db.sql(
			f"""SELECT i.name FROM (
				SELECT 'beard' AS name, %s AS item_group UNION ALL SELECT 'cut', %s UNION ALL SELECT 'towel', 'Kitchen'
				UNION ALL SELECT 'mask', %s
			) i GROUP BY i.name, i.item_group ORDER BY {sql}""",
			(MEN, WOMEN, CARE, *values),
			pluck=True,
		)
		self.assertEqual(rows, ["mask", "cut", "beard", "towel"])

	def test_a_name_that_is_no_field_never_reaches_the_query(self):
		self.answered_by(the_list)
		for wrong in ("name`; DROP TABLE x; --", "Item Group", "no_such_field", 5):
			with mock.patch.dict(LIST, {"position_field": wrong}):
				arranged_list._clear()
				self.assertNotIn("MIN(", arranged_list.order_by(TILL)[0])

	def test_the_articles_filed_nowhere_are_asked_for_alone(self):
		root = frappe.db.get_value("Item Group", {"is_group": 1, "lft": 1}, "name")
		self.assertGreater(len(items._get_item_group_with_descendants(root)), 1)
		self.assertEqual(items._get_item_group_with_descendants("=" + root), [root])
		self.assertIsNone(arranged_list.group_alone(root))

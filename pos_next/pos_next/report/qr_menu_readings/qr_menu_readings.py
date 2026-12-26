# //// Neoffice — added file (no upstream equivalent). How many people read the restaurant's menu by its QR code, day by day (asked on 26.12.2026:
# //// « ce serait intéressant de l'avoir dans les stats »). It reads the days pos_next.restaurant.menu_readings counts, through `get_list`, so a
# //// reader sees what the doctype lets him see.
import frappe
from frappe import _
from frappe.utils import add_days, date_diff, formatdate, getdate, nowdate

READINGS = "Restaurant Menu Reading"


def execute(filters=None):
	filters = frappe._dict(filters or {})
	rows = get_data(filters)
	return get_columns(), rows, None, get_chart(rows), get_summary(rows)


def get_columns():
	return [
		{"fieldname": "reading_date", "label": _("Day"), "fieldtype": "Date", "width": 140},
		{"fieldname": "people", "label": _("People"), "fieldtype": "Int", "width": 120},
		{"fieldname": "readings", "label": _("Times the menu was read"), "fieldtype": "Int", "width": 200},
	]


def get_data(filters):
	"""One line per day of the period, the last one first. A day nobody opened the menu says zero, from the first day ever counted: before it,
	nothing was counted, which is not the same as nobody."""
	of_whom = {"restaurant": filters.restaurant} if filters.get("restaurant") else {}
	first = frappe.get_list(
		READINGS, filters=of_whom, fields=["reading_date"], order_by="reading_date asc", limit_page_length=1
	)
	if not first:
		return []
	start = max(getdate(filters.get("from_date") or add_days(nowdate(), -29)), first[0].reading_date)
	end = min(getdate(filters.get("to_date") or nowdate()), getdate(nowdate()))
	days = {
		getdate(add_days(end, -back)): {"people": 0, "readings": 0}
		for back in range(date_diff(end, start) + 1)
	}
	for row in frappe.get_list(
		READINGS,
		filters={**of_whom, "reading_date": ["between", [start, end]]},
		fields=["reading_date", "people", "readings"],
		limit_page_length=0,
	):
		days[row.reading_date]["people"] += row.people
		days[row.reading_date]["readings"] += row.readings
	return [{"reading_date": day, **counted} for day, counted in days.items()]


def get_chart(rows):
	if not rows:
		return None
	in_time = rows[::-1]
	return {
		"data": {
			# The day and its month: the desk cuts a whole date to « 26-12- … » under the bars
			"labels": [formatdate(row["reading_date"], "dd.MM") for row in in_time],
			"datasets": [{"name": _("People"), "values": [row["people"] for row in in_time]}],
		},
		"type": "bar",
		# The signal of the house (design system, `--series-hi`), as the charts of the desk's « Rapports » tab
		"colors": ["#F55D1A"],
	}


def get_summary(rows):
	"""The people of today, those of each day of the period added up, and every time the menu was opened."""
	if not rows:
		return []
	today = next((row["people"] for row in rows if row["reading_date"] == getdate(nowdate())), 0)
	return [
		{"label": _("People today"), "value": today, "datatype": "Int"},
		{
			"label": _("People over the period"),
			"value": sum(row["people"] for row in rows),
			"datatype": "Int",
		},
		{
			"label": _("Times the menu was read"),
			"value": sum(row["readings"] for row in rows),
			"datatype": "Int",
		},
	]

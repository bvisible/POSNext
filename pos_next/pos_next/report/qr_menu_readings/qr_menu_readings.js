// //// Neoffice — added file (no upstream equivalent). How many people read the menu by its QR code, day by day (26.12.2026).
frappe.query_reports["QR Menu Readings"] = {
	filters: [
		{
			fieldname: "from_date",
			label: __("From Date"),
			fieldtype: "Date",
			default: frappe.datetime.add_days(frappe.datetime.get_today(), -29),
			reqd: 1,
		},
		{
			fieldname: "to_date",
			label: __("To Date"),
			fieldtype: "Date",
			default: frappe.datetime.get_today(),
			reqd: 1,
		},
		{
			fieldname: "restaurant",
			label: __("Restaurant"),
			fieldtype: "Link",
			options: "Restaurant",
		},
	],
};

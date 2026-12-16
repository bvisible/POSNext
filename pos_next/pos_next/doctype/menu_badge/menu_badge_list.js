//// Neoffice — added file (no upstream equivalent). A badge's `icon` is the name of a file of the app's own pictures
//// (`public/icons/badges`), not an address: the list showed the name, or a broken picture where the table of the list draws
//// whatever ends like one. In a list, the formatter of the field draws the picture from where it is served. In the report view,
//// whose table draws a picture from the value itself, the cell is given the picture's address (the theme's `report_cell`).
(() => {
	const file = (value) => Boolean(value) && /^[\w-]+\.(?:svg|png)$/.test(value);
	const address = (value) => `/assets/pos_next/icons/badges/${value}`;
	const badge_icon = (value) => {
		if (!file(value)) return frappe.utils.escape_html(value || "");
		return `<img src="${address(
			value
		)}" alt="${value}" style="height: 22px; width: 22px; object-fit: contain;">`;
	};
	const df = frappe.meta.docfield_map["Menu Badge"]?.icon;
	if (df) df.formatter = badge_icon;

	frappe.listview_settings["Menu Badge"] = Object.assign(
		frappe.listview_settings["Menu Badge"] || {},
		{
			report_cell: (fieldname, value) =>
				fieldname === "icon" && file(value) ? address(value) : undefined,
		}
	);
})();

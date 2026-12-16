//// Neoffice — added file (no upstream equivalent). A badge's `icon` is the name of a file of the app's own pictures
//// (`public/icons/badges`), not an address: the list showed the name, or a broken picture where the table of the list draws
//// whatever ends like one. The formatter of the field draws the picture from where it is served, for a list and for its report view.
(() => {
	const badge_icon = (value) => {
		if (!value || !/^[\w-]+\.(?:svg|png)$/.test(value))
			return frappe.utils.escape_html(value || "");
		return `<img src="/assets/pos_next/icons/badges/${value}" alt="${value}" style="height: 22px; width: 22px; object-fit: contain;">`;
	};
	const df = frappe.meta.docfield_map["Menu Badge"]?.icon;
	if (df) df.formatter = badge_icon;
})();

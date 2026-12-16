//// Neoffice — added file (no upstream equivalent). The picture of a badge, shown under the name of its file: the form said
//// « gluten.svg » and nothing else, so nobody could tell which picture a badge carries (see menu_badge_list.js).
frappe.ui.form.on("Menu Badge", {
	refresh: (frm) => show_badge_picture(frm),
	icon: (frm) => show_badge_picture(frm),
});

function show_badge_picture(frm) {
	const value = frm.doc.icon || "";
	const picture = /^[\w-]+\.(?:svg|png)$/.test(value)
		? `<img src="/assets/pos_next/icons/badges/${value}" alt="" style="height: 40px; width: 40px; object-fit: contain;">`
		: "";
	frm.set_df_property("icon", "description", picture);
}

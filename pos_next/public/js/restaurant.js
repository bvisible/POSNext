//// Neoffice — added file (no upstream equivalent)
// The restaurant's sheet was one long column of long explanations (asked on 2026-12-16): each explanation goes behind a
// bulb beside its label (the theme's add_icon_help). The two lines that say what is made by itself stay written.
(function () {
	const WRITTEN = ["tip_item", "tip_account"];
	const LAYOUT = ["Section Break", "Tab Break", "Column Break", "HTML"];

	function bulbs(frm) {
		if (typeof add_icon_help !== "function") return;
		frm.meta.fields.forEach((df) => {
			const field = frm.fields_dict[df.fieldname];
			if (!field || !df.description || WRITTEN.includes(df.fieldname) || LAYOUT.includes(df.fieldtype)) return;
			add_icon_help([df.fieldname], null, __(df.description), false, frm.$wrapper);
			// Hidden only where the bulb found its label: an explanation is never lost
			if (field.$wrapper.find("i.help_circle").length) field.$wrapper.find(".help-box").addClass("hide");
		});
	}

	frappe.ui.form.on("Restaurant", { refresh: bulbs });
})();

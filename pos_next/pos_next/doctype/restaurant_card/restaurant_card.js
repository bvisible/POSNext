//// Neoffice — added file (no upstream equivalent). Desk form script for the Restaurant Card we
//// added: it blanks the price cell of Category rows in the items grid and resets price/item/menu
//// when a row is switched to Category. Frappe's grid renders the stored value whatever the row
//// type, so a category header kept showing a leftover price; the server-side validate() cleans the
//// data but not what an already-open form displays (2739503f, 2026-03-22 "hide price display for
//// Category rows via client script formatter"; the working selector is data-fieldname, not
//// data-field — 02c411c0, same day).
frappe.ui.form.on("Restaurant Card", {
	refresh: function (frm) {
		setTimeout(function () {
			hide_category_prices(frm);
		}, 200);
		// //// Neoffice — order what the card sells, and what its dishes are made of (22.12.2026)
		if (!frm.is_new() && frappe.model.can_write("Restaurant Shopping List")) {
			frm.add_custom_button(__("Order from the card"), function () {
				frappe.require("/assets/pos_next/js/card_order.js?v=1", function () {
					pos_next.card_order.open({ card: frm.doc.name });
				});
			});
		}
		// //// Neoffice — the sheet with the QR code of the public menu, to print and stand on the tables. It is on the
		// //// card that guests read (the restaurant's guest menu); the server says what to set first when this card is
		// //// not yet that one, in a window. The PDF opens in the browser's viewer, from which any printer, a tablet's
		// //// included, is chosen. The tab is opened at once, inside the click, so that no pop-up blocker refuses it.
		if (!frm.is_new()) {
			frm.add_custom_button(__("Print the menu QR"), function () {
				var tab = window.open("", "_blank");
				frappe.call({
					method: "pos_next.api.menu_pdf.get_menu_qr_blocker",
					args: { card_name: frm.doc.name },
					callback: function (r) {
						if (r.message) {
							if (tab) tab.close();
							frappe.msgprint({
								title: __("The menu QR cannot be printed yet"),
								message: r.message,
								indicator: "orange",
							});
							return;
						}
						var url = frappe.urllib.get_full_url(
							"/api/method/pos_next.api.menu_pdf.generate_menu_qr_pdf?card_name=" +
								encodeURIComponent(frm.doc.name)
						);
						if (tab) tab.location = url;
						else window.open(url);
					},
					error: function () {
						if (tab) tab.close();
					},
				});
			});
		}
	},
	onload: function (frm) {
		setTimeout(function () {
			hide_category_prices(frm);
		}, 500);
	},
});

function hide_category_prices(frm) {
	if (!frm.fields_dict.items || !frm.fields_dict.items.grid) return;
	frm.fields_dict.items.grid.grid_rows.forEach(function (row) {
		if (row.doc.item_type === "Category") {
			$(row.row).find('[data-fieldname="price"] .static-area').html("");
		}
	});
}

frappe.ui.form.on("Restaurant Card Item", {
	item_type: function (frm, cdt, cdn) {
		var row = locals[cdt][cdn];
		if (row.item_type === "Category") {
			frappe.model.set_value(cdt, cdn, "price", 0);
			frappe.model.set_value(cdt, cdn, "item", null);
			frappe.model.set_value(cdt, cdn, "menu", null);
		}
		setTimeout(function () {
			hide_category_prices(frm);
		}, 300);
	},
	items_add: function (frm) {
		setTimeout(function () {
			hide_category_prices(frm);
		}, 300);
	},
});

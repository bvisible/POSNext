// //// Neoffice — added file (no upstream equivalent). The desk's door to the restaurant's management screen (asked on 19.12.2026: the floor
// //// plan, the cards, the options, the workflows and the items, which only the till's side rail opened, without opening a shift). The page
// //// shows nothing of its own: it opens the till's management screen (/pos/manage), and the back button of that screen returns here.
(function () {
	"use strict";

	function open_screen() {
		window.location.href = "/pos/manage";
	}

	frappe.pages["restaurant-manage"].on_page_load = function (wrapper) {
		var page = frappe.ui.make_app_page({ parent: wrapper, title: __("Manage the restaurant"), single_column: true });
		$(page.main).html('<div class="text-muted" style="padding:24px">' + __("Opening...") + "</div>");
		open_screen();
	};
})();

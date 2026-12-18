//// Neoffice — added file (no upstream equivalent). The card editor shows the card as the till does (asked on 18.12.2026: « voir la carte affichée comme elle est dans la caisse »).
//// The till draws its tiles from the rows the server lists for it; the editor holds the raw rows of the card and, beside them, what it knows of each dish
//// (`get_card_items_extra`): this turns the one into the other, so that the same components draw both.

/**
 * The rows of a card in the editor, as the till gets them: the disabled dishes left out (the till sells none), and each dish or menu with the name, the picture, the
 * colours and the global price the till draws a tile from. The rows given are not changed.
 * @param {Array<Object>} rows - The rows of the card as the editor holds them (Category, Item, Menu), unsaved edits included
 * @param {(row: Object) => Object|undefined} extraOf - What the editor knows of the item or the menu of a row
 * @returns {Array<Object>}
 */
export function rowsAsTheTillGetsThem(rows, extraOf = () => undefined) {
	return (rows || [])
		.filter((row) => !row.disabled)
		.map((row) => {
			if (row.item_type === "Category") return row;
			const extra = extraOf(row) || {};
			const name = row.item_name || extra.item_name || row.label || "";
			return {
				...row,
				item_name: name,
				...(row.item_type === "Menu"
					? { menu_name: extra.item_name || row.label || "" }
					: {}),
				image: extra.image || row.image || "",
				custom_color: extra.custom_color || "",
				service_color: extra.service_color || "",
				default_price: extra.default_price || 0,
			};
		});
}

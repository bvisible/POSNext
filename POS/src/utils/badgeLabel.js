//// Neoffice — added file (no upstream equivalent). The name of a menu badge (an allergen, a diet, a quality) as the till writes it. The badges are data seeded in English
//// (fixtures/menu_badge.json): the item panel and the card editor wrote them as they stand, « Celery », « Tree Nuts », « Lactose Free », next to French headings (product owner, 13.12.2026:
//// « allergènes… à traduire »). Their French and other names are entries of the app's catalogue under this context, the one the public menu reads them with (api/public_menu.py BADGE_CONTEXT);
//// a badge that a restaurant added itself has no entry and stays as it was typed.

export const BADGE_CONTEXT = "Menu Badge";

/** The name of a badge in the language of the till. */
export function badgeLabel(badge) {
	const name = badge?.badge_name || badge?.name || "";
	return name ? __(name, null, BADGE_CONTEXT) : "";
}

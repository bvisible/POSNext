//// Neoffice — added file (no upstream equivalent).
// The texts of an item as a screen changes them (asked on 19.12.2026): its description, and the web shop's short and long descriptions on the
// sites that have them. The item holds them; a screen shows what the item says and sends only what the person changed, so that a save of
// something else (a price, a group) never rewrites a text the person did not touch.

export const TEXT_KEYS = ["description", "short_description", "long_description"];

// The texts of an answer of the server, always all three, always text
export function textsOf(data = {}) {
	return {
		description: String(data?.description || ""),
		short_description: String(data?.short_description || ""),
		long_description: String(data?.long_description || ""),
	};
}

// What a screen sends of its texts: those that differ from what the item said when the screen read it, and the web shop's two only where
// the site has them
export function changedTexts(form = {}, original = {}, hasWebshopTexts = false) {
	const changed = {};
	for (const key of TEXT_KEYS) {
		if (key !== "description" && !hasWebshopTexts) continue;
		const now = String(form?.[key] || "");
		if (now !== String(original?.[key] || "")) changed[key] = now;
	}
	return changed;
}

// A form without its texts: they are sent apart, by changedTexts
export function withoutTexts(form = {}) {
	const rest = { ...form };
	for (const key of TEXT_KEYS) delete rest[key];
	return rest;
}

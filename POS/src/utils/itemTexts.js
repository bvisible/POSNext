//// Neoffice — added file (no upstream equivalent).
// The text of an item as a screen changes it (asked on 19.12.2026): its description. The item holds it; a screen shows what the item says and
// sends it only when the person changed it, so that a save of something else (a price, a group) never rewrites a text the person did not touch.
// The web shop's own descriptions belong to the shop: no screen of the till shows or sends them.

export const TEXT_KEYS = ["description"];

// The texts of an answer of the server, always text
export function textsOf(data = {}) {
	return { description: String(data?.description || "") };
}

// What a screen sends of its texts: those that differ from what the item said when the screen read it
export function changedTexts(form = {}, original = {}) {
	const changed = {};
	for (const key of TEXT_KEYS) {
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

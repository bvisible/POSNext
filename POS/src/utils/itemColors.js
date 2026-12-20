//// Neoffice — added file (no upstream equivalent). A restaurant sells dishes that have no photo, so the item grid needs a colour to tell tiles apart: the swatches the card editor
//// offers for Item.custom_color (and for the colour of a family of dishes), plus the contrast test that decides ink or white label text (26f5a3f1, 2026-03-25 "add image and color
//// support for items in POS restaurant"). The palette was 10 swatches, two of them the same clay (e4769383 had swept the old Blue and Indigo into the design system's clay): asked on
//// 20.12.2026 (« un choix de couleur un peu plus important »), it is now 14 hues in three tones, light, medium and deep, 42 swatches, every one of which a label reads on at 4.5:1 or more
//// (itemColorsLabelReads.spec.js), and the manager may type any other colour (`normalizeColor`). The clay and the sand are the design system's own ramps (tokens/colors.css); the other
//// hues are the saturated hues the grid already carried.
// Predefined color palette for item display in POS grid, as a grid: one column per hue, light / medium / deep from the top
export const ITEM_COLOR_HUES = [
	{ name: "Red", tones: ["#FCA5A5", "#EF4444", "#B91C1C"] },
	{ name: "Orange", tones: ["#FDBA74", "#F97316", "#C2410C"] },
	{ name: "Amber", tones: ["#FCD34D", "#F59E0B", "#B45309"] },
	{ name: "Yellow", tones: ["#FDE047", "#EAB308", "#A16207"] },
	{ name: "Lime", tones: ["#BEF264", "#84CC16", "#4D7C0F"] },
	{ name: "Green", tones: ["#86EFAC", "#22C55E", "#15803D"] },
	{ name: "Teal", tones: ["#5EEAD4", "#14B8A6", "#0F766E"] },
	{ name: "Sky", tones: ["#7DD3FC", "#0EA5E9", "#0369A1"] },
	{ name: "Blue", tones: ["#93C5FD", "#3B82F6", "#1D4ED8"] },
	{ name: "Indigo", tones: ["#A5B4FC", "#4F46E5", "#4338CA"] },
	{ name: "Purple", tones: ["#D8B4FE", "#A855F7", "#7E22CE"] },
	{ name: "Pink", tones: ["#F9A8D4", "#EC4899", "#BE185D"] },
	{ name: "Clay", tones: ["#E9C5A4", "#D68A59", "#7E4523"] },
	{ name: "Sand", tones: ["#DCD4C7", "#6F665A", "#3A342C"] },
]

// The same swatches in one list, row by row: light, medium, deep
export const ITEM_COLOR_PALETTE = [0, 1, 2].flatMap((tone) => ITEM_COLOR_HUES.map((hue) => ({ hex: hue.tones[tone], name: hue.name })))

// A colour as the till keeps it: a strict #RRGGBB in capitals, "" for anything else (a short #FFF, a name, a style)
export function normalizeColor(value) {
	const text = String(value ?? "").trim()
	return /^#[0-9a-fA-F]{6}$/.test(text) ? text.toUpperCase() : ""
}

// Whether the colour is one of the swatches of the palette (a colour typed by hand is not)
export function isInPalette(value) {
	const hex = normalizeColor(value)
	return Boolean(hex) && ITEM_COLOR_PALETTE.some((swatch) => swatch.hex.toUpperCase() === hex)
}

//// Neoffice — the label of a tile reads on the colour the manager picked (neoffice-maintenance#3222, follow-up). The BT.601 test above said « light » only over 0.6, so a
//// mid-tone colour (red 500, #EF4444) kept a white label at 3.8:1. The test is the contrast itself now: the ink of the design system (#141414) where it reads at
//// least as well as white does, white where white reads better: every swatch of the palette reaches 4.5:1 that way (a colour of another hue the manager types in may not: the better of the two is still the one).
// Returns true if the dark ink reads at least as well as white on this colour (WCAG contrast of each)
const INK_LUMINANCE = 0.007 // #141414, the design system's ink
export function isLightColor(hex) {
	if (!hex || hex.length < 7) return true
	const channel = (at) => {
		const v = Number.parseInt(hex.slice(at, at + 2), 16) / 255
		return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
	}
	const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
	const withInk = (luminance + 0.05) / (INK_LUMINANCE + 0.05)
	const withWhite = 1.05 / (luminance + 0.05)
	return withInk >= withWhite
}

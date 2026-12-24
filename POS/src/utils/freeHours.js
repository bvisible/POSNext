//// Neoffice — added file (no upstream equivalent). What a free hour does to the day it is taken in (23.12.2026): no gap, a gap another appointment can take, a gap too short for any. The site says
//// which (`fit`, `lost_minutes` of a free slot); the last one is a warning, not a refusal. The colour never says it alone: a dot (full, half, empty) and words go with it. The desk's booking window
//// says it in the same words and with the same dots (neoffice_theme, free_hours.js).
import { hourOf } from "@/utils/appointments";

export const FITS = ["tight", "usable", "lost"];
const NEAREST = 3;

/** The tint and the text of an hour, by what it does to the day; the plain one where the site does not say. */
export const TINTS = {
	tight: "border-transparent bg-green-50 text-green-800 dark:bg-green-400/15 dark:text-green-100",
	usable: "border-transparent bg-orange-50 text-orange-800 dark:bg-orange-400/15 dark:text-orange-100",
	lost: "border-transparent bg-red-50 text-red-800 dark:bg-red-400/15 dark:text-red-100",
	"": "border-gray-300 dark:border-gray-600",
};

/** The word of the line under the hours. */
export function meaningOf(fit) {
	if (fit === "tight") return __("No gap", null, "Free hours");
	if (fit === "usable") return __("Gap still usable", null, "Free hours");
	return fit === "lost" ? __("Gap lost", null, "Free hours") : "";
}

/** What one hour does to the day, in a few words; empty where the site does not say. */
export function saidOf(slot) {
	if (slot?.fit === "tight") return __("No gap in the day.", null, "Free hours");
	if (slot?.fit === "usable")
		return __("It leaves a gap another appointment can take.", null, "Free hours");
	return slot?.fit === "lost"
		? __("It leaves {0} min nobody can book.", [slot.lost_minutes], "Free hours")
		: "";
}

const minuteOf = (slot) => {
	const hour = hourOf(slot.starts_at);
	return Number(hour.slice(0, 2)) * 60 + Number(hour.slice(3, 5));
};

/** The same, and the closest hours without a gap when this one loses some. */
export function sentenceOf(slot, slots = []) {
	const said = saidOf(slot);
	if (slot?.fit !== "lost") return said;
	const away = (other) => Math.abs(minuteOf(other) - minuteOf(slot));
	const hours = slots
		.filter((other) => other.fit === "tight")
		.sort((a, b) => away(a) - away(b))
		.slice(0, NEAREST)
		.map((other) => hourOf(other.starts_at))
		.sort();
	return hours.length
		? `${said} ${__("Without a gap: {0}.", [[...new Set(hours)].join(", ")], "Free hours")}`
		: said;
}

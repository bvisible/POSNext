//// Neoffice — added file (no upstream equivalent). The place of each payment key, kept with the copy the till sells from when the site does not answer (reported on 26.12.2026: cash and card
//// changed places in the middle of a service). IndexedDB gives rows back in the order of their key, which is the method's name: the copy put the keys in the order of the alphabet, where the
//// office had chosen another one. The place is a field of the copy alone (it is no index, so the device's database keeps its version).

/** The methods as the copy keeps them: each with its place in the list the site gave. */
export function withTheirPlaces(methods) {
	return methods.map((method, place) => ({ ...method, place }));
}

/** The rows of the copy in the order the site gave. A copy written before the places were kept has none: the till's own method then stands first, as it nearly always does. */
export function inTheirPlaces(rows) {
	const placeOf = (row) => row.place ?? (Number(row.default) ? -1 : rows.length);
	return [...rows].sort((one, other) => placeOf(one) - placeOf(other));
}

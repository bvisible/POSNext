//// Neoffice — added file (no upstream equivalent). The amounts of a closing are entered one after the other (22.12.2026): Enter goes to the
//// next field still empty, and the closing button, grey while an amount is missing, goes to the first one when it is pressed.

/**
 * Puts the caret in the next count field still empty.
 * @param {ParentNode} root - what holds the fields (each carries `data-count-field`)
 * @param {HTMLElement} [after] - the field just filled: the search starts below it, then comes back to the top
 * @returns {boolean} false when nothing is left to enter
 */
export function focusNextToEnter(root, after = null) {
	const fields = [...(root?.querySelectorAll("[data-count-field]") || [])];
	const from = fields.indexOf(after) + 1;
	const field = [...fields.slice(from), ...fields.slice(0, from)].find(
		(candidate) => candidate.value === "" && !candidate.disabled
	);
	if (!field) return false;
	field.scrollIntoView?.({ block: "center" });
	field.focus();
	return true;
}

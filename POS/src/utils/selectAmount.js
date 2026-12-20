//// Neoffice — added file (no upstream equivalent). Entering a count field selects its whole content (20.12.2026), so that the first figure
//// typed replaces what was there and the caret is never left in the middle of the figures. Deferred to the next tick: on a mouse click
//// the caret is placed when the button goes up, after the focus, which would undo a synchronous select(). The same as the closing of
//// one session does for its own fields.
export function selectAmount(event) {
	const field = event.target;
	setTimeout(() => {
		try {
			field.select();
		} catch {
			// some inputs do not support select(): nothing to do
		}
	}, 0);
}

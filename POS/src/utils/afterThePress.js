// //// Neoffice — added file (no upstream equivalent). A field that closes when the focus leaves it moves what stands after it, under the very press that took the focus away: between the mouse going
// //// down and up, or before the click of a finger. The button aimed at is no longer there and the click is lost (seen on 25.12.2026 in the steps of a station). What is given here is done once the
// //// press is over, its click included.
let down = false
let waiting = []

function over() {
	down = false
	const acts = waiting
	waiting = []
	// The click follows the end of the press in the same breath
	for (const act of acts) setTimeout(act)
}

if (typeof document !== "undefined") {
	document.addEventListener("pointerdown", () => { down = true }, true)
	for (const end of ["pointerup", "pointercancel"]) document.addEventListener(end, over, true)
}

export function afterThePress(act) {
	// A finger takes the focus away once it is lifted, its press and its click together
	if (down) waiting.push(act)
	else setTimeout(act)
}

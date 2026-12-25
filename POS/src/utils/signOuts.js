//// Neoffice — added file (no upstream equivalent). How many times somebody has signed out of this page. The page stays when a person leaves, and so does what it was reading for her: a long
//// reading notes the number when it begins, and stops where it is once the number has moved. Asked on in nobody's name, the rest was refused by the site (403, 25.12.2026).
let count = 0

export const signOuts = () => count

/** Said by the sign-out (utils/sessionCleanup.js), before anything else. */
export const tellOfASignOut = () => {
	count += 1
}

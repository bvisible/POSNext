//// Neoffice — added file (no upstream equivalent). The icon of a mode of payment in the closing (20.12.2026): upstream's function of the
//// closing dialog, taken out so that the closing of one session and the closing of every session draw the same icon.
//// Neoffice — 22.12.2026: upstream reads the English name of the mode, so « Espèce » and « Carte de crédit » fell on the grey bag of money.
//// The cash is told by its type (the server's word, `isCash`), a card by its French names too; `terminal` says that the amount to
//// count is the total a card terminal prints. The tile is pale, so that the drawing is seen on it.

export function getPaymentIcon(method, isCash = false) {
	const methodLower = String(method || "").toLowerCase();

	if (isCash || methodLower.includes("cash") || methodLower.startsWith("espèce")) {
		return { icon: "💵", color: "bg-green-100" };
	} else if (/gift|cadeau/.test(methodLower)) {
		return { icon: "🎁", color: "bg-pink-100" };
	} else if (/card|carte|credit|crédit|debit|débit|terminal/.test(methodLower)) {
		// « On credit » is no terminal: only a card, or a mode named after its terminal
		return {
			icon: "💳",
			color: "bg-blue-100",
			terminal: /card|carte|terminal/.test(methodLower),
		};
	} else if (/mobile|wallet|upi|phone|twint/.test(methodLower)) {
		return { icon: "📱", color: "bg-purple-100" };
	} else if (/bank|banque|transfer|virement/.test(methodLower)) {
		return { icon: "🏦", color: "bg-indigo-100" };
	} else if (/cheque|check|chèque/.test(methodLower)) {
		return { icon: "📝", color: "bg-yellow-100" };
	} else {
		return { icon: "💰", color: "bg-gray-100" };
	}
}

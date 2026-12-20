//// Neoffice — added file (no upstream equivalent). The icon of a mode of payment in the closing (20.12.2026): upstream's function of the
//// closing dialog, taken out unchanged so that the closing of one session and the closing of every session draw the same icon.

export function getPaymentIcon(method) {
	const methodLower = method.toLowerCase();

	if (methodLower.includes("cash")) {
		return { icon: "💵", color: "bg-green-500" };
	} else if (
		methodLower.includes("card") ||
		methodLower.includes("credit") ||
		methodLower.includes("debit")
	) {
		return { icon: "💳", color: "bg-blue-500" };
	} else if (
		methodLower.includes("mobile") ||
		methodLower.includes("wallet") ||
		methodLower.includes("upi") ||
		methodLower.includes("phone")
	) {
		return { icon: "📱", color: "bg-purple-500" };
	} else if (methodLower.includes("bank") || methodLower.includes("transfer")) {
		return { icon: "🏦", color: "bg-indigo-500" };
	} else if (methodLower.includes("cheque") || methodLower.includes("check")) {
		return { icon: "📝", color: "bg-yellow-500" };
	} else {
		return { icon: "💰", color: "bg-gray-500" };
	}
}

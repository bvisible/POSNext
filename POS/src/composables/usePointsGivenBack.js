//// Neoffice — added file (no upstream equivalent). What a return gives back as points (25.12.2026).
//
// A sale paid in part with points comes back in part: its part of the points, the rest in money. The server says how much, because it is what it will
// write on the credit note; the window takes it off the refund, and waits for the answer: the cashier must not hand over the whole price in the meantime.
import { ref } from "vue";

export function usePointsGivenBack(ask) {
	const amount = ref(0);
	const said = ref("");
	// "" | "asking" | "failed": in both the money to give back is not known
	const state = ref("");
	let current = "";

	function forget() {
		current = "";
		amount.value = 0;
		said.value = "";
		state.value = "";
	}

	/** `items`: [{ sales_invoice_item, qty }]. An answer that arrives after the choice has changed is dropped. */
	async function follow(invoice, items, again = false) {
		if (!invoice || !items.length) return forget();
		const question = JSON.stringify([invoice, items]);
		if (question === current && !again) return;
		current = question;
		state.value = "asking";
		try {
			const answer = await ask({ invoice_name: invoice, items: JSON.stringify(items) });
			if (current !== question) return;
			const found = answer?.message || answer || {};
			amount.value = Number(found.amount) || 0;
			said.value = found.said || "";
			state.value = "";
		} catch (error) {
			if (current !== question) return;
			console.error("Error asking for the points of a return:", error);
			amount.value = 0;
			said.value = "";
			state.value = "failed";
		}
	}

	return { amount, said, state, follow, forget };
}

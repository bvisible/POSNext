//// Neoffice — added file (no upstream equivalent). What the customer form of the till asks before it saves, said once: the star beside a field and the button read the same list.
//// A company went through on its name alone, and the site refused it afterwards: a customer is made with an e-mail, where its invoices go (27.12.2026).

/**
 * The fields the form waits for.
 * @param {{ company?: boolean, editing?: boolean }} form - whether the customer is a company, whether it exists already (an old customer may have neither phone nor e-mail: its name is enough)
 * @returns {string[]} the names of the fields
 */
export function askedFields({ company = false, editing = false }) {
	const name = company ? ["company_name"] : ["first_name", "last_name"];
	if (editing) return name;
	return company ? [...name, "email_id"] : [...name, "mobile_no", "email_id"];
}

/** Whether every field the form waits for is filled. */
export function isComplete(customer, form) {
	return askedFields(form).every((field) => String(customer[field] || "").trim());
}

/** The person typed, as the site takes it: the customer themself, or the one to ask for in a company, whose contact carries the name (nothing kept it before). */
export function personTyped(customer, { company = false }) {
	const [first, last] = [customer.first_name, customer.last_name].map((name) => String(name || "").trim());
	if (!company) return { custom_first_name: first, custom_last_name: last };
	return { custom_first_name: "", custom_last_name: "", contact_first_name: first, contact_last_name: last };
}

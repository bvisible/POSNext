//// Neoffice — added file (no upstream equivalent). What a customer has already done and bought, beside the appointment being booked at the till (23.12.2026): the rules the window follows, apart from
//// what it draws. The site words the facts (pos_next.api.appointments, `get_customer_brief`); the desk's booking window follows the same rules.

/** The most services one appointment holds: what the site takes in a chain. */
const MOST_SERVICES = 10;

/**
 * The services as the window lists them, by the family the site sells them under and in the site's order. A till whose services all stand in one family shows no family.
 * @returns {Array<{ label: string, services: object[] }>}
 */
export function servicesByFamily(services) {
	const families = [];
	for (const service of services || []) {
		const label = service.category || "";
		let family = families.find((each) => each.label === label);
		if (!family) {
			family = { label, rank: Number(service.category_rank) || 0, services: [] };
			families.push(family);
		}
		family.services.push(service);
	}
	families.sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label));
	return families.map((family) => ({
		label: families.length > 1 ? family.label : "",
		services: family.services,
	}));
}

/** The services of her last visit, to choose again in one press: only when the till books every one of them, else none. */
export function servicesOfLastTime(brief, services) {
	const codes = brief?.again?.items || [];
	const found = codes.map((code) =>
		(services || []).find((service) => service.item_code === code)
	);
	return codes.length && codes.length <= MOST_SERVICES && found.every(Boolean) ? found : [];
}

/** The choice she had last time among those of a group (`{ item }`: short, long hair), or null: nothing is put in its place. */
export function choiceOfLastTime(brief, service, group) {
	const hers = brief?.again?.variants?.[service.item_code];
	return (hers && group.choices.find((choice) => choice.item === hers)) || null;
}

/** The allergy test to do, when it concerns this appointment: whatever is booked, or once a service it is asked for is chosen. */
export function allergyToSay(brief, chosen) {
	const test = brief?.allergy;
	if (!test) return null;
	return !test.for || (chosen || []).some((code) => test.for.includes(code)) ? test : null;
}

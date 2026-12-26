//// Neoffice — added file (no upstream equivalent). Cash and card changed places in the middle of a service (reported on 26.12.2026).
//// The site gives the payment methods in the order the office chose; the copy the till sells from when the site does not answer gave them back in the order of its key, the alphabet's:
//// « Cash, Card » became « Card, Cash », under a finger that knows the place of each key and no longer reads it.
// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const call = vi.hoisted(() => vi.fn());
// The device's copy, as IndexedDB gives it: rows come in the order of the primary key, whatever the order they were written in
const rows = vi.hoisted(() => new Map());
const table = vi.hoisted(() => {
	const byKey = () => [...rows.keys()].sort().map((key) => structuredClone(rows.get(key)));
	return {
		toArray: async () => byKey(),
		bulkPut: async (list) =>
			list.forEach((row) => rows.set(row.mode_of_payment, structuredClone(row))),
		put: async () => {},
		where: (field) => ({
			equals: (value) => ({
				toArray: async () => byKey().filter((row) => row[field] === value),
				delete: async () =>
					byKey().forEach(
						(row) => row[field] === value && rows.delete(row.mode_of_payment)
					),
			}),
		}),
	};
});

vi.mock("@/utils/apiWrapper", () => ({ call }));
vi.mock("../offlineState", () => ({ offlineState: {} }));
vi.mock("../db", () => ({
	db: { payment_methods: table, transaction: async (_mode, _table, work) => work() },
	getSetting: vi.fn(),
	setSetting: vi.fn(),
}));

const { cachePaymentMethodsFromServer, getCachedPaymentMethods } = await import("../cache");
const { inTheirPlaces, withTheirPlaces } = await import("../../paymentMethodPlaces");

const CASH = { mode_of_payment: "Espèce", default: 1 };
const CARD = { mode_of_payment: "Carte de crédit", default: 0 };
const TWINT = { mode_of_payment: "TWINT", default: 0 };
const names = (methods) => methods.map((method) => method.mode_of_payment);

beforeEach(() => rows.clear());

describe("the payment methods the till keeps for a cut", () => {
	it("come back in the order the site gave them, not in the alphabet's", async () => {
		call.mockResolvedValue([CASH, TWINT, CARD]);
		await cachePaymentMethodsFromServer("Bar");

		expect(names(await getCachedPaymentMethods("Bar"))).toEqual([
			"Espèce",
			"TWINT",
			"Carte de crédit",
		]);
	});

	it("follow the office when it changes their order", async () => {
		call.mockResolvedValue([CASH, CARD]);
		await cachePaymentMethodsFromServer("Bar");
		call.mockResolvedValue([CARD, CASH]);
		await cachePaymentMethodsFromServer("Bar");

		expect(names(await getCachedPaymentMethods("Bar"))).toEqual(["Carte de crédit", "Espèce"]);
	});

	it("leave to the site what they are: the place is the copy's own", async () => {
		call.mockResolvedValue([CASH, CARD]);
		const { payment_methods: given } = await cachePaymentMethodsFromServer("Bar");

		expect(given).toEqual([CASH, CARD]);
	});
});

describe("the place of a payment method", () => {
	it("is its rank in the list the site gave", () => {
		expect(names(inTheirPlaces(withTheirPlaces([TWINT, CASH, CARD]).reverse()))).toEqual([
			"TWINT",
			"Espèce",
			"Carte de crédit",
		]);
	});

	it("is first for the till's own method in a copy written before the places were kept", () => {
		expect(names(inTheirPlaces([CARD, CASH, TWINT]))).toEqual([
			"Espèce",
			"Carte de crédit",
			"TWINT",
		]);
	});

	it("changes nothing of the list it is given", () => {
		const copy = [CARD, CASH];
		inTheirPlaces(copy);
		expect(names(copy)).toEqual(["Carte de crédit", "Espèce"]);
	});
});

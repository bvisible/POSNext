//// Neoffice — added file (no upstream equivalent). What a restaurant's service needs without its server, on the device (asked on 24.12.2026).
////
//// A database of its own, beside upstream's (utils/offline/db.js), which holds the sales that wait for the network: nothing here can lose one of them. Named after the training like the others
//// (utils/trainingBorder.js, DATABASES).
import Dexie from "dexie";
import { databaseName } from "../trainingBorder";

export const serviceDb = new Dexie(databaseName("pos_next_service"));

serviceDb.version(1).stores({
	// The last good answer of the readings that make the till what it is (utils/keptAnswers.js): {key, words, headers, at}
	answers: "&key",
});
serviceDb.version(2).stores({
	// The open orders of the tables as `open_table` answers them (utils/offline/tableOrders.js): {name, table, answer, stamp, at}
	orders: "&name, table",
	// The orders validated without the network (utils/offline/ordersToSend.js): never erased with the rest, they are nowhere else
	to_send: "&key",
});
serviceDb.version(3).stores({
	// What guests paid twice, and is to be given back (utils/offline/moneyToGiveBack.js): never erased with the rest either
	to_give_back: "&sale",
});

/** The answers kept for a cut, by person and by what was asked. */
export const answersShelf = {
	read: (key) => serviceDb.answers.get(key),
	write: (key, value) => serviceDb.answers.put({ ...value, key }),
};

const ORDERS_HEARD = "open orders last heard of";
/** The orders this page has seen paid or cancelled, and when. */
const closedAt = new Map();

/** The open orders of the tables, kept for a cut. */
export const ordersShelf = {
	/** What the device has: `{order: stamp}`. */
	stamps: async () => Object.fromEntries((await serviceDb.orders.toArray()).map(({ name, stamp }) => [name, stamp])),
	/**
	 * What the server answered: the stamp of every open order, and the orders that changed. The others were paid, or cancelled. What this till has saved, or closed, since it asked
	 * (`askedAt`) is newer than the answer, which leaves it alone.
	 */
	keep: (open, orders, askedAt) =>
		serviceDb.transaction("rw", serviceDb.orders, async () => {
			const kept = await serviceDb.orders.toArray();
			const newer = new Set(kept.filter((row) => row.at > askedAt).map(({ name }) => name));
			await serviceDb.orders.bulkDelete(kept.map(({ name }) => name).filter((name) => !(name in open) && !newer.has(name)));
			const told = Object.entries(orders).filter(([name]) => !newer.has(name) && !(closedAt.get(name) > askedAt));
			await serviceDb.orders.bulkPut(told.map(([name, { table, answer }]) => ({ name, table, answer, stamp: open[name], at: askedAt })));
		}),
	/** An order this till has just saved, as the server gave it back. */
	written: ({ name, table, answer, stamp }) => serviceDb.orders.put({ name, table, answer, stamp, at: Date.now() }),
	/** An order that was just paid here, or cancelled. */
	closed: (name) => {
		closedAt.set(name, Date.now());
		return serviceDb.orders.delete(name);
	},
	/** The server has just told all the open orders: those that did not change are the last ones too. */
	heard: (at) => serviceDb.answers.put({ key: ORDERS_HEARD, at }),
	/** The orders of a table; `at`: when they were last known to be so. */
	ofTable: async (table) => {
		const [rows, heard] = await Promise.all([serviceDb.orders.where("table").equals(table).toArray(), serviceDb.answers.get(ORDERS_HEARD)]);
		return rows.map((row) => ({ ...row, at: Math.max(row.at, heard?.at || 0) }));
	},
};

/** What guests paid twice. It outlives a sign-out: the money is still in the drawer. */
export const toGiveBackShelf = {
	all: () => serviceDb.to_give_back.toArray(),
	put: (entry) => serviceDb.to_give_back.put(entry),
	take: (sale) => serviceDb.to_give_back.delete(sale),
};

/** What was read of the server and kept for a cut goes with the person who leaves, and with the cache emptied by hand. */
export const forgetWhatIsKept = () => Promise.all([serviceDb.answers.clear(), serviceDb.orders.clear()]);

/** Where an order goes that another page of this till had kept in the place of a newer one. */
const beside = (key, send) => `${key}|${send}`;

/** The orders that wait to be sent. They outlive a sign-out: a dish the waiter took is still to be cooked. */
export const toSendShelf = {
	all: () => serviceDb.to_send.toArray(),
	/**
	 * Keeps an order in the place of the one it goes on from.
	 *
	 * @param {{ key: string, payload: { send_id: string } }} order
	 * @param {string} [replaces] - The `send_id` of the one it goes on from. Another one found there was kept by another page of this till, which nobody has heard of here: it is moved beside
	 * @returns {Promise<Object|null>} The one that was moved beside
	 */
	put: (order, replaces) =>
		serviceDb.transaction("rw", serviceDb.to_send, async () => {
			const there = await serviceDb.to_send.get(order.key);
			const send = there?.payload.send_id;
			const moved = there && send !== order.payload.send_id && send !== replaces ? { ...there, key: beside(order.key, send) } : null;
			if (moved) await serviceDb.to_send.put(moved);
			await serviceDb.to_send.put(order);
			return moved;
		}),
	/** Takes off one that has left, or was given up, wherever it was moved: never the one that took its place. */
	take: (key, send) =>
		serviceDb.transaction("rw", serviceDb.to_send, async () => {
			const there = await serviceDb.to_send.get(key);
			if (there?.payload.send_id === send) await serviceDb.to_send.delete(key);
			await serviceDb.to_send.delete(beside(key, send));
		}),
};

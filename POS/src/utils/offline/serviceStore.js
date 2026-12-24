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

/** The answers kept for a cut, by person and by what was asked. */
export const answersShelf = {
	read: (key) => serviceDb.answers.get(key),
	write: (key, value) => serviceDb.answers.put({ ...value, key }),
};

const ORDERS_HEARD = "open orders last heard of";

/** The open orders of the tables, kept for a cut. */
export const ordersShelf = {
	/** What the device has: `{order: stamp}`. */
	stamps: async () => Object.fromEntries((await serviceDb.orders.toArray()).map(({ name, stamp }) => [name, stamp])),
	/** What the server answered: the stamp of every open order, and the orders that changed. The others were paid, or cancelled. */
	keep: (open, orders) =>
		serviceDb.transaction("rw", serviceDb.orders, async () => {
			const names = await serviceDb.orders.toCollection().primaryKeys();
			await serviceDb.orders.bulkDelete(names.filter((name) => !(name in open)));
			const at = Date.now();
			await serviceDb.orders.bulkPut(Object.entries(orders).map(([name, { table, answer }]) => ({ name, table, answer, stamp: open[name], at })));
		}),
	/** The server has just told all the open orders: those that did not change are the last ones too. */
	heard: (at) => serviceDb.answers.put({ key: ORDERS_HEARD, at }),
	/** The orders of a table; `at`: when they were last known to be so. */
	ofTable: async (table) => {
		const [rows, heard] = await Promise.all([serviceDb.orders.where("table").equals(table).toArray(), serviceDb.answers.get(ORDERS_HEARD)]);
		return rows.map((row) => ({ ...row, at: Math.max(row.at, heard?.at || 0) }));
	},
};

/** What was read of the server and kept for a cut goes with the person who leaves, and with the cache emptied by hand. */
export const forgetWhatIsKept = () => Promise.all([serviceDb.answers.clear(), serviceDb.orders.clear()]);

/** The orders that wait to be sent. They outlive a sign-out: a dish the waiter took is still to be cooked. */
export const toSendShelf = {
	all: () => serviceDb.to_send.toArray(),
	put: (order) => serviceDb.to_send.put(order),
	take: (key) => serviceDb.to_send.delete(key),
};

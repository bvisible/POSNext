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

/** The answers kept for a cut, by person and by what was asked. */
export const answersShelf = {
	read: (key) => serviceDb.answers.get(key),
	write: (key, value) => serviceDb.answers.put({ ...value, key }),
	forget: () => serviceDb.answers.clear(),
};

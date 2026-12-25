//// Neoffice — added file (no upstream equivalent). What a shared device still holds for somebody else than the person in front of it (25.12.2026). The queues outlive a sign-out, and only the
//// person who wrote a cash movement or an expense down can send it: the site takes it from nobody else, and refuses it once her session is closed. A till manager who closes for everyone is told;
//// a name is a till manager's to read, never another cashier's: who calls this checks it (the sessions of a till are read by its managers only, pos_next/api/open_shifts.py).
import { call } from "@/utils/apiWrapper";
import { roundCents } from "@/utils/cashDrawers";
import { getPendingCashMovements, sessionUserId } from "./cashMovements";
import { getPendingExpenses } from "./sync";

/**
 * The cash movements of these sessions that wait on this device: no closing counts them. One line per person and way.
 * @param {{opening_shift: string, user: string, full_name: string}[]} sessions - the sessions about to be closed
 * @returns {Promise<{key: string, full_name: string, direction: 'in'|'out', amount: number}[]>}
 */
export async function movementsWaitingIn(sessions) {
	const lines = {};
	for (const { user, data, server_journal_entry: booked } of await getPendingCashMovements()) {
		const session = sessions.find((one) => one.opening_shift === data?.pos_opening_shift);
		// Booked: only its receipt waits, and the figures have it
		if (!session || booked) continue;
		const who = sessions.find((one) => one.user === user) || session;
		const key = `${who.user} ${data.direction}`;
		lines[key] ??= { key, full_name: who.full_name, direction: data.direction, amount: 0 };
		lines[key].amount = roundCents(lines[key].amount + (Number(data.amount) || 0));
	}
	return Object.values(lines);
}

/**
 * The expenses other people wrote down on this device and that wait there: one line per person. For a till manager.
 * @returns {Promise<{full_name: string, amount: number}[]>}
 */
export async function expensesOfColleagues() {
	const me = sessionUserId();
	const rows = (await getPendingExpenses()).filter(({ user }) => user && user !== me);
	const names = await namesOnTheTills(rows.map(({ data }) => data?.pos_profile));
	const lines = {};
	for (const { user, data } of rows) {
		lines[user] ??= { full_name: names[user] || user, amount: 0 };
		lines[user].amount = roundCents(lines[user].amount + (Number(data?.amount) || 0));
	}
	return Object.values(lines);
}

/** The names of the people whose session is open on these tills. Without an answer, the account stands for the name. */
async function namesOnTheTills(tills) {
	const names = {};
	for (const till of new Set(tills.filter(Boolean))) {
		try {
			const answer = await call("pos_next.api.open_shifts.get_open_shifts_roster", {
				pos_profile: till,
			});
			for (const { user, full_name } of answer?.message ?? answer ?? [])
				names[user] = full_name;
		} catch {
			// The closing is refused either way: the account is enough to know who
		}
	}
	return names;
}

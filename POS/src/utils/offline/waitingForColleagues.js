//// Neoffice — added file (no upstream equivalent). What a shared device still holds for somebody else than the person in front of it (25.12.2026). The queues outlive a sign-out, and the
//// site refuses what is in them once the session it was written for is closed. What is there leaves with the person who wrote it down, or with a till manager who presses « Send » for her (26.12.2026): an
//// expense in components/sale/ExpenseDialog.vue, a cash movement in the closing of every session (components/WaitingForColleagues.vue). A till manager who closes for everyone is told;
//// a name is a till manager's to read, never another cashier's: who calls this checks it (the sessions of a till are read by its managers only, pos_next/api/open_shifts.py).
import { call } from "@/utils/apiWrapper";
import { roundCents } from "@/utils/cashDrawers";
import { getPendingCashMovements, sessionUserId } from "./cashMovements";
import { getPendingExpenses } from "./sync";
import { isHerOwn } from "./whoseExpense";

/**
 * The cash movements of these sessions that wait on this device: no closing counts them. One line per person and way.
 * @param {{opening_shift: string, user: string, full_name: string}[]} sessions - the sessions about to be closed
 * @returns {Promise<{key: string, full_name: string, direction: 'in'|'out', amount: number, ids: number[]}[]>} `ids`: its rows in the queue
 */
export async function movementsWaitingIn(sessions) {
	const lines = {};
	for (const { id, user, data, server_journal_entry: booked } of await getPendingCashMovements()) {
		const session = sessions.find((one) => one.opening_shift === data?.pos_opening_shift);
		// Booked: only its receipt waits, and the figures have it
		if (!session || booked) continue;
		const who = sessions.find((one) => one.user === user) || session;
		const key = `${who.user} ${data.direction}`;
		lines[key] ??= { key, full_name: who.full_name, direction: data.direction, amount: 0, ids: [] };
		lines[key].ids.push(id);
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
	const names = await namesOf(rows);
	const lines = {};
	for (const { user, data } of rows) {
		lines[user] ??= { full_name: names[user] || user, amount: 0 };
		lines[user].amount = roundCents(lines[user].amount + (Number(data?.amount) || 0));
	}
	return Object.values(lines);
}

/**
 * Of the expenses that wait on this device, how many are the person's own, how many a colleague's, and how many do not say whose they are. It names nobody: for another cashier.
 * A colleague's is apart when it was written on another session than this one (`elsewhere`): the closing of this one misses nothing of it.
 * @param {string} openingShift - the session about to be closed
 * @returns {Promise<{hers: number, theirs: number, nobodys: number, elsewhere: number}>}
 */
export async function whoseExpensesWait(openingShift) {
	const rows = await getPendingExpenses();
	const colleagues = rows.filter((row) => row.user && !isHerOwn(row));
	const elsewhere = colleagues.filter(
		({ data }) => openingShift && data?.pos_opening_shift && data.pos_opening_shift !== openingShift
	).length;
	return {
		hers: rows.filter(isHerOwn).length,
		theirs: colleagues.length - elsewhere,
		nobodys: rows.filter(({ user }) => !user).length,
		elsewhere,
	};
}

/**
 * The names of the people who wrote these expenses down, by account: as their open sessions say them, else as the till wrote them with the expense (a session closed since is in no roster).
 * With neither, the account stands for the name.
 * @param {{user: string, data: {pos_profile: string, cashier?: string}}[]} rows - rows of the queue
 */
export async function namesOf(rows) {
	const names = {};
	for (const { user, data } of rows) if (data?.cashier) names[user] = data.cashier;
	for (const till of new Set(rows.map(({ data }) => data?.pos_profile).filter(Boolean))) {
		try {
			const answer = await call("pos_next.api.open_shifts.get_open_shifts_roster", {
				pos_profile: till,
			});
			for (const { user, full_name } of answer?.message ?? answer ?? [])
				names[user] = full_name;
		} catch {
			// The closing is refused either way: what is known here is enough to know who
		}
	}
	return names;
}

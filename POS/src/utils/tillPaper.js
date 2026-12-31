//// Neoffice — added file (no upstream equivalent). What becomes of a report (the Z, the X, a recap) sent to the till's receipt printer, the Star CloudPRNT one (asked on 31.12.2026).
//// The server queues it and the printer fetches it when it can: the till said « Printed » as soon as it was queued. A printer was away for a day, four Z were asked for, each was said
//// printed and none came out. The job is followed as the bill's button follows its ticket (provisionalTicket.js), and for as long as the report may still come out.
import { call } from "@/utils/apiWrapper";
import { nothingPrints, waitingFor } from "@/utils/printerTrouble";
import { POLL_MS, POLL_TRIES } from "@/utils/provisionalTicket";

/** Where a job of a printer of the till stands: Pending, Fetched, Printed, Failed or Expired, and why. */
export const STATUS_METHOD = "cloudprnt.provisional_ticket.ticket_status";
/** Past its first minute a report waits for somebody to go to the printer: it is asked about less often. */
export const SLOWLY_MS = 10000;
/** A report waits this long for its printer, then it is not printed by surprise (cloudprnt REPORT_VALID_MINUTES). */
const REPORT_WAITS_MINUTES = 60;
/** The printer itself is read again once in so many looks at the job. */
const LOOKS_PER_READING = 4;
const MISSES_ALLOWED = 5;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Follow the paper the server has just queued.
 * @param {{ job_token?: string }} answer what the server said when it queued it
 * @param {object} options
 * @param {string} options.printer the printer's name, as the person knows it
 * @param {() => Promise<string|null>} options.lacks what the printer lacks now (printerTrouble.js)
 * @param {(phase: "sent"|"held"|"printed"|"failed"|"unknown", text: string) => void} options.say told once for each change. `printed` has no text: the caller knows its paper.
 *   `unknown`: the server says nothing of the job, it was sent and that is all that is known
 * @returns {() => void} stops following it
 */
export function followPaper(answer, { printer, lacks, say }) {
	const job = answer?.job_token;
	let stopped = false;
	let last = "";
	const tell = (phase, text = "") => {
		if (stopped || last === phase + text) return;
		last = phase + text;
		say(phase, text);
	};
	const end = (phase, text) => {
		tell(phase, text);
		stopped = true;
	};
	const stands = (lack) =>
		nothingPrints(lack)
			? tell("held", waitingFor(lack, REPORT_WAITS_MINUTES))
			: tell("sent", __("Sent to {0}…", [printer]));

	async function follow() {
		let misses = 0;
		let lack = await lacks();
		stands(lack);
		for (let look = 1; !stopped; look++) {
			await wait(look <= POLL_TRIES ? POLL_MS : SLOWLY_MS);
			if (stopped) return;
			let status;
			try {
				status = await call(STATUS_METHOD, { job });
				misses = 0;
			} catch (error) {
				misses += 1;
				// Refused, it will be refused again; cut, the network comes back
				if (error?.exc_type || misses >= MISSES_ALLOWED)
					return end("unknown", __("Sent to the printer"));
				continue;
			}
			if (status?.status === "Printed") return end("printed");
			if (status?.status === "Failed" || status?.status === "Expired")
				return end("failed", __("Not printed: {0}", [status.reason || status.status]));
			if (look > POLL_TRIES || look % LOOKS_PER_READING === 0) lack = await lacks();
			stands(status?.printer_online === false ? "off" : lack);
		}
	}

	if (!job) end("unknown", __("Sent to the printer"));
	else {
		tell("sent", __("Sent to {0}…", [printer]));
		follow();
	}
	return () => {
		stopped = true;
	};
}

/**
 * //// Neoffice — added file (no upstream equivalent). The card « Accepted currencies » of the office's page and its windows (22.12.2026,
 * //// pos_next/public/js/till_currencies.js), run as the desk loads them, with the desk stood in for: what the card says of a rate, what the two steps send,
 * //// what waits for a rate that makes sense, and what a name typed by a person may not do to the page.
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const SOURCE = readFileSync(resolve(__dirname, "../../../../../pos_next/public/js/till_currencies.js"), "utf8");
const API = "pos_next.till_settings.currencies.";
const YEAR = new Date().getFullYear();

const WORDS = {
	name: "Euro",
	money: "Euros",
	label: "Euro (EUR)",
	worth: "1 euro is worth",
	accept: "Accept the euro",
	where: "Where do the euros go in the books?",
	drawer_label: "The drawer in euros",
	refund: "An item paid in euros is refunded in",
};
const EURO = {
	currency: "EUR",
	symbol: "€",
	words: WORDS,
	rate_source: "Fixed",
	rate: 0.93,
	read: true,
	since: `${YEAR}-12-22 09:10:00`,
	set_by_name: "Ana <b>B</b>",
	mode_of_payment: "Cash in euros",
};
const screen = (more) => ({
	pos_profile: "Till",
	company_currency: "CHF",
	company_money: "Francs",
	accepted: [],
	offered: [
		{ value: "EUR", label: "Euro (EUR)" },
		{ value: "USD", label: "USD" },
	],
	can: { rate: true, set_up: true },
	...more,
});
const PROPOSAL = {
	currency: "EUR",
	symbol: "€",
	company_currency: "CHF",
	words: WORDS,
	day_rate: 0.9312,
	may_create: true,
	cash_account: { value: null, to_create: true, number: "1002", title: "Cash in euros", choices: [] },
	transit_account: { value: null, to_create: true, number: "1092", title: "Euros collected", choices: [] },
	mode_of_payment: { value: "Cash in euros", to_create: true },
};

let calls;
let answers;
let dialogs;
let desk;
let parent;

class Dialog {
	constructor(options) {
		Object.assign(this, options);
		this.button = { disabled: false, text: options.primary_action_label };
		const wrapper = document.createElement("div");
		document.body.append(wrapper);
		this.fields_dict = { body: { $wrapper: [wrapper] } };
		dialogs.push(this);
	}
	get_primary_btn() {
		const button = this.button;
		const jq = {
			prop: (_name, value) => {
				button.disabled = value;
				return jq;
			},
			text: (value) => {
				button.text = value;
				return jq;
			},
		};
		return jq;
	}
	set_title(title) {
		this.title = title;
	}
	set_steps(_steps, current) {
		this.at = current;
	}
	set_back(fn) {
		this.back = fn;
	}
	set_aside(fn) {
		this.aside = fn;
	}
	refresh_aside() {
		this.rail = this.aside ? this.aside() : "";
	}
	show() {}
	hide() {
		this.hidden = true;
	}
}

const last = () => dialogs[dialogs.length - 1];
const box = (dialog = last()) => dialog.fields_dict.body.$wrapper[0];
const find = (selector) => box().querySelector(selector);
const type = (element, value, event = "input") => {
	element.value = value;
	element.dispatchEvent(new Event(event, { bubbles: true }));
};
const pick = (value) => {
	const radio = find(`input[name="ntc-source"][value="${value}"]`);
	radio.checked = true;
	radio.dispatchEvent(new Event("change", { bubbles: true }));
};
const called = (method) => calls.filter((entry) => entry.method === API + method);
const press = async (act) => {
	parent.querySelector(`[data-act="${act}"]`).click();
	await flushPromises();
};

async function mount(options = {}) {
	new Function("frappe", "pos_next", "__", SOURCE)(desk, globalThis.pos_next, (text, replace) =>
		replace ? text.replace(/{(\d+)}/g, (_, n) => replace[n] ?? "") : text
	);
	await globalThis.pos_next.till_currencies.mount({ parent, pos_profile: "Till", ...options });
	return globalThis.pos_next.till_currencies.rules;
}

beforeEach(() => {
	document.head.innerHTML = "";
	document.body.innerHTML = "<div id='panel'></div>";
	parent = document.getElementById("panel");
	calls = [];
	dialogs = [];
	globalThis.pos_next = { till_currencies: {} };
	answers = {
		get_till_currencies: screen(),
		propose_till_currency: PROPOSAL,
		accept_till_currency: screen({ accepted: [EURO] }),
		set_till_currency_rate: screen({ accepted: [{ ...EURO, rate: 0.95 }] }),
		stop_till_currency: screen(),
		get_till_currency_day_rate: 0.9312,
		get_till_currency_rates: [
			{ rate: 0.95, source: "Fixed", valid_from: `${YEAR}-12-22 11:00:00`, set_by_name: "Ana" },
			{ rate: 0.93, source: "Rate of the day", valid_from: "2020-01-02 09:10:00", set_by_name: "Ben" },
		],
	};
	desk = {
		provide: () => {},
		datetime: {},
		utils: { escape_html: (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;") },
		ui: { Dialog },
		call: async ({ method, args, type: verb }) => {
			calls.push({ method, args, verb });
			return { message: answers[method.replace(API, "")] };
		},
	};
});

describe("the rules of the windows", () => {
	it("reads a rate with a comma or a point, and nothing that is no number above zero", async () => {
		const { rate_of } = await mount();
		expect(rate_of("0,93")).toBe(0.93);
		expect(rate_of(" 0.93 ")).toBe(0.93);
		for (const wrong of ["", "0", "-1", "abc", null]) expect(rate_of(wrong)).toBeNaN();
	});

	it("writes a rate with two decimals at least, and as many as it has", async () => {
		const { rate_text } = await mount();
		expect([rate_text(0.93), rate_text(1), rate_text(0.9), rate_text(0.9312), rate_text(0.931235)]).toEqual([
			"0.93",
			"1.00",
			"0.90",
			"0.9312",
			"0.931235",
		]);
	});

	it("works out the example shown to the manager: 12.50 at 0.93 is 13.45, 20 given, 6.10 back", async () => {
		const { example } = await mount();
		expect(example(0.93)).toEqual({ due: 1345, note: 2000, worth: 1860, change: 610 });
		// A price that falls on 5 cents is not rounded up to the next ones
		expect(example(1).due).toBe(1250);
		expect(example(0.0001)).toBeNull();
	});

	it("finds a rate far from the day's, the inverse typed by mistake included", async () => {
		const { is_far } = await mount();
		expect([is_far(0.93, 0.9312), is_far(93, 0.9312), is_far(1 / 0.9312, 0.9312), is_far(93, null)]).toEqual([false, true, true, false]);
	});
});

describe("the card", () => {
	it("says the till takes its own currency only, and offers to accept another one", async () => {
		await mount();
		expect(parent.textContent).toContain("This till takes CHF only.");
		expect(parent.querySelector('[data-act="accept"]')).not.toBeNull();
	});

	it("says the rate, who fixed it and when, as words whatever the name holds", async () => {
		answers.get_till_currencies = screen({ accepted: [EURO] });
		await mount();
		expect(parent.textContent).toContain("1 € = 0.93 CHF");
		expect(parent.textContent).toContain("Rate fixed by Ana <b>B</b>, 22.12 at 09:10");
		expect(parent.querySelector("p b")).toBeNull();
	});

	it("says when the rate of the day could not be read", async () => {
		answers.get_till_currencies = screen({ accepted: [{ ...EURO, rate_source: "Rate of the day", read: false }] });
		await mount();
		expect(parent.querySelector(".ntc-said.late").textContent).toContain("the last one known, 22.12 at 09:10");
	});

	it("leaves the books to whoever may change them: the till manager changes the rate only", async () => {
		answers.get_till_currencies = screen({ accepted: [EURO], can: { rate: true, set_up: false } });
		await mount();
		const acts = [...parent.querySelectorAll("[data-act]")].map((button) => button.dataset.act);
		expect(acts).toEqual(["change", "change", "refund", "refund", "rate", "rates"]);
	});

	it("gives the change in francs or in euros, turned at any time (24.12.2026)", async () => {
		answers.get_till_currencies = screen({ accepted: [EURO] });
		answers.set_till_currency_change = screen({ accepted: [{ ...EURO, change_in_currency: 1 }] });
		await mount();
		const choices = () => [...parent.querySelectorAll('[data-act="change"]')];
		const chosen = () => choices().map((one) => [one.textContent, one.getAttribute("aria-checked")]);
		expect(parent.textContent).toContain("Change is given in");
		expect(chosen()).toEqual([["Francs", "true"], ["Euros", "false"]]);
		expect(parent.querySelector(".ntc-said").textContent).toContain("notes only");

		choices()[0].click();
		await flushPromises();
		expect(called("set_till_currency_change")).toHaveLength(0);

		choices()[1].click();
		await flushPromises();
		expect(called("set_till_currency_change")).toEqual([
			{ method: `${API}set_till_currency_change`, verb: "POST", args: { pos_profile: "Till", currency: "EUR", in_currency: 1 } },
		]);
		expect(chosen()).toEqual([["Francs", "false"], ["Euros", "true"]]);
		expect(parent.querySelector(".ntc-said").textContent).toContain("notes and coins");
	});

	it("refunds a sale paid in euros in francs or in euros, apart from the change (24.12.2026)", async () => {
		answers.get_till_currencies = screen({ accepted: [{ ...EURO, change_in_currency: 1 }] });
		answers.set_till_currency_refund = screen({ accepted: [{ ...EURO, change_in_currency: 1, refund_in_currency: 1 }] });
		await mount();
		const chosen = (act) =>
			[...parent.querySelectorAll(`[data-act="${act}"]`)]
				.filter((one) => one.getAttribute("aria-checked") === "true")
				.map((one) => one.textContent);
		expect(parent.textContent).toContain("An item paid in euros is refunded in");
		expect([chosen("change"), chosen("refund")]).toEqual([["Euros"], ["Francs"]]);

		parent.querySelector('[data-act="refund"][data-value="0"]').click();
		await flushPromises();
		expect(called("set_till_currency_refund")).toHaveLength(0);
		parent.querySelector('[data-act="refund"][data-value="1"]').click();
		await flushPromises();
		expect(called("set_till_currency_refund")).toEqual([
			{ method: `${API}set_till_currency_refund`, verb: "POST", args: { pos_profile: "Till", currency: "EUR", in_currency: 1 } },
		]);
		expect(called("set_till_currency_change")).toHaveLength(0);
		expect([chosen("change"), chosen("refund")]).toEqual([["Euros"], ["Euros"]]);
	});
});

describe("accepting a currency", () => {
	it("asks the currency and its rate, then the books, and sends what was chosen once", async () => {
		const changed = vi.fn();
		await mount({ changed });
		await press("accept");
		expect(called("propose_till_currency")[0].args).toEqual({ pos_profile: "Till", currency: "EUR" });
		expect(last().button.disabled).toBe(true);
		type(find("[data-rate]"), "0,93");
		expect(last().button.disabled).toBe(false);
		expect(last().rail).toContain("13.45 €");
		expect(last().rail).toContain("6.10 CHF");

		last().primary_action();
		expect([last().at, last().title, last().button.text]).toEqual([1, WORDS.where, WORDS.accept]);
		expect(box().textContent).toContain("1002 Cash in euros (EUR)");
		expect(box().textContent).toContain("1092 Euros collected (CHF)");
		expect(last().rail).toContain("2 accounts");
		expect(called("accept_till_currency")).toHaveLength(0);

		await last().primary_action();
		expect(called("accept_till_currency")).toEqual([
			{
				method: `${API}accept_till_currency`,
				verb: "POST",
				args: {
					pos_profile: "Till",
					currency: "EUR",
					rate_source: "Fixed",
					rate: 0.93,
					cash_account: null,
					transit_account: null,
					mode_of_payment: "Cash in euros",
				},
			},
		]);
		expect(last().hidden).toBe(true);
		expect(changed).toHaveBeenCalledTimes(1);
		expect(parent.textContent).toContain("1 € = 0.93 CHF");
	});

	it("keeps what was typed when going back, and warns before leaving", async () => {
		await mount();
		await press("accept");
		expect(last().neo_is_dirty()).toBe(false);
		type(find("[data-rate]"), "0.93");
		last().primary_action();
		last().back();
		expect(find("[data-rate]").value).toBe("0.93");
		expect(last().neo_is_dirty()).toBe(true);
	});

	it("takes the rate of the day without a number to type", async () => {
		await mount();
		await press("accept");
		pick("Rate of the day");
		expect(find("[data-fixed]").style.display).toBe("none");
		expect([...box().querySelectorAll(".ntc-pick.on")].map((label) => label.querySelector("input").value)).toEqual(["Rate of the day"]);
		last().primary_action();
		await last().primary_action();
		expect(called("accept_till_currency")[0].args).toMatchObject({ rate_source: "Rate of the day", rate: null });
	});

	it("does not offer the rate of the day while it cannot be read", async () => {
		answers.propose_till_currency = { ...PROPOSAL, day_rate: null };
		await mount();
		await press("accept");
		expect(find('input[value="Rate of the day"]').disabled).toBe(true);
		expect(box().textContent).toContain("cannot be read now");
	});

	it("says a rate that looks like a slip, without refusing it", async () => {
		await mount();
		await press("accept");
		type(find("[data-rate]"), "93");
		expect(last().rail).toContain("Far from the rate of the day (0.9312)");
		expect(last().button.disabled).toBe(false);
	});

	it("makes nothing the books already have", async () => {
		const have = (value, label) => ({ value, to_create: false, number: null, title: "", choices: [{ value, label }] });
		answers.propose_till_currency = {
			...PROPOSAL,
			may_create: false,
			cash_account: have("1002 - Cash", "1002 Cash in euros"),
			transit_account: have("1092 - Transit", "1092 Euros collected"),
			mode_of_payment: { value: "Cash in euros", to_create: false },
		};
		await mount();
		await press("accept");
		type(find("[data-rate]"), "0.93");
		last().primary_action();
		expect(last().rail).not.toContain("account");
		expect(last().rail).not.toContain("created");
		expect(last().button.disabled).toBe(false);
		await last().primary_action();
		expect(called("accept_till_currency")[0].args).toMatchObject({ cash_account: "1002 - Cash", transit_account: "1092 - Transit" });
	});

	it("says before the last click that the accounts are the accountant's to make", async () => {
		answers.propose_till_currency = { ...PROPOSAL, may_create: false };
		await mount();
		await press("accept");
		type(find("[data-rate]"), "0.93");
		last().primary_action();
		expect(last().rail).toContain("Accounts are made by whoever keeps the books");
		expect(last().button.disabled).toBe(true);
	});

	it("opens nothing while the page beside holds a change not saved", async () => {
		await mount({ free: () => false });
		await press("accept");
		expect(dialogs).toHaveLength(0);
	});
});

describe("a currency already accepted", () => {
	beforeEach(() => {
		answers.get_till_currencies = screen({ accepted: [EURO] });
	});

	it("changes its rate from now on", async () => {
		await mount();
		await press("rate");
		expect(find("[data-rate]").value).toBe("0.93");
		type(find("[data-rate]"), "0.95");
		await last().primary_action();
		expect(called("set_till_currency_rate")[0]).toMatchObject({ verb: "POST", args: { currency: "EUR", rate_source: "Fixed", rate: 0.95 } });
		expect(parent.textContent).toContain("1 € = 0.95 CHF");
	});

	it("keeps what is typed while the rate of the day is still being read", async () => {
		let answer;
		const call = desk.call;
		desk.call = (options) =>
			options.method.endsWith("day_rate") ? new Promise((done) => (answer = () => done({ message: 0.9312 }))) : call(options);
		await mount();
		await press("rate");
		type(find("[data-rate]"), "0.97");
		answer();
		await flushPromises();
		expect(find("[data-rate]").value).toBe("0.97");
		expect(box().textContent).toContain("0.9312 CHF");
	});

	it("shows every rate, the last first, with the year of an older one", async () => {
		await mount();
		await press("rates");
		const rows = [...box().querySelectorAll("tbody tr")].map((row) => [...row.children].map((cell) => cell.textContent));
		expect(rows).toEqual([
			["22.12 11:00", "0.95", "Fixed", "Ana"],
			["02.01.2020 09:10", "0.93", "Rate of the day", "Ben"],
		]);
	});

	it("stops it once asked, and tells the page", async () => {
		const changed = vi.fn();
		await mount({ changed });
		await press("stop");
		expect([last().title, last().primary_action_label]).toEqual(["Stop accepting « Euro » at this till?", "Stop accepting"]);
		expect(called("stop_till_currency")).toHaveLength(0);
		await last().primary_action();
		expect(called("stop_till_currency")[0].args).toEqual({ pos_profile: "Till", currency: "EUR" });
		expect(changed).toHaveBeenCalledTimes(1);
		expect(parent.textContent).toContain("This till takes CHF only.");
	});
});

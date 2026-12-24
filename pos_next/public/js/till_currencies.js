//// Neoffice — added file (no upstream equivalent). The currencies a till accepts besides its own (asked on 2026-12-21: euro notes near the border), on the office's page of
//// the till's settings, tab « Payments »: the card « Accepted currencies », and its windows (accept one in two steps, change the rate, every rate). The rules are the server's
//// (pos_next/till_settings/currencies.py); the windows are `frappe.ui.Dialog` (the drawer of the design system, §6.18), the colours are its tokens.
frappe.provide("pos_next.till_currencies");

(() => {
	const API = "pos_next.till_settings.currencies.";
	const STYLE_ID = "pos-next-till-currencies-style";
	const FIXED = "Fixed";
	const DAY = "Rate of the day";
	// Past this gap with the rate of the day, a rate typed is likely a slip (93 for 0.93, or the inverse): said, never refused
	const FAR = 0.1;
	// The example of the first step: a small sale, paid with one note
	const SALE = 1250;
	const NOTES = [500, 1000, 2000, 5000, 10000, 20000, 50000];
	// The two choices of money of a currency: the button that turns each, its field, and the method that writes it
	const TURNED = {
		change: { field: "change_in_currency", method: "set_till_currency_change" },
		refund: { field: "refund_in_currency", method: "set_till_currency_refund" },
	};
	const CSS = `
.ntc-one { padding: 2px 0 12px; }
.ntc-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 2px 12px; }
.ntc-big { font-family: var(--font-display, "Forum", Georgia, serif); font-size: 23px; line-height: 1.2; }
.ntc-said { margin: 2px 0 9px; font-size: 12.5px; color: var(--nw-ink-soft, #524B41); }
.ntc-said.late { color: var(--nw-clay-deep, #AA3700); }
.ntc-acts { display: flex; flex-wrap: wrap; gap: 6px; }
/* « Change is given in » (2026-12-24): two choices joined, the one in use in ink */
.ntc-turn { margin: 0 0 12px; }
.ntc-seg { display: inline-flex; border: 1px solid var(--nw-line, #BFB5A4); border-radius: 10px; overflow: hidden; }
.ntc-seg button { min-width: 92px; min-height: 36px; padding: 0 16px; border: 0; background: var(--nw-bg-raised, #fff); color: inherit; font: inherit; font-weight: 600; cursor: pointer; }
.ntc-seg button[aria-checked="true"] { background: var(--nw-ink, #141414); color: var(--nw-bg-raised, #fff); }
.ntc-seg button:focus-visible { outline: 2px solid var(--nw-signal, #F55D1A); outline-offset: -2px; }
.ntc-form { display: flex; flex-direction: column; gap: 14px; max-width: 520px; }
.ntc-label { display: flex; align-items: center; gap: 7px; margin: 0 0 5px; font-size: 13px; font-weight: 400; color: var(--nw-ink-soft, #524B41); }
.ntc-pick { display: flex; align-items: center; gap: 10px; margin: 0 0 7px; padding: 10px 12px; border: 1px solid var(--nw-line, #DCD4C7); border-radius: 10px; background: var(--nw-bg-raised, #fff); font-weight: 600; cursor: pointer; }
.ntc-pick.on { border-color: var(--nw-ink, #141414); box-shadow: inset 0 0 0 1px var(--nw-ink, #141414); }
/* On a phone the theme moves a radio for its own rows of labels: this one stands beside its words */
.ntc-pick input[type="radio"] { flex: none; position: static; margin: 0 !important; align-self: center; }
.ntc-pick .end { margin-inline-start: auto; font-weight: 400; font-variant-numeric: tabular-nums; color: var(--nw-ink-soft, #524B41); }
.ntc-hint { display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; border: 1px solid var(--nw-line, #BFB5A4); border-radius: 50%; font-size: 11px; font-weight: 600; color: var(--nw-ink-soft, #6F665A); cursor: help; }
.ntc-rate { position: relative; }
.ntc-rate span { position: absolute; inset-inline-end: 13px; top: 50%; transform: translateY(-50%); color: var(--nw-ink-soft, #524B41); }
/* !important and this weight: the theme gives every field of a form its height and its size so (document_views.css, « .form-layout .frappe-control .form-control:not(…) »).
   The rate is the one number this window is about: large, as on the drawing approved on 2026-12-22 */
.ntc-form .ntc-rate .form-control.ntc-number[data-rate]:not([type="checkbox"]):not([type="radio"]) { height: 52px !important; padding-inline-end: 56px; font-family: var(--font-display, "Forum", Georgia, serif); font-size: 24px !important; }
.ntc-box { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 10px 12px; border: 1px solid var(--nw-line, #DCD4C7); border-radius: 10px; background: var(--nw-bg-raised, #fff); }
.ntc-box small { font-size: 12px; font-weight: 700; color: var(--nw-ink-soft, #6F665A); white-space: nowrap; }
.ntc-box small.new { color: var(--nw-clay-deep, #AA3700); }
.ntc-side p { margin: 0 0 9px; font-size: 13px; line-height: 1.45; }
.ntc-side .eyebrow { font-size: 12px; font-weight: 600; letter-spacing: .1em; text-transform: uppercase; color: var(--nw-ink-soft, #524B41); }
.ntc-side .far { padding: 8px 10px; border-radius: 10px; background: var(--nw-clay-soft, #FFEAE2); }
.ntc-rates { width: 100%; font-size: 13.5px; }
.ntc-rates th { padding: 0 10px 6px 0; font-size: 12px; font-weight: 600; color: var(--nw-ink-soft, #524B41); }
.ntc-rates td { padding: 8px 10px 8px 0; border-top: 1px solid var(--nw-line-soft, #ECE7DE); font-variant-numeric: tabular-nums; }
`;

	const esc = (text) => frappe.utils.escape_html(text == null ? "" : String(text));
	const strong = (text) => `<b>${esc(text)}</b>`;
	const call = (method, args, write) =>
		frappe
			.call({ method: API + method, args: args || {}, type: write ? "POST" : "GET", freeze: Boolean(write) })
			.then((r) => r.message);
	const money = (cents) => (cents / 100).toFixed(2);

	// A rate typed, with a comma or a point; NaN when it is no number above zero
	const rate_of = (value) => {
		const rate = Number(String(value == null ? "" : value).trim().replace(",", "."));
		return Number.isFinite(rate) && rate > 0 ? rate : NaN;
	};
	// At least two decimals, as many as the rate has (0.93, 0.9312)
	const rate_text = (rate) => {
		const text = Number(rate).toFixed(6).replace(/0+$/, "");
		return text.length - text.indexOf(".") - 1 < 2 ? Number(rate).toFixed(2) : text;
	};
	const is_far = (rate, day) => Boolean(day) && Math.abs(rate / day - 1) > FAR;

	// What a sale of 12.50 comes to at this rate: due in the currency, rounded up to 5 cents, one note given, the change in the company's money
	const example = (rate) => {
		const due = Math.ceil(Number((SALE / rate / 5).toFixed(6))) * 5;
		const note = NOTES.find((one) => one >= due);
		if (!note) return null;
		const worth = Math.round(note * rate);
		return { due, note, worth, change: Math.round((worth - SALE) / 5) * 5 };
	};

	// « 22.12 » and « 09:10 », the year too when it is not this one
	const when = (moment_text) => {
		const local = frappe.datetime.convert_to_user_tz ? frappe.datetime.convert_to_user_tz(moment_text) : moment_text;
		const [day, time] = String(local || "").split(" ");
		const [year, month, date] = (day || "").split("-");
		const this_year = String(new Date().getFullYear());
		return { day: `${date}.${month}${year === this_year ? "" : `.${year}`}`, time: (time || "").slice(0, 5) };
	};
	const hint = (text) => `<span class="ntc-hint" tabindex="0" role="img" title="${esc(text)}" aria-label="${esc(text)}">?</span>`;

	const said_of = (one) => {
		const at = when(one.since);
		if (one.rate_source === FIXED) return __("Rate fixed by {0}, {1} at {2}", [one.set_by_name, at.day, at.time]);
		return one.read
			? __("Rate of the day, read when the session opens")
			: __("The rate of the day cannot be read: the last one known, {0} at {1}", [at.day, at.time]);
	};

	// ── The company's money or the currency's: for the change (its coins are taken then too), and for a refund ──
	const choice_of = (one, company_money, act, label, help) => {
		const choice = (value, words) =>
			`<button type="button" role="radio" data-act="${act}" data-currency="${esc(one.currency)}" data-value="${value}" aria-checked="${
				Boolean(one[TURNED[act].field]) === Boolean(value)
			}">${esc(words)}</button>`;
		return `<div class="ntc-turn"><p class="ntc-label">${esc(label)}${hint(help)}</p>
			<div class="ntc-seg" role="radiogroup" aria-label="${esc(label)}">${choice(0, company_money)}${choice(1, one.words.money)}</div></div>`;
	};
	const change_of = (one, company_money) =>
		choice_of(
			one,
			company_money,
			"change",
			__("Change is given in"),
			__("With the change in {0}, the till takes its coins too. The sales already made stay as they are.", [one.words.money.toLowerCase()])
		);
	const refund_of = (one, company_money) =>
		choice_of(
			one,
			company_money,
			"refund",
			one.words.refund,
			__("At the rate of the ticket: the customer gets back what was paid. The cashier may take the other money for one refund.")
		);

	// ── The two ways a rate is set, the same in the window that accepts a currency and in the one that changes its rate ──
	const rate_form = (state, words, home, note) => {
		const day = state.day_rate ? `${rate_text(state.day_rate)} ${home}` : __("cannot be read now");
		return `<div><p class="ntc-label">${esc(__("The rate of this till"))}${note ? hint(note) : ""}</p>
			<label class="ntc-pick${state.source === FIXED ? " on" : ""}"><input type="radio" name="ntc-source" value="${FIXED}" ${state.source === FIXED ? "checked" : ""}>${esc(__("I fix it"))}
				${hint(__("It stays the same until the till manager changes it."))}</label>
			<label class="ntc-pick${state.source === DAY ? " on" : ""}"><input type="radio" name="ntc-source" value="${DAY}" ${state.source === DAY ? "checked" : ""} ${state.day_rate ? "" : "disabled"}>${esc(__("Rate of the day"))}
				${hint(__("Read when the session opens, kept until it closes."))}<span class="end">${esc(day)}</span></label></div>
			<div data-fixed ${state.source === FIXED ? "" : 'style="display:none"'}><label class="ntc-label" for="ntc-rate">${esc(words.worth)}</label>
				<div class="ntc-rate"><input id="ntc-rate" class="form-control ntc-number" inputmode="decimal" autocomplete="off" data-rate value="${esc(state.rate)}"><span>${esc(home)}</span></div></div>`;
	};
	const chosen_rate = (state) => (state.source === DAY ? state.day_rate : rate_of(state.rate));
	const far_note = (state) =>
		state.source === FIXED && is_far(rate_of(state.rate), state.day_rate)
			? `<p class="far">${esc(__("Far from the rate of the day ({0}). Check the number.", [rate_text(state.day_rate)]))}</p>`
			: "";
	// What is typed goes into the state; the field of the fixed rate shows with its choice
	const listen_to_the_rate = (box, state, changed) => {
		box.addEventListener("input", (e) => {
			if (!e.target.matches("[data-rate]")) return;
			state.rate = e.target.value;
			changed();
		});
		box.addEventListener("change", (e) => {
			if (e.target.name !== "ntc-source") return;
			state.source = e.target.value;
			for (const radio of box.querySelectorAll('[name="ntc-source"]')) radio.parentElement.classList.toggle("on", radio.checked);
			box.querySelector("[data-fixed]").style.display = state.source === FIXED ? "" : "none";
			changed();
		});
	};
	const body_of = (dialog) => {
		const root = dialog.fields_dict.body.$wrapper[0];
		root.innerHTML = '<div class="ntc-form"></div>';
		return root.firstChild;
	};
	const refresh = (dialog, ready) => {
		dialog.get_primary_btn().prop("disabled", !ready);
		if (dialog.refresh_aside) dialog.refresh_aside();
	};

	// ── « + Accept a currency »: which one and at which rate, then where it is booked ──
	class Acceptance {
		constructor(card) {
			this.card = card;
			this.home = card.answer.company_currency;
			this.state = { currency: "", source: FIXED, rate: "", day_rate: null, mode: "" };
			this.dialog = new frappe.ui.Dialog({
				eyebrow: [__("Till"), __("New currency")].join(" · "),
				title: __("Which currency do you accept?"),
				size: "large",
				placement: "side",
				fields: [{ fieldname: "body", fieldtype: "HTML" }],
				primary_action_label: __("Next"),
				primary_action: () => this.go(),
			});
			this.dialog.neo_is_dirty = () => !this.done && (this.step === 2 || Boolean(this.state.rate));
			this.box = body_of(this.dialog);
			listen_to_the_rate(this.box, this.state, () => this.wait());
			this.box.addEventListener("change", (e) => {
				if (e.target.matches("[data-currency]")) this.choose(e.target.value);
				if (e.target.matches("[data-account]")) this.proposal[e.target.dataset.account].value = e.target.value;
			});
			this.box.addEventListener("input", (e) => {
				if (!e.target.matches("[data-mode]")) return;
				this.state.mode = e.target.value;
				this.wait();
			});
			if (this.dialog.set_aside) this.dialog.set_aside(() => this.aside());
			this.dialog.show();
			this.choose(card.answer.offered[0].value);
		}

		// Everything the two steps show of a currency comes in one answer: its words, the rate of the day, what the books have
		choose(currency) {
			this.state.currency = currency;
			this.proposal = null;
			this.wait();
			return call("propose_till_currency", { pos_profile: this.card.pos_profile, currency }).then((proposal) => {
				// Another currency was chosen meanwhile: this answer is the former one's
				if (this.state.currency !== currency) return;
				this.proposal = proposal;
				this.state.day_rate = proposal.day_rate;
				this.state.mode = proposal.mode_of_payment.value;
				if (!proposal.day_rate) this.state.source = FIXED;
				this.first();
			});
		}

		first() {
			this.step = 1;
			this.head(__("Which currency do you accept?"), __("Next"), null);
			const choices = this.card.answer.offered
				.map((one) => `<option value="${esc(one.value)}" ${one.value === this.state.currency ? "selected" : ""}>${esc(one.label)}</option>`)
				.join("");
			this.box.innerHTML = `<div><label class="ntc-label" for="ntc-currency">${esc(__("Currency"))}</label>
				<select id="ntc-currency" class="form-control" data-currency>${choices}</select></div>
				${rate_form(this.state, this.proposal.words, this.home)}`;
			this.wait();
			const field = this.box.querySelector("[data-rate]");
			if (field && this.state.source === FIXED) field.focus();
		}

		second() {
			this.step = 2;
			this.head(this.proposal.words.where, this.proposal.words.accept, () => this.first());
			const mode = this.proposal.mode_of_payment;
			this.box.innerHTML = `${this.account("cash_account", this.proposal.words.drawer_label, "")}
				${this.account("transit_account", __("The transit account"), hint(__("What the sales collect waits here, in the company's currency. The closing empties it into the drawer.")))}
				<div><label class="ntc-label" for="ntc-mode">${esc(__("Its name at the till"))}</label>${
					mode.to_create
						? `<input id="ntc-mode" class="form-control" data-mode maxlength="140" value="${esc(this.state.mode)}">`
						: `<div class="ntc-box"><span>${esc(mode.value)}</span><small>${esc(__("already there"))}</small></div>`
				}</div>`;
			this.wait();
		}

		account(key, label, help) {
			const one = this.proposal[key];
			const currency = key === "cash_account" ? this.state.currency : this.home;
			const made = [one.number, one.title].filter(Boolean).join(" ");
			const field =
				one.choices.length > 1
					? `<select class="form-control" data-account="${key}" aria-label="${esc(label)}">${one.choices
							.map((c) => `<option value="${esc(c.value)}" ${c.value === one.value ? "selected" : ""}>${esc(c.label)}</option>`)
							.join("")}</select>`
					: `<div class="ntc-box" data-made="${key}"><span>${esc(one.to_create ? made : one.choices[0].label)} (${esc(currency)})</span>${
							one.to_create ? `<small class="new">${esc(__("to create"))}</small>` : `<small>${esc(__("already there"))}</small>`
						}</div>`;
			return `<div><p class="ntc-label">${esc(label)}${help}</p>${field}</div>`;
		}

		head(title, action, back) {
			this.dialog.set_title(title);
			if (this.dialog.set_steps) this.dialog.set_steps([__("Currency and rate"), __("Accounting")], this.step - 1);
			if (this.dialog.set_back) this.dialog.set_back(back);
			this.dialog.get_primary_btn().text(action);
		}

		missing() {
			return ["cash_account", "transit_account", "mode_of_payment"].filter((key) => this.proposal[key].to_create);
		}

		ready() {
			if (!this.proposal || !chosen_rate(this.state)) return false;
			if (this.step === 1) return true;
			return Boolean(this.state.mode.trim()) && (this.proposal.may_create || !this.missing().length);
		}

		wait() {
			refresh(this.dialog, this.ready());
		}

		aside() {
			if (!this.proposal) return "";
			if (this.step === 2) return this.what_is_made();
			const rate = chosen_rate(this.state);
			const shown = rate ? example(rate) : null;
			if (!shown) return `<div class="ntc-side">${far_note(this.state)}</div>`;
			const { symbol } = this.proposal;
			return `<div class="ntc-side"><p class="eyebrow">${esc(__("An example"))}</p>
				<p>${__("A sale of {0}", [strong(`${money(SALE)} ${this.home}`)])}</p>
				<p>${__("The customer owes {0}", [strong(`${money(shown.due)} ${symbol}`)])}</p>
				<p>${__("They give {0}, worth {1}", [strong(`${shown.note / 100} ${symbol}`), esc(`${money(shown.worth)} ${this.home}`)])}</p>
				<p>${__("You give back {0}", [strong(`${money(shown.change)} ${this.home}`)])}</p>${far_note(this.state)}</div>`;
		}

		what_is_made() {
			const missing = this.missing();
			const accounts = missing.filter((key) => key !== "mode_of_payment").length;
			const lines = [];
			if (accounts) lines.push(accounts === 1 ? __("1 account") : __("{0} accounts", [accounts]));
			lines.push(missing.includes("mode_of_payment") ? __("1 mode of payment, on this till only") : __("The mode of payment is added to this till"));
			const refused =
				missing.length && !this.proposal.may_create
					? `<p class="far">${esc(__("Accounts are made by whoever keeps the books: ask them to accept this currency."))}</p>`
					: "";
			return `<div class="ntc-side"><p class="eyebrow">${esc(missing.length ? __("What will be created") : __("On this till"))}</p>${lines.map((line) => `<p>${esc(line)}</p>`).join("")}${refused}</div>`;
		}

		go() {
			if (!this.ready()) return null;
			if (this.step === 1) return this.second();
			const { proposal, state } = this;
			return call(
				"accept_till_currency",
				{
					pos_profile: this.card.pos_profile,
					currency: state.currency,
					rate_source: state.source,
					rate: state.source === FIXED ? rate_of(state.rate) : null,
					cash_account: proposal.cash_account.value || null,
					transit_account: proposal.transit_account.value || null,
					mode_of_payment: state.mode.trim(),
				},
				true
			).then((answer) => {
				if (!answer) return;
				this.done = true;
				this.dialog.hide();
				this.card.take(answer, true);
			});
		}
	}

	// ── « Change the rate »: a question, one field ──
	const change_the_rate = (card, one) => {
		const state = { source: one.rate_source, rate: one.rate_source === FIXED ? rate_text(one.rate) : "", day_rate: null };
		const home = card.answer.company_currency;
		const before = JSON.stringify([state.source, state.rate]);
		const dialog = new frappe.ui.Dialog({
			eyebrow: [__("Till"), one.words.name].join(" · "),
			title: __("At which rate do you take it from now on?"),
			fields: [{ fieldname: "body", fieldtype: "HTML" }],
			primary_action_label: __("Change the rate"),
			primary_action: () => {
				if (!chosen_rate(state)) return null;
				return call(
					"set_till_currency_rate",
					{
						pos_profile: card.pos_profile,
						currency: one.currency,
						rate_source: state.source,
						rate: state.source === FIXED ? rate_of(state.rate) : null,
					},
					true
				).then((answer) => {
					if (!answer) return;
					dialog.done = true;
					dialog.hide();
					card.take(answer);
				});
			},
		});
		dialog.neo_is_dirty = () => !dialog.done && JSON.stringify([state.source, state.rate]) !== before;
		const box = body_of(dialog);
		const wait = () => {
			box.querySelector("[data-far]").innerHTML = far_note(state);
			refresh(dialog, Boolean(chosen_rate(state)));
		};
		const draw = () => {
			box.innerHTML = `${rate_form(state, one.words, home, __("The sales already made keep their rate."))}<div class="ntc-side" data-far></div>`;
			wait();
		};
		listen_to_the_rate(box, state, wait);
		draw();
		dialog.show();
		return call("get_till_currency_day_rate", { pos_profile: card.pos_profile, currency: one.currency }).then((rate) => {
			state.day_rate = rate || null;
			// A till on the rate of the day whose rate cannot be read keeps its choice: only a new one is refused
			draw();
		});
	};

	const show_every_rate = (card, one) =>
		call("get_till_currency_rates", { pos_profile: card.pos_profile, currency: one.currency }).then((rates) => {
			const lines = rates
				.map((row) => {
					const at = when(row.valid_from);
					return `<tr><td>${esc(`${at.day} ${at.time}`)}</td><td>${strong(rate_text(row.rate))}</td><td>${esc(
						row.source === FIXED ? __("Fixed") : __("Rate of the day")
					)}</td><td>${esc(row.set_by_name)}</td></tr>`;
				})
				.join("");
			const dialog = new frappe.ui.Dialog({
				eyebrow: [__("Till"), one.words.name].join(" · "),
				title: __("Every rate"),
				fields: [{ fieldname: "body", fieldtype: "HTML" }],
			});
			dialog.fields_dict.body.$wrapper[0].innerHTML = `<table class="ntc-rates"><thead><tr><th>${esc(__("Since"))}</th><th>${esc(
				one.words.worth
			)}</th><th>${esc(__("Origin of the rate"))}</th><th>${esc(__("Set by"))}</th></tr></thead><tbody>${lines}</tbody></table>`;
			dialog.show();
		});

	// ── The card ──
	class Card {
		// `parent`: the element the card is added to; `changed()` is told when the till's payment methods changed (the page beside shows them); `free()` says whether the page may
		// be read again now, or says itself why not (a change not saved yet)
		constructor({ parent, pos_profile, changed, free }) {
			this.pos_profile = pos_profile;
			this.changed = changed || (() => {});
			this.free = free || (() => true);
			if (!document.getElementById(STYLE_ID)) {
				const style = document.createElement("style");
				style.id = STYLE_ID;
				style.textContent = CSS;
				document.head.appendChild(style);
			}
			this.box = document.createElement("section");
			this.box.className = "tsp-group ntc";
			this.box.dataset.group = "till_currencies";
			parent.appendChild(this.box);
			this.box.addEventListener("click", (e) => this.clicked(e));
		}

		load() {
			return call("get_till_currencies", { pos_profile: this.pos_profile }).then((answer) => this.take(answer));
		}

		take(answer, moved) {
			this.answer = answer;
			this.draw();
			if (moved) this.changed();
		}

		draw() {
			const { accepted, offered, can, company_currency: home } = this.answer;
			const button = (act, label, currency) =>
				`<button type="button" class="btn btn-default btn-sm" data-act="${act}" data-currency="${esc(currency || "")}">${esc(label)}</button>`;
			const ones = accepted
				.map(
					(one) => `<div class="ntc-one" data-accepted="${esc(one.currency)}">
				<div class="ntc-head"><span class="ntc-big">${esc(one.words.name)}</span><span class="ntc-big">1 ${esc(one.symbol)} = ${esc(rate_text(one.rate))} ${esc(home)}</span></div>
				<p class="ntc-said${one.read ? "" : " late"}">${esc(said_of(one))} · ${esc(one.change_in_currency ? __("notes and coins") : __("notes only"))}</p>
				${can.rate ? change_of(one, this.answer.company_money) + refund_of(one, this.answer.company_money) : ""}
				<div class="ntc-acts">${can.rate ? button("rate", __("Change the rate"), one.currency) : ""}${button("rates", __("Every rate"), one.currency)}${
					can.set_up ? button("stop", __("Stop accepting"), one.currency) : ""
				}</div></div>`
				)
				.join("");
			this.box.innerHTML = `<h3>${esc(__("Accepted currencies"))}</h3>${ones}${
				accepted.length ? "" : `<p class="ntc-said">${esc(__("This till takes {0} only.", [home]))}</p>`
			}${can.set_up && offered.length ? `<div class="ntc-acts">${button("accept", `+ ${__("Accept a currency")}`)}</div>` : ""}`;
		}

		clicked(e) {
			const button = e.target.closest("[data-act]");
			if (!button) return;
			const { act, currency } = button.dataset;
			const one = this.answer.accepted.find((row) => row.currency === currency);
			if (act === "rate") change_the_rate(this, one);
			else if (TURNED[act]) this.turn(act, one, Number(button.dataset.value));
			else if (act === "rates") show_every_rate(this, one);
			else if (!this.free()) return;
			else if (act === "accept") new Acceptance(this);
			else if (act === "stop") this.stop(one);
		}

		turn(act, one, in_currency) {
			const { field, method } = TURNED[act];
			if (Boolean(one[field]) === Boolean(in_currency)) return null;
			return call(method, { pos_profile: this.pos_profile, currency: one.currency, in_currency }, true).then((answer) => {
				if (answer) this.take(answer);
			});
		}

		stop(one) {
			const dialog = new frappe.ui.Dialog({
				eyebrow: [__("Till"), one.words.name].join(" · "),
				title: __("Stop accepting « {0} » at this till?", [one.words.name]),
				size: "small",
				fields: [{ fieldname: "body", fieldtype: "HTML" }],
				primary_action_label: __("Stop accepting"),
				primary_action: () =>
					call("stop_till_currency", { pos_profile: this.pos_profile, currency: one.currency }, true).then((answer) => {
						if (!answer) return;
						dialog.hide();
						this.take(answer, true);
					}),
				secondary_action_label: __("Cancel"),
				secondary_action: () => dialog.hide(),
			});
			body_of(dialog).textContent = __("Its accounts and its rates stay.");
			dialog.show();
		}
	}

	pos_next.till_currencies.mount = (options) => {
		const card = new Card(options);
		return card.load().then(() => card);
	};
	// The pure rules, read by their spec
	pos_next.till_currencies.rules = { rate_of, rate_text, is_far, example };
})();

// //// Neoffice — added file (no upstream equivalent). The « Tips » tab of the restaurant's space (asked on 22.12.2026): what is left to hand
// //// out by person and by mode, the sheet to print, the Excel sheet, and the window that hands the tips out, to each person their own or
// //// shared between everybody. Nothing is worked out here: every figure comes from pos_next.api.tips.
(function () {
	"use strict";

	const API = "pos_next.api.tips.";
	// The choice of `Tip Payout.share` that divides the sum
	const SHARED = "Shared between everybody";
	const STYLE_ID = "neoresto-tips-style";
	// The house's own names for the paper, the lines and the ink, so that the page follows the dark theme by itself
	const CSS = `
/* The table never widens the page: the page has the width of its place, the table scrolls in its card */
.npt{--line:var(--border-subtle,var(--border-color));box-sizing:border-box;width:100%;contain:inline-size;display:flex;flex-direction:column;gap:20px;padding:14px 0 32px;color:var(--text-color);font-size:15px}
.npt-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.npt-gap{flex:1}
.npt-btn{display:inline-flex;align-items:center;gap:8px;min-height:36px;padding:0 14px;border:1px solid var(--border-color);border-radius:10px;background:var(--card-bg);color:var(--text-color);font-size:13.5px;font-weight:600;cursor:pointer;white-space:nowrap}
.npt-btn:hover{border-color:var(--text-color)}
.npt-btn:focus-visible{outline:none;box-shadow:var(--focus-ring,0 0 0 3px rgba(245,93,26,.38))}
.npt-btn[aria-pressed="true"]{border-color:var(--signal-400,#F55D1A);box-shadow:inset 0 0 0 1px var(--signal-400,#F55D1A)}
.npt-btn.strong{border-color:var(--text-color)}
.npt-btn:disabled{opacity:.45;cursor:default}
.npt .neo-dashboard-skin{padding:0}
.npt-tile-hi.widget.number-widget-box{background:var(--signal-50,#FFEAE2)!important;border-color:var(--signal-100,#FFD1C1)!important}
[data-theme="dark"] .npt-tile-hi.widget.number-widget-box{background:var(--card-bg)!important;border-color:var(--signal-400,#F55D1A)!important}
.npt-card{border:1px solid var(--line);border-radius:20px;background:var(--card-bg);overflow:hidden}
.npt-card>header{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 10px;padding:14px 20px}
.npt-card h2{margin:0;font:400 22px/1.2 var(--font-display,Forum,serif);color:var(--text-color)}
.npt-card header small{font-size:13.5px;color:var(--text-muted)}
.npt-scroll{overflow-x:auto}
.npt-table{width:100%;border-collapse:collapse;margin:0}
.npt-table th{padding:9px 20px;background:var(--surface-sunken,var(--control-bg));color:var(--text-muted);font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;text-align:right;white-space:nowrap}
.npt-table td{padding:11px 20px;border-top:1px solid var(--line);text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.npt-table .l{text-align:left}
.npt-table .tick{width:46px;padding-right:0;text-align:left}
.npt-table .who{font-weight:700}
.npt-table tr.total td{border-top:1.5px solid var(--text-color);font-weight:700}
.npt-table tr.off td:not(.tick){color:var(--text-muted)}
.npt-table input[type=checkbox]{width:17px;height:17px;margin:0;vertical-align:middle;cursor:pointer}
.npt-foot{padding:12px 20px;border-top:1px solid var(--line);font-size:14px}
.npt-foot a,.npt-link{color:var(--signal-600,#AA3700);font-weight:600;cursor:pointer;background:none;border:0;padding:0}
[data-theme="dark"] .npt-foot a,[data-theme="dark"] .npt-link{color:var(--signal-400,#F55D1A)}
.npt-note{padding:10px 16px;border-radius:12px;background:var(--surface-sunken,var(--control-bg));font-size:14px}
.npt-empty{padding:28px 20px;text-align:center;color:var(--text-muted)}
.npt-done{color:var(--text-success,#11663A);font-weight:600}
.npt-win h3{margin:18px 0 8px;font-size:15px;font-weight:700}
.npt-win h3:first-child{margin-top:0}
.npt-choices{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px}
.npt-choice{padding:11px 14px;border:1px solid var(--border-color);border-radius:12px;background:var(--card-bg);color:var(--text-color);text-align:left;cursor:pointer}
.npt-choice b{display:block;font-size:14.5px}
.npt-choice span{display:block;margin-top:2px;font-size:12.5px;line-height:1.35;color:var(--text-muted)}
.npt-choice[aria-pressed="true"]{border-color:var(--text-color);box-shadow:inset 0 0 0 1px var(--text-color)}
.npt-choice:focus-visible{outline:none;box-shadow:var(--focus-ring,0 0 0 3px rgba(245,93,26,.38))}
.npt-choice:disabled{opacity:.5;cursor:default}
.npt-lines{border-top:1px solid var(--line)}
.npt-line{display:flex;align-items:center;gap:12px;min-height:42px;margin:0;border-bottom:1px solid var(--line);font-weight:400}
.npt-line .name{flex:1;min-width:0}
.npt-line .part{width:74px;min-height:32px;padding:0 8px;border:1px solid var(--border-color);border-radius:8px;background:var(--control-bg);color:var(--text-color);text-align:right}
.npt-line .sum{width:90px;text-align:right;font-weight:600;font-variant-numeric:tabular-nums}
.npt-line input[type=checkbox]{width:17px;height:17px;margin:0}
.npt-add{display:flex;gap:8px;margin-top:10px}
.npt-add input{flex:1;min-height:36px;padding:0 12px;border:1px solid var(--border-color);border-radius:10px;background:var(--control-bg);color:var(--text-color)}
.npt-from{margin-top:10px}
.npt-from select{width:100%;min-height:36px;padding:0 10px;border:1px solid var(--border-color);border-radius:10px;background:var(--control-bg);color:var(--text-color)}
.npt-aside .big{font:400 34px/1.1 var(--font-display,Forum,serif);margin:4px 0 14px}
.npt-aside dl{margin:0;display:grid;gap:10px}
.npt-aside dt{font-size:12px;font-weight:600;color:var(--text-muted)}
.npt-aside dd{margin:0;font-size:14.5px}
@media (max-width:767px){.npt-table th,.npt-table td{padding-left:12px;padding-right:12px}.npt-row .npt-btn{min-height:44px}.npt-gap{flex-basis:100%;height:0}}
`;

	const esc = (value) =>
		frappe.utils.escape_html(value === null || value === undefined ? "" : String(value));
	const money = (value) => format_number(Number(value) || 0, null, 2);
	const people_words = (count) => (count === 1 ? __("1 person") : __("{0} people", [count]));
	const tips_words = (count) => (count === 1 ? __("1 tip") : __("{0} tips", [count]));
	const day = (value) => frappe.datetime.str_to_user(value);
	const call = (method, args, opts) =>
		frappe
			.call({ method: API + method, args, ...opts })
			.then((answer) => answer && answer.message);
	const url = (method, args) =>
		frappe.urllib.get_full_url(
			"/api/method/" + API + method + "?" + new URLSearchParams(args)
		);

	const PERIODS = [
		[
			"day",
			() => __("Today"),
			() => [frappe.datetime.get_today(), frappe.datetime.get_today()],
		],
		[
			"week",
			() => __("This Week"),
			() => [frappe.datetime.week_start(), frappe.datetime.get_today()],
		],
		[
			"month",
			() => __("This Month"),
			() => [frappe.datetime.month_start(), frappe.datetime.get_today()],
		],
	];

	class NeorestoTips {
		constructor(page) {
			this.page = page;
			this.period = "month";
			this.range = PERIODS[2][2]();
			this.off = new Set();
			if (!document.getElementById(STYLE_ID)) {
				const style = document.createElement("style");
				style.id = STYLE_ID;
				style.textContent = CSS;
				document.head.appendChild(style);
			}
			this.root = document.createElement("div");
			this.root.className = "npt";
			$(page.main).append(this.root);
			this.root.addEventListener("click", (event) => {
				const target = event.target.closest("[data-do]");
				if (target && !target.disabled) this[target.dataset.do](target, event);
			});
			this.root.addEventListener("change", (event) => {
				if (event.target.matches("[data-who]")) this.tick(event.target);
				if (event.target.matches("[data-all]")) this.tick_all(event.target.checked);
			});
		}

		async refresh() {
			const asked = (this.asked = {});
			const held = await call("overview", {
				from_date: this.range[0],
				to_date: this.range[1],
				company: this.company || null,
			});
			// A slower answer to a period left since is not drawn over the one on screen
			if (asked !== this.asked || !held) return;
			this.held = held;
			this.draw();
		}

		// ---- the period
		choose(button) {
			this.period = button.dataset.period;
			this.range = PERIODS.find(([key]) => key === this.period)[2]();
			this.off.clear();
			this.refresh();
		}

		between() {
			frappe.prompt(
				[
					{
						fieldname: "from_date",
						fieldtype: "Date",
						label: __("From Date"),
						reqd: 1,
						default: this.range[0],
					},
					{ fieldtype: "Column Break" },
					{
						fieldname: "to_date",
						fieldtype: "Date",
						label: __("To Date"),
						reqd: 1,
						default: this.range[1],
					},
				],
				(values) => this.show_from(values.from_date, values.to_date),
				__("Tips of which period?"),
				__("Show")
			);
		}

		show_from(start, end) {
			this.period = "between";
			// Typed the wrong way round, the days are put back in order, as the server reads them
			this.range = [start, end].sort();
			this.off.clear();
			this.refresh();
		}

		show_older() {
			this.show_from(this.held.older.since, this.range[1]);
		}

		// ---- who is paid
		tick(box) {
			this.off[box.checked ? "delete" : "add"](box.dataset.who);
			this.draw();
		}

		tick_all(checked) {
			this.off = new Set(checked ? [] : this.held.waiting.people.map((row) => row.who));
			this.draw();
		}

		ticked() {
			return this.held.waiting.people.filter((row) => !this.off.has(row.who));
		}

		// ---- the drawing
		draw() {
			const { waiting, handed, older, may_hand_out } = this.held;
			const pressed = (key) => (this.period === key ? "true" : "false");
			const range = `${day(this.range[0])} – ${day(this.range[1])}`;
			this.root.innerHTML = `
				<div class="npt-row">
					${PERIODS.map(
						([key, label]) =>
							`<button type="button" class="npt-btn" data-do="choose" data-period="${key}" aria-pressed="${pressed(
								key
							)}">${esc(label())}</button>`
					).join("")}
					<button type="button" class="npt-btn" data-do="between" aria-pressed="${pressed("between")}">${
				this.period === "between" ? esc(range) : esc(__("From … to …"))
			}</button>
					<span class="npt-gap"></span>
					<button type="button" class="npt-btn" data-do="print_waiting" ${
						waiting.count ? "" : "disabled"
					}>${esc(__("Print the sheet"))}</button>
					<button type="button" class="npt-btn" data-do="excel" ${
						waiting.count || handed.total ? "" : "disabled"
					}>Excel</button>
					${
						may_hand_out
							? `<button type="button" class="npt-btn strong" data-do="hand_out" data-neo-page-action="" ${
									this.ticked().length ? "" : "disabled"
							  }>${esc(__("Hand out the tips"))}…</button>`
							: ""
					}
				</div>
				${this.tiles()}
				${
					older.total
						? `<div class="npt-note">${esc(
								__("{0} still to hand out from before, since {1}.", [
									money(older.total),
									day(older.since),
								])
						  )} <button type="button" class="npt-link" data-do="show_older">${esc(
								__("Show them")
						  )}</button></div>`
						: ""
				}
				${this.people(range)}
				${this.history()}`;
			this.balance();
		}

		tiles() {
			const { waiting, handed, currency } = this.held;
			const people = waiting.people.length;
			const tiles = [
				[
					`${currency} · ${__("To hand out")}`,
					waiting.total,
					waiting.count
						? `${tips_words(waiting.count)}, ${people_words(people)}`
						: __("Nothing to hand out"),
					true,
				],
				[__("In cash"), waiting.cash, __("left with the money of the till")],
				[__("Card and Twint"), waiting.other, __("reached the bank")],
				[
					__("Already handed out"),
					handed.total,
					handed.last ? __("the last on {0}", [day(handed.last)]) : "",
				],
			];
			return `<div class="neo-dashboard-skin"><div class="widget-group-body neo-tiles neo-tiles--variation">${tiles
				.map(
					([label, value, line, hi]) => `
					<div class="widget number-widget-box ${hi ? "npt-tile-hi" : ""}">
						<div class="widget-head"><div class="widget-label"><div class="widget-title"><span class="ellipsis" title="${esc(
							label
						)}">${esc(label)}</span></div></div></div>
						<div class="widget-body"><div class="widget-content"><div class="number">${esc(
							money(value)
						)}</div></div></div>
						<div class="widget-footer"><div class="neo-tile-foot"><span title="${esc(line)}">${esc(
						line
					)}</span></div></div>
					</div>`
				)
				.join("")}</div></div>`;
		}

		balance() {
			const engine = frappe.neo_tile;
			const tiles = [...this.root.querySelectorAll(".neo-tiles > .widget")];
			if (!engine || !engine.tileColumns) return;
			const columns = engine.tileColumns(tiles.length);
			tiles.forEach((tile, index) => engine.placeTile(tile, columns[index]));
		}

		people(range) {
			const { waiting, handed, may_hand_out } = this.held;
			const head = `<header><h2>${esc(__("By person"))}</h2><small>${esc(range)}, ${esc(
				__("not handed out yet")
			)}</small></header>`;
			if (!waiting.count) {
				return `<section class="npt-card">${head}<div class="npt-empty">${esc(
					handed.total
						? __("Every tip of this period was handed out.")
						: __("No tip in this period.")
				)}</div></section>`;
			}
			const kept = this.ticked();
			const box = (attributes, checked) =>
				may_hand_out
					? `<td class="tick"><input type="checkbox" ${attributes} ${
							checked ? "checked" : ""
					  }></td>`
					: "";
			const cells = (row) =>
				waiting.modes
					.map(({ mode }) => `<td>${esc(money(row.modes[mode] || 0))}</td>`)
					.join("");
			const total = { count: 0, total: 0, modes: {} };
			kept.forEach((row) => {
				total.count += row.count;
				total.total += row.total;
				waiting.modes.forEach(({ mode }) => {
					total.modes[mode] = (total.modes[mode] || 0) + (row.modes[mode] || 0);
				});
			});
			return `<section class="npt-card">${head}<div class="npt-scroll"><table class="npt-table">
				<thead><tr>
					${
						may_hand_out
							? `<th class="tick"><input type="checkbox" data-all aria-label="${esc(
									__("Select All")
							  )}" ${kept.length === waiting.people.length ? "checked" : ""}></th>`
							: ""
					}
					<th class="l">${esc(__("Person"))}</th><th>${esc(__("Count", null, "Tips"))}</th>
					${waiting.modes.map(({ label }) => `<th>${esc(label)}</th>`).join("")}<th>${esc(
				__("To hand out")
			)}</th>
				</tr></thead>
				<tbody>
					${waiting.people
						.map(
							(row) => `<tr class="${this.off.has(row.who) ? "off" : ""}">${box(
								`data-who="${esc(row.who)}" aria-label="${esc(row.who)}"`,
								!this.off.has(row.who)
							)}
						<td class="l who">${esc(row.who)}</td><td>${row.count}</td>${cells(row)}<td class="who">${esc(
								money(row.total)
							)}</td></tr>`
						)
						.join("")}
					<tr class="total">${may_hand_out ? "<td></td>" : ""}<td class="l">${esc(__("Total"))}</td><td>${
				total.count
			}</td>${cells(total)}<td>${esc(money(total.total))}</td></tr>
				</tbody></table></div>
				<div class="npt-foot"><button type="button" class="npt-link" data-do="each_tip">${esc(
					__("See every tip")
				)} →</button></div></section>`;
		}

		history() {
			const { list } = this.held.handed;
			if (!list.length) return "";
			const link = (row) =>
				row.doctype
					? `<a href="${esc(frappe.utils.get_form_link(row.doctype, row.name))}">${esc(
							row.name
					  )}</a>`
					: esc(__("Marked by hand"));
			const paper = (row) =>
				row.doctype !== "Tip Payout"
					? ""
					: `<button type="button" class="npt-link" data-do="print_payout" data-payout="${esc(
							row.name
					  )}">${esc(__("Sheet"))}</button>`;
			const signed = (row) => {
				if (row.doctype !== "Tip Payout") return "";
				return row.signed
					? `<a class="npt-done" href="${esc(
							row.signed
					  )}" target="_blank" rel="noopener">✓ ${esc(__("Signed sheet"))}</a>`
					: `<button type="button" class="npt-link" data-do="attach" data-payout="${esc(
							row.name
					  )}">${esc(__("Attach the signed sheet"))}</button>`;
			};
			return `<section class="npt-card"><header><h2>${esc(
				__("Handed out")
			)}</h2></header><div class="npt-scroll"><table class="npt-table">
				<thead><tr><th class="l">${esc(__("Date"))}</th><th class="l">${esc(
				__("Given by")
			)}</th><th class="l">${esc(__("Money from"))}</th>
					<th>${esc(__("People", null, "Tips"))}</th><th>${esc(__("Total"))}</th><th class="l">${esc(
				__("Trace")
			)}</th><th></th><th></th></tr></thead>
				<tbody>${list
					.map(
						(row) => `<tr><td class="l">${
							row.day ? esc(day(row.day)) : ""
						}</td><td class="l">${esc(row.by)}</td>
						<td class="l">${esc(row.money)}</td><td>${row.count}${
							row.shared ? ` · ${esc(__("shared"))}` : ""
						}</td>
						<td class="who">${esc(money(row.total))}</td><td class="l">${link(row)}</td><td>${paper(
							row
						)}</td><td>${signed(row)}</td></tr>`
					)
					.join("")}</tbody></table></div></section>`;
		}

		// ---- the papers
		asked_period() {
			return {
				from_date: this.range[0],
				to_date: this.range[1],
				company: this.held.company || "",
			};
		}

		print_waiting() {
			window.open(url("waiting_sheet", this.asked_period()), "_blank");
		}

		excel() {
			window.open(url("workbook", this.asked_period()), "_blank");
		}

		print_payout(button) {
			window.open(url("payout_sheet", { payout: button.dataset.payout }), "_blank");
		}

		attach(button) {
			const payout = button.dataset.payout;
			new frappe.ui.FileUploader({
				doctype: "Tip Payout",
				docname: payout,
				allow_multiple: false,
				restrictions: { allowed_file_types: ["image/*", ".pdf"] },
				on_success: async (file) => {
					await call(
						"file_the_signed_sheet",
						{ payout, file_url: file.file_url },
						{ type: "POST" }
					);
					this.refresh();
				},
			});
		}

		each_tip() {
			frappe.route_options = { tip_date: ["between", this.range], status: "Collected" };
			frappe.set_route("List", "Restaurant Tip", "List");
		}

		hand_out() {
			new HandOut(this).open();
		}
	}

	// The window that hands the tips out: how they are shared, who receives what, where the money comes from
	class HandOut {
		constructor(tab) {
			this.tab = tab;
			this.rows = tab.ticked();
			this.total =
				Math.round(this.rows.reduce((sum, row) => sum + row.total, 0) * 100) / 100;
		}

		async open() {
			const ways = await call("ways", { company: this.tab.held.company });
			if (!ways) return;
			this.group = ways.group;
			// Whoever rang up a tip has a part too, an account without a staff record included
			const known = new Set(this.group.map((person) => person.name.trim().toLowerCase()));
			this.rows
				.filter((row) => !known.has(row.who.trim().toLowerCase()))
				.forEach((row) =>
					this.group.push({ name: row.who, employee: null, parts: 1, ticked: true })
				);
			this.sessions = ways.sessions;
			this.share = ways.share;
			// Their own drawer, or the only one: a colleague's is never chosen for them
			const own = ways.sessions.find((row) => row.mine);
			this.session = (own || (ways.sessions.length === 1 ? ways.sessions[0] : {})).name || null;
			this.account = ways.account || "";
			const till = ways.sessions.length ? "Till" : "Other account";
			this.from =
				ways.money_from && (ways.money_from !== "Till" || ways.sessions.length)
					? ways.money_from
					: till;
			this.dialog = new frappe.ui.Dialog({
				title: __("Hand out {0}", [money(this.total)]),
				eyebrow: __("Tips", null, "Closing"),
				size: "large",
				placement: "side",
				fields: [
					{ fieldname: "body", fieldtype: "HTML" },
					{
						fieldname: "account",
						fieldtype: "Link",
						options: "Account",
						label: __("Account the money comes from"),
						default: this.account,
						get_query: () => ({
							filters: {
								company: this.tab.held.company,
								is_group: 0,
								disabled: 0,
								// the sum is in the company's money: an account in another one cannot pay it
								account_currency: this.tab.held.currency,
							},
						}),
						onchange: () => {
							this.account = this.dialog.get_value("account");
							this.say();
						},
					},
				],
				primary_action_label: __("Hand out and print"),
				primary_action: () => this.submit(),
			});
			this.body = this.dialog.fields_dict.body.$wrapper[0];
			this.body.classList.add("npt-win");
			this.body.addEventListener("click", (event) => this.clicked(event));
			this.body.addEventListener("change", (event) => this.changed(event));
			this.body.addEventListener("keydown", (event) => {
				if (event.key !== "Enter" || !event.target.matches("[data-new-person]")) return;
				event.preventDefault();
				event.stopPropagation();
				this.add_person();
			});
			if (this.dialog.set_aside) this.dialog.set_aside(() => this.aside());
			this.draw();
			this.dialog.show();
			await this.count_shares();
		}

		draw() {
			const choice = (kind, value, title, line, disabled) =>
				`<button type="button" class="npt-choice" data-${kind}="${value}" aria-pressed="${
					(kind === "share" ? this.share : this.from) === value
				}" ${disabled ? "disabled" : ""}><b>${esc(title)}</b><span>${esc(
					line
				)}</span></button>`;
			const shared = this.share === SHARED;
			const no_session = !this.sessions.length;
			this.body.innerHTML = `
				<h3>${esc(__("How are they shared?"))}</h3>
				<div class="npt-choices">
					${choice(
						"share",
						"Each their own",
						__("Each their own"),
						__("Each person receives the tips rung up under their name.")
					)}
					${choice(
						"share",
						SHARED,
						__("Shared between everybody"),
						__("The sum is divided between the people ticked, kitchen included.")
					)}
				</div>
				<h3>${esc(__("Who receives what?"))}</h3>
				<div class="npt-lines">${shared ? this.shared_lines() : this.own_lines()}</div>
				${
					shared
						? `<div class="npt-add"><input type="text" data-new-person placeholder="${esc(
								__("Another person")
						  )}" aria-label="${esc(
								__("Another person")
						  )}"><button type="button" class="npt-btn" data-add>${esc(
								__("Add")
						  )}</button></div>`
						: ""
				}
				<h3>${esc(__("Where does the money come from?"))}</h3>
				<div class="npt-choices">
					${choice(
						"from",
						"Till",
						__("The drawer of a till"),
						no_session
							? __("No till session is open now.")
							: __("The closing of the session counts it."),
						no_session
					)}
					${choice(
						"from",
						"Other account",
						__("Another account"),
						__("The safe, the bank: Neoffice books it out.")
					)}
					${choice("from", "Already given", __("Already given"), __("Written down, nothing is booked."))}
				</div>
				${
					this.from === "Till"
						? `<div class="npt-from"><select data-session aria-label="${esc(
								__("Till session")
						  )}">${
								this.session ? "" : `<option value="">${esc(__("Whose drawer?"))}</option>`
						  }${this.sessions
								.map(
									(row) =>
										`<option value="${esc(row.name)}" ${
											row.name === this.session ? "selected" : ""
										}>${esc(row.label)}</option>`
								)
								.join("")}</select></div>`
						: ""
				}`;
			this.dialog.set_df_property(
				"account",
				"hidden",
				this.from === "Other account" ? 0 : 1
			);
			this.say();
		}

		own_lines() {
			return this.rows
				.map(
					(row) =>
						`<div class="npt-line"><span class="name">${esc(
							row.who
						)}</span><span class="sum">${esc(money(row.total))}</span></div>`
				)
				.join("");
		}

		shared_lines() {
			return this.group
				.map(
					(
						person,
						index
					) => `<label class="npt-line"><input type="checkbox" data-person="${index}" ${
						person.ticked ? "checked" : ""
					}>
						<span class="name">${esc(person.name)}</span>
						${
							person.ticked
								? `<input type="number" class="part" data-part="${index}" min="0" step="0.5" value="${esc(
										person.parts
								  )}" title="${esc(__("Parts", null, "Tips"))}" aria-label="${esc(
										__("Parts of {0}", [person.name])
								  )}">`
								: ""
						}
						<span class="sum" data-sum="${index}">${
						person.ticked ? esc(money(person.amount || 0)) : ""
					}</span></label>`
				)
				.join("");
		}

		receivers() {
			return this.share === SHARED
				? this.group.filter((person) => person.ticked && Number(person.parts) > 0)
				: this.rows;
		}

		// The server shares the sum: one rule for what is shown and what is written
		async count_shares() {
			if (this.share !== SHARED) return;
			const people = this.receivers();
			const asked = (this.asked = {});
			const amounts = people.length
				? await call("shares", {
						total: this.total,
						parts: JSON.stringify(people.map((person) => Number(person.parts))),
				  })
				: [];
			if (asked !== this.asked || !amounts) return;
			this.group.forEach((person) => (person.amount = 0));
			people.forEach((person, index) => (person.amount = amounts[index]));
			this.group.forEach((person, index) => {
				const cell = this.body.querySelector(`[data-sum="${index}"]`);
				if (cell) cell.textContent = person.ticked ? money(person.amount) : "";
			});
			this.say();
		}

		clicked(event) {
			const share = event.target.closest("[data-share]");
			const from = event.target.closest("[data-from]");
			if (share) {
				this.share = share.dataset.share;
				this.draw();
				this.count_shares();
			} else if (from && !from.disabled) {
				this.from = from.dataset.from;
				this.draw();
			} else if (event.target.closest("[data-add]")) this.add_person();
		}

		changed({ target }) {
			if (target.matches("[data-person]")) {
				this.group[target.dataset.person].ticked = target.checked;
				this.draw();
				this.count_shares();
			} else if (target.matches("[data-part]")) {
				this.group[target.dataset.part].parts = Math.max(0, Number(target.value) || 0);
				this.count_shares();
			} else if (target.matches("[data-session]")) {
				this.session = target.value || null;
				this.say();
			}
		}

		add_person() {
			const field = this.body.querySelector("[data-new-person]");
			const name = field.value.trim();
			if (!name) return field.focus();
			this.group.push({ name, employee: null, parts: 1, ticked: true });
			this.draw();
			this.count_shares();
			this.body.querySelector("[data-new-person]").focus();
		}

		money_words() {
			if (this.from === "Till")
				return (this.sessions.find((row) => row.name === this.session) || {}).label || "";
			return this.from === "Other account" ? this.account : __("Already given");
		}

		missing() {
			if (!this.receivers().length) return __("Tick the people who share the tips.");
			if (this.from === "Till" && !this.session)
				return __("Choose the drawer the money comes from.");
			if (this.from === "Other account" && !this.account)
				return __("Choose the account the money comes from.");
			return "";
		}

		say() {
			this.dialog.get_primary_btn().prop("disabled", Boolean(this.missing()));
			if (this.dialog.refresh_aside) this.dialog.refresh_aside();
		}

		aside() {
			const people = this.receivers();
			const missing = this.missing();
			return `<div class="npt-aside"><div>${esc(this.tab.held.currency)} · ${esc(
				__("To hand out")
			)}</div><div class="big">${esc(money(this.total))}</div><dl>
				<div><dt>${esc(__("To"))}</dt><dd>${esc(people_words(people.length))}${
				this.share === SHARED ? `, ${esc(__("shared"))}` : ""
			}</dd></div>
				<div><dt>${esc(__("Money from"))}</dt><dd>${esc(this.money_words() || "–")}</dd></div>
				<div><dt>${esc(__("Then", null, "Tips"))}</dt><dd>${esc(
				missing || __("The sheet opens, one line per person to sign.")
			)}</dd></div></dl></div>`;
		}

		async submit() {
			if (this.missing()) return;
			// Opened by the click itself: a page opened after the answer would be blocked by the browser
			const sheet = window.open("", "_blank");
			try {
				const payout = await call(
					"hand_out",
					{
						from_date: this.tab.range[0],
						to_date: this.tab.range[1],
						company: this.tab.held.company,
						who: JSON.stringify(this.rows.map((row) => row.who)),
						total: this.total,
						share: this.share,
						money_from: this.from,
						group: this.share === SHARED ? JSON.stringify(this.receivers()) : null,
						opening_shift: this.from === "Till" ? this.session : null,
						account: this.from === "Other account" ? this.account : null,
					},
					{ type: "POST", freeze: true }
				);
				if (sheet) sheet.location = url("payout_sheet", { payout: payout.name });
				this.dialog.hide();
				frappe.show_alert({
					message: __("{0} handed out", [money(payout.total)]),
					indicator: "green",
				});
			} catch (error) {
				// The server's words are on screen; the tab is read again, a tip may have been rung up or paid meanwhile
				if (sheet) sheet.close();
			}
			this.tab.off.clear();
			this.tab.refresh();
		}
	}

	frappe.pages["neoresto-tips"].on_page_load = function (wrapper) {
		const page = frappe.ui.make_app_page({
			parent: wrapper,
			title: __("Tips", null, "Closing"),
			single_column: true,
		});
		wrapper.neoresto_tips = new NeorestoTips(page);
	};
	frappe.pages["neoresto-tips"].on_page_show = function (wrapper) {
		if (wrapper.neoresto_tips) wrapper.neoresto_tips.refresh();
	};
})();

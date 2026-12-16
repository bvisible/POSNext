//// Neoffice — added file (no upstream equivalent). The windows of a restaurant's first steps, opened from the band of the Resto
//// home (neoffice_theme: `frappe.neo_space_openers`, the registry other apps already use) and from the welcome's « Opening hours » line (asked on 16.12.2026). The window
//// model of the design system, §6.18: a drawer, the step bar, what will be created at the right, one scroll. Server:
//// pos_next/api/restaurant_setup.py. Explanations sit behind bulbs, never as permanent text.
(() => {
	if (window.frappe?.neo_restaurant_setup) return;
	frappe.provide("frappe.neo_space_openers");
	frappe.neo_restaurant_setup = true;

	const API = "pos_next.api.restaurant_setup.";
	const ORDER = ["tables", "stations", "menu", "trial"];
	const esc = (v) => frappe.utils.escape_html(v == null ? "" : String(v));
	const call = (method, args) => frappe.xcall(API + method, args || {});
	const BULB =
		'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/></svg>';
	const bulb = (text) =>
		`<button type="button" class="nrs-bulb" data-toggle="tooltip" title="${esc(
			text
		)}" aria-label="${esc(text)}">${BULB}</button>`;
	const label = (text, help) =>
		`<div class="nrs-label">${esc(text)}${help ? bulb(help) : ""}</div>`;
	const link = (action, text) =>
		`<button type="button" class="btn btn-link nrs-link" data-a="${action}">${esc(
			text
		)}</button>`;
	const chip = (action, text, on, extra = "") =>
		`<button type="button" class="nrs-chip${
			on ? " on" : ""
		}" data-a="${action}" aria-pressed="${on}" ${extra}>${on ? "✓ " : ""}${esc(
			text
		)}</button>`;
	const stepper = (field, value) =>
		`<span class="nrs-stepper"><button type="button" data-a="${field}-minus" aria-label="${esc(
			__("Less")
		)}">−</button><b>${value}</b>` +
		`<button type="button" data-a="${field}-plus" aria-label="${esc(
			__("More")
		)}">+</button></span>`;
	const line = (name, value) =>
		`<div class="nrs-line"><span>${esc(name)}</span><b>${value}</b></div>`;
	const card = (eyebrow, title, html) =>
		`<div class="dlg-aside-eyebrow">${esc(eyebrow)}</div><h3 class="nrs-card-title">${esc(
			title
		)}</h3>${html}`;
	const STATION_STEPS = () => ({
		Pending: __("Pending"),
		Preparing: __("Preparing"),
		Ready: __("Ready"),
	});
	const flow = (names) =>
		`<span class="nrs-flow">${names
			.map((n) => `<span class="nrs-pill">${esc(n)}</span>`)
			.join('<span class="nrs-arrow">›</span>')}</span>`;

	const CSS = `
.nrs-window .nrs-label{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--dlg-eyebrow-color);margin:4px 0 8px}
.nrs-window .nrs-bulb{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:0;background:transparent;color:var(--text-muted);border-radius:8px;cursor:help}
.nrs-window .nrs-bulb svg{width:16px;height:16px}
.nrs-window .nrs-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:10px}
.nrs-window .nrs-chip{min-height:36px;padding:0 14px;border-radius:999px;border:1px solid var(--dlg-border);background:var(--dlg-outline-bg);color:var(--dlg-outline-fg);cursor:pointer}
.nrs-window .nrs-chip.on{background:var(--dlg-ink);border-color:var(--dlg-ink);color:var(--dlg-ink-fg);font-weight:700}
.nrs-window .nrs-chip.add{border-style:dashed}
.nrs-window .nrs-box{border:1px solid var(--dlg-border);border-radius:14px;background:var(--dlg-outline-bg);padding:14px 16px;margin-bottom:12px}
.nrs-window .nrs-box h4{margin:0;font-size:17px}
.nrs-window .nrs-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}
.nrs-window .nrs-sub{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-top:10px;padding-top:10px;border-top:1px solid var(--dlg-border)}
.nrs-window .nrs-stepper{display:inline-flex;align-items:center;border:1px solid var(--dlg-border);border-radius:10px;overflow:hidden}
.nrs-window .nrs-stepper button{width:36px;height:36px;border:0;background:var(--dlg-step-done-bg);color:var(--text-color);font-size:18px;line-height:1}
.nrs-window .nrs-stepper b{min-width:40px;text-align:center}
.nrs-window .nrs-seg{display:inline-flex;flex-wrap:wrap;border:1px solid var(--dlg-border);border-radius:10px;overflow:hidden}
.nrs-window .nrs-seg button{min-height:36px;min-width:40px;padding:0 12px;border:0;border-right:1px solid var(--dlg-border);background:transparent;color:var(--text-color)}
.nrs-window .nrs-seg button:last-child{border-right:0}
.nrs-window .nrs-seg button.on{background:var(--dlg-ink);color:var(--dlg-ink-fg);font-weight:700}
.nrs-window .nrs-push{margin-left:auto}
.nrs-window .nrs-shape{display:block;width:14px;height:14px;border:2px solid currentColor;border-radius:3px}
.nrs-window .nrs-shape.round{border-radius:50%}
.nrs-window .nrs-link{padding:4px 0;color:var(--dlg-link-color);font-weight:600}
.nrs-window .nrs-line{display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid var(--dlg-border)}
.nrs-window .nrs-line b{text-align:right}
.nrs-window .nrs-card-title{margin:0 0 12px;font-size:19px}
.nrs-window .nrs-plan{border:1px solid var(--dlg-border);border-radius:12px;background:var(--dlg-bg);padding:10px 12px;margin-top:10px}
.nrs-window .nrs-tables{display:flex;flex-wrap:wrap;gap:8px}
.nrs-window .nrs-t{display:flex;align-items:center;justify-content:center;width:30px;height:30px;border:1.5px solid var(--text-color);border-radius:6px;font-size:11px}
.nrs-window .nrs-t.round{border-radius:50%}
.nrs-window .nrs-flow{display:inline-flex;flex-wrap:wrap;align-items:center;gap:6px}
.nrs-window .nrs-pill{display:inline-flex;align-items:center;min-height:28px;padding:0 10px;border-radius:8px;background:var(--dlg-step-done-bg);font-size:13px;font-weight:700}
.nrs-window .nrs-arrow{color:var(--text-muted)}
.nrs-window .nrs-choices{display:flex;flex-wrap:wrap;gap:10px}
.nrs-window .nrs-choice{flex:1 1 160px;text-align:left;border:1px solid var(--dlg-border);border-radius:14px;background:var(--dlg-outline-bg);color:var(--text-color);padding:14px 16px}
.nrs-window .nrs-choice.on{border:2px solid var(--dlg-ink);padding:13px 15px}
.nrs-window .nrs-choice b{display:block;font-size:17px}
.nrs-window .nrs-choice small{display:block;color:var(--dlg-link-color)}
.nrs-window .nrs-family{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:8px}
.nrs-window .nrs-family input{flex:1 1 160px}
.nrs-window .nrs-family select{flex:0 1 180px}
.nrs-window select,.nrs-window input[type=text],.nrs-window input[type=time]{height:36px;border:1px solid var(--dlg-border);border-radius:8px;background:var(--dlg-outline-bg);color:var(--text-color);padding:0 10px}
.nrs-window .nrs-day{min-width:44px;height:36px;border-radius:10px;border:1px solid var(--dlg-border);background:var(--dlg-outline-bg);color:var(--dlg-outline-fg)}
.nrs-window .nrs-day.on{background:var(--dlg-ink);border-color:var(--dlg-ink);color:var(--dlg-ink-fg);font-weight:700}
.nrs-window .nrs-ok{color:var(--dlg-step-done);font-weight:700}
[data-theme="dark"] .nrs-window .nrs-ok{color:var(--green-400,#4ade80)}
.nrs-window .nrs-qr{display:block;width:180px;height:180px;margin-top:10px;background:#fff;border-radius:8px}
`;
	let styled = false;
	const style = () => {
		if (styled) return;
		styled = true;
		frappe.dom.set_style(CSS, "neo-restaurant-setup");
	};

	// ─── The shell every window shares ──────────────────────────────────────

	function shell({ step, title, eyebrow, state, ink, on_ink, after, back, footer }) {
		style();
		const dialog = new frappe.ui.Dialog({
			title,
			eyebrow: eyebrow || __("Getting started · Resto"),
			size: "extra-large",
			placement: "side",
			fields: [{ fieldtype: "HTML", fieldname: "body" }],
			primary_action_label: ink,
			primary_action: () => on_ink(),
		});
		dialog.rail_fold = false;
		dialog.$wrapper.addClass("nrs-window");
		if (step && dialog.set_steps) {
			const done = {
				tables: state.tables > 0,
				stations: state.stations.some((s) => s.is_active),
				menu: state.menu,
				trial: state.trial,
			};
			const labels = {
				tables: __("Tables"),
				stations: __("Preparation"),
				menu: __("Menu", null, "Restaurant setup"),
				trial: __("Trial"),
			};
			dialog.set_steps(
				ORDER.map((key) =>
					key === step
						? { label: labels[key] }
						: { label: labels[key], done: Boolean(done[key]) }
				),
				ORDER.indexOf(step)
			);
		}
		if (back && dialog.set_back) dialog.set_back(back, "← " + __("Back"));
		for (const [text, action] of footer || []) dialog.add_footer_link?.(text, action);
		dialog.moving = false;
		dialog.on_hide = () => {
			dialog.on_leave?.();
			if (!dialog.moving) after?.();
		};
		dialog.$wrapper.one("hidden.bs.modal", () => setTimeout(() => dialog.$wrapper.remove()));
		return dialog;
	}

	/** Close a window whose work is done or left on purpose: nothing to ask about. */
	const close = (dialog) => {
		dialog.neo_closable = true;
		dialog.hide();
	};

	/** Close one window to open another: the band is redrawn only when the chain ends. */
	const leave = (dialog, then) => {
		dialog.moving = true;
		close(dialog);
		then?.();
	};

	/** The body and what will be created, drawn again from the window's own data. */
	function painter(dialog, body, aside) {
		const $body = dialog.fields_dict.body.$wrapper;
		if (dialog.set_aside) dialog.set_aside(() => aside());
		return () => {
			$body.html(body());
			dialog.refresh_aside?.();
			$body.find("[data-toggle=tooltip]").tooltip?.({ trigger: "hover focus" });
			dialog.$wrapper
				.find(".modal-aside [data-toggle=tooltip]")
				.tooltip?.({ trigger: "hover focus" });
		};
	}

	const on_body = (dialog, handler) => {
		dialog.fields_dict.body.$wrapper.on("click", "[data-a]", function (event) {
			event.preventDefault();
			handler(this.dataset.a, this);
		});
	};

	const busy = (dialog, promise) => {
		const $b = dialog.get_primary_btn();
		$b.prop("disabled", true);
		return promise.finally(() => $b.prop("disabled", false));
	};

	const next_of = (step) => ORDER[ORDER.indexOf(step) + 1];
	const previous_of = (step) => ORDER[ORDER.indexOf(step) - 1];

	const skip = async (step, dialog, after) => {
		await frappe.xcall("neoffice_theme.module_home.skip_step", {
			step: `restaurant.${step}`,
			workspace: "Resto",
		});
		const next = next_of(step);
		if (next) return leave(dialog, () => open(next, after));
		close(dialog);
	};
	const skip_footer = (step, dialog_of, after) => [
		[__("Skip this step"), () => skip(step, dialog_of(), after)],
	];

	// ─── 1. Tables ──────────────────────────────────────────────────────────

	function tables_window(state, after) {
		const names = state.areas.map((a) => a.area_name);
		const rooms = state.areas.map((a) => ({
			name: a.area_name,
			existing: a.tables,
			on: false,
			rows: [{ count: 0, seats: 4, shape: "Square" }],
		}));
		for (const [name, on, rows] of [
			[
				__("Dining room"),
				!state.tables,
				[
					{ count: 8, seats: 4, shape: "Square" },
					{ count: 2, seats: 6, shape: "Square" },
				],
			],
			[__("Terrace"), false, [{ count: 6, seats: 2, shape: "Round" }]],
			[__("Bar"), false, [{ count: 4, seats: 2, shape: "Round" }]],
		]) {
			if (!names.some((n) => n.toLowerCase() === name.toLowerCase()))
				rooms.push({ name, on, rows });
		}
		const chosen = () => rooms.filter((r) => r.on);
		const count_of = (room) => room.rows.reduce((t, r) => t + r.count, 0);
		const seats_of = (room) => room.rows.reduce((t, r) => t + r.count * r.seats, 0);
		const total = () => chosen().reduce((t, r) => t + count_of(r), 0);
		let dialog;
		const ink = () => (total() ? __("Create {0} tables", [total()]) : __("Create tables"));
		const body = () =>
			label(__("Your rooms")) +
			`<div class="nrs-row">${rooms
				.map((r, i) => chip(`room:${i}`, r.name, r.on))
				.join("")}<button type="button" class="nrs-chip add" data-a="add-room">+ ${esc(
				__("Another room")
			)}</button></div>` +
			rooms
				.map((room, i) => {
					if (!room.on) return "";
					const rows = room.rows
						.map(
							(row, j) =>
								`<div class="nrs-row">${stepper(
									`count:${i}:${j}`,
									row.count
								)}<span>${esc(__("tables of"))}</span>${stepper(
									`seats:${i}:${j}`,
									row.seats
								)}<span>${esc(__("seats"))}</span>` +
								`<span class="nrs-seg nrs-push"><button type="button" data-a="square:${i}:${j}" class="${
									row.shape === "Square" ? "on" : ""
								}" aria-label="${esc(
									__("Square tables")
								)}"><i class="nrs-shape"></i></button>` +
								`<button type="button" data-a="round:${i}:${j}" class="${
									row.shape === "Round" ? "on" : ""
								}" aria-label="${esc(
									__("Round tables")
								)}"><i class="nrs-shape round"></i></button></span></div>`
						)
						.join("");
					const has = room.existing
						? `<span class="text-muted">${esc(
								__("{0} tables already", [room.existing])
						  )}</span>`
						: "";
					return `<div class="nrs-box"><div class="nrs-head"><h4>${esc(
						room.name
					)}</h4>${has}</div>${rows}${link(
						`add-row:${i}`,
						"+ " + __("Another size")
					)}</div>`;
				})
				.join("") +
			`<div class="nrs-row">${link(
				"no-tables",
				__("I have no tables (counter, takeaway)")
			)}${bulb(
				__(
					"The till then sells at the counter and to take away. Tables can be added at any time."
				)
			)}</div>`;
		const aside = () => {
			let number = state.next_number;
			const lines = chosen()
				.map((r) =>
					line(r.name, esc(__("{0} tables · {1} seats", [count_of(r), seats_of(r)])))
				)
				.join("");
			const plans = chosen()
				.filter((r) => count_of(r))
				.map((r) => {
					const squares = r.rows
						.flatMap((row) => Array.from({ length: row.count }, () => row.shape))
						.map(
							(shape) =>
								`<span class="nrs-t${
									shape === "Round" ? " round" : ""
								}">${number++}</span>`
						);
					const more =
						squares.length > 24
							? `<span class="nrs-t">+${squares.length - 24}</span>`
							: "";
					return `<div class="nrs-plan">${label(r.name)}<div class="nrs-tables">${squares
						.slice(0, 24)
						.join("")}${more}</div></div>`;
				})
				.join("");
			return card(
				__("What will be created"),
				__("{0} tables, {1} seats", [
					total(),
					chosen().reduce((t, r) => t + seats_of(r), 0),
				]),
				lines +
					plans +
					`<div class="nrs-row">${esc(
						__("Move them on the floor plan afterwards")
					)}${bulb(__("In the till: Floor plan, then Edit."))}</div>`
			);
		};
		const create = () => {
			if (!total())
				return frappe.show_alert({
					message: __("Add at least one table."),
					indicator: "orange",
				});
			const payload = chosen().map((r) => ({ name: r.name, rows: r.rows }));
			return busy(
				dialog,
				call("create_tables", { rooms: payload }).then((r) => {
					frappe.show_alert({
						message: __("{0} tables created", [r.created]),
						indicator: "green",
					});
					leave(dialog, () => open("stations", after));
				})
			);
		};
		dialog = shell({
			step: "tables",
			title: __("Your dining room, in a few clicks"),
			state,
			ink: ink(),
			on_ink: create,
			after,
			footer: skip_footer("tables", () => dialog, after),
		});
		const paint = painter(dialog, body, aside);
		const redraw = () => {
			paint();
			dialog.set_primary_action(ink(), create);
		};
		let changed = false;
		dialog.neo_is_dirty = () => changed;
		on_body(dialog, (action) => {
			const [kind, i, j] = action.split(":");
			if (kind === "no-tables") return skip("tables", dialog, after);
			if (kind === "add-room") {
				return frappe.prompt(
					{
						fieldtype: "Data",
						fieldname: "name",
						label: __("Name of the room"),
						reqd: 1,
					},
					(v) => {
						rooms.push({
							name: v.name,
							on: true,
							rows: [{ count: 4, seats: 4, shape: "Square" }],
						});
						changed = true;
						redraw();
					}
				);
			}
			changed = true;
			if (kind === "room") {
				rooms[i].on = !rooms[i].on;
				if (rooms[i].on && !count_of(rooms[i]))
					rooms[i].rows = [{ count: 4, seats: 4, shape: "Square" }];
			} else if (kind === "add-row")
				rooms[i].rows.push({ count: 2, seats: 2, shape: "Square" });
			else if (kind === "square") rooms[i].rows[j].shape = "Square";
			else if (kind === "round") rooms[i].rows[j].shape = "Round";
			else {
				const [field, sign] = [kind, action.slice(action.lastIndexOf("-") + 1)];
				const row = rooms[i].rows[parseInt(j, 10)];
				const step = sign === "plus" ? 1 : -1;
				if (field === "count") row.count = Math.max(0, Math.min(99, row.count + step));
				else row.seats = Math.max(1, Math.min(30, row.seats + step));
			}
			redraw();
		});
		dialog.show();
		redraw();
	}

	// ─── 2. Who prepares ────────────────────────────────────────────────────

	function stations_window(state, after) {
		const printers = state.printers || [];
		const stations = state.stations.map((s) => ({
			name: s.station_name,
			type: s.station_type,
			id: s.name,
			output: !s.is_active ? "none" : s.paper_only ? "paper" : "screen",
			steps: s.steps,
			printer: s.printer || "",
		}));
		if (!stations.length) {
			stations.push({
				name: __("Kitchen"),
				type: "Kitchen",
				output: "screen",
				steps: ["Pending", "Preparing", "Ready"],
				printer: "",
			});
			stations.push({
				name: __("Bar"),
				type: "Bar",
				output: printers.length ? "paper" : "screen",
				steps: ["Pending", "Ready"],
				printer: printers.length === 1 ? printers[0].name : "",
			});
		}
		const active = () => stations.filter((s) => s.output !== "none");
		// a station that exists and is set to nothing is sent too: it is taken out of use
		const kept = () => stations.filter((s) => s.output !== "none" || s.id);
		const on_paper = (s) => s.output === "paper" || s.output === "both";
		let dialog, qr;
		const OUTPUTS = {
			screen: __("Screen"),
			paper: __("Paper ticket"),
			both: __("Both"),
			none: __("Nothing"),
		};
		// stations already there are saved, only the new ones are created
		const fresh = () => active().filter((s) => !s.id).length;
		const ink = () => {
			if (!fresh()) return __("Save the stations");
			return fresh() === 1 ? __("Create 1 station") : __("Create {0} stations", [fresh()]);
		};
		const sub = (s, i) => {
			let html = "";
			if (s.output === "screen" || s.output === "both") {
				html +=
					`<div class="nrs-sub"><span class="nrs-row"><b>${esc(
						__("Tablet of {0}", [s.name])
					)}</b>${bulb(
						__("A tablet scans the code and becomes the screen of this station.")
					)}</span>` +
					`<button type="button" class="btn btn-default btn-sm" data-a="qr:${i}">${esc(
						__("Show the QR code")
					)}</button></div>` +
					(qr && qr.index === i
						? `<img class="nrs-qr" alt="${esc(__("QR code of the tablet"))}" src="${
								qr.image
						  }">`
						: "");
			}
			if (s.output === "paper" || s.output === "both") {
				const options = printers
					.map(
						(p) =>
							`<option value="${esc(p.name)}" ${
								s.printer === p.name ? "selected" : ""
							}>${esc(p.label || p.name)}</option>`
					)
					.join("");
				html += printers.length
					? `<div class="nrs-sub"><b>${esc(
							__("Printer of {0}", [s.name])
					  )}</b><select data-printer="${i}"><option value="">${esc(
							__("Choose")
					  )}</option>${options}</select></div>`
					: `<div class="nrs-sub"><span class="nrs-row"><b>${esc(
							__("No printer yet")
					  )}</b>${bulb(
							__(
								"Add the printer in the till settings, then choose it here or there."
							)
					  )}</span></div>`;
			}
			return html;
		};
		const body = () =>
			label(
				__("Your stations"),
				__("A station is a place where dishes are prepared: the kitchen, the bar.")
			) +
			stations
				.map(
					(s, i) =>
						`<div class="nrs-box"><div class="nrs-head"><h4>${esc(
							s.name
						)}</h4><span class="nrs-seg">${Object.entries(OUTPUTS)
							.map(
								([key, text]) =>
									`<button type="button" data-a="out:${i}:${key}" class="${
										s.output === key ? "on" : ""
									}">${esc(text)}</button>`
							)
							.join("")}</span></div>${sub(s, i)}</div>`
				)
				.join("") +
			`<div class="nrs-row">${[
				[__("Pizza"), "Kitchen"],
				[__("Grill"), "Kitchen"],
			]
				.filter(
					([name]) => !stations.some((s) => s.name.toLowerCase() === name.toLowerCase())
				)
				.map(
					([name, type]) =>
						`<button type="button" class="nrs-chip add" data-a="add:${esc(
							name
						)}:${type}">+ ${esc(name)}</button>`
				)
				.join("")}<button type="button" class="nrs-chip add" data-a="add-other">+ ${esc(
				__("Another station")
			)}</button></div>` +
			label(
				__("The steps of a dish"),
				__("What the kitchen screen shows for each dish, from the order to the plate.")
			) +
			`<div class="nrs-box">${active()
				.map((s, i) => {
					const steps = s.steps || ["Pending", "Preparing", "Ready"];
					return `<div class="nrs-head nrs-row"><b>${esc(s.name)}</b>${flow(
						steps.map((x) => STATION_STEPS()[x] || __(x))
					)}${
						s.id ? "<span></span>" : link(`steps:${stations.indexOf(s)}`, __("Change"))
					}</div>`;
				})
				.join("")}</div>` +
			`<div class="nrs-row">${link("nobody", __("Nobody prepares (direct sale)"))}</div>`;
		const describe = (s) => {
			const printer = printers.find((p) => p.name === s.printer);
			const paper = printer
				? __("ticket · {0}", [printer.label || printer.name])
				: __("ticket · printer to choose");
			if (s.output === "screen") return __("screen · tablet to pair");
			if (s.output === "paper") return paper;
			return __("screen and {0}", [paper]);
		};
		const aside = () =>
			card(
				fresh() ? __("What will be created") : __("What will be set"),
				active().length === 1 ? __("1 station") : __("{0} stations", [active().length]),
				active()
					.map((s) => line(s.name, esc(describe(s))))
					.join("") +
					active()
						.map((s) =>
							line(
								__("Steps of {0}", [s.name]),
								String((s.steps || ["Pending", "Preparing", "Ready"]).length)
							)
						)
						.join("")
			);
		// A station that exists keeps the steps it has
		const payload = (list) =>
			list.map((s) => ({
				name: s.name,
				type: s.type,
				output: s.output,
				printer: s.printer,
				steps: s.id ? null : s.steps,
			}));
		const create = () => {
			if (!active().length && !stations.some((s) => s.id))
				return frappe.show_alert({
					message: __("Keep at least one station, or skip this step."),
					indicator: "orange",
				});
			const unchosen = printers.length && active().find((s) => on_paper(s) && !s.printer);
			if (unchosen)
				return frappe.show_alert({
					message: __("Choose the printer of {0}.", [unchosen.name]),
					indicator: "orange",
				});
			const unprinted = printers.length ? [] : active().filter((s) => !s.id && on_paper(s));
			return busy(
				dialog,
				call("create_stations", { stations: payload(kept()) }).then((r) => {
					frappe.show_alert({
						message: __("{0} stations ready", [r.stations.length]),
						indicator: "green",
					});
					for (const s of unprinted)
						frappe.show_alert(
							{
								message: __(
									"No printer yet: {0} shows on a screen until one is chosen.",
									[s.name]
								),
								indicator: "orange",
							},
							10
						);
					leave(dialog, () => open("menu", after));
				})
			);
		};
		dialog = shell({
			step: "stations",
			title: __("Who prepares the dishes?"),
			state,
			ink: ink(),
			on_ink: create,
			after,
			back: () => leave(dialog, () => open(previous_of("stations"), after)),
			footer: skip_footer("stations", () => dialog, after),
		});
		const paint = painter(dialog, body, aside);
		const redraw = () => {
			paint();
			dialog.set_primary_action(ink(), create);
		};
		let changed = false;
		dialog.neo_is_dirty = () => changed;
		dialog.fields_dict.body.$wrapper.on("change", "[data-printer]", function () {
			stations[this.dataset.printer].printer = this.value;
			changed = true;
			redraw();
		});
		const add = (name, type) => {
			if (stations.some((s) => s.name.trim().toLowerCase() === name.trim().toLowerCase()))
				return frappe.show_alert({
					message: __("{0} is already in the list.", [name]),
					indicator: "orange",
				});
			stations.push({
				name,
				type,
				output: "screen",
				steps: ["Pending", "Preparing", "Ready"],
				printer: "",
			});
			changed = true;
			redraw();
		};
		on_body(dialog, (action) => {
			const [kind, a, b] = action.split(":");
			if (kind === "add") return add(a, b);
			if (kind === "add-other") {
				return frappe.prompt(
					{
						fieldtype: "Data",
						fieldname: "name",
						label: __("Name of the station"),
						reqd: 1,
					},
					(v) => add(v.name, "Other")
				);
			}
			if (kind === "nobody") return skip("stations", dialog, after);
			if (kind === "qr") {
				const s = stations[a];
				const made = s.id
					? Promise.resolve(s.id)
					: call("create_stations", { stations: payload([s]) }).then(
							(r) => (s.id = r.stations[0].name)
					  );
				return made
					.then((id) => {
						// the station now exists: closing must not say that nothing was made
						dialog.neo_discard_message = __("The station {0} is already created.", [
							s.name,
						]);
						return call("tablet_code", { station: id });
					})
					.then((code) => {
						qr = { index: Number(a), image: code.image };
						redraw();
					});
			}
			changed = true;
			if (kind === "out") {
				stations[a].output = b;
				qr = null;
			} else if (kind === "steps") {
				const s = stations[a];
				s.steps = (s.steps || []).includes("Preparing")
					? ["Pending", "Ready"]
					: ["Pending", "Preparing", "Ready"];
			}
			redraw();
		});
		dialog.show();
		redraw();
	}

	// ─── 3. The menu ────────────────────────────────────────────────────────

	function menu_window(state, after) {
		const stations = state.stations.filter((s) => s.is_active);
		const of_type = (type) =>
			stations.find((s) => s.station_type === type)?.name || stations[0]?.name || "";
		const families = [
			{ name: __("Starters"), service_family: "Starter", station: of_type("Kitchen") },
			{ name: __("Mains"), service_family: "Main", station: of_type("Kitchen") },
			{ name: __("Desserts"), service_family: "Dessert", station: of_type("Kitchen") },
			{ name: __("Drinks"), service_family: "Drink", station: of_type("Bar") },
		];
		const nora = Boolean(frappe.ui?.NoraQuickChat);
		let way = nora ? "nora" : "self";
		let dialog;
		const named = () => families.filter((f) => f.name.trim());
		const ink = () =>
			way === "nora" ? __("Create and open Nora") : __("Create the families");
		const WAYS = [
			...(nora
				? [["nora", __("With Nora"), __("You say the dishes, she proposes, you confirm.")]]
				: []),
			["self", __("Myself"), __("Card by card, in the list of cards.")],
			["later", __("Later"), __("The next step goes on without a menu.")],
		];
		const body = () =>
			label(
				__("Your families, and who prepares them"),
				__(
					"The families of dishes on the menu. Each one goes to the station that prepares it."
				)
			) +
			families
				.map(
					(f, i) =>
						`<div class="nrs-family"><input type="text" data-family="${i}" value="${esc(
							f.name
						)}" aria-label="${esc(__("Family"))}">` +
						`<select data-station="${i}" aria-label="${esc(__("Station"))}">${stations
							.map(
								(s) =>
									`<option value="${esc(s.name)}" ${
										f.station === s.name ? "selected" : ""
									}>${esc(s.station_name)}</option>`
							)
							.join("")}<option value="" ${f.station ? "" : "selected"}>${esc(
							__("Nobody")
						)}</option></select></div>`
				)
				.join("") +
			`<div class="nrs-row"><button type="button" class="nrs-chip add" data-a="add">+ ${esc(
				__("Another family")
			)}</button></div>` +
			label(__("The dishes and their prices")) +
			`<div class="nrs-choices">${WAYS.map(
				([key, title, text]) =>
					`<button type="button" class="nrs-choice${
						way === key ? " on" : ""
					}" data-a="way:${key}" aria-pressed="${way === key}"><b>${esc(
						title
					)}</b><small>${esc(text)}</small></button>`
			).join("")}</div>`;
		const aside = () => {
			const by_station = new Map();
			for (const f of named()) {
				const station =
					stations.find((s) => s.name === f.station)?.station_name || __("Nobody");
				by_station.set(station, [...(by_station.get(station) || []), f.name]);
			}
			return card(
				__("What will be created"),
				named().length === 1 ? __("1 family") : __("{0} families", [named().length]),
				[...by_station]
					.map(([station, list]) => line(station, esc(list.join(", "))))
					.join("") +
					`<div class="nrs-row">${esc(__("A dish without a price stays hidden"))}${bulb(
						__("It shows on the till and the menu once it has a price.")
					)}</div>`
			);
		};
		const create = () => {
			if (!named().length)
				return frappe.show_alert({
					message: __("Name at least one family."),
					indicator: "orange",
				});
			return busy(
				dialog,
				call("create_families", { families: named() }).then(() => {
					frappe.show_alert({ message: __("Families ready"), indicator: "green" });
					if (way === "later") return leave(dialog, () => open("trial", after));
					close(dialog);
					if (way === "self") return frappe.set_route("List", "Restaurant Card");
					const chat = frappe.ui.NoraQuickChat;
					const prompt = __(
						"Help me put my menu in: I tell you the dishes and their prices, family by family."
					);
					return chat.ask ? chat.ask(prompt) : chat.show?.();
				})
			);
		};
		dialog = shell({
			step: "menu",
			title: __("Your menu", null, "Restaurant setup step"),
			state,
			ink: ink(),
			on_ink: create,
			after,
			back: () => leave(dialog, () => open(previous_of("menu"), after)),
			footer: skip_footer("menu", () => dialog, after),
		});
		const paint = painter(dialog, body, aside);
		const redraw = () => {
			paint();
			dialog.set_primary_action(ink(), create);
		};
		let changed = false;
		dialog.neo_is_dirty = () => changed;
		dialog.fields_dict.body.$wrapper.on("input", "[data-family]", function () {
			families[this.dataset.family].name = this.value;
			changed = true;
			dialog.refresh_aside?.();
		});
		dialog.fields_dict.body.$wrapper.on("change", "[data-station]", function () {
			families[this.dataset.station].station = this.value;
			changed = true;
			dialog.refresh_aside?.();
		});
		on_body(dialog, (action) => {
			const [kind, value] = action.split(":");
			if (kind === "way") way = value;
			if (kind === "add") {
				families.push({ name: "", service_family: "", station: of_type("Kitchen") });
				changed = true;
			}
			redraw();
			if (kind === "add")
				dialog.fields_dict.body.$wrapper
					.find(`[data-family="${families.length - 1}"]`)
					.trigger("focus");
		});
		dialog.show();
		redraw();
	}

	// ─── 4. The trial order ─────────────────────────────────────────────────

	// « Table 14 » is already a title; a table named « 14 » gets the word, as on the till's floor plan
	const table_title = (name) => (/^\d+$/.test(name) ? __("Table {0}", [name]) : name);

	function trial_window(state, after) {
		let sent = null;
		let seen = false;
		let finished = false;
		let sending = false;
		let left = false;
		let timer = null;
		let dialog;
		const stop = () => timer && (clearTimeout(timer), (timer = null));
		const watch = (tries) => {
			stop();
			if (!sent || seen || tries > 60) return;
			timer = setTimeout(async () => {
				const r = await call("trial_status");
				if (r.seen) {
					seen = true;
					redraw();
				} else watch(tries + 1);
			}, 3000);
		};
		const stations = state.stations.filter((s) => s.is_active);
		const screens = stations.some((s) => !s.paper_only);
		const body = () => {
			const names = stations.map((s) => s.station_name).join(", ") || __("Kitchen");
			const lines = sent
				? sent.lines
				: stations.slice(0, 3).map((s) => ({
						item: s.station_type === "Bar" ? __("Trial drink") : __("Trial dish"),
						station: s.station_name,
				  }));
			const status = !sent
				? ""
				: seen
				? `<span class="nrs-ok">✓ ${esc(__("Received in the kitchen"))}</span>`
				: `<span>${esc(
						screens
							? __("Sent. Waiting for the kitchen screen…")
							: __("Sent: look at the printed ticket.")
				  )}</span>`;
			return (
				label(
					__("What will happen"),
					__("The order goes to the stations exactly like a real one. No money moves.")
				) +
				`<div class="nrs-box">${flow([
					sent ? table_title(sent.table) : __("A table"),
					names,
					__("Ready"),
					__("Till"),
				])}</div>` +
				`<div class="nrs-box">${lines
					.map(
						(l) =>
							`<div class="nrs-line"><b>1 × ${esc(l.item)}</b><span>${esc(
								l.station
							)}</span></div>`
					)
					.join("")}</div>` +
				`<div class="nrs-row"><button type="button" class="btn btn-default" data-a="send"${
					sending ? " disabled" : ""
				}>${esc(
					sending ? __("Sending…") : sent ? __("Send again") : __("Send the trial")
				)}</button>${status}</div>` +
				(screens
					? `<div class="nrs-row">${link("screen", __("Open the kitchen screen"))}</div>`
					: "") +
				`<div class="nrs-row">${esc(__("The trial order is erased at the end"))}${bulb(
					__("It is a draft that is never paid: closing this window removes it.")
				)}</div>`
			);
		};
		const aside = () => {
			const ok = (name, value) => line(name, `<span class="nrs-ok">✓ ${esc(value)}</span>`);
			const todo = (name, value) => line(name, esc(value));
			return card(
				__("Your restaurant"),
				seen ? __("Ready to serve") : __("Almost ready"),
				(state.tables
					? ok(__("Tables"), String(state.tables))
					: todo(__("Tables"), __("none", null, "Restaurant setup"))) +
					(stations.length
						? ok(__("Preparation"), stations.map((s) => s.station_name).join(", "))
						: todo(__("Preparation"), __("none", null, "Restaurant setup"))) +
					(state.menu
						? ok(
								__("Menu", null, "Restaurant setup"),
								__("started", null, "Restaurant setup")
						  )
						: todo(__("Menu", null, "Restaurant setup"), __("to do"))) +
					(seen
						? ok(__("Trial order"), __("received", null, "Restaurant setup"))
						: todo(
								__("Trial order"),
								sent
									? __("sent", null, "Restaurant setup")
									: __("to send", null, "Restaurant setup")
						  ))
			);
		};
		const finish = () =>
			busy(
				dialog,
				call("finish_trial", { done: 1 }).then(() => {
					finished = true;
					stop();
					frappe.show_alert({
						message: __("Your restaurant is ready."),
						indicator: "green",
					});
					close(dialog);
				})
			);
		dialog = shell({
			step: "trial",
			title: __("A trial order", null, "Restaurant setup step"),
			state,
			ink: __("Finish"),
			on_ink: finish,
			after,
			back: () => leave(dialog, () => open(previous_of("trial"), after)),
		});
		// The page left with the window open (reload, another address, tab closed): the request outlives the page
		const page_gone = () => {
			if (finished || !(sent || sending)) return;
			fetch(`/api/method/${API}finish_trial`, {
				method: "POST",
				keepalive: true,
				headers: {
					"Content-Type": "application/json",
					"X-Frappe-CSRF-Token": frappe.csrf_token,
				},
				body: JSON.stringify({ done: 0 }),
			});
		};
		const route_changed = () => !left && close(dialog);
		window.addEventListener("pagehide", page_gone);
		frappe.router.on("change", route_changed);
		// Closed without « Finish »: the order does not stay on the table
		dialog.on_leave = () => {
			left = true;
			stop();
			window.removeEventListener("pagehide", page_gone);
			frappe.router.off?.("change", route_changed);
			if (sent && !finished) call("finish_trial", { done: 0 });
		};
		const redraw = painter(dialog, body, aside);
		on_body(dialog, (action) => {
			if (action === "screen") return window.open("/pos/kds", "_blank", "noopener");
			if (action === "send" && !sending) {
				sending = true;
				redraw();
				return busy(
					dialog,
					call("send_trial_order").then((r) => {
						// closed while the order was on its way: it does not stay either
						if (left) return call("finish_trial", { done: 0 });
						sent = r;
						seen = false;
						dialog.neo_discard_message = __("The trial order will be erased.");
						watch(0);
					})
				).finally(() => {
					sending = false;
					if (!left) redraw();
				});
			}
		});
		dialog.show();
		redraw();
	}

	// ─── The opening hours ──────────────────────────────────────────────────

	const DAYS = () => [
		["Monday", __("Mon")],
		["Tuesday", __("Tue")],
		["Wednesday", __("Wed")],
		["Thursday", __("Thu")],
		["Friday", __("Fri")],
		["Saturday", __("Sat")],
		["Sunday", __("Sun")],
	];

	function hours_window(state, after) {
		const rows = state.hours || [];
		const days = new Set(
			rows.length
				? rows.map((r) => r.day_of_week)
				: DAYS()
						.map(([d]) => d)
						.filter((d) => d !== "Monday")
		);
		const kinds = new Map();
		for (const r of rows) {
			const key = `${r.label || ""}|${r.from_time}|${r.to_time}`;
			if (!kinds.has(key))
				kinds.set(key, {
					label: r.label || "",
					from: r.from_time,
					to: r.to_time,
					on: true,
				});
		}
		// the services saved in English by the reservation screens are shown in the reader's language
		const named = (value) => (value ? __(value, null, "Reservation service") : __("Service"));
		const services = kinds.size
			? [...kinds.values()].sort((a, b) => a.from.localeCompare(b.from))
			: [
					{
						// saved as the reservation screens name them, shown translated (`named`)
						label: "Lunch",
						from: "11:30",
						to: "14:00",
						on: true,
					},
					{
						label: "Dinner",
						from: "18:30",
						to: "22:00",
						on: true,
					},
			  ];
		// Days that do not all share the same services are edited on the restaurant's own page
		const per_day = new Map();
		for (const r of rows)
			per_day.set(
				r.day_of_week,
				[...(per_day.get(r.day_of_week) || []), `${r.from_time}-${r.to_time}`].sort()
			);
		const uneven = new Set([...per_day.values()].map((v) => v.join())).size > 1;
		let dialog;
		const chosen = () => services.filter((s) => s.on);
		const body = () =>
			label(__("Opening days")) +
			`<div class="nrs-row">${DAYS()
				.map(
					([day, short]) =>
						`<button type="button" class="nrs-day${
							days.has(day) ? " on" : ""
						}" data-a="day:${day}" aria-pressed="${days.has(day)}">${esc(
							short
						)}</button>`
				)
				.join("")}</div>` +
			label(__("Services")) +
			`<div class="nrs-box">${services
				.map(
					(s, i) =>
						`<div class="nrs-row">${chip(
							`service:${i}`,
							named(s.label),
							s.on
						)}<span class="nrs-push"></span>` +
						`<input type="time" data-from="${i}" value="${esc(
							s.from
						)}" aria-label="${esc(__("From"))}"><span>${esc(__("to"))}</span>` +
						`<input type="time" data-to="${i}" value="${esc(s.to)}" aria-label="${esc(
							__("To")
						)}"></div>`
				)
				.join("")}${link("add-service", "+ " + __("Another service"))}</div>` +
			`<div class="nrs-row">${link("per-day", __("Different hours depending on the day"))}${
				uneven
					? bulb(
							__(
								"Your hours change from one day to another: saving here gives every open day the same services."
							)
					  )
					: ""
			}</div>`;
		const aside = () => {
			const closed = DAYS()
				.filter(([d]) => !days.has(d))
				.map(([, short]) => short);
			return card(
				__("What will be set"),
				__("{0} days out of 7", [days.size]),
				line(__("Closed"), esc(closed.join(", ") || __("never"))) +
					chosen()
						.map((s) => line(named(s.label), esc(`${s.from} – ${s.to}`)))
						.join("")
			);
		};
		const write = () => {
			const payload = chosen().map((s) => ({
				label: s.label,
				from: s.from,
				to: s.to,
				days: [...days],
			}));
			return busy(
				dialog,
				call("set_hours", { services: payload }).then(() => {
					frappe.show_alert({ message: __("Opening hours saved"), indicator: "green" });
					close(dialog);
				})
			);
		};
		const save = () => {
			if (!days.size || !chosen().length)
				return frappe.show_alert({
					message: __("Choose at least one day and one service."),
					indicator: "orange",
				});
			if (!uneven) return write();
			// hours that differ from day to day would be flattened: ask first
			frappe.warn(
				__("Same hours every day?"),
				__(
					"Your hours change from one day to another: saving here gives every open day the same services."
				),
				write,
				__("Apply to every day")
			);
		};
		dialog = shell({
			title: __("When are you open?"),
			eyebrow: __("Bookings · your hours"),
			state,
			ink: __("Save the hours"),
			on_ink: save,
			after,
			back: () => close(dialog),
		});
		const redraw = painter(dialog, body, aside);
		let changed = false;
		dialog.neo_is_dirty = () => changed;
		dialog.fields_dict.body.$wrapper.on("change", "input[type=time]", function () {
			const from = this.dataset.from !== undefined;
			services[from ? this.dataset.from : this.dataset.to][from ? "from" : "to"] =
				this.value;
			changed = true;
			dialog.refresh_aside?.();
		});
		on_body(dialog, (action) => {
			const [kind, value] = action.split(":");
			if (kind === "per-day") {
				close(dialog);
				return frappe.set_route("Form", "Restaurant", state.restaurant);
			}
			changed = true;
			if (kind === "day") days.has(value) ? days.delete(value) : days.add(value);
			if (kind === "service") services[value].on = !services[value].on;
			if (kind === "add-service")
				services.push({ label: "Afternoon", from: "14:00", to: "18:30", on: true });
			redraw();
		});
		dialog.show();
		redraw();
	}

	// ─── The door ───────────────────────────────────────────────────────────

	const WINDOWS = {
		tables: tables_window,
		stations: stations_window,
		menu: menu_window,
		trial: trial_window,
		hours: hours_window,
	};

	/** Open a window of the restaurant's first steps; `after` redraws what opened it once the windows close. */
	async function open(name, after) {
		const render = WINDOWS[name];
		if (!render) return;
		const state = await call("get_state");
		render(state, after);
	}

	// The theme hands the whole opener (« restaurant_setup:tables »)
	frappe.neo_space_openers.restaurant_setup = (opener, after) =>
		open(String(opener || "").split(":")[1], after);
})();

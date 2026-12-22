//// Neoffice — added file (no upstream equivalent). The list of the recipes of a restaurant (NeoResto, « Nora au restaurant », lot R3): the status of each one, and
//// the way in to the free library, whose fiches become recipes of the restaurant only when someone picks them (board 5 of the plan, note 29).
//// The dialog speaks with the classes of the desk (alert, indicator-pill, form-control) and its colour variables, so that it follows the dark theme.
const API = "pos_next.api.recipes.";
const STYLE_ID = "restaurant-recipe-library-style";

function ensure_style() {
	if (document.getElementById(STYLE_ID)) return;
	const css = `
	.rcp { display: flex; flex-direction: column; gap: 14px; }
	.rcp-eyebrow { font-size: 11.5px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: var(--text-muted); }
	.rcp-filters { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
	.rcp-filters .form-control { flex: 1 1 220px; max-width: 360px; }
	.rcp-all { margin-left: auto; white-space: nowrap; }
	.rcp-chip { border: 1px solid var(--border-color); border-radius: 999px; padding: 6px 13px; font-size: 13.5px; cursor: pointer; background: var(--card-bg); color: var(--text-color); user-select: none; }
	.rcp-chip.on { border-color: var(--text-color); font-weight: 600; background: var(--bg-orange, rgba(245, 93, 26, 0.12)); }
	.rcp-list { border: 1px solid var(--border-color); border-radius: 12px; overflow: hidden; background: var(--card-bg); max-height: 46vh; overflow-y: auto; }
	.rcp-row { display: grid; grid-template-columns: 28px minmax(160px, 2fr) minmax(90px, 1fr) 150px; gap: 12px; align-items: center; padding: 10px 14px; border-top: 1px solid var(--border-color); cursor: pointer; }
	.rcp-row:first-child { border-top: 0; }
	.rcp-row.have { opacity: 0.6; cursor: default; }
	.rcp-row.on { background: var(--bg-orange, rgba(245, 93, 26, 0.1)); }
	.rcp-box { width: 20px; height: 20px; border-radius: 6px; border: 1.5px solid var(--gray-500, #8d99a6); display: flex; align-items: center; justify-content: center; font-size: 13px; line-height: 1; }
	.rcp-row.on .rcp-box { background: var(--text-color); border-color: var(--text-color); color: var(--card-bg); }
	.rcp-title { font-weight: 600; font-size: 14.5px; }
	.rcp-meta { font-size: 12.5px; color: var(--text-muted); }
	.rcp-empty { padding: 22px; text-align: center; color: var(--text-muted); }
	.rcp-licences { font-size: 12.5px; color: var(--text-muted); border: 1px solid var(--border-color); border-radius: 10px; padding: 10px 14px; }
	.rcp .alert { margin: 0; }
	@media (max-width: 640px) {
		.rcp-row { grid-template-columns: 28px minmax(0, 1fr); row-gap: 4px; }
		.rcp-row > .rcp-meta, .rcp-row > .indicator-pill { grid-column: 2; justify-self: start; }
		.rcp-list { max-height: 44vh; }
		.rcp-filters .form-control { max-width: none; }
		.rcp-all { margin-left: 0; }
	}
	`;
	$("<style>").attr("id", STYLE_ID).text(css).appendTo(document.head);
}

// A search that does not care for accents, ligatures or case: « boeuf » finds « bœuf », « puree » finds « purée »
function fold(text) {
	return String(text == null ? "" : text)
		.toLowerCase()
		.replace(/œ/g, "oe")
		.replace(/æ/g, "ae")
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "");
}

function esc(text) {
	return frappe.utils.escape_html(text == null ? "" : String(text));
}

function open_library(listview) {
	ensure_style();
	frappe.call({
		method: API + "get_library",
		callback: (r) => {
			const library = r.message;
			const fiches = library.recipes;
			const state = {
				q: "",
				vegetarian: false,
				family: "",
				selected: new Set(),
				licences: false,
				season: false,
			};
			// //// Neoffice — the season of each fiche, only where a season calendar is installed (lot R4): the chip and the word on each row
			// the month in the language of the site (moment keeps the English one in this context)
			const month_name = library.season_available
				? new Intl.DateTimeFormat((frappe.boot && frappe.boot.lang) || "en", {
						month: "long",
				  }).format(new Date(2000, library.month - 1, 1))
				: "";
			const season_word = (f) =>
				({ season: __("In season"), storage: __("Stored"), out: __("Out of season") }[
					f.season && f.season.state
				] || "");
			const families = [...new Set(fiches.map((f) => f.family).filter(Boolean))].sort();
			const dialog = new frappe.ui.Dialog({
				title: __("Add from the free library"),
				size: "extra-large",
				fields: [{ fieldname: "body", fieldtype: "HTML" }],
			});
			const $body = dialog.fields_dict.body.$wrapper;
			const available = fiches.filter((f) => f.state === "new").length;
			const most = library.most_at_once || 30;

			const visible = () => {
				const words = fold(state.q).split(/\s+/).filter(Boolean);
				return fiches.filter((f) => {
					const hay = fold(`${f.title} ${f.family || ""} ${f.subtitle || ""}`);
					return (
						words.every((w) => hay.includes(w)) &&
						(!state.vegetarian || f.vegetarian) &&
						(!state.family || f.family === state.family) &&
						(!state.season ||
							(f.season && ["season", "storage"].includes(f.season.state)))
					);
				});
			};

			const row_html = (f) => {
				const have = f.state !== "new";
				const on = state.selected.has(f.id);
				const meta = [
					f.minutes ? __("{0} min", [f.minutes]) : null,
					f.portions
						? f.portions === 1
							? __("1 portion")
							: __("{0} portions", [f.portions])
						: null,
					f.family || null,
				]
					.filter(Boolean)
					.join(" · ");
				const badge = have
					? `<span class="indicator-pill green">${
							f.state === "present"
								? __("Already in your recipes")
								: __("Name already used")
					  }</span>`
					: f.missing
					? // //// Neoffice — said before it is ticked: this fiche cannot be shopped from as it is
					  `<span class="indicator-pill orange" title="${esc(f.license)}">${
							f.missing === "none" ? __("No quantities") : __("Quantities missing")
					  }</span>`
					: `<span class="indicator-pill gray" title="${esc(f.license)}">${__(
							"Public domain"
					  )}</span>`;
				return `<div class="rcp-row ${have ? "have" : ""} ${
					on ? "on" : ""
				}" data-id="${esc(f.id)}">
					<span class="rcp-box">${on ? "✓" : ""}</span>
					<div><div class="rcp-title">${esc(f.title)}</div><div class="rcp-meta">${esc(meta)}</div></div>
					<span class="rcp-meta" title="${esc(
						f.season && f.season.out && f.season.out.length
							? f.season.out.join(", ")
							: ""
					)}">${[f.vegetarian ? __("Vegetarian") : "", season_word(f)]
					.filter(Boolean)
					.join(" · ")}</span>
					${badge}
				</div>`;
			};

			// What « tick all » does with the fiches the list shows now: it leaves ticked as many of them as the server takes at once
			const tick_all_plan = (shown) => {
				// //// Neoffice — « tick all » leaves out the fiches that miss quantities: those are ticked one by one, knowingly
				const pickable = shown.filter((f) => f.state === "new" && !f.missing);
				const here = pickable.filter((f) => state.selected.has(f.id)).length;
				const reach = Math.min(pickable.length, here + Math.max(0, most - state.selected.size));
				if (!reach) return null;
				if (here >= reach) return { pickable, untick: true, label: __("Untick all") };
				return {
					pickable,
					untick: false,
					label:
						reach < pickable.length
							? __("Tick the first {0}", [reach])
							: __("Tick all ({0})", [pickable.length]),
				};
			};

			const render = (keep_scroll) => {
				const shown = visible();
				const all = tick_all_plan(shown);
				const scrolled = keep_scroll ? $body.find(".rcp-list").scrollTop() : 0;
				const chips = [
					`<span class="rcp-chip ${
						state.vegetarian ? "on" : ""
					}" data-chip="vegetarian">${__("Vegetarian")}</span>`,
					...(library.season_available
						? [
								`<span class="rcp-chip ${
									state.season ? "on" : ""
								}" data-chip="season">${__("In season in {0}", [
									month_name,
								])}</span>`,
						  ]
						: []),
					`<span class="rcp-chip ${
						state.family ? "" : "on"
					}" data-chip="family" data-family="">${__("All")}</span>`,
					...families.map(
						(fam) =>
							`<span class="rcp-chip ${
								state.family === fam ? "on" : ""
							}" data-chip="family" data-family="${esc(fam)}">${esc(fam)}</span>`
					),
				].join("");
				const picked = state.selected.size;
				const licences = state.licences
					? `<div class="rcp-licences">${shown
							.map(
								(f) =>
									`<div><b>${esc(f.title)}</b> — ${esc(f.author)}, ${esc(
										f.license
									)}</div>`
							)
							.join("")}</div>`
					: "";
				$body.html(`<div class="rcp">
					<div class="rcp-eyebrow">${__("Free library · {0} fiches", [fiches.length])}</div>
					<div class="alert alert-warning">${esc(library.note)} ${__(
					"They arrive in your recipes as « To review », with their source and their licence."
				)}</div>
					<div class="rcp-filters">
						<input type="search" class="form-control rcp-q" placeholder="${__("Search the {0} fiches…", [
							fiches.length,
						])}" value="${esc(state.q)}">
						${chips}
						${
							all
								? `<button type="button" class="btn btn-default btn-xs rcp-all">${esc(all.label)}</button>`
								: ""
						}
					</div>
					<div class="rcp-list">${
						shown.length
							? shown.map(row_html).join("")
							: `<div class="rcp-empty">${__("No fiche matches.")}</div>`
					}</div>
					<div class="alert alert-info">${
						picked
							? `<b>${
									picked === 1
										? __("One recipe chosen out of {0} available.", [
												available,
										  ])
										: __("{0} recipes chosen out of {1} available.", [
												picked,
												available,
										  ])
							  }</b> `
							: ""
					}${__(
					"Cups, ounces and pounds of the source are converted into millilitres and grams (US measures assumed). Fiches that miss quantities are marked and left out of « Tick all »."
				)}</div>
					<div><a href="#" class="rcp-licence-link" style="font-weight:600">${__(
						"See the licence of each fiche"
					)}</a></div>
					${licences}
				</div>`);
				if (scrolled) $body.find(".rcp-list").scrollTop(scrolled);
				dialog.set_primary_action(
					picked === 1
						? __("Add one recipe")
						: picked
						? __("Add {0} recipes", [picked])
						: __("Add to my recipes"),
					submit
				);
			};

			const submit = () => {
				const ids = [...state.selected];
				if (!ids.length) {
					frappe.msgprint(__("Tick the recipes to add."));
					return;
				}
				frappe.call({
					method: API + "add_from_library",
					args: { ids: ids },
					freeze: true,
					callback: (res) => {
						dialog.hide();
						const added = res.message.added.length;
						const skipped = res.message.skipped.length;
						frappe.show_alert({
							message:
								__("{0} recipes added, to review.", [added]) +
								(skipped ? " " + __("Left as they were: {0}.", [skipped]) : ""),
							indicator: "green",
						});
						// the list opens on « Validated »: the recipes just added are « To review », so the list shows those
						listview.filter_area
							.clear(false)
							.then(() =>
								listview.filter_area.add([
									["Restaurant Recipe", "status", "=", "To review"],
								])
							);
					},
				});
			};

			$body.on("click", ".rcp-row:not(.have)", function () {
				const id = $(this).data("id");
				state.selected.has(id) ? state.selected.delete(id) : state.selected.add(id);
				render(true);
			});
			$body.on("click", ".rcp-all", function () {
				const plan = tick_all_plan(visible());
				if (!plan) return;
				for (const f of plan.pickable) {
					if (plan.untick) state.selected.delete(f.id);
					else if (state.selected.size < most) state.selected.add(f.id);
				}
				render(true);
			});
			$body.on("click", ".rcp-chip", function () {
				if ($(this).data("chip") === "vegetarian") state.vegetarian = !state.vegetarian;
				else if ($(this).data("chip") === "season") state.season = !state.season;
				else state.family = $(this).data("family") || "";
				render();
			});
			$body.on("input", ".rcp-q", function () {
				state.q = this.value;
				const caret = this.selectionStart;
				render();
				const input = $body.find(".rcp-q")[0];
				input.focus();
				input.setSelectionRange(caret, caret);
			});
			$body.on("click", ".rcp-licence-link", function (e) {
				e.preventDefault();
				state.licences = !state.licences;
				render();
			});
			dialog.show();
			render();
		},
	});
}

frappe.listview_settings["Restaurant Recipe"] = {
	add_fields: ["status"],
	get_indicator(doc) {
		const tone =
			{ Validated: "green", "To review": "orange", Draft: "gray" }[doc.status] || "gray";
		return [__(doc.status), tone, "status,=," + doc.status];
	},
	onload(listview) {
		if (!frappe.boot.neoresto_active) return;
		// In the menu, and as a button the header keeps at every width (the inner buttons of the desk hide below 1200 px)
		listview.page.add_menu_item(__("Add from the free library"), () => open_library(listview));
		listview.page.set_secondary_action(__("Add from the free library"), () =>
			open_library(listview)
		);
	},
};

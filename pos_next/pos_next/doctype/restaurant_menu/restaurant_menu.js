//// Neoffice — added file (no upstream equivalent). The desk form of a menu, read as a card of dishes (NeoResto, 22.12.2026): its services, the
//// dishes of each with the recipe behind them and what it costs, what a cover earns, and the shopping list of a menu. The rules live on the server
//// (pos_next/restaurant/menu_sheet.py); this form only asks and shows. The windows are `frappe.ui.Dialog` (the drawer of the design system, §6.18) and
//// the colours are the tokens of the design system, not ours.
const API = "pos_next.api.menu_sheet.";
const RECIPES = "pos_next.api.recipes.";
const STYLE_ID = "restaurant-menu-card-style";
const BADGE_CONTEXT = "Menu Badge";

const CSS = `
.rmc { margin: 0 0 18px; background: var(--nw-bg, #FAF3EA); border: 1px solid var(--nw-line, #DCD4C7); border-radius: 16px; overflow: hidden; }
.rmc-hero { padding: 18px 24px 14px; background: linear-gradient(180deg, var(--nw-bg-sunken, #F6F3ED), var(--nw-bg-raised, #fff)); border-bottom: 1px solid var(--nw-line-soft, #ECE7DE); }
.rmc-eyebrow { font-size: 11px; font-weight: 700; letter-spacing: .09em; text-transform: uppercase; color: var(--nw-ink-mute, #8a8174); margin-bottom: 4px; }
.rmc-title { font-family: var(--font-display, "Forum", Georgia, serif); font-weight: 400; font-size: 36px; line-height: 1; margin: 0 0 8px; }
.rmc-meta { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.rmc-pill { display: inline-flex; align-items: center; border-radius: 20px; padding: 3px 11px; font-weight: 700; font-size: 12px; white-space: nowrap; background: var(--nw-line-soft, #ECE7DE); color: var(--nw-ink-soft, #524B41); }
.rmc-pill.green { background: var(--nw-tone-green-soft, #E9F7EE); color: var(--nw-tone-green-ink, #11663A); }
.rmc-body { display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: 20px; padding: 18px 24px 22px; }
@media (max-width: 900px) { .rmc-body { grid-template-columns: minmax(0, 1fr); } }
.rmc-course { margin-bottom: 16px; }
.rmc-course-head { display: flex; align-items: baseline; gap: 10px; margin-bottom: 7px; }
.rmc-course-head h4 { font-family: var(--font-display, "Forum", Georgia, serif); font-weight: 400; font-size: 24px; margin: 0; }
.rmc-course-head small { color: var(--nw-ink-soft, #524B41); font-size: 13px; }
.rmc-course-head .rmc-rule { flex: 1; border-bottom: 1px dotted var(--nw-line-strong, #C4BBAB); transform: translateY(-4px); }
.rmc-dish { display: flex; align-items: center; gap: 12px; background: var(--nw-bg-raised, #fff); border: 1px solid var(--nw-line, #DCD4C7); border-radius: 12px; padding: 8px 12px 8px 8px; margin-bottom: 7px; }
.rmc-tile { flex: none; width: 46px; height: 46px; border-radius: 9px; background: var(--nw-line-soft, #ECE7DE); display: grid; place-items: center; font-family: var(--font-display, "Forum", Georgia, serif); font-size: 21px; color: var(--nw-ink-soft, #524B41); }
.rmc-name { flex: 1; min-width: 0; }
.rmc-name b { display: block; font-size: 15px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rmc-name span { color: var(--nw-ink-mute, #8a8174); font-size: 12px; }
.rmc-sup { font-size: 12.5px; color: var(--nw-ink-soft, #524B41); white-space: nowrap; }
.rmc-chip { display: inline-flex; align-items: center; gap: 6px; border-radius: 9px; padding: 5px 10px; font-weight: 700; font-size: 12.5px; white-space: nowrap; border: 1.5px solid; background: transparent; cursor: pointer; }
.rmc-chip.ok { background: var(--nw-tone-green-soft, #E9F7EE); color: var(--nw-tone-green-ink, #11663A); border-color: color-mix(in srgb, var(--nw-tone-green-ink, #11663A) 40%, transparent); }
.rmc-chip.warn { background: var(--nw-tone-amber-soft, #FCF2DD); color: var(--nw-tone-amber-ink, #8a5a00); border-color: color-mix(in srgb, var(--nw-tone-amber-ink, #8a5a00) 40%, transparent); }
.rmc-chip.none { color: var(--nw-clay-deep, #AA3700); border: 1.5px dashed var(--nw-clay-deep, #AA3700); }
.rmc-add { display: block; width: 100%; border: 1.5px dashed var(--nw-line-strong, #C4BBAB); border-radius: 12px; padding: 9px 14px; background: transparent; color: var(--nw-ink-soft, #524B41); font-weight: 700; font-size: 14px; text-align: left; }
.rmc-add.big { text-align: center; padding: 12px; margin-top: 4px; }
.rmc-side { background: var(--nw-bg-raised, #fff); border: 1px solid var(--nw-line, #DCD4C7); border-radius: 14px; padding: 16px 16px 14px; align-self: start; }
.rmc-side h4 { font-family: var(--font-display, "Forum", Georgia, serif); font-weight: 400; font-size: 22px; margin: 0 0 10px; }
.rmc-kv { display: flex; justify-content: space-between; gap: 10px; padding: 8px 0; border-top: 1px solid var(--nw-line-soft, #ECE7DE); font-size: 14px; }
.rmc-kv:first-of-type { border-top: 0; }
.rmc-kv > span { color: var(--nw-ink-soft, #524B41); }
.rmc-kv > b { text-align: right; }
.rmc-kv > b small { display: block; font-weight: 400; color: var(--nw-ink-mute, #8a8174); font-size: 11.5px; }
.rmc-bar { height: 7px; border-radius: 5px; background: var(--nw-line-soft, #ECE7DE); margin-top: 6px; overflow: hidden; }
.rmc-bar i { display: block; height: 100%; background: var(--nw-tone-green-ink, #11663A); border-radius: 5px; }
.rmc-badges { display: flex; gap: 5px; flex-wrap: wrap; margin-top: 5px; justify-content: flex-end; }
.rmc-badge { display: inline-flex; align-items: center; gap: 4px; border-radius: 20px; padding: 2px 9px 2px 6px; font-size: 12px; font-weight: 700; background: var(--nw-line-soft, #ECE7DE); color: var(--nw-ink-soft, #524B41); }
.rmc-badge img { width: 16px; height: 16px; }
.rmc-actions { margin-top: 12px; display: flex; flex-direction: column; gap: 8px; }
.rmd { display: flex; flex-direction: column; gap: 18px; }
.rmd-eyebrow { font-size: 11px; font-weight: 700; letter-spacing: .09em; text-transform: uppercase; color: var(--nw-ink-mute, #8a8174); }
.rmd-sec > h4 { font-family: var(--font-display, "Forum", Georgia, serif); font-weight: 400; font-size: 22px; margin: 0 0 8px; display: flex; align-items: baseline; gap: 10px; }
.rmd-sec > h4 small { font-family: inherit; font-size: 13px; color: var(--nw-ink-soft, #524B41); }
.rmd-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 18px; }
.rmd-kv { display: flex; justify-content: space-between; gap: 10px; font-size: 13.5px; padding: 4px 0; border-bottom: 1px solid var(--nw-line-soft, #ECE7DE); }
.rmd-kv > span { color: var(--nw-ink-soft, #524B41); }
.rmd-ing { display: grid; grid-template-columns: minmax(130px, 1.6fr) 70px 96px 28px minmax(150px, 1.4fr) 24px; gap: 6px; align-items: center; margin-bottom: 5px; }
.rmd-ing.head { font-size: 11px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--nw-ink-mute, #8a8174); margin-bottom: 2px; }
.rmd-ing input.form-control { height: 30px; font-size: 13.5px; }
.rmd-ing .link-field, .rmd-ing .form-group { margin: 0; }
.rmd-x { border: 0; background: transparent; color: var(--nw-ink-mute, #8a8174); font-size: 16px; line-height: 1; padding: 0; }
.rmd-suggest { grid-column: 5 / span 2; display: flex; gap: 5px; flex-wrap: wrap; margin: -2px 0 4px; }
.rmd-suggest button, .rmd-pick { border: 1px solid var(--nw-line-strong, #C4BBAB); border-radius: 9px; background: var(--nw-bg-raised, #fff); font-size: 12px; padding: 2px 8px; font-weight: 700; color: var(--nw-ink-soft, #524B41); }
.rmd-picks { display: flex; flex-wrap: wrap; gap: 6px; }
.rmd-pick.on { background: var(--nw-primary-solid, #141414); border-color: var(--nw-primary-solid, #141414); color: var(--nw-primary-on, #fff); }
.rmd-pick img { width: 16px; height: 16px; margin-right: 4px; vertical-align: -3px; }
.rmd-pick.on img { filter: brightness(0) invert(1); }
.rmd-note { background: var(--nw-clay-soft, #FFEAE2); border-radius: 10px; padding: 8px 12px; font-size: 13px; display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.rmd-note + .rmd-note { margin-top: 6px; }
.rmd-options { display: grid; gap: 10px; }
.rmd-option { text-align: left; border: 1.5px solid var(--nw-line-strong, #C4BBAB); border-radius: 12px; background: var(--nw-bg-raised, #fff); padding: 12px 14px; }
.rmd-option b { display: block; font-size: 15px; }
.rmd-option span { color: var(--nw-ink-soft, #524B41); font-size: 13px; }
.rmd-fits .rmd-fit { display: flex; align-items: center; gap: 12px; border: 1px solid var(--nw-line, #DCD4C7); border-radius: 12px; padding: 8px 12px; margin-bottom: 6px; background: var(--nw-bg-raised, #fff); }
.rmd-fit .rmd-name { flex: 1; min-width: 0; }
.rmd-fit .rmd-name > b, .rmd-fit .rmd-name > span { display: block; }
.rmd-steps { counter-reset: s; margin: 0 0 8px; padding: 0; list-style: none; font-size: 14px; }
.rmd-steps li { counter-increment: s; display: flex; gap: 10px; margin-bottom: 4px; }
.rmd-steps li::before { content: counter(s); flex: none; width: 22px; height: 22px; border-radius: 50%; background: var(--nw-primary-solid, #141414); color: var(--nw-primary-on, #fff); display: grid; place-items: center; font-size: 12px; font-weight: 700; }
.rms-table { border: 1px solid var(--nw-line, #DCD4C7); border-radius: 12px; background: var(--nw-bg-raised, #fff); }
.rms-row { display: grid; grid-template-columns: minmax(0, 1.5fr) 90px 90px; gap: 10px; padding: 8px 12px; border-top: 1px solid var(--nw-line-soft, #ECE7DE); align-items: center; font-size: 13.5px; }
.rms-row:first-child { border-top: 0; }
.rms-row input.form-control { height: 28px; }
`;

function ensure_style() {
	if (document.getElementById(STYLE_ID)) return;
	$("<style>").attr("id", STYLE_ID).text(CSS).appendTo(document.head);
}

function esc(text) {
	return frappe.utils.escape_html(text == null ? "" : String(text));
}

// The currency the costs are told in comes with what the server answers (the company's); the desk's own until it has answered
let CURRENCY = null;

function money(value) {
	return format_currency(value || 0, CURRENCY || (frappe.boot.sysdefaults && frappe.boot.sysdefaults.currency));
}

function call(method, args, root = API) {
	return frappe.call({ method: root + method, args: args || {}, type: "POST" }).then((r) => r.message);
}

function fold(text) {
	return String(text || "")
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/œ/gi, "oe")
		.toLowerCase();
}

function badge_label(badge) {
	return __(badge.badge_name, null, BADGE_CONTEXT);
}

function badge_icon(badge) {
	return badge.icon ? `<img src="/assets/pos_next/icons/badges/${esc(badge.icon)}" alt="">` : "";
}

function chip_of(dish) {
	const recipe = dish.recipe;
	if (!recipe) return { tone: "none", text: __("No recipe") + " · " + __("Add") };
	const n = recipe.ingredients;
	if (recipe.chip === "priced") {
		return {
			tone: "ok",
			text:
				(n === 1 ? __("Recipe · 1 ingredient") : __("Recipe · {0} ingredients", [n])) +
				" · " +
				__("{0} / portion", [money(recipe.cost.per_portion)]),
		};
	}
	if (recipe.chip === "unpriced") {
		const missing = Math.max(1, recipe.cost.missing);
		return {
			tone: "warn",
			text: missing === 1 ? __("1 ingredient without a price") : __("{0} ingredients without a price", [missing]),
		};
	}
	if (recipe.chip === "unlinked") {
		const unlinked = n - recipe.linked;
		return { tone: "warn", text: unlinked === 1 ? __("1 ingredient to link") : __("{0} ingredients to link", [unlinked]) };
	}
	return { tone: "warn", text: __("Empty recipe") };
}

// ─── The card of the menu ───────────────────────────────────────────────────────────────────────────────

class MenuCard {
	constructor(frm) {
		this.frm = frm;
		this.$root = null;
		this.card = null;
	}

	mount() {
		ensure_style();
		if (!this.$root || !this.$root.closest("body").length) {
			this.$root = $('<div class="rmc"></div>');
			this.frm.layout.wrapper.before(this.$root);
			this.$root.on("click", "[data-act]", (e) => this.act($(e.currentTarget)));
		}
		this.load();
	}

	unmount() {
		if (this.$root) this.$root.remove();
		this.$root = null;
	}

	load() {
		return call("get_menu_overview", { menu: this.frm.doc.name }).then((card) => {
			this.card = card;
			CURRENCY = card.currency || CURRENCY;
			this.render();
		});
	}

	render() {
		const card = this.card;
		const shared = card.courses.every((c) => c.items.length < 2 || c.choose === 1) && card.courses.some((c) => c.items.length > 1);
		const pills = [
			shared ? `<span class="rmc-pill">${__("One choice per course")}</span>` : "",
			card.is_active
				? `<span class="rmc-pill green">${__("Active")}</span>`
				: `<span class="rmc-pill">${__("Not active")}</span>`,
			card.price ? `<span class="rmc-pill">${__("{0} per guest", [money(card.price)])}</span>` : "",
		].join("");
		const courses = card.courses.map((course) => this.course_html(course)).join("");
		const can = card.can.write_menu;
		this.$root.html(`
			<div class="rmc-hero">
				<div class="rmc-eyebrow">${__("Restaurant")} · ${__("Menu")}</div>
				<h3 class="rmc-title">${esc(card.menu_name)}</h3>
				<div class="rmc-meta">${pills}</div>
			</div>
			<div class="rmc-body">
				<div>
					${courses || `<p class="text-muted">${__("This menu has no course yet.")}</p>`}
					${can ? `<button class="rmc-add big" data-act="add-course">+ ${__("Add a course")}</button>` : ""}
					${this.frm.is_dirty() ? `<p class="text-muted small">${__("Save the menu to see its changes here.")}</p>` : ""}
				</div>
				${this.side_html(card)}
			</div>`);
	}

	course_html(course) {
		const label =
			course.items.length > 1 && course.choose < course.items.length
				? course.choose === 1
					? __("one choice among {0}", [course.items.length])
					: __("{0} choices among {1}", [course.choose, course.items.length])
				: "";
		const dishes = course.items
			.map((dish) => {
				const chip = chip_of(dish);
				return `<div class="rmc-dish">
					<div class="rmc-tile">${esc((dish.item_name || "?").trim().charAt(0).toUpperCase())}</div>
					<div class="rmc-name"><b>${esc(dish.item_name)}</b><span>${esc(dish.item)}</span></div>
					${dish.supplement ? `<div class="rmc-sup">+ ${money(dish.supplement)}</div>` : ""}
					<button class="rmc-chip ${chip.tone}" data-act="recipe" data-item="${esc(dish.item)}">${esc(chip.text)}</button>
				</div>`;
			})
			.join("");
		const add = this.card.can.write_menu
			? `<button class="rmc-add" data-act="add-dish" data-course="${esc(course.course_name)}">+ ${__("Add a dish to this course")}</button>`
			: "";
		return `<div class="rmc-course">
			<div class="rmc-course-head"><h4>${esc(course.course_name)}</h4><small>${esc(label)}</small><span class="rmc-rule"></span></div>
			${dishes}${add}
		</div>`;
	}

	side_html(card) {
		const totals = card.totals;
		const whole = totals.cost;
		const range = (a, b, fmt) => (a === b ? fmt(a) : `${fmt(a)} – ${fmt(b)}`);
		const percent = (v) => (card.price ? Math.round((v / card.price) * 100) + " %" : "");
		const share = totals.dishes ? Math.round((totals.with_recipe / totals.dishes) * 100) : 0;
		const badges = totals.allergens.length
			? totals.allergens.map((b) => `<span class="rmc-badge">${badge_icon(b)}${esc(badge_label(b))}</span>`).join("")
			: `<span class="text-muted small">${__("None named")}</span>`;
		return `<div class="rmc-side">
			<h4>${__("This menu in short")}</h4>
			<div class="rmc-kv"><span>${__("Selling price")}</span><b>${money(card.price)}<small>${__("per guest")}</small></b></div>
			<div class="rmc-kv"><span>${__("Cost of the food")}</span><b>${
				whole ? range(whole.low, whole.high, money) : "—"
			}<small>${whole ? __("from the last purchases") : __("when every ingredient is linked and priced")}</small></b></div>
			<div class="rmc-kv"><span>${__("Margin")}</span><b>${
				totals.margin ? range(totals.margin.low, totals.margin.high, money) : "—"
			}<small>${totals.margin ? range(totals.margin.low, totals.margin.high, percent) : ""}</small></b></div>
			<div class="rmc-kv" style="display:block"><span>${__("Recipes written")}</span> <b style="float:right">${__("{0} of {1} dishes", [
				totals.with_recipe,
				totals.dishes,
			])}</b><div class="rmc-bar"><i style="width:${share}%"></i></div></div>
			<div class="rmc-kv" style="display:block"><span>${__("Allergens")}</span><div class="rmc-badges">${badges}</div></div>
			<div class="rmc-actions">
				<button class="btn btn-default btn-sm" data-act="shopping">${__("Add to the shopping list")}</button>
			</div>
		</div>`;
	}

	act($el) {
		const what = $el.data("act");
		if (what === "recipe") return new DishDrawer(this.frm, this.card, $el.data("item"), () => this.load());
		if (what === "add-dish") return this.add_dish($el.data("course"));
		if (what === "add-course") return this.add_dish("");
		if (what === "shopping") return new ShoppingDialog(this.frm, this.card);
	}

	add_dish(course) {
		const frm = this.frm;
		const dialog = new frappe.ui.Dialog({
			title: course ? __("Add a dish") : __("Add a course"),
			fields: [
				{ fieldname: "course", fieldtype: "Data", label: __("Course"), reqd: 1, default: course },
				{
					fieldname: "item",
					fieldtype: "Link",
					options: "Item",
					label: __("Dish"),
					reqd: 1,
					get_query: () => ({ filters: { disabled: 0, is_sales_item: 1 } }),
				},
				{ fieldname: "supplement", fieldtype: "Currency", label: __("Supplement") },
			],
			primary_action_label: __("Add"),
			primary_action: (values) => {
				const names = (frm.doc.courses || []).filter((row) => row.course_name === values.course);
				const order = names.length
					? names[0].sort_order
					: Math.max(0, ...(frm.doc.courses || []).map((row) => row.sort_order || 0)) + 10;
				frm.add_child("courses", {
					course_name: values.course,
					item: values.item,
					supplement: values.supplement || 0,
					sort_order: order,
					choose: names.length ? names[0].choose || 1 : 1,
				});
				frm.refresh_field("courses");
				dialog.hide();
				frm.save().then(() => this.load());
			},
		});
		dialog.show();
	}
}

// ─── The recipe behind a dish ──────────────────────────────────────────────────────────────────────────

// The rail of a drawer (design system 6.18): what the window is about, in the window model's own card
function aside_card(eyebrow, title, tag, lines) {
	const mono = (String(title).match(/\p{L}/gu) || []).slice(0, 2).join("").toUpperCase();
	return `<p class="dlg-aside-eyebrow">${esc(eyebrow)}</p><div class="dlg-created">
		<div class="dlg-created-head"><span class="dlg-created-mono" aria-hidden="true">${esc(mono)}</span>
		<div class="dlg-created-who"><div class="dlg-created-name">${esc(title)}</div>${
			tag ? `<div class="dlg-created-tags"><span>${esc(tag)}</span></div>` : ""
		}</div></div>
		${lines.map((line) => `<div class="dlg-created-sec is-only"><div class="dlg-created-text">${esc(line)}</div></div>`).join("")}</div>`;
}

class DishDrawer {
	constructor(frm, card, dish, on_change) {
		this.frm = frm;
		this.card = card;
		this.dish = dish;
		this.on_change = on_change;
		this.controls = [];
		this.dialog = new frappe.ui.Dialog({
			title: "…",
			size: "large",
			// A window wider than a question docks at the right (design system 6.18)
			placement: "side",
			fields: [{ fieldname: "body", fieldtype: "HTML" }],
			primary_action_label: __("Save the recipe"),
			primary_action: () => this.save(),
		});
		this.dialog.set_aside(() => this.aside());
		// The drawer says itself what is not saved: reading, choosing a way to start or saving asks nothing on leaving
		this.dirty = false;
		this.dialog.neo_is_dirty = () => this.dirty;
		this.$body = this.dialog.fields_dict.body.$wrapper;
		this.$body.on("click", "[data-do]", (e) => this.do($(e.currentTarget)));
		this.$body.on("input change", "[data-bind]", (e) => this.bind($(e.currentTarget)));
		this.dialog.show();
		this.reload();
	}

	reload() {
		return call("get_dish_sheet", { dish: this.dish }).then((sheet) => this.take(sheet));
	}

	take(sheet) {
		this.sheet = sheet;
		CURRENCY = sheet.currency || CURRENCY;
		const recipe = sheet.recipe;
		this.mode = recipe ? "edit" : this.mode === "write" ? "write" : "choose";
		this.badges = [...sheet.badges];
		this.spice = sheet.spice_level;
		this.state = {
			recipe_name: recipe ? recipe.recipe : sheet.start.recipe_name,
			subtitle: recipe ? recipe.subtitle || "" : "",
			base_portions: recipe ? recipe.base_portions : 4,
			total_minutes: recipe ? recipe.minutes || 0 : 0,
			steps: recipe ? recipe.steps.join("\n") : "",
			allergens: recipe ? recipe.allergens || "" : sheet.start.allergens,
			vegetarian: recipe ? recipe.vegetarian : sheet.start.vegetarian,
			status: recipe ? recipe.status : "Draft",
			tested: recipe ? recipe.cooked_and_tested : false,
			rows: recipe
				? recipe.ingredients.map((row) => ({
						name: row.name,
						qty: row.qty || "",
						unit: row.unit || "",
						to_taste: row.without_quantity ? 1 : 0,
						shelf: row.shelf || "",
						item: row.item || "",
				  }))
				: [{ name: "", qty: "", unit: "", to_taste: 0, shelf: "", item: "" }],
		};
		this.suggestions = {};
		this.dirty = false;
		this.render();
		if (recipe && recipe.ingredients.some((row) => !row.item)) this.load_suggestions(recipe.name);
	}

	load_suggestions(recipe) {
		call("get_link_suggestions", { recipe }, RECIPES).then((answer) => {
			this.suggestions = {};
			for (const row of answer.ingredients) {
				if (!row.item && row.suggestions.length) this.suggestions[row.name] = row.suggestions.slice(0, 3);
			}
			this.render_rows();
		});
	}

	labels_of(names) {
		const by = Object.fromEntries(this.sheet.catalogue.map((b) => [b.name, b]));
		return names.filter((n) => by[n]).map((n) => badge_label(by[n]));
	}

	aside() {
		const sheet = this.sheet;
		if (!sheet) return "";
		const recipe = sheet.recipe;
		const lines = [];
		if (recipe) {
			lines.push(`${__("Portions")}: ${recipe.base_portions}`);
			if (recipe.cost && recipe.cost.per_portion != null) {
				lines.push(`${__("Cost per portion")}: ${money(recipe.cost.per_portion)}`);
			}
			const names = this.labels_of(this.badges || []);
			if (names.length) lines.push(`${__("Allergens")}: ${names.join(", ")}`);
		} else {
			lines.push(__("This dish has no recipe yet"));
		}
		return aside_card(__("Dish"), sheet.dish_name, this.card.menu_name, lines);
	}

	render() {
		const sheet = this.sheet;
		this.dialog.set_title(sheet.dish_name);
		this.dialog.refresh_aside();
		const eyebrow = `<div class="rmd-eyebrow">${__("Restaurant")} · ${esc(this.card.menu_name)} · ${__("Dish")}</div>`;
		if (this.mode === "choose") {
			this.$body.html(`<div class="rmd">${eyebrow}${this.choose_html()}</div>`);
			this.dialog.get_primary_btn().toggle(false);
			return;
		}
		this.dialog.get_primary_btn().toggle(true);
		const recipe = sheet.recipe;
		const rights = sheet.can;
		const writable = recipe ? rights.write_recipe : rights.create_recipe;
		this.dialog.get_primary_btn().prop("disabled", !writable);
		this.$body.html(`<div class="rmd">
			${eyebrow}
			${recipe ? this.summary_html(recipe) : ""}
			<div class="rmd-sec">
				<h4>${__("Ingredients")} <small>${__("for")} <input class="form-control input-xs" style="display:inline-block;width:64px;height:26px" type="number" min="1" data-bind="base_portions" value="${esc(this.state.base_portions)}"> ${__("portions")}</small></h4>
				<div data-slot="rows"></div>
				<button class="btn btn-default btn-xs" data-do="add-row">+ ${__("Add an ingredient")}</button>
				<button class="btn btn-default btn-xs" data-do="library" ${recipe ? "hidden" : ""}>${__("Take a fiche of the free library")}</button>
			</div>
			<div class="rmd-sec">
				<h4>${__("Steps")} <small>${__("one step per line")}</small></h4>
				<ol class="rmd-steps" data-slot="steps"></ol>
				<textarea class="form-control" rows="5" data-bind="steps">${esc(this.state.steps)}</textarea>
			</div>
			<div class="rmd-sec">
				<h4>${__("Allergens and diets")} <small>${__("the same list as on the card")}</small></h4>
				<div data-slot="share"></div>
				<div class="rmd-picks" data-slot="badges"></div>
				<div class="mt-3">
					<label class="text-muted small">${__("Allergens as the recipe writes them")}</label>
					<textarea class="form-control" rows="2" data-bind="allergens">${esc(this.state.allergens)}</textarea>
				</div>
			</div>
			${this.others_html(recipe)}
		</div>`);
		this.render_rows();
		this.render_steps();
		this.render_badges();
	}

	choose_html() {
		const rights = this.sheet.can;
		return `<div class="rmd-sec">
			<h4>${__("This dish has no recipe yet")}</h4>
			<div class="rmd-options">
				<button class="rmd-option" data-do="library" ${rights.create_recipe ? "" : "disabled"}><b>${__("Take it from the free library")}</b><span>${__("A fiche to review, with its author and its licence: nobody has cooked it for you.")}</span></button>
				<button class="rmd-option" data-do="write" ${rights.create_recipe ? "" : "disabled"}><b>${__("Write it")}</b><span>${__("Ingredients, quantities and steps, from what the kitchen knows.")}</span></button>
				<div class="rmd-option"><b>${__("Link a recipe the restaurant already has")}</b><span>${__("The recipe of another dish, or one written earlier.")}</span>
					<div class="mt-2" data-slot="link"></div></div>
			</div>
		</div>
		<div data-slot="library"></div>`;
	}

	summary_html(recipe) {
		const cost = recipe.cost;
		const linked = recipe.ingredients.filter((row) => row.item).length;
		const others = (recipe.dishes || []).filter((d) => d.item !== this.dish);
		const origin = recipe.source.origin === "Library"
			? `${__("Free library")} · ${esc(recipe.source.author || "")}`
			: __("Written here");
		return `<div class="rmd-sec"><div class="rmd-grid">
			<div class="rmd-kv"><span>${__("State")}</span><b>${
				{ Draft: __("Draft"), "To review": __("To review"), Validated: __("Validated") }[recipe.status]
			}</b></div>
			<div class="rmd-kv"><span>${__("Cost per portion")}</span><b>${
				cost.per_portion != null && !cost.partial ? money(cost.per_portion) : "—"
			}</b></div>
			<div class="rmd-kv"><span>${__("Ingredients linked")}</span><b>${linked} / ${recipe.ingredients.length}</b></div>
			<div class="rmd-kv"><span>${__("Origin")}</span><b>${origin}</b></div>
			${others.length ? `<div class="rmd-kv" style="grid-column:1/-1"><span>${__("Also the recipe of")}</span><b>${others.map((d) => esc(d.item_name)).join(", ")}</b></div>` : ""}
		</div></div>`;
	}

	others_html(recipe) {
		if (!recipe) return "";
		const states = ["Draft", "To review", "Validated"]
			.map((s) => `<option value="${s}" ${this.state.status === s ? "selected" : ""}>${{ Draft: __("Draft"), "To review": __("To review"), Validated: __("Validated") }[s]}</option>`)
			.join("");
		return `<div class="rmd-sec"><h4>${__("State of the recipe")}</h4>
			<select class="form-control" style="max-width:240px;display:inline-block" data-bind="status">${states}</select>
			<label style="margin-left:14px"><input type="checkbox" data-bind="tested" ${this.state.tested ? "checked" : ""}> ${__("Cooked and tested")}</label>
		</div>`;
	}

	render_rows() {
		this.controls = [];
		const $slot = this.$body.find('[data-slot="rows"]');
		if (!$slot.length) return;
		$slot.empty();
		$slot.append(`<div class="rmd-ing head"><span>${__("Ingredient")}</span><span>${__("Quantity")}</span><span>${__("Unit")}</span><span title="${esc(__("Without quantity"))}">${__("To taste")}</span><span>${__("Article bought")}</span><span></span></div>`);
		this.state.rows.forEach((row, i) => {
			const $row = $(`<div class="rmd-ing" data-i="${i}">
				<input class="form-control" data-bind="row" data-f="name" value="${esc(row.name)}" placeholder="${esc(__("Ingredient"))}">
				<input class="form-control" data-bind="row" data-f="qty" type="number" step="any" min="0" value="${esc(row.qty)}">
				<input class="form-control" data-bind="row" data-f="unit" list="rmd-units" value="${esc(row.unit)}">
				<input type="checkbox" data-bind="row" data-f="to_taste" ${row.to_taste ? "checked" : ""}>
				<div data-link></div>
				<button class="rmd-x" data-do="remove-row" title="${esc(__("Remove"))}">×</button>
			</div>`);
			$slot.append($row);
			const control = frappe.ui.form.make_control({
				parent: $row.find("[data-link]"),
				df: {
					fieldtype: "Link",
					options: "Item",
					placeholder: __("Article bought"),
					get_query: () => ({ filters: { disabled: 0, is_purchase_item: 1 } }),
					change: () => {
						const value = control.get_value() || "";
						if (value !== (row.item || "")) this.dirty = true;
						row.item = value;
					},
				},
				render_input: true,
			});
			control.set_value(row.item || "");
			this.controls.push(control);
			const suggested = !row.item && this.suggestions[row.name];
			if (suggested) {
				const $s = $('<div class="rmd-suggest"></div>');
				suggested.forEach((s) =>
					$s.append($(`<button type="button" data-do="suggest" data-i="${i}" data-item="${esc(s.item)}">${esc(s.item_name)}</button>`))
				);
				$slot.append($s);
			}
		});
		if (!this.$body.find("#rmd-units").length) {
			this.$body.append(
				`<datalist id="rmd-units">${["g", "kg", "ml", "dl", "l", "pce", "c. à s.", "c. à c."].map((u) => `<option value="${esc(u)}">`).join("")}</datalist>`
			);
		}
	}

	render_steps() {
		const lines = this.state.steps.split("\n").map((l) => l.trim()).filter(Boolean);
		this.$body.find('[data-slot="steps"]').html(lines.map((l) => `<li>${esc(l)}</li>`).join(""));
	}

	render_badges() {
		const catalogue = this.sheet.catalogue;
		const rights = this.sheet.can;
		const group = (type, label) => {
			const rows = catalogue.filter((b) => b.badge_type === type);
			if (!rows.length) return "";
			return `<div style="width:100%"><div class="text-muted small mb-1">${label}</div><div class="rmd-picks">${rows
				.map((b) => `<button type="button" class="rmd-pick ${this.badges.includes(b.name) ? "on" : ""}" data-do="badge" data-name="${esc(b.name)}" ${rights.manage_badges ? "" : "disabled"}>${badge_icon(b)}${esc(badge_label(b))}</button>`)
				.join("")}</div></div>`;
		};
		const spice = [0, 1, 2, 3]
			.map((n) => `<button type="button" class="rmd-pick ${this.spice === n ? "on" : ""}" data-do="spice" data-n="${n}" ${rights.manage_badges ? "" : "disabled"}>${n ? "🌶".repeat(n) : __("Not spicy")}</button>`)
			.join("");
		this.$body.find('[data-slot="badges"]').html(
			group("Allergen", __("Allergens")) + group("Dietary", __("Diets")) + group("Quality", __("Qualities")) +
				`<div style="width:100%"><div class="text-muted small mb-1">${__("Spice")}</div><div class="rmd-picks">${spice}</div></div>`
		);
		this.render_share();
	}

	render_share() {
		const sheet = this.sheet;
		const named = sheet.named_by_recipe.filter((n) => !this.badges.includes(n));
		const missing = sheet.missing_in_recipe.filter((n) => this.badges.includes(n));
		const notes = [];
		if (named.length) {
			notes.push(`<div class="rmd-note"><span>${__("The recipe names {0}, which the dish does not carry.", [esc(this.labels_of(named).join(", "))])}</span>
				<button class="btn btn-default btn-xs" data-do="take-named">${__("Add to the dish")}</button></div>`);
		}
		if (missing.length) {
			notes.push(`<div class="rmd-note"><span>${__("The dish carries {0}, which the recipe does not name.", [esc(this.labels_of(missing).join(", "))])}</span>
				<button class="btn btn-default btn-xs" data-do="name-in-recipe">${__("Add to the recipe")}</button></div>`);
		}
		this.$body.find('[data-slot="share"]').html(notes.join(""));
	}

	bind($el) {
		this.dirty = true;
		const kind = $el.data("bind");
		if (kind === "row") {
			const row = this.state.rows[$el.closest("[data-i]").data("i")];
			const field = $el.data("f");
			row[field] = field === "to_taste" ? ($el.is(":checked") ? 1 : 0) : $el.val();
			return;
		}
		if (kind === "tested") this.state.tested = $el.is(":checked");
		else this.state[kind] = $el.val();
		if (kind === "steps") this.render_steps();
	}

	do($el) {
		const what = $el.data("do");
		if (!["write", "library"].includes(what)) this.dirty = true;
		if (what === "add-row") {
			this.state.rows.push({ name: "", qty: "", unit: "", to_taste: 0, shelf: "", item: "" });
			return this.render_rows();
		}
		if (what === "remove-row") {
			this.state.rows.splice($el.closest("[data-i]").data("i"), 1);
			return this.render_rows();
		}
		if (what === "suggest") {
			this.state.rows[$el.data("i")].item = $el.data("item");
			return this.render_rows();
		}
		if (what === "badge") {
			const name = $el.data("name");
			this.badges = this.badges.includes(name) ? this.badges.filter((n) => n !== name) : [...this.badges, name];
			return this.render_badges();
		}
		if (what === "spice") {
			this.spice = Number($el.data("n"));
			return this.render_badges();
		}
		if (what === "take-named") {
			this.badges = [...new Set([...this.badges, ...this.sheet.named_by_recipe])];
			return this.render_badges();
		}
		if (what === "name-in-recipe") {
			const names = this.labels_of(this.sheet.missing_in_recipe.filter((n) => this.badges.includes(n)));
			this.state.allergens = [this.state.allergens, names.join(", ")].filter(Boolean).join(", ");
			this.$body.find('[data-bind="allergens"]').val(this.state.allergens);
			this.sheet.missing_in_recipe = [];
			return this.render_share();
		}
		if (what === "write") {
			this.mode = "write";
			return this.render();
		}
		if (what === "library") return this.library();
	}

	// The fiches of the free library that fit the dish, and a search over all of them
	library() {
		if (this.mode !== "choose") {
			this.mode = "choose";
			this.render();
		}
		const $slot = this.$body.find('[data-slot="library"]');
		$slot.html(`<div class="rmd-sec rmd-fits"><h4>${__("Free library")}</h4>
			<input class="form-control mb-2" data-lib-search placeholder="${esc(__("Search a fiche"))}">
			<div data-lib-list class="text-muted">${__("Loading…")}</div></div>`);
		call("get_library_fits", { dish: this.dish }).then((answer) => {
			this.fits = answer.fits;
			this.lib_note = answer.note;
			this.show_fits(this.fits);
		});
		$slot.find("[data-lib-search]").on("input", (e) => this.search_library($(e.currentTarget).val()));
	}

	search_library(text) {
		const words = fold(text).split(/\s+/).filter(Boolean);
		if (!words.length) return this.show_fits(this.fits);
		const run = () => {
			const rows = this.whole_library.filter((r) => {
				const hay = fold(`${r.title} ${r.family || ""} ${r.subtitle || ""}`);
				return words.every((w) => hay.includes(w));
			});
			this.show_fits(rows.slice(0, 8));
		};
		if (this.whole_library) return run();
		call("get_library", {}, RECIPES).then((listing) => {
			this.whole_library = listing.recipes;
			run();
		});
	}

	show_fits(rows) {
		const $list = this.$body.find("[data-lib-list]");
		if (!rows.length) return $list.text(__("No fiche fits."));
		$list.html(
			rows
				.map(
					(r) => `<div class="rmd-fit"><div class="rmd-name"><b>${esc(r.title)}</b><span>${esc(
						[r.subtitle, r.ingredients === 1 ? __("1 ingredient") : __("{0} ingredients", [r.ingredients]), r.author]
							.filter(Boolean)
							.join(" · ")
					)}</span></div>${
						r.state === "name_taken"
							? `<span class="text-muted small">${__("A recipe has this name")}</span>`
							: `<button class="btn btn-default btn-xs" data-fiche="${esc(r.id)}">${__("Take this fiche")}</button>`
					}</div>`
				)
				.join("") + `<p class="text-muted small">${esc(this.lib_note || "")}</p>`
		);
		$list.find("[data-fiche]").on("click", (e) => this.adopt($(e.currentTarget).data("fiche")));
	}

	adopt(fiche) {
		call("adopt_fiche", { dish: this.dish, fiche }).then((sheet) => {
			this.mode = "edit";
			this.take(sheet);
			this.on_change();
			frappe.show_alert({ message: __("The fiche is the recipe of this dish. Read it before relying on it."), indicator: "orange" });
		});
	}

	save() {
		if (this.controls) this.controls.forEach((c, i) => (this.state.rows[i].item = c.get_value() || ""));
		const state = this.state;
		const recipe = {
			subtitle: state.subtitle,
			base_portions: state.base_portions,
			total_minutes: state.total_minutes,
			steps: state.steps,
			allergens: state.allergens,
			vegetarian: state.vegetarian ? 1 : 0,
			status: state.status,
			culinary_status: state.tested ? "Tested" : "Not tested",
			ingredients: state.rows
				.filter((r) => (r.name || "").trim())
				.map((r) => ({ ingredient_name: r.name, qty: r.qty, unit: r.unit, to_taste: r.to_taste, shelf: r.shelf, item: r.item })),
		};
		if (!this.sheet.recipe) recipe.recipe_name = state.recipe_name;
		const args = { dish: this.dish, recipe };
		const changed =
			[...this.badges].sort().join("|") !== [...this.sheet.badges].sort().join("|") || this.spice !== this.sheet.spice_level;
		if (changed && this.sheet.can.manage_badges) {
			args.badges = this.badges;
			args.spice_level = this.spice;
		}
		call("save_dish_recipe", args).then((sheet) => {
			this.mode = "edit";
			this.take(sheet);
			this.on_change();
			frappe.show_alert({ message: __("Recipe saved"), indicator: "green" });
		});
	}
}

// ─── From a menu to the shopping list ──────────────────────────────────────────────────────────────────

class ShoppingDialog {
	constructor(frm, card) {
		this.frm = frm;
		this.card = card;
		this.asked = {};
		this.covers = Number(frm.doc.portions_per_service) || Number(frm.doc.min_guests) || 10;
		this.dialog = new frappe.ui.Dialog({
			title: __("Shopping list of the menu"),
			size: "large",
			placement: "side",
			fields: [{ fieldname: "body", fieldtype: "HTML" }],
			primary_action_label: __("Add to the shopping list"),
			primary_action: () => this.add(),
		});
		this.dialog.neo_closable = true; // nothing typed here is worth keeping: leaving asks nothing
		this.dialog.set_aside(() => {
			const lines = [`${__("Guests")}: ${this.covers}`];
			const plan = this.worked && this.worked.plan;
			if (plan && plan.estimated_total > 0) lines.push(__("about {0}", [money(plan.estimated_total)]));
			return aside_card(__("Purchases"), card.menu_name, "", lines);
		});
		this.$body = this.dialog.fields_dict.body.$wrapper;
		this.$body.html(`<div class="rmd">
			<div class="rmd-eyebrow">${__("Restaurant")} · ${esc(card.menu_name)} · ${__("Purchases")}</div>
			<div class="rmd-sec"><h4>${__("For how many guests?")}
				<input class="form-control" style="width:90px;display:inline-block" type="number" min="1" data-covers value="${this.covers}"></h4>
				<p class="text-muted small">${__("A guest takes one dish of each course: where there is a choice, the guests are shared among the dishes. Change a dish's portions if you know better.")}</p></div>
			<div data-slot="plan">${__("Loading…")}</div></div>`);
		this.$body.on("input change", "[data-covers]", (e) => {
			this.covers = Number($(e.currentTarget).val()) || 1;
			this.asked = {};
			this.plan();
		});
		this.$body.on("change", "[data-portions]", (e) => {
			this.asked[$(e.currentTarget).data("portions")] = Number($(e.currentTarget).val()) || 0;
			this.plan();
		});
		this.dialog.show();
		this.plan();
	}

	plan() {
		clearTimeout(this.timer);
		this.timer = setTimeout(() => {
			call("get_menu_shopping", { menu: this.frm.doc.name, covers: this.covers, portions: this.asked }).then((worked) => {
				this.worked = worked;
				CURRENCY = worked.currency || CURRENCY;
				this.render();
			});
		}, 250);
	}

	render() {
		const worked = this.worked;
		const plan = worked.plan;
		const dishes = worked.dishes
			.map(
				(d) => `<div class="rms-row"><span>${esc(d.item_name)} <span class="text-muted small">${esc(d.course_name)}</span></span>
				<span>${d.has_recipe ? "" : `<span class="text-muted small">${__("No recipe")}</span>`}</span>
				<input class="form-control" type="number" min="0" step="any" data-portions="${esc(d.item)}" value="${d.portions}" ${d.has_recipe ? "" : "disabled"}></div>`
			)
			.join("");
		const lines = plan
			? plan.lines
					.map(
						(l) => `<div class="rms-row"><span>${esc(l.item_name || l.text)}${
							l.from ? ` <span class="text-muted small">${esc(l.from.join(", "))}</span>` : ""
						}</span><span>${esc(l.qty)} ${esc(l.unit || "")}</span><span class="text-right">${
							l.estimated != null ? money(l.estimated) : ""
						}</span></div>`
					)
					.join("")
			: "";
		const left = plan && plan.left_out.length
			? `<div class="rmd-note mt-2">${__("{0} ingredients cannot be worked out yet (no quantity, no unit that fits the article).", [plan.left_out.length])}</div>`
			: "";
		this.$body.find('[data-slot="plan"]').html(`
			<div class="rmd-sec"><h4>${__("Portions of each dish")}</h4><div class="rms-table">${dishes}</div></div>
			${worked.without_recipe.length ? `<div class="rmd-note">${__("Without a recipe, left out: {0}.", [esc(worked.without_recipe.join(", "))])}</div>` : ""}
			<div class="rmd-sec mt-3"><h4>${__("What the list gets")} ${plan && plan.estimated_total > 0 ? `<small>${__("about {0}", [money(plan.estimated_total)])}${plan.estimated_partial ? " · " + __("partial") : ""}</small>` : ""}</h4>
				<div class="rms-table">${lines || `<div class="rms-row">${__("Nothing to buy yet.")}</div>`}</div>${left}</div>`);
		this.dialog.get_primary_btn().prop("disabled", !(plan && plan.lines.length));
		this.dialog.refresh_aside();
	}

	add() {
		call("add_menu_to_shopping_list", { menu: this.frm.doc.name, covers: this.covers, portions: this.asked }).then((done) => {
			this.dialog.hide();
			frappe.show_alert({
				message:
					done.articles + done.free === 1
						? __("1 line is on the shopping list.")
						: __("{0} lines are on the shopping list.", [done.articles + done.free]),
				indicator: "green",
			});
			frappe.set_route("neoresto-shopping");
		});
	}
}

frappe.ui.form.on("Restaurant Menu", {
	refresh(frm) {
		if (frm.is_new()) {
			if (frm.menu_card) frm.menu_card.unmount();
			return;
		}
		frm.menu_card = frm.menu_card || new MenuCard(frm);
		frm.menu_card.mount();
	},
	after_save(frm) {
		if (frm.menu_card) frm.menu_card.load();
	},
});

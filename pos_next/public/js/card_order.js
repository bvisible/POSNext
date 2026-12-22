//// Neoffice — added file (no upstream equivalent). Ordering from the card, and what a recipe needs, on the desk (NeoResto, 22.12.2026, asked the same day: order « les pâtes, les
//// carottes, la viande hachée » of a recipe, and « le café, le thé, les infusions, les boissons » of the card). One window for the three screens that open it: the shopping list,
//// the card's form, the recipe's form (loaded by `frappe.require`). The card is a catalogue one picks from; the lines show by supplier before anything is written. The rules are the
//// server's (pos_next/restaurant/card_order.py), the window is `frappe.ui.Dialog` (the drawer of the design system, §6.18), the colours are its tokens.
frappe.provide("pos_next.card_order");

(() => {
	const API = "pos_next.api.card_order.";
	const STYLE_ID = "pos-next-card-order-style";
	const CSS = `
.nco { display: flex; flex-direction: column; gap: 14px; }
.nco-tools { display: flex; flex-wrap: wrap; gap: 8px; position: sticky; top: 0; z-index: 2; background: var(--modal-bg, var(--nw-bg-raised, #fff)); padding: 2px 0 8px; }
.nco-tools > * { flex: 1 1 calc(33% - 8px); min-width: 140px; }
.nco-tools.four > * { flex-basis: calc(50% - 8px); }
.nco-sec h4 { font-family: var(--font-display, "Forum", Georgia, serif); font-weight: 400; font-size: 21px; margin: 0 0 6px; display: flex; flex-wrap: wrap; align-items: baseline; gap: 10px; }
.nco-sec h4 small { font-family: var(--font-stack, inherit); font-size: 13px; color: var(--nw-ink-soft, #524B41); }
.nco-sec h4 small.end { margin-inline-start: auto; }
.nco-table { border: 1px solid var(--nw-line, #DCD4C7); border-radius: 12px; background: var(--nw-bg-raised, #fff); }
.nco-row { border-top: 1px solid var(--nw-line-soft, #ECE7DE); padding: 7px 12px; }
.nco-row:first-child { border-top: 0; }
.nco-line { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 6px 12px; font-size: 13.5px; }
.nco-line.buy { grid-template-columns: minmax(0, 1fr) auto 84px; }
.nco-name { min-width: 0; }
.nco-name b, .nco-name span { display: block; }
.nco-name b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nco-name span, .nco-unit { font-size: 12px; color: var(--nw-ink-soft, #524B41); }
.nco-name span.open { color: var(--nw-clay-deep, #AA3700); }
.nco-qty { display: flex; align-items: center; gap: 5px; justify-content: flex-end; }
.nco-qty input.form-control { width: 58px; height: 30px; text-align: center; font-weight: 700; padding: 0 4px; }
.nco-unit { width: 88px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nco-amount { text-align: end; font-variant-numeric: tabular-nums; }
.nco-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 14px; margin-top: 8px; padding: 10px 12px 12px; border-radius: 10px; background: var(--nw-bg-sunken, #F6F3ED); }
.nco-form label { margin: 0; font-size: 12.5px; }
.nco-form .foot { grid-column: 1 / -1; display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
.nco-form .foot p { flex: 1; margin: 0; font-size: 12.5px; color: var(--nw-clay-deep, #AA3700); }
.nco-note { background: var(--nw-clay-soft, #FFEAE2); border-radius: 10px; padding: 8px 12px; font-size: 13px; }
.nco-note ul { margin: 4px 0 0; padding: 0; list-style: none; }
@media (max-width: 560px) {
	.nco-form { grid-template-columns: minmax(0, 1fr); }
	.nco-line.pick { grid-template-columns: minmax(0, 1fr); }
	.nco-line.buy { grid-template-columns: minmax(0, 1fr) auto; }
	.nco-line.buy .nco-name { grid-column: 1 / -1; }
	.nco-line.pick .nco-qty { justify-content: flex-start; }
}
`;

	const esc = (text) => frappe.utils.escape_html(text == null ? "" : String(text));
	const plain = (number) => String(Math.round(Number(number) * 1000) / 1000);
	const fold = (text) =>
		String(text || "")
			.normalize("NFD")
			.replace(/[\u0300-\u036f]/g, "")
			.toLowerCase();
	// A price typed: null when nothing is, NaN when it is not a number of zero or more (« abc » became a price of nothing)
	const price_of = (value) => {
		if (value === "") return null;
		const price = Number(value.replace(",", "."));
		return Number.isFinite(price) && price >= 0 ? price : NaN;
	};
	const quantity_of = (value) => {
		const qty = Number(String(value == null ? "" : value).replace(",", "."));
		return Number.isFinite(qty) && qty > 0 ? qty : 0;
	};
	const call = (method, args, more) =>
		frappe.call({ method: API + method, args: args || {}, type: "POST", ...(more || {}) }).then((r) => r.message);

	const mode_label = (mode) =>
		({ Email: __("By e-mail"), Phone: __("By phone"), "On site": __("On site") })[mode] || "";
	const reason_of = (left) => {
		if (left.why === "to_convert") return __("its quantity is to convert");
		if (left.why === "unit") return __("{0} cannot be counted in {1}", [left.unit || "—", left.article_unit || "—"]);
		return __("no quantity");
	};

	class CardOrder {
		// `card` (or a choice among the cards when none is given), or `recipe` with its `title` and `portions`; `list_name` is the list on screen, `done` is told once it is written
		constructor(options) {
			this.options = options;
			this.quantities = {};
			this.portions = options.portions > 0 ? options.portions : 10;
			this.filter = { text: "", heading: "", way: "" };
			this.currency = null;
			if (!document.getElementById(STYLE_ID)) {
				const style = document.createElement("style");
				style.id = STYLE_ID;
				style.textContent = CSS;
				document.head.appendChild(style);
			}
			this.dialog = new frappe.ui.Dialog({
				eyebrow: [__("Restaurant"), __("Purchases")].join(" · "),
				title: options.recipe ? __("Order the ingredients") : __("Order from the card"),
				size: "large",
				placement: "side",
				fields: [{ fieldname: "body", fieldtype: "HTML" }],
				primary_action_label: __("See what to buy"),
				primary_action: () => this.go(),
			});
			this.dialog.neo_is_dirty = () => !options.recipe && !this.written && this.asked().length > 0;
			this.root = this.dialog.fields_dict.body.$wrapper[0];
			this.root.innerHTML = '<div class="nco"></div>';
			this.box = this.root.firstChild;
			this.box.addEventListener("click", (e) => this.clicked(e));
			this.box.addEventListener("input", (e) => this.typed(e));
			this.box.addEventListener("change", (e) => this.chosen(e));
			if (this.dialog.set_aside) this.dialog.set_aside(() => this.aside());
			this.dialog.show();
			if (options.recipe) this.check();
			else this.start();
		}

		money(value) {
			return format_currency(value || 0, this.currency || (frappe.boot.sysdefaults && frappe.boot.sysdefaults.currency));
		}

		say(text) {
			this.box.innerHTML = `<p class="text-muted">${esc(text)}</p>`;
		}

		asked() {
			if (this.options.recipe) {
				const qty = quantity_of(this.portions);
				return qty ? [{ recipe: this.options.recipe, qty }] : [];
			}
			return Object.entries(this.quantities)
				.map(([item, value]) => ({ item, qty: quantity_of(value) }))
				.filter((row) => row.qty > 0);
		}

		step(name) {
			this.view = name;
			this.forget_refusal();
			if (!this.options.recipe && this.dialog.set_steps) {
				this.dialog.set_steps([__("Choose"), __("Purchases")], name === "pick" ? 0 : 1);
				this.dialog.set_back(name === "pick" ? null : () => this.pick());
			}
			this.dialog
				.get_primary_btn()
				.text(name === "pick" ? __("See what to buy") : __("Add to the shopping list"));
			this.wait();
		}

		// What the theme said of a refusal stays in the window until it is told that the question changed
		forget_refusal() {
			if (this.dialog.set_nora) this.dialog.set_nora(null);
		}

		// The ink button waits for something to do
		wait() {
			const ready =
				this.view === "pick"
					? !!(this.overview && this.overview.can_order) && this.asked().length > 0
					: !!(this.plan && this.plan.lines.length) && this.asked().length > 0;
			this.dialog.get_primary_btn().prop("disabled", !ready);
			if (this.dialog.refresh_aside) this.dialog.refresh_aside();
		}

		// ── The card: a choice among several, then its articles ──

		start() {
			this.step("pick");
			this.say(__("Loading…"));
			if (this.options.card) return this.load(this.options.card);
			return frappe.db
				.get_list("Restaurant Card", {
					fields: ["name", "card_name", "is_active", "is_permanent"],
					order_by: "is_active desc, card_name asc",
					limit: 50,
				})
				.then((cards) => {
					this.cards = cards || [];
					if (!this.cards.length) return this.say(__("The restaurant has no card yet."));
					return this.load(this.cards[0].name);
				});
		}

		load(card) {
			this.card = card;
			return call("get_card_order_overview", { card }).then((overview) => {
				this.overview = overview;
				this.currency = overview.currency;
				this.pick();
			});
		}

		pick() {
			this.step("pick");
			const o = this.overview;
			const cards =
				this.cards && this.cards.length > 1
					? `<select class="form-control input-sm" data-card aria-label="${__("Card")}">${this.cards
							.map((c) => `<option value="${esc(c.name)}" ${c.name === this.card ? "selected" : ""}>${esc(c.card_name)}</option>`)
							.join("")}</select>`
					: "";
			const headings = o.sections
				.map((s, i) => `<option value="${i}" ${String(i) === this.filter.heading ? "selected" : ""}>${esc(s.label || __("No category"))}</option>`)
				.join("");
			const ways = [
				["", __("Every article")],
				["supply", __("Bought as it is sold")],
				["recipe", __("Made from its ingredients")],
				["none", __("Not said where it is bought")],
			]
				.map(([value, label]) => `<option value="${value}" ${value === this.filter.way ? "selected" : ""}>${esc(label)}</option>`)
				.join("");
			this.box.innerHTML = `<div class="nco-tools${cards ? " four" : ""}">${cards}
				<input class="form-control input-sm" type="search" data-search value="${esc(this.filter.text)}" placeholder="${__("Search an article or a supplier")}" aria-label="${__("Search an article or a supplier")}">
				<select class="form-control input-sm" data-heading aria-label="${__("Category")}"><option value="">${__("All categories")}</option>${headings}</select>
				<select class="form-control input-sm" data-way aria-label="${__("How it is ordered")}">${ways}</select></div>
				<div data-slot="articles" class="nco"></div>`;
			this.articles();
			this.wait();
		}

		articles() {
			const words = fold(this.filter.text).split(/\s+/).filter(Boolean);
			const html = this.overview.sections
				.map((section, index) => {
					if (this.filter.heading !== "" && String(index) !== this.filter.heading) return "";
					const rows = section.items.filter((item) => {
						if (this.filter.way && item.how !== this.filter.way) return false;
						const said = fold(`${item.item_name} ${section.label} ${(item.pack && item.pack.supplier) || ""}`);
						return words.every((word) => said.includes(word));
					});
					if (!rows.length) return "";
					return `<div class="nco-sec"><h4>${esc(section.label || __("No category"))}</h4><div class="nco-table">${rows
						.map((item) => this.article(item))
						.join("")}</div></div>`;
				})
				.join("");
			const empty = this.overview.sections.length ? __("No article of the card fits.") : __("This card has no article yet.");
			const open = this.overview.sections.some((section) => section.items.some((item) => item.how === "none"));
			const note =
				open && !this.overview.can_set_supply
					? `<p class="text-muted small">${__("Suppliers are set by whoever manages the purchases.")}</p>`
					: "";
			this.box.querySelector('[data-slot="articles"]').innerHTML = note + (html || `<p class="text-muted">${empty}</p>`);
		}

		article(item) {
			const code = esc(item.item);
			const pack = item.pack;
			const how =
				item.how === "recipe"
					? __("Made from its ingredients")
					: item.how === "none"
						? __("Not said where it is bought")
						: [pack.uom, pack.supplier, pack.price == null ? __("no price yet") : this.money(pack.price)].filter(Boolean).join(" · ");
			const days = this.overview.sold_days;
			const said = item.sold === 1 ? __("1 sold in {0} days", [days]) : __("{0} sold in {1} days", [plain(item.sold), days]);
			const sold = item.sold > 0 ? ` · ${esc(said)}` : "";
			const recipe = item.recipe
				? ` · <a href="/app/restaurant-recipe/${encodeURIComponent(item.recipe)}" target="_blank" rel="noopener">${__("Recipe")}</a>`
				: "";
			const actions =
				item.how === "none"
					? `<span class="nco-qty">${
							this.overview.can_set_supply
								? `<button type="button" class="btn btn-default btn-xs" data-act="supply" data-item="${code}">${__("Say where it is bought")}</button>`
								: ""
						}<a class="btn btn-default btn-xs" href="/app/restaurant-recipe/new" target="_blank" rel="noopener">${__("Its recipe")}</a></span>`
					: `<span class="nco-qty">
						<button type="button" class="btn btn-default btn-xs" data-act="less" data-item="${code}" aria-label="${__("Less")}">−</button>
						<input class="form-control" inputmode="decimal" placeholder="0" data-qty="${code}" aria-label="${__("Quantity")}" value="${esc(this.quantities[item.item] || "")}">
						<button type="button" class="btn btn-default btn-xs" data-act="more" data-item="${code}" aria-label="${__("More")}">+</button>
						<span class="nco-unit">${esc(item.how === "recipe" ? __("portions") : pack.uom || item.stock_uom)}</span></span>`;
			return `<div class="nco-row" data-row="${code}"><div class="nco-line pick">
				<div class="nco-name"><b>${esc(item.item_name)}</b><span class="${item.how === "none" ? "open" : ""}">${esc(how)}${sold}${recipe}</span></div>${actions}</div>${
					this.supply === item.item ? this.supply_form(item) : ""
				}</div>`;
		}

		// Said once: who sells it, in what, and what one packaging makes
		supply_form(item) {
			const suppliers = this.overview.suppliers
				.map((s) => `<option value="${esc(s.name)}">${esc(s.supplier_name)}</option>`)
				.join("");
			return `<div class="nco-form">
				<label>${__("Supplier")}<select class="form-control input-sm" data-f="supplier"><option value="">${__("Choose")}</option>${suppliers}</select></label>
				<label>${__("Packaging")}<input class="form-control input-sm" data-f="pack_name" placeholder="${__("Case of 24, bag of 1 kg…")}"></label>
				<label>${esc(__("How many «{0}» does one packaging make?", [item.item_name]))}<input class="form-control input-sm" inputmode="decimal" data-f="content" placeholder="${__("24 bottles, 120 coffees…")}"></label>
				${
					this.overview.can_set_price
						? `<label>${__("Price of one packaging, if you know it")}<input class="form-control input-sm" inputmode="decimal" data-f="price"></label>`
						: ""
				}
				<div class="foot"><p data-slot="problem"></p>
				<button type="button" class="btn btn-default btn-sm" data-act="supply-cancel">${__("Cancel")}</button>
				<button type="button" class="btn btn-default btn-sm" data-act="supply-save" data-item="${esc(item.item)}">${__("Save the supplier")}</button></div></div>`;
		}

		save_supply(item) {
			const field = (name) => {
				const input = this.box.querySelector(`[data-f="${name}"]`);
				return input ? input.value.trim() : "";
			};
			const content = quantity_of(field("content"));
			const price = price_of(field("price"));
			const missing = !field("supplier") || !field("pack_name") || !content;
			if (missing || Number.isNaN(price)) {
				this.box.querySelector('[data-slot="problem"]').textContent = missing
					? __("Say the supplier, the packaging and what it makes.")
					: __("The price is a number of zero or more.");
				return;
			}
			call(
				"set_supply_pack",
				{
					item,
					supplier: field("supplier"),
					pack_name: field("pack_name"),
					content,
					price,
				},
				{ freeze: true }
			).then(() => {
				this.supply = null;
				return this.load(this.card);
			});
		}

		clicked(e) {
			const button = e.target.closest("[data-act]");
			if (!button) return;
			const { act, item } = button.dataset;
			if (act === "less" || act === "more") {
				const next = Math.max(0, quantity_of(this.quantities[item]) + (act === "more" ? 1 : -1));
				this.ask(item, next || "");
			} else if (act === "supply") {
				this.supply = this.supply === item ? null : item;
				this.articles();
			} else if (act === "supply-cancel") {
				this.supply = null;
				this.articles();
			} else if (act === "supply-save") this.save_supply(item);
		}

		// One quantity for an article, wherever the card shows it: a dish in two categories wore two figures, and the last one typed won
		ask(item, value, typed_in) {
			this.quantities[item] = value;
			for (const input of this.box.querySelectorAll("[data-qty]")) {
				if (input.dataset.qty === item && input !== typed_in) input.value = value;
			}
			this.wait();
		}

		typed(e) {
			const data = e.target.dataset;
			if (data.qty !== undefined) {
				this.ask(data.qty, e.target.value, e.target);
			} else if (data.search !== undefined) {
				this.filter.text = e.target.value;
				this.articles();
			} else if (data.portions !== undefined) {
				this.portions = e.target.value;
				clearTimeout(this.timer);
				this.timer = setTimeout(() => this.work_out(), 250);
			}
		}

		chosen(e) {
			const data = e.target.dataset;
			if (data.card !== undefined) {
				// The quantities are the articles': another card keeps what was chosen on this one
				this.filter = { text: "", heading: "", way: "" };
				this.load(e.target.value);
			} else if (data.heading !== undefined || data.way !== undefined) {
				this.filter[data.heading !== undefined ? "heading" : "way"] = e.target.value;
				this.articles();
			}
		}

		// ── What the list would get ──

		check() {
			this.plan = null;
			this.step("check");
			this.box.innerHTML = `${
				this.options.recipe
					? `<div class="nco-sec"><h4>${__("For how many portions?")} <input class="form-control" style="width:90px;display:inline-block" inputmode="decimal" data-portions value="${esc(this.portions)}"></h4></div>`
					: ""
			}<div data-slot="plan" class="nco"><p class="text-muted">${__("Loading…")}</p></div>`;
			return this.work_out();
		}

		work_out() {
			const rows = this.asked();
			const number = (this.number = (this.number || 0) + 1);
			if (!rows.length) {
				this.plan = { lines: [], groups: [], left_out: [] };
				return this.draw_plan();
			}
			return call("get_card_order_plan", { rows }).then(
				(plan) => {
					// Only the answer to what is asked now
					if (number !== this.number || this.view !== "check") return;
					this.plan = plan;
					this.currency = plan.currency || this.currency;
					this.draw_plan();
				},
				() => {
					if (number !== this.number || this.view !== "check") return;
					this.plan = null;
					this.box.querySelector('[data-slot="plan"]').innerHTML = `<p class="text-muted">${__("What to buy could not be worked out.")}</p>`;
					this.wait();
				}
			);
		}

		draw_plan() {
			const plan = this.plan;
			this.forget_refusal();
			const groups = plan.groups
				.map((group) => {
					const lines = plan.lines.filter((line) => ((line.pack && line.pack.supplier) || "") === group.supplier);
					const mode = mode_label(group.mode);
					const total =
						group.total > 0
							? `<small class="end">${esc(__("about {0}", [this.money(group.total)]))}${group.partial ? " · " + __("partial") : ""}</small>`
							: "";
					return `<div class="nco-sec"><h4>${esc(group.supplier_name || __("No supplier yet"))}${
						mode ? ` <small>${esc(mode)}</small>` : ""
					}${total}</h4><div class="nco-table">${lines
						.map(
							(line) => `<div class="nco-row"><div class="nco-line buy"><div class="nco-name"><b>${esc(line.item_name || line.text)}</b>${
								line.from && line.from.length ? `<span>${esc(line.from.join(", "))}</span>` : ""
							}</div><span>${esc(plain(line.qty))}${line.pack && line.pack.uom ? " ×" : ""} ${esc(line.unit || "")}</span><span class="nco-amount">${
								line.estimated != null ? esc(this.money(line.estimated)) : ""
							}</span></div></div>`
						)
						.join("")}</div></div>`;
				})
				.join("");
			const left = plan.left_out.length
				? `<div class="nco-note"><b>${__("Left off the list, to complete in the recipe:")}</b><ul>${plan.left_out
						.map((l) => `<li>${esc(l.dish)} · ${esc(l.ingredient)} (${esc(reason_of(l))})</li>`)
						.join("")}</ul></div>`
				: "";
			this.box.querySelector('[data-slot="plan"]').innerHTML =
				(groups || `<p class="text-muted">${__("Nothing to buy yet.")}</p>`) + left;
			this.wait();
		}

		go() {
			if (this.view === "pick") return this.check();
			return call(
				"add_card_order_to_shopping_list",
				{ rows: this.asked(), list_name: this.options.list_name || null },
				{ freeze: true }
			).then((done) => {
				this.written = true;
				this.dialog.hide();
				frappe.show_alert({
					message:
					done.articles + done.free === 1
						? __("1 line is on the shopping list.")
						: __("{0} lines are on the shopping list.", [done.articles + done.free]),
					indicator: "green",
				});
				if (this.options.done) this.options.done(done);
				else frappe.set_route("neoresto-shopping");
			});
		}

		aside() {
			const plan = this.view === "check" ? this.plan : null;
			const lines = [];
			if (this.options.recipe) lines.push(`${plain(quantity_of(this.portions))} ${__("portions")}`);
			else {
				const count = this.asked().length;
				lines.push(count === 1 ? __("1 article chosen") : __("{0} articles chosen", [count]));
			}
			if (plan && plan.estimated_total > 0) {
				lines.push(__("about {0}", [this.money(plan.estimated_total)]) + (plan.estimated_partial ? " · " + __("partial") : ""));
			}
			const title = this.options.title || (this.overview && this.overview.card_name) || "";
			const mono = (String(title).match(/\p{L}/gu) || []).slice(0, 2).join("").toUpperCase();
			return `<p class="dlg-aside-eyebrow">${__("Purchases")}</p><div class="dlg-created">
				<div class="dlg-created-head"><span class="dlg-created-mono" aria-hidden="true">${esc(mono)}</span>
				<div class="dlg-created-who"><div class="dlg-created-name">${esc(title)}</div></div></div>
				${lines.map((line) => `<div class="dlg-created-sec is-only"><div class="dlg-created-text">${esc(line)}</div></div>`).join("")}</div>`;
		}
	}

	pos_next.card_order.open = (options) => new CardOrder(options || {});
})();

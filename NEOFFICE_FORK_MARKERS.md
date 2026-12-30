# NEOFFICE_FORK_MARKERS — the Neoffice divergence of `bvisible/POSNext`

This repository is **Neoffice's fork** of `BrainWise-DEV/POSNext` (Frappe app `pos_next`).

- **Upstream**: `BrainWise-DEV/POSNext`. Its releases are tags on `develop`; its `version-15` branch
  stopped on 2026-06-17. We merge release tags; the merge of 2026-10-28 took `develop` itself, at a
  frozen commit.
- **Last upstream merge**: `develop` at **`bd837996`** (133 commits after `v3.0.0`, no newer tag), merged whole on 2026-12-29 (see
  *Merged from upstream develop bd837996* below). Before it: `develop` at **`74d22c81`**, 2026-12-27; tag **`v3.0.0`** (`c1d2de05`), 2026-12-12; `develop` at **`f7c55a30`**,
  2026-10-28; tag **`v2.0.0`** (`e0a52c54`), 2026-10-04; `97a4e833`, 2026-05-14.
- **Divergence after the v2.0.0 merge** (2026-10-04): 394 files, ~74 700 inserted lines (committed SPA build and
  catalogues excluded). The v2.0.0 merge also gave 32 files back to upstream as committed, because
  our side had only reformatted them, and moved our customer form into a file of its own (see
  *Merged from upstream v2.0.0* below).

Every change we make to code that is not ours carries an inline `//// Neoffice — …` comment that
says **why**. `grep -rn "////"` gives the complete map of the divergence.

**This file is the complement**: it covers the files that *cannot carry a comment* — pure JSON,
compiled catalogues, images, lockfiles, and the committed SPA build. For everything else, read the
`////` markers in the code.

> Note: `BVISIBLE-MODS.md` is the machine-generated field-by-field JSON registry produced by
> `scripts/json_diff_to_registry.py`. It lists *what* changed. This file says *why*.

---

## What the fork adds, in one screen

| Theme | Why upstream is not enough |
|---|---|
| **Restaurant / table service** | Upstream POSNext is a retail POS with no table service. Neoffice sells POS to restaurants: floor plan (areas, tables, walls, doors), table state, cards/menus/courses, product options (modifiers), preparation stations & workflow (KDS + runner), reservations, tips. |
| **Guest ordering / takeaway** | QR self-ordering at the table and web takeaway. No upstream equivalent. |
| **Customer display (CFD)** | A second, customer-facing screen mirroring the cart, with realtime sync, ads carousel and TWINT QR mirroring. |
| **Gift cards on native ERPNext coupons** | Upstream keeps its own `POS Coupon` doctype; the POS and the ERP then disagree. We migrated onto ERPNext's native `Coupon Code` / `Promotional Scheme`. |
| **Swiss payments** | TWINT QR, card-present terminals, payment drivers/devices, partial payments, cash in/out through `Journal Entry Template` following the erpnextswiss structure, CHF 0.05 rounding. |
| **Neoffice branding** | Upstream ships a `BrainWise Branding` doctype plus a branding monitor task. Both are removed; the product is *Neopos* and follows the Neoffice design system. |
| **i18n** | Upstream ships CSV translations. Frappe loads `locale/*.po` *before* `translations/*.csv`, so a fix applied only in CSV is silently ignored. We moved to PO/MO (French first, Suisse romande, vouvoiement). |
| **Offline-first hardening** | The fleet runs on modest hardware and flaky networks: large-catalog optimisation, IndexedDB caching, an offline state machine, resilient sync. |
| **Structured address** | Street + N° split across the POS customer dialogs (ADR-002). |

---

## pos_next

### DocType JSON — upstream doctypes we extended

Frappe DocType definitions are pure JSON and cannot carry a comment. These are upstream doctypes
whose schema we widened; **the field names below are ours** and are what a merge must preserve.

| File | Added `fieldname`s | Why |
|---|---|---|
| `pos_next/pos_next/doctype/pos_settings/pos_settings.json` | `station_screens`, `section_break_customer_display`, `enable_customer_display`, `enable_customer_display_account_creation`, `column_break_customer_display`, `customer_display_show_address_fields`, `section_break_restaurant`, `enable_restaurant_mode`, `restaurant`, `default_restaurant_area`, `column_break_takeaway`, `enable_takeaway`, `takeaway_card`, `section_break_gift_card`, `enable_gift_cards`, `gift_card_item`, `column_break_gift_card`, `enable_gift_card_splitting`, `gift_card_validity_months`, `gift_card_notification`, `section_break_cash_management`, `closing_withdrawal_template`, `cash_count_way`, `cash_gap_account`, `keep_signed_in_days`, `session_lock_on_leave`, `tiles_per_row`, `phone_card_pictures`, `till_card_pictures`, `tile_colors`, `section_break_kitchen_alerts`, `kitchen_next_course_popup`, `kitchen_popup_seconds`, `column_break_kitchen_alerts`, `kitchen_next_course_sound`, `runner_ready_sound`, `kitchen_alert_volume`, `section_break_floor_alerts`, `floor_guest_popup`, `floor_popup_seconds`, `column_break_floor_alerts`, `floor_guest_sound`, `section_break_shop_scan`, `enable_shop_scan`, `shop_cart_lifetime_hours`, `shop_scan_key`, `enable_till_tips`, `till_tips_auto_detect`, `till_tip_goes_to`, `till_tip_item`, `till_tip_account`, `track_product_sales_by_person`, `till_tips_visible_to`, `enable_appointments`, `invoice_type`, `post_change_gl_entries` | The single switchboard for the four features upstream does not have: customer display, restaurant mode, takeaway, gift cards — plus the cash-withdrawal template used when closing a shift. `458d81a9`, `82fcc1bf`, `644ad918`, `5783eb27`, `d2a64f30`, `185c3c50`, `c081f418`. `310377d3` also **removed** upstream's `sync_with_erpnext_coupon` field, obsolete once coupons became natively ERPNext. NeoResto lot 1 added `restaurant` (a Link to `Restaurant`, mandatory once restaurant mode is on): the restaurant a till works for, which everything the till reads of the restaurant module is scoped to. Also in lot 1 (task 4), `section_break_restaurant` carries `depends_on` = `eval:frappe.boot.neoresto_active` (`pos_next.restaurant.mode.extend_boot`, on the `boot_session` hook): the whole Restaurant section, the tick that makes a till a restaurant till included, shows on the desk only where the site runs NeoResto; the tick stays on the desk, the till's own settings screen never offers it, and `update_pos_settings` neither writes it nor answers it as stored (it answers the settings as the till reads them, through the same seam as the reads). NeoResto lot 1 (01.11.2026) added `keep_signed_in_days` (Int, in the Security section, default 0): how long the till keeps its staff signed in, in days; 0 follows the site's session length. `POSSettings.validate_keep_signed_in_days` holds it to 0..90 and gives 30 to a till that becomes a restaurant till; `pos_next.api.session.keep_signed_in` stamps the session with it (the frappe fork honours a session's own expiry), and the patch `neoresto.keep_restaurant_staff_signed_in` gives 30 once to the restaurant tills that already existed. NeoResto lot 1 (01.11.2026) added `session_lock_on_leave` (Check, in the Security section, default 0, shown with the lock): whether leaving the screen (the tab hidden, the phone asleep) locks the till AT ONCE (what every lock did until then) or only after `session_lock_timeout` minutes without use, which is what a waiter's phone needs; the patch `neoresto.keep_the_screen_lock_of_the_tills_that_lock` ticks it once for the tills whose lock was already on, so that none of them changes behaviour. The description of `enable_session_lock` now says the lock opens with the user's personal till code (`pos_next.api.till_code`, kept in `__Auth` beside the account password, never in its place) or with the password. Task 13 added `tiles_per_row` (Select `Automatic` / `3` … `8`, default `Automatic`, after `display_item_code`): how many tiles a row of the till's catalogue grids shows (the shop's item grid and the restaurant's card grid, `POS/src/utils/tileGrid.js`); `Automatic` keeps the grids as upstream draws them, and Frappe's own Select check refuses any other value. Task 27 added `phone_card_pictures` (Check, default `0`, after `tiles_per_row`, shown on the desk for a restaurant till only): whether a phone shows each item's picture on the buttons of the restaurant card (`POS/src/components/restaurant/phone/`); off, a button is the waiter mockup's name and price, and more of them fit on the screen. | NeoResto lot 1 (01.11.2026, Daniel) added the **Kitchen alerts** section (`section_break_kitchen_alerts`, shown with the Restaurant section where the site runs NeoResto): `kitchen_next_course_popup` (Check, default 1: a notice on the kitchen screen when the next course of a table is ordered), `kitchen_popup_seconds` (Int, default 30, 0 = until dismissed, held to 0..600 by `POSSettings.validate_kitchen_popup_seconds`), `kitchen_next_course_sound` (Select None/Bell/Double beep/Chime/Gong/Beep, default Bell), `runner_ready_sound` (same choices, default Beep: the runner's own beep until then) and `kitchen_alert_volume` (Select Low/Medium/High, default Medium). The kitchen's and the runner's tablets have no till: `pos_next.restaurant.kitchen_alerts` resolves the values from the POS Settings row that names the restaurant (the oldest enabled row, or the row of the till a desk user has open) and `get_restaurant_settings` answers them as `kitchen_alerts`, to a desk user and, cut to its own restaurant, to a kitchen or runner tablet. Every field has a default, so a site not migrated yet reads the defaults. NeoResto lot 1 (01.11.2026, Daniel: « regarde comment la caisse sommelier reçoit l'info (popup et autre) ») added the **Floor alerts** section (`section_break_floor_alerts`, shown with the Restaurant section where the site runs NeoResto), after the Kitchen alerts: the notice and the sound of the TILL itself when a guest orders or pays from the QR code of a table. `floor_guest_popup` (Check, default 1), `floor_popup_seconds` (Int, default 30, 0 = until dismissed, held to 0..600 by `POSSettings.validate_floor_popup_seconds`) and `floor_guest_sound` (Select None/Bell/Double beep/Chime/Gong/Beep, default Chime); the volume is the Kitchen alerts' `kitchen_alert_volume`. The till reads them with the rest of its settings: the four keys are in `POS_SETTINGS_FIELDS` and `DEFAULT_POS_SETTINGS` (`pos_next/api/constants.py`, marked in place), and `POS/src/utils/floorAlerts.js` gives the defaults to a till whose settings do not carry them. They are settings of the till (the General tab, `pos_next/till_settings/registry.py`, group `floor_alerts`), not of the restaurant's managers (ruling 63). The realtime alerts `guest_order_submitted` and `guest_order_pending` (`pos_next/api/guest_ordering.py`, marked in place) now carry `items` (`item_name`, `qty`; five at most), `count` and `validation_mode`; only keys are added to `guest_order_submitted`, and `guest_order_pending` carried the guest's raw lines as `items`, which no listener has ever read. **Scan in the shop (04.11.2026)** added the `section_break_shop_scan` section, before the Restaurant one: `enable_shop_scan` (Check, default 0: customers scan the till's items with their phone from the shop's fixed QR code, a shop till only), `shop_cart_lifetime_hours` (Int, default 4: a phone's cart neither paid nor taken over is deleted after it) and `shop_scan_key` (Data, read only: the key in the shop's QR code, set by `pos_next.shop_scan.session.shop_key`). They are set aside in the till's registry until the phone's page ships (`NOT_LISTED`). **Tips at a shop till (NeoCoiffeur study, 09.11.2026)** added `enable_till_tips` (Check, default 0), `till_tips_auto_detect` (Check, default 0: the overpayment becomes the tip by itself; off, the change shows a button), `till_tip_goes_to` (Select `Person who served` / `Common pot`) and, set by the system when tips are switched on (`pos_next.till_tips.provision`, from `POSSettings.validate`), `till_tip_item` and `till_tip_account` (the TIP item and the transit account 2211 of the till's company), right before `enable_sales_persons`. They are a shop till's tips, as the restaurant's are its restaurant's; the three first are in `POS_SETTINGS_FIELDS` and `DEFAULT_POS_SETTINGS` and on the till's settings screen (group `till_tips`, `sales` tab), the last two are set aside (`NOT_LISTED`). On 10.11.2026 `till_tips_visible_to` (Select `Everyone` / `Each their own share`, default `Everyone`, after `till_tip_goes_to`) says who sees the tips of the till: at « each their own share » a member of its staff lists and opens only his own tips (`pos_next.till_tips.tips_query_conditions` and `may_read_tip`, the `permission_query_conditions` and `has_permission` hooks of Restaurant Tip, marked in `hooks.py`); the managers and the accountants see every tip. NeoSalon lot G1 (09.11.2026) added `track_product_sales_by_person` (Check, default 0, right after `enable_sales_persons`, shown while a sales person is asked): off, only the services of a sale ask for their sales person; on, a product asks too and counts in that person's statistics. What a line is, a service or a product, is told by the hook `pos_next_item_kind` (`pos_next/sales_person_lines.py`): without the hook every line is a service, so a till that is not a salon sees no change. It is in `POS_SETTINGS_FIELDS` and `DEFAULT_POS_SETTINGS` and on the till's settings screen (group `sales_persons`, `sales` tab, drawn under the choice of the sales persons). NeoSalon lot G4 (10.11.2026) added `enable_appointments` (Check, default 0, after `track_product_sales_by_person`): the till shows the day's appointments of the site's reservation app and takes one over, its draft invoice loaded into the cart and paid (`pos_next/api/appointments.py`). POS Next names no reservation app: it calls two extension points of `hooks.py` (`pos_next_appointments_of_the_day`, `pos_next_appointment_draft`, empty lists upstream does not have). It is in `POS_SETTINGS_FIELDS` and `DEFAULT_POS_SETTINGS` and on the till's settings screen (group `appointments`, `sales` tab, a shop till only, greyed where the site has no reservation app). **Returns (01.12.2026, maintenance#3063)**: upstream's `allow_return` (« Allow Return ») takes `default` `1` here, where upstream has `0`. No code of upstream reads it; ours does now (the till hides its return buttons and `pos_next.api.invoices.returns_allowed` refuses a return where it is unticked), and every till took returns before, so a new till keeps them and the patch `the_tills_keep_their_returns` ticked it once on the tills that existed. `return_validity_days` keeps upstream's `depends_on: allow_return`, true now: the delay counts while returns are allowed. **ERPNext 16 (21.12.2026)**: `invoice_type` and `post_change_gl_entries`, hidden, read only, never copied: ERPNext 16 has a page « POS Settings » of its own with these two fields, reads them (`get_single_value`) from this doctype, which carries the same name, and refuses a field it does not hold (its patch `v16_0.set_invoice_type_in_pos_settings` stopped the move to 16). The till reads neither: POS Next makes Sales Invoices. |
| `pos_next/pos_next/doctype/pos_coupon/pos_coupon.json` | `gift_card_section`, `gift_card_amount`, `original_amount`, `column_break_gift_card`, `coupon_code_residual`, `source_invoice` | Gift-card balance carried on the coupon: a partly-spent gift card must keep its residual and point back at the invoice that sold it (`d2a64f30`, 2026-01-12, *"feat(gift-cards): implement phases 1-3 for ERPNext Coupon Code sync"*). The `customer` field also gained a description: setting it restricts the gift card to one customer. |
| `pos_next/pos_next/doctype/pos_closing_shift/pos_closing_shift.json` | `section_break_withdrawal`, `cash_withdrawal_amount`, `column_break_withdrawal`, `cash_remaining_balance`, `section_break_cash_movements`, `cash_movements`, `closing_batch`, `tips_paid_cash`, `tips_paid_other`, `section_break_cash_gap`, `cash_gap`, `gap_reason`, `gap_note`, `column_break_cash_gap`, `gap_account`, `gap_unbooked`, `section_break_reopened`, `reopened_on`, `reopened_by`, `replaces_closing`, `column_break_reopened`, `reopened_reason`, `reopened_note` (and the cashier role loses `cancel` and `amend`) | The gap of the cash is said with its reason and booked at the closing (`pos_next/cash_gap.py`), and a day closed by mistake is reopened by a till manager with a reason, which the cancelled closing keeps (`pos_next/reopening.py`), both asked on 23.12.2026; upstream let a cashier cancel any closing from the desk. Upstream closes a shift by counting the drawer and stopping there. Swiss practice is to withdraw the takings and leave a float, so the closing records what was taken out and what stays as the next shift's suggested opening balance (`5783eb27`, 2026-03-28). NeoResto lot 1 (task 15) adds `cash_movements` (a table of `POS Closing Shift Cash Movement`, ours): the drawer movements (« Entrées/Sorties de caisse ») of the shift, rebuilt from the ledger when the closing is validated, so the closing keeps what moved in and out of the drawer and the end-of-day print lists it. `closing_batch` (hidden Data, 20.12.2026) is shared by the closings made together in one « close every session » of the main till, so that the recap sheet of the whole till is found again from any of them after the closing window is gone (`open_shifts.get_closing_recap_pdf`). `tips_paid_cash` and `tips_paid_other` (22.12.2026) are the tips the closing took out of the drawer and handed out (`pos_next.tips_payout`). |
| `pos_next/pos_next_auth_gate/doctype/pos_authorization_rule/pos_authorization_rule.json` | — (an option) | The `action` Select lists **Offer an item**, the action of ours the gate registers in `pos_next/authorization/actions/offered_item.py` (NeoResto lot 1, task 24): the opt-in manager PIN for the lines a cashier offers. The registry requires every registered action in this Select (`registry.all_actions`). |
| `pos_next/pos_next_auth_gate/doctype/pos_authorization_rule/pos_authorization_rule.json` | — (one `action` option) | The `action` Select gains **Open a card outside its hours**: opening, at the restaurant till, a card the opening hours keep off it (from the « ⋯ » of the card row or of the floor plan; ours, `pos_next.api.restaurant.open_card_outside_hours`) asks a manager's PIN when a rule names it, like upstream's *Void POS Expense*. The gate is opt-in and OFF by default: a lunch card's prices at dinner are the owner's call. The action registers from a module of ours, `pos_next/authorization/actions/card_hours.py`, imported by upstream's `actions/__init__.py` (one marked line) and bound in `request_grant` (one marked branch); the registry docstring asks that every registered name be in this Select (NeoResto lot 1, task 25). |
| `pos_next/pos_next/doctype/pos_opening_shift_detail/pos_opening_shift_detail.json` | `currency`, `amount_in_currency`, `exchange_rate`, `rate_since` (and `amount` read-only on such a row) | A till may keep a cash drawer in another currency than the company's (asked on 21.12.2026). `amount` stays in the company's currency, so everything that adds a session's modes keeps adding one currency; the drawer's own currency, the amount counted in it and the rate the session took it at stand beside it, written by the server (`pos_next/currency_drawers.py`). Empty for every other row. |
| `pos_next/pos_next/doctype/pos_closing_shift_detail/pos_closing_shift_detail.json` | `currency`, `exchange_rate`, `opening_in_currency`, `expected_in_currency`, `closing_in_currency`, `difference_in_currency`, `withdrawn_in_currency`, `pieces` | `pieces` is how many of each note and coin were counted (JSON by value in cents, `pos_next/cash_gap.py`, 23.12.2026). The same drawer at the closing of its session: opened, expected, counted and missing in its own currency, beside upstream's four amounts that stay in the company's (22.12.2026, same module), and what was taken out of it at the closing (23.12.2026, `pos_next/cash_withdrawal.py`; what leaves the drawer in the company's currency is `cash_withdrawal_amount` of the closing itself). Empty for every other row. |
| `pos_next/pos_next/custom/pos_profile.json` | `custom_active_payment_devices` | Binds each `Mode of Payment` routed to a terminal driver to one or more (MoP, device) rows. Required for physical readers (Stripe Reader…), left blank for QR-only channels (TWINT); the cashier gets a picker when several rows match (`958a2264`, `2b6b45de`, 2026-05-15/16). |
| `pos_next/pos_next_auth_gate/doctype/pos_authorization_rule/pos_authorization_rule.json` | — (one `action` option) | The `action` Select gains **Void Cash Movement**: cancelling a drawer movement at the till (ours, `pos_next.api.cash_entry.cancel_cash_entry`) asks a manager's PIN when a rule names it, like upstream's *Void POS Expense*. The action registers from a module of ours, `pos_next/authorization/actions/cash_movement.py`, imported by upstream's `actions/__init__.py` (one marked line); the registry docstring asks that every registered name be in this Select (NeoResto lot 1, task 15). |
| `pos_next/pos_next/doctype/wallet/wallet.json` | — (one option removed) | `customer` is no longer `unique` on its own (25.12.2026): a customer has one wallet **per company**, held by a unique key on customer + company (`on_doctype_update` of `wallet.py`). Upstream looks a wallet up by customer and company but let the database refuse a second one, so whoever had a wallet in one company never got one at the till of another: no balance from the points, no credit from a return « on account ». |
| `pos_next/pos_next/print_format/pos_next_receipt/pos_next_receipt.json` | — (renamed) | Renamed *POS Next Receipt* → **Neopos Receipt** and the footer *"Powered by POS Next"* → *"Powered by Neopos"* (`771950bd`, 2026-04-02, *"rebrand: rename POS Next to Neopos"*). The receipt markup itself is upstream's, except that every static label now goes through `_()` (same labels as `fixtures/print_format.json`, which is the copy imported last and so the one in force): upstream printed them as bare English text. The format no longer says `default_print_language: en` (neoffice-maintenance#1133): a document that names no language is printed in its own, its customer's or the session's, and a patch (`pos_next.patches.print_formats.follow_the_language_of_the_document`) clears the `en` on sites that already hold the format. The lines of a payment in another currency (the notes, the change, the rate) come from `pos_next.currency_payments.on_the_ticket` (24.12.2026). The change of a sale reads « Change given back » since 24.12.2026: « Change » alone took the French of another application, « Modifier ». |

### DocType JSON — doctypes with no upstream equivalent

Whole new doctypes; every field in them is ours. At a merge they can only conflict by name.

- **Restaurant module** (`7b64f6c6` merge, 2026-03-31, and follow-ups): `restaurant_area`,
  `restaurant_table`, `restaurant_card`, `restaurant_card_item`, `restaurant_menu`,
  `restaurant_menu_course`, `restaurant_opening_hours`, `restaurant_reservation`,
  `restaurant_reservation_table`, `restaurant_settings`, `restaurant_tip`; and, since NeoResto lot 1,
  `restaurant` (a restaurant and its own settings: the fields the site-wide `restaurant_settings` single
  held, now one set per restaurant; the single stays in place and a patch,
  `pos_next.patches.neorestau.move_restaurant_settings_to_a_restaurant`, moves it into a default restaurant).
  Also since NeoResto lot 1: `restaurant_area`, `restaurant_table`, `preparation_station`, `restaurant_card`,
  `restaurant_menu`, `restaurant_reservation` and `restaurant_tip` carry a `restaurant` link (a table's is its
  room's), and `pos_settings` names the restaurant a till works for. A room, a table and a preparation station are
  named by a hash from now on (`autoname: hash`; the ones that exist keep their names, which the invoices link to),
  their label (`area_name`, `table_name`, `station_name`) is no longer unique on the site but within its restaurant
  (`pos_next.restaurant.scope.validate_label_unique_in_restaurant`), and the patch
  `pos_next.patches.neorestau.attach_records_to_the_default_restaurant` attaches what the site already has to the
  default restaurant. The cards and menus keep their names (`field:card_name`, `field:menu_name`), so a card name is
  still unique on the whole site. Since NeoResto lot 1, task 16: `restaurant_device` (a kitchen's or runner's
  tablet: the binding of its own device account, a portal account with no role, to one restaurant and one screen)
  and `restaurant_device_pairing` (the one-time tokens that pair a tablet by a QR code shown at the till, kept as
  their SHA-256 hash only); `hooks.py` lists both in `ignore_links_on_delete`, removes a deleted restaurant's tablets
  (`Restaurant` `after_delete`), guards the User and OAuth Bearer Token of a tablet's account, refuses its sign-in by
  any other path (`on_login`) and confines its session to its screens (`auth_hooks`) (see
  `pos_next.restaurant.devices`). Since 28.12.2026 the same one-time tokens also sign a waiter in on his phone, in his
  own account and with no password, for a restaurant's managers only (`staff_user`, screen `Till`): who may get one and
  what it opens is `pos_next.restaurant.staff_codes`.
  Since 10.11.2026 (neoffice-maintenance#2484): `restaurant_takeaway_day` (the days of the web takeaway's fixed hours), and
  the Restaurant's fields `takeaway_hours` (« Always », the default, « Opening Hours » or « Fixed Hours »: when the
  /pos/order page takes a new order), `takeaway_open_from`, `takeaway_open_to`, `takeaway_days`,
  `column_break_web_takeaway`, `takeaway_first_order_after` and `takeaway_last_order_before` (the margins, in minutes),
  read by `pos_next.restaurant.takeaway_hours`.
- **Preparation / KDS** (`831857f`, `4df0caf` and follow-ups): `preparation_station`,
  `preparation_station_item`, `preparation_station_item_group`, `preparation_workflow`,
  `preparation_workflow_item`, `preparation_workflow_step`.
- **Product options (modifiers)**: `product_option`, `product_option_group`,
  `product_option_group_item`, `product_option_group_item_group`. Renamed from "Modifier" by
  `pos_next/patches/rename_modifier_to_product_option.py`.
- **Menu design**: `menu_badge`, `item_badge`, `menu_design_template` (`b6e757dd`, `0d7b3d06`,
  2026-03-26 — the PDF menu generator with allergen/diet badges and a font selector).
- **Guest ordering**: `guest_order_token` (`3939a848`, 2026-03-28 — a short-lived token is the only
  credential a QR guest ever holds).
- **Payments**: `pos_payment_driver_mapping`, `pos_profile_payment_device` (`958a2264`, `2b6b45de`),
  `pos_cash_entry_template` (`6c598630`, 2026-03-28 — cash in/out through Journal Entry Templates),
  `pos_closing_shift_cash_movement` (`pos_next/pos_next/doctype/pos_closing_shift_cash_movement/pos_closing_shift_cash_movement.json`,
  NeoResto lot 1 task 15 — the drawer movements of a shift, stored on its closing like upstream's `POS Closing Shift Expense`).
- **Report**: `pos_next/pos_next/report/neopos_register/neopos_register.json` (`0a45914d`,
  2026-04-12 — the Neopos Register report; no upstream equivalent).
- **Report**: `pos_next/pos_next/report/tips_by_server/tips_by_server.json` (NeoResto lot 1, 04.11.2026 — the tips of a
  restaurant by server and by way of paying, for the end of a day or a week; no upstream equivalent. Its `.py` and `.js`
  carry the `////` header).
- **Report**: `pos_next/pos_next/report/qr_menu_readings/qr_menu_readings.json` (NeoResto, 26.12.2026 — how many people read a
  restaurant's public menu by its QR code, day by day, from the numbers of `restaurant_menu_reading`
  (`pos_next/pos_next/doctype/restaurant_menu_reading/restaurant_menu_reading.json`: one row per restaurant and per day, no trace of who
  reads); no upstream equivalent. Its `.py` and `.js` carry the `////` header).

### Fixtures

| File | Why |
|---|---|
| `pos_next/fixtures/custom_field.json` | 40 Custom Fields on **ERPNext** doctypes — the fork's contract with the ERP. `Sales Invoice`: `posa_pos_opening_shift`, `posa_is_printed`, `posa_coupon_code`, `posa_gift_card_amount_used`, `restaurant_table`, `restaurant_covers` (NeoResto lot 1, covers, 05.11.2026: how many people are seated at the table of an order, the covers; Int, hidden, read-only, `no_copy`, `non_negative`, placed after `restaurant_table`; written by the till's save (`update_invoice`, when its payload carries it) and by `restaurant.set_table_covers`, never by a payment; 0 or nothing stores 0 (an Int column is NOT NULL), read back as none; read back by `open_table`, `get_table_order`, the tables' `order_summary` and the kitchen's and the runner's orders as `covers`, next to `family_counts`, the portions of each food course the whole order holds), `restaurant_note` and `restaurant_note_name` (NeoResto lot 1, notes, 05.11.2026: a note is a draft Sales Invoice on a table and a table may hold several, told .1, .2, .3; `restaurant_note` is the RANK of the order on its table, Int, hidden, read-only, `no_copy`, `non_negative`, placed after `restaurant_covers`, 0 stored means unset and reads as rank 1, and two OPEN drafts of one table never share an effective rank; `restaurant_note_name` is the optional NAME of the party, a Small Text (hidden, read-only, `no_copy`; the server keeps it to 60 characters; a `text` column costs the row 10 bytes where a 60-character varchar costs 242, and the `Sales Invoice` table has no room for the second: measured on a clone of the working site, a varchar(100) is refused with « Row size too large »), stored '' for none and read back as none; both written by the till's save (`update_invoice`, when its payload carries them) and the name by `restaurant.set_table_note_name`, never by a payment; read back by `open_table` and `get_table_order` (`note`, `note_name`, `notes`), the tables' `order_summary` (`notes_count`, `note_names`, the totals of all the notes) and the kitchen's and the runner's orders (`note`, `note_name`, `notes_count`, `table_label`); the table is freed only when no open note remains), `kds_status`, `is_takeaway`, `takeaway_number`, `posa_ticket_no` and `posa_ticket_day` (NeoResto lot 1, task 38b: the restaurant's ticket number of an order and the business day it was counted in, given by the server at the order's first save, `no_copy`, never taken from a till). `Sales Invoice Item`: `posa_special_instructions`, `preparation_station`, `kds_status`, `kds_batch`, `kds_ready_qty` and `kds_delivered_qty` (NeoResto lot 1, kitchen test of 01.11: the units of a line the kitchen has cooked and the runner has delivered so far, cumulative, hidden, read-only, `no_copy`, written by the kitchen's and the runner's calls and handed back to the rebuilt lines when the till saves a table's order again), `kds_sent_at` (NeoResto lot 1, kitchen test of 01.11: the time a line LEFT for the kitchen, hidden, read-only Datetime, `no_copy`, stamped by the save that sends it and kept by the later saves, read by the kitchen ticket's timer; a line held back or sent before the field existed has none), `kds_ahead` and `kds_called_at` (NeoResto lot 1, the service rhythm, Daniel 01.11: where the kitchen prepares ahead, a food line that the room's rhythm would have held leaves at « Valider » with `kds_ahead` = 1 (Check) and the room's call (`restaurant.call_next_course`) stamps `kds_called_at` (Datetime) on it; both hidden, read-only, `no_copy`, `allow_on_submit`, kept by the later saves like `kds_sent_at`. The time a line counts from is `kds_called_at` for a line sent ahead (empty until it is called, so it counts for nothing: no timer, no late colour, never offered to the runner) and `kds_sent_at` for any other), `kds_step` and `kds_passed` (the service flows, 25.12.2026: a dish goes on from one station of its flow to the next one, and a station may have steps between « to do » and « ready »; `kds_step` = the step the dish is at where it is now, `kds_passed` = the stations it left, a JSON list, the oldest first, each with where the dish went, when, and what the line said there (a press taken back puts it back so); both Small Text, hidden, read-only, `no_copy`, `allow_on_submit`, written by the kitchen's screens alone — a payload that carries them is stripped of them — and given back to the rebuilt lines like `kds_sent_at`; `preparation_station` stays the FIRST station of the dish, on which the paper tickets and the printer's queue are counted), `posa_item_modifiers`. `POS Profile`: `posa_cash_mode_of_payment`, `posa_block_sale_beyond_available_qty`, `posa_allow_delete`, `posa_cash_entry_templates`. `Coupon Code`: `pos_next_section`, `pos_next_gift_card`, `gift_card_amount`, `original_gift_card_amount`, `coupon_code_residual`, `source_invoice`, `referral_code`. `Item`: `custom_color`, `custom_pos_badges_section`, `custom_item_badges`, `custom_spice_level`, `preparation_station`. `Sales Order`: `pos_profile`, `posa_pos_opening_shift`. `Mode of Payment`: `is_wallet_payment`. `Restaurant Card` / `Restaurant Card Item`: `custom_menu_design_section`, `custom_design_template`, `custom_design_overrides`, `custom_price_text`. `Item-custom_company` left this fixture in the v2.0.0 merge: upstream dropped its single-database company isolation (`63581b59`) and its `v2_0_0.remove_custom_company_fields` patch deletes the field; kept here, every migrate would have recreated it. ⚠ **A Custom Field on an upstream doctype is the one thing that collides silently when the upstream later adds a field of the same name** — check these names at every merge.  NeoResto lot 1 (task 15) adds 10 on **Journal Entry** — `posa_cash_movement_section`, `posa_cash_movement` (In/Out, the drawer's direction), `posa_cash_movement_shift` (Link POS Opening Shift), `posa_cash_movement_closing` (Link POS Closing Shift, a closing's withdrawal), `posa_cash_entry_template`, `posa_cash_movement_column_break`, `posa_cash_movement_account` (the till's cash account, whose rows give the amount), `posa_cash_movement_no_vat`, `posa_cash_movement_note`, `posa_cash_movement_offline_id` (the offline queue's id the server books once) — and `posa_cash_movement_out_limit` on **POS Profile** (the optional cap on money out per shift); `posa_cash_entry_templates` is relabelled *Cash In/Out Operations* and is a control now (empty: no movement). The till's movements are read from these fields, never from upstream's POS expense fields (`posa_pos_opening_shift`, `posa_pos_profile`), whose queries anchor on `posa_is_pos_expense`.. Also `Sales Invoice Item.service_family` (NeoResto lot 1, service families: the course a line was ordered under, Drink / Starter / Main / Dessert; hidden, read-only, `no_copy`; given by the server from the article's group or by the waiter for one line) and `Item Group.service_family` (the family of a menu category, a sub-group inheriting its parent's); `Item Group.service_color` (NeoResto lot 1, Daniel's request of 01.11: the OPTIONAL colour of a menu category, a `Color` field placed after `service_family`, a sub-group inheriting its parent's; the kitchen and runner tickets tint the dishes of the category with a very pale shade of it, and only a strict `#RRGGBB` is ever returned or used) **Purchases (NeoResto purchases, lot A, 02.11.2026):** `Item`: `is_restaurant_supply` (the article is one of the restaurant's regular purchases; set by NeoResto's Achats screen, never by the till) and `supply_place` (where it is kept, optional); `Item Supplier`: `supply_uom` (the packaging, a unit of the item, this supplier sells it in: one row per packaging, so that the link survives an owner who types no price). Nothing of the purchases catalogue is stored in a table of our own: packaging = a unit of the item, who sells it = the item's table of suppliers, price = a buying Item Price. **Shopping list (lot B):** `Supplier`: `restaurant_purchases_section`, `order_mode` (e-mail, phone or on site; on site by default), `order_email` and `usual_delivery`: how the restaurant orders from that supplier. **Dishes (lot E):** `Item`: `dish_ingredients_section` and `dish_ingredients` (a table of `Restaurant Dish Ingredient`: the articles a dish needs, a reminder and never a bill of materials). **Scan in the shop (04.11.2026):** `Item` and `Item Group`: `requires_counter_validation` (a seller checks the article before it is sold; a group's tick holds for its sub-groups). Nothing is added to `Sales Invoice` for it: its table is at MariaDB's row size on a fleet site, and the code and state of a phone's cart are fields of `Guest Order Token`. **A payment in another currency (21.12.2026):** `Sales Invoice Payment`: `drawer_currency` (indexed), `drawer_amount`, `drawer_change` (24.12.2026) and `drawer_rate`, what stays in the drawer and what was given back in that currency beside its worth in the company's money, and `drawer_entry`, the Journal Entry that moved them to their drawer at the closing (`pos_next/currency_payments.py`, `pos_next/currency_conversion.py`). **The shop's order paid at the counter (24.12.2026):** `Payment Entry`: `posa_pos_opening_shift` (indexed), the open session that counts a payment another application took or gave back at the counter (`pos_next/counter_payments.py`). |
| `pos_next/fixtures/menu_badge.json` | The allergen / diet badge catalogue shipped with the PDF menu generator (`b6e757dd`, `083f043e`, 2026-03-26). |
| `pos_next/fixtures/menu_design_template.json` | The five menu layouts (ardoise, bistrot, elegant, modern, base) plus the 15-font selector; *Moderne* is the default (`b6e757dd`, `0d7b3d06`). |
| `pos_next/fixtures/print_format.json` | Card-payment mentions on the till receipt, printed in the merchant's language and inside the paper width (`10047bb0`, `a026e629`, 2026-08-22). The footer's "Powered by Neopos" now goes through `_("Powered by {0}")` too (2026-10-04): it was the last bare English label on the receipt. An offered line (« Offert », NeoResto lot 1, task 24, flagged `posa_is_offered`) prints its list price, 0.00 charged, and « Offert » under it (`_("Offered", context="Given for free")`) instead of a discount line; its two French template comments were put in English at the same time; `modified` moved to 2026-10-31 so the fixture is imported again. The format no longer says `default_print_language: en` (neoffice-maintenance#1133): a document that names no language is printed in its own, its customer's or the session's, and a patch (`pos_next.patches.print_formats.follow_the_language_of_the_document`) clears the `en` on sites that already hold the format. The lines of a payment in another currency (the notes, the change, the rate) come from `pos_next.currency_payments.on_the_ticket` (24.12.2026). What a customer adds up is the total (31.12.2026, neoffice-maintenance#4340): the discount of a line is the one of the whole line, a weighed quantity is written as weighed, and what stands between the lines and the total comes signed from `pos_next.ticket_sums.up_to_the_total`, a return the other way round; `modified` moved to 2026-12-31. |
| `pos_next/tests/fixtures/till_invoice_parity.json` | **Test data, not an app fixture** (it lies outside `pos_next/fixtures/`, so no migrate imports it). NeoResto lot 1, Ruling 70: the till's VAT and totals equal the submitted invoice's, to the cent. The carts that `POS/src/composables/__tests__/useInvoice.invoiceParity.spec.js` rings through the till's own code, with the rows the till sends and the figures it shows; `pos_next/tests/test_till_totals_match_the_invoice.py` submits each as a real invoice and compares. Written by the spec (`UPDATE_PARITY_FIXTURE=1`), never by hand; the spec fails when the table and the till disagree. |
| `pos_next/tests/service_family_cases.json` | **Test data, not an app fixture.** NeoResto lot 1, service families: the table of examples of what a send puts on the pass and what it holds back (drinks and the first food family go, the other food waits; nothing is held outside a table's service), and of which course « Commander la suite » releases. The server's `restaurant/service_families.py` (`test_service_families.py`) and the till's `utils/serviceFamilies.js` (`serviceFamilies.spec.js`) are each tested against this one file, so that the boxes the kitchen dialog ticks are the lines the server sends. |
| `pos_next/tests/room_code_cases.json` | **Test data, not an app fixture.** NeoResto lot 1, task 38b: the table of examples of a room's short code (Salle 1 is S01, Terrasse is TER, a takeaway is EMP). The client's `kitchenRoomCode.js` (`kitchenRoomCode.spec.js`) and the server's `restaurant/room_code.py` (`test_room_code.py`) are each tested against this one file, so that the two derivations cannot drift apart. |
| `pos_next/tests/kitchen_status_cases.json` | **Test data, not an app fixture.** NeoResto lot 1, task 38b: the table of examples of the status an order shows from the statuses of its dishes (Ready and a held-back dish is Ready; a delivered dish and a Pending one is Pending). The client's `kitchenStatusOf` (`kitchenBands.spec.js`) and the server's `_order_status_of` (`test_kitchen_order_status_follows_its_dishes.py`) are each tested against this one file, so that the status written on the order and the one the screen works out cannot disagree. |
| `pos_next/tests/kitchen_pass_cases.json` | **Test data, not an app fixture.** NeoResto lot 1, kitchen test of 01.11: the table of examples of how many units of a line wait AT THE PASS (the units the runner carries) from its status, its quantity and its two counters (a Ready line waits whole, a line cooked in part waits for the units cooked less those delivered, a delivered line for none). The client's `unitsAtThePass` (`kitchenRunner.spec.js`) and the server's `_units_at_the_pass` (`test_kitchen_partial_ready.py`) are each tested against this one file, so that what the runner is told to carry and what the kitchen's screen counts as sent cannot disagree. |
| `pos_next/tests/spelling_cases.json` | **Test data, not an app fixture.** The search of an article (25.12.2026): the table of examples of what a word typed finds, of what it leaves out and of what comes first (« roe », « roesti » and « rosti » find « Rœsti », « Rösti » and « Roesti »; « roe » does not find « Croûte »). The server's `spellings.py` (`test_a_search_finds_a_word_in_every_spelling.py`) and the till's `utils/spellings.js` (`spellings.spec.js`) are each tested against this one file, so that a search answers the same on the device, in a cut, and from the site. |
| `pos_next/tests/station_way_cases.json` | **Test data, not an app fixture.** The service flows (25.12.2026): the table of examples of how far a dish is on the way of a station (0: to do), from its status, its step and the steps of that station; a press only brings a dish forward along it. The server's `position` (`restaurant/dish_way.py`, `test_a_dish_goes_on_to_the_next_station.py`) and the kitchen screen's `placeOf` (`utils/stationSteps.js`, `stationSteps.spec.js`) are held to the same rows. |

### Upstream customisations we neutralise

| File | Why |
|---|---|
| `pos_next/pos_next/print_format/pos_next_eod_report/pos_next_eod_report.json` | Upstream's v2.0.0 end-of-day report, printed at every shift close. It read `POS Profile.address`, a field ERPNext v15 does not have, so every print failed with "Unknown column 'address'" and the closing ended on "EOD report did not print": it now reads the profile's `company_address`. Its 33 labels were bare English on a ticket handed over at a Swiss till: they go through `_()`. Dates print through `format_datetime` instead of raw timestamps with microseconds, a tax rate of 0 (the closing shift does not store it) is no longer printed as "(0.00%)", and the brand fallback reads Neopos like the receipt. 2026-10-04, found by closing a real shift on osiris after the merge.  NeoResto lot 1 (task 15) adds a *Cash Movements* section before the final summary: the closing's `cash_movements` rows (operation, note, signed amount) and their in / out totals, shown only when the shift had any. NeoResto lot 1 (task 24) adds, under the Grand Total, one line « Offerts : n articles, valeur CHF x » when the shift offered something, from the Jinja method `get_offered_line` (`pos_next.offered`, registered in `hooks.py`, guarded by `is defined`); `modified` moved to 2026-11-01 16:00 so the print format is imported again. The format no longer says `default_print_language: en` (neoffice-maintenance#1133): a document that names no language is printed in its own, its customer's or the session's, and a patch (`pos_next.patches.print_formats.follow_the_language_of_the_document`) clears the `en` on sites that already hold the format. |
| `pos_next/pos_next/custom/customer.json` | Upstream's v2.0.0 adds `custom_governorate` and `custom_district` to **Customer** (Link fields to its `Governorate` / `District` doctypes): a Middle-East address model, shown in the desk form, the list view and the preview. Our customers carry a structured Swiss address (ADR-002), so both fields are set `hidden: 1`, `in_list_view: 0`, `in_preview: 0` here; the till never shows them (`CustomerFormDialog.vue`). The doctypes and upstream's code that fills the fields stay as they are. Decision of 2026-10-04. |
| `pos_next/pos_next/custom/sales_invoice_item.json` | Upstream (`0ca15cae`, 2026-09-22) adds a `sales_person` Link to every line of a sales invoice and shows it as a **column of the items grid**. The till's sales-person feature is off on our tills (`enable_sales_persons` is `Disabled`; no line of 2 933 has one) and the field is **not required** (`reqd: 0`; only `validate_sales_person_coverage` asks for one, and only on a till that turned the feature on), so the column is `in_list_view: 0` here. The field itself stays: the till's code reads and writes it. Decision of 2026-11-02 (product owner: « un vendeur affiché dans la table des articles, qu'on ne remplit jamais »). |

### Translations — `pos_next/locale/`

`main.pot`, `fr.po`, `fr.mo`, `ar.po`, `pt_br.po`. Upstream translated through
`translations/*.csv`; Frappe loads `locale/*.po` **before** the CSV, so the PO always wins at
runtime and a fix applied only to the CSV is silently ignored. `883e8a17` (2026-01-12) migrated the
app to PO/MO and added French; `9b22d803` (2026-04-12) translated 567 strings. French is the
product language for Neoffice clients (Suisse romande, vouvoiement). Compiled `fr.mo` is committed
so instances do not need `compile-po-to-mo` to serve a translated POS.
See `docs/Translation-Migration-Guide.md`.

NeoResto lot 1, task 44 (the printer button of the kitchen's and the runner's cards) appends 15 entries to the end of
`main.pot` and `fr.po` (the settings of the print button and its words, the two refusals of
`pos_next/api/kitchen_events.py`); the French is Haiku's. A `.po` cannot carry a comment, so they are recorded here.
The same task lists three calls in `TABLET_METHODS` (`pos_next/restaurant/devices.py`, marked in place) and names three hooks
in `pos_next/api/kitchen_events.py` (`pos_next_kitchen_reprint`, `pos_next_kitchen_reprint_status`,
`pos_next_kitchen_printers`), listened to by the `cloudprnt` app.

NeoResto lot 1, task 53 (the Print button of a table's QR dialog puts a ticket on the till's receipt printer instead of opening the
browser's print window) appends 7 entries to the end of `main.pot` and `fr.po` (the button's states, the browser fallback, the three
refusals of `pos_next/api/table_qr_ticket.py`); the French is Haiku's. A `.po` cannot carry a comment, so they are recorded here.
The same task names one hook in `pos_next/api/table_qr_ticket.py` (`pos_next_table_qr_print`), listened to by the `cloudprnt` app,
and moves the address a table's code opens into `guest_ordering.guest_link`, so that the dialog's link and the printed link are one
function. The endpoint is not in `TABLET_METHODS` on purpose: a paired tablet cannot call it.

NeoResto lot 1, the floor alerts (a notice and a sound on the till when a guest orders or pays from the QR code of a table, Daniel, 01.11) appends 18 entries to the end of
`main.pot` and `fr.po` (the notice's titles, its button, the group and the three settings of the till's settings screen with their help, the three warnings of « View table »);
the French is Haiku's, except « Voir la table », the product owner's own words. A `.po` cannot carry a comment, so they are recorded here.
The same lot makes `composables/useOpenTable.js` out of the body of `FloorPlanEditor.vue`'s `selectTable` (marked in place), so that the floor's list and the notice open a table through one function.

The restaurant's home shortcuts (Jérémy, 11.12.2026: the shortcuts of each trade are what it does all day, never an invoice) append 9 entries to the
end of `fr.po`: the eight words of the five shortcuts declared in `pos_next/restaurant/neoresto.py` (context `Gesture`) and one refusal the
translator found untranslated; the French is Haiku's. `main.pot` is not regenerated for them: the bench's extractor does not see the entries added
by hand to it, and a regeneration would lose them. A `.po` cannot carry a comment, so they are recorded here.

The custom fields of the till and of the restaurant (gift card, commissions, till expenses, kitchen display, beeper, suppliers) and the three
words of the tips were served in English on a French site: 91 entries appended at the end of `fr.po` on 2026-12-30,
`main.pot` is not touched. The words written the same in both languages stay out of the file (an identity would replace another app's
translation), and so does « To doPending », which the extractor makes up from a conditional of `restaurant/station_steps.py`.

The guests' pages in German and Italian (neoffice-maintenance#2192, 2026-11-04): `de.po` and `it.po` are **added files** (no upstream
equivalent) and carry only what a guest reads: the QR page of a table, the web takeaway order, the sign-in sheet and the refusals those
endpoints say (177 strings, found by reading `__()` / `_()` in `components/guest/`, `GuestOrder.vue`, `GuestReservation.vue`,
`PublicMenu.vue`, `TakeawayOrder.vue`, `stores/guestOrder.js`, `utils/publicMenu.js`, `api/guest_ordering.py`,
`restaurant/guest_account.py`); the German (Swiss spelling, « Sie ») and the Italian (« Lei ») are Haiku's. The rest of the app stays English in
these two languages, and on a site whose POS Settings list no allowed language, the till's language switcher now offers them (it lists the
`locale/*.po` files). The bare states a guest's cart prints (« Preparing », « Ready », « Waiting », « Delivered ») and « of {0} », « Phone »,
the address placeholder are written as bare entries by hand: the page's dictionary is keyed by the bare word, and the translator's tool leaves a
word empty when the catalogue says it through a context. A `.po` cannot carry a comment, so they are recorded here.

The takeaway customer's pickup mail (neoffice-maintenance#2132, 2026-11-04): `templates/emails/pos_next_takeaway_pickup.html` is an **added file** (no upstream
equivalent), sent by `guest_ordering.send_the_pickup_email` when the order's lines leave the kitchen's hold. Its seven strings (the subject, the title, the
thanks, « Your pickup number », the sentence about showing it, « Your order summary », « Total paid ») are appended to the end of `main.pot`, `fr.po`, `de.po` and
`it.po`, five of them under the context « Takeaway pickup email »; the French, German and Italian are Haiku's. The takeaway order's Sales Invoice now carries the
`language` of the page it was made on (`submit_guest_order`), which is what the mail is written in.

NeoResto lot 1, the report of the tips by server (product owner, 04.11.2026): its name and the row of a tip that names no server («Tips by Server», «No server») are appended to the
end of `fr.po`; the French is Haiku's. `main.pot` is left as it was, the next run of the template rewrites it. A `.po` cannot carry a comment, so they are recorded here.

The customer display's own password (neoffice-maintenance#2296, audit Q2, 2026-11-11): its twelve strings (the till's « New display password » and its confirmation,
the password shown once, the pairing screen's help, « Wrong password », the refusal of a site with no password yet) are appended to the end of `fr.po`; the French is
Haiku's. `main.pot` is the template regenerated on osiris, with the 45 entries the extractor no longer sees (the fallbacks of the hand-written dictionaries) put back
at its end. A `.po` cannot carry a comment, so they are recorded here.

Installing the till, and a waiter signed in by a code (28.12.2026): 51 strings are appended to the end of `fr.po` and 52 to `main.pot`; the French is Haiku's. The French of
« Runner — {0} » changed from « Coursier » to « Passe », the word of every other screen. A `.po` cannot carry a comment, so they are recorded here.

The ticket that adds up, and a return the database undid (31.12.2026): 2 strings are appended to the end of `fr.po` and `main.pot`; the French is Haiku's.

### Images

`pos_next/public/icons/badges/*.svg` (23) and `pos_next/public/icons/badges/png/*.png` (23) — the
allergen and diet badges (gluten, milk, eggs, fish, crustaceans, molluscs, peanuts, tree nuts,
sesame, soy, celery, mustard, lupin, sulfites, vegan, vegetarian, halal, kosher, organic, local,
homemade, lactose-free, chilli). SVG for the screen, PNG for wkhtmltopdf, which does not render
inline SVG. The SVGs carry an inline `<!-- //// Neoffice -->` header; the PNGs cannot.

| Binary | Why |
|---|---|
| `pos_next/public/icons/badges/png/*.png` | PNG twins of the badge SVGs, for wkhtmltopdf (see above). |
| `POS/public/icon-*.png` | The till's app icons as PNG, resized from the design system's Neoffice icon (`assets/logo/app-icon.png`, `adaptive-icon.png`, `apple-touch-icon.png`): Chrome on Android installs a web app only from PNG icons, and offered a mere shortcut from the SVG ones (the manifest in `vite.config.js`). The two `icon-maskable-*.png` stand on the paper ground since 28.12.2026: see-through, Android painted them black. |
| `pos_next/public/pos/icon-*.png`, `pos_next/public/pos/apple-touch-icon.png` | The same icons in the built folder the site serves (copied by the build; tracked because the CI's artifacts commit did not carry ignored PNGs). |
| `POS/public/apple-touch-icon.png` | The iOS home-screen icon, copied from the design system (`assets/logo/apple-touch-icon.png`): iOS does not take an SVG in a data URL. |

### Committed SPA build — `pos_next/public/pos/**`

**Out of scope for markers, by design.** `POS/` (Vue 3 + Vite) builds into `pos_next/public/pos/`,
and `c06b77e4` (2026-05-07, *"commit built frontend so instances pull, no rebuild on prod"*) made
that output part of the repository so instances pull ready-made assets; `f38e0911` then made
`yarn build` a no-op when the artefacts are already present, because rebuilding on a 4 GB tenant
gets OOM-killed. Everything under that directory — `assets/**`, `index.html`, `offline.html`,
`sw.js`, `workbox-*.js`, `workers/offline.worker.js`, `manifest.webmanifest`, `icon.svg`,
`icon-maskable.svg`, `version.json` — is **generated**: mark the source in `POS/`, never the build.
A marker written there would be erased by the next build and would fight the build bot at every
rebase.

One generated copy lives outside that directory: `yarn build` also copies `sw.js` to
`pos_next/www/pos-sw.js` (upstream's `POS/src/main.js` registers `/pos-sw.js` with scope `/pos`, so
the worker must be served from the root and not from `/assets/...`), and `build-frontend.yml`
commits it with the rest. Same rule: generated, never marked, listed in the table below.

| Artifact | Why |
|---|---|
| `pos_next/public/pos/*` | The committed build of `POS/` (see above): `icon.svg` and `icon-maskable.svg` included. |
| `pos_next/www/pos-sw.js` | Copy of the generated `sw.js`, written by `yarn build`, committed by `build-frontend.yml`. |

### Root and tooling files

| File | Why |
|---|---|
| `package.json` | `build` no longer runs `cd POS && yarn build` unconditionally: it skips when `pos_next/public/pos/assets` already exists, unless `FORCE_REBUILD=1` (`f38e0911`, `c06b77e4`, 2026-05-07). Rebuilding the SPA during `bench build` OOM-kills 4 GB tenants. |
| `POS/package.json` | Adds `qrcode` (guest-ordering QR codes), `react` + `react-dom` and `@neoffice/nora-learn-react` — the Nora Learn React island embedded in a Vue app (`3939a848`, `05053a5b`). Scanning in the shop (04.11.2026) adds `@zxing/browser` 0.1.5 and `@zxing/library` 0.21.3, pinned (0.22 and later ask for Node 24; the build runs Node 20): the barcode reader of a customer's phone where the browser has none of its own (Safari on an iPhone), loaded only by the shop's page (`POS/src/utils/barcodeReader.js`). |
| `POS/manifest.webmanifest` | PWA name *POS Next* → **Neopos** (`771950bd`, 2026-04-02). |
| `.bvisible-annotations.json`, `.bvisible-tracked-files` | State of the first-generation annotation tooling (`4e0d3068`, 2026-05-19, *"chore(fork-annotations): bootstrap tooling for upstream divergence tracking"*), consumed by `scripts/annotate_fork.py` and `scripts/check_annotations.py`. Machine-written, no upstream equivalent. Superseded by the `//// Neoffice` markers and this file. |
| `POS/yarn.lock` | Lockfile for the dependencies above. Regenerated, never hand-edited. |
| `tests/e2e/package.json` | Added file (no upstream equivalent): the manifest of the browser tests of the guest pages (`@playwright/test`, pinned to the version whose browsers are installed on the Macs), neoffice-maintenance#2192 and #2132. A JSON file cannot carry the marker. |

### Toolchain taken from upstream develop `f7c55a30` (2026-10-28)

Kept as a commit of its own, ahead of the merge of `develop`, so that the toolchain change can be
reviewed apart from the conflict resolution. It was built locally on its own; CI sees it together
with the merge. None of it can carry a `////` comment (JSON, lockfile), hence this entry.

- `POS/package.json` is upstream's manifest at `f7c55a30`: `vite` ^6.4.3 (also pinned in
  `resolutions`), `vitest` and `@vitest/coverage-v8` ^4.1.11, `vite-plugin-static-copy` ^2.3.2,
  `@vitejs/plugin-vue` ^5.2.4, `reka-ui` ^2.5.0, version 2.0.0, and a `build` script that also copies
  the generated `sw.js` to `pos_next/www/pos-sw.js` (upstream's `POS/src/main.js` registers `/pos-sw.js`).
- **Kept on top of it, ours**: `qrcode`, `react`, `react-dom` and `@neoffice/nora-learn-react` (a git
  dependency, still locked on the same commit `7f5b233f`), at the ranges we already had.
- `POS/yarn.lock`: upstream commits no lockfile (it ignores `yarn.lock`), so there is nothing to take.
  Ours was updated in place with `yarn install`: every locked version that still satisfies the manifest
  stays, only `vite` (5.4.21 to 6.4.5), `vitest` and `@vitest/coverage-v8` (2.1.9 to 4.1.12),
  `vite-plugin-static-copy` (1.0.6 to 2.3.2) and what they pull in moved. CI keeps `--frozen-lockfile`.
- `.github/workflows/build-frontend.yml`: the artefact commit also stages `pos_next/www/pos-sw.js`
  (marked in place; the file itself is declared in the `Artifact` table above).

### Files removed (NeoResto lot 1, task 9)

A deleted file leaves no line to carry a marker, so the removal is written here. Both files were added with the
restaurant module, and both were dead code.

| Path | Why it went |
|---|---|
| `POS/src/components/restaurant/ItemBadgePanel.vue` | Added by `b6e757dd` (2026-03-26) to give a dish its allergen and diet badges. Imported by no component and rendered nowhere: the badges are edited in the item sheet (`ItemEditPanel.vue`: it reads the badge catalogue through `useBadges.js` and saves a dish's badges itself, with `update_item_badges`). `useBadges.js` lost its two functions for a single dish's badges (`loadItemBadges`, `saveItemBadges`) when their only caller went. |
| `POS/src/components/pos/TableSelector.vue` | Added by `458d81a9` (2026-03-20): a list of the tables with area tabs. `POSSale.vue` imported it (that import is removed, marked in place) but never rendered it: the floor plan (`FloorPlanEditor.vue`) selects the table, and its `table-selected` event is the `handleTableSelected` of `POSSale.vue`. |

`POS/components.d.ts` (generated by `unplugin-vue-components`) lost the two declarations. The source references of
`pos_next/locale/*.po` and `main.pot` still name the two files until the catalogues are next regenerated.

### Files removed (installing the till, 28.12.2026)

| Path | Why it went |
|---|---|
| `POS/src/components/common/InstallAppBadge.vue` (**upstream's**) | Its banner « Install » stood over the header, under 1024 px and in the view of the items only: a waiter on the tables, a kitchen, a computer never saw it. `InstallOffer.vue` and `InstallInvite.vue` offer it on every screen of a restaurant, and `usePWAInstall.js` (upstream's, rewritten and marked) keeps the browser's invitation for them. A later change of upstream to the banner has nothing to land on here: read it for what it says of the invitation. |
| `POS/src/components/restaurant/OpenPhoneDialog.vue`, `OpenTabletDialog.vue` (ours) | Two windows and two menu entries for one thing: `OpenDeviceDialog.vue` opens a tablet's screen or a waiter's phone, from « Open a tablet or a phone ». |

---

## Merged from upstream v2.0.0 (2026-10-04) — what was not taken, and why

The decisions a later merge will meet again. Each one is also marked in the code where it lives.

| Upstream v2.0.0 | Here | Why |
|---|---|---|
| Governorate / district on Customer | hidden (`custom/customer.json`), not in the till | Middle-East address model; ours is the Swiss structured address. |
| Customer creation dialog changes (Selling Settings defaults, governorate, mobile required) | `CustomerFormDialog.vue`, ours; upstream's `CreateCustomerDialog.vue` kept as it comes, unused at runtime | Our form (type toggle, address, edit mode) is a full rewrite; a separate file keeps upstream's later changes conflict-free. |
| Mobile number required when editing a customer | not taken | Legacy customers without a mobile could no longer be saved (fixed here in `8c59b735`); ours requires mobile + e-mail on creation. |
| `nexus_demo` countdown loader in `POS/index.html` | not taken | Upstream's private demo app; it exists on none of our instances. |
| `pypdf>=6.12.0` in `pyproject.toml` | not taken | Nothing in the app imports pypdf; our frappe pins `pypdf~=6.1.3`. |
| Transaction-rule header discount written into `additionalDiscount` (`8e6bc21c`) | ours kept (`ruleHeaderDiscount`, cashier bypass) | Upstream's overwrote a coupon or manual discount the cashier typed, and reported a percentage rule as 0. Its rule attribution was taken. |
| Coupon validation refusing a missing customer (#333) | not taken | Gift cards are bearer cards; named promotional coupons stay refused for someone else. |
| Customer group / territory fallback on "All Customer Groups" / "All Territories" | ours kept | A French site has no such names; ours resolves Selling Settings, then the first leaf, then throws. |
| Default 0 in shift-closing counted amounts (#299) | ours kept (empty field) | A 0 reads as a counted zero and shows a deficit before anything is typed (`c91af424`). |
| Single-database company isolation removal (`63581b59`) | **taken** | Every client instance runs one company (checked on the fleet, 2026-10-04); `validations.py` went with it, the Item link search now uses ERPNext's `item_query` and the theme's permission query conditions. |
| Bank deposits, credit sales / pay on receivable account, one-time offers, min/max discounts, EOD report, product management, shift history, Item Price validity windows | **taken** | Upstream features and fixes we want. |

Fixed while merging: two `"POS Invoice"` keys in `doc_events` (the second would have dropped our
gift-card hooks), `finalizePayment` using variables of `completePayment`'s scope after our split of
the two, and upstream's missing `cint` import in `get_receivable_accounts` (fixed on their `develop`).

## Merged from upstream develop `f7c55a30` (2026-10-28) — what was not taken, and why

Upstream `develop` taken at the frozen commit `f7c55a30`, so that the restaurant work to come starts
from its code. These are the places where we did not follow it, or follow it with a switch left off: a later
merge will meet them again. Each line is also marked in the code where it lives.

| Upstream develop | Here | Why |
|---|---|---|
| Min/Max discounts, `pos_only` and the non-POS rule filter moved out of the core into the optional app `posnext_promotions` (`pos_next/overrides/pricing_rule.py`, `public/js/pricing_rule.js`, `public/js/promotional_scheme.js` and the custom fields deleted) | **taken**: `pos_next/overrides/pricing_rule.py` (the module that carried our margin fix, #1748) is deleted with our test `tests/test_min_max_rule_margin_is_applied_once.py`, and so are the two scripts and `custom/promotional_scheme_price_discount.json`; `custom/pricing_rule.json` and `custom/promotional_scheme.json` are upstream's again. Every hook of the module is unregistered: `validate` on Sales Invoice, Sales Order, Quotation, Delivery Note, Pricing Rule and Promotional Scheme, `on_update` on Promotional Scheme, and the one on our `"POS Invoice"` key; the two `doctype_js` entries upstream left pointing at the deleted scripts are removed. No patch: the Custom Fields `apply_discount_on_price`, `min_or_max_discount_qty_limit`, `pos_only` stay in the databases with their data | 0 Min/Max rule on 12 instances (measured 2026-10-28), 0 `pos_only` rule on the four instances that had the column (2026-10-24); `posnext_promotions` is installed nowhere. |
| `_resolve_leaf_customer_group` / `_resolve_leaf_territory` in `create_customer` | not taken, ours kept in `create_customer` (v3.0.0, 12.12.2026: taken for `update_customer`, which upstream now makes call them) | The group side equals ours; the territory side ignores a group territory set in Selling Settings and still ends on "All Territories". |
| Header discount: rule amount written into `additionalDiscount` through `offerHeaderDiscount`, a whole-cart coupon and an order discount never together | ours kept (`ruleHeaderDiscount`, cashier bypass); `offerHeaderDiscount` stays 0. While a rule applies its amount is the header discount; a coupon, gift card or manual discount stays applied in `additionalDiscount` and is back in force when the rule stops or the cashier bypasses it | Same reason as at v2.0.0: a rule must not overwrite or remove the coupon, gift card or manual discount the cashier entered. The three cases of upstream's `posCartHeaderDiscount.spec.js` that encode its design are skipped and point here; ours are in `posCartRuleDiscount.spec.js`. |
| `cart_lifo` setting (newest line first, off by default) | ours kept: newest first, always | The till and the customer display agree on that order; a default of "off" would have turned every till back to oldest first. |
| Outlined "Pay on Account" button next to "Exact cash" | not taken: our discrete link stays (2584aa58), with upstream's second-click confirmation | Side by side, cashiers put sales on account by mistake. |
| Header bar of a fixed 52 px with a "POS Next" title | ours kept (flush glass bar, logo, no title) | Neoffice header and branding (87f168fe, 771950bd). |
| `padding-bottom` reserved for `POSFooter` on the sale page | not taken | The footer was removed with the BrainWise branding (458d81a9). |
| Coupon or gift card dropped when the customer is cleared ("No customer selected"), without asking the server | not taken: no verdict without a customer; the next customer picked is re-checked, and the server re-validates at submit | Our customer card clears the customer on every "change customer" tap, and a gift card is a bearer card that `validate_coupon` accepts without a customer. Upstream's case in `posCartQuantity.spec.js` is skipped and points here; ours is `posCartCustomerChange.spec.js`. |
| Amounts written with `Intl` in the user's language (`toLocale(frappe.boot.lang)`: a French user saw "1 234,50") | not taken: amounts follow the SITE's number format (System Settings › Number Format, sent by the bootstrap; a Desk boot's `sysdefaults` otherwise; `#'###.##` when neither is there), symbol placement unchanged (`CHF 1'234.50`); negatives are written like the desk, `CHF -5.00` (upstream puts the minus before the symbol, `-CHF 5.00`; its own expectation in `POS/src/utils/__tests__/localeFormat.spec.js` was edited to match, marked); an amount is rounded with the site's method (`roundCurrency`) before it is written, so the till shows what it stores; the till's other amount formatters (receipt `printInvoice.js`, `useFormatters`, terminal and QR dialogs, tips, coupons, gift card, cash in/out, warehouse prices, customer display, takeaway) go through the same helper | Product owner's decision (2026-10-28): the till writes amounts like the desk, never in the user's language nor the device's. The public guest pages (QR ordering, `/order`) still use the guest's device locale. Upstream's `localeFormat.spec.js` case sets a `#,###.##` site; ours is `siteNumberFormat.spec.js`. |
| Customer card: click opens the search over the current customer | ours kept on tap (clears and re-opens the search, no red X, 4a0dd461); upstream's flow is used by its F8 shortcut | One tap to change customer, decided 2026-07-09. |
| POS expenses, new in upstream develop (expense dialog, expenses table on the closing shift, offline expense queue, the `posa_*expense*` Custom Fields on POS Profile, the `Nexus POS Manager` role, which the fork calls `POSNext Manager`, see « Role names ») | **taken, switched off**: `posa_allow_pos_expense = 0` on every POS Profile, set explicitly on our instances at deploy (no patch); every entry point of the till (cart button, sale page, offline preload) tests that field. `POSNext Cashier` gets no Journal Entry right: `install.grant_cashier_permissions()` is as it was, and upstream's rule in `setup/custom_docperm.json` is for `Nexus POS Manager` only | Taken so that the code stays upstream's and the next merge is quiet; not offered to a till until its accounts, its ceiling and its cancel roles are decided. If it is ever switched on, the cashier role's Journal Entry permission is the first thing to decide. |
| Per-line sales persons and commissions, new in upstream develop (`POS Settings.enable_sales_persons`: Disabled / Single / Multiple, the sales person picker, `sales_team` in the invoice payload, commission tables on Sales Person validated by `sales_person_commission.py`) | **taken, switched off**: `enable_sales_persons = "Disabled"` (the field's default, set explicitly on our instances at deploy). While it is "Disabled" the till neither asks for a person nor refuses "Pay on Account" for lack of one (`isSalesPersonValid`) | Same as expenses: the code stays upstream's, the feature is not offered until it is decided how a till should use it. |
| Enter as the "Exact cash" shortcut, the credit sale and the completion of a payment, which do not know that a card or TWINT payment is under way | **upstream's, with our guard on top**: `POS/src/utils/terminalPaymentGuard.js`; `PaymentDialog.vue` refuses the keypad (Enter and digits), `payExactCash`, `confirmCreditSale`, `addCreditAccountPayment`, `completePayment` and `finalizePayment` while a card-present or QR dialog is on screen or a terminal payment is in flight (the terminal's own success path is not blocked); a mapping whose channel has no dialog at the till (the web channels) is refused with a warning instead of opening nothing. Test: `terminalPaymentEnterGuard.spec.js` | Enter pressed during a card or TWINT payment booked the sale as cash (or on account): a payment under way must finish or be cancelled first. |
| "Sales Person" and "Coupon" lines on the receipt, new in upstream's `pos_next_receipt.json` | taken in that file, labels through `_()`; **not added** to `fixtures/print_format.json`, the receipt in force | The coupon line would also print a gift card's code on the customer's copy. |
| Service worker served from the site root: `yarn build` copies `sw.js` to `pos_next/www/pos-sw.js` because `POS/src/main.js` registers `/pos-sw.js` with scope `/pos` | **taken as a CI build artefact**: never edited, never marked, and not in the tree until `build-frontend.yml` commits it (its artefact commit stages `pos_next/www/pos-sw.js` next to `pos_next/public/pos` and `pos_next/www/pos.html`); declared in the `Artifact` table above | Without it the installed web app has no service worker; like the rest of the build it is committed, because rebuilding on an instance gets a 4 GB tenant OOM-killed. |

## Merged from upstream v3.0.0 (2026-12-12) — a full merge: what we kept of ours on top, and why

Upstream `v3.0.0` (`c1d2de05`) is merged whole, with a second parent. It **replaces** the targeted picks of 2026-12-11 (#442, #448,
#449, #450, the cashier rights of #456): their "taken from upstream develop" markers are gone, the code under them is upstream's. It
needs nothing beyond Frappe 15 (its own `pyproject.toml` still says `frappe~=15.0.0`), so no shim for a later Frappe is carried here.
`update_invoice` is now upstream's thin wrapper (it answers the draft's name and totals) and `submit_invoice` pays a draft by its
name; every feature of ours that rode on the old payload was put back on the new contract, marked in the code.

| Upstream v3.0.0 | Here | Why |
|---|---|---|
| #453 checkout refactor: `update_invoice` answers `{name, doctype, docstatus, total, net_total, grand_total, paid_amount, outstanding_amount}`, `submit_invoice` takes the name of a draft (or a whole cart for the offline sync and the returns), `draft_key` slots, `_save_draft` | **taken**; our restaurant, salon, service-family, room-charge, tip, loyalty, write-off, credit and takeaway flows re-applied inside `_save_draft` and `submit_invoice` (each insertion carries its `//// Neoffice` reason); the callers that paid with a payload (`restaurant/settlement.py`, `restaurant/room_settlement.py`) now play the till's two steps | The front sends the name and the payment extras (`invoice` = `{doctype, name, table, covers, note, coupon, takeaway}`, the rest in `data`); the backend reads our extras from both. |
| `invoice_doc.save()` removed before `submit()` and `pos_missing_values_done` (skip of the second `set_missing_values` pass) | the **flag is taken**; the **`save()` before `submit()` is kept** | Our `_require_a_paid_sale`, the room-charge posting and the offers read the saved document. Our adjustments of the lines (offered rows, hand discounts, packages) come after the first pass, which the flag leaves alone. |
| A submitted invoice named again: `DRAFT_NOT_OPEN` (a `ValidationError`) | **ours kept**: the call is answered with the sale as it stands (`duplicate_prevented`), a cancelled one is refused (`Not permitted`) (maintenance#2296) | A till that lost the answer is told what it would have been told, and nothing runs twice. Two upstream tests (`test_slim_checkout.py`) are adapted to say so, marked. |
| The stock check at checkout is ERPNext's alone (`NegativeStockError` at the submit); `_collect_stock_errors`, `_validate_stock_on_invoice`, `_get_available_stock` removed | **ours kept**: the till refuses a sale beyond the available stock before ERPNext does (box `posa_block_sale_beyond_available_qty`, blocking by default; ruling 82 of NeoResto lot 1), and refuses with `NegativeStockError` too; the profile that upstream's tests build switches the box off (`tests/invoice_fixtures.py`, marked) so that their expectations hold | The cashier is told which lines lack stock before paying; test `api/test_invoices_stock.py`. |
| `get_invoice_for_return`, `search_invoices_for_return`, `get_draft_invoices`, `delete_invoice`, `cleanup_old_drafts` removed | **taken (removed)**; their tests are removed or adapted (marked) | The till called none of them (it lists the drafts it leaves, it never purges them). |
| `standardize_pricing_rules`, `_pricing_rule_to_string`, `get_payment_account`, `_set_payment_accounts`, `_validate_*` payment checks, `_apply_pos_item_accounting_dimensions`, `_should_block`, `validate_cart_items` removed | **kept** in `api/invoices.py` (each with a `kept` marker) | Our callers still use them (`guest_ordering.py`, `shop_scan/control.py`, the stock block, `test_pos_sales_team_resolution.py`). |
| POS Coupon usage counted after the submit | **not taken**: a coupon or a gift card is ERPNext's own (`validate_coupon`, `posa_coupon_code`); the POS Coupon doctype does not exist here | Same as at v2.0.0. |
| `_resolve_leaf_customer_group` / `_resolve_leaf_territory` | **taken for `update_customer` only**; `create_customer` keeps ours | Upstream's `update_customer` calls them. |
| Customer e-mail verification, Magento and Friends & Family flows (`CreateCustomerDialog.vue`, `email_verification.py`, `enable_customer_email_verification`) | **taken**, but the till's customer window is our `CustomerFormDialog.vue`, which has no verification panel: the e-mail code is not reachable at our till (it needs a Magento Setting this fleet does not have); `CreateCustomerDialog.vue` is upstream's as it comes and is unused at runtime | Kept because upstream's own specs test it. |
| `print_multiple_sales_persons`, `enable_customer_email_verification` (new settings) | taken in `pos_settings.json`; **set aside** in `till_settings/registry.py` (`NOT_LISTED`) | No screen of ours offers them; the receipt in force prints no sales person. |
| Test-site-only perf collector (`pos_next_collect_perf`) removed from `perf.py` | **taken**; our `TestStepTimer` reads the log line as upstream's test does (marked) | |
| #456 (`78a00f56`): rights of the cashier role | **taken in part**: three cashier rows (Batch select; Selling Settings select/read/export; Serial No select/read) go to `setup/custom_docperm.json`, which `install.grant_cashier_permissions()` grants; POS Governorate and POS District get the cashier's select and read in their JSON. **Not taken**: the Sales Person row (select/read/export: the till reads its sellers by name through `get_sales_persons`, with no right on the doctype, and a test pins that the cashier still cannot list it, neoffice-maintenance#3165; a select right would let her read the commission rates), the Custom DocPerm fixture, `keep_standard_permissions` (before_migrate), the Role Profile fixture, the `POS User` rows, and the `Customer` role row on Territory | A DocPerm fixture is imported at each migrate whatever the hooks filter says (see `hooks.py`); the `Customer` role is the one portal accounts hold, and its Territory export would widen what a portal account reads. |
| #445 offer state reset, `dropOfferDiscountsFromLines`, `forceRefreshOffers` | **taken**; our guard for a line a package pays or an offered row (`isFixedRow`) is added inside `dropOfferDiscountsFromLines` (marked) | The offers never reset a line that is not theirs. |

Files this pick adds or changes that cannot carry a comment:

| File | Why |
|---|---|
| `pos_next/setup/custom_docperm.json` | three `POSNext Cashier` rows added (#456): Batch, Selling Settings, Serial No (not Sales Person, see the #456 row above) |
| `pos_next/pos_next/doctype/pos_governorate/pos_governorate.json` | `POSNext Cashier` select and read (#456); `modified` moved so the doctype sync applies it |
| `pos_next/pos_next/doctype/pos_district/pos_district.json` | the same (#456) |
| `pos_next/pos_next/doctype/pos_settings/pos_settings.json` | upstream's new fields (`print_multiple_sales_persons`, `enable_customer_email_verification`, …) sit after our block; `modified` is `2026-12-12 12:00:00` because upstream did not move it, and an instance already at `2026-12-01` would skip the sync |
| `pos_next/pos_next/print_format/pos_next_receipt/pos_next_receipt.json` | the `html` is merged on the decoded text: our `_()` labels and "Neopos" stay, upstream's multi-sales-person condition is added; `modified` moved for the same reason |

| Contract | Rule | Pattern | Why |
| --- | --- | --- | --- |
| `pos_next/db_errors.py` | present | `def reraise_if_lock_error` | the guard that keeps a deadlock from being swallowed (#449, 12.2026) |
| `pos_next/api/invoices.py` | present | `^\s*reraise_if_lock_error\(` | every handler of the checkout that catches everything lets a lock error through (#449, 12.2026) |
| `pos_next/api/invoices.py` | present | `^\s*invoice_doc\.save\(\)` | the saved document is what our paid-sale check, room posting and offers read: upstream's removal of this save (#449, kept in v3.0.0) is not followed |
| `POS/src/composables/useInvoice.js` | present | `submitRequests\.idFor` | the checkout carries one idempotency key per unchanged cart (#449, 12.2026) |
| `POS/src/composables/useInvoice.js` | present | `SkipIfBusyMutex` | a second tap on Pay while a sale is in flight is dropped, not queued (#449) |
| `pos_next/fixtures/*.json` | absent | `"doctype": "Custom DocPerm"` | the cashier's rights are granted by `install.grant_cashier_permissions()`: a Custom DocPerm fixture is imported at every migrate and freezes a doctype on the author's snapshot (#456) |
| `pos_next/fixtures/*.json` | absent | `"doctype": "Role Profile"` | upstream's cashier Role Profile fixture is not taken (#456) |
| `pos_next/hooks.py` | absent | `keep_standard_permissions` | upstream's before_migrate copy of the standard rules is not taken: our own grant does it for the doctypes it grants (#456) |
| `pos_next/api/partial_payments.py` | present | `get_mode_of_payment_account as get_bank_cash_account` | collecting an unpaid sale does not ask the cashier for a right on the Company and the Mode of Payment that erpnext v15.129.0 added to `get_bank_cash_account` (12.2026) |
| `pos_next/restaurant/takeaway_tax.py` | present | `_get_item_tax_map as item_tax_map` | the VAT map of a returned, takeaway or loaded item does not ask the cashier for a right on the Item Tax Template that erpnext v15.129.0 added to `get_item_tax_map` (12.2026) |
| `pos_next/pos_next/doctype/wallet_transaction/wallet_transaction.py` | present | `^\s*source_gl\["against_voucher"\] = ` | the money of a return put in the wallet closes the credit the return opened: without the invoice in the entry, a till that takes both gives it twice (12.2026) |
| `pos_next/pos_next/doctype/wallet_transaction/wallet_transaction.py` | present | `^\s*converted_points\.take\(` | the points of a sale turned into wallet balance are spent: left in the loyalty register, they pay a second time (#374, 12.2026) |
| `pos_next/overrides/sales_invoice.py` | present | `^\s*def delete_loyalty_point_entry\(` | a return rewrites what its sale earned: without this, ERPNext refuses to take back a sale whose points went to the wallet (#374, 12.2026) |
| `pos_next/overrides/sales_invoice.py` | present | `^\s*self\.refuse_a_payment_beside_the_wallet\(\)` | a wallet is paid out of its own account: out of another one its balance never goes down, and the same money pays for ever (12.2026) |
| `pos_next/hooks.py` | present | `^\s*"before_cancel": "pos_next\.spent_returns\.refuse_out_of_the_wallet",` | a return whose money the customer has spent from the wallet is not cancelled: the wallet went below zero and nothing said so (12.2026) |
| `pos_next/hooks.py` | present | `^\s*"pos_next\.spent_returns\.refuse_out_of_the_wallet",` | the same for a return that refilled the wallet itself, its sale having been paid from it: no transaction to look at (12.2026) |
| `pos_next/hooks.py` | present | `^\s*"pos_next\.spent_returns\.refuse_out_of_the_credit",` | the same for a return whose money was a credit, spent at the till: the customer owed it on a sale already paid (12.2026) |
| `pos_next/hooks.py` | present | `^\s*"pos_next\.spent_returns\.refuse_what_left_the_wallet_meanwhile",` | a sale paid from the wallet while the return that filled it is cancelled: both went through, and the wallet below zero (12.2026) |

## Deviation from upstream `v3.0.0`, measured on 2026-12-12, and the condition to remove each part

Measured with `git diff d05445f50685 origin/version-15`, leaving out the committed build (`pos_next/public/pos/**`), lock files and
translations (`.po`, `.pot`, `.mo`):

| | Files | Lines |
|---|---|---|
| Added by us, no upstream equivalent | 1 463 | +297 013 |
| Upstream-owned files we changed | 234 | +27 851 / −4 520 (+27 617 / −4 286 without whitespace: no file differs by whitespace alone) |
| Upstream files we removed (the BrainWise branding doctype, its monitor task, the footer) | 7 | −1 710 |

The 234 changed files are mostly `POS/src` (109 files, +16 985 / −3 636), `pos_next/pos_next` (doctypes and reports, 48 files, +2 885 / −212),
`pos_next/api` (29 files, +6 229 / −496) and `pos_next/tests` (11 files, +168 / −66). `git grep -c "//// Neoffice"` finds the reason of each hunk.

**What the merge removed on our side because upstream carries it** (the targeted picks of 2026-12-11 are upstream's own code now):
the 47 "taken from upstream develop" markers (`api/invoices.py` 45 → 6, `api/wallet.py` 5 → 0, `wallet_transaction.py` 2 → 0,
`useInvoice.js` 1 → 0); 14 files that carried our pick are byte for byte upstream's (`ItemSelectionDialog.vue`, `perf.py`, `diagnostics.py`,
`db_errors.py`, `submitTimeoutRecovery.js`, `submitRequestId.js`, `retryOnDeadlock.js`, `mutex.js`, `checkoutErrors.js`, four of their specs and
`useInvoiceSubmitGate.spec.js`); the five endpoints upstream deleted (`get_invoice_for_return`, `search_invoices_for_return`, `get_draft_invoices`,
`delete_invoice`, `cleanup_old_drafts`: no live caller left in this repository, nor in our other apps) and their tests. Net effect on the markers: 6 909 → 6 834; 169 fell in 27 files
(the code under them is upstream's), 94 rose in 50 files (our flows put back on the v3 contract).

**The parts we keep, and when each one goes** (defaults of 2026-12-12; the owner of the product may decide otherwise):

| Part kept | Where | Condition to remove it |
|---|---|---|
| `save()` before `submit()` | `api/invoices.py` (contract line above) | the paid-sale check, the room-charge posting and the offers read the draft `update_invoice` already saved, with no second save |
| A submitted invoice named again is answered with the sale (`duplicate_prevented`, #2296) | `api/invoices.py` | upstream answers a second submit with the sale instead of `DRAFT_NOT_OPEN` |
| Stock check before ERPNext (box `posa_block_sale_beyond_available_qty`, on by default) and its test fixture | `api/invoices.py`, `tests/invoice_fixtures.py` | ERPNext's `NegativeStockError` at the submit is accepted alone (kept by default, 2026-12-12) |
| 14 functions upstream removed (`standardize_pricing_rules`, `get_payment_account`, `_set_payment_accounts`, `_validate_*`, `_should_block`, `validate_cart_items`, the stock helpers: about 456 lines) | `api/invoices.py` | `guest_ordering.py`, `shop_scan/control.py`, the stock check and `test_pos_sales_team_resolution.py` no longer call them (`git grep` first) |
| Customer e-mail verification is upstream's code, but unreachable at our till | `CustomerFormDialog.vue` has no panel for it | our customer window gets the panel, or the fleet gets a Magento Setting (upstream's code taken by default, 2026-12-12) |
| New settings `print_multiple_sales_persons`, `enable_customer_email_verification` set aside | `till_settings/registry.py` (`NOT_LISTED`) | a screen of ours offers them |
| #456 taken in part | `setup/custom_docperm.json`, `install.grant_cashier_permissions()` | upstream's cashier rows can be taken without widening what a portal account reads (the Sales Person rows, the `Customer` role on Territory) |
| `isFixedRow` guard inside `dropOfferDiscountsFromLines` | `POS/src/…` | upstream's offer reset leaves a line a package pays, or an offered row, alone |
| Refund beyond its return is refused (v3 turns the single refund row back into the payments, so ERPNext's check no longer sees it) | `overrides/sales_invoice.py`, `calculate_taxes_and_totals` | upstream's `submit_invoice` refuses a refund larger than its return by itself |
| The payments of a history page come with the rows, as before the merge | `api/invoices.py`, `_rows_by_parent` (`ignore_permissions`; the lines still go only through `_readable_invoice_names`) | the roles of the till read Sales Invoice, so upstream's permission-checked read gives the same rows |
| A whole cart keeps its own retry keys (`offline_id`, `client_request_id`) | `api/invoices.py` | upstream's whole-cart path (offline sync) carries its own retry key |
| Tests of upstream adapted to our rules (history, expenses, credit-linked returns, the lock test of the performance suite, the paid-table test) | `pos_next/tests/…`, `pos_next/api/test_*.py` (each hunk marked) | the behaviour each one follows is removed |
| A paid table whose line never went to the kitchen stays occupied until the line is served (12 h at most) | upstream's v3.0.0 behaviour, kept by default on 2026-12-12 (`update_invoice` saves every line as `Pending`, and the payment now reads the draft) | the kitchen status of a line the till never sent is kept empty by `update_invoice`: it changes what the kitchen and pass screens show, so it needs a restaurant journey first |

## Merged from upstream develop `74d22c81` (2026-12-27) — a full merge: what we kept of ours on top, and why

Upstream `develop` at `74d22c81` is merged whole, with a second parent. Two thirds of it is a hardening of the server (a till profile
asked on every endpoint, forged payloads refused) and « Friends & Family », a benefit programme that lives in the satellite app
`posnext_promotions`, which no site of ours installs. The hardening is taken wherever our own rule was not already as strict; the price
layer that serves the programme is not, because it refuses sales our tills take today.

**Our access rule stays the rule**: `cash_entry.require_till_access` (assigned to the till, or allowed to read sales invoices and not kept
from this till by a User Permission) and `TILL_MANAGER_ROLES`. Upstream's guards (`ensure_desk_user`, `ensure_pos_user`,
`ensure_pos_supervisor`, `validate_pos_profile_access`) are in `api/security.py` and answer by that rule.

| Upstream develop `74d22c81` | Here | Why |
|---|---|---|
| Prices, free rows, header discounts and one-time offers decided again by the server at each save (`api/pricing.py`, the F&F stamps, `_enforce_sales_orders_only`, the seals of a paid draft, `_strip_server_managed_fields`) | **not taken**; `api/pricing.py` and its suites are not in the tree | It knows the price list and the pricing rules only: a restaurant card, a happy hour, a takeaway price, a customer's price list, an offered line, a package, a gift card and a shared table would be refused. Our own controls stay (`_require_a_paid_sale`, the offers, `till_rights.py`). |
| `idempotency_key` of a sale, `submitTieIn`, `pendingSubmit` | **not taken**: `offline_id`, `client_request_id` and `duplicate_prevented` (#2296) do it | Two keys for one sale is one too many. |
| Returns: `_set_return_refund`, `return_payable_target`, `_return_refundable_cash`, `_apply_return_rounding`, `_apply_return_header_discount` | **ours kept** (`return_discount.py`, `overrides/sales_invoice.py`); **taken**: the change given is taken off the money rows, what earlier returns refunded by mode (`refunded`), the split of a refund over the modes | Ours also serves the returns made at the desk, the shop and a room. |
| Returns: a return carries its sale's tax rows (`_apply_return_taxes`, Ruling 147) | **taken, written in ours** (`restaurant/takeaway_tax.py`, `_take_the_tax_rows_of_the_sale`) | The till's template changed since the sale (a rate, an account): the return credited another VAT than was charged. Nothing changes when the rows are the same. A charge of a fixed amount is not brought back, upstream brings it. `tests/test_an_exclusive_price_return_credits_its_sale.py`. |
| Returns: a returned free line stays a free line (`_mirror_return_free_rows`) | taken as it is | |
| The return of a sale of a tax-exclusive till with a discount on the whole sale | corrected on the way in `return_discount.py` (the refund was the discount's VAT short); `tests/test_a_return_carries_the_discount_of_its_sale.py`, `tests/test_an_exclusive_till_refunds_a_discounted_sale_whole.py` | A defect of ours, older than the merge: it refunded too little. |
| Closing: « Money taken » counts the payments received during the session for older invoices (PN-146) | **taken** (`summary["collected_total"] += amount`) | The cash line of the same screen already counted them: the two figures of one closing disagreed. No entry is changed, only this figure. |
| Closing: the server takes only the counted amounts from the window | **taken**, written our way (`_take_the_figures_from_the_server`) | The window's document carries what upstream's does not know (count of the notes, withdrawal, tips, drawers in another currency). |
| Closing: a return that gives no money back is skipped whole (`_process_invoice`, the desk form's script) | **ours, since 27.12.2026**: counted in the invoiced figures, in the VAT and in what is owed; the drawers do not move | 47.35 sold on account then returned: the closing said 31.33 of VAT where the books had 30.13, and 47.35 more on account than was owed. Upstream's test `test_credit_return_is_unaffected` asked for the skip: rewritten. |
| A refund shared over the modes of the sale comes to the centime (`splitRefund`) | **taken**, then `utils/refundInCoins.js`: what leaves the drawer is a multiple of the smallest coin, the centimes go back by the other mode | Half cash, half card, 54.05 was proposed as 27.02 in cash. The last return still gives back exactly what is left of each mode. |
| Report « Sales vs Shifts »: its charts ask « read » on POS Closing Shift | asked as the report itself: « report » on Sales Invoice (`_ensure_report_chart_access`) | A site that customized the rights of the shifts let a sales manager read the report's table and refused its charts. |
| Reports « Payments and Cash Control » and « Offline Sync and System Health »: `filters = filters or {}` | the caller's own dict is kept, empty as it may be | Upstream replaces an empty dict by another one: what `user_permission_scope` writes for the query was lost, and an account kept to a till could not open them without a filter. |
| Closing: the drafts still open are listed | **taken**; the tables' and takeaway orders are left out (`_kept_draft_exclusions`) | They are the room's, not a cashier's oversight. |
| Customers read at the server (search, 50 kept in the browser), `get_customers` with a limit | the **endpoint** and its indexes are taken; the till still reads its customers whole | The offline till, the room and the salon read that list. `limit = 0` is every customer. |
| `customer_groups` of a POS Profile limits the customers of a till | **not taken** | The table is filled on our sites and has never limited the list: customers would disappear from the tills. |
| Coupons: `POS Coupon` counted per customer, `coupon_code` of the sale limited to one Link | **not taken**: a coupon and a gift card are ERPNext's own (`posa_coupon_code`); the `POS Coupon` doctype has no row here | Same as at v2.0.0. |
| One-time offers: `check_one_time_offers` hooked on Sales Invoice | **not hooked**: the check is made where our submit gives the offer | The hook refuses a desk invoice and an offline sale already paid. The guard against a whole-ticket offer given twice is taken. |
| Limit of a hand discount on a line: the window of the line (`manualDiscountError`) and the words of the server's refusal (`_manual_discount_problem`) | **taken since 27.12.2026** (product owner). The server's check is `pos_next/line_discount_limit.py`, called by `_save_draft`; `utils/lineBeyondTheLimit.js` asks the cart before the payment | Upstream measures it inside the price layer we did not take. A line that names what gave its discount (offer, coupon, package, « Offered »), a return, and a line its stored order already had at that discount are left alone; a sale paid without the network is booked and said in the Error Log (« Unexplained discount »). |
| The refusal of 100 % on a line whatever the limit (« Item discount must be less than 100% ») | **not taken** | Our tills take 100 % where no limit is set; a limit refuses it. |
| A percentage typed on the whole sale (`invoiceDiscountBase`) counts on the subtotal less the line discounts | **taken as it is since 28.12.2026** (product owner) | On an article of 100.00 already 20 % off, « 10 % » takes 8.00 off, no longer 10.00: 72.00 to pay, as an invoice of the desk and a percentage coupon already count it. An amount typed is held to the limit of the till on the same total. The shops are told before they receive it. |
| The price list of the till leaves out the Item Price rows of ONE customer, supplier or batch (`_item_price_general_conditions`) | **taken** | The latest of these rows was shown to everybody, a wrong price; ERPNext's own `get_item_price` leaves them out. None on our reference site (0 of 61,660 selling prices, 27.12.2026). |
| Without the network, offers older than `offline_offer_validity_hours` (POS Settings, 24) give nothing any more, and the offers window says why | **taken** | An offer ended on the server went on being given by a till that could not ask. A till with a network reads its offers again each hour, so it never comes to this. |
| `enable_pos_returns` (patch: opens returns on every POS Profile) | **not in `patches.txt`** | It would open returns on tills where a manager closed them. |
| `preserve_standard_permissions`, fixtures `Custom DocPerm` and `Role Profile` | **not taken** | Our rights are granted by `install.grant_cashier_permissions()`; a fixture freezes a doctype on its author's snapshot (#456). |
| `api/branding.py`, doctype `BrainWise Branding` | **stay removed** | Removed at v2.0.0. |
| Wallet (`api/wallet.py`, `wallet_transaction.py`) | **ours kept**, with upstream's right to read the customer | Ours closes the credit a return opened and refuses a payment beside the wallet; the wallet stays off by default. |
| OTP providers (`integrations/otp*.py`), e-mail verification, `Default Phone Country`, first and last name asked apart | **taken**; the till's window is our `CustomerFormDialog.vue`, which has no verification panel. The new settings are set aside in `till_settings/registry.py` | No screen of ours offers them. |
| `integrations/contract_gate.py` in `before_migrate` | **taken** | It says a satellite app does not match; it does nothing where none is installed. |
| `Sales Invoice Reference` (child table of the closing) | **one table for two apps**: ours, with the two fields ERPNext 16's own table of that name carries (`is_return`, `return_against`) | ERPNext 16 ships a doctype of the same name; the last app migrated writes it. Both read the same columns now. `tests/test_the_table_of_a_closings_sales_serves_erpnext_too.py`. |
| Playwright suite (`POS/e2e`) | the files are kept as they come, **not run**; `POS/package.json` has no `@playwright/test` | Our screens are tried by the e2e of the fleet's own tools. |
| `.github/workflows/ci.yml`, `linter.yml` | upstream's, **switched off** in this repository; ours are `tests.yml`, `tests-16.yml`, `frontend-tests.yml`, `fork-markers.yml` | They install satellite apps this fork does not have. |
| `pos_next/pos_next/custom/sales_invoice.json` ships a `coupon_code` field of the author's site | not taken (the file is JSON, no marker can sit in it) | Frappe 16 has the field of ERPNext, and `install.py` makes it on Frappe 15 only; shipped here it would freeze ERPNext's own (contract below) |

Upstream files not in the tree (their code is not taken): `pos_next/api/pricing.py` and its suites (`test_pricing_security.py`, `test_ff_capped_unit_rate.py`,
`test_header_discount.py`, `test_free_rows.py`, `test_offline_ended_offer.py`, `test_submit_idempotency.py`, `test_discount_enforcement.py`,
`test_manual_discount_rounding.py`, `test_mixed_gwp.py`, `test_fnf_submit_evidence.py`, `test_payment_open_recheck.py`, `test_one_time_offer.py`,
`test_sales_orders_only.py`, `test_coupon_stacking.py`, `test_coupon_usage.py`, `test_invoices_security.py`, `tests/test_coupon_header_discount.py`,
`tests/test_cashier_permissions.py`), `patches/v2_5_0/enable_pos_returns.py`, and 16 specs of `POS/src` that try the same layer.

Upstream files present and **not wired** in our till (kept as they come, so that the next merge is quiet): `POS/src/utils/offline/openCart.js`,
`composables/usePaymentOpenCheck.js`,
`components/sale/CreateCustomerDialog.vue` and its helpers, `components/sale/CustomerIdentityStrip.vue`.

Removed from our side because upstream carries it now: our marker on a return's money at the closing (upstream counts what was refunded, Ruling 147),
`require_shift_payload_access` (its `_ensure_opening_shift_access` calls our rule), our copies of the credit, expense and offer guards it took over.

| Contract | Rule | Pattern | Why |
| --- | --- | --- | --- |
| `pos_next/hooks.py` | absent | `^\s*"pos_next\..*check_one_time_offers` | hooked on Sales Invoice it refuses a desk invoice and an offline sale already paid (develop 74d22c81, 12.2026) |
| `pos_next/patches.txt` | absent | `^pos_next\..*enable_pos_returns` | it would open returns on every POS Profile, also where a manager closed them (develop 74d22c81, 12.2026) |
| `pos_next/api/*.py` | absent | `^from pos_next\.api\.pricing import` | the price layer of Friends & Family refuses restaurant cards, happy hours, packages and offered lines (develop 74d22c81, 12.2026) |
| `pos_next/pos_next/custom/*.json` | absent | `"Sales Invoice-coupon_code"` | ERPNext's own field, frozen on the author's site (develop 74d22c81, 12.2026) |
| `pos_next/api/customers.py` | absent | `POS Customer Group` | the table is filled on our sites and has never limited the list of a till (develop 74d22c81, 12.2026) |
| `pos_next/pos_next/doctype/sales_invoice_reference/sales_invoice_reference.json` | present | `"fieldname": "is_return"` | ERPNext 16 reads this column in the table of the same name (12.2026) |
| `pos_next/pos_next/doctype/sales_invoice_reference/sales_invoice_reference.json` | present | `"fieldname": "return_against"` | the same (12.2026) |
| `pos_next/pos_next/doctype/pos_closing_shift/pos_closing_shift.py` | absent | `^\s*if is_return and not invoice\.payments:` | a return that gives no money back is counted at the closing, or its VAT is not the books' (27.12.2026) |
| `POS/src/components/sale/ReturnInvoiceDialog.vue` | present | `refundInCoins\(splitRefund\(` | the drawer has no coin under 5 centimes (27.12.2026) |
| `pos_next/pos_next/doctype/pos_closing_shift/pos_closing_shift.py` | present | `^\s*_take_the_figures_from_the_server\(closing_shift_doc\)` | the expected amounts of a closing come from the books, never from the window (develop 74d22c81, 12.2026) |
| `pos_next/api/invoices.py` | present | `line_discount_limit\.hold\(` | the limit of the till holds the discount typed on a line (product owner, 27.12.2026) |
| `POS/src/stores/posCart.js` | present | `updates\.discount_source === "manual_discount"` | the cart tells the server that the cashier typed the discount (upstream drops it): without it the server keeps what it should refuse (27.12.2026) |
| `POS/src/components/sale/EditItemDialog.vue` | present | `manualDiscountError\(\{` | the window of the line refuses it first (27.12.2026) |
| `POS/src/composables/useInvoice.js` | present | `discount_source: item\.discount_source` | the server knows by it which discount was typed (27.12.2026) |
| `POS/src/composables/useInvoice.js` | present | `^\s*holdAtTheAnnouncedPrice\(item\)` | the price announced at booking is the most the customer pays, whatever today's offers leave (product owner, 28.12.2026) |
| `pos_next/api/invoices.py` | present | `at_most\(sent, max\(` | an offer on the whole sale is counted on that price, not on the dearer one (28.12.2026) |
| `pos_next/hooks.py` | present | `^\s*"POS Settings": "pos_next\.pos_next\.doctype\.pos_settings` | upstream assigns `has_permission` a second time, which drops our three rules: one dict holds them all (12.2026) |

Files this merge adds or changes that cannot carry a comment:

| File | Why |
|---|---|
| `pos_next/pos_next/doctype/sales_invoice_reference/sales_invoice_reference.json` | `is_return` and `return_against` added at the end (see the row above) |
| `pos_next/pos_next/doctype/pos_settings/pos_settings.json` | upstream's new fields (verification, phone country, offline offers, coupon over its limit) after our block; `modified` moved so that the sync applies them |
| `pos_next/pos_next/custom/customer.json` | upstream's three verification fields added to ours |
| `POS/package.json` | ours: upstream's `@playwright/test` and its `e2e` script are not taken |

**The parts we keep from this merge, and when each one goes:**

| Part kept | Where | Condition to remove it |
|---|---|---|
| The tests of upstream adapted to our two-step checkout and our access rule | `pos_next/api/test_*.py` (each hunk marked) | the behaviour each one follows is removed |
| `require_till_access` behind upstream's guards | `api/security.py` | upstream's own rule reads the User Permissions and the companies of an account |
| `is_return`, `return_against` in our `Sales Invoice Reference` | the JSON above | the closing's table takes a name of its own |

## Merged from upstream develop `bd837996` (2026-12-29) — a full merge of six commits, three changes

| Upstream develop `bd837996` | Here | Why |
|---|---|---|
| `_read_committed` is back, on a connection of the driver in use (`049f4bc7`), with `tests/test_read_committed.py` | **taken as it is**: ours, written on 12.12.2026 for the same reason (Frappe 16 speaks to MariaDB with another driver), is gone | The same connection, by `frappe.db.get_connection()`. `cash_entry.py` and `coupon_uses.py` call it too. |
| The nightly task of the expired promotions reads no column that does not exist (`93b05472`) | **taken as it is**: ours of 2026-06-08 is gone, the file is upstream's again | |
| « Process Return » takes a quantity with decimals (`8c25acea`) | **ours kept**: the window is ours since 28.12.2026 (`ReturnInvoiceDialog.vue`, `RefundLine.vue`) and takes them already, a unit that cannot be cut excepted; the commit that follows opens the quantity on a piece of less than one too | Upstream puts one back where nothing, or zero, is typed; ours puts the line out. Its rounding to six decimals comes after the hold to what is left, and 0.2 is then more than the 0.19999999999999998 that remains. |

Nothing new is kept from this merge. The commit that follows it corrects the comparison of what is left (`QUANTITY_PRECISION`, `api/invoices.py`), which upstream has too:
it goes when upstream rounds what is left of a line before it compares.

## Role names — the till manager is `POSNext Manager`, not upstream's `Nexus POS Manager` (09.11.2026)

Product owner: « c'est quoi ce rôle Nexus ? […] je veux pas de rôle comme ça ». Upstream writes the name in dozens of permission rows (JSON, which cannot carry a marker), in role lists in Python and Vue, in its fixtures and in the translation catalogue. The fork's role is `POSNext Manager`, the twin of `POSNext Cashier` (shown « Responsable POSNext » beside « Caissier POSNext »).

- `scripts/rename_the_till_manager_role.py` rewrites the name in every tracked file (`--check` only reports). **Run it after every merge of upstream**, then read `git diff --stat`: only permission rows, role lists and the strings that name the role should move. The history (`CHANGELOG.md`), this manifest, the script, the patch and its suite keep the old name on purpose.
- `pos_next/patches/rename_the_till_manager_role.py` (`[pre_model_sync]`) renames the role and everything that points at it (accounts, DocPerm, Custom DocPerm, workspaces, pages, reports) on the sites that exist, before the doctype sync writes the permission rows of the new name. Suite: `pos_next/tests/test_the_till_manager_role_is_renamed.py`.
- The `neoffice-theme` (`access_model.py`: the Manager level of Point de vente, the complements; `api.py`: the role groups of a user form) and the `frappe` fork (`frappe/tests/roles.py`: the till manager persona) name the same role and moved with it.

| Contract | Rule | Pattern | Why |
| --- | --- | --- | --- |
| `pos_next/*.json` | absent | `Nexus POS Manager` | upstream's role name is back in a permission row or a fixture: run scripts/rename_the_till_manager_role.py (product owner, 09.11.2026) |
| `pos_next/hooks.py` | absent | `Nexus POS Manager` | the Role fixture filter names the fork's role |
| `pos_next/api/cash_entry.py` | absent | `Nexus POS Manager` | `TILL_MANAGER_ROLES`, the one list of the till managers |
| `pos_next/api/bootstrap.py` | absent | `Nexus POS Manager` | `can_switch_to_desk` reads the fork's role |
| `pos_next/api/expenses.py` | absent | `Nexus POS Manager` | the Journal Entry list limit reads the fork's role |
| `pos_next/restaurant/permissions.py` | absent | `Nexus POS Manager` | `TILL_MANAGER_ROLE` |
| `pos_next/locale/fr.po` | absent | `Nexus POS Manager` | the catalogue names the role the code names |

Permission rows and fixtures that name the role and that no other section of this manifest lists (the paths are written here so that the marker check, which cannot read a JSON file, finds them):

| File | Why |
|---|---|
| `pos_next/fixtures/role.json` | the role of a permission row (or the fixture of the role itself): `POSNext Manager` |
| `pos_next/pos_next/doctype/bank_deposits/bank_deposits.json` | the role of a permission row (or the fixture of the role itself): `POSNext Manager` |
| `pos_next/pos_next/doctype/one_time_customer_offer_usage/one_time_customer_offer_usage.json` | the role of a permission row (or the fixture of the role itself): `POSNext Manager` |
| `pos_next/pos_next/doctype/pos_offer/pos_offer.json` | the role of a permission row (or the fixture of the role itself): `POSNext Manager` |
| `pos_next/pos_next/doctype/pos_opening_shift/pos_opening_shift.json` | the role of a permission row (or the fixture of the role itself): `POSNext Manager` |
| `pos_next/pos_next/doctype/referral_code/referral_code.json` | the role of a permission row (or the fixture of the role itself): `POSNext Manager` |
| `pos_next/pos_next/report/cashier_performance_report/cashier_performance_report.json` | the role of a permission row (or the fixture of the role itself): `POSNext Manager` |
| `pos_next/pos_next/report/inventory_impact_and_fast_movers_report/inventory_impact_and_fast_movers_report.json` | the role of a permission row (or the fixture of the role itself): `POSNext Manager` |
| `pos_next/pos_next/report/offline_sync_and_system_health_report/offline_sync_and_system_health_report.json` | the role of a permission row (or the fixture of the role itself): `POSNext Manager` |
| `pos_next/pos_next/report/payments_and_cash_control_report/payments_and_cash_control_report.json` | the role of a permission row (or the fixture of the role itself): `POSNext Manager` |
| `pos_next/pos_next/report/pos_expense_report/pos_expense_report.json` | the role of a permission row (or the fixture of the role itself): `POSNext Manager` |
| `pos_next/pos_next/report/sales_vs_shifts_report/sales_vs_shifts_report.json` | the role of a permission row (or the fixture of the role itself): `POSNext Manager` |
| `pos_next/pos_next/workspace/posnext/posnext.json` | the role of a permission row (or the fixture of the role itself): `POSNext Manager` |
| `pos_next/pos_next_auth_gate/doctype/pos_authorization_log/pos_authorization_log.json` | the role of a permission row (or the fixture of the role itself): `POSNext Manager` |
| `pos_next/setup/custom_docperm.json` | the role of a permission row (or the fixture of the role itself): `POSNext Manager`. One row added, no upstream equivalent: `POSNext Manager` reads Item, as the cashier does (neoffice-maintenance#3283: the purchases page of a restaurant opens to him and reads the articles) |

## Path index (every non-commentable file that diverges)

The checker matches on the literal path, so each one is named here. Grouped by reason; the
detail is in the sections above.

### New DocType JSON — no upstream equivalent, every field is ours

| Path | Fields |
|---|---|
| `pos_next/pos_next/doctype/guest_order_token/guest_order_token.json` | 12: `token`, `status`, `mode`, `column_break_1`, `table`, `pos_profile`, `pos_opening`, `section_break_2`, `created_by_user`, `expires_at`, `invoice`, `customer` (the customer a guest signed in as on the QR page); `mode` also takes `shop` (a phone scanning in a shop, 04.11.2026), with `cart_code` and `cart_status` (the code the phone shows for its cart, by which the till takes it over, and where the cart stands), and `pos_opening_shift` (10.11.2026, maintenance#2473: the till's POS Opening Shift a shop session is bound to and dies with; `pos_opening` links ERPNext's POS Opening Entry, which this till never opens) |
| `pos_next/pos_next/doctype/item_badge/item_badge.json` | 2: `menu_badge`, `badge_type` |
| `pos_next/pos_next/doctype/menu_badge/menu_badge.json` | 8: `badge_name`, `badge_type`, `column_break_1`, `icon`, `color`, `section_break_2`, `is_active`, `description` |
| `pos_next/pos_next/doctype/menu_design_template/menu_design_template.json` | 28: `template_name`, `style_theme`, `column_break_fonts`, `font_header`, `font_body`, `section_break_layout`, `columns`, `paper_format`, `column_break_layout2`, `custom_width_mm`, `custom_height_mm`, `price_alignment`, `section_break_display`, `show_descriptions` … |
| `pos_next/pos_next/doctype/restaurant_dish_ingredient/restaurant_dish_ingredient.json` | 3: `item`, `qty_per_portion` (optional), `unit_text` (child table of an Item: what a dish needs; adding the dish puts its ingredients on the shopping list; no stock, no bill of materials) |
| `pos_next/pos_next/doctype/restaurant_shopping_list/restaurant_shopping_list.json` | 11: `list_date`, `status`, `company`, `cost_center`, `section_lines`, `lines`, `section_totals`, `estimated_total`, `priced_lines`, `counted_lines`, `note` (NeoResto purchases, lot B: the owner's shopping list, one per restaurant; rules in `pos_next/restaurant/shopping.py`) |
| `pos_next/pos_next/doctype/restaurant_shopping_list_line/restaurant_shopping_list_line.json` | 14: `item`, `free_text`, `item_name`, `qty`, `uom`, `unit_text`, `supplier`, `line_state`, `estimated_rate`, `taken_qty`, `paid_rate`, `origin`, `purchase_order`, `purchase_invoice` (child table: an article in a packaging at a supplier, or a free line) |
| `pos_next/pos_next/doctype/pos_cash_entry_template/pos_cash_entry_template.json` | 1: `journal_entry_template` |
| `pos_next/pos_next/doctype/pos_payment_driver_mapping/pos_payment_driver_mapping.json` | 10: `pos_profile`, `mode_of_payment`, `enabled`, `column_break_1`, `provider`, `channel`, `default_device`, `section_break_options`, `auto_attach_device`, `options_json` |
| `pos_next/pos_next/doctype/pos_profile_payment_device/pos_profile_payment_device.json` | 3: `mode_of_payment`, `payment_device`, `is_default` |
| `pos_next/pos_next/doctype/preparation_station/preparation_station.json` | 25: `section_break_main`, `restaurant`, `station_name`, `station_type`, `column_break_1`, `color`, `is_active`, `workflow`, `use_runner`, `paper_only`, `screen_opening`, `chip_blinks`, `ticket_text_size`, `print_at_send`, `section_break_floor_plan`, `show_on_floor_plan`, `area`, `column_break_fp`, `pos_x`, `pos_y` … |
| `pos_next/pos_next/doctype/preparation_station_item/preparation_station_item.json` | 5: `item`, `item_name`, `prep_time`, `priority`, `workflow` |
| `pos_next/pos_next/doctype/preparation_station_item_group/preparation_station_item_group.json` | 3: `item_group`, `prep_time`, `priority` |
| `pos_next/pos_next/doctype/service_flow/service_flow.json` | the named flows of a restaurant (22.12.2026): `restaurant`, `flow_name`, `is_default`, `is_active`, `order_type`, `tills`, `areas`, `stations`, `default_station` |
| `pos_next/pos_next/doctype/service_flow_till/service_flow_till.json` | 1: `pos_profile` (child table of `service_flow`: the tills whose orders take the flow) |
| `pos_next/pos_next/doctype/service_flow_area/service_flow_area.json` | 1: `area` (child table of `service_flow`: the rooms whose tables take the flow) |
| `pos_next/pos_next/doctype/service_flow_station/service_flow_station.json` | 3: `station`, `ready`, `via` (child table of `service_flow`: who prepares, and how a dish is told ready there) |
| `pos_next/pos_next/doctype/preparation_workflow/preparation_workflow.json` | 6: `workflow_name`, `is_default`, `section_steps`, `steps`, `section_items`, `applicable_items` |
| `pos_next/pos_next/doctype/preparation_workflow_item/preparation_workflow_item.json` | 2: `item`, `item_name` |
| `pos_next/pos_next/doctype/preparation_workflow_step/preparation_workflow_step.json` | 3: `step_name`, `color`, `allow_edit` |
| `pos_next/pos_next/doctype/product_option/product_option.json` | 4: `option_name`, `price_adjustment`, `quantity_value`, `is_default` |
| `pos_next/pos_next/doctype/product_option_group/product_option_group.json` | 10: `group_name`, `selection_type`, `required`, `max_selections`, `section_break_options`, `options`, `section_break_item_groups`, `applicable_item_groups`, `section_break_items`, `applicable_items` |
| `pos_next/pos_next/doctype/product_option_group_item/product_option_group_item.json` | 2: `item`, `item_name` |
| `pos_next/pos_next/doctype/product_option_group_item_group/product_option_group_item_group.json` | 1: `item_group` |
| `pos_next/pos_next/doctype/restaurant/restaurant.json` | 45: `restaurant_name`, `company`, `enabled`, `column_break_identity`, `logo`, `address`, `section_taxes`, `takeaway_tax_category`, `section_runner`, `enable_runner`, `section_hours`, `opening_hours`, `section_tips`, `enable_tips` … |
| `pos_next/pos_next/doctype/restaurant_area/restaurant_area.json` | 8: `restaurant`, `area_name`, `short_code`, `description`, `sort_order`, `floor_plan_section`, `floor_plan_walls`, `floor_plan_bg` |
| `pos_next/pos_next/doctype/restaurant_card/restaurant_card.json` | 15: `section_break_details`, `restaurant`, `card_name`, `description`, `column_break_2`, `image`, `is_active`, `is_permanent`, `is_guest_menu`, `section_break_dates`, `available_from`, `column_break_3`, `available_to`, `section_break_items`, `items` |
| `pos_next/pos_next/doctype/restaurant_card_item/restaurant_card_item.json` | 9: `item_type`, `label`, `is_subcategory`, `color`, `item`, `menu`, `price`, `sort_order`, `disabled` |
| `pos_next/pos_next/doctype/restaurant_device/restaurant_device.json` | 12: `device_name`, `restaurant`, `screen`, `station`, `device_key`, `column_break_account`, `user`, `paired_by`, `paired_at`, `last_seen`, `disconnected`, `disconnected_at` |
| `pos_next/pos_next/doctype/restaurant_device_pairing/restaurant_device_pairing.json` | 10: `token_hash`, `restaurant`, `screen`, `station`, `staff_user`, `device_name`, `column_break_use`, `expires_at`, `used_at`, `device` |
| `pos_next/pos_next/doctype/restaurant_menu/restaurant_menu.json` | 10: `restaurant`, `menu_name`, `price`, `description`, `image`, `is_active`, `available_from`, `available_to`, `section_break_courses`, `courses` |
| `pos_next/pos_next/doctype/restaurant_menu_course/restaurant_menu_course.json` | 4: `course_name`, `item`, `item_name`, `sort_order` |
| `pos_next/pos_next/doctype/restaurant_opening_hours/restaurant_opening_hours.json` | 5: `day_of_week`, `from_time`, `to_time`, `label`, `restaurant_card` |
| `pos_next/pos_next/doctype/restaurant_reservation/restaurant_reservation.json` | 25: `section_reservation`, `restaurant`, `status`, `channel`, `column_break_1`, `reservation_date`, `reservation_time`, `duration`, `end_time`, `section_guest`, `no_of_guests`, `guest_name`, `column_break_2`, `phone`, `email` … |
| `pos_next/pos_next/doctype/restaurant_reservation_table/restaurant_reservation_table.json` | 4: `restaurant_table`, `table_name`, `area`, `capacity` |
| `pos_next/pos_next/doctype/restaurant_service_closing/restaurant_service_closing.json` | 15: `service_day`, `closed_at`, `closed_by`, `column_break_one`, `restaurant`, `pos_profile`, `section_done`, `orders_settled`, `settled_total`, `empty_orders_removed`, `column_break_two`, `tables_freed`, `dishes_delivered`, `section_details`, `details` |
| `pos_next/pos_next/doctype/restaurant_settlement/restaurant_settlement.json` | 21: `order`, `table_label`, `issue`, `column_break_one`, `total`, `consumed`, `reason`, `complaint_filed`, `section_who`, `waiter`, `settled_by`, `approved_by`, `column_break_two`, `restaurant`, `pos_profile`, `service_day`, `settled_at`, `section_result`, `invoice`, `customer`, `lines` |
| `pos_next/pos_next/doctype/restaurant_settings/restaurant_settings.json` | 31: `section_runner`, `enable_runner`, `section_hours`, `opening_hours`, `section_tips`, `enable_tips`, `auto_detect_tip`, `column_break_tips`, `tip_item`, `tip_account`, `section_qr_ordering`, `enable_qr_ordering`, `guest_menu`, `qr_order_validation` … |
| `pos_next/pos_next/doctype/restaurant_table/restaurant_table.json` | 10: `table_name`, `area`, `restaurant`, `capacity`, `status`, `pos_x`, `pos_y`, `width`, `height`, `shape` |
| `pos_next/pos_next/doctype/restaurant_takeaway_day/restaurant_takeaway_day.json` | 1: `day_of_week` (a day the web takeaway of a restaurant takes orders on when it keeps fixed hours, the rows of `Restaurant.takeaway_days`; none: every day; neoffice-maintenance#2484, 10.11.2026) |
| `pos_next/pos_next/doctype/restaurant_ticket_counter/restaurant_ticket_counter.json` | 4: `counter_key`, `restaurant`, `business_day`, `last_number` |
| `pos_next/pos_next/doctype/restaurant_tip/restaurant_tip.json` | 17: `restaurant`, `tip_date`, `sales_invoice`, `restaurant_table`, `column_break_1`, `server`, `sales_person`, `employee`, `common_pot`, `pos_profile`, `amount`, `payment_method`, `section_distribution`, `status`, `column_break_2`, `distributed_to`, `distribution_date`. Tips at a shop till (NeoCoiffeur study, 09.11.2026) added `sales_person`, `employee` (the person the tip is for, from the sale's sales team), `common_pot` (a tip that is nobody's) and `pos_profile` (the shop till that took it, a tip that names its till belongs to no restaurant). On 10.11.2026 `employee` and `distributed_to` were given `ignore_user_permissions` (the Employee user permission every user holds on his own employee hid his colleagues' tips: who sees the tips is the till's setting, `pos_next.till_tips`), and `RestaurantTip.validate` empties `distributed_to` and `distribution_date` of a tip that is not Distributed (Frappe filled them with the cashier's employee); the patch `tips.a_tip_not_handed_out_names_nobody_it_was_handed_to` clears the rows written before |
| `pos_next/pos_next/doctype/restaurant_menu_reading/restaurant_menu_reading.json` | 4: `restaurant`, `reading_date`, `people`, `readings` (the readings of a restaurant's public menu, one row per day, 26.12.2026) |
| `pos_next/pos_next/doctype/restaurant_portion/restaurant_portion.json` | 4: `item`, `counted`, `service_date`, `made` (the portions the kitchen made of a product, NeoResto lot 1) |

### Already detailed above

| Path |
|---|
| `.bvisible-annotations.json` |
| `POS/manifest.webmanifest` |
| `POS/package.json` |
| `package.json` |
| `pos_next/fixtures/custom_field.json` |
| `pos_next/fixtures/menu_badge.json` |
| `pos_next/fixtures/menu_design_template.json` |
| `pos_next/fixtures/print_format.json` |
| `pos_next/tests/fixtures/till_invoice_parity.json` |
| `pos_next/tests/room_code_cases.json` |
| `pos_next/tests/kitchen_status_cases.json` |
| `pos_next/tests/service_family_cases.json` |
| `pos_next/tests/spelling_cases.json` |
| `pos_next/pos_next/custom/customer.json` |
| `pos_next/pos_next/custom/pos_profile.json` |
| `pos_next/pos_next/custom/sales_invoice_item.json` |
| `pos_next/pos_next/print_format/pos_next_eod_report/pos_next_eod_report.json` |
| `pos_next/pos_next/doctype/pos_closing_shift/pos_closing_shift.json` |
| `pos_next/pos_next/doctype/pos_coupon/pos_coupon.json` |
| `pos_next/pos_next/doctype/pos_settings/pos_settings.json` |
| `pos_next/pos_next/print_format/pos_next_receipt/pos_next_receipt.json` |
| `pos_next/pos_next/report/neopos_register/neopos_register.json` |
| `pos_next/public/pos/manifest.webmanifest` |
| `tests/e2e/package.json` |

### Generated / binary, listed for completeness

| Path |
|---|
| `pos_next/locale/main.pot` |
| `pos_next/locale/fr.po` |
| `pos_next/locale/fr.mo` |
| `pos_next/locale/ar.po` |
| `pos_next/locale/pt_br.po` |
| `pos_next/public/icons/badges/png/` |
| `pos_next/public/pos/` |
| `POS/yarn.lock` |

### English msgids instead of French source strings (2026-10-04)

House rule: the source text of a translatable string is English; the French lives in the
catalogue and the French screen is unchanged. JSON and `.po` files cannot carry a comment, so
those edits are recorded here (the code edits are marked in place with `//// Neoffice`).

- `pos_next/locale/fr.po` — the entry `articles` is dropped: the code asks for `items` now, which already existed with the same French. The Vue component is marked in place.
- Left as it is on purpose: `GuestCheckout.vue` keeps `__('TVA')`: the QR self-ordering page is used by a guest and the translation endpoint of the POS is not open to guests, so an English msgid would show `VAT` to a French guest.

## Auto-marked (fork-markers workflow)

- `pos_next/pos_next/page/neoresto_purchases/neoresto_purchases.json` — new Page, no upstream equivalent (title "Purchases", roles Restaurant Manager / POSNext Manager / Item Manager / Admin / System Manager; POSNext Manager since neoffice-maintenance#3283) — the Achats page, NeoResto purchases lot A (439df202 "feat(neoresto-purchases): the supplies a restaurant buys are written in the ERP's own fiches, and the Achats page reads them")
- `pos_next/pos_next/page/neoresto_shopping/neoresto_shopping.json` — new Page, no upstream equivalent (title "Shopping list", same five roles) — the shopping list page, NeoResto purchases lot B (b8a324b7 "feat(neoresto-purchases): the shopping list of a restaurant, grouped by supplier, with an estimate that says on how many lines it rests")
- `pos_next/pos_next/page/restaurant_manage/restaurant_manage.json` — new Page, no upstream equivalent (title "Manage the restaurant", same roles as the till settings page) — the desk's door to the management screen (`/pos/manage`: the till's side rail without a shift); its `.py` and `.js` carry the `////` header
- `pos_next/pos_next/doctype/restaurant_building/restaurant_building.json` — new DocType, no upstream equivalent: a building groups the areas of a large restaurant; Its `.py` carries the `////` header
- `pos_next/pos_next/doctype/restaurant_area/restaurant_area.json` — gains the `building` link (empty for a one-building restaurant); `pos_next/pos_next/doctype/preparation_station/preparation_station.json` — gains the `Pass` station type (restaurant flow, layer 1, 20.12.2026); the areas and the pass it held are the service flows' since 22.12.2026
- `pos_next/pos_next/page/till_settings/till_settings.json` — new Page, no upstream equivalent (title "Till settings", roles POSNext Manager / Restaurant Manager / Admin / System Manager) — the office's page of a till's settings, NeoResto lot 1 task 13b: it draws the same list as the till's own screen (`pos_next/till_settings/registry.py`) with the office's own settings added; its `.py` and `.js` carry the `////` header
- `pos_next/pos_next/print_format/restaurant_shopping_list/restaurant_shopping_list.json` — new Print Format, no upstream equivalent (Jinja, includes `pos_next/templates/restaurant_shopping_list.html`) — prints the shopping list on A4, one block per supplier (1846ec56 "feat(neoresto-purchases): the shopping list prints on A4, one block per supplier with a box to tick") The format no longer says `default_print_language: en` (neoffice-maintenance#1133): a document that names no language is printed in its own, its customer's or the session's, and a patch (`pos_next.patches.print_formats.follow_the_language_of_the_document`) clears the `en` on sites that already hold the format.
- `pos_next/pos_next/doctype/restaurant_recipe/restaurant_recipe.json` — new DocType, no upstream equivalent (a restaurant's recipe: name, family, portions, ingredients, steps, allergens, status Draft/To review/Validated, and a Source section recording a library fiche's title, author, licence, revision and fingerprint when the recipe comes from one) — NeoResto lot R3 (394089f4 "feat(recipes): a restaurant keeps its recipes, and the free library adds them only when someone picks a fiche (NeoResto lot R3)")
- `pos_next/pos_next/doctype/restaurant_recipe_ingredient/restaurant_recipe_ingredient.json` — new DocType (child table of Restaurant Recipe), no upstream equivalent (an ingredient's name, quantity, unit, a "without quantity" flag for to-taste items, a "unit to convert" flag for non-metric source units, an optional shelf, and an optional link to an Item) — NeoResto lot R3 (394089f4 "feat(recipes): a restaurant keeps its recipes, and the free library adds them only when someone picks a fiche (NeoResto lot R3)")
- `pos_next/restaurant/recipe_data/based-aelplermagronen.json` — new file, the French draft of a public-domain recipe from the free library (title, portions, ingredients, steps, allergens, provenance with source licence/revision/content hash), becomes a restaurant's "To review" recipe only when picked — NeoResto lot R3 (394089f4 "feat(recipes): a restaurant keeps its recipes, and the free library adds them only when someone picks a fiche (NeoResto lot R3)")
- `pos_next/restaurant/recipe_data/based-aglio-e-olio.json` — new file, same free-library recipe draft pattern as above — NeoResto lot R3 (394089f4 "feat(recipes): a restaurant keeps its recipes, and the free library adds them only when someone picks a fiche (NeoResto lot R3)")
- `pos_next/restaurant/recipe_data/based-autumn-soup.json` — new file, same free-library recipe draft pattern as above — NeoResto lot R3 (394089f4 "feat(recipes): a restaurant keeps its recipes, and the free library adds them only when someone picks a fiche (NeoResto lot R3)")
- `pos_next/restaurant/recipe_data/based-baked-pasta-with-broccoli.json` — new file, same free-library recipe draft pattern as above — NeoResto lot R3 (394089f4 "feat(recipes): a restaurant keeps its recipes, and the free library adds them only when someone picks a fiche (NeoResto lot R3)")
- `pos_next/restaurant/recipe_data/based-bean-salad.json` — new file, same free-library recipe draft pattern as above — NeoResto lot R3 (394089f4 "feat(recipes): a restaurant keeps its recipes, and the free library adds them only when someone picks a fiche (NeoResto lot R3)")
- `pos_next/restaurant/recipe_data/based-cannellini-bean-salad.json` — new file, same free-library recipe draft pattern as above — NeoResto lot R3 (394089f4 "feat(recipes): a restaurant keeps its recipes, and the free library adds them only when someone picks a fiche (NeoResto lot R3)")
- `pos_next/restaurant/recipe_data/based-cinque-pi.json` — new file, same free-library recipe draft pattern as above — NeoResto lot R3 (394089f4 "feat(recipes): a restaurant keeps its recipes, and the free library adds them only when someone picks a fiche (NeoResto lot R3)")
- `pos_next/restaurant/recipe_data/based-classic-bechamel-sauce.json` — new file, same free-library recipe draft pattern as above — NeoResto lot R3 (394089f4 "feat(recipes): a restaurant keeps its recipes, and the free library adds them only when someone picks a fiche (NeoResto lot R3)")
- `pos_next/restaurant/recipe_data/based-croque-monsieur.json` — new file, same free-library recipe draft pattern as above — NeoResto lot R3 (394089f4 "feat(recipes): a restaurant keeps its recipes, and the free library adds them only when someone picks a fiche (NeoResto lot R3)")
- `pos_next/restaurant/recipe_data/based-finnish-salmon-soup.json` — new file, same free-library recipe draft pattern as above — NeoResto lot R3 (394089f4 "feat(recipes): a restaurant keeps its recipes, and the free library adds them only when someone picks a fiche (NeoResto lot R3)")
- `pos_next/restaurant/recipe_data/based-frittata.json` — new file, same free-library recipe draft pattern as above — NeoResto lot R3 (394089f4 "feat(recipes): a restaurant keeps its recipes, and the free library adds them only when someone picks a fiche (NeoResto lot R3)")
- `pos_next/restaurant/recipe_data/based-greek-salad.json` — new file, same free-library recipe draft pattern as above — NeoResto lot R3 (394089f4 "feat(recipes): a restaurant keeps its recipes, and the free library adds them only when someone picks a fiche (NeoResto lot R3)")
- `pos_next/restaurant/recipe_data/based-potato-leek-soup.json` — new file, same free-library recipe draft pattern as above — NeoResto lot R3 (394089f4 "feat(recipes): a restaurant keeps its recipes, and the free library adds them only when someone picks a fiche (NeoResto lot R3)")
- `pos_next/restaurant/recipe_data/based-ratatouille.json` — new file, same free-library recipe draft pattern as above — NeoResto lot R3 (394089f4 "feat(recipes): a restaurant keeps its recipes, and the free library adds them only when someone picks a fiche (NeoResto lot R3)")
- `pos_next/restaurant/recipe_data/based-red-lentil-dahl.json` — new file, same free-library recipe draft pattern as above — NeoResto lot R3 (394089f4 "feat(recipes): a restaurant keeps its recipes, and the free library adds them only when someone picks a fiche (NeoResto lot R3)")
- `pos_next/restaurant/recipe_data/based-roesti.json` — new file, same free-library recipe draft pattern as above — NeoResto lot R3 (394089f4 "feat(recipes): a restaurant keeps its recipes, and the free library adds them only when someone picks a fiche (NeoResto lot R3)")
- `pos_next/restaurant/recipe_data/based-shakshouka.json` — new file, same free-library recipe draft pattern as above — NeoResto lot R3 (394089f4 "feat(recipes): a restaurant keeps its recipes, and the free library adds them only when someone picks a fiche (NeoResto lot R3)")
- `pos_next/restaurant/recipe_data/based-spanish-tortilla.json` — new file, same free-library recipe draft pattern as above — NeoResto lot R3 (394089f4 "feat(recipes): a restaurant keeps its recipes, and the free library adds them only when someone picks a fiche (NeoResto lot R3)")
- `pos_next/restaurant/recipe_data/based-stracciatella-soup.json` — new file, same free-library recipe draft pattern as above — NeoResto lot R3 (394089f4 "feat(recipes): a restaurant keeps its recipes, and the free library adds them only when someone picks a fiche (NeoResto lot R3)")
- `pos_next/restaurant/recipe_data/based-tabouleh.json` — new file, same free-library recipe draft pattern as above — NeoResto lot R3 (394089f4 "feat(recipes): a restaurant keeps its recipes, and the free library adds them only when someone picks a fiche (NeoResto lot R3)")
- `pos_next/restaurant/recipe_data/based-tomato-and-grilled-paprika-soup.json` — new file, same free-library recipe draft pattern as above — NeoResto lot R3 (394089f4 "feat(recipes): a restaurant keeps its recipes, and the free library adds them only when someone picks a fiche (NeoResto lot R3)")
- `pos_next/restaurant/recipe_data/based-turkish-red-lentil-soup.json` — new file, same free-library recipe draft pattern as above — NeoResto lot R3 (394089f4 "feat(recipes): a restaurant keeps its recipes, and the free library adds them only when someone picks a fiche (NeoResto lot R3)")
- `pos_next/restaurant/recipe_data/based-tzatziki.json` — new file, same free-library recipe draft pattern as above — NeoResto lot R3 (394089f4 "feat(recipes): a restaurant keeps its recipes, and the free library adds them only when someone picks a fiche (NeoResto lot R3)")
- `pos_next/restaurant/recipe_data/based-zarangollo.json` — new file, same free-library recipe draft pattern as above — NeoResto lot R3 (394089f4 "feat(recipes): a restaurant keeps its recipes, and the free library adds them only when someone picks a fiche (NeoResto lot R3)")
- `pos_next/restaurant/season_data/switzerland.json` — new file, no upstream equivalent (113 products of the Saisonkalender 2025 of the Schweizer Bäuerinnen und Bauern — vegetables, fruits, herbs — each with its harvest months and stored-produce months, a French name and the spellings a recipe may use; the months were read from the shapes of the published PDF and checked against its rendering, none of its text or layout reproduced, and the sibling `manifest.json` records the source, that the document carries no licence statement, and keeps "reviewed" empty until someone of the restaurant's side has read it) — NeoResto recipes, the season calendar (fbded35f "feat(recipes): the Swiss season calendar ships with the app, read from the farmers' published calendar and not yet read through by anyone (#2197)")
- `pos_next/pos_next/doctype/pos_till_currency/pos_till_currency.json` — new doctype « POS Till Currency », no upstream equivalent: a currency a till accepts besides the company's, with its rate, its mode of payment and its two accounts (22.12.2026, `pos_next/till_settings/currencies.py`; `change_in_currency` and `refund_in_currency` say in which money its change and its refunds are given (24.12.2026))
- `pos_next/pos_next/doctype/pos_till_currency_rate/pos_till_currency_rate.json` — new child doctype « POS Till Currency Rate », no upstream equivalent: every rate a till took a currency at, with who set it and when (22.12.2026, same module)
- `pos_next/pos_next/doctype/tip_payout/tip_payout.json` — new doctype « Tip Payout », no upstream equivalent: the tips handed out after the closing, with who gave them, to whom, how much, where the money came from and the sheet they signed (22.12.2026)
- `pos_next/pos_next/doctype/tip_payout_person/tip_payout_person.json` — new child doctype « Tip Payout Person », no upstream equivalent: one line per person who receives tips (22.12.2026)
- `pos_next/pos_next/page/neoresto_tips/neoresto_tips.json` — new desk page « Tips », no upstream equivalent: what is left to hand out, by person and by mode (22.12.2026)

### Recipe fiches generated by the library import

The free recipe library is data written by an import from a public-domain source at the revision `recipe_data/manifest.json` names:
one JSON file per recipe, never edited by hand (the manifest holds each file's fingerprint), and JSON takes no comment. NeoResto
lot R3; extended from 24 to 433 fiches.

| Artifact | Why |
|---|---|
| `pos_next/restaurant/recipe_data/based-*.json` | French drafts of public-domain recipes, each with its source, author, licence, revision and fingerprint; a recipe of the restaurant only when its owner picks one |

### Build output rewritten by build-frontend

The build bot commits these on every frontend build (commit-the-build). A marker written into
them would be wiped by the next build, so the marker guard skips them; their divergence is
marked in their source.

| Artifact | Why |
|---|---|
| `pos_next/www/pos.html` | HTML entry regenerated from the vite output, rewritten by the build bot on every build |
| `pos_next/www/pos-sw.js/**` | SPA build output (vite), rewritten by the build bot on every build |

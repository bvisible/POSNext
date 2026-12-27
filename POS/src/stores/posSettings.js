import { createResource } from "frappe-ui";
import { defineStore } from "pinia";
import { computed, ref } from "vue";
import { useBootstrapStore } from "./bootstrap";
//// Neoffice — the bounds of the till's « Tiles per row » (NeoResto lot 1, task 13).
import { tilesPerRow as tilesPerRowOf } from "@/utils/tileGrid";
//// Neoffice — no `call` import (apiWrapper) here any more: it was added for the restaurant-mode toggle
//// (8aa35c29, 2026-03-20), left unused by 82fcc1bf, and went with the toggle (NeoResto lot 1, task 4).
//// Neoffice — the staff of a till stay signed in for the days its settings say, asked once the profile is known (loadSettings).
import { keepStaffSignedIn } from "@/utils/keepSignedIn";

export const usePOSSettingsStore = defineStore("posSettings", () => {
	// State
	const settings = ref({
		pos_profile: "",
		enabled: 0,
		// Wallet & Loyalty Settings
		enable_loyalty_program: 0,
		default_loyalty_program: "",
		wallet_account: "",
		auto_create_wallet: 1,
		loyalty_to_wallet: 1,
		magento_loyalty_available: 0,
		enable_customer_email_verification: 0,
		verification_provider: "",
		require_split_name: 0,
		placeholder_email_domain: "",
		// General Settings
		max_discount_allowed: 0,
		use_percentage_discount: 0,
		allow_user_to_edit_additional_discount: 0,
		allow_user_to_edit_item_discount: 1, // Allow item-level discounts
		allow_user_to_edit_rate: 0, // Allow rate editing in edit dialog
		disable_rounded_total: 1, // Disable rounding for accurate totals
		allow_credit_sale: 0,
		allow_customer_credit_payment: 0,
		allow_return: 1,
		allow_write_off_change: 0,
		allow_partial_payment: 0,
		use_exact_amount: 0,
		//// Neoffice — the payment window opens with no method chosen (asked on 2026-12-22; ours, not in upstream)
		ask_payment_method: 0,
		// Display Settings
		default_card_view: 0,
		display_item_code: 0,
		show_customer_balance: 0,
		hide_expected_amount: 0,
		display_discount_percentage: 0,
		display_discount_amount: 0,
		show_variants_as_items: 0,
		cart_lifo: 0,
		// Operations
		allow_sales_order: 0,
		allow_select_sales_order: 0,
		create_only_sales_order: 0,
		//// Neoffice — scanning in the shop: the till takes over the cart of a phone by its code (composables/useShopCart)
		enable_shop_scan: 0,
		allow_return_without_invoice: 0,
		allow_free_batch_return: 0,
		allow_print_draft_invoices: 0,
		// Pricing & Display
		decimal_precision: "2",
		// Customer Settings
		allow_customer_purchase_order: 0,
		allow_duplicate_customer_names: 0,
		fetch_coupon: 0,
		// Printing
		allow_print_last_invoice: 0,
		silent_print: 0,
		print_multiple_sales_persons: 0,
		// Delivery
		use_delivery_charges: 0,
		auto_set_delivery_charges: 0,
		// Advanced Settings
		use_limit_search: 0,
		search_limit: 1000,
		allow_submissions_in_background_job: 0,
		allow_delete_offline_invoice: 0,
		allow_change_posting_date: 0,
		// Miscellaneous
		input_qty: 0,
		allow_negative_stock: 0,
		//// Neoffice — tips at a shop till: whether the change can become one, and whether it does by itself
		enable_till_tips: 0,
		//// Neoffice — on, as in a restaurant (the server's default says the same)
		till_tips_auto_detect: 1,
		// Sales Persons
		enable_sales_persons: "Disabled",
		//// Neoffice — a product asks for its person only if the till follows the sales of products by person too (NeoSalon, lot G1)
		track_product_sales_by_person: 0,
		//// Neoffice — the till shows the day's appointments of the salon's reservation app (NeoSalon, step 2, lot G4)
		enable_appointments: 0,
		//// Neoffice — the price a collected appointment is rung at: the price of the day, or the price announced at booking
		appointment_price: "Price of the day",
		//// Neoffice — defaults for settings upstream does not have: the customer-facing second screen
		//// (turn it on, let the customer create their own account on it, show the address fields on
		//// that form), and restaurant mode with its default dining area. They must exist in this seed
		//// object or the store has no shape before the API answers (8bffb770, 2026-02-04 "add address
		//// fields to customer creation form"; 912ef092, 2026-02-04 customer display; 8aa35c29,
		//// 2026-03-20 restaurant mode).
		//// add address fields to customer creation form — 8bffb77 + 458d81a (+1 more)
		// Customer Display Settings
		enable_customer_display: 0,
		enable_customer_display_account_creation: 0,
		customer_display_show_address_fields: 0,
		// Restaurant Settings
		enable_restaurant_mode: 0,
		//// Neoffice — the restaurant this till works for and its label (NeoResto lot 1, task 2), sent by the
		//// bootstrap with the till's settings.
		restaurant: "",
		restaurant_name: "",
		//// Neoffice — what the user may manage of that restaurant, sent with the settings (NeoResto lot 1, task 3):
		//// nothing until the server says so.
		restaurant_can: {},
		//// Neoffice — whether the company said in the welcome of its spaces that it runs no promotions (neoffice_theme,
		//// lot 10 of neoffice-maintenance#2961): the management rail and its window leave them out. Off until the
		//// server says so.
		promotions_said_no: false,
		//// Neoffice — whether the site runs NeoResto, sent with the settings (NeoResto lot 1, task 4): off until the
		//// server says so. enable_restaurant_mode above is already the EFFECTIVE mode (the till's own tick, counted only
		//// where NeoResto runs and for a till that names its restaurant), so nothing here works it out again.
		neoresto_active: false,
		default_restaurant_area: "",
		//// Neoffice — the table of direct service this till opens on and comes back to (NeoResto lot 1, 08.11.2026): empty on a waiter's pad.
		default_restaurant_table: "",
		// Security
		enable_session_lock: 0,
		session_lock_timeout: 5,
		//// Neoffice — 0: the lock waits for its delay without use instead of locking the moment the screen is left (NeoResto lot 1).
		session_lock_on_leave: 0,
		//// Neoffice — the Journal Entry Template used to book the cash the cashier takes out of the
		//// drawer at shift close, and to suggest the next opening balance. Upstream closes a shift
		//// without moving any money, which does not match Swiss cash practice (5783eb27, 2026-03-28
		//// "cash withdrawal at shift closing with suggested opening balance").
		//// cash withdrawal at shift closing with suggested opening balance — 5783eb2
		// Cash Management
		closing_withdrawal_template: "",
		//// Neoffice — how many tiles a row of the catalogue grids shows: "Automatic" (as the grids always were) or a
		//// number from 3 to 8 (NeoResto lot 1, task 13). Seeded so that no grid moves before the server says so.
		tiles_per_row: "Automatic",
		//// Neoffice — how tall the restaurant card's tiles are: "Compact", "Standard" or "Large" (the till's « Tile height », product owner, 05.11.2026). Seeded Standard until the server says so.
		tile_height: "Standard",
		//// Neoffice — how the lines of a restaurant till's cart look (the till's « Compact cart lines » and « Pictures in the cart », product owner, 05.11.2026): both on until the server says so.
		cart_compact_lines: 1,
		cart_pictures: 1,
		//// Neoffice — the till's « Block a sale beyond the stock » (its POS Profile's box, sent with the settings,
		//// ruling 82): ticked until the server says, as the field's default.
		posa_block_sale_beyond_available_qty: 1,
		// Offline offer list validity (D-R4-01)
		offline_offer_validity_hours: 24,
	});

	const isLoading = ref(false);
	const isLoaded = ref(false);

	// Computed - Wallet & Loyalty Settings
	const enableLoyaltyProgram = computed(() => Boolean(settings.value.enable_loyalty_program));
	//// remove BrainWise branding, add restaurant mode, and code formatting — 458d81a + 897793e
	const defaultLoyaltyProgram = computed(() => settings.value.default_loyalty_program || "");
	//// Neoffice — the whole file went through our Biome formatter pass (458d81a9,
	//// 2026-03-20 "remove BrainWise branding, add restaurant mode, and code formatting"):
	//// tabs, double quotes, trailing commas, parenthesised arrow params, 80-column rewrap.
	//// Upstream runs no formatter, so most hunks below are that pass and change no
	//// behaviour — every marker reading "Biome reformat only" is one of them. At the next
	//// upstream merge, take their code and re-run Biome instead of resolving these by hand.
	const walletAccount = computed(() => settings.value.wallet_account || "");
	const autoCreateWallet = computed(() => Boolean(settings.value.auto_create_wallet));
	const loyaltyToWallet = computed(() => Boolean(settings.value.loyalty_to_wallet));
	const magentoLoyaltyAvailable = computed(() =>
		Boolean(settings.value.magento_loyalty_available)
	);
	const requireSplitName = computed(() => Boolean(Number(settings.value.require_split_name)));
	const placeholderEmailDomain = computed(() => settings.value.placeholder_email_domain || "");
	const customerEmailVerificationEnabled = computed(() =>
		Boolean(Number(settings.value.enable_customer_email_verification))
	);

	// Computed - General Settings
	const isEnabled = computed(() => Boolean(settings.value.enabled));
	const maxDiscountAllowed = computed(
		() => Number.parseFloat(settings.value.max_discount_allowed) || 0
	);
	const usePercentageDiscount = computed(() => Boolean(settings.value.use_percentage_discount));
	const allowAdditionalDiscount = computed(() =>
		Boolean(settings.value.allow_user_to_edit_additional_discount)
	);
	const allowItemDiscount = computed(() =>
		Boolean(settings.value.allow_user_to_edit_item_discount)
	);
	const allowUserToEditRate = computed(() => Boolean(settings.value.allow_user_to_edit_rate));
	const disableRoundedTotal = computed(() => Boolean(settings.value.disable_rounded_total));
	const allowCreditSale = computed(() => Boolean(settings.value.allow_credit_sale));
	const allowCustomerCreditPayment = computed(() =>
		Boolean(settings.value.allow_customer_credit_payment)
	);
	const allowReturn = computed(() => Boolean(settings.value.allow_return));
	const allowWriteOffChange = computed(() => Boolean(settings.value.allow_write_off_change));
	const allowPartialPayment = computed(() => Boolean(settings.value.allow_partial_payment));
	const useExactAmount = computed(() => Boolean(settings.value.use_exact_amount));
	//// Neoffice — see `ask_payment_method` above
	const askPaymentMethod = computed(() => Boolean(settings.value.ask_payment_method));

	// Computed - Display Settings
	const defaultCardView = computed(() => Boolean(settings.value.default_card_view));
	const displayItemCode = computed(() => Boolean(settings.value.display_item_code));
	const showCustomerBalance = computed(() => Boolean(settings.value.show_customer_balance));
	const hideExpectedAmount = computed(() => Boolean(settings.value.hide_expected_amount));
	const displayDiscountPercentage = computed(() =>
		Boolean(settings.value.display_discount_percentage)
	);
	const displayDiscountAmount = computed(() => Boolean(settings.value.display_discount_amount));
	const showVariantsAsItems = computed(() => Boolean(settings.value.show_variants_as_items));
	const cartLifo = computed(() => Boolean(settings.value.cart_lifo));

	// Computed - Operations
	const allowSalesOrder = computed(() => Boolean(settings.value.allow_sales_order));
	const allowSelectSalesOrder = computed(() => Boolean(settings.value.allow_select_sales_order));
	const createOnlySalesOrder = computed(() => Boolean(settings.value.create_only_sales_order));
	const allowReturnWithoutInvoice = computed(() =>
		Boolean(settings.value.allow_return_without_invoice)
	);
	const allowFreeBatchReturn = computed(() => Boolean(settings.value.allow_free_batch_return));
	const allowPrintDraftInvoices = computed(() =>
		Boolean(settings.value.allow_print_draft_invoices)
	);

	// Computed - Pricing & Display
	const decimalPrecision = computed(
		() => Number.parseInt(settings.value.decimal_precision) || 2
	);

	// Computed - Customer Settings
	const allowCustomerPurchaseOrder = computed(() =>
		Boolean(settings.value.allow_customer_purchase_order)
	);
	const allowDuplicateCustomerNames = computed(() =>
		Boolean(settings.value.allow_duplicate_customer_names)
	);
	const fetchCoupon = computed(() => Boolean(settings.value.fetch_coupon));

	// Computed - Printing
	const allowPrintLastInvoice = computed(() => Boolean(settings.value.allow_print_last_invoice));
	const silentPrint = computed(() => Boolean(settings.value.silent_print));

	// Computed - Delivery
	const useDeliveryCharges = computed(() => Boolean(settings.value.use_delivery_charges));
	const autoSetDeliveryCharges = computed(() =>
		Boolean(settings.value.auto_set_delivery_charges)
	);

	// Computed - Advanced Settings
	const useLimitSearch = computed(() => Boolean(settings.value.use_limit_search));
	const searchLimit = computed(() => Number.parseInt(settings.value.search_limit) || 1000);
	const allowSubmissionsInBackgroundJob = computed(() =>
		Boolean(settings.value.allow_submissions_in_background_job)
	);
	const allowDeleteOfflineInvoice = computed(() =>
		Boolean(settings.value.allow_delete_offline_invoice)
	);
	const allowChangePostingDate = computed(() =>
		Boolean(settings.value.allow_change_posting_date)
	);

	// Computed - Miscellaneous
	const inputQty = computed(() => Boolean(settings.value.input_qty));
	const allowNegativeStock = computed(() => Boolean(settings.value.allow_negative_stock));

	//// Neoffice — tips at a shop till (NeoCoiffeur study, 09.11.2026): the restaurant store says it for a restaurant till, these two
	//// say it for a shop till (the till payment dialog asks both, see PaymentDialog.vue).
	const tillTipsEnabled = computed(() => Boolean(Number(settings.value.enable_till_tips)));
	const tillTipsAutoDetect = computed(() => Boolean(Number(settings.value.till_tips_auto_detect)));

	// Computed - Sales Persons
	//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
	//// Neoffice — the option is ON only when it says so: a settings answer that carries no value (null, empty, an older server) read as ON here, since « not Disabled » is true of
	//// anything, and the till then asked for a sales person nobody had switched on (NeoSalon, lot G1, product owner, 09.11.2026).
	const enableSalesPersons = computed(() => ["Single", "Multiple"].includes(settings.value.enable_sales_persons));
	const salesPersonsMode = computed(() => (enableSalesPersons.value ? settings.value.enable_sales_persons : "Disabled"));
	//// Neoffice — whether a product asks for its person too (NeoSalon, lot G1): off, only the services do.
	//// Neoffice — whether this till collects the salon's appointments (the tick of the till's settings; the server shows none where the site has no reservation app)
	const appointmentsEnabled = computed(() => Boolean(Number(settings.value.enable_appointments)));
	//// Neoffice — an appointment is collected at the price announced at booking, not at the day's (13.11.2026)
	const appointmentsAtTheAnnouncedPrice = computed(
		() => settings.value.appointment_price === "Price announced at booking",
	);
	const trackProductSalesByPerson = computed(
		() => enableSalesPersons.value && Boolean(Number(settings.value.track_product_sales_by_person))
	);
	//// Neoffice — Biome re-wrap of upstream's sales-person computeds, immediately followed by
	//// our restaurant block: upstream POSNext is a retail POS with no table service, so
	//// the restaurant computeds have no upstream equivalent (458d81a9 / 8aa35c29, 2026-03-20).
	const isSingleSalesPerson = computed(() => settings.value.enable_sales_persons === "Single");
	const isMultipleSalesPersons = computed(
		() => settings.value.enable_sales_persons === "Multiple"
	);

	//// Neoffice — no enableRestaurantMode computed here any more: nothing read it. The restaurant store reads
	//// settings.enable_restaurant_mode itself, the effective mode the server sends (NeoResto lot 1, task 4).
	//// Neoffice — end of the Biome re-wrap, then two blocks upstream does not have: the default
	//// restaurant area (8aa35c29, 2026-03-20 "Phase 1 restaurant module") and the
	//// customer-facing display flags — enable, let the customer create their own account, and
	//// show the structured street + N° address fields on that form (8bffb770 2026-02-04,
	//// 912ef092 2026-02-04, d7584e7b 2026-07-17 ADR-002).
	const defaultRestaurantArea = computed(() => settings.value.default_restaurant_area || "");
	//// Neoffice — the table of direct service this till opens on and comes back to (NeoResto lot 1, 08.11.2026).
	const defaultRestaurantTable = computed(() => settings.value.default_restaurant_table || "");
	//// Neoffice — the customer-facing display has no upstream equivalent, so neither do these
	//// flags: turn the second screen on, and let the customer create their own account from it
	//// (8bffb770 2026-02-04; 912ef092 2026-02-04 "improve UX for customer creation flow").

	// Computed - Customer Display Settings
	const enableCustomerDisplay = computed(() => Boolean(settings.value.enable_customer_display));
	const enableCustomerDisplayAccountCreation = computed(() =>
		Boolean(settings.value.enable_customer_display_account_creation)
	);
	//// Neoffice — the display's customer form asks for street and house number as two fields
	//// (ADR-002); this flag is what shows them. Swiss addresses put the number after the street
	//// name, and a single free-text line does not survive a later mailing (d7584e7b, 2026-07-17
	//// "structured street + N° across POS Next").
	const showAddressFieldsInCustomerForm = computed(() =>
		Boolean(settings.value.customer_display_show_address_fields)
	);

	// Computed - Security
	const enableSessionLock = computed(() => Boolean(settings.value.enable_session_lock));
	const sessionLockTimeout = computed(
		() => Number.parseInt(settings.value.session_lock_timeout) || 5
	);
	//// Neoffice — lock at once on leaving the screen (the tab hidden, the phone asleep), or only after the delay without use
	//// (POS Settings.session_lock_on_leave, NeoResto lot 1, product owner, 01.11.2026). Off by default: a waiter's phone sleeps all day.
	const sessionLockOnLeave = computed(() => Boolean(Number(settings.value.session_lock_on_leave)));

	//// Neoffice — Journal Entry Template used to book the cash the cashier takes out of the
	//// drawer when closing the shift; upstream closes a shift without moving money, which does
	//// not match Swiss accounting practice (5783eb27, 2026-03-28 "cash withdrawal at shift
	//// closing with suggested opening balance").
	// Computed - Cash Management
	const closingWithdrawalTemplate = computed(
		() => settings.value.closing_withdrawal_template || ""
	);
	//// Neoffice — the number of tiles a row of the catalogue grids shows, null when automatic (utils/tileGrid.js).
	const tilesPerRow = computed(() => tilesPerRowOf(settings.value.tiles_per_row));

	// Resource
	const settingsResource = createResource({
		url: "pos_next.pos_next.doctype.pos_settings.pos_settings.get_pos_settings",
		onSuccess(data) {
			if (data) {
				Object.assign(settings.value, data);
				//// Neoffice — the loaded settings ARE the restaurant mode: no device override wins over them
				//// any more (it was restored here by 03449a57, 2026-03-23). This only forgets the key old
				//// devices still carry.
				initRestaurantMode();
				isLoaded.value = true;
			}
			isLoading.value = false;
		},
		onError(error) {
			isLoading.value = false;
		},
	});

	// Actions
	async function loadSettings(posProfile) {
		if (!posProfile) {
			return false;
		}

		isLoading.value = true;
		settings.value.pos_profile = posProfile;

		//// Neoffice — the till's profile is known: its staff are kept signed in for the days its POS Settings say, once per page
		//// load (utils/keepSignedIn.js; NeoResto lot 1, product owner, 01.11.2026). Fire-and-forget, a failure never blocks the till.
		keepStaffSignedIn(posProfile);

		// OPTIMIZATION: Check if bootstrap has preloaded the settings
		try {
			const bootstrapStore = useBootstrapStore();
			const preloadedSettings = bootstrapStore.getPreloadedPOSSettings(posProfile); //// Neoffice — those of this till only (stores/bootstrap.js)
			if (preloadedSettings && Object.keys(preloadedSettings).length > 0) {
				Object.assign(settings.value, preloadedSettings);
				//// Neoffice — same forgetting on the bootstrap-preloaded path, which returns early: the
				//// preloaded settings are the restaurant mode, whatever an old device still stores
				//// (82fcc1bf, 2026-03-20 kept it here).
				initRestaurantMode();
				isLoaded.value = true;
				isLoading.value = false;
				return true;
			}
		} catch {
			// Bootstrap store may not be available, fall through to API call
		}

		// Fallback to API call
		try {
			await settingsResource.submit({ pos_profile: posProfile });
			//// Neoffice — same forgetting after the API fallback: the loaded settings are the mode.
			initRestaurantMode();
			return true;
		} catch {
			return false;
		}
	}

	function resetSettings() {
		settings.value = {
			pos_profile: "",
			enabled: 0,
			// Wallet & Loyalty Settings
			enable_loyalty_program: 0,
			default_loyalty_program: "",
			wallet_account: "",
			auto_create_wallet: 1,
			loyalty_to_wallet: 1,
			magento_loyalty_available: 0,
			enable_customer_email_verification: 0,
			verification_provider: "",
			require_split_name: 0,
			placeholder_email_domain: "",
			// General Settings
			max_discount_allowed: 0,
			use_percentage_discount: 0,
			allow_user_to_edit_additional_discount: 0,
			allow_user_to_edit_item_discount: 1,
			allow_user_to_edit_rate: 0,
			disable_rounded_total: 1,
			allow_credit_sale: 0,
			allow_customer_credit_payment: 0,
			allow_return: 1,
			allow_write_off_change: 0,
			allow_partial_payment: 0,
			use_exact_amount: 0,
			//// Neoffice — see `ask_payment_method` above
			ask_payment_method: 0,
			default_card_view: 0,
			display_item_code: 1,
			show_customer_balance: 0,
			hide_expected_amount: 0,
			display_discount_percentage: 0,
			display_discount_amount: 0,
			show_variants_as_items: 0,
			cart_lifo: 0,
			allow_sales_order: 0,
			allow_select_sales_order: 0,
			create_only_sales_order: 0,
			//// Neoffice — scanning in the shop (see the defaults above)
			enable_shop_scan: 0,
			allow_return_without_invoice: 0,
			allow_free_batch_return: 0,
			allow_print_draft_invoices: 0,
			decimal_precision: "2",
			allow_customer_purchase_order: 0,
			allow_duplicate_customer_names: 0,
			fetch_coupon: 0,
			allow_print_last_invoice: 0,
			silent_print: 0,
			print_multiple_sales_persons: 0,
			use_delivery_charges: 0,
			auto_set_delivery_charges: 0,
			use_limit_search: 0,
			search_limit: 1000,
			allow_submissions_in_background_job: 0,
			allow_delete_offline_invoice: 0,
			allow_change_posting_date: 0,
			input_qty: 0,
			allow_negative_stock: 0,
			//// Neoffice — tips at a shop till (see the defaults above)
			enable_till_tips: 0,
			till_tips_auto_detect: 0,
			enable_sales_persons: "Disabled",
			//// Neoffice — and the tick of the products by person (NeoSalon, lot G1)
			track_product_sales_by_person: 0,
			enable_appointments: 0,
			appointment_price: "Price of the day",
			//// Neoffice — resetSettings has to zero OUR fields too, otherwise a logout left the previous
			//// terminal's customer-display and restaurant configuration in place for the next cashier
			//// (8bffb770 2026-02-04 customer display; 8aa35c29 2026-03-20 restaurant mode).
			// Customer Display Settings
			enable_customer_display: 0,
			enable_customer_display_account_creation: 0,
			customer_display_show_address_fields: 0,
			// Restaurant Settings
			enable_restaurant_mode: 0,
			//// Neoffice — the restaurant a till works for is zeroed with the rest (NeoResto lot 1, task 2), and what
			//// the previous user could manage of it (task 3): the next cashier is told his own rights.
			restaurant: "",
			restaurant_name: "",
			restaurant_can: {},
			//// Neoffice — and what the company said of its promotions, told again for the next till (lot 10 of #2961)
			promotions_said_no: false,
			//// Neoffice — and whether the site runs NeoResto (NeoResto lot 1, task 4), told again to the next user.
			neoresto_active: false,
			default_restaurant_area: "",
			//// Neoffice — the table of direct service this till opens on and comes back to (NeoResto lot 1, 08.11.2026): empty on a waiter's pad.
			default_restaurant_table: "",
			// Security
			enable_session_lock: 0,
			session_lock_timeout: 5,
			//// Neoffice — same for the lock's "at once on leaving the screen" choice (NeoResto lot 1).
			session_lock_on_leave: 0,
			//// Neoffice — same for the closing-withdrawal template (5783eb27, 2026-03-28).
			// Cash Management
			closing_withdrawal_template: "",
			//// Neoffice — the grids of the next user start automatic too (NeoResto lot 1, task 13), and the stock
			//// guard's box ticked (ruling 82).
			tiles_per_row: "Automatic",
			tile_height: "Standard",
			cart_compact_lines: 1,
			cart_pictures: 1,
			posa_block_sale_beyond_available_qty: 1,
		// Offline offer list validity (D-R4-01)
		offline_offer_validity_hours: 24,
		};
		isLoaded.value = false;
	}

	/**
	 * Validate discount amount against max discount setting
	 * @param {number} discountPercentage - The discount percentage to validate
	 * @returns {boolean} - True if discount is allowed, false otherwise
	 */
	function validateDiscount(discountPercentage) {
		if (!isEnabled.value || maxDiscountAllowed.value === 0) {
			return true; // No restriction if settings disabled or max = 0
		}

		return discountPercentage <= maxDiscountAllowed.value;
	}

	/**
	 * Check if negative stock is allowed
	 * @returns {boolean} - True if negative stock is allowed
	 */
	function isNegativeStockAllowed() {
		return isEnabled.value && Boolean(settings.value.allow_negative_stock);
	}

	/**
	 * Check if stock validation should be enforced
	 * @returns {boolean} - True if stock validation should prevent negative stock
	 */
	function shouldEnforceStockValidation() {
		//// Neoffice — « Block a sale beyond the stock » means what it says at the till too (NeoResto lot 1, task
		//// 13, ruling 82): where the site refuses negative stock the till blocks whatever the till's box says (ERPNext
		//// would refuse to book the sale); where the site allows it, the box decides (unsaid: blocks, the field's
		//// default). Upstream read the site's setting only.
		if (!isEnabled.value) return false;
		if (!settings.value.allow_negative_stock) return true;
		const box = settings.value.posa_block_sale_beyond_available_qty;
		return box === undefined || box === null ? true : Boolean(Number(box));
	}

	/**
	 * Force reload settings from server
	 * This is called when settings are changed in the settings dialog
	 * to ensure all components have the latest settings immediately
	 */
	async function reloadSettings() {
		if (!settings.value.pos_profile) {
			return false;
		}

		isLoading.value = true;

		try {
			// Use submit with pos_profile to ensure proper reload
			await settingsResource.submit({ pos_profile: settings.value.pos_profile });
			return true;
		} catch {
			return false;
		}
	}

	//// Neoffice — a till is a restaurant till or a counter till by its OWN POS Settings
	//// (enable_restaurant_mode, "Default Restaurant Mode" on its POS Profile), never by a switch on the
	//// device. The header switch and the per-device override it wrote (8aa35c29, 82fcc1bf, 2026-03-20)
	//// are gone: this only forgets the key old devices still carry, so a stale "1" or "0" can never
	//// win over the setting again.
	/**
	 * Forget the legacy per-device restaurant-mode override; the mode is settings.enable_restaurant_mode
	 */
	function initRestaurantMode() {
		//// Neoffice — only removes the old device override described above; nothing reads the key.
		try {
			localStorage.removeItem("pos_next_restaurant_mode");
		} catch {
			// Storage can be blocked (private mode); the key is a leftover that nothing reads
		}
	}

	return {
		// State
		settings,
		isLoading,
		isLoaded,

		// Computed - Wallet & Loyalty Settings
		enableLoyaltyProgram,
		defaultLoyaltyProgram,
		walletAccount,
		autoCreateWallet,
		loyaltyToWallet,
		magentoLoyaltyAvailable,
		requireSplitName,
		placeholderEmailDomain,
		customerEmailVerificationEnabled,

		// Computed - General Settings
		isEnabled,
		maxDiscountAllowed,
		usePercentageDiscount,
		allowAdditionalDiscount,
		allowItemDiscount,
		allowUserToEditRate,
		disableRoundedTotal,
		allowCreditSale,
		allowCustomerCreditPayment,
		allowReturn,
		allowWriteOffChange,
		allowPartialPayment,
		useExactAmount,
		//// Neoffice — see `ask_payment_method` above
		askPaymentMethod,

		// Computed - Display Settings
		defaultCardView,
		displayItemCode,
		showCustomerBalance,
		hideExpectedAmount,
		displayDiscountPercentage,
		displayDiscountAmount,
		showVariantsAsItems,
		cartLifo,

		// Computed - Operations
		allowSalesOrder,
		allowSelectSalesOrder,
		createOnlySalesOrder,
		allowReturnWithoutInvoice,
		allowFreeBatchReturn,
		allowPrintDraftInvoices,

		// Computed - Pricing & Display
		decimalPrecision,

		// Computed - Customer Settings
		allowCustomerPurchaseOrder,
		allowDuplicateCustomerNames,
		fetchCoupon,

		// Computed - Printing
		allowPrintLastInvoice,
		silentPrint,

		// Computed - Delivery
		useDeliveryCharges,
		autoSetDeliveryCharges,

		// Computed - Advanced Settings
		useLimitSearch,
		searchLimit,
		allowSubmissionsInBackgroundJob,
		allowDeleteOfflineInvoice,
		allowChangePostingDate,

		// Computed - Miscellaneous
		inputQty,
		allowNegativeStock,

		//// Neoffice — tips at a shop till (see the computeds above)
		tillTipsEnabled,
		tillTipsAutoDetect,

		// Computed - Sales Persons
		enableSalesPersons,
		salesPersonsMode,
		//// Neoffice — whether a product asks for its person too (NeoSalon, lot G1)
		trackProductSalesByPerson,
		//// Neoffice — whether this till collects the salon's appointments (NeoSalon, step 2, lot G4)
		appointmentsEnabled,
		appointmentsAtTheAnnouncedPrice,
		isSingleSalesPerson,
		isMultipleSalesPersons,

		//// Neoffice — exports for the restaurant and customer-display blocks above; no upstream
		//// equivalent (8aa35c29 2026-03-20; 8bffb770 2026-02-04).
		// Computed - Restaurant Settings
		defaultRestaurantArea,
		defaultRestaurantTable,

		// Computed - Customer Display Settings
		enableCustomerDisplay,
		enableCustomerDisplayAccountCreation,
		showAddressFieldsInCustomerForm,

		// Computed - Security
		enableSessionLock,
		sessionLockTimeout,
		//// Neoffice — lock at once on leaving the screen, or only after the delay (NeoResto lot 1, 01.11.2026).
		sessionLockOnLeave,

		//// Neoffice — export for the closing-withdrawal template (5783eb27, 2026-03-28).
		// Computed - Cash Management
		closingWithdrawalTemplate,
		//// Neoffice — see tilesPerRow above.
		tilesPerRow,

		// Actions
		loadSettings,
		reloadSettings,
		resetSettings,
		validateDiscount,
		isNegativeStockAllowed,
		shouldEnforceStockValidation,
		//// Neoffice — no restaurant-mode toggle any more, the till's own setting decides; only the
		//// clean-up of the old device override stays exported (8aa35c29, 82fcc1bf, 2026-03-20).
		initRestaurantMode,
	};
});

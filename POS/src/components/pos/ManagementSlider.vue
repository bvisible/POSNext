<!--
  BVISIBLE-FORK divergence markers vs upstream BrainWise-DEV/POSNext.
  Each line corresponds to a logical block of fork-specific change in this file.
  Grep the sha7 to find the originating commit via `git log`.
  //// Neoffice — upstream's sidebar is a retail one. The fork sells this POS to restaurants, so
  //// the rail gained a Cash In/Out button backed by Journal Entry Templates (6c598630,
  //// 2026-03-28) and, behind restaurantStore.isEnabled, Cards, Product Options and Workflows
  //// (60d432a2, 2026-03-23), Tips (c4460c61, 2026-03-29) and Reservations (ebc3ecc5,
  //// 2026-03-29). Nothing upstream shows was removed; the restaurant block is additive.
  //// restaurant sidebar buttons for Cards, Product Options, Workflows — 60d432a + c4460c6 (+2 more)
-->
<template>
	<!-- Icon-Only Sidebar - Hidden on Mobile, Visible on Desktop -->
	<!-- //// Neoffice — the rail wears its labels when the page is opened as « Manage the restaurant » (21.12.2026) -->
	<div
		:class="manageOnly ? 'neo-labelled w-60' : 'w-16'"
		class="hidden lg:flex flex-shrink-0 bg-white border-e border-gray-200 flex-col items-center py-4 flex flex-col gap-2"
	>
		<!-- //// Neoffice — the agenda of a till that takes appointments (NeoSalon, step 2, lot G4, canvas « Rendez-vous 1 »): the middle column shows it in place of the items, -->
		<!-- //// and the badge says how many wait to be collected. First of the rail and named under its icon since 23.12.2026: the cashier of a salon lives in it, and an icon -->
		<!-- //// without a word in the middle of ten others was not found. -->
		<button
			v-if="appointmentsEnabled"
			@click="handleMenuClick('appointments')"
			:class="[
				'min-h-[56px] rounded-lg flex justify-center transition-all relative group',
				manageOnly ? 'w-full flex-row items-center' : 'w-14 flex-col items-center gap-1',
				appointmentsOpen
					? 'bg-blue-100 text-blue-700'
					: 'text-gray-600 hover:bg-gray-100 hover:text-gray-900',
			]"
			:aria-pressed="appointmentsOpen ? 'true' : 'false'"
			data-test="rail-appointments"
		>
			<FeatherIcon name="calendar" class="w-5 h-5" />
			<span class="text-[11px] font-semibold leading-none">{{ __("Agenda", null, "Schedule") }}</span>
			<span
				v-if="appointmentsToCollect > 0"
				class="absolute -top-1 -end-1 min-w-[20px] h-5 px-1.5 rounded-full bg-orange-500 text-gray-900 text-[11px] font-bold flex items-center justify-center"
				data-test="rail-appointments-count"
				:aria-label="__('{0} to collect', [appointmentsToCollect])"
			>
				{{ appointmentsToCollect }}
			</span>
		</button>

		<!-- Promotions -->
		<!-- //// Neoffice — a company that said in the welcome of its spaces that it runs no promotions (neoffice_theme, -->
		<!-- //// « Do you run promotions? », lot 10 of neoffice-maintenance#2961) loses the « Promotions » entry; the same -->
		<!-- //// window keeps the coupons and gift cards, so the entry is theirs, under their own name, and « Yes » brings -->
		<!-- //// the promotions back (`promotions_said_no` of the till's settings). -->
		<button
			@click="handleMenuClick('promotions')"
			:class="[
				'w-12 h-12 rounded-lg flex items-center justify-center transition-all relative group',
				activeMenu === 'promotions'
					? 'bg-green-100 text-green-600'
					: 'text-gray-600 hover:bg-gray-100 hover:text-gray-900',
			]"
			:title="promotionsSaidNo ? __('Coupons') : __('Promotions')"
		>
			<!-- //// Neoffice — the coupons' icon where the company runs no promotions (lot 10 of #2961) -->
			<FeatherIcon :name="promotionsSaidNo ? 'gift' : 'tag'" class="w-5 h-5" />
			<div
				class="absolute start-full ms-2 px-2 py-1 bg-gray-900 text-white text-xs rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-50"
			>
				<!-- //// Neoffice — and their name (lot 10 of #2961) -->
				{{ promotionsSaidNo ? __("Coupons") : __("Promotions") }}
			</div>
		</button>

		<!-- Stock Lookup -->
		<!-- //// Neoffice — the management screen has no sale: no stock lookup, no invoices, no cash in/out (asked on 19.12.2026) -->
		<button
			v-if="!manageOnly"
			@click="handleMenuClick('products')"
			:class="[
				'w-12 h-12 rounded-lg flex items-center justify-center transition-all relative group',
				activeMenu === 'products'
					? 'bg-purple-100 text-purple-600'
					: 'text-gray-600 hover:bg-gray-100 hover:text-gray-900',
			]"
			:title="__('Stock Lookup')"
		>
			<FeatherIcon name="search" class="w-5 h-5" />
			<div
				class="absolute start-full ms-2 px-2 py-1 bg-gray-900 text-white text-xs rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-50"
			>
				{{ __("Stock Lookup") }}
			</div>
		</button>

		<!-- Product Management -->
		<button
			v-if="canAccessProductManagement"
			@click="handleMenuClick('product-management')"
			:class="[
				'w-12 h-12 rounded-lg flex items-center justify-center transition-all relative group',
				activeMenu === 'product-management'
					? 'bg-pink-100 text-pink-600'
					: 'text-gray-600 hover:bg-gray-100 hover:text-gray-900',
			]"
			:title="__('Product Management')"
		>
			<FeatherIcon name="box" class="w-5 h-5" />
			<div
				class="absolute start-full ms-2 px-2 py-1 bg-gray-900 text-white text-xs rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-50"
			>
				{{ __("Product Management") }}
			</div>
		</button>

		<!-- Invoices -->
		<!-- //// Neoffice — not on the management screen (see the stock lookup above) -->
		<button
			v-if="!manageOnly"
			@click="handleMenuClick('invoices')"
			:class="[
				'w-12 h-12 rounded-lg flex items-center justify-center transition-all relative group',
				activeMenu === 'invoices'
					? 'bg-indigo-100 text-indigo-600'
					: 'text-gray-600 hover:bg-gray-100 hover:text-gray-900',
			]"
			:title="__('Invoice Management')"
		>
			<FeatherIcon name="file-text" class="w-5 h-5" />
			<div
				class="absolute start-full ms-2 px-2 py-1 bg-gray-900 text-white text-xs rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-50"
			>
				{{ __("Invoice Management") }}
			</div>
		</button>

		<!-- //// Neoffice — the back end of the till has the till's own window « Invoice History », for its manager (asked on 27.12.2026: the same window everywhere) -->
		<button
			v-if="manageOnly && invoiceHistory"
			@click="handleMenuClick('invoice-history')"
			class="w-12 h-12 rounded-lg flex items-center justify-center transition-all relative group text-gray-600 hover:bg-gray-100 hover:text-gray-900"
			:title="__('Invoice History')"
			data-test="rail-invoice-history"
		>
			<!-- //// Neoffice — the icon the till's rail gives its invoices -->
			<FeatherIcon name="file-text" class="w-5 h-5" />
			<div
				class="absolute start-full ms-2 px-2 py-1 bg-gray-900 text-white text-xs rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-50"
			>
				{{ __("Invoice History") }}
			</div>
		</button>

		<!-- //// Neoffice — added block: the sidebar entries upstream POSNext has no feature behind. -->
		<!-- //// Cash In/Out is always there (6c598630, 2026-03-28, Journal Entry Templates); Cards, -->
		<!-- //// Product Options and Workflows (60d432a2, 2026-03-23), Tips (c4460c61, 2026-03-29) -->
		<!-- //// and Reservations (ebc3ecc5, 2026-03-29) are gated on the restaurant store, so a -->
		<!-- //// retail till keeps upstream's bare sidebar. -->
		<!-- Cash In/Out -->
		<button
			v-if="!manageOnly"
			@click="handleMenuClick('cash-entry')"
			:class="[
				'w-12 h-12 rounded-lg flex items-center justify-center transition-all relative group',
				activeMenu === 'cash-entry'
					? 'bg-orange-100 text-orange-600'
					: 'text-gray-600 hover:bg-gray-100 hover:text-gray-900',
			]"
			:title="__('Cash In/Out')"
		>
			<FeatherIcon name="dollar-sign" class="w-5 h-5" />
			<div
				class="absolute start-full ms-2 px-2 py-1 bg-gray-900 text-white text-xs rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-50"
			>
				{{ __("Cash In/Out") }}
			</div>
		</button>

		<!-- Restaurant section (only in restaurant mode) -->
		<template v-if="isRestaurantMode">
			<!-- Divider -->
			<div class="w-8 border-t border-gray-200 my-1"></div>

			<!-- Cards / Menu -->
			<!-- //// Neoffice — each restaurant entry shows to whoever the server lets manage it (restaurant_can, NeoResto lot 1, task 3) -->
			<button
				v-if="restaurantCan.manage_cards"
				@click="handleMenuClick('cards')"
				:class="[
					'w-12 h-12 rounded-lg flex items-center justify-center transition-all relative group',
					activeMenu === 'cards'
						? 'bg-amber-100 text-amber-600'
						: 'text-gray-600 hover:bg-gray-100 hover:text-gray-900',
				]"
				:title="__('Cards')"
			>
				<FeatherIcon name="list" class="w-5 h-5" />
				<div
					class="absolute start-full ms-2 px-2 py-1 bg-gray-900 text-white text-xs rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-50"
				>
					{{ __("Cards") }}
				</div>
			</button>

			<!-- Menus -->
			<!-- //// Neoffice — the menus at a fixed price, an entry of their own beside the cards: they are on no card (22.12.2026) -->
			<button
				v-if="restaurantCan.manage_menus"
				@click="handleMenuClick('menus')"
				data-test="rail-menus"
				:class="[
					'w-12 h-12 rounded-lg flex items-center justify-center transition-all relative group',
					activeMenu === 'menus'
						? 'bg-amber-100 text-amber-600'
						: 'text-gray-600 hover:bg-gray-100 hover:text-gray-900',
				]"
				:title="__('Menus')"
			>
				<svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24" aria-hidden="true">
					<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7" />
				</svg>
				<div
					class="absolute start-full ms-2 px-2 py-1 bg-gray-900 text-white text-xs rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-50"
				>
					{{ __("Menus") }}
				</div>
			</button>

			<!-- Product Options -->
			<!-- //// Neoffice — for whoever may manage the option groups (restaurant_can.manage_options) -->
			<button
				v-if="restaurantCan.manage_options"
				@click="handleMenuClick('options')"
				:class="[
					'w-12 h-12 rounded-lg flex items-center justify-center transition-all relative group',
					activeMenu === 'options'
						? 'bg-teal-100 text-teal-600'
						: 'text-gray-600 hover:bg-gray-100 hover:text-gray-900',
				]"
				:title="__('Product Options')"
			>
				<FeatherIcon name="sliders" class="w-5 h-5" />
				<div
					class="absolute start-full ms-2 px-2 py-1 bg-gray-900 text-white text-xs rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-50"
				>
					{{ __("Product Options") }}
				</div>
			</button>

			<!-- Workflows -->
			<!-- //// Neoffice — for whoever may manage the preparation workflows (restaurant_can.manage_workflows); it is named « Stations and flows » since 21.12.2026, the screen it opens on the management page -->
			<button
				v-if="restaurantCan.manage_workflows"
				@click="handleMenuClick('workflows')"
				:class="[
					'w-12 h-12 rounded-lg flex items-center justify-center transition-all relative group',
					activeMenu === 'workflows'
						? 'bg-cyan-100 text-cyan-600'
						: 'text-gray-600 hover:bg-gray-100 hover:text-gray-900',
				]"
				:title="__('Stations and flows')"
			>
				<FeatherIcon name="git-branch" class="w-5 h-5" />
				<div
					class="absolute start-full ms-2 px-2 py-1 bg-gray-900 text-white text-xs rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-50"
				>
					<!-- //// Neoffice — the one place where the flow of a station is set (21.12.2026) -->
					{{ __("Stations and flows") }}
				</div>
			</button>

			<!-- Tips -->
			<!-- //// Neoffice — and for whoever may read the tips (restaurant_can.view_tips) -->
			<button
				v-if="isTipsEnabled && restaurantCan.view_tips"
				@click="handleMenuClick('tips')"
				:class="[
					'w-12 h-12 rounded-lg flex items-center justify-center transition-all relative group',
					activeMenu === 'tips'
						? 'bg-pink-100 text-pink-600'
						: 'text-gray-600 hover:bg-gray-100 hover:text-gray-900',
				]"
				:title="__('Tips')"
			>
				<FeatherIcon name="heart" class="w-5 h-5" />
				<div
					class="absolute start-full ms-2 px-2 py-1 bg-gray-900 text-white text-xs rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-50"
				>
					{{ __("Tips") }}
				</div>
			</button>

			<!-- Reservations -->
			<button
				v-if="isRestaurantMode"
				@click="handleMenuClick('reservations')"
				:class="[
					'w-12 h-12 rounded-lg flex items-center justify-center transition-all relative group',
					activeMenu === 'reservations'
						? 'bg-blue-100 text-blue-600'
						: 'text-gray-600 hover:bg-gray-100 hover:text-gray-900',
				]"
				:title="__('Reservations')"
			>
				<FeatherIcon name="calendar" class="w-5 h-5" />
				<div
					class="absolute start-full ms-2 px-2 py-1 bg-gray-900 text-white text-xs rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-50"
				>
					{{ __("Reservations") }}
				</div>
			</button>
		</template>

		<!-- Spacer to push settings to bottom -->
		<div class="flex-1"></div>

		<!-- //// Neoffice — the tasks between colleagues (neoffice_theme/tasks): the drawer of the desk opens over the sale, and the badge says how -->
		<!-- //// many tasks are waited for today. Shown to an account that has tasks (composables/useTasks.js). -->
		<button
			v-if="tasksOffered"
			@click="openTasks()"
			class="w-12 h-12 rounded-lg flex items-center justify-center transition-all relative group text-gray-600 hover:bg-gray-100 hover:text-gray-900"
			:title="__('Tasks')"
			:aria-label="__('Tasks')"
			data-test="rail-tasks"
		>
			<!-- //// Neoffice — the icon of the tasks, and how many are waited for -->
			<FeatherIcon name="check-square" class="w-5 h-5" />
			<span
				v-if="tasksWaited > 0"
				class="absolute -top-1 -end-1 min-w-[20px] h-5 px-1.5 rounded-full bg-orange-500 text-gray-900 text-[11px] font-bold flex items-center justify-center"
				data-test="rail-tasks-count"
			>
				{{ tasksWaited > 99 ? "99+" : tasksWaited }}
			</span>
			<div
				class="absolute start-full ms-2 px-2 py-1 bg-gray-900 text-white text-xs rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-50"
			>
				{{ __("Tasks") }}
			</div>
		</button>

		<!-- Divider -->
		<div class="w-8 border-t border-gray-200 my-2"></div>

		<!-- Settings -->
		<!-- //// Neoffice — a till's settings are its managers' (product owner, 30.10.2026): the entry shows to whoever the server lets save them (restaurant_can.manage_till_settings) -->
		<!-- //// and, on a restaurant till, to the restaurant's manager, for the restaurant's tabs (NeoResto lot 1, task 13) -->
		<button
			v-if="canOpenSettings"
			@click="handleMenuClick('settings')"
			:class="[
				'w-12 h-12 rounded-lg flex items-center justify-center transition-all relative group',
				activeMenu === 'settings'
					? 'bg-gray-100 text-gray-900'
					: 'text-gray-600 hover:bg-gray-100 hover:text-gray-900',
			]"
			:title="__('Settings')"
		>
			<FeatherIcon name="settings" class="w-5 h-5" />
			<div
				class="absolute start-full ms-2 px-2 py-1 bg-gray-900 text-white text-xs rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-50"
			>
				{{ __("Settings") }}
			</div>
		</button>
	</div>
</template>

<script setup>
import { FeatherIcon } from "frappe-ui";
//// Neoffice — computed and the restaurant store: the sidebar has to hide its restaurant
//// entries on a retail till (60d432a2, 2026-03-23 "restaurant sidebar buttons for Cards,
//// Product Options, Workflows"). Upstream only needs ref here.
import { ref, computed } from "vue";
import { useRestaurantStore } from "@/stores/restaurant";
//// Neoffice — the till's settings say whether the company runs promotions (lot 10 of neoffice-maintenance#2961)
import { usePOSSettingsStore } from "@/stores/posSettings";
//// Neoffice — the tasks between colleagues, whose drawer is the theme's (neoffice_theme/tasks)
import { useTasks } from "@/composables/useTasks";

//// Neoffice — restaurant store, which drives the visibility of the entries added above
//// (60d432a2, 2026-03-23). Upstream POSNext has no restaurant mode.
const restaurantStore = useRestaurantStore();
const emit = defineEmits(["menu-clicked"]);
//// Neoffice — whether this account has tasks, how many wait today, and the way to them
const { offered: tasksOffered, waited: tasksWaited, openTasks } = useTasks();

defineProps({
	canAccessProductManagement: {
		type: Boolean,
		default: false,
	},
	//// Neoffice — the day's appointments of a salon: whether the till collects them, whether the list is open, and how many wait (NeoSalon, step 2, lot G4)
	appointmentsEnabled: { type: Boolean, default: false },
	appointmentsOpen: { type: Boolean, default: false },
	appointmentsToCollect: { type: Number, default: 0 },
	//// Neoffice — the management screen (/manage): the rail without what only a sale needs (asked on 19.12.2026)
	manageOnly: { type: Boolean, default: false },
	//// Neoffice — whether the person reads the invoice history there: the till's manager (asked on 27.12.2026)
	invoiceHistory: { type: Boolean, default: false },
});

const activeMenu = ref("");
//// Neoffice — gates for the added sidebar entries: restaurant mode for Cards, Product
//// Options, Workflows and Reservations (60d432a2, 2026-03-23), and the tips toggle of
//// Restaurant Settings for the Tips panel (c4460c61, 2026-03-29 "record guest tips in
//// Restaurant Tip + Tips panel in POS sidebar").
const isRestaurantMode = computed(() => restaurantStore.isEnabled);
const isTipsEnabled = computed(() => restaurantStore.tipsEnabled);
//// Neoffice — what the user may manage of the restaurant, as the server told the till (NeoResto lot 1, task 3): an
//// entry he may not use is not shown, and the server refuses its writes whatever the till shows.
const restaurantCan = computed(() => restaurantStore.can || {});
//// Neoffice — the company said « No » to « Do you run promotions? » in the welcome of its spaces (neoffice_theme,
//// lot 10 of neoffice-maintenance#2961, product owner 23.11: « Oui, aussi à la caisse »), as the server tells the
//// till: nothing said, the key of the welcome off, or no answer yet, and the entry is upstream's.
const posSettingsStore = usePOSSettingsStore();
const promotionsSaidNo = computed(() => Boolean(posSettingsStore.settings?.promotions_said_no));
//// Neoffice — who opens the till's settings: its manager, and on a restaurant till whoever may write ITS restaurant
//// (the server shows him the restaurant's tabs only, NeoResto lot 1, task 13). Both are the server's rights for
//// this till (manage_till_settings, manage_restaurant_settings): a right on some restaurant is not this one's.
const canOpenSettings = computed(
	() =>
		Boolean(restaurantCan.value.manage_till_settings) ||
		Boolean(isRestaurantMode.value && restaurantCan.value.manage_restaurant_settings)
);

function handleMenuClick(menuItem) {
	activeMenu.value = menuItem;
	emit("menu-clicked", menuItem);
}
</script>

<!-- //// Neoffice — on the management page (no sale, nothing to hurry) the rail writes the name of each entry beside its icon, as the mock-up of
     21.12.2026 shows: the tooltip of the till's rail becomes the label. The till's own rail is untouched (icons only, name on hover). -->
<style scoped>
.neo-labelled {
	align-items: stretch;
	padding-inline: 10px;
}
.neo-labelled > button {
	width: 100%;
	justify-content: flex-start;
	gap: 10px;
	padding-inline: 12px;
}
.neo-labelled > button > div.absolute {
	position: static;
	opacity: 1;
	background: transparent;
	color: inherit;
	padding: 0;
	margin: 0;
	font-size: 13px;
	font-weight: 600;
	pointer-events: none;
}
.neo-labelled > div.border-t {
	width: 100%;
}
</style>

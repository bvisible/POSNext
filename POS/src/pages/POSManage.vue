<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The restaurant's management screen, opened from the desk's settings (asked on 19.12.2026:
	     « pouvoir faire des choses là-dedans sans devoir ouvrir la caisse »). It is the till's side rail and the panels behind it (floor plan,
	     cards, options, workflows, items, offers, tips, settings) with no shift to open and nothing to sell: the same panels as the till's, not copies. -->
	<div class="flex h-screen min-h-0 flex-col bg-[var(--neo-bg)]" data-test="manage-screen">
		<!-- //// Neoffice — on a phone the two buttons go under the name of the restaurant: side by side they push the page past the screen -->
		<header class="flex flex-none flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-gray-200 bg-white px-4 py-2.5">
			<h1 class="font-display text-[22px] leading-tight text-[#141414]">{{ title }}</h1>
			<div class="flex flex-none items-center gap-2">
				<!-- //// Neoffice — the rail is not drawn below 1024 px: a manager on a tablet or a phone opens the invoice history from here (asked on 27.12.2026) -->
				<button
					v-if="historyTills.length"
					type="button"
					data-test="manage-invoice-history"
					class="inline-flex h-10 items-center rounded-[10px] border border-gray-300 bg-white px-3 text-sm font-semibold text-[#141414] active:bg-gray-100 lg:hidden"
					@click="handleMenuClick('invoice-history')"
				>
					{{ __("Invoice History") }}
				</button>
				<a
					href="/app/resto"
					data-test="manage-back"
					class="inline-flex h-10 items-center rounded-[10px] bg-[#141414] px-4 text-sm font-bold text-[#FFFDF8] active:bg-[#2b2b2b]"
				>
					{{ __("Back to the office") }}
				</a>
			</div>
		</header>

		<div v-if="state === 'loading'" class="flex flex-1 items-center justify-center text-sm text-gray-500">{{ __("Loading...") }}</div>
		<div v-else-if="state === 'none'" data-test="manage-none" class="flex flex-1 items-center justify-center px-6 text-center text-sm text-gray-600">
			{{ __("No restaurant till is set up for your account yet.") }}
		</div>

		<div v-else class="flex min-h-0 flex-1 overflow-hidden">
			<ManagementSlider :can-access-product-management="canAccessProductManagement" manage-only :invoice-history="historyTills.length > 0" @menu-clicked="handleMenuClick" />
			<main class="min-w-0 flex-1 overflow-hidden">
				<!-- //// Neoffice — « Edit the floor plan » is a button of the plan's line here (asked on 21.12.2026) -->
				<FloorPlanEditor edit-button @table-selected="() => {}" />
			</main>
		</div>

		<template v-if="state === 'ready'">
			<PromotionManagement v-model="showPromotionManagement" :pos-profile="profile.pos_profile" :company="profile.company" :currency="profile.currency" />
			<ProductManagement v-model="showProductManagement" :pos-profile="profile.pos_profile" :company="profile.company" :currency="profile.currency" />
			<POSSettings v-model="showPOSSettings" :pos-profile="profile.pos_profile" :current-warehouse="profile.warehouse" :initial-tab="settingsInitialTab" @open-card="openCardEditor" />
			<!-- //// Neoffice — the workflows entry opens « Stations and flows », the one screen of the service's flow (21.12.2026) -->
			<ServiceFlowEditor v-if="showWorkflowEditor" v-model="showWorkflowEditor" />
			<ProductOptionsEditor v-if="showProductOptionsEditor" v-model="showProductOptionsEditor" @options-updated="restaurantStore.fetchModifierGroups()" />
			<CardEditor
				v-if="showCardEditor"
				v-model="showCardEditor"
				:initial-card="cardEditorCard"
				:pos-profile="profile.pos_profile"
				:company="profile.company"
				:currency="profile.currency"
				@cards-updated="restaurantStore.fetchWhatTheCardsOffer()"
				@open-settings="openSettingsTab"
			/>
			<!-- //// Neoffice — the menus, an entry of the rail of their own: they are on no card (22.12.2026) -->
			<MenuEditorDialog v-if="showMenuEditor" @close="showMenuEditor = false" />
			<TipsPanel :show="showTipsPanel" @close="showTipsPanel = false" />
			<ReservationDialog :show="showReservationDialog" @close="showReservationDialog = false" />
			<!-- //// Neoffice — the till's own window, where its manager corrects how a ticket was paid without opening a session (asked on 27.12.2026). No return
			     there: it takes money out of a drawer, and there is none here. -->
			<InvoiceHistoryDialog
				v-if="historyOpened"
				v-model="showInvoiceHistory"
				v-model:pos-profile="historyTill"
				:tills="historyTills.map((till) => till.pos_profile)"
				:currency="historyCurrency"
				:allow-return="false"
				@view-invoice="viewTicket"
				@print-invoice="printTicket"
			/>
			<InvoiceDetailDialog
				v-if="historyOpened"
				v-model="showTicket"
				:invoice-name="ticketOnView"
				:pos-profile="historyTill"
				:currency="historyCurrency"
				@print-invoice="printTicket"
			/>
		</template>
	</div>
</template>

<script setup>
import { call } from "frappe-ui";
import { computed, nextTick, onMounted, ref } from "vue";
import ManagementSlider from "@/components/pos/ManagementSlider.vue";
import FloorPlanEditor from "@/components/pos/FloorPlanEditor.vue";
import CardEditor from "@/components/restaurant/CardEditor.vue";
import MenuEditorDialog from "@/components/restaurant/MenuEditorDialog.vue";
import ProductOptionsEditor from "@/components/restaurant/ProductOptionsEditor.vue";
import ReservationDialog from "@/components/restaurant/ReservationDialog.vue";
import TipsPanel from "@/components/restaurant/TipsPanel.vue";
//// Neoffice — « Stations and flows » replaces the workflows' list on this page (21.12.2026)
import ServiceFlowEditor from "@/components/restaurant/ServiceFlowEditor.vue";
import InvoiceDetailDialog from "@/components/invoices/InvoiceDetailDialog.vue";
import InvoiceHistoryDialog from "@/components/sale/InvoiceHistoryDialog.vue";
import ProductManagement from "@/components/sale/ProductManagement.vue";
import PromotionManagement from "@/components/sale/PromotionManagement.vue";
import POSSettings from "@/components/settings/POSSettings.vue";
import { usePOSSettingsStore } from "@/stores/posSettings";
import { useRestaurantStore } from "@/stores/restaurant";
import { useToast } from "@/composables/useToast";
import { printInvoiceByName } from "@/utils/printInvoice";

const posSettingsStore = usePOSSettingsStore();
const restaurantStore = useRestaurantStore();

// loading, ready (a restaurant till was found and its settings are read), none (no till for this account)
const state = ref("loading");
const profile = ref({});
const title = computed(() => restaurantStore.restaurantName || __("Manage the restaurant"));

// Whoever sees the screen is let manage the items: the server refuses a write it does not allow
const canAccessProductManagement = computed(() => true);

const showPromotionManagement = ref(false);
const showProductManagement = ref(false);
const showPOSSettings = ref(false);
const settingsInitialTab = ref("");
const showWorkflowEditor = ref(false);
const showProductOptionsEditor = ref(false);
const showCardEditor = ref(false);
const cardEditorCard = ref("");
const showMenuEditor = ref(false);
const showTipsPanel = ref(false);
const showReservationDialog = ref(false);

function openSettingsTab(tab) {
	settingsInitialTab.value = tab || "";
	showPOSSettings.value = true;
}

function openCardEditor(card) {
	cardEditorCard.value = card || "";
	showCardEditor.value = true;
}

//// Neoffice — the invoice history of the tills the person manages (asked on 27.12.2026): the window opens on the till of this page, and one of
//// several is chosen in it. It is mounted at its first opening, closed, then opened: it reads its list when it opens.
const historyTills = computed(() => profile.value.history_tills || []);
const historyTill = ref("");
const historyCurrency = computed(
	() =>
		historyTills.value.find((till) => till.pos_profile === historyTill.value)?.currency ||
		profile.value.currency
);
const historyOpened = ref(false);
const showInvoiceHistory = ref(false);
const showTicket = ref(false);
const ticketOnView = ref("");
const { showError } = useToast();

async function openInvoiceHistory() {
	historyOpened.value = true;
	await nextTick();
	showInvoiceHistory.value = true;
}

function viewTicket(invoice) {
	ticketOnView.value = invoice.name;
	showTicket.value = true;
}

// Printed where the person is, by the browser: the till's own printer stands beside the till
async function printTicket(invoice) {
	try {
		await printInvoiceByName(invoice.name);
	} catch (error) {
		console.warn("[Manage] the ticket could not be printed", error);
		showError(__("The ticket could not be printed."));
	}
}

// The rail's entries, as the till's page answers them (the ones a sale needs are not on this rail)
function handleMenuClick(item) {
	if (item === "promotions") showPromotionManagement.value = true;
	else if (item === "product-management") showProductManagement.value = true;
	else if (item === "settings") openSettingsTab("");
	else if (item === "cards") openCardEditor("");
	else if (item === "menus") showMenuEditor.value = true;
	else if (item === "options") showProductOptionsEditor.value = true;
	else if (item === "workflows") showWorkflowEditor.value = true;
	else if (item === "tips") showTipsPanel.value = true;
	else if (item === "reservations") showReservationDialog.value = true;
	else if (item === "invoice-history") openInvoiceHistory();
}

onMounted(async () => {
	try {
		const found = await call("pos_next.api.restaurant_manage.get_manage_profile");
		if (!found?.pos_profile) {
			state.value = "none";
			return;
		}
		profile.value = found;
		historyTill.value = found.pos_profile;
		await posSettingsStore.loadSettings(found.pos_profile);
		await restaurantStore.fetchFromNetwork();
		state.value = "ready";
	} catch (error) {
		console.warn("[Manage] the management screen could not be prepared", error);
		state.value = "none";
	}
});
</script>

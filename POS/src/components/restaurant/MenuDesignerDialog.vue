<template>
	<!-- //// Neoffice — added file (no upstream equivalent). Designs the printed menu: design -->
	<!-- //// template, fonts, cover page, which cards and which product-option groups appear, and -->
	<!-- //// a live preview rendered from the very HTML the PDF is built from. A retail till like -->
	<!-- //// upstream POSNext has no menu to print. (b6e757dd, 2026-03-26 "add menu PDF generator -->
	<!-- //// with badges"; cf0d5410 makes the preview use the PDF's own HTML, 96398f9f fixes an -->
	<!-- //// infinite reactivity loop that crashed the tab with OOM, fe2fcc72 renames "template" -->
	<!-- //// to "design" because Jinja owns that name, eedb9d4c and ec29f5fa and fbc34f38 the -->
	<!-- //// selectable option groups.) -->
	<Transition name="fade">
		<div
			v-if="show"
			class="fixed inset-0 bg-black bg-opacity-60 z-[400]"
			@click.self="$emit('close')"
		>
			<div class="fixed inset-0 flex items-center justify-center p-4">
				<div
					class="w-full h-full max-w-[98vw] max-h-[98vh] bg-white rounded-xl shadow-2xl overflow-hidden flex flex-col"
				>
					<!-- Header -->
					<div
						class="flex items-center justify-between px-6 py-3 border-b bg-gradient-to-r from-purple-50 to-indigo-50 flex-shrink-0"
					>
						<div class="flex items-center gap-3">
							<h2 class="text-lg font-bold text-gray-800">
								{{ __("Menu Designer") }}
							</h2>
							<span class="text-sm text-gray-500">{{ cardName }}</span>
							<!-- //// Neoffice — the sheets of the printed card (which groups on which page) -->
							<button
								type="button"
								class="ml-3 px-3 py-1 text-xs rounded-lg border transition-colors"
								:class="
									sheetsOpen
										? 'bg-purple-100 border-purple-400 text-purple-700'
										: 'bg-white border-gray-300 hover:border-gray-400'
								"
								data-test="open-sheets"
								@click="sheetsOpen = !sheetsOpen"
							>
								{{ __("Sheets") }}
							</button>
						</div>
						<button @click="$emit('close')" class="text-gray-400 hover:text-gray-600">
							<svg
								class="w-6 h-6"
								fill="none"
								stroke="currentColor"
								viewBox="0 0 24 24"
							>
								<path
									stroke-linecap="round"
									stroke-linejoin="round"
									stroke-width="2"
									d="M6 18L18 6M6 6l12 12"
								/>
							</svg>
						</button>
					</div>

					<!-- Content -->
					<div class="flex-1 flex overflow-hidden">
						<!-- Loading -->
						<div v-if="loading" class="flex-1 flex items-center justify-center">
							<div
								class="animate-spin rounded-full h-8 w-8 border-b-2 border-purple-600"
							></div>
						</div>

						<template v-else>
							<!-- //// Neoffice — the sheets: beside the preview, which follows every move -->
							<div v-if="sheetsOpen" class="w-80 flex-shrink-0 border-r overflow-hidden">
								<MenuSheetsPanel
									:summary="sheetsSummary"
									@update:sheets="onSheetsUpdate"
									@update:hidden="onHiddenUpdate"
								/>
							</div>
							<!-- Preview (70%) - renders same HTML as PDF -->
							<div class="flex-1 overflow-hidden">
								<MenuPreview
									:card-name="cardName"
									:card-names="selectedCardNames"
									:template-name="selectedTemplateName"
									:overrides="allOverrides"
									:refresh-key="previewRefreshKey"
								/>
							</div>

							<!-- Settings (30%) -->
							<div class="w-80 flex-shrink-0 border-l overflow-hidden">
								<MenuSettings
									:templates="templates"
									:current-template="activeTemplate"
									:card-name="cardName"
									:cards="cards"
									:save-status="saveStatus"
									:pdf-status="pdfStatus"
									@update:config="onConfigUpdate"
									@generate-pdf="onGeneratePdf"
									@export-file="onExportFile"
									@save-design="onSaveDesign"
								/>
							</div>
						</template>
					</div>
				</div>
			</div>
		</div>
	</Transition>
</template>

<script setup>
import { ref, computed, onMounted, watch } from "vue";
import MenuPreview from "./MenuPreview.vue";
import MenuSettings from "./MenuSettings.vue";
import MenuSheetsPanel from "./MenuSheetsPanel.vue";
import { call } from "@/utils/apiWrapper";
//// Neoffice — the CSRF token of the page for the raw fetches below (the cookie they read does not exist): utils/csrf.js
import { currentCSRFToken } from "@/utils/csrf";

const props = defineProps({
	show: { type: Boolean, default: false },
	cardName: { type: String, required: true },
	cards: { type: Array, default: () => [] },
});

defineEmits(["close"]);

const loading = ref(true);
const templates = ref([]);
const selectedCardNames = ref([]);
const extraCardData = ref({});
const previewData = ref({
	card: {},
	categories: [],
	design: {},
	currency: "CHF",
	company_logo: "",
});
const configOverrides = ref({});
// //// Neoffice — the arrangement of the groups on the sheets ([{ groups: [label], columns }]; empty = the server packs them)
// //// Neoffice — open from the start: nobody looks for a small button to find that the sheets can be arranged
const sheetsOpen = ref(true);
const sheetsSpec = ref([]);
const sheetsSummary = ref({ sheets: [], groups: [] });
// //// Neoffice — the groups left off the printed card
const hiddenGroups = ref([]);
const allOverrides = computed(() => ({
	...configOverrides.value,
	sheets: sheetsSpec.value,
	hidden_groups: hiddenGroups.value,
}));
const selectedTemplateName = ref("");
const previewRefreshKey = ref(0);
// Button feedback status: null | 'saving' | 'saved' | 'error'
const saveStatus = ref(null);
const pdfStatus = ref(null);

const activeTemplate = computed(() => {
	const base = previewData.value.design || {};
	// Collect option groups from all selected cards
	const extraGroups = Object.values(extraCardData.value).flatMap((d) => d.option_groups || []);
	return {
		...base,
		...configOverrides.value,
		option_groups: previewData.value.option_groups || [],
		extra_option_groups: extraGroups,
		// The QR code of the public menu prints only where that menu is on (told with the card's data)
		menu_qr_available: !!previewData.value.menu_qr,
		// The menu of the day prints only when a menu is sold today (told with the card's data)
		daily_menu_available: (previewData.value.daily_menus || []).length > 0,
	};
});

// Combine categories from main card + extra selected cards
const allCategories = computed(() => {
	const main = previewData.value.categories || [];
	const extras = Object.values(extraCardData.value).flatMap((d) => d.categories || []);
	return [...main, ...extras];
});

async function loadData() {
	loading.value = true;
	try {
		const [previewRes, templatesRes] = await Promise.all([
			call("pos_next.api.menu_pdf.get_menu_preview_data", {
				card_name: props.cardName,
			}),
			call("pos_next.api.menu_pdf.get_design_templates"),
		]);

		previewData.value = previewRes || previewData.value;
		templates.value = templatesRes || [];
		selectedCardNames.value = [props.cardName];

		// The sheets the card was saved with
		const savedSheets = previewData.value.design?.sheets;
		sheetsSpec.value = Array.isArray(savedSheets) ? savedSheets : [];
		const savedHidden = previewData.value.design?.hidden_groups;
		hiddenGroups.value = Array.isArray(savedHidden) ? savedHidden : [];

		// Restore saved template selection
		if (previewData.value.design?.name) {
			selectedTemplateName.value = previewData.value.design.name;
		}
	} catch (e) {
		console.error("Failed to load menu designer data:", e);
		showError(__("Failed to load menu data"));
	} finally {
		loading.value = false;
	}
}

function onHiddenUpdate(list) {
	hiddenGroups.value = list;
	previewRefreshKey.value++;
}

function onSheetsUpdate(spec) {
	sheetsSpec.value = spec;
	previewRefreshKey.value++;
}

// How the groups lie on the sheets and how full each is: asked of the server, which also prints them
let sheetsTimer = null;
async function loadSheetsSummary() {
	if (!sheetsOpen.value) return;
	try {
		const many = selectedCardNames.value.length > 1;
		sheetsSummary.value =
			(await call("pos_next.api.menu_pdf.get_menu_sheets", {
				card_name: props.cardName,
				card_names: many ? JSON.stringify(selectedCardNames.value) : undefined,
				template_name: selectedTemplateName.value || "",
				overrides: JSON.stringify(allOverrides.value),
			})) || sheetsSummary.value;
	} catch (e) {
		console.error("Failed to load the sheets:", e);
	}
}
watch(
	[sheetsOpen, selectedTemplateName, selectedCardNames, () => JSON.stringify(allOverrides.value)],
	() => {
		clearTimeout(sheetsTimer);
		sheetsTimer = setTimeout(loadSheetsSummary, 250);
	},
	{ deep: true },
);

function onConfigUpdate(newConfig) {
	// If template changed, update the base design
	if (newConfig.template_name && newConfig.template_name !== previewData.value.design?.name) {
		const tpl = templates.value.find((t) => t.name === newConfig.template_name);
		if (tpl) {
			previewData.value = { ...previewData.value, design: { ...tpl } };
		}
	}

	// Update selected cards for multi-card preview
	if (newConfig.selected_cards) {
		selectedCardNames.value = newConfig.selected_cards;
		loadExtraCards(newConfig.selected_cards);
	}

	const { template_name, selected_cards, ...overrides } = newConfig;
	if (template_name) {
		selectedTemplateName.value = template_name;
	}
	configOverrides.value = overrides;
	// Refresh preview with new settings
	previewRefreshKey.value++;
}

async function loadExtraCards(cardNames) {
	const newExtras = {};
	for (const name of cardNames) {
		if (name === props.cardName) continue;
		if (extraCardData.value[name]) {
			newExtras[name] = extraCardData.value[name];
			continue;
		}
		try {
			const data = await call("pos_next.api.menu_pdf.get_menu_preview_data", {
				card_name: name,
			});
			newExtras[name] = data;
		} catch (e) {
			console.error("Failed to load extra card:", name, e);
		}
	}
	extraCardData.value = newExtras;
}

async function onSaveDesign() {
	saveStatus.value = "saving";
	try {
		const csrfToken = await currentCSRFToken();
		const response = await fetch("/api/method/pos_next.api.menu_pdf.save_card_design", {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"X-Frappe-CSRF-Token": csrfToken,
			},
			body: JSON.stringify({
				card_name: props.cardName,
				template_name: activeTemplate.value?.name || "",
				overrides: JSON.stringify(allOverrides.value),
			}),
		});
		const data = await response.json();
		if (data?.message?.status === "ok") {
			saveStatus.value = "saved";
		} else {
			saveStatus.value = "error";
		}
	} catch (e) {
		console.error("Failed to save design:", e);
		saveStatus.value = "error";
	}
	setTimeout(() => {
		saveStatus.value = null;
	}, 2500);
}

async function onGeneratePdf({ card_names, template_name, overrides, paper_format }) {
	pdfStatus.value = "generating";
	try {
		const isMulti = card_names.length > 1;
		const method = isMulti
			? "pos_next.api.menu_pdf.generate_multi_card_pdf"
			: "pos_next.api.menu_pdf.generate_menu_pdf";

		// Serialize overrides safely (avoid double-encoding reactive Vue objects)
		const safeOverrides = JSON.stringify({
			...Object.fromEntries(
				Object.entries(overrides || {}).filter(([k]) => k !== "selected_cards")
			),
			// //// Neoffice — the sheets are printed too
			sheets: sheetsSpec.value,
			hidden_groups: hiddenGroups.value,
		});
		const args = isMulti
			? {
					card_names: JSON.stringify(card_names),
					template_name,
					overrides: safeOverrides,
					paper_format,
			  }
			: {
					card_name: card_names[0],
					template_name,
					overrides: safeOverrides,
					paper_format,
			  };

		// Use POST + blob download (GET returns 404 on Frappe whitelisted methods)
		const csrfToken = await currentCSRFToken();
		const response = await fetch(`/api/method/${method}`, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"X-Frappe-CSRF-Token": csrfToken,
			},
			body: JSON.stringify(args),
		});

		if (!response.ok) {
			throw new Error(`HTTP ${response.status}`);
		}

		const blob = await response.blob();
		const blobUrl = URL.createObjectURL(blob);
		const a = document.createElement("a");
		a.href = blobUrl;
		a.download = `menu_${card_names[0].replace(/ /g, "_")}.pdf`;
		a.click();
		URL.revokeObjectURL(blobUrl);

		pdfStatus.value = "done";
	} catch (e) {
		console.error("PDF generation failed:", e);
		pdfStatus.value = "error";
	}
	setTimeout(() => {
		pdfStatus.value = null;
	}, 3000);
}

//// Neoffice — the card as an Excel or Word file: the same sheets, groups and dishes as the PDF, to lay out by hand
async function onExportFile({ file_format, template_name, overrides }) {
	try {
		const safeOverrides = JSON.stringify({
			...Object.fromEntries(Object.entries(overrides || {}).filter(([k]) => k !== "selected_cards")),
			sheets: sheetsSpec.value,
			hidden_groups: hiddenGroups.value,
		});
		const csrfToken = await currentCSRFToken();
		const response = await fetch("/api/method/pos_next.api.menu_pdf.export_menu_file", {
			method: "POST",
			headers: { "Content-Type": "application/json", "X-Frappe-CSRF-Token": csrfToken },
			body: JSON.stringify({
				card_name: props.cardName,
				file_format,
				template_name,
				overrides: safeOverrides,
			}),
		});
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		const blobUrl = URL.createObjectURL(await response.blob());
		const link = document.createElement("a");
		link.href = blobUrl;
		link.download = `menu_${props.cardName.replace(/ /g, "_")}.${file_format}`;
		link.click();
		URL.revokeObjectURL(blobUrl);
	} catch (e) {
		console.error("Menu export failed:", e);
	}
}

onMounted(() => {
	if (props.cardName) loadData();
});
</script>

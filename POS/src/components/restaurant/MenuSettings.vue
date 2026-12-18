<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The settings pane of the menu -->
	<!-- //// designer: design template, 15 Google fonts, header on or off, which cards and which -->
	<!-- //// product-option groups to include, and the per-item overrides that feed the PDF. -->
	<!-- //// Upstream POSNext has no menu designer. (b6e757dd, 2026-03-26 "add menu PDF -->
	<!-- //// generator with badges"; 0d7b3d06 fonts and the Moderne Minimaliste default, -->
	<!-- //// eedb9d4c selectable option groups, 45cca680 removes the double margins and emits -->
	<!-- //// the config after the overrides.) -->
	<div class="h-full flex flex-col bg-white">
		<!-- Header -->
		<div class="px-4 py-3 border-b bg-gradient-to-r from-purple-50 to-indigo-50 flex-shrink-0">
			<h3 class="font-bold text-sm text-gray-800">{{ __("Menu Settings") }}</h3>
		</div>

		<div class="flex-1 overflow-y-auto p-4 space-y-4">
			<!-- Template selector -->
			<div>
				<label class="text-xs font-semibold text-gray-600 uppercase tracking-wide">{{
					__("Template")
				}}</label>
				<select
					v-model="selectedTemplate"
					@change="onTemplateChange"
					class="mt-1 w-full px-3 py-2 border rounded-lg text-sm bg-white"
				>
					<option v-for="t in templates" :key="t.name" :value="t.name">
						{{ t.template_name }}
					</option>
				</select>
			</div>

			<!-- Fonts -->
			<div>
				<label
					class="text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1 block"
					>{{ __("Fonts") }}</label
				>
				<div class="space-y-2">
					<div>
						<span class="text-[10px] text-gray-500">{{ __("Title") }}</span>
						<select
							v-model="config.font_header"
							@change="emitUpdate"
							class="w-full px-2 py-1.5 border rounded-lg text-sm bg-white"
							:style="{ fontFamily: config.font_header }"
						>
							<option
								v-for="f in fontOptions"
								:key="f"
								:value="f"
								:style="{ fontFamily: f }"
							>
								{{ f }}
							</option>
						</select>
					</div>
					<div>
						<span class="text-[10px] text-gray-500">{{ __("Body") }}</span>
						<select
							v-model="config.font_body"
							@change="emitUpdate"
							class="w-full px-2 py-1.5 border rounded-lg text-sm bg-white"
							:style="{ fontFamily: config.font_body }"
						>
							<option
								v-for="f in fontOptions"
								:key="f"
								:value="f"
								:style="{ fontFamily: f }"
							>
								{{ f }}
							</option>
						</select>
					</div>
				</div>
			</div>

			<!-- Display toggles -->
			<div>
				<label
					class="text-xs font-semibold text-gray-600 uppercase tracking-wide mb-2 block"
					>{{ __("Display") }}</label
				>
				<div class="space-y-2">
					<label class="flex items-center gap-2 text-sm cursor-pointer">
						<input
							type="checkbox"
							v-model="config.show_header"
							class="rounded"
							@change="emitUpdate"
						/>
						{{ __("Header / Title") }}
					</label>
					<label class="flex items-center gap-2 text-sm cursor-pointer">
						<input
							type="checkbox"
							v-model="config.show_descriptions"
							class="rounded"
							@change="emitUpdate"
						/>
						{{ __("Descriptions") }}
					</label>
					<!-- //// Neoffice — where the text under a dish comes from -->
					<p v-if="config.show_descriptions" class="ml-6 text-xs text-gray-500">
						{{ __("The text under a dish is its article's description: write it in the card editor, on the dish.") }}
					</p>
					<label class="flex items-center gap-2 text-sm cursor-pointer">
						<input
							type="checkbox"
							v-model="config.show_allergens"
							class="rounded"
							@change="emitUpdate"
						/>
						{{ __("Allergens & Badges") }}
					</label>
					<label class="flex items-center gap-2 text-sm cursor-pointer">
						<input
							type="checkbox"
							v-model="config.show_options"
							class="rounded"
							@change="onToggleOptions"
						/>
						{{ __("Product Options") }}
					</label>
					<!-- Option group selector -->
					<div
						v-if="config.show_options && availableOptionGroups.length > 0"
						class="ml-6 mt-1 space-y-1"
					>
						<label
							v-for="group in availableOptionGroups"
							:key="group"
							class="flex items-center gap-2 text-xs text-gray-500 cursor-pointer"
						>
							<input
								type="checkbox"
								:value="group"
								v-model="selectedOptionGroups"
								class="rounded"
								@change="emitUpdate"
							/>
							{{ group }}
						</label>
					</div>
					<label class="flex items-center gap-2 text-sm cursor-pointer">
						<input
							type="checkbox"
							v-model="config.show_images"
							class="rounded"
							@change="emitUpdate"
						/>
						{{ __("Item Images") }}
					</label>
					<!-- //// Neoffice — the QR code of the public menu at the foot of the printed card. It prints only where the -->
					<!-- //// restaurant's public menu is on, so the option says so where it would otherwise do nothing. -->
					<label class="flex items-center gap-2 text-sm cursor-pointer">
						<input
							type="checkbox"
							v-model="config.show_menu_qr"
							class="rounded"
							@change="emitUpdate"
						/>
						{{ __("Menu QR code") }}
					</label>
					<!-- //// Neoffice — where the QR code stands: at the foot of the card, or in a corner of its head (asked 18.12.2026) -->
					<label v-if="config.show_menu_qr" class="ml-6 flex flex-col gap-1 text-xs text-gray-600">
						{{ __("QR code position") }}
						<select
							v-model="config.qr_position"
							class="w-full px-2 py-1 pr-8 border rounded-lg text-sm bg-white"
							data-test="qr-position"
							@change="emitUpdate"
						>
							<option value="foot">{{ __("At the foot") }}</option>
							<option value="top_right">{{ __("Top right") }}</option>
							<option value="top_left">{{ __("Top left") }}</option>
						</select>
					</label>
					<p
						v-if="config.show_menu_qr && !menuQrAvailable"
						class="ml-6 text-xs text-amber-700"
					>
						{{
							__(
								"The public menu is off, so no QR code is printed. Tick « Public menu (QR) » in the restaurant's settings."
							)
						}}
					</p>
					<!-- //// Neoffice — the menus sold today, with their dishes of today, under the head of the printed card -->
					<label class="flex items-center gap-2 text-sm cursor-pointer">
						<input
							type="checkbox"
							v-model="config.show_daily_menu"
							class="rounded"
							@change="emitUpdate"
						/>
						{{ __("Menu of the day") }}
					</label>
					<!-- //// Neoffice — the title and footer text on the sheets after the first (asked 18.12.2026) -->
					<label class="flex items-center gap-2 text-sm cursor-pointer" data-test="running-title">
						<input
							type="checkbox"
							:checked="!config.hide_running_title"
							class="rounded"
							@change="
								config.hide_running_title = !$event.target.checked;
								emitUpdate();
							"
						/>
						{{ __("Title on the following sheets") }}
					</label>
					<p
						v-if="config.show_daily_menu && !dailyMenuAvailable"
						class="ml-6 text-xs text-amber-700"
					>
						{{
							__(
								"No menu is sold today, so nothing is printed. The menus are edited from the card editor."
							)
						}}
					</p>
				</div>
			</div>

			<!-- Price alignment -->
			<div>
				<label
					class="text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1 block"
					>{{ __("Price Alignment") }}</label
				>
				<div class="flex gap-1">
					<button
						v-for="opt in ['right', 'inline', 'dotted']"
						:key="opt"
						@click="
							config.price_alignment = opt;
							emitUpdate();
						"
						class="px-3 py-1.5 text-xs rounded-lg border transition-colors capitalize"
						:class="
							config.price_alignment === opt
								? 'bg-purple-100 border-purple-400 text-purple-700'
								: 'border-gray-200 hover:border-gray-300'
						"
					>
						{{ __(opt) }}
					</button>
				</div>
			</div>

			<!-- //// Neoffice — the columns are set per sheet in the Sheets panel; `config.columns` stays as the default of a sheet -->

			<!-- Paper format -->
			<div>
				<label
					class="text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1 block"
					>{{ __("Paper Format") }}</label
				>
				<select
					v-model="config.paper_format"
					@change="emitUpdate"
					class="w-full px-3 py-2 border rounded-lg text-sm bg-white"
				>
					<option value="A4 Portrait">A4 Portrait</option>
					<option value="A4 Landscape">A4 Landscape</option>
					<option value="A3">A3</option>
					<option value="Custom">{{ __("Custom") }}</option>
				</select>
			</div>

			<!-- //// Neoffice — the size of the printed text (asked 18.12.2026: « un endroit pour choisir la taille des polices ») -->
			<div data-test="menu-text-size">
				<label
					class="text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1 block"
					>{{ __("Text size") }}</label
				>
				<div class="flex flex-wrap gap-1">
					<button
						v-for="size in textSizes"
						:key="size.value"
						type="button"
						class="px-2.5 h-8 text-xs rounded-lg border transition-colors"
						:class="
							config.font_scale === size.value
								? 'bg-purple-100 border-purple-400 text-purple-700'
								: 'border-gray-200 hover:border-gray-300'
						"
						:data-test="'text-size-' + size.value"
						@click="
							config.font_scale = size.value;
							emitUpdate();
						"
					>
						{{ size.label }}
					</button>
				</div>
			</div>

			<!-- //// Neoffice — the colour of the page, saved with the card's design (asked 18.12.2026); empty = the theme's own -->
			<div data-test="menu-background">
				<label
					class="text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1 block"
					>{{ __("Background colour") }}</label
				>
				<div class="flex items-center gap-2">
					<input
						type="color"
						:value="config.color_background || '#ffffff'"
						class="h-8 w-12 rounded border border-gray-200 cursor-pointer"
						data-test="background-colour"
						@input="
							config.color_background = $event.target.value;
							emitUpdate();
						"
					/>
					<button
						v-if="config.color_background"
						type="button"
						class="px-2.5 h-8 text-xs rounded-lg border border-gray-200 hover:border-gray-300"
						data-test="background-colour-reset"
						@click="
							config.color_background = '';
							emitUpdate();
						"
					>
						{{ __("Theme colour") }}
					</button>
				</div>
			</div>

			<!-- //// Neoffice — the space between two dishes (asked 18.12.2026: tighter to make a full sheet fit, looser when there is room) -->
			<div data-test="menu-line-spacing">
				<label
					class="text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1 flex justify-between"
				>
					<span>{{ __("Line spacing") }}</span>
					<span class="normal-case tabular-nums">{{ config.line_spacing }} %</span>
				</label>
				<input
					type="range"
					min="30"
					max="150"
					step="10"
					v-model.number="config.line_spacing"
					class="w-full"
					data-test="line-spacing"
					@input="emitUpdate"
				/>
			</div>

			<!-- //// Neoffice — the margins of the printed page, in millimetres (there was no way to set them) -->
			<div data-test="menu-margins">
				<label
					class="text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1 block"
					>{{ __("Margins (mm)") }}</label
				>
				<div class="grid grid-cols-2 gap-2">
					<label
						v-for="side in marginSides"
						:key="side"
						class="flex items-center justify-between gap-2 text-[11px] text-gray-500"
					>
						{{ marginLabels[side] }}
						<input
							v-model.number="config['margin_' + side]"
							type="number"
							min="5"
							max="60"
							class="w-16 px-2 py-1 border rounded-lg text-sm text-gray-800"
							:data-test="'margin-' + side"
							@input="emitUpdate"
							@change="clampMargin(side)"
						/>
					</label>
				</div>
			</div>

			<!-- Header & Footer text -->
			<div>
				<label
					class="text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1 block"
					>{{ __("Header Text") }}</label
				>
				<input
					v-model="config.header_text"
					type="text"
					class="w-full px-3 py-1.5 border rounded-lg text-sm"
					:placeholder="__('Leave empty to use card name')"
					@input="emitUpdate"
				/>
			</div>
			<div>
				<label
					class="text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1 block"
					>{{ __("Footer Text") }}</label
				>
				<input
					v-model="config.footer_text"
					type="text"
					class="w-full px-3 py-1.5 border rounded-lg text-sm"
					:placeholder="__('e.g. All our products are fresh')"
					@input="emitUpdate"
				/>
			</div>

			<!-- Multi-card selector -->
			<div v-if="cards.length > 1">
				<label
					class="text-xs font-semibold text-gray-600 uppercase tracking-wide mb-2 block"
					>{{ __("Cards to Include") }}</label
				>
				<div class="space-y-1.5">
					<label
						v-for="card in cards"
						:key="card.name"
						class="flex items-center gap-2 text-sm cursor-pointer"
					>
						<input
							type="checkbox"
							:value="card.name"
							v-model="selectedCards"
							class="rounded"
						/>
						{{ cardLabel(card) }}
					</label>
				</div>
			</div>

			<!-- //// Neoffice — the « Cover page with logo » box is gone: it was wired to nothing (no cover page exists) so ticking or unticking it changed nothing (18.12.2026). The logo, title and card name are the « Header / Title » box above. -->
		</div>

		<!-- Action buttons -->
		<div class="px-4 py-3 border-t flex-shrink-0 space-y-2">
			<button
				@click="$emit('save-design')"
				:disabled="saveStatus === 'saving'"
				class="w-full px-4 py-2 text-sm font-medium rounded-lg transition-colors"
				:class="saveStatusClass"
			>
				{{ saveLabel }}
			</button>
			<button
				@click="generatePdf"
				:disabled="pdfStatus === 'generating'"
				class="w-full px-4 py-2.5 text-white text-sm font-medium rounded-lg disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
				:class="pdfButtonClass"
			>
				<div
					v-if="pdfStatus === 'generating'"
					class="animate-spin rounded-full h-4 w-4 border-b-2 border-white"
				></div>
				<svg
					v-else-if="pdfStatus === 'done'"
					class="w-4 h-4"
					fill="none"
					stroke="currentColor"
					viewBox="0 0 24 24"
				>
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						stroke-width="2"
						d="M5 13l4 4L19 7"
					/>
				</svg>
				<svg v-else class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						stroke-width="2"
						d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
					/>
				</svg>
				{{ pdfLabel }}
			</button>
			<!-- //// Neoffice — the card as a file the restaurant can lay out itself: Excel (one worksheet a sheet) or Word -->
			<div class="flex gap-2">
				<button
					type="button"
					data-test="export-xlsx"
					@click="emit('export-file', { file_format: 'xlsx', template_name: selectedTemplate, overrides: { ...config } })"
					class="flex-1 px-3 py-2 text-sm font-medium rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50"
				>
					{{ __("Export to Excel") }}
				</button>
				<button
					type="button"
					data-test="export-docx"
					@click="emit('export-file', { file_format: 'docx', template_name: selectedTemplate, overrides: { ...config } })"
					class="flex-1 px-3 py-2 text-sm font-medium rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50"
				>
					{{ __("Export to Word") }}
				</button>
			</div>
		</div>
	</div>
</template>

<script setup>
import { ref, reactive, computed, watch, onMounted, onBeforeMount } from "vue";
import { cardLabel } from "@/utils/cardLabel";

const fontOptions = [
	"Inter",
	"Montserrat",
	"Playfair Display",
	"Forum",
	"Lora",
	"Merriweather",
	"Cormorant Garamond",
	"Libre Baskerville",
	"Raleway",
	"Oswald",
	"Cinzel",
	"Source Sans 3",
	"Nunito",
	"Caveat",
	"Dancing Script",
];

const props = defineProps({
	templates: { type: Array, default: () => [] },
	currentTemplate: { type: Object, default: () => ({}) },
	cardName: { type: String, default: "" },
	cards: { type: Array, default: () => [] },
	saveStatus: { type: String, default: null },
	pdfStatus: { type: String, default: null },
});

const emit = defineEmits(["update:config", "generate-pdf", "save-design", "export-file"]);

const selectedTemplate = ref("");
const selectedCards = ref([]);
const selectedOptionGroups = ref([]);

// Extract available option groups from preview data (all selected cards)
const availableOptionGroups = computed(() => {
	const groups = new Set();
	const tpl = props.currentTemplate;
	if (tpl?.option_groups) {
		tpl.option_groups.forEach((g) => groups.add(g));
	}
	// Also include groups from extra_option_groups (from additional cards)
	if (tpl?.extra_option_groups) {
		tpl.extra_option_groups.forEach((g) => groups.add(g));
	}
	return [...groups].sort();
});

// Whether the restaurant's public menu is on, so that a QR code can be printed (told by the server with the card's data)
const menuQrAvailable = computed(() => !!props.currentTemplate?.menu_qr_available);
const dailyMenuAvailable = computed(() => !!props.currentTemplate?.daily_menu_available);

function onToggleOptions() {
	// When toggling ON, keep existing selection (don't auto-select all)
	emitUpdate();
}

const saveLabel = computed(() => {
	if (props.saveStatus === "saving") return __("Saving...");
	if (props.saveStatus === "saved") return __("Saved!");
	if (props.saveStatus === "error") return __("Error!");
	return __("Save Settings");
});

const saveStatusClass = computed(() => {
	if (props.saveStatus === "saved") return "bg-green-100 text-green-700 border border-green-300";
	if (props.saveStatus === "error") return "bg-red-100 text-red-700 border border-red-300";
	if (props.saveStatus === "saving") return "bg-gray-200 text-gray-500";
	return "bg-gray-100 text-gray-700 hover:bg-gray-200";
});

const pdfLabel = computed(() => {
	if (props.pdfStatus === "generating") return __("Generating...");
	if (props.pdfStatus === "done") return __("PDF Downloaded!");
	if (props.pdfStatus === "error") return __("Error!");
	return __("Generate PDF");
});

const pdfButtonClass = computed(() => {
	if (props.pdfStatus === "generating") return "bg-purple-600 opacity-70";
	if (props.pdfStatus === "done") return "bg-green-600 hover:bg-green-700";
	if (props.pdfStatus === "error") return "bg-red-600 hover:bg-red-700";
	return "bg-purple-600 hover:bg-purple-700";
});

const config = reactive({
	font_header: "Montserrat",
	font_body: "Inter",
	show_header: true,
	show_descriptions: true,
	show_allergens: true,
	show_options: false,
	show_images: false,
	show_menu_qr: false,
	show_daily_menu: false,
	hide_running_title: false,
	qr_position: "foot",
	color_background: "",
	price_alignment: "right",
	columns: 1,
	paper_format: "A4 Portrait",
	custom_width_mm: 210,
	custom_height_mm: 297,
	margin_top: 20,
	margin_right: 20,
	margin_bottom: 20,
	margin_left: 20,
	// //// Neoffice — the size of the text, in percent of its normal size
	font_scale: 100,
	line_spacing: 100,
	header_text: "",
	footer_text: "",
});

const textSizes = [
	{ label: __("Small", null, "Menu text size"), value: 85 },
	{ label: __("Medium", null, "Menu text size"), value: 100 },
	{ label: __("Large", null, "Menu text size"), value: 120 },
	{ label: __("Very large"), value: 140 },
];
const marginSides = ["top", "bottom", "left", "right"];
//// Neoffice — a margin typed outside 5 to 60 mm (the field's own min and max only warn) is brought back to it
function clampMargin(side) {
	const key = "margin_" + side
	const value = Number(config[key])
	config[key] = Number.isFinite(value) && value !== 0 ? Math.min(Math.max(Math.round(value), 5), 60) : 20
	emitUpdate()
}
const marginLabels = {
	top: __("Top"),
	bottom: __("Bottom"),
	left: __("Left"),
	right: __("Right"),
};

// Load Google Fonts for preview in the font selector
onBeforeMount(() => {
	const families = fontOptions.map((f) => f.replace(/ /g, "+")).join("&family=");
	const link = document.createElement("link");
	link.rel = "stylesheet";
	link.href = `https://fonts.googleapis.com/css2?family=${families}&display=swap`;
	document.head.appendChild(link);
});

function onTemplateChange() {
	const tpl = props.templates.find((t) => t.name === selectedTemplate.value);
	if (tpl) {
		Object.assign(config, {
			font_header: tpl.font_header || "Montserrat",
			font_body: tpl.font_body || "Inter",
			show_header: true,
			show_descriptions: !!tpl.show_descriptions,
			show_allergens: !!tpl.show_allergens,
			show_options: !!tpl.show_options,
			show_images: !!tpl.show_images,
			show_menu_qr: !!tpl.show_menu_qr,
			show_daily_menu: !!tpl.show_daily_menu,
			hide_running_title: false,
			qr_position: "foot",
			color_background: "",
			price_alignment: tpl.price_alignment || "right",
			columns: tpl.columns || 1,
			paper_format: tpl.paper_format || "A4 Portrait",
			custom_width_mm: tpl.custom_width_mm || 210,
			custom_height_mm: tpl.custom_height_mm || 297,
			margin_top: tpl.margin_top || 20,
			margin_right: tpl.margin_right || 20,
			margin_bottom: tpl.margin_bottom || 20,
			margin_left: tpl.margin_left || 20,
			header_text: tpl.header_text || "",
			footer_text: tpl.footer_text || "",
		});
		emitUpdate();
	}
}

function emitUpdate() {
	emit("update:config", {
		template_name: selectedTemplate.value,
		selected_cards: selectedCards.value,
		selected_option_groups: selectedOptionGroups.value,
		...config,
	});
}

function generatePdf() {
	const cardsToGenerate =
		selectedCards.value.length > 1 ? selectedCards.value : [props.cardName];
	emit("generate-pdf", {
		card_names: cardsToGenerate,
		template_name: selectedTemplate.value,
		overrides: { ...config },
		paper_format: config.paper_format,
	});
}

// Initialize when templates arrive
let initialized = false;

watch(
	() => props.templates?.length,
	(len) => {
		if (initialized || !len) return;
		initialized = true;

		// Use saved template if available, otherwise default to "Moderne Minimaliste"
		const saved = props.currentTemplate;
		const savedName = saved?.name;
		const hasSaved = savedName && props.templates.find((t) => t.name === savedName);

		if (hasSaved) {
			selectedTemplate.value = savedName;
		} else {
			const modern = props.templates.find((t) => t.style_theme === "modern");
			selectedTemplate.value = modern?.name || props.templates[0]?.name || "";
		}

		if (selectedTemplate.value) {
			// Load template defaults (without emitting yet)
			const tpl = props.templates.find((t) => t.name === selectedTemplate.value);
			if (tpl) {
				Object.assign(config, {
					font_header: tpl.font_header || "Montserrat",
					font_body: tpl.font_body || "Inter",
					show_header: true,
					show_descriptions: !!tpl.show_descriptions,
					show_allergens: !!tpl.show_allergens,
					show_options: !!tpl.show_options,
					show_images: !!tpl.show_images,
					show_menu_qr: !!tpl.show_menu_qr,
					show_daily_menu: !!tpl.show_daily_menu,
					hide_running_title: false,
					qr_position: "foot",
					color_background: "",
					price_alignment: tpl.price_alignment || "right",
					columns: tpl.columns || 1,
					paper_format: tpl.paper_format || "A4 Portrait",
					custom_width_mm: tpl.custom_width_mm || 210,
					custom_height_mm: tpl.custom_height_mm || 297,
					margin_top: tpl.margin_top || 20,
					margin_right: tpl.margin_right || 20,
					margin_bottom: tpl.margin_bottom || 20,
					margin_left: tpl.margin_left || 20,
					header_text: tpl.header_text || "",
					footer_text: tpl.footer_text || "",
				});
			}
		}

		// Apply saved overrides on top of template defaults
		if (saved) {
			const overrideKeys = [
				"font_header",
				"font_body",
				"show_header",
				"show_descriptions",
				"show_allergens",
				"show_options",
				"show_images",
				"show_menu_qr",
				"show_daily_menu",
				"hide_running_title",
				"qr_position",
				"color_background",
				"price_alignment",
				"columns",
				"paper_format",
				"margin_top",
				"margin_right",
				"margin_bottom",
				"margin_left",
				"font_scale",
				"line_spacing",
				"header_text",
				"footer_text",
			];
			for (const key of overrideKeys) {
				if (saved[key] !== undefined && saved[key] !== null) {
					config[key] = saved[key];
				}
			}
			// Restore selected option groups (default: none selected)
			if (saved.selected_option_groups && Array.isArray(saved.selected_option_groups)) {
				selectedOptionGroups.value = saved.selected_option_groups;
			}
		}

		// Emit AFTER all overrides are applied
		emitUpdate();
	},
	{ immediate: true }
);

watch(selectedCards, () => {
	emitUpdate();
});

onMounted(() => {
	if (props.cardName) {
		selectedCards.value = [props.cardName];
	}
});
</script>

<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The menus printed apart from the card (22.12.2026): one page a menu, the dishes of the day chosen (today unless said: tomorrow's sheet is -->
	<!-- //// printed the evening before), A4 for the wall or A5 for the tables. It opens in a tab of the browser, from which any printer is chosen. -->
	<div data-test="menu-print" class="flex flex-wrap items-end gap-x-4 gap-y-3">
		<label class="block">
			<span class="mb-1 block text-[13px] font-bold text-[#524B41] dark:text-ds-sand-300">{{ __("For the day") }}</span>
			<input
				v-model="day"
				type="date"
				data-test="menu-print-day"
				class="h-10 rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white dark:bg-transparent px-3 text-[15px]"
			/>
		</label>
		<div v-for="choice in CHOICES" :key="choice.key" role="radiogroup" :aria-label="choice.label()">
			<span class="mb-1 block text-[13px] font-bold text-[#524B41] dark:text-ds-sand-300">{{ choice.label() }}</span>
			<div class="flex gap-2">
				<button
					v-for="option in choice.options"
					:key="option.value"
					type="button"
					role="radio"
					:aria-checked="String(asked[choice.key] === option.value)"
					:data-test="`menu-print-${option.value}`"
					:class="[
						'h-10 rounded-[10px] border px-4 text-[14px] font-medium',
						asked[choice.key] === option.value
							? 'border-[#141414] bg-[#141414] text-[#FFFDF8] dark:border-ds-paper dark:bg-ds-paper dark:text-ds-ink'
							: 'border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white dark:bg-transparent text-[#141414] dark:text-ds-paper hover:bg-black/5',
					]"
					@click="asked[choice.key] = option.value"
				>
					{{ option.label() }}
				</button>
			</div>
		</div>
		<div class="ms-auto flex gap-2">
			<button
				type="button"
				data-test="menu-print-cancel"
				class="h-10 rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white dark:bg-transparent px-4 text-[15px] font-medium text-[#141414] dark:text-ds-paper hover:bg-black/5"
				@click="emit('close')"
			>
				{{ __("Cancel") }}
			</button>
			<button
				type="button"
				data-test="menu-print-go"
				:disabled="busy || !day"
				class="h-10 rounded-[10px] bg-[#141414] dark:bg-ds-paper px-5 text-[15px] font-bold text-[#FFFDF8] dark:text-ds-ink disabled:opacity-40"
				@click="print"
			>
				{{ __("Print") }}
			</button>
		</div>
		<p v-if="problem" data-test="menu-print-problem" class="m-0 w-full text-[13px] text-red-700 dark:text-ds-danger">{{ problem }}</p>
	</div>
</template>

<script setup>
import { reactive, ref } from "vue";
import { useRestaurantStore } from "@/stores/restaurant";
import { currentCSRFToken } from "@/utils/csrf";
import { parseError } from "@/utils/errorHandler";

const props = defineProps({
	// The menu open in the window, by the name of its document
	menu: { type: String, default: "" },
});
const emit = defineEmits(["close"]);
const restaurantStore = useRestaurantStore();

const CHOICES = [
	{
		key: "which",
		label: () => __("Menus"),
		options: [
			{ value: "this", label: () => __("This menu") },
			{ value: "all", label: () => __("All those of the day") },
		],
	},
	{
		key: "paper",
		label: () => __("Paper"),
		options: [
			{ value: "A4", label: () => "A4" },
			{ value: "A5", label: () => "A5" },
		],
	},
];
const asked = reactive({ which: "this", paper: "A4" });

// The day of the till, not that of Greenwich: a sheet printed at half past midnight is today's
function localDay() {
	const now = new Date();
	const two = (value) => String(value).padStart(2, "0");
	return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}
const day = ref(localDay());
const busy = ref(false);
const problem = ref("");

async function print() {
	if (busy.value) return;
	busy.value = true;
	problem.value = "";
	// The tab is opened in the tap itself: a browser lets a page open one then, not after a wait for the server
	const tab = window.open("", "_blank");
	try {
		const response = await fetch("/api/method/pos_next.api.menu_pdf.print_menus", {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"X-Frappe-CSRF-Token": await currentCSRFToken(),
			},
			body: JSON.stringify({
				...restaurantStore.ofTheRestaurant(),
				menus: asked.which === "this" ? [props.menu] : undefined,
				day: day.value,
				paper: asked.paper,
			}),
		});
		if (!response.ok) throw await response.json().catch(() => ({}));
		const url = URL.createObjectURL(await response.blob());
		if (tab) tab.location.href = url;
		else {
			// No tab could be opened (a browser that refuses pop-ups): the file is saved instead
			const link = document.createElement("a");
			link.href = url;
			link.download = `menu_${day.value}.pdf`;
			link.click();
		}
		setTimeout(() => URL.revokeObjectURL(url), 60000);
	} catch (error) {
		tab?.close();
		problem.value = (error?._server_messages && parseError(error).message) || __("The menus could not be printed.");
	} finally {
		busy.value = false;
	}
}
</script>

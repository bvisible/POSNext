<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The « portions » of a product in the card editor (NeoResto lot 1, Daniel, 02.11.2026: -->
	<!-- //// « sur la carte, tous les produits ont cette option-là: quand on l'active, on peut mettre une quantité »). The kitchen counts the portions it -->
	<!-- //// makes; a product whose stock is managed is counted by its stock. The quantity made today is set at once by its button (it is the kitchen's count, not the card's); ticking or -->
	<!-- //// unticking the box is a change of the panel like the others: the panel's « Save » lights up and saves it (product owner, 13.12.2026: « quand on décoche la gestion de quantité, -->
	<!-- //// ça ne propose pas d'enregistrer »). -->
	<div data-test="item-portions">
		<label class="text-[10px] font-bold text-gray-500 uppercase tracking-wider">{{
			__("Portions")
		}}</label>
		<p
			v-if="state.managed_by_stock"
			class="mt-1 text-[10px] text-gray-500"
			data-test="portions-by-stock"
		>
			{{
				__("The stock of this product is managed: its stock counts it, not its portions.")
			}}
		</p>
		<div v-else class="mt-1 space-y-1.5">
			<label class="flex items-center gap-2 text-xs text-gray-700">
				<input
					type="checkbox"
					data-test="portions-counted"
					:checked="counted"
					:disabled="busy"
					@change="counted = $event.target.checked"
				/>
				{{ __("Count the portions the kitchen makes") }}
			</label>
			<div v-if="counted" class="space-y-1">
				<form class="flex items-center gap-1.5" @submit.prevent="setMade">
					<input
						v-model="made"
						type="number"
						min="0"
						step="1"
						inputmode="numeric"
						data-test="portions-made"
						:placeholder="__('Made today')"
						class="w-24 rounded-md border border-gray-300 px-2 py-1 text-xs"
					/>
					<button
						type="submit"
						data-test="portions-set"
						:disabled="busy || made === '' || Number(made) < 0"
						class="rounded-md bg-gray-900 px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-40"
					>
						{{ __("Set") }}
					</button>
				</form>
				<p
					class="text-[10px]"
					:class="
						state.left !== null && state.left <= 0 ? 'text-red-600' : 'text-gray-500'
					"
					data-test="portions-left"
				>
					{{
						state.left === null
							? __("No portions announced today: nothing limits this product.")
							: state.left <= 0
							? __("Sold out")
							: __("{0} left", [state.left])
					}}
				</p>
			</div>
		</div>
	</div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { call } from "@/utils/apiWrapper";
import { useToast } from "@/composables/useToast";

//// Neoffice — `autoSave`: the menu editor has no « Save » of the product to wait for, so the box saves as soon as it is ticked or unticked (18.12.2026)
const props = defineProps({
	itemCode: { type: String, required: true },
	autoSave: { type: Boolean, default: false },
});
// `changed` says whether the box was ticked or unticked and not saved yet (the panel's « Save » saves it through `saveCounted`)
const emit = defineEmits(["changed"]);

const { showError } = useToast();
const state = ref({ counted: false, made: null, left: null, managed_by_stock: false });
const made = ref("");
const busy = ref(false);
// The box as the user left it: the saved state until it is touched
const counted = ref(false);
const changed = computed(
	() => !state.value.managed_by_stock && counted.value !== !!state.value.counted
);
watch(changed, (value) => {
	emit("changed", value);
	if (props.autoSave && value) save(counted.value, undefined);
});

function take(answer) {
	state.value = answer;
	counted.value = !!answer.counted;
	made.value = answer.made === null || answer.made === undefined ? "" : String(answer.made);
}

async function load() {
	try {
		take(await call("pos_next.api.portions.get_portion_setting", { item: props.itemCode }));
	} catch (error) {
		showError(error?.message || __("The portions could not be read"));
	}
}

/** Saves what the section holds; false when the server refused (the user was told, and the section shows what is saved). */
async function save(isCounted, quantity) {
	busy.value = true;
	try {
		take(
			await call("pos_next.api.portions.set_portions", {
				item: props.itemCode,
				counted: isCounted ? 1 : 0,
				made: quantity,
			})
		);
		return true;
	} catch (error) {
		showError(error?.message || __("The portions could not be saved"));
		await load();
		return false;
	} finally {
		busy.value = false;
	}
}

const saveCounted = () => save(counted.value, undefined);
const setMade = () => save(true, Number(made.value));
defineExpose({ saveCounted });

onMounted(load);
watch(() => props.itemCode, load);
</script>

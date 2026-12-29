<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The e-mail address of a customer who has none (29.12.2026, neoffice-maintenance#4341): whoever booked by telephone gave a name and a number only. -->
	<!-- //// Asked while they are there: on their card (CustomerBrief.vue) and in the window after a payment (POSSale.vue). The site words it, decides who is missing one and writes it on the file. -->
	<p
		v-if="noted"
		class="flex gap-1.5 text-start text-[13.5px]"
		role="status"
		data-test="address-noted"
	>
		<svg
			class="mt-0.5 h-4 w-4 flex-none text-[#c2723f]"
			fill="none"
			stroke="currentColor"
			stroke-width="1.75"
			stroke-linecap="round"
			stroke-linejoin="round"
			viewBox="0 0 24 24"
			aria-hidden="true"
		>
			<path d="m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7" />
			<rect x="2" y="4" width="20" height="16" rx="2" />
		</svg>
		<span class="min-w-0 break-words"><b>{{ words.noted }}</b> · {{ noted }}</span>
	</p>
	<form
		v-else
		class="rounded-xl border border-gray-200 px-3 pb-3 pt-2.5 text-start text-[13px] leading-snug text-gray-900 dark:border-gray-700 dark:text-gray-100"
		data-test="ask-address"
		novalidate
		@submit.prevent.stop="save"
	>
		<div class="flex gap-2">
			<svg
				class="mt-0.5 h-4 w-4 flex-none text-[#c2723f]"
				fill="none"
				stroke="currentColor"
				stroke-width="1.75"
				stroke-linecap="round"
				stroke-linejoin="round"
				viewBox="0 0 24 24"
				aria-hidden="true"
			>
				<path d="m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7" />
				<rect x="2" y="4" width="20" height="16" rx="2" />
			</svg>
			<span class="min-w-0"
				><b class="block font-bold">{{ words.title }}</b
				><span class="block text-gray-500 dark:text-gray-400">{{ words.note }}</span></span
			>
		</div>
		<div class="mt-2 flex gap-2">
			<input
				v-model="email"
				type="email"
				inputmode="email"
				autocomplete="off"
				autocapitalize="off"
				spellcheck="false"
				maxlength="140"
				class="min-h-[44px] w-full min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-3 text-base text-gray-900 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
				:aria-label="words.field"
				:placeholder="words.field"
				data-test="address-field"
				@keydown.stop
			/>
			<button
				type="submit"
				class="min-h-[44px] flex-none rounded-lg border border-gray-900 px-4 font-bold disabled:opacity-50 dark:border-gray-100"
				:disabled="saving || !email.trim()"
				data-test="address-save"
			>
				{{ words.save }}
			</button>
		</div>
		<p v-if="refused" class="mt-2 font-semibold text-red-800 dark:text-red-200" role="alert" data-test="address-refused">
			{{ refused }}
		</p>
	</form>
</template>

<script setup>
/** `words`: how the site asks for it (`{ title, note, field, save, noted }`). `target`: whose address it is, `{ invoice_name }` or `{ pos_profile, customer }`. */
import { ref, watch } from "vue";
import { call } from "@/utils/apiWrapper";
import { parseError } from "@/utils/errorHandler";

const props = defineProps({
	words: { type: Object, required: true },
	target: { type: Object, required: true },
});

const email = ref("");
const noted = ref("");
const refused = ref("");
const saving = ref(false);

// another customer, another address
watch(
	() => JSON.stringify(props.target),
	() => {
		email.value = noted.value = refused.value = "";
	}
);

async function save() {
	const given = email.value.trim();
	if (!given || saving.value) return;
	const asked = JSON.stringify(props.target);
	saving.value = true;
	refused.value = "";
	try {
		const answer = await call("pos_next.api.email.note_customer_address", { ...props.target, email: given });
		if (asked !== JSON.stringify(props.target)) return;
		// the address the file has: another one than what was typed when it was written meanwhile, and never one that was not saved
		noted.value = (answer?.message ?? answer)?.email || "";
		if (!noted.value) refused.value = __("Not Saved");
	} catch (error) {
		if (asked === JSON.stringify(props.target)) refused.value = parseError(error).message;
	} finally {
		saving.value = false;
	}
}
</script>

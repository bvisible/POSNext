<!--
  //// Neoffice — added file (no upstream equivalent). The question a till manager is asked at the closing when other sessions are open on
  //// the till: close them all at once, or only this one (asked on 26.12.2026: the banner at the top of the closing was passed by, and the
  //// phones that only take orders stayed open). It names each person and says whether their session holds money to count; nothing is closed
  //// by the answer, which only chooses what the closing window counts.
-->
<template>
	<Dialog :model-value="true" :options="{ title: __('Close everything at once?'), size: 'md' }" @update:model-value="(open) => !open && $emit('own')">
		<template #body-content>
			<div data-close-all-question class="flex flex-col gap-3">
				<ul class="divide-y divide-gray-100">
					<li
						v-for="person in others"
						:key="person.opening_shift"
						data-other-session
						class="flex items-center justify-between gap-3 py-2.5 text-sm"
					>
						<span class="font-medium text-gray-900">{{ person.full_name || person.user }}</span>
						<span v-if="holding[person.opening_shift] !== undefined" class="text-gray-500">
							{{ holding[person.opening_shift] ? __("a drawer to count") : __("nothing to count") }}
						</span>
					</li>
				</ul>
				<p v-if="allKnown" class="text-sm text-gray-600">
					{{ anyHolds ? __("You count their drawers too.") : __("You only count this till: the other sessions are closed with it.") }}
				</p>
				<div class="mt-1 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
					<button
						type="button"
						data-close-own
						class="rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-800 hover:bg-gray-50"
						@click="$emit('own')"
					>
						{{ __("Only this till") }}
					</button>
					<button
						ref="all"
						type="button"
						data-close-all
						class="rounded-lg bg-gray-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-gray-900 focus:ring-offset-2"
						@click="$emit('all')"
					>
						{{ __("Close all ({0})", [others.length + 1]) }}
					</button>
				</div>
			</div>
		</template>
	</Dialog>
</template>

<script setup>
import { Dialog } from "frappe-ui";
import { computed, nextTick, onMounted, ref } from "vue";
import { call } from "@/utils/apiWrapper";

const props = defineProps({
	posProfile: { type: String, required: true },
	// The other sessions open on the till: {opening_shift, full_name, user}
	others: { type: Array, required: true },
});
defineEmits(["all", "own"]);

// Whether each of them holds or should hold money, once the server has said it: until then only their names
const holding = ref({});
const allKnown = computed(() => props.others.every((person) => holding.value[person.opening_shift] !== undefined));
const anyHolds = computed(() => props.others.some((person) => holding.value[person.opening_shift]));
const all = ref(null);

onMounted(async () => {
	await nextTick();
	all.value?.focus();
	try {
		const answer = await call("pos_next.api.open_shifts.get_open_shifts_recap", { pos_profile: props.posProfile });
		const recap = answer?.message ?? answer;
		holding.value = Object.fromEntries(
			(recap?.shifts || []).map((shift) => [
				shift.opening_shift,
				(shift.payments || []).some((payment) => Number(payment.expected_amount) || Number(payment.opening_amount)),
			])
		);
	} catch {
		// The names are enough to answer
	}
});
</script>

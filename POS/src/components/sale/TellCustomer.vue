<template>
	<!-- //// Neoffice — added file (no upstream equivalent). How the customer is told that an appointment moves or is cancelled (30.12.2026): a box for each way the reservation says -->
	<!-- //// there is, ticked beforehand, and unticked for a customer who has already been told. Where nothing leaves, the cashier reads that before the button. -->
	<p v-if="!ways.length" class="rounded-xl bg-yellow-50 px-4 py-3 text-sm leading-snug text-yellow-800 dark:bg-yellow-400/15 dark:text-yellow-100" data-test="tell-nothing">{{ __("No message is sent, neither by e-mail nor by SMS: tell the customer yourself.") }}</p>
	<fieldset v-else>
		<legend class="sr-only">{{ __("Warn the customer") }}</legend>
		<label v-for="way in ways" :key="way" class="flex min-h-[44px] items-center gap-3 text-[15px] font-semibold text-gray-900 dark:text-gray-100">
			<input type="checkbox" :checked="ticked.includes(way)" :data-test="`tell-${way}`" class="h-5 w-5 rounded border-gray-400" @change="tick(way, $event.target.checked)" />
			{{ LABELS[way] }}
		</label>
		<p class="text-sm text-gray-500 dark:text-gray-400">{{ __("Untick if the customer has already been told.") }}</p>
	</fieldset>
</template>

<script setup>
/**
 * The boxes « Warn the customer by SMS » and « by e-mail » of an appointment. `v-model`: the ways left ticked, `["sms", "email"]` (utils/appointments.js,
 * `waysToTell` for those there are, `notifyFor` for what the server is asked).
 */
import { computed } from "vue"
import { waysToTell } from "@/utils/appointments"

const props = defineProps({ appointment: { type: Object, required: true } })
const ticked = defineModel({ type: Array, required: true })

const LABELS = { sms: __("Warn the customer by SMS"), email: __("Warn the customer by e-mail") }
const ways = computed(() => waysToTell(props.appointment))

function tick(way, on) {
	ticked.value = ways.value.filter((one) => (one === way ? on : ticked.value.includes(one)))
}
</script>

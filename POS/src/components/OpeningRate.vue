<!--
  //// Neoffice — added file (no upstream equivalent). The rate a session takes a currency at, in the opening window (asked on 21.12.2026,
  //// design validated on 22.12.2026): « 1 € = 0.93 CHF for this session ». A till manager changes a fixed rate here, for this till and from
  //// now on; a rate of the day comes by itself, and a cashier only reads it. The server decides both, and writes the rate on the session.
-->
<template>
	<div class="rounded-lg border border-gray-200 bg-gray-50 px-4 py-2.5" data-test="opening-rate">
		<div v-if="!editing" class="flex items-center justify-between gap-3">
			<div class="min-w-0 text-start">
				<p class="text-sm text-gray-600">
					<span class="font-semibold text-gray-900" data-test="opening-rate-said">{{ said }}</span>
					{{ __("for this session") }}
				</p>
				<p v-if="!rate.read" class="mt-0.5 text-xs text-amber-700" data-test="opening-rate-late">
					{{
						__("The rate of the day cannot be read: the last one known, {0} at {1}", [
							formatDate(rate.since),
							formatTime(rate.since),
						])
					}}
				</p>
			</div>
			<Button v-if="rate.may_change" variant="outline" data-test="opening-rate-change" @click="edit">
				{{ __("Change") }}
			</Button>
		</div>
		<form v-else class="flex flex-col gap-2" @submit.prevent="save" @keydown.esc.stop="editing = false">
			<div class="flex flex-wrap items-center gap-2">
				<label :for="fieldId" class="text-sm font-semibold text-gray-900">1&nbsp;{{ rate.symbol }} =</label>
				<div class="flex w-32 items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-1.5 focus-within:border-gray-900">
					<input
						:id="fieldId"
						ref="field"
						v-model="typed"
						type="text"
						inputmode="decimal"
						autocomplete="off"
						class="w-full min-w-0 border-0 bg-transparent p-0 text-base text-gray-900 focus:outline-none focus:ring-0"
						data-test="opening-rate-field"
						@keydown.enter.stop.prevent="save"
					/>
					<span class="text-sm text-gray-500">{{ rate.company_currency }}</span>
				</div>
				<div class="ms-auto flex gap-2">
					<Button type="button" variant="ghost" :disabled="saving" @click="editing = false">
						{{ __("Cancel") }}
					</Button>
					<Button
						type="submit"
						variant="outline"
						:disabled="saving || !isRate"
						data-test="opening-rate-save"
					>
						{{ __("Change the rate") }}
					</Button>
				</div>
			</div>
			<p v-if="far" class="text-start text-xs text-amber-700" data-test="opening-rate-far">
				{{ __("Far from the rate of the day ({0}). Check the number.", [sayRate(dayRate)]) }}
			</p>
			<p v-if="error" class="text-start text-xs text-red-700" data-test="opening-rate-error">{{ error }}</p>
		</form>
	</div>
</template>

<script setup>
import { Button } from "frappe-ui";
import { computed, nextTick, ref } from "vue";
import { useFormatters } from "../composables/useFormatters";
import { call } from "@/utils/apiWrapper";
import { isFarFrom, rateOf, sayExchange, sayRate } from "@/utils/cashDrawers";
import { failureSentence } from "@/utils/ticketCorrection";

const props = defineProps({
	// { currency, symbol, company_currency, rate, since, read, may_change } as currency_drawers.get_opening_rates gives it
	rate: { type: Object, required: true },
	posProfile: { type: String, required: true },
});
const emit = defineEmits(["changed"]);

const { formatDate, formatTime } = useFormatters();

const editing = ref(false);
const saving = ref(false);
const typed = ref("");
const dayRate = ref(null);
const error = ref("");
const field = ref(null);
const fieldId = computed(() => `opening-rate-${props.rate.currency}`);

const said = computed(() =>
	sayExchange({
		symbol: props.rate.symbol,
		rate: props.rate.rate,
		home: props.rate.company_currency,
	})
);
const isRate = computed(() => !Number.isNaN(rateOf(typed.value)));
const far = computed(() => isFarFrom(rateOf(typed.value), dayRate.value));

async function edit() {
	typed.value = sayRate(props.rate.rate);
	error.value = "";
	dayRate.value = null;
	editing.value = true;
	readTheDay();
	await nextTick();
	field.value?.select();
}

// What ERPNext says of today, to tell a slip (93 for 0.93); without it the number is simply not checked
async function readTheDay() {
	try {
		const answer = await call("pos_next.till_settings.currencies.get_till_currency_day_rate", {
			pos_profile: props.posProfile,
			currency: props.rate.currency,
		});
		dayRate.value = Number(answer?.message ?? answer) || null;
	} catch {
		dayRate.value = null;
	}
}

async function save() {
	if (saving.value || !isRate.value) return;
	saving.value = true;
	error.value = "";
	try {
		await call("pos_next.till_settings.currencies.set_till_currency_rate", {
			pos_profile: props.posProfile,
			currency: props.rate.currency,
			rate_source: "Fixed",
			rate: rateOf(typed.value),
		});
		editing.value = false;
		emit("changed");
	} catch (failure) {
		error.value = failureSentence(failure, __("The rate was not changed. Try again."));
	} finally {
		saving.value = false;
	}
}
</script>

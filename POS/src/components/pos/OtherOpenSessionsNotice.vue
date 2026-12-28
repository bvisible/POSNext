<!--
  //// Neoffice — added file (no upstream equivalent). The closing dialog names, at its top, the other sessions open on the till
  //// (18.12.2026): closing only one's own session leaves them open, and the button that closes every session sat in the footer,
  //// where nobody looks before the counting is done. Shown to a till manager only, and only when someone else is still open.
  //// It stays there while one counts, except under a phone's keyboard: it covered the amount being typed (28.12.2026).
-->
<template>
	<div
		v-if="others.length"
		data-other-sessions
		class="sticky [@media(max-height:480px)]:static top-0 z-10 flex flex-col gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 sm:flex-row sm:items-center sm:justify-between"
	>
		<div class="text-sm text-amber-900">
			<p class="font-semibold">{{ headline }}</p>
			<p>{{ names }}</p>
			<p class="text-xs text-amber-800">
				{{ __("Closing only yours leaves them open.") }}
			</p>
		</div>
		<Button variant="solid" data-close-all-sessions @click="$emit('close-all')">
			{{ __("Count and close all sessions") }}
		</Button>
	</div>
</template>

<script setup>
import { Button } from "frappe-ui";
import { computed, ref, watch } from "vue";
import { call } from "@/utils/apiWrapper";

const props = defineProps({
	posProfile: { type: String, default: "" },
	openingShift: { type: String, default: "" },
	canCloseAll: { type: Boolean, default: false },
});
//// Neoffice — `found`: the closing asks its till manager whether to close them all (26.12.2026).
const emit = defineEmits(["close-all", "found"]);

const roster = ref([]);

// One's own session is not "another": the notice is about the people one would leave open.
const others = computed(() => roster.value.filter((row) => row.opening_shift !== props.openingShift));
const headline = computed(() =>
	others.value.length === 1
		? __("1 other session is open on this till")
		: __("{0} other sessions are open on this till", [others.value.length]),
);
const names = computed(() => others.value.map((row) => row.full_name || row.user).join(", "));

async function read() {
	roster.value = [];
	if (!props.canCloseAll || !props.posProfile) return;
	try {
		const answer = await call("pos_next.api.open_shifts.get_open_shifts_roster", {
			pos_profile: props.posProfile,
		});
		roster.value = Array.isArray(answer) ? answer : [];
		if (others.value.length) emit("found", others.value);
	} catch {
		// The notice is a help: if the server refuses, the closing goes on as before.
		roster.value = [];
	}
}

watch(() => [props.posProfile, props.openingShift, props.canCloseAll], read, { immediate: true });
</script>

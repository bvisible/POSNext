<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The place of what the site's assistant says of a customer (23.12.2026): it opens with the card, at its height, and the text only fills it: nothing -->
	<!-- //// moves when it arrives. It says nothing the card does not say, and the card's own line (`fallback`) stands in when it stays silent. -->
	<div
		class="flex min-h-[96px] items-center gap-3 rounded-2xl bg-gray-100 px-4 py-3 text-[14.5px] leading-relaxed text-gray-900 max-md:min-h-[135px] dark:bg-gray-800 dark:text-gray-100"
		data-test="customer-sentence"
		:aria-busy="text === null"
	>
		<img :src="`${ORB}.svg`" alt="" class="h-7 w-7 flex-none dark:hidden" /><img
			:src="`${ORB}-dark.svg`"
			alt=""
			class="hidden h-7 w-7 flex-none dark:block"
		/>
		<span
			v-if="text === null"
			class="flex-1 space-y-2.5"
			aria-hidden="true"
			data-test="customer-sentence-waiting"
			><i class="block h-3 w-full rounded bg-gray-300 dark:bg-gray-600" /><i
				class="block h-3 w-3/5 rounded bg-gray-300 dark:bg-gray-600"
		/></span>
		<p v-else dir="auto" class="min-w-0 flex-1" aria-live="polite">{{ text || fallback }}</p>
	</div>
</template>

<script setup>
// The assistant's own icon, served by its app: there is a sentence only where that app is
const ORB = "/assets/nora/images/nora-orb";

defineProps({
	// null: asked, not answered yet; "": nothing to say
	text: { type: String, default: null },
	fallback: { type: String, default: "" },
});
</script>

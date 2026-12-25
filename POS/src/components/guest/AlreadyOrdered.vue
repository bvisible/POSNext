<template>
	<!-- //// Neoffice — added file (no upstream equivalent). A guest who sent his order without an answer, and has lowered it or taken a dish off since: the restaurant had it, and keeps it as it was -->
	<!-- //// sent (stores/guestOrder.js, `settle`). He read « Order sent! », and found on his bill what he no longer wanted (25.12.2026). On the page of a table's code and on the takeaway one. -->
	<div v-if="guestStore.alreadyOrdered.length" data-test="already-ordered" role="alertdialog" aria-modal="true" class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
		<div class="bg-white rounded-2xl shadow-xl w-full max-w-xs p-6 text-center">
			<h3 class="text-lg font-bold text-gray-900 mb-2">{{ __('Your order had already arrived') }}</h3>
			<p v-for="({ item_name, qty }, index) in guestStore.alreadyOrdered" :key="index" class="text-base font-semibold text-gray-900">{{ qty }} × {{ item_name }}</p>
			<p class="mt-2 text-sm text-gray-600">{{ __('To change it, please ask the staff.') }}</p>
			<button
				@click="guestStore.alreadyOrdered = []"
				class="mt-5 w-full min-h-[48px] bg-gray-900 dark:bg-[#f3f3f3] dark:text-[#171717] text-white font-semibold rounded-xl active:bg-gray-800 transition-colors touch-manipulation"
			>{{ __('OK') }}</button>
		</div>
	</div>
</template>

<script setup>
import { useOpensWhenTheSiteIsBack } from "@/composables/useOpensWhenTheSiteIsBack"
import { useGuestOrderStore } from "@/stores/guestOrder"

/** `arrived`: the site is back, and has the whole order as the guest wants it. */
const emit = defineEmits(["arrived"])
const guestStore = useGuestOrderStore()

useOpensWhenTheSiteIsBack(
	() => guestStore.unanswered,
	async () => {
		if ((await guestStore.refreshOrderStatus()) && !guestStore.cart.length && !guestStore.alreadyOrdered.length) emit("arrived")
	},
)
</script>

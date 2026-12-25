<template>
	<!-- //// Neoffice — added file (no upstream equivalent). What was taken without the network and has not left yet, said to the one who signs out (25.12.2026): it stays on this device, and goes only -->
	<!-- //// once somebody is signed in here again. It stops nobody. -->
	<p v-if="count" data-test="waits-for-the-network" class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
		{{ __("Waiting for the network on this device: {0}. They are sent once somebody signs in here.", [count]) }}
	</p>
</template>

<script setup>
defineProps({
	/** the sales and the orders of this device that the site does not have */
	count: { type: Number, default: 0 },
})
</script>

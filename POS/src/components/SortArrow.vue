<!--
  //// Neoffice — added file (no upstream equivalent). The arrow a sorted column title wears (20.12.2026): down for the biggest or newest first,
  //// turned up when the order is reversed. It is drawn, not written, so that the title's text stays the title.
-->
<template>
	<svg
		viewBox="0 0 24 24"
		class="h-3 w-3 shrink-0"
		:class="dir === 'asc' ? 'rotate-180' : ''"
		fill="none"
		stroke="currentColor"
		stroke-width="2.5"
		stroke-linecap="round"
		stroke-linejoin="round"
		aria-hidden="true"
	>
		<path d="m6 9 6 6 6-6" />
	</svg>
</template>

<script setup>
defineProps({ dir: { type: String, default: "desc" } });
</script>

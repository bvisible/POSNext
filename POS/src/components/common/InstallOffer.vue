<!-- //// Neoffice — added file (no upstream equivalent). The till offers to be installed: a small window in the middle of the screen, on every screen of the staff, a computer included (asked on 28.12.2026). -->
<!-- //// When it shows, and when it gives way: composables/useInstallOffer.js. What it says: InstallInvite.vue. It takes the place of upstream's banner for narrow screens (InstallAppBadge.vue). -->
<template>
	<div
		v-if="shown"
		data-test="install-offer"
		role="dialog"
		aria-modal="true"
		:aria-label="__('Install the till')"
		class="fixed inset-0 z-[var(--z-dialog-content,500)] flex items-center justify-center overflow-y-auto bg-black/40 p-4"
		@click.self="later"
	>
		<div class="my-auto w-full max-w-[380px] rounded-[18px] bg-[#FFFDF8] px-6 pb-6 pt-7 shadow-xl dark:bg-[#14161b]">
			<!-- Drawn again when the words of the person's language arrive, as the pages are (App.vue) -->
			<InstallInvite :key="translationVersion" :way="way" @later="later" @done="close" />
		</div>
	</div>
</template>

<script setup>
import InstallInvite from "@/components/common/InstallInvite.vue"
import { useInstallOffer } from "@/composables/useInstallOffer"
import { translationVersion } from "@/utils/translation"

const { shown, way, close, later } = useInstallOffer()
</script>

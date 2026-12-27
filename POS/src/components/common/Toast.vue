<template>
	<Teleport to="body">
		<!-- Bottom-start corner, away from the header icons; slides in from the start side -->
		<!-- //// Neoffice — on a phone it hangs under the header: at the bottom it lay over the button to press next, « Pay CHF 12.50 » (27.12.2026) -->
		<Transition :name="isRTL ? 'toast-slide-ltr' : 'toast-slide-rtl'">
			<!-- //// Neoffice — `pointer-events-auto` and `@pointerdown.stop`: over an open window a message was looked through. The window switches off the presses of the whole page (`pointer-events: none` -->
			<!-- //// on the body): a finger on « No more paper » recorded a payment on the button under it, and the cross did nothing. And a press beside a window closes it. (27.12.2026) -->
			<div
				v-if="showToast && toastNotification"
				class="pointer-events-auto fixed end-2 start-2 top-[60px] z-[9999] md:bottom-4 md:end-auto md:start-4 md:top-auto md:max-w-md"
				role="status"
				aria-live="polite"
				@pointerdown.stop
			>
				<!-- //// Neoffice — it goes at a tap anywhere on it: its cross is 16 px, and what comes next may be under it (27.12.2026) -->
				<div
					:class="[
						'rounded-lg shadow-xl p-4 flex items-start gap-3 cursor-pointer',
						toastStyles.container,
					]"
					@click="hideToast"
				>
					<div class="flex-shrink-0">
						<FeatherIcon
							:name="toastStyles.icon"
							:class="['w-5 h-5', toastStyles.iconColor]"
						/>
					</div>
					<div class="flex-1 min-w-0">
						<p :class="['text-sm font-semibold', toastStyles.titleColor]">
							{{ toastNotification.title }}
						</p>
						<p :class="['text-sm mt-1', toastStyles.messageColor]">
							{{ toastNotification.message }}
						</p>
					</div>
					<!-- //// Neoffice — it says what it does; its press is heard by the message, above -->
					<button type="button" class="flex-shrink-0" :aria-label="__('Close')">
						<FeatherIcon name="x" :class="['w-4 h-4', toastStyles.closeColor]" />
					</button>
				</div>
			</div>
		</Transition>
	</Teleport>
</template>

<script setup>
import { computed } from "vue";
import { useToast } from "@/composables/useToast";
import { useLocale } from "@/composables/useLocale";
import { FeatherIcon } from "frappe-ui";

const { toastNotification, showToast, hideToast } = useToast();
const { isRTL } = useLocale();

// Toast type to style mapping
const TOAST_TYPE_STYLES = {
	success: {
		container: "bg-green-50 border-s-4 border-green-500",
		icon: "check-circle",
		iconColor: "text-green-600",
		titleColor: "text-green-900",
		messageColor: "text-green-700",
		closeColor: "text-green-600 hover:text-green-900",
	},
	error: {
		container: "bg-red-50 border-s-4 border-red-500",
		icon: "x-circle",
		iconColor: "text-red-600",
		titleColor: "text-red-900",
		messageColor: "text-red-700",
		closeColor: "text-red-600 hover:text-red-900",
	},
	warning: {
		container: "bg-orange-50 border-s-4 border-orange-500",
		icon: "alert-circle",
		iconColor: "text-orange-600",
		titleColor: "text-orange-900",
		messageColor: "text-orange-700",
		closeColor: "text-orange-600 hover:text-orange-900",
	},
	info: {
		container: "bg-blue-50 border-s-4 border-blue-500",
		icon: "info",
		iconColor: "text-blue-600",
		titleColor: "text-blue-900",
		messageColor: "text-blue-700",
		closeColor: "text-blue-600 hover:text-blue-900",
	},
};

// Default styles fallback
const DEFAULT_STYLES = TOAST_TYPE_STYLES.info;

const toastStyles = computed(() => {
	if (!toastNotification.value) return DEFAULT_STYLES;
	return TOAST_TYPE_STYLES[toastNotification.value.type] || DEFAULT_STYLES;
});
</script>

<style scoped>
/* Common transition timing */
.toast-slide-ltr-enter-active,
.toast-slide-ltr-leave-active,
.toast-slide-rtl-enter-active,
.toast-slide-rtl-leave-active {
	transition: all 0.3s ease;
}

/* LTR: slide from right (end side) */
.toast-slide-ltr-enter-from,
.toast-slide-ltr-leave-to {
	opacity: 0;
	transform: translateX(100%);
}

/* RTL: slide from left (end side in RTL) */
.toast-slide-rtl-enter-from,
.toast-slide-rtl-leave-to {
	opacity: 0;
	transform: translateX(-100%);
}
</style>

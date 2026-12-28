<!--
  //// Neoffice — added file (no upstream equivalent). The till's wide drawer (20.12.2026), after the large drawer of the desk's window model
  //// (design system readme §6.18, « Fixed rules of placement »): a window wider than a question docks at the right, the height of the screen,
  //// the screen less 5 %, its left corners rounded; the room the screen leaves is at the left only, on the veil. One anatomy: the head at the
  //// top left (eyebrow, title, steps and « ← Back »), under it the tools that stay in place and the work that scrolls, and at the right one
  //// card, 12 px from the edges, as tall as the window, that says what the window is about and holds the foot with the ink action. Under 1 400 px
  //// of screen the card folds by itself to a strip (the cross and an arrow), the foot becomes a bar under the work, and the choice is kept for
  //// every drawer. Built on reka-ui's dialog like the till's other windows, so a window opened from it (a correction) stacks the same way.
  //// It sits at z 300: above the till's own bars (the install badge is 250) and under the till's dialogs (400 / 500, index.css), so a window opened
  //// from it (a correction, a print choice, an authorization) shows above it, whatever order they were opened in.
  //// How much of it is the card's depends on what the card is for (validated on 28.12.2026, on every device): a summary beside the work keeps its 320 px and folds; a card that is what one
  //// reads and acts on (`cardReads`: a ticket, a refund, a customer's history) takes 40 %, and has no room beside the work under 1 024 px, where one thing is shown at a time, as on a phone.
  //// Slots: `tools` (stays in place above the work), the default slot (the work, the only part that scrolls), `card`, `foot`.
-->
<template>
	<DialogRoot :open="modelValue" @update:open="(value) => emit('update:modelValue', value)">
		<DialogPortal>
			<DialogOverlay class="neo-drawer-veil fixed inset-0 z-[300] bg-black/45" :class="still ? 'neo-drawer-still' : ''" />
			<DialogContent
				ref="content"
				data-neo-drawer
				:aria-describedby="undefined"
				@escape-key-down="onEscape"
				@open-auto-focus="onOpenFocus"
				class="neo-drawer fixed inset-y-0 right-0 z-[300] flex overflow-hidden bg-white shadow-2xl outline-none max-md:w-screen max-md:flex-col md:rounded-l-[20px]"
				:class="[narrow ? 'w-[min(1000px,95vw)]' : 'w-[95vw]', still ? 'neo-drawer-still' : '', cardReads ? 'max-lg:flex-col' : '']"
			>
				<div class="flex min-h-0 min-w-0 flex-1 flex-col">
					<header class="shrink-0 px-5 pt-5 md:px-7">
						<button
							v-if="canGoBack"
							type="button"
							data-drawer-back
							class="relative mb-1 flex items-center gap-1 text-sm text-gray-600 before:absolute before:-inset-x-3 before:-inset-y-3.5 before:content-[''] hover:text-gray-900"
							@click="emit('back')"
						>
							<svg
								viewBox="0 0 24 24"
								class="h-4 w-4"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								stroke-linecap="round"
								stroke-linejoin="round"
								aria-hidden="true"
							>
								<path d="M19 12H5" />
								<path d="m12 19-7-7 7-7" />
							</svg>
							{{ backLabel || __("Back") }}
						</button>
						<p
							v-if="eyebrow"
							data-drawer-eyebrow
							class="text-[11px] font-semibold uppercase tracking-wider text-gray-500"
						>
							{{ eyebrow }}
						</p>
						<div class="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
							<DialogTitle
								as="h2"
								data-drawer-title
								class="text-xl font-semibold text-gray-900 md:text-2xl"
							>
								{{ title }}
							</DialogTitle>
							<ol v-if="steps.length" class="flex items-center gap-3" aria-label="">
								<li
									v-for="(item, index) in steps"
									:key="item.key"
									data-drawer-step
									:aria-current="item.key === step ? 'step' : undefined"
									class="flex items-center gap-1.5 text-sm font-medium"
									:class="item.key === step ? 'text-gray-900' : 'text-gray-500'"
								>
									<span
										class="flex h-5 w-5 items-center justify-center rounded-full text-[11px]"
										:class="
											item.key === step
												? 'bg-gray-900 text-white'
												: 'bg-gray-200 text-gray-700'
										"
										>{{ stepLetter(index) }}</span
									>
									{{ item.label }}
								</li>
							</ol>
						</div>
					</header>

					<div v-if="$slots.tools" class="shrink-0 px-5 pb-3 pt-3 md:px-7">
						<slot name="tools" />
					</div>

					<div class="min-h-0 flex-1 overflow-y-auto px-5 pb-4 md:px-7">
						<slot />
					</div>

					<!-- Folded: the foot is a bar under the work, the links at the left, the ink action at the right -->
					<div
						v-if="folded"
						data-drawer-bar
						class="flex shrink-0 flex-wrap items-center justify-end gap-3 border-t border-gray-200 px-5 py-3 md:px-7"
					>
						<slot name="foot" />
					</div>
				</div>

				<aside
					v-if="!folded"
					data-drawer-card
					class="relative m-3 flex shrink-0 flex-col rounded-2xl bg-gray-100 p-4 max-md:m-0 max-md:w-auto max-md:rounded-none max-md:border-t max-md:border-gray-200"
					:class="
						cardReads
							? 'w-[clamp(20rem,40%,38rem)] lg:p-6 max-lg:m-0 max-lg:w-auto max-lg:rounded-none max-lg:border-t max-lg:border-gray-200'
							: 'w-80 max-lg:w-72'
					"
				>
					<!-- The cross is drawn 24 px and answers on 44, as the way back above: a finger missed them on a tablet (28.12.2026) -->
					<button
						type="button"
						data-drawer-close
						:aria-label="__('Close')"
						class="absolute right-3 top-3 rounded-md p-1 text-gray-500 before:absolute before:-inset-2.5 before:content-[''] hover:bg-gray-200 hover:text-gray-900"
						@click="emit('update:modelValue', false)"
					>
						<svg
							viewBox="0 0 24 24"
							class="h-4 w-4"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							aria-hidden="true"
						>
							<path d="M18 6 6 18" />
							<path d="m6 6 12 12" />
						</svg>
					</button>
					<button
						v-if="!cardStays"
						type="button"
						data-drawer-fold
						:aria-label="__('Fold the side panel')"
						class="absolute -left-3 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full border border-gray-300 bg-white text-gray-600 shadow-sm hover:text-gray-900 max-md:hidden"
						@click="setFolded(true)"
					>
						<svg
							viewBox="0 0 24 24"
							class="h-3.5 w-3.5"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"
						>
							<path d="m9 18 6-6-6-6" />
						</svg>
					</button>
					<!-- A card with a head of its own (23.12.2026): the cross sits on the head's line, and what follows has the whole width -->
					<div
						v-if="$slots['card-head']"
						data-drawer-card-head
						class="mb-3 shrink-0 pe-8 max-md:mb-1"
					>
						<slot name="card-head" />
					</div>
					<div
						class="min-h-0 flex-1 overflow-y-auto"
						:class="$slots['card-head'] ? '-me-2 pe-2' : 'pe-6'"
					>
						<slot name="card" />
					</div>
					<div data-drawer-foot class="mt-3 flex shrink-0 flex-col gap-2">
						<slot name="foot" />
					</div>
				</aside>

				<aside
					v-else-if="!cardReads"
					data-drawer-strip
					class="relative m-3 flex w-14 shrink-0 flex-col items-center rounded-2xl bg-gray-100 py-3 max-md:hidden"
				>
					<button
						type="button"
						data-drawer-close
						:aria-label="__('Close')"
						class="rounded-md p-1.5 text-gray-500 hover:bg-gray-200 hover:text-gray-900"
						@click="emit('update:modelValue', false)"
					>
						<svg
							viewBox="0 0 24 24"
							class="h-4 w-4"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							aria-hidden="true"
						>
							<path d="M18 6 6 18" />
							<path d="m6 6 12 12" />
						</svg>
					</button>
					<button
						type="button"
						data-drawer-fold
						:aria-label="__('Unfold the side panel')"
						class="my-auto flex h-6 w-6 items-center justify-center rounded-full border border-gray-300 bg-white text-gray-600 shadow-sm hover:text-gray-900"
						@click="setFolded(false)"
					>
						<svg
							viewBox="0 0 24 24"
							class="h-3.5 w-3.5"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"
						>
							<path d="m15 18-6-6 6-6" />
						</svg>
					</button>
				</aside>
			</DialogContent>
		</DialogPortal>
	</DialogRoot>
</template>

<script setup>
import { DialogContent, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from "reka-ui";
import { computed, ref, watch } from "vue";

const props = defineProps({
	modelValue: { type: Boolean, required: true },
	title: { type: String, required: true },
	// What the drawer is about, above the title (« Closing · Till 1 »)
	eyebrow: { type: String, default: "" },
	// The steps of a window that goes on in the same drawer: [{ key, label }], and the key in hand
	steps: { type: Array, default: () => [] },
	step: { type: String, default: "" },
	// A step after the first has a way back to the one before
	canGoBack: { type: Boolean, default: false },
	// What the card says is what the window is opened for (a customer's history beside her appointment): it never folds (23.12.2026)
	cardStays: { type: Boolean, default: false },
	// The card is what one reads and acts on, not a summary: 40 % of the drawer, and one thing at a time where that leaves too little to both (28.12.2026)
	cardReads: { type: Boolean, default: false },
	// The drawer of the window model, for a work that does not need the screen: the page stays in view at its left (23.12.2026)
	narrow: { type: Boolean, default: false },
	// Where the way back goes, when « Back » would be read as something else (« Retour » is also what a customer brings back; 28.12.2026)
	backLabel: { type: String, default: "" },
	// Two drawers that follow each other (the tickets, then the refund of one) read as one window: the second one takes the place of the first without sliding (28.12.2026)
	still: { type: Boolean, default: false },
	// Opens without a field in hand: on a tablet the keyboard would cover half of the window (28.12.2026)
	quietFocus: { type: Boolean, default: false },
});
const emit = defineEmits(["update:modelValue", "back"]);

const KEY = "pos_drawer_card_folded";
// Under 1 400 px the card folds by itself; what a person chose once (the arrow) is kept for every drawer
const FOLD_UNDER = 1400;
function initialFold() {
	try {
		const stored = localStorage.getItem(KEY);
		if (stored === "1" || stored === "0") return stored === "1";
	} catch {
		// No storage (private mode): the screen decides
	}
	return typeof window !== "undefined" && window.innerWidth < FOLD_UNDER;
}
const chosenFold = ref(initialFold());
// A card one reads on is never folded away: it is beside the work, or its foot alone is under it
const folded = computed(() => !props.cardStays && (props.cardReads || chosenFold.value));
// The drawer stays mounted between uses, so the screen is read again each time it opens (a tablet turned since, a window resized);
// a choice made with the arrow still wins over the screen
watch(
	() => props.modelValue,
	(open) => {
		if (open) chosenFold.value = initialFold();
	}
);
function setFolded(value) {
	chosenFold.value = value;
	try {
		localStorage.setItem(KEY, value ? "1" : "0");
	} catch {
		// Not kept: the next drawer is folded by its screen again
	}
}

// Escape goes back one level when there is one (the window goes on in the same drawer), and only then closes the drawer
function onEscape(event) {
	if (!props.canGoBack) return;
	event.preventDefault();
	emit("back");
}

const content = ref(null);
function onOpenFocus(event) {
	if (!props.quietFocus) return;
	event.preventDefault();
	content.value?.$el?.focus?.();
}

const stepLetter = (index) => String.fromCharCode(65 + index);
</script>

<style>
/* The foot is written once and lies two ways. In the card it is a column with the main action first, then the others stacked, the way out
   last (the markup lists the others before the main action, the column reverses them); the buttons fill the card's width. In the bar under
   the work, when the card is folded, it is a row: the others at the left, the main action at the right. */
.neo-foot {
	display: flex;
	flex-direction: column-reverse;
	align-items: stretch;
	gap: 0.75rem;
}
.neo-foot-secondary {
	display: flex;
	flex-direction: column-reverse;
	gap: 0.5rem;
}
.neo-foot-main {
	display: flex;
	/* the sentence is written before the button and shown under it, as it says why the button is grey, green or red */
	flex-direction: column-reverse;
	gap: 0.5rem;
}
[data-drawer-card] .neo-foot-primary,
[data-drawer-card] .neo-foot-btn {
	width: 100%;
}
[data-drawer-bar] .neo-foot {
	flex-direction: row;
	align-items: center;
	justify-content: space-between;
}
[data-drawer-bar] .neo-foot-secondary {
	flex-direction: row;
	flex-wrap: wrap;
	align-items: center;
}
[data-drawer-bar] .neo-foot-main {
	flex-direction: row;
	align-items: center;
	gap: 0.75rem;
}
/* On a phone the bar is a column, as the card is: the main action across the whole width with its sentence under it, then the way out and
   the ticket at the same height, and the long « view and correct the tickets » across the width. Measured at 390 px (20.12.2026): in a row the
   sentence was squeezed into four lines and the main button to a third of the width. */
@media (max-width: 639px) {
	[data-drawer-bar] .neo-foot {
		flex-direction: column-reverse;
		align-items: stretch;
		gap: 0.5rem;
	}
	[data-drawer-bar] .neo-foot-main {
		flex-direction: column-reverse;
		align-items: stretch;
		gap: 0.25rem;
		text-align: center;
	}
	[data-drawer-bar] .neo-foot-primary {
		width: 100%;
	}
	[data-drawer-bar] .neo-foot-secondary {
		gap: 0.5rem;
	}
	[data-drawer-bar] .neo-foot-secondary > * {
		flex: 1 1 40%;
		min-width: 0;
	}
	[data-drawer-bar] .neo-foot-secondary > [data-tickets] {
		order: 3;
		flex-basis: 100%;
	}
}

/* The drawer slides in from the right; the veil fades. No motion when the device asks for none. */
.neo-drawer[data-state="open"] {
	animation: neo-drawer-in 200ms ease-out;
}
.neo-drawer[data-state="closed"] {
	animation: neo-drawer-out 160ms ease-in;
}
.neo-drawer-veil[data-state="open"] {
	animation: neo-drawer-veil-in 200ms ease-out;
}
.neo-drawer-veil[data-state="closed"] {
	animation: neo-drawer-veil-out 160ms ease-in;
}
@keyframes neo-drawer-in {
	from {
		transform: translateX(24px);
		opacity: 0;
	}
}
@keyframes neo-drawer-out {
	to {
		transform: translateX(24px);
		opacity: 0;
	}
}
@keyframes neo-drawer-veil-in {
	from {
		opacity: 0;
	}
}
@keyframes neo-drawer-veil-out {
	to {
		opacity: 0;
	}
}
.neo-drawer-still {
	animation: none !important;
}
@media (prefers-reduced-motion: reduce) {
	.neo-drawer,
	.neo-drawer-veil {
		animation: none !important;
	}
}
</style>

<!--
  //// Neoffice — added file (no upstream equivalent). The buttons of the closing drawer's card (20.12.2026), one component for the closing
  //// of one session and the closing of every session. Real buttons, each with its words: the big closing button first, in the colour of
  //// the count (grey until everything is counted, then green or red, ink for a till that counts blind), then the X ticket, the
  //// tickets, and the way out at the bottom. Under 1 400 px the drawer lays them in a bar under the work (NeoDrawer's style).
-->
<template>
	<div class="neo-foot">
		<div class="neo-foot-secondary">
			<button
				type="button"
				data-way-out
				class="neo-foot-btn"
				:class="SECONDARY"
				:disabled="busy"
				@click="$emit('way-out')"
			>
				{{ wayOutLabel }}
				<kbd class="rounded bg-gray-100 px-1.5 py-0.5 text-xs font-medium text-gray-600 max-md:hidden"
					>Esc</kbd
				>
			</button>
			<button
				v-if="showTickets"
				type="button"
				data-tickets
				class="neo-foot-btn"
				:class="SECONDARY"
				:title="ticketsTitle"
				:disabled="busy"
				@click="$emit('tickets')"
			>
				{{ __("View and correct the tickets") }}
			</button>
			<button
				v-if="recapLabel"
				type="button"
				data-recap
				class="neo-foot-btn"
				:class="SECONDARY"
				:title="recapTitle"
				:disabled="busy"
				@click="$emit('recap')"
			>
				{{ recapLabel }}
			</button>
		</div>
		<div v-if="showPrimary || hint" class="neo-foot-main">
			<p
				v-if="hint"
				data-hint
				class="text-center text-xs font-medium leading-snug md:text-sm"
				:class="HINTS[hintTone] || HINTS.warn"
			>
				{{ hint }}
			</p>
			<!-- Grey because an amount is missing: pressing it goes to that amount (`missing`). A disabled button hears no click, so the press goes
			     through it to the box around it (22.12.2026). -->
			<div
				v-if="showPrimary"
				data-primary-box
				class="neo-foot-primary flex"
				@click="primaryDisabled && !primaryLoading && $emit('missing')"
			>
				<button
					type="button"
					data-primary
					class="w-full inline-flex items-center justify-center gap-2 rounded-lg px-4 py-3.5 text-base font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-offset-1"
					:class="[
						TONES[tone] || TONES.idle,
						primaryDisabled ? 'pointer-events-none' : '',
					]"
					:disabled="primaryDisabled"
					:aria-busy="primaryLoading ? 'true' : undefined"
					@click="$emit('primary', $event)"
				>
					<span
						v-if="primaryLoading"
						class="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white"
					></span>
					{{ primaryLabel }}
				</button>
			</div>
		</div>
	</div>
</template>

<script setup>
defineProps({
	primaryLabel: { type: String, default: "" },
	// idle (grey, refused) | ink | balanced (green) | gap (red): closingTone() says which
	tone: { type: String, default: "idle" },
	primaryDisabled: { type: Boolean, default: false },
	primaryLoading: { type: Boolean, default: false },
	showPrimary: { type: Boolean, default: true },
	hint: { type: String, default: "" },
	hintTone: { type: String, default: "warn" },
	wayOutLabel: { type: String, required: true },
	showTickets: { type: Boolean, default: false },
	ticketsTitle: { type: String, default: "" },
	// The X ticket (one session) or the X recap (every session); empty hides it
	recapLabel: { type: String, default: "" },
	recapTitle: { type: String, default: "" },
	// A closing is under way: nothing else is pressed
	busy: { type: Boolean, default: false },
});
defineEmits(["primary", "missing", "way-out", "tickets", "recap"]);

const SECONDARY =
	"inline-flex items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-800 shadow-sm hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-gray-400 disabled:cursor-not-allowed disabled:opacity-50";
// The colour of the sentence under the main button (it says why the button is grey, green, red or black)
const HINTS = {
	ok: "text-green-600",
	bad: "text-red-600",
	muted: "text-gray-500",
	warn: "text-yellow-600",
};
const TONES = {
	idle: "cursor-not-allowed bg-gray-200 text-gray-500",
	ink: "bg-gray-900 text-white hover:bg-gray-800 focus:ring-gray-900",
	balanced: "bg-green-600 text-white hover:bg-green-700 focus:ring-green-600",
	gap: "bg-red-600 text-white hover:bg-red-700 focus:ring-red-600",
};
</script>

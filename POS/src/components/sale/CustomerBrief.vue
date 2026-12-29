<template>
	<!-- //// Neoffice — added file (no upstream equivalent). What a customer has already done and bought (23.12.2026): her last visit with the products she took, what was bought since, how often she comes, -->
	<!-- //// the visits before. The site words every line and decides who reads what (an amount the cashier may not read comes empty): this draws them. One card for every window of the till that needs it: -->
	<!-- //// the window that books an appointment today; `compact` is the same on a phone, two lines that unfold. The allergy test comes from the site's records, never from its assistant. -->
	<div
		class="rounded-2xl border border-gray-200 bg-white p-3.5 text-[13.5px] leading-snug text-gray-900 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
		data-test="customer-brief"
	>
		<div class="flex items-center gap-3">
			<span
				class="flex h-11 w-11 flex-none items-center justify-center rounded-full bg-[#c2723f] text-[15px] font-bold text-[#141414]"
				aria-hidden="true"
				>{{ brief.initials }}</span
			>
			<span class="min-w-0">
				<b
					dir="auto"
					class="font-display block truncate text-xl font-normal leading-tight"
					data-test="brief-name"
					>{{ brief.name }}</b
				>
				<span class="block text-[12.5px] text-gray-500 dark:text-gray-400">{{
					folded ? brief.short : brief.kind
				}}</span>
			</span>
		</div>

		<div
			v-if="test"
			class="mt-3 flex gap-2 rounded-xl bg-red-50 px-3 py-2 text-red-800 dark:bg-red-400/15 dark:text-red-200"
			data-test="brief-allergy"
			role="note"
		>
			<svg
				class="mt-0.5 h-4 w-4 flex-none"
				fill="none"
				stroke="currentColor"
				stroke-width="1.75"
				stroke-linecap="round"
				stroke-linejoin="round"
				viewBox="0 0 24 24"
				aria-hidden="true"
			>
				<path
					d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"
				/>
				<path d="M12 9v4" />
				<path d="M12 17h.01" />
			</svg>
			<span
				><b class="block font-bold">{{ test.title }}</b
				><span v-if="test.note" class="block text-gray-800 dark:text-gray-200">{{
					test.note
				}}</span></span
			>
		</div>

		<!-- //// Neoffice — whoever booked by telephone has no e-mail address: it is asked while they are there (29.12.2026) -->
		<AskForAddress
			v-if="brief.address && posProfile"
			class="mt-3"
			:words="brief.address"
			:target="{ pos_profile: posProfile, customer: brief.customer }"
		/>

		<template v-if="folded">
			<p v-if="brief.last" class="mt-2" data-test="brief-last">
				<b>{{ brief.last.when }}</b> · {{ brief.last.services.join(", ") }}
			</p>
			<p v-if="products.length" class="mt-1" data-test="brief-products">
				{{ products.join(", ") }}
			</p>
		</template>
		<template v-else>
			<slot name="sentence" />
			<section v-if="brief.since?.items.length" class="mt-3.5" data-test="brief-since">
				<h4
					class="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400"
				>
					{{ brief.since.title }}
				</h4>
				<p
					v-for="(item, at) in brief.since.items"
					:key="at"
					class="mt-1 flex justify-between gap-2"
				>
					<b dir="auto" class="min-w-0 break-words">{{ item.name }}</b
					><span class="flex-none text-gray-500">{{ item.when }}</span>
				</p>
			</section>
			<section v-if="brief.last" class="mt-3.5" data-test="brief-last">
				<h4
					class="flex justify-between gap-2 text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400"
				>
					{{ brief.last.title
					}}<span
						class="flex-none text-[12.5px] font-normal normal-case tracking-normal"
						>{{ brief.last.ago }}</span
					>
				</h4>
				<p class="mt-1 flex justify-between gap-2 font-bold">
					<span>{{ brief.last.when }}</span
					><span
						v-if="brief.last.amount"
						class="flex-none tabular-nums"
						data-test="brief-amount"
						>{{ brief.last.amount }}</span
					>
				</p>
				<p
					v-for="(service, at) in brief.last.services"
					:key="`service-${at}`"
					dir="auto"
					class="mt-1"
				>
					{{ service }}
				</p>
				<p
					v-for="(product, at) in brief.last.products"
					:key="`product-${at}`"
					class="mt-1 flex gap-1.5 font-bold"
					data-test="brief-product"
				>
					<svg
						class="mt-0.5 h-4 w-4 flex-none text-[#c2723f]"
						fill="none"
						stroke="currentColor"
						stroke-width="1.75"
						stroke-linecap="round"
						stroke-linejoin="round"
						viewBox="0 0 24 24"
						aria-hidden="true"
					>
						<path :d="BAG" />
					</svg>
					<span dir="auto" class="min-w-0 break-words">{{ product }}</span>
				</p>
			</section>
			<dl v-if="brief.figures.length" class="mt-2.5">
				<div
					v-for="figure in brief.figures"
					:key="figure.key"
					class="flex justify-between gap-2 border-t border-gray-200 py-1.5 text-[13px] dark:border-gray-700"
					:data-test="`brief-figure-${figure.key}`"
				>
					<dt class="text-gray-500 dark:text-gray-400">{{ figure.label }}</dt>
					<dd
						class="text-end font-semibold"
						:class="figure.tone === 'warning' ? 'text-red-700 dark:text-red-300' : ''"
					>
						{{ figure.value }}
					</dd>
				</div>
			</dl>
			<section
				v-if="visits.length"
				class="border-t border-gray-200 pt-3 dark:border-gray-700"
			>
				<h4
					class="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400"
				>
					{{ __("Before", null, "Customer brief") }}
				</h4>
				<div
					v-for="(visit, at) in visits"
					:key="at"
					class="py-1.5 text-[13px]"
					:class="at ? 'border-t border-gray-200 dark:border-gray-700' : ''"
					data-test="brief-visit"
				>
					<p class="flex justify-between gap-2">
						<b class="flex-none">{{ visit.when }}</b
						><span dir="auto" class="min-w-0 break-words text-end text-gray-500">{{ visit.who }}</span>
					</p>
					<p dir="auto">{{ visit.services }}</p>
					<p v-if="visit.products" class="flex gap-1.5">
						<svg
							class="mt-0.5 h-3.5 w-3.5 flex-none text-[#c2723f]"
							fill="none"
							stroke="currentColor"
							stroke-width="1.75"
							stroke-linecap="round"
							stroke-linejoin="round"
							viewBox="0 0 24 24"
							aria-hidden="true"
						>
							<path :d="BAG" /></svg
						><span dir="auto">{{ visit.products }}</span>
					</p>
				</div>
			</section>
			<button
				v-if="brief.all_label"
				type="button"
				class="mt-1 min-h-[44px] w-full border-t border-gray-200 text-start text-[13px] font-bold dark:border-gray-700"
				data-test="brief-all"
				:aria-expanded="all"
				@click="all = !all"
			>
				{{ all ? __("Show fewer") : brief.all_label }}
			</button>
		</template>
		<button
			v-if="compact"
			type="button"
			class="min-h-[44px] w-full text-center text-sm font-bold"
			data-test="brief-more"
			:aria-expanded="!folded"
			@click="open = !open"
		>
			{{ folded ? __("See everything") : __("Show fewer") }}
		</button>
	</div>
</template>

<script setup>
/** `brief`: the card as the site gives it (`useAppointment().briefOf`). `chosen`: the codes of the services being booked, for the allergy test they ask. */
import { computed, ref, watch } from "vue";
import AskForAddress from "@/components/sale/AskForAddress.vue";
import { allergyToSay } from "@/utils/customerBrief";

const props = defineProps({
	brief: { type: Object, required: true },
	chosen: { type: Array, default: () => [] },
	compact: { type: Boolean, default: false },
	// the till that asks: without it the card asks for no address
	posProfile: { type: String, default: "" },
});

// Lucide « shopping-bag »
const BAG =
	"M16 10a4 4 0 0 1-8 0M3.103 6.034h17.794M3.4 5.467a2 2 0 0 0-.4 1.2V20a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6.667a2 2 0 0 0-.4-1.2l-2-2.667A2 2 0 0 0 17 2H7a2 2 0 0 0-1.6.8z";

const all = ref(false);
const open = ref(false);
watch(
	() => props.brief.customer,
	() => {
		all.value = false;
		open.value = false;
	}
);
const folded = computed(() => props.compact && !open.value);
const test = computed(() => allergyToSay(props.brief, props.chosen));
const visits = computed(() =>
	all.value ? props.brief.before : props.brief.before.slice(0, props.brief.before_shown)
);
const products = computed(() => [
	...(props.brief.last?.products || []),
	...(props.brief.since?.items || []).map((item) => item.name),
]);
</script>

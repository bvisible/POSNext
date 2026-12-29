<!--
  //// Neoffice — added file (no upstream equivalent). What a refund comes to and how it is given back (validated on 28.12.2026): the amount in large, the sum it comes from (the ticket,
  //// what comes off it, what the customer keeps), and the ways to give it back, the one the ticket was paid by already chosen. Nothing is typed: the amount follows the lines tapped.
  //// « Share it out » opens the amounts of each way, for whoever wants another share. `model` is the state of ReturnInvoiceDialog.vue: the card stands beside the lines, or under them on a phone.
-->
<template>
	<div class="flex flex-col gap-4 text-gray-900">
		<div>
			<!-- In the drawer's card the caption is on the line of the cross (its `card-head`) -->
			<p v-if="!headed" class="text-xs font-semibold uppercase tracking-wider text-gray-600" data-test="refund-caption">{{ model.caption }}</p>
			<p
				class="mt-0.5 whitespace-nowrap text-[2.75rem] font-bold leading-tight tracking-tight tabular-nums md:text-[3.5rem] lg:text-[3.25rem]"
				:class="model.nothingChosen ? 'text-gray-400' : ''"
				data-test="refund-amount"
			>
				<span class="me-1.5 text-[1.25rem] font-semibold">{{ model.currency }}</span>{{ model.plain(model.summaryRefundAmount) }}
			</p>
		</div>

		<dl class="flex flex-col gap-1.5 border-t border-gray-300 pt-3 text-sm tabular-nums md:text-[1.125rem] lg:text-[1.0625rem]" data-test="refund-sum">
			<div class="flex justify-between gap-3">
				<dt>{{ __("Ticket") }}</dt>
				<dd>{{ model.figure(model.ticketTotal) }}</dd>
			</div>
			<div v-if="model.alreadyGivenBack > 0" class="flex justify-between gap-3">
				<dt>{{ __("Already given back") }}</dt>
				<dd class="whitespace-nowrap">− {{ model.figure(model.alreadyGivenBack) }}</dd>
			</div>
			<div class="flex justify-between gap-3">
				<dt>
					{{ __("Given back now") }}
					<!-- The part of the sale's discount the lines take back with them (returnDiscount) -->
					<span v-if="model.returnDiscount > 0" class="block text-xs text-gray-600" data-test="refund-discount">
						{{ __("less {0} of the ticket's discount", [model.figure(model.returnDiscount)]) }}
					</span>
				</dt>
				<dd class="whitespace-nowrap">− {{ model.figure(model.givenBackNow) }}</dd>
			</div>
			<div class="flex justify-between gap-3 font-bold">
				<dt>{{ __("The customer keeps") }}</dt>
				<dd data-test="refund-kept">{{ model.figure(model.keptTotal) }}</dd>
			</div>
			<!-- A ticket not paid whole: a part of what comes back is money, the rest is owed no more -->
			<div v-if="model.creditAdjustmentAmount > 0" class="flex justify-between gap-3 border-t border-gray-300 pt-1.5" data-test="refund-owed">
				<dt>{{ __("Comes off what is still owed") }}</dt>
				<dd>{{ model.plain(model.creditAdjustmentAmount) }}</dd>
			</div>
			<!-- The points of the sale that go back to the customer: the money is what is left (25.12.2026) -->
			<RefundInPoints
				v-if="model.pointsAreSaid"
				class="border-t border-gray-300 pt-1.5"
				:said="model.pointsSaid"
				:amount="model.figure(model.pointsAmount)"
				:state="model.pointsState"
				@retry="model.askForThePoints(true)"
			/>
			<!-- A gift card that paid the ticket has its part back: how much, and what it then holds (29.12.2026) -->
			<template v-if="model.cardIsSaid">
				<div v-if="model.cardState === 'failed'" class="border-t border-gray-300 pt-1.5 text-red-700" role="alert" data-test="refund-card-failed">
					{{ __("What goes back on the gift card could not be read.") }}
					<button type="button" class="min-h-[2.75rem] font-semibold underline underline-offset-2" @click="model.askForTheCard(true)">{{ __("Try again") }}</button>
				</div>
				<div v-else class="flex justify-between gap-3 border-t border-gray-300 pt-1.5" data-test="refund-card">
					<dt>
						{{ __("Back on the gift card") }}
						<span class="block text-xs text-gray-600">{{ __("It will then hold {0}", [model.cardState ? "…" : model.figure(model.cardHolds)]) }}</span>
					</dt>
					<dd class="whitespace-nowrap">{{ model.cardState ? "…" : model.figure(model.cardAmount) }}</dd>
				</div>
			</template>
		</dl>

		<p v-if="model.isOriginalCreditSale" class="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
			{{ __("This ticket was put on account: nothing is given back in money, the customer owes less.") }}
		</p>

		<section v-else-if="!model.allInPoints && !model.paidNothing" :aria-label="__('How to give it back')" data-test="refund-money">
			<p class="text-xs font-semibold uppercase tracking-wider text-gray-600">{{ __("How to give it back") }}</p>
			<div v-if="!model.adjusting" class="mt-2 grid grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] gap-2" role="group">
				<button
					v-for="way in shownWays"
					:key="way.key"
					type="button"
					:data-test="way.credit ? 'refund-way-credit' : 'refund-way'"
					:data-mode="way.mode"
					:aria-pressed="way.lit"
					:disabled="model.nothingChosen"
					class="flex min-h-[4.25rem] flex-col items-start justify-center gap-0.5 rounded-xl border-2 bg-white px-3 py-2 text-start text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 focus-visible:ring-offset-1 disabled:border-gray-200 disabled:bg-gray-50 disabled:text-gray-500"
					:class="way.lit && !model.nothingChosen ? 'border-gray-900' : 'border-gray-300 hover:border-gray-500'"
					@click="way.credit ? model.giveBackOnAccount() : model.giveBackBy(way.mode)"
				>
					<component :is="ICONS[way.icon]" class="h-5 w-5" aria-hidden="true" />
					<span class="max-w-full break-words leading-tight">{{ way.label }}</span>
					<span v-if="way.said" class="text-xs font-medium tabular-nums text-gray-600">{{ way.said }}</span>
				</button>
				<button
					v-if="hiddenWays"
					type="button"
					data-test="refund-other-ways"
					:disabled="model.nothingChosen"
					class="min-h-[4.25rem] rounded-xl border-2 border-gray-300 bg-white px-3 text-start text-sm font-semibold hover:border-gray-500 disabled:border-gray-200 disabled:bg-gray-50 disabled:text-gray-500"
					@click="everyWay = true"
				>
					{{ __("Another way…") }}
				</button>
			</div>

			<!-- Each way with its own amount -->
			<div v-else class="mt-2 flex flex-col gap-3" data-test="refund-shares">
				<div v-for="(payment, index) in model.refundPayments" :key="index" class="rounded-xl border border-gray-300 bg-white p-2.5">
					<div class="flex items-center gap-2">
						<select
							:value="payment.mode_of_payment"
							class="payment-select h-11 min-w-0 flex-1 rounded-lg border border-gray-300 bg-white text-sm font-medium text-gray-900"
							:aria-label="__('Payment mode')"
							@change="model.chooseMode(index, $event.target.value)"
						>
							<option value="">{{ __("Select method...") }}</option>
							<option v-for="method in model.paymentMethods" :key="method.mode_of_payment" :value="method.mode_of_payment">{{ method.mode_of_payment }}</option>
							<!-- The euros a sale was paid with, while this row may give them back (asked on 2026-12-24) -->
							<option v-if="model.mayTakeTheCurrencyAt(index)" :value="model.saleCurrency.mode_of_payment">{{ model.saleCurrency.mode_of_payment }}</option>
						</select>
						<button
							v-if="model.refundPayments.length > 1"
							type="button"
							class="flex h-11 w-11 flex-none items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100"
							:aria-label="__('Remove')"
							@click="model.removePaymentRow(index)"
						>
							<LucideX class="h-5 w-5" aria-hidden="true" />
						</button>
					</div>
					<!-- The amount of a row is in its own currency (asked on 2026-12-24) -->
					<div class="mt-2 flex items-center gap-2">
						<button type="button" :disabled="model.moneyIsUnknown" class="h-11 w-11 flex-none rounded-lg border border-gray-300 text-xl font-semibold hover:bg-gray-100" :aria-label="__('One less')" @click="model.stepAmount(index, -1)">−</button>
						<div class="relative min-w-0 flex-1">
							<input
								:value="model.shownAmount(payment, index)"
								:disabled="model.moneyIsUnknown"
								type="text"
								inputmode="decimal"
								:placeholder="__('Amount')"
								:aria-label="`${payment.mode_of_payment} ${payment.symbol || model.currency}`"
								class="h-11 w-full rounded-lg border border-gray-300 bg-white px-2 text-center text-base font-bold tabular-nums text-gray-900 focus:border-gray-900 focus:outline-none focus:ring-1 focus:ring-gray-900"
								@input="model.typeAmount(index, $event.target.value)"
								@focus="model.startTyping(index, $event.target)"
								@blur="model.stopTyping()"
							/>
							<span v-if="model.saleCurrency" class="pointer-events-none absolute inset-y-0 end-3 flex items-center text-sm text-gray-600" data-test="refund-unit">{{ payment.symbol || model.currency }}</span>
						</div>
						<button type="button" :disabled="model.moneyIsUnknown" class="h-11 w-11 flex-none rounded-lg border border-gray-300 text-xl font-semibold hover:bg-gray-100" :aria-label="__('One more')" @click="model.stepAmount(index, 1)">+</button>
					</div>
				</div>
				<button type="button" class="min-h-[2.75rem] rounded-lg border border-gray-300 bg-white text-sm font-semibold hover:bg-gray-50" @click="model.addPaymentRow()">{{ __("+ Add Payment") }}</button>
			</div>

			<!-- A sale paid in another currency: at which rate it goes back, and the other money at hand (asked on 2026-12-24) -->
			<div v-if="model.refundSaid && !model.moneyIsUnknown && !model.creditsTheAccount && !model.nothingChosen" class="mt-3 text-sm text-gray-700 text-start" data-test="refund-currency">
				<p v-for="(line, at) in model.refundSaid.lines" :key="line">
					{{ line }}
					<button
						v-if="model.refundSaid.action && at === model.refundSaid.lines.length - 1"
						type="button"
						class="py-1 font-semibold text-gray-900 underline underline-offset-2"
						@click="model.takeTheOtherMoney(model.refundSaid.wanted)"
					>
						{{ model.refundSaid.action }}
					</button>
				</p>
			</div>

			<div v-if="!model.nothingChosen && !model.creditsTheAccount" class="mt-1 flex flex-wrap gap-x-4">
				<button type="button" data-test="refund-share-out" class="py-2 text-sm font-medium text-gray-700 underline underline-offset-2 hover:text-gray-900" @click="model.adjusting = !model.adjusting">
					{{ model.adjusting ? __("Hide the amounts") : __("Share it out") }}
				</button>
				<button v-if="model.leftTheWayItWasPaid" type="button" data-test="refund-as-paid" class="py-2 text-sm font-medium text-gray-700 underline underline-offset-2 hover:text-gray-900" @click="model.giveBackAsPaid()">
					{{ __("As it was paid") }}
				</button>
			</div>
		</section>
	</div>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import LucideBanknote from "~icons/lucide/banknote";
import LucideCreditCard from "~icons/lucide/credit-card";
import LucideSmartphone from "~icons/lucide/smartphone";
import LucideWallet from "~icons/lucide/wallet";
import LucideX from "~icons/lucide/x";
import RefundInPoints from "./RefundInPoints.vue";

const props = defineProps({ model: { type: Object, required: true }, headed: { type: Boolean, default: false } });
const ICONS = { cash: LucideBanknote, card: LucideCreditCard, phone: LucideSmartphone, account: LucideWallet };

// A till with many ways shows the ones the ticket was paid by, the first others and the customer's credit; the rest is behind one tile
const AT_ONCE = 6;
const everyWay = ref(false);
const shownWays = computed(() => {
	const ways = props.model.ways;
	if (everyWay.value || ways.length <= AT_ONCE) return ways;
	const first = AT_ONCE - 2;
	return ways.filter((way, at) => at < first || way.lit || way.credit);
});
const hiddenWays = computed(() => props.model.ways.length > shownWays.value.length);
watch(
	() => props.model.ticketName,
	() => (everyWay.value = false)
);
</script>

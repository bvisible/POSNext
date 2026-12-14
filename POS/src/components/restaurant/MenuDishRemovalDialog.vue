<template>
	<!-- //// Neoffice — added file (no upstream equivalent). A dish of a composed menu was taken off and the restaurant wants the waiter asked about the
	     price (`Restaurant.menu_dish_removal`, asked 14.12.2026: « on pose la question : est-ce qu'on enlève le prix, un bout du prix »). The dish is off
	     already and the menu keeps its price, so leaving the question changes nothing; « Keep » is the one focused. The design system's ink and paper. -->
	<div
		v-if="question"
		data-test="menu-removal-dialog"
		role="alertdialog"
		aria-modal="true"
		:aria-label="title"
		class="fixed inset-0 z-[300] flex items-end justify-center bg-black/40 p-3 sm:items-center"
		@click.self="keep"
		@keydown.esc.stop="keep"
	>
		<div class="w-full max-w-[440px] rounded-[16px] bg-[#FFFDF8] p-4 shadow-xl">
			<p data-test="menu-removal-title" class="m-0 text-[16px] font-bold leading-snug text-[#141414]">{{ title }}</p>
			<p class="m-0 mt-2 text-[14px] leading-snug text-[#524B41]">
				{{ __("The menu stays at {0}. Take something off its price?", [money(question.price)]) }}
			</p>
			<label class="mt-3 block text-[13px] font-bold text-[#141414]">
				{{ __("Amount to take off") }}
				<input
					v-model="typed"
					data-test="menu-removal-amount"
					type="text"
					inputmode="decimal"
					class="mt-1 block min-h-[48px] w-full rounded-[12px] border border-[#DCD4C7] bg-white px-3 text-right text-[16px] font-normal text-[#141414]"
					@keydown.enter.prevent="takeOff"
				/>
			</label>
			<p v-if="problem" data-test="menu-removal-problem" class="m-0 mt-1.5 text-[13px] leading-snug text-red-700">{{ problem }}</p>
			<div class="mt-4 flex flex-col gap-2">
				<button
					type="button"
					data-test="menu-removal-take-off"
					:disabled="!usable"
					class="min-h-[48px] rounded-[12px] border border-[#DCD4C7] bg-[#FFFDF8] px-3 text-[16px] font-bold text-[#141414] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414] disabled:opacity-50"
					@click="takeOff"
				>
					{{ usable ? __("Lower the menu to {0}", [money(question.price - amount)]) : __("Lower the price") }}
				</button>
				<button
					ref="keepButton"
					type="button"
					data-test="menu-removal-keep"
					class="min-h-[48px] rounded-[12px] bg-[#141414] px-3 text-[16px] font-bold text-[#FFFDF8] active:bg-[#000000] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414]"
					@click="keep"
				>
					{{ __("Keep {0}", [money(question.price)]) }}
				</button>
			</div>
		</div>
	</div>
</template>

<script setup>
import { computed, nextTick, ref, watch } from "vue"
import { useItemSearchStore } from "@/stores/itemSearch"
import { usePOSCartStore } from "@/stores/posCart"
import { useRestaurantStore } from "@/stores/restaurant"
import { amountOf } from "@/utils/menuEditor"

// The word the server stores for « ask » (pos_next.restaurant.menu_edit.ASK_THE_WAITER)
const ASK_THE_WAITER = "Ask the waiter"

const props = defineProps({
	// The till's own way of writing a price (its currency)
	formatPrice: { type: Function, default: null },
})

const cart = usePOSCartStore()
const restaurant = useRestaurantStore()
const items = useItemSearchStore()

// What the cart noted of the dish taken off: { group, itemCode, itemName, menuName, price }
const question = ref(null)
const typed = ref("")
const keepButton = ref(null)

const money = (value) => (props.formatPrice ? props.formatPrice(value) : Number(value).toFixed(2))

const title = computed(() =>
	question.value ? __("{0} is off the menu « {1} ».", [question.value.itemName, question.value.menuName]) : ""
)
const amount = computed(() => amountOf(typed.value))
const problem = computed(() => {
	if (!question.value || !String(typed.value).trim()) return ""
	if (!(amount.value >= 0)) return __("Write an amount of zero or more.")
	if (amount.value > question.value.price) return __("The menu is {0}: take off no more than that.", [money(question.value.price)])
	return ""
})
const usable = computed(() => !problem.value && amount.value > 0)

/** The price of a dish on the card, where the till knows it: it fills the field, the waiter may write another amount. */
async function cardPriceOf(itemCode) {
	const item = items.allItems.find((row) => row.item_code === itemCode) || (await items.getItem(itemCode))
	return item?.item_code === itemCode ? Number(item.price_list_rate || item.rate || 0) : 0
}

watch(
	() => cart.menuDishTakenOff,
	async (removed) => {
		if (!removed) return
		// Read once: a restaurant that keeps the price is asked nothing, and no question waits for a later change of the setting
		cart.menuDishTakenOff = null
		if (restaurant.restaurantSettings.menu_dish_removal !== ASK_THE_WAITER) return
		question.value = { ...removed }
		typed.value = ""
		const asked = question.value
		await nextTick()
		keepButton.value?.focus?.()
		const price = await cardPriceOf(asked.itemCode)
		// Nothing is written over what the waiter typed meanwhile, or into the question that followed
		if (question.value === asked && !typed.value && price > 0) typed.value = Math.min(price, asked.price).toFixed(2)
	}
)

function keep() {
	question.value = null
}

function takeOff() {
	if (!question.value || !usable.value) return
	const { group } = question.value
	const off = amount.value
	question.value = null
	cart.takeOffMenuPrice(group, off)
}
</script>

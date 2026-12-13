<template>
	<!-- //// Neoffice — added file (no upstream equivalent). Restaurant mode: a fixed-price -->
	<!-- //// menu is one price spread over several courses, which upstream's retail cart -->
	<!-- //// cannot express. Step-by-step course picker; the first chosen item carries the -->
	<!-- //// whole menu price and the others go in at 0 so the ticket still totals right. -->
	<!-- //// (9f4e85df, 2026-03-21 "Phase 4B - restaurant menus with course selection -->
	<!-- //// dialog".) -->
	<Dialog
		v-model="show"
		:options="{ title: menu ? menu.menu_name : __('Select Menu'), size: 'lg' }"
	>
		<template #body-content>
			<div class="p-4 max-h-[65vh] overflow-y-auto">
				<!-- Menu info -->
				<div v-if="menu" class="flex items-center gap-4 mb-6 pb-4 border-b">
					<img v-if="menu.image" :src="menu.image" class="w-16 h-16 rounded-lg object-cover" />
					<div class="flex-1">
						<h3 class="text-lg font-bold text-gray-900">{{ menu.menu_name }}</h3>
						<p v-if="menu.description" class="text-sm text-gray-500 mt-0.5">{{ menu.description }}</p>
					</div>
					<div class="text-xl font-bold text-blue-600">{{ shownPrice(menu.price) }}</div>
				</div>

				<!-- Course steps -->
				<div v-for="(course, idx) in courses" :key="course.course_name" class="mb-6">
					<div class="flex items-center gap-2 mb-3">
						<span class="w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold"
							:class="selectedItems[course.course_name] ? 'bg-green-500 text-white' : 'bg-gray-200 text-gray-600'">
							{{ idx + 1 }}
						</span>
						<h4 class="text-sm font-bold text-gray-900">{{ course.course_name }}</h4>
						<span v-if="selectedItems[course.course_name]" class="text-xs text-green-600 font-medium">
							{{ selectedItems[course.course_name].item_name }}
						</span>
					</div>

					<div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
						<button
							v-for="item in course.items"
							:key="item.item"
							@click="selectCourseItem(course.course_name, item)"
							:disabled="greyedOut(item)"
							:data-sold-out="soldOut(item) || null"
							class="px-3 py-3 text-sm font-medium rounded-lg border-2 transition-all text-left"
							:class="[
								selectedItems[course.course_name]?.item === item.item
									? 'border-blue-500 bg-blue-50 text-blue-700'
									: 'border-gray-200 bg-white text-gray-700 hover:border-gray-300',
								greyedOut(item) ? 'opacity-50 cursor-not-allowed' : '',
							]"
						>
							{{ item.item_name }}
							<!-- //// Neoffice — a dish the kitchen has no portion of left (NeoResto lot 1, Daniel, 02.11.2026) -->
							<span v-if="soldOut(item)" class="block text-xs font-bold text-red-600">{{ __("Sold out") }}</span>
						</button>
					</div>
				</div>
			</div>
		</template>

		<template #actions>
			<div class="flex justify-between items-center w-full">
				<div class="text-sm text-gray-500">
					{{ selectedCount }}/{{ courses.length }} {{ __("courses selected") }}
				</div>
				<div class="flex gap-2">
					<Button @click="show = false" variant="subtle">{{ __("Cancel") }}</Button>
					<Button @click="confirmMenu" variant="solid" :disabled="!allSelected">
						{{ __("Add Menu") }}
					</Button>
				</div>
			</div>
		</template>
	</Dialog>
</template>

<script setup>
import { ref, computed } from "vue"
import { Dialog, Button } from "frappe-ui"
import {
	DEFAULT_CURRENCY,
	formatCurrency as formatCurrencyUtil,
} from "@/utils/currency"

const props = defineProps({
	//// Neoffice — the portions left of a dish (null: nothing limits it) and whether a sold-out dish is refused (NeoResto lot 1, Daniel, 02.11.2026)
	leftOf: { type: Function, default: () => null },
	greyOut: { type: Boolean, default: true },
	//// Neoffice — the till's own way of writing a price (its currency): the dialog wrote « $ 24.50 » on a till in francs (13.12.2026)
	formatPrice: { type: Function, default: null },
})
const emit = defineEmits(["menu-confirmed"])

function soldOut(item) {
	const left = props.leftOf(item.item)
	return left !== null && left !== undefined && left <= 0
}
function greyedOut(item) {
	return props.greyOut && soldOut(item)
}

const show = ref(false)
const menu = ref(null)
const selectedItems = ref({}) // { courseName: { item, item_name } }

const courses = computed(() => menu.value?.courses || [])

const selectedCount = computed(
	() =>
		Object.keys(selectedItems.value).filter((k) => selectedItems.value[k])
			.length,
)
const allSelected = computed(
	() =>
		courses.value.length > 0 && selectedCount.value === courses.value.length,
)

function selectCourseItem(courseName, item) {
	selectedItems.value = { ...selectedItems.value, [courseName]: item }
}

function shownPrice(amount) {
	if (props.formatPrice) return props.formatPrice(amount)
	return formatCurrencyUtil(amount, DEFAULT_CURRENCY)
}

function open(menuData) {
	menu.value = menuData
	selectedItems.value = {}
	show.value = true
}

function confirmMenu() {
	if (!allSelected.value || !menu.value) return

	const items = Object.entries(selectedItems.value).map(
		([courseName, item], idx) => ({
			item_code: item.item,
			item_name: item.item_name,
			// The units of the item, as get_active_menus answers them: the cart line is made in the unit of the item
			stock_uom: item.stock_uom,
			item_uoms: item.item_uoms,
			course_name: courseName,
			menu_name: menu.value.menu_name,
			menu_price: menu.value.price,
			is_menu_item: true,
			// First item gets the full menu price, others get 0
			price_override: idx === 0 ? menu.value.price : 0,
		}),
	)

	emit("menu-confirmed", items)
	show.value = false
}

defineExpose({ open })
</script>

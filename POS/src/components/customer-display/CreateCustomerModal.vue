<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The "create account" form rendered -->
	<!-- //// on the customer-facing second screen: the buyer types their own details while the -->
	<!-- //// cashier keeps the till. Upstream POSNext has no customer display, hence no such -->
	<!-- //// form. Customer group and territory are looked up on the site instead of hardcoded -->
	<!-- //// (185c3c50, 2026-02-03), the country is preselected from the company (71619d17), an -->
	<!-- //// Individual/Company toggle was added (bcc36a22), the address fields use the GeoAdmin -->
	<!-- //// autocomplete (6ed1256d) and street and number are stored as separate fields per -->
	<!-- //// ADR-002 (d7584e7b, 2026-07-17 "structured street + N° across POS Next"). -->
	<div class="bg-white flex flex-col">
		<!-- Header -->
		<div class="flex items-center justify-between px-5 py-3 border-b border-gray-200">
			<h2 class="text-base font-semibold text-gray-900 flex items-center gap-2">
				<FeatherIcon name="user-plus" class="w-5 h-5 text-blue-600" />
				{{ __("Create Account") }}
			</h2>
			<button
				class="p-1.5 text-gray-400 hover:text-gray-900 hover:bg-gray-100 rounded-neo-sm transition-colors"
				@click="$emit('close')"
			>
				<FeatherIcon name="x" class="w-5 h-5" />
			</button>
		</div>

		<!-- Form -->
		<form class="px-5 py-4 space-y-3" @submit.prevent="handleSubmit">
			<!-- Error message -->
			<div v-if="error" class="p-3 bg-red-50 border border-red-200 rounded-neo-sm">
				<p class="text-red-700 text-sm">{{ error }}</p>
			</div>

			<!-- Customer Type Toggle -->
			<div class="flex bg-gray-100 rounded-neo-sm p-0.5">
				<button
					type="button"
					@click="customerType = 'Individual'"
					:disabled="isSubmitting"
					class="flex-1 py-1.5 px-3 text-sm font-medium rounded-neo-sm transition-colors"
					:class="customerType === 'Individual'
						? 'bg-white text-gray-900 shadow-sm'
						: 'text-gray-500 hover:text-gray-700'"
				>
					{{ __("Individual") }}
				</button>
				<button
					type="button"
					@click="customerType = 'Company'"
					:disabled="isSubmitting"
					class="flex-1 py-1.5 px-3 text-sm font-medium rounded-neo-sm transition-colors"
					:class="customerType === 'Company'
						? 'bg-white text-gray-900 shadow-sm'
						: 'text-gray-500 hover:text-gray-700'"
				>
					{{ __("Company") }}
				</button>
			</div>

			<!-- Company Name (only when Company type) -->
			<input
				v-if="customerType === 'Company'"
				v-model="form.company_name"
				type="text"
				:placeholder="__('Company name') + ' *'"
				class="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-neo-sm text-gray-900 placeholder-gray-400 focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
				:disabled="isSubmitting"
			/>

			<!-- First Name and Last Name -->
			<div class="grid grid-cols-2 gap-2">
				<input
					v-model="form.first_name"
					type="text"
					:placeholder="__('First name') + ' *'"
					class="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-neo-sm text-gray-900 placeholder-gray-400 focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
					:disabled="isSubmitting"
				/>
				<input
					v-model="form.last_name"
					type="text"
					:placeholder="__('Last name') + ' *'"
					class="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-neo-sm text-gray-900 placeholder-gray-400 focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
					:disabled="isSubmitting"
				/>
			</div>

			<!-- Email -->
			<input
				v-model="form.email"
				type="email"
				required
				:placeholder="__('Email') + ' *'"
				class="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-neo-sm text-gray-900 placeholder-gray-400 focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
				:disabled="isSubmitting"
			/>

			<!-- //// Neoffice — the phone field of the design system (PhoneField.vue, §6.23) replaces the dial-code selector drawn here: its flags -->
			<!-- //// came from a CDN, which a customer-facing screen should not depend on, and a bad number was only judged by the server. -->
			<!-- Mobile Number -->
			<PhoneField
				ref="phoneField"
				v-model="form.mobile_no"
				:country="phoneCountry"
				:placeholder="__('Phone number') + ' *'"
				required
				:disabled="isSubmitting"
				input-class="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-neo-sm text-gray-900 placeholder-gray-400 focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm text-start"
			/>

			<!-- Address fields (conditional) -->
			<template v-if="showAddress">
				<!-- Swiss postal format: street + N° on one row -->
				<div class="grid grid-cols-[1fr_88px] gap-2">
					<AddressAutocomplete
						v-model="form.address_line1"
						:placeholder="__('Street')"
						input-class="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-neo-sm text-gray-900 placeholder-gray-400 focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
						:disabled="isSubmitting"
						@address-selected="onAddressSelected"
					/>
					<input
						v-model="form.house_number"
						type="text"
						:placeholder="__('N°')"
						:disabled="isSubmitting"
						class="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-neo-sm text-gray-900 placeholder-gray-400 focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
					/>
				</div>
				<!-- Swiss postal format: NPA then city ("1907 Saxon") -->
				<!-- The NPA column is wide enough for its placeholder: "Code postal" needs about 116px in Inter, which 88px cut short; -->
				<!-- 144px also holds a longer translation such as "Código postal" (about 130px). Same width as CustomerFormDialog. -->
				<div class="grid grid-cols-[144px_1fr] gap-2">
					<input
						v-model="form.pincode"
						type="text"
						:placeholder="__('Postal code')"
						class="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-neo-sm text-gray-900 placeholder-gray-400 focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
						:disabled="isSubmitting"
					/>
					<input
						v-model="form.city"
						type="text"
						:placeholder="__('City')"
						class="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-neo-sm text-gray-900 placeholder-gray-400 focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
						:disabled="isSubmitting"
					/>
				</div>
				<input
					v-model="form.country"
					type="text"
					:placeholder="__('Country')"
					class="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-neo-sm text-gray-900 placeholder-gray-400 focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
					:disabled="isSubmitting"
				/>
			</template>
		</form>

		<!-- Footer -->
		<div class="px-5 pb-4 flex gap-2">
			<button
				type="button"
				:disabled="isSubmitting"
				class="flex-1 py-2.5 px-4 bg-gray-100 hover:bg-gray-200 disabled:opacity-50 rounded-neo-md text-sm font-semibold text-gray-700 transition-colors"
				@click="$emit('close')"
			>
				{{ __("Cancel") }}
			</button>
			<button
				:disabled="isSubmitting || !isFormValid"
				class="flex-1 py-2.5 px-4 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 disabled:cursor-not-allowed rounded-neo-md text-sm font-semibold text-white transition-colors flex items-center justify-center gap-2"
				@click="handleSubmit"
			>
				<FeatherIcon
					v-if="isSubmitting"
					name="loader"
					class="w-4 h-4 animate-spin"
				/>
				<span>{{ isSubmitting ? __("Submitting...") : __("Submit") }}</span>
			</button>
		</div>
	</div>
</template>

<script setup>
import AddressAutocomplete from "@/components/common/AddressAutocomplete.vue"
//// Neoffice — the one phone field of the design system, in place of the dial-code selector this window drew itself (§6.23).
import PhoneField from "@/components/common/PhoneField.vue"
import { FeatherIcon } from "frappe-ui"
import { reactive, ref, computed, onMounted } from "vue"
import { useCustomerDisplayStore } from "@/stores/customerDisplay"
import { useCountriesStore } from "@/stores/countries"

const props = defineProps({
	showAddress: {
		type: Boolean,
		default: true,
	},
})

const emit = defineEmits(["close", "created"])

const displayStore = useCustomerDisplayStore()
const countriesStore = useCountriesStore()

// Get default country from session (company country)
const defaultCountry = displayStore.sessionInfo?.country || ""

// Customer type toggle
const customerType = ref("Individual")

const form = reactive({
	company_name: "",
	first_name: "",
	last_name: "",
	email: "",
	mobile_no: "",
	// Address fields
	address_line1: "",
	house_number: "",
	city: "",
	pincode: "",
	country: defaultCountry,
})

//// Neoffice — the phone number is the theme's one field (PhoneField.vue): the selector of dial codes, its search and its flags (fetched
//// from a CDN) are gone, with the two refs that held the dial code and the digits. form.mobile_no holds the field's number in full ("+41 79 123 45 67").
const phoneField = ref(null)
//// Neoffice — the country the field starts in (ISO code of the company's country); "" lets the theme choose, Switzerland (upstream: +33).
const phoneCountry = ref("")

const isSubmitting = ref(false)
const error = ref(null)

const isCompany = computed(() => customerType.value === "Company")

const isFormValid = computed(() => {
	if (isCompany.value) {
		return !!(
			form.company_name.trim() &&
			form.email.trim() &&
			form.mobile_no.trim()
		)
	}
	return !!(
		form.first_name.trim() &&
		form.last_name.trim() &&
		form.email.trim() &&
		form.mobile_no.trim()
	)
})

//// Neoffice — the company's country starts the phone field in that country (upstream looked its dial code up, +33 when it found none).
function setCountryFromName(countryName) {
	const country = countriesStore.findCountryByName(countryName)
	phoneCountry.value = country?.code ? country.code.toLowerCase() : ""
}

function onAddressSelected(address) {
	console.info("[CreateCustomerModal] Address selected", address)
	form.address_line1 = address.address_line1 || ""
	form.house_number = address.house_number || ""
	form.city = address.city || ""
	form.pincode = address.pincode || ""
	if (address.country) form.country = address.country
}

// Load countries on mount
onMounted(async () => {
	await countriesStore.loadCountries()
	// Set default country code from company country
	if (defaultCountry) {
		setCountryFromName(defaultCountry)
	}
})

async function handleSubmit() {
	if (!isFormValid.value) return
	//// Neoffice — a number the field refuses (incomplete, too long, not a number) is not saved: the field says why under itself.
	if (!phoneField.value?.check()) return

	isSubmitting.value = true
	error.value = null

	try {
		// Build customer name based on type
		let customerName
		if (isCompany.value) {
			customerName = form.company_name.trim()
		} else {
			customerName = `${form.first_name.trim()} ${form.last_name.trim()}`
		}

		const customerData = {
			customer_name: customerName,
			customer_type: customerType.value,
			email: form.email.trim() || null,
			mobile_no: form.mobile_no.trim() || null,
		}

		// Add address fields if provided
		if (props.showAddress) {
			if (form.address_line1.trim())
				customerData.address_line1 = form.address_line1.trim()
			if (form.house_number.trim())
				customerData.house_number = form.house_number.trim()
			if (form.city.trim()) customerData.city = form.city.trim()
			if (form.pincode.trim()) customerData.pincode = form.pincode.trim()
			if (form.country.trim()) customerData.country = form.country.trim()
		}

		const customer = await displayStore.createCustomer(customerData)

		// Reset form (keep default country and country code)
		customerType.value = "Individual"
		form.company_name = ""
		form.first_name = ""
		form.last_name = ""
		form.email = ""
		form.mobile_no = ""
		form.address_line1 = ""
		form.house_number = ""
		form.city = ""
		form.pincode = ""
		form.country = defaultCountry

		// Emit created event
		emit("created", customer)
	} catch (err) {
		error.value = err.message || __("An error occurred. Please try again.")
	} finally {
		isSubmitting.value = false
	}
}
</script>

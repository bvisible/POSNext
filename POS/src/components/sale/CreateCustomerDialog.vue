<template>
	<Dialog v-model="show" :key="dialogKey" :options="dialogOptions">
		<template #body-content>
			<div
				v-if="createdCustomer"
				class="flex flex-col gap-4"
				data-testid="created-verify-step"
			>
				<p class="text-sm text-gray-700">
					{{ __("Customer {0} created successfully", [createdCustomer.customer_name]) }}
				</p>
				<EmailVerificationPanel
					:customer="createdCustomer.name"
					:email="customerData.email_id"
					:saved-email="createdCustomer.email_id || ''"
					:verified="Boolean(Number(createdCustomer.custom_email_verified))"
					:verified-email="createdCustomer.custom_verified_email || ''"
					:magento-synced="Boolean(createdCustomer.custom_customer_id)"
					:pos-profile="posProfile"
					@verified="handleEmailVerified"
					@lock-change="(v) => (emailVerificationLocked = v)"
				/>
			</div>
			<div v-else class="flex flex-col gap-6">
				<div
					v-if="existingDuplicate"
					class="px-3 py-2 bg-amber-50 border border-amber-200 rounded-lg"
					data-testid="existing-customer-warning"
				>
					<p class="text-sm font-medium text-amber-900">
						{{ existingDuplicate.message }}
					</p>
					<div class="mt-2 text-sm text-amber-800">
						<p class="font-medium">
							{{ existingDuplicate.existing_customer.customer_name }}
						</p>
						<p>{{ existingDuplicate.existing_customer.name }}</p>
						<p v-if="existingDuplicate.existing_customer.mobile_no">
							{{ existingDuplicate.existing_customer.mobile_no }}
						</p>
						<p v-if="existingDuplicate.existing_customer.email_id">
							{{ existingDuplicate.existing_customer.email_id }}
						</p>
					</div>
				</div>
				<!-- Customer Name (Required) -->
				<div v-if="!requiresSplitCustomerName">
					<label class="block text-start text-sm font-medium text-gray-700 mb-2">
						{{ __("Customer Name") }} <span class="text-red-500">*</span>
					</label>
					<Input
						v-model="customerData.customer_name"
						type="text"
						:placeholder="__('Enter customer name')"
						required
					/>
				</div>

				<template v-else>
					<div class="grid grid-cols-2 gap-4">
						<div>
							<label class="block text-start text-sm font-medium text-gray-700 mb-2">
								{{ __("First Name") }} <span class="text-red-500">*</span>
							</label>
							<Input
								v-model="customerData.custom_first_name"
								type="text"
								:placeholder="__('First name')"
								data-testid="customer-first-name"
								required
							/>
						</div>
						<div>
							<label class="block text-start text-sm font-medium text-gray-700 mb-2">
								{{ __("Last Name") }} <span class="text-red-500">*</span>
							</label>
							<Input
								v-model="customerData.custom_last_name"
								type="text"
								:placeholder="__('Last name')"
								data-testid="customer-last-name"
								required
							/>
						</div>
					</div>
					<div>
						<label class="block text-start text-sm font-medium text-gray-700 mb-2">
							{{ __("Customer Name") }}
						</label>
						<Input
							:model-value="computedCustomerName"
							type="text"
							disabled
							:placeholder="__('Auto-generated from first and last name')"
						/>
					</div>
				</template>

				<!-- //// Neoffice — Mobile Number: one phone field now, not a dial-code selector beside a text input -->
				<div>
					<label class="block text-start text-sm font-medium text-gray-700 mb-2">
						{{ __("Mobile Number") }} <span class="text-red-500">*</span>
					</label>
					<!-- //// Neoffice — the phone field of the design system (PhoneField.vue, §6.23) replaces the dial-code selector drawn here: -->
					<!-- //// its flags came from a CDN and a bad number was only judged by the server. The number stored is the field's, in full -->
					<!-- //// ("+41 79 123 45 67"); the country the cashier picks still sets the territory (onPhoneCountry). -->
					<PhoneField
						ref="phoneField"
						v-model="customerData.mobile_no"
						:country="phoneCountry"
						:placeholder="__('Enter phone number')"
						required
						input-class="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 text-start"
						@country-change="onPhoneCountry"
					/>
				</div>

				<!-- Email (optional; Magento sync uses a default if blank) -->
				<div>
					<label class="block text-start text-sm font-medium text-gray-700 mb-2">
						{{ __("Email") }}
					</label>
					<Input
						v-model="customerData.email_id"
						type="email"
						:placeholder="__('Enter email address (optional)')"
						:disabled="emailVerificationLocked"
					/>
					<EmailVerificationPanel
						v-if="showEmailVerification"
						class="mt-2"
						:customer="verificationCustomerName"
						:email="customerData.email_id"
						:saved-email="verificationSavedEmail"
						:verified="verificationVerified"
						:verified-email="verificationVerifiedEmail"
						:pos-profile="posProfile"
						@verified="handleEmailVerified"
						@lock-change="(v) => (emailVerificationLocked = v)"
					/>
				</div>

				<!-- Customer Group -->
				<div>
					<label class="block text-start text-sm font-medium text-gray-700 mb-2">
						{{ __("Customer Group") }}
					</label>
					<select
						v-model="customerData.customer_group"
						class="w-full px-8 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
					>
						<option value="">{{ __("Select Customer Group") }}</option>
						<option v-for="group in customerGroups" :key="group" :value="group">
							{{ group }}
						</option>
					</select>
				</div>

				<!-- Territory -->
				<div>
					<label class="block text-start text-sm font-medium text-gray-700 mb-2">
						{{ __("Territory") }}
					</label>
					<select
						v-model="customerData.territory"
						class="w-full px-8 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
					>
						<option value="">{{ __("Select Territory") }}</option>
						<option
							v-for="territory in territories"
							:key="territory"
							:value="territory"
						>
							{{ territory }}
						</option>
					</select>
				</div>

				<!-- Governorate -->
				<div>
					<label class="block text-start text-sm font-medium text-gray-700 mb-2">
						{{ __("Governorate") }}
					</label>
					<select
						v-model="customerData.custom_governorate"
						class="w-full px-8 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
					>
						<option value="">{{ __("Select Governorate") }}</option>
						<option v-for="gov in governorates" :key="gov" :value="gov">
							{{ gov }}
						</option>
					</select>
				</div>

				<!-- District (filtered by selected Governorate) -->
				<div>
					<label class="block text-start text-sm font-medium text-gray-700 mb-2">
						{{ __("District") }}
					</label>
					<select
						v-model="customerData.custom_district"
						:disabled="!customerData.custom_governorate"
						class="w-full px-8 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-100 disabled:cursor-not-allowed"
					>
						<option value="">
							{{
								customerData.custom_governorate
									? __("Select District")
									: __("Select a governorate first")
							}}
						</option>
						<option
							v-for="district in districts"
							:key="district.name"
							:value="district.name"
						>
							{{ district.district }}
						</option>
					</select>
				</div>
			</div>
		</template>

		<template #actions>
			<div class="flex flex-col gap-2">
				<!-- Permission Warning -->
				<div
					v-if="!hasPermission"
					class="px-3 py-2 bg-amber-50 border border-amber-200 rounded-lg"
				>
					<div class="flex items-start gap-2">
						<svg
							class="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5"
							fill="currentColor"
							viewBox="0 0 20 20"
						>
							<path
								fill-rule="evenodd"
								d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
								clip-rule="evenodd"
							/>
						</svg>
						<div class="flex-1">
							<p class="text-sm font-medium text-amber-900">
								{{ __("Permission Required") }}
							</p>
							<p class="text-xs text-amber-700 mt-0.5">
								{{
									__(
										"You don't have permission to create customers. Contact your administrator."
									)
								}}
							</p>
						</div>
					</div>
				</div>

				<div v-if="createdCustomer" class="flex gap-2">
					<Button variant="solid" @click="finishCreated">
						{{ __("Done") }}
					</Button>
				</div>
				<div v-else-if="existingDuplicate" class="flex gap-2">
					<Button variant="solid" @click="selectExistingCustomer">
						{{ __("Select this customer") }}
					</Button>
					<Button variant="subtle" @click="clearExistingDuplicate">
						{{ __("Back") }}
					</Button>
				</div>
				<div v-else class="flex gap-2">
					<Button
						variant="solid"
						@click="handleCreate"
						:loading="
							createCustomerResource.loading ||
							updateCustomerResource.loading ||
							checkingPermission
						"
						:disabled="!canSubmitCustomer"
					>
						{{ isEditMode ? __("Save Changes") : __("Create Customer") }}
					</Button>
					<Button variant="subtle" @click="show = false">
						{{ __("Cancel") }}
					</Button>
				</div>
			</div>
		</template>
	</Dialog>
</template>

<script setup>
/**
 * CreateCustomerDialog - Quick customer creation from POS
 *
 * Features:
 * - The one phone field of the design system (PhoneField.vue): flag, list of countries with search, number refused when it is not one
 * - Starts in the POS Profile's country (Company.country), else Switzerland
 * - Auto-sets territory based on the country the cashier picks
 * - Permission checking before allowing creation
 * - Lazy loads countries data when dialog opens (not on app startup)
 */

//// Neoffice — the one phone field of the design system, in place of the dial-code selector this window drew itself (§6.23).
import PhoneField from "@/components/common/PhoneField.vue";
import { usePOSPermissions } from "@/composables/usePermissions";
import { useToast } from "@/composables/useToast";
import EmailVerificationPanel from "@/components/sale/EmailVerificationPanel.vue";
import { useBootstrapStore } from "@/stores/bootstrap";
import { useCountriesStore } from "@/stores/countries";
import { usePOSSettingsStore } from "@/stores/posSettings";
import { usePOSShiftStore } from "@/stores/posShift";
import { useCustomerSearchStore } from "@/stores/customerSearch";
import { isOffline } from "@/utils/offline/offlineState";
import {
	canOfferEmailVerification,
	fetchFnfMembership,
	fetchVerificationStatus,
} from "@/utils/customerVerification";
import { logger } from "@/utils/logger";
import { Button, Dialog, Input, createResource } from "frappe-ui";
//// Neoffice — only the vue imports still used (the selector's nextTick, onMounted and onBeforeUnmount went with it).
import { computed, ref, watch } from "vue";

const log = logger.create("CreateCustomerDialog");

// =============================================================================
// Composables & Stores
// =============================================================================

const countriesStore = useCountriesStore();
const posSettingsStore = usePOSSettingsStore();
const shiftStore = usePOSShiftStore();
const bootstrapStore = useBootstrapStore();
const customerSearchStore = useCustomerSearchStore();
const { canCreateCustomer } = usePOSPermissions();
const { showSuccess, showError, handleError } = useToast();

// =============================================================================
// Props & Emits
// =============================================================================

const props = defineProps({
	modelValue: Boolean,
	posProfile: String,
	initialName: String,
	customer: Object, // Customer object for edit mode
});

const emit = defineEmits([
	"update:modelValue",
	"customer-created",
	"customer-updated",
	"customer-verified",
]);

// =============================================================================
// State
// =============================================================================

const hasPermission = ref(true);
const checkingPermission = ref(false);
//// Neoffice — the phone number is the theme's one field (PhoneField.vue): the selector of dial codes, its search, its flags (fetched
//// from a CDN) and the "<isd>-<number>" join are gone, with the two refs that held the dial code and the digits. mobile_no holds the field's number in
//// full ("+41 79 123 45 67"), or what was stored until the cashier edits it.
const phoneField = ref(null);
//// Neoffice — the country the field starts in (ISO code of the POS Profile's country); "" lets the theme choose, Switzerland.
const phoneCountry = ref("");
/** Ensures the POS Profile's country is applied only once per dialog open */
const defaultCountryApplied = ref(false);

/** Email OTP verification (flag: POS Settings > Enable Customer Email Verification) */
const emailVerificationLocked = ref(false);
/** Customer just created in this dialog, kept open to offer "Verify email" */
const createdCustomer = ref(null);
const existingDuplicate = ref(null);
const verifiedOverride = ref(null);
/** Fresh server status fetched when the dialog opens in edit mode (cached objects can be stale) */
const freshVerification = ref(null);

const customerGroups = ref([]);
const territories = ref([]);
const governorates = ref([]);
const districts = ref([]);

const customerData = ref({
	customer_name: "",
	mobile_no: "",
	email_id: "",
	customer_group: "",
	territory: "",
	custom_governorate: "",
	custom_district: "",
	custom_first_name: "",
	custom_last_name: "",
});

// =============================================================================
// Computed
// =============================================================================

const show = computed({
	get: () => props.modelValue,
	set: (val) => emit("update:modelValue", val),
});

const editingCustomerName = computed(() => {
	const customer = props.customer;
	if (!customer) return "";
	if (typeof customer === "string") return customer;
	return customer.name || "";
});
const isEditMode = computed(() => !!editingCustomerName.value);
const dialogKey = computed(() =>
	isEditMode.value ? `edit-${editingCustomerName.value}` : "create"
);
const dialogOptions = computed(() => ({
	title: isEditMode.value ? __("Edit Customer") : __("Create New Customer"),
	size: "md",
}));

const FABRICATED_EMAIL_SUFFIX = "@pos.miraaya";
const hasRealEmail = (email) => {
	const e = (email || "").trim().toLowerCase();
	return Boolean(e) && e.includes("@") && !e.endsWith(FABRICATED_EMAIL_SUFFIX);
};

// F&F members need a verified email for Friends & Family, so the panel is
// offered to them even when the general POS verification switch is off.
const fnfMember = ref(false);

// Edit mode only (customer exists); create mode uses the post-create step.
const showEmailVerification = computed(
	() =>
		isEditMode.value &&
		canOfferEmailVerification({
			switchEnabled: posSettingsStore.customerEmailVerificationEnabled,
			fnfMember: fnfMember.value,
		}) &&
		hasRealEmail(props.customer?.email_id || customerData.value.email_id)
);
const verificationCustomerName = computed(() => editingCustomerName.value);
const verificationSavedEmail = computed(() => props.customer?.email_id || "");
const currentVerification = computed(
	() => verifiedOverride.value || freshVerification.value || props.customer || {}
);
const verificationVerified = computed(() =>
	Boolean(Number(currentVerification.value.custom_email_verified))
);
const verificationVerifiedEmail = computed(
	() => currentVerification.value.custom_verified_email || ""
);

const requiresSplitCustomerName = computed(() => Boolean(posSettingsStore.miraayaInstalled));

const computedCustomerName = computed(() => {
	const first = (customerData.value.custom_first_name || "").trim();
	const last = (customerData.value.custom_last_name || "").trim();
	return [first, last].filter(Boolean).join(" ");
});

const hasValidCustomerName = computed(() => {
	if (requiresSplitCustomerName.value) {
		return Boolean(computedCustomerName.value);
	}
	return Boolean((customerData.value.customer_name || "").trim());
});

const canSubmitCustomer = computed(
	() =>
		hasValidCustomerName.value &&
		//// Neoffice — a number is there when the field holds one (it was: digits typed + a dial code picked).
		Boolean(customerData.value.mobile_no) &&
		hasPermission.value
);

//// Neoffice — the selector's computed lists (current flag, countries filtered by its search box) are gone with the selector.

// =============================================================================
// Country & Territory Methods
// =============================================================================

//// Neoffice — the selector's methods (pick, join "<isd>-<number>", split a stored number, click outside, dial code of a country)
//// are gone: the field takes and gives the number whole, and the country it starts in is learned below.

/** Split a full customer name into first + remaining last-name parts. */
const splitCustomerName = (fullName) => {
	const parts = (fullName || "").trim().split(/\s+/).filter(Boolean);
	if (parts.length === 0) return { first: "", last: "" };
	if (parts.length === 1) return { first: parts[0], last: "" };
	return { first: parts[0], last: parts.slice(1).join(" ") };
};

const firstAndLastFromCustomer = (customer) => {
	const first = (customer.custom_first_name || customer.first_name || "").trim();
	const last = (customer.custom_last_name || customer.last_name || "").trim();
	if (first || last) return { first, last };
	return splitCustomerName(customer.customer_name);
};

const applyCustomerToForm = (customer) => {
	if (!customer || typeof customer !== "object") return;

	if (customer.customer_name) {
		customerData.value.customer_name = customer.customer_name;
	} else if (customer.custom_first_name || customer.custom_last_name) {
		customerData.value.customer_name = [customer.custom_first_name, customer.custom_last_name]
			.filter(Boolean)
			.join(" ")
			.trim();
	}

	if (customer.email_id != null) {
		customerData.value.email_id = customer.email_id || "";
	}
	if (customer.customer_group) {
		customerData.value.customer_group = customer.customer_group;
	} else if (!customerData.value.customer_group) {
		customerData.value.customer_group = customerGroups.value[0] || "";
	}
	if (customer.territory) {
		customerData.value.territory = customer.territory;
	} else if (!customerData.value.territory) {
		customerData.value.territory =
			territories.value.find((n) => n === "All Territories") || territories.value[0] || "";
	}
	if (customer.custom_governorate != null) {
		customerData.value.custom_governorate = customer.custom_governorate || "";
	}
	if (customer.custom_district != null) {
		customerData.value.custom_district = customer.custom_district || "";
	}

	const { first, last } = firstAndLastFromCustomer(customer);
	customerData.value.custom_first_name = first;
	customerData.value.custom_last_name = last;

	if (customer.mobile_no) {
		//// Neoffice — the stored number goes to the phone field as it is (any form: "+20-1012345678", "079 123 45 67"): the field shows
		//// it and gives it back unchanged until the cashier edits it. (Upstream split it into a dial code and digits.)
		customerData.value.mobile_no = customer.mobile_no;
	}
};

/** POS Profile country (Company → country), from shift/bootstrap or API. */
const resolvePosProfileCountry = async () => {
	const fromShift = shiftStore.currentProfile?.country;
	if (fromShift) return fromShift;

	const fromBootstrap = bootstrapStore.getPreloadedPOSProfile()?.country;
	if (fromBootstrap) return fromBootstrap;

	if (!props.posProfile) return null;

	try {
		const data = await posProfileResource.reload();
		return data?.country || null;
	} catch (err) {
		log.error("Error loading POS Profile country", err);
		return null;
	}
};

//// Neoffice — the POS Profile's country starts the phone field in that country (upstream looked its dial code up and fell back on
//// Egypt, +20); none known: the theme's default, Switzerland. A stored number keeps its own country.
const applyDefaultCountryCode = async () => {
	//// Neoffice — once per open, and nothing to wait on for a stored number: the field reads it itself, in whatever form it was stored.
	if (defaultCountryApplied.value) return;
	defaultCountryApplied.value = true;

	await countriesStore.loadCountries();
	//// Neoffice — no stored number to split here and no dial code to look up (upstream fell back on +20): only the country is wanted.
	const profileCountry = await resolvePosProfileCountry();
	//// Neoffice — the profile's country, by name or by ISO code, is the country the field starts in.
	const country =
		countriesStore.findCountryByName(profileCountry) || countriesStore.findCountryByCode(profileCountry);
	if (country?.code) {
		phoneCountry.value = country.code.toLowerCase();
	} else if (profileCountry) {
		log.warn(`Country "${profileCountry}" not found in countries list`);
	}
};

//// Neoffice — the country the cashier picks in the phone field sets the territory, as a pick in the old selector did (a pick only,
//// never the country the field starts in).
const onPhoneCountry = (iso2) => {
	updateTerritoryFromCountry(countriesStore.findCountryByCode(iso2));
};

//// Neoffice — takes the country itself (the one picked in the field), no longer the dial code the selector held.
/** Auto-set territory based on the country the cashier picked (exact or fuzzy match) */
const updateTerritoryFromCountry = (country) => {
	if (!territories.value.length || !country) return;

	// Try exact match first
	if (territories.value.includes(country.name)) {
		customerData.value.territory = country.name;
		log.info(`Territory set to: ${country.name}`);
		return;
	}

	// Try fuzzy match
	const fuzzyMatch = territories.value.find(
		(t) =>
			t.toLowerCase().includes(country.name.toLowerCase()) ||
			country.name.toLowerCase().includes(t.toLowerCase())
	);

	if (fuzzyMatch) {
		customerData.value.territory = fuzzyMatch;
		log.info(`Territory set to fuzzy match: ${fuzzyMatch}`);
	}
};

// =============================================================================
// API Resources
// =============================================================================

const createCustomerResource = createResource({
	url: "pos_next.api.customers.create_customer",
	makeParams: () => ({
		customer_name: requiresSplitCustomerName.value
			? computedCustomerName.value
			: customerData.value.customer_name,
		mobile_no: customerData.value.mobile_no || "",
		email_id: customerData.value.email_id || "",
		customer_group: customerData.value.customer_group || "",
		territory: customerData.value.territory || "",
		custom_governorate: customerData.value.custom_governorate || "",
		custom_district: customerData.value.custom_district || "",
		custom_first_name: customerData.value.custom_first_name || "",
		custom_last_name: customerData.value.custom_last_name || "",
		custom_is_publish: 1,
		pos_profile: props.posProfile,
	}),
	onSuccess: async (data) => {
		if (data?.already_exists && data.existing_customer) {
			const existingName = data.existing_customer.name;
			// Editing this same customer is not a duplicate of itself.
			if (isEditMode.value && existingName && existingName === editingCustomerName.value) {
				return;
			}
			existingDuplicate.value = {
				message: data.message || __("A customer with this email already exists."),
				existing_customer: data.existing_customer,
			};
			return;
		}
		showSuccess(__("Customer {0} created successfully", [data.customer_name]));
		if (data.external_sync_error) {
			// Saved in POS, but Magento rejected it (e.g. email already registered
			// with a different mobile number): show Magento's own message.
			showError(data.external_sync_error);
		}
		// Offer "Verify email now" when enabled (or the new customer is an F&F
		// member, who needs a verified email), online and a real email was entered
		const realEmail =
			hasRealEmail(data.email_id || customerData.value.email_id) && !isOffline();
		const offerVerification =
			realEmail &&
			(posSettingsStore.customerEmailVerificationEnabled ||
				(await fetchFnfMembership(data.name, props.posProfile)));
		if (offerVerification) {
			createdCustomer.value = {
				...data,
				email_id: data.email_id || customerData.value.email_id,
			};
			return;
		}
		emit("customer-created", data);
		show.value = false;
	},
	onError: (error) => {
		log.error("Error creating customer", error);
		// Prefer _server_messages / messages from frappe.throw (e.g. Magento rejection).
		handleError(error, __("Failed to create customer"));
	},
});

const updateCustomerResource = createResource({
	url: "pos_next.api.customers.update_customer",
	makeParams: () => ({
		name: editingCustomerName.value,
		customer_name: requiresSplitCustomerName.value
			? computedCustomerName.value
			: customerData.value.customer_name,
		customer_group: customerData.value.customer_group || "",
		territory: customerData.value.territory || "",
		mobile_no: customerData.value.mobile_no || "",
		email_id: customerData.value.email_id || "",
		custom_governorate: customerData.value.custom_governorate || "",
		custom_district: customerData.value.custom_district || "",
		...(requiresSplitCustomerName.value
			? {
					custom_first_name: customerData.value.custom_first_name || "",
					custom_last_name: customerData.value.custom_last_name || "",
			  }
			: {}),
		pos_profile: props.posProfile,
	}),
	onSuccess: (data) => {
		showSuccess(__("Customer {0} updated successfully", [data.customer_name]));
		if (data.external_sync_error) {
			// Saved in POS, but Magento rejected or could not apply the change.
			showError(data.external_sync_error);
		}
		emit("customer-updated", data);
		show.value = false;
	},
	onError: (error) => {
		log.error("Error updating customer", error);
		handleError(error, __("Failed to update customer"));
	},
});

const sellingSettingsResource = createResource({
	url: "frappe.client.get_value",
	makeParams: () => ({
		doctype: "Selling Settings",
		fieldname: ["customer_group", "territory"],
	}),
	auto: false,
	onError: (err) => log.error("Error loading Selling Settings", err),
});

function pickDefault(settingsValue, list, fallbackFn = null) {
	if (settingsValue && list.includes(settingsValue)) return settingsValue;
	if (fallbackFn) return fallbackFn(list) || list[0] || "";
	return list[0] || "";
}

/** Helper to create list fetch resources */
const createListResource = (doctype, onSuccess) =>
	createResource({
		url: "frappe.client.get_list",
		makeParams: () => ({
			doctype,
			fields: ["name"],
			filters: doctype === "Customer Group" ? { is_group: 0 } : {},
			limit_page_length: 500,
		}),
		auto: false,
		onSuccess: (data) => data?.length && onSuccess(data.map((d) => d.name)),
		onError: (err) => log.error(`Error loading ${doctype}`, err),
	});

const customerGroupsResource = createListResource("Customer Group", (names) => {
	customerGroups.value = names;
	if (!customerData.value.customer_group && names.length > 0) {
		const settingsDefault = sellingSettingsResource.data?.customer_group;
		customerData.value.customer_group = pickDefault(settingsDefault, names);
	}
});

const territoriesResource = createListResource("Territory", (names) => {
	territories.value = names;
	if (!customerData.value.territory && names.length > 0) {
		const settingsDefault = sellingSettingsResource.data?.territory;
		customerData.value.territory = pickDefault(settingsDefault, names, (list) =>
			list.find((n) => n === "All Territories")
		);
	}
});

const governoratesResource = createListResource("POS Governorate", (names) => {
	governorates.value = names;
});

const customerLocationResource = createResource({
	url: "frappe.client.get_value",
	makeParams: () => ({
		doctype: "Customer",
		filters: { name: editingCustomerName.value },
		fieldname: ["custom_governorate", "custom_district"],
	}),
	auto: false,
	onSuccess: (data) => {
		customerData.value.custom_governorate = data?.custom_governorate || "";
		customerData.value.custom_district = data?.custom_district || "";
	},
	onError: (err) => log.error("Error loading customer location", err),
});

const customerDetailsResource = createResource({
	url: "pos_next.api.customers.get_customer_details",
	makeParams: () => ({ customer: editingCustomerName.value }),
	auto: false,
	onSuccess: (data) => {
		if (!data) return;
		if (editingCustomerName.value && data.name && data.name !== editingCustomerName.value) {
			return;
		}
		applyCustomerToForm(data);
	},
	onError: (err) => log.error("Error loading customer details", err),
});

const districtsResource = createResource({
	url: "frappe.client.get_list",
	makeParams: () => ({
		doctype: "POS District",
		fields: ["name", "district"],
		filters: { governorate: customerData.value.custom_governorate },
		limit_page_length: 0,
		order_by: "district asc",
	}),
	auto: false,
	onSuccess: (data) => {
		districts.value = data || [];
		// Drop the selected district if it no longer belongs to the governorate
		if (
			customerData.value.custom_district &&
			!districts.value.some((d) => d.name === customerData.value.custom_district)
		) {
			customerData.value.custom_district = "";
		}
	},
	onError: (err) => log.error("Error loading Districts", err),
});

const posProfileResource = createResource({
	url: "frappe.client.get_value",
	makeParams: () => ({
		doctype: "POS Profile",
		filters: { name: props.posProfile },
		fieldname: ["country"],
	}),
	auto: false,
	onError: (err) => log.error("Error loading POS Profile", err),
});

// =============================================================================
// Dialog Lifecycle
// =============================================================================

const loadFreshVerification = async () => {
	freshVerification.value = null;
	fnfMember.value = false;
	if (!props.customer?.name || isOffline()) return;
	const name = props.customer.name;
	const [status, member] = await Promise.all([
		fetchVerificationStatus(name),
		posSettingsStore.customerEmailVerificationEnabled
			? Promise.resolve(false)
			: fetchFnfMembership(name, props.posProfile),
	]);
	if (props.customer?.name !== name) return;
	if (status) freshVerification.value = status;
	fnfMember.value = member;
};

const loadDialogData = async () => {
	loadFreshVerification();
	await sellingSettingsResource.reload();

	if (!isEditMode.value) {
		customerData.value.customer_group = "";
		customerData.value.territory = "";
	}

	// Load form options + countries (awaited so ISD map is ready before default)
	await Promise.all([
		countriesStore.loadCountries(),
		territoriesResource.reload(),
		customerGroupsResource.reload(),
		governoratesResource.reload(),
	]);
	if (isEditMode.value && editingCustomerName.value) {
		await Promise.all([customerDetailsResource.reload(), customerLocationResource.reload()]);
	}
	if (customerData.value.custom_governorate) {
		await districtsResource.reload();
	}
	checkPermissions();

	// Default mobile country code from POS Profile → Company country
	await applyDefaultCountryCode();
};

const checkPermissions = async () => {
	checkingPermission.value = true;
	try {
		hasPermission.value = await canCreateCustomer();
	} catch (err) {
		log.error("Permission check failed", err);
		hasPermission.value = false;
	} finally {
		checkingPermission.value = false;
	}
};

const handleEmailVerified = async ({ verified_email }) => {
	const patch = {
		custom_email_verified: 1,
		custom_verified_email: verified_email,
		custom_email_verified_on: new Date().toISOString(),
	};
	verifiedOverride.value = patch;
	// Let the parent refresh the (stale) edit/selected-cart customer objects
	if (props.customer?.name) emit("customer-verified", { name: props.customer.name, patch });
	const base = createdCustomer.value || props.customer;
	if (createdCustomer.value) createdCustomer.value = { ...createdCustomer.value, ...patch };
	// Keep the POS customer cache in sync without closing/selecting anything
	try {
		if (base?.name) await customerSearchStore.addCustomerToCache({ ...base, ...patch });
	} catch (err) {
		log.error("Failed to refresh customer cache after verification", err);
	}
};

const finishCreated = () => {
	const created = createdCustomer.value;
	if (
		emailVerificationLocked.value &&
		!window.confirm(__("Email verification is in progress. Leave without verifying?"))
	) {
		return;
	}
	createdCustomer.value = null;
	emailVerificationLocked.value = false;
	if (created) emit("customer-created", created);
	show.value = false;
};

const handleCreate = async () => {
	if (
		emailVerificationLocked.value &&
		!window.confirm(__("Email verification is in progress. Leave without verifying?"))
	) {
		return;
	}
	if (requiresSplitCustomerName.value) {
		if (!customerData.value.custom_first_name?.trim()) {
			return showError(__("First Name is required"));
		}
		if (!customerData.value.custom_last_name?.trim()) {
			return showError(__("Last Name is required"));
		}
	} else if (!customerData.value.customer_name) {
		return showError(__("Customer Name is required"));
	}
	//// Neoffice — the number is the field's (mobile_no), no longer the digits ref of the selector.
	if (!customerData.value.mobile_no) {
		return showError(__("Mobile Number is required"));
	}
	//// Neoffice — a number the field refuses (incomplete, too long, not a number) is not saved: the field says why under itself.
	if (!phoneField.value?.check()) return;
	if (isEditMode.value && editingCustomerName.value) {
		await updateCustomerResource.submit();
		return;
	}
	await createCustomerResource.submit();
};

const selectExistingCustomer = () => {
	const customer = existingDuplicate.value?.existing_customer;
	existingDuplicate.value = null;
	if (customer) emit("customer-created", customer);
	show.value = false;
};

const clearExistingDuplicate = () => {
	existingDuplicate.value = null;
};

const resetForm = () => {
	const settings = sellingSettingsResource.data || {};
	Object.assign(customerData.value, {
		customer_name: "",
		mobile_no: "",
		email_id: "",
		customer_group: pickDefault(settings.customer_group, customerGroups.value),
		territory: pickDefault(settings.territory, territories.value, (list) =>
			list.find((n) => n === "All Territories")
		),
		custom_governorate: "",
		custom_district: "",
		custom_first_name: "",
		custom_last_name: "",
	});
	districts.value = [];
	//// Neoffice — the country the field starts in is learned again on the next open.
	phoneCountry.value = "";
	defaultCountryApplied.value = false;
	existingDuplicate.value = null;
};

// =============================================================================
// Watchers
// =============================================================================

watch(
	() => props.initialName,
	(name) => name && (customerData.value.customer_name = name)
);

// Pre-fill form when customer prop changes (edit mode)
watch(
	() => props.customer,
	(customer) => {
		if (customer && typeof customer === "object" && customer.name) {
			applyCustomerToForm(customer);
		}
	},
	{ immediate: true }
);

//// Neoffice — the watcher that split a stored number into dial code + digits is gone: the field reads the number as it is.

watch(
	() => customerData.value.custom_governorate,
	(governorate) => {
		if (governorate) {
			districtsResource.reload();
		} else {
			districts.value = [];
			customerData.value.custom_district = "";
		}
	}
);

//// Neoffice — the watcher that focused the selector's search box is gone with the selector.

watch(
	() => props.modelValue,
	async (isOpen) => {
		if (isOpen) return await loadDialogData();
		// Closed (X / Esc) while the post-create verify step was open: still hand the customer over
		if (createdCustomer.value) {
			const created = createdCustomer.value;
			createdCustomer.value = null;
			emit("customer-created", created);
		}
		emailVerificationLocked.value = false;
		verifiedOverride.value = null;
		freshVerification.value = null;
		resetForm();
	}
);

//// Neoffice — the click-outside listener (mounted, removed before unmount) that closed the selector is gone with it: the field's list closes itself.
</script>

<style scoped>
.sr-only {
	position: absolute;
	width: 1px;
	height: 1px;
	padding: 0;
	margin: -1px;
	overflow: hidden;
	clip: rect(0, 0, 0, 0);
	white-space: nowrap;
	border-width: 0;
}
</style>

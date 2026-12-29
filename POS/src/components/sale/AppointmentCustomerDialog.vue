<template>
	<!-- //// Neoffice — added file (no upstream equivalent). Who is it? Asked before an appointment is collected when it was taken on the phone by a name and a number (29.12.2026: « when you want -->
	<!-- //// to take their money, the customer does not exist »): a customer is made with what was noted, or one the house has is chosen, or nobody is, and the sale is the walk-in customer's. -->
	<Dialog v-model="show" :options="{ title: __('Who is this customer?'), size: 'lg' }">
		<template #body-content>
			<div class="space-y-4" data-test="who-dialog">
				<p
					dir="auto"
					class="text-[15px] leading-snug text-gray-700 dark:text-gray-200"
					data-test="who-noted"
				>
					{{
						__("{0} booked by phone and is not in your customers yet.", [
							appointment.noted?.name || __("This person"),
						])
					}}
				</p>

				<form v-if="!searching" class="space-y-3" @submit.prevent="create">
					<div class="grid gap-3 sm:grid-cols-2">
						<label class="flex flex-col gap-1.5" :class="LABEL"
							>{{ __("First name")
							}}<input
								v-model="person.first_name"
								type="text"
								autocomplete="off"
								data-test="who-first-name"
								:class="FIELD"
						/></label>
						<label class="flex flex-col gap-1.5" :class="LABEL"
							>{{ __("Last name")
							}}<input
								v-model="person.last_name"
								type="text"
								autocomplete="off"
								data-test="who-last-name"
								:class="FIELD"
						/></label>
					</div>
					<div class="flex flex-col gap-1.5" :class="LABEL">
						{{ __("Mobile")
						}}<PhoneField
							ref="phoneField"
							v-model="person.mobile_no"
							:input-class="FIELD"
							data-test="who-mobile"
						/>
					</div>
					<!-- the star of the till's customer form: a customer without an address is made only once the cashier has said that they have none -->
					<label class="flex flex-col gap-1.5" :class="LABEL"
						>{{ __("Email") + " *"
						}}<input
							ref="emailField"
							v-model="person.email_id"
							type="email"
							autocomplete="off"
							data-test="who-email"
							:class="FIELD"
					/></label>
				</form>

				<div v-else class="space-y-1.5">
					<label for="who-search" :class="LABEL">{{ __("Search a customer") }}</label>
					<input
						id="who-search"
						ref="searchField"
						v-model="query"
						type="search"
						autocomplete="off"
						:placeholder="__('Name or mobile')"
						data-test="who-search"
						:class="FIELD"
					/>
					<ul
						v-if="found.length"
						class="max-h-60 overflow-y-auto rounded-xl border border-gray-200 dark:border-gray-700"
					>
						<li v-for="row in found" :key="row.name">
							<button
								type="button"
								:data-test="`who-found-${row.name}`"
								class="flex min-h-[48px] w-full items-center gap-3 px-3 text-start text-[15px] hover:bg-gray-50 dark:hover:bg-gray-800"
								:disabled="working"
								@click="choose(row)"
							>
								<b dir="auto" class="min-w-0 flex-1 truncate">{{
									row.customer_name || row.name
								}}</b
								><span class="text-sm text-gray-500 dark:text-gray-400">{{
									row.mobile_no || ""
								}}</span>
							</button>
						</li>
					</ul>
					<p
						v-else-if="asked"
						class="text-sm text-gray-500 dark:text-gray-400"
						data-test="who-nobody"
					>
						{{ __("No customer found.") }}
					</p>
				</div>

				<!-- noted without a number: the button waits, and says for what -->
				<p
					v-if="!searching && !reachable"
					class="text-sm text-gray-600 dark:text-gray-300"
					data-test="who-unreachable"
				>
					{{ __("Enter a mobile number or an email address to create the customer.") }}
				</p>

				<!-- the number is somebody's already: said before a second file is made, and it may well be another person (a household shares a number) -->
				<div
					v-if="known.length"
					class="space-y-2 rounded-xl bg-yellow-50 px-4 py-3 text-sm text-yellow-900 dark:bg-yellow-400/15 dark:text-yellow-100"
					role="alert"
					data-test="who-known"
				>
					<p>{{ __("This number is already in your customers:") }}</p>
					<button
						v-for="row in known"
						:key="row.name"
						type="button"
						:data-test="`who-known-${row.name}`"
						class="flex min-h-[48px] w-full items-center gap-3 rounded-xl border border-gray-300 bg-white px-4 text-start text-[15px] font-semibold text-gray-900 disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
						:disabled="working"
						@click="choose(row)"
					>
						<span dir="auto" class="min-w-0 flex-1 truncate">{{
							__("It is {0}", [row.customer_name || row.name])
						}}</span
						><span class="text-sm font-normal text-gray-500 dark:text-gray-400">{{
							row.mobile_no || ""
						}}</span>
					</button>
				</div>
				<p
					v-if="why"
					class="rounded-xl bg-yellow-50 px-4 py-3 text-sm text-yellow-900 dark:bg-yellow-400/15 dark:text-yellow-100"
					role="alert"
					data-test="who-refused"
				>
					{{ why }}
				</p>

				<div class="space-y-2 pt-1">
					<button
						v-if="!searching"
						type="button"
						data-test="who-create"
						class="min-h-[48px] w-full rounded-xl bg-gray-900 px-5 text-[15px] font-semibold text-white disabled:opacity-50 dark:bg-gray-100 dark:text-gray-900"
						:disabled="working || !ready"
						@click="create"
					>
						{{
							working
								? __("Loading...")
								: known.length
								? __("It is somebody else: create the customer")
								: __("Create the customer and collect")
						}}
					</button>
					<div class="grid gap-2 sm:grid-cols-2">
						<button
							type="button"
							data-test="who-turn"
							:class="OUTLINED"
							:disabled="working"
							@click="turn"
						>
							{{ searching ? __("Create a customer") : __("Already a customer") }}
						</button>
						<button
							type="button"
							data-test="who-walk-in"
							:class="OUTLINED"
							:disabled="working"
							@click="walkIn"
						>
							{{ __("Walk-in Customer") }}
						</button>
					</div>
				</div>
				<AddressQuestion
					v-if="question"
					:question="question"
					@back="backToTheAddress"
					@none="answerTheAddress({ no_email: 1 })"
					@use="answerTheAddress({ email_id: question.suggestion })"
					@keep="answerTheAddress({ email_kept: 1 })"
				/>
			</div>
		</template>
	</Dialog>
</template>

<script setup>
/**
 * Give an appointment its customer before it is collected. `appointment` carries `noted`, `{ name, phone, email }`. emits `update:modelValue`, and `answered` with the customer,
 * `{ customer, customer_name, mobile_no, email_id, told }` (`told`: what the cashier is warned of), or null: collected as the walk-in customer's. Closed otherwise, nothing is collected.
 */
import { Dialog } from "frappe-ui";
import { computed, nextTick, reactive, ref, watch } from "vue";
import PhoneField from "@/components/common/PhoneField.vue";
import AddressQuestion from "@/components/sale/AddressQuestion.vue";
import { useAppointment } from "@/composables/useAppointment";
import { useCustomerSearchStore } from "@/stores/customerSearch";
import { usePOSShiftStore } from "@/stores/posShift";
import { call } from "@/utils/apiWrapper";
import { customerOfThePerson } from "@/utils/notedPerson";

const props = defineProps({
	modelValue: { type: Boolean, default: false },
	appointment: { type: Object, required: true },
});
const emit = defineEmits(["update:modelValue", "answered"]);

const LABEL = "text-sm font-semibold text-gray-800 dark:text-gray-100";
const FIELD =
	"min-h-[48px] w-full rounded-lg border border-gray-300 bg-white px-3 text-[15px] font-normal text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100";
const OUTLINED =
	"min-h-[48px] rounded-xl border border-gray-300 px-4 text-[15px] font-semibold text-gray-900 disabled:opacity-50 dark:border-gray-600 dark:text-gray-100";

const shiftStore = usePOSShiftStore();
const customerSearchStore = useCustomerSearchStore();
const { setCustomer, refusal } = useAppointment();

const show = computed({
	get: () => props.modelValue,
	set: (value) => emit("update:modelValue", value),
});
const person = reactive(customerOfThePerson(null));
const phoneField = ref(null);
const emailField = ref(null);
const searchField = ref(null);
const searching = ref(false);
const query = ref("");
const found = ref([]);
const asked = ref(false);
const known = ref([]);
// what the site asks about the address before it makes the customer, and what was answered about the address typed
const question = ref(null);
let answered = {};
const why = ref("");
const working = ref(false);
// the reservation asks a name and a way to reach them; it says so itself, and the button waits for it
const reachable = computed(() => Boolean(person.mobile_no || person.email_id.trim()));
const ready = computed(() =>
	Boolean((person.first_name.trim() || person.last_name.trim()) && reachable.value)
);

watch(
	() => props.modelValue,
	(open) => {
		if (!open) return;
		Object.assign(person, customerOfThePerson(props.appointment.noted));
		searching.value = false;
		query.value = "";
		found.value = [];
		asked.value = false;
		known.value = [];
		question.value = null;
		answered = {};
		why.value = "";
		working.value = false;
	},
	{ immediate: true }
);
// another address is another question
watch(
	() => person.email_id,
	() => {
		answered = {};
	}
);
// another number is another question
watch(
	() => person.mobile_no,
	() => {
		known.value = [];
	}
);

let waiting = null;
let turnOf = 0;
watch(query, (text) => {
	clearTimeout(waiting);
	const ticket = ++turnOf;
	asked.value = false;
	if (!text || text.trim().length < 2) {
		found.value = [];
		return;
	}
	waiting = setTimeout(async () => {
		let rows = [];
		try {
			const answer = await call("pos_next.api.customers.get_customers", {
				search_term: text,
				pos_profile: shiftStore.profileName,
				limit: 8,
			});
			const list = answer?.message ?? answer;
			rows = Array.isArray(list) ? list : list?.customers || [];
		} catch {
			rows = [];
		}
		if (ticket !== turnOf) return;
		found.value = rows;
		asked.value = true;
	}, 250);
});

async function turn() {
	searching.value = !searching.value;
	known.value = [];
	why.value = "";
	if (!searching.value) return;
	query.value = props.appointment.noted?.name || "";
	await nextTick();
	searchField.value?.focus();
}

/** What the reservation answered: the customer, a number that is somebody's already, an address that is missing, or why not. */
async function give(asking) {
	if (working.value) return;
	working.value = true;
	why.value = "";
	const answer = await setCustomer(props.appointment.booking, asking);
	// answered, the window stays closed to a second press while it goes away
	if (!answer?.customer) working.value = false;
	if (answer?.duplicates?.length) {
		known.value = answer.duplicates;
		return;
	}
	if (answer?.address) {
		question.value = answer.address;
		return;
	}
	if (!answer?.customer) {
		why.value = refusal.value || __("The till did not get an answer in time.");
		return;
	}
	const { told, ...customer } = answer;
	await customerSearchStore.addCustomerToCache({ ...customer, name: customer.customer });
	show.value = false;
	emit("answered", answer);
}

const create = () => {
	if (!ready.value || phoneField.value?.check() === false) return;
	return give({ person: { ...person, confirmed: known.value.length ? 1 : 0, ...answered } });
};
async function backToTheAddress() {
	question.value = null;
	await nextTick();
	emailField.value?.focus();
	emailField.value?.select();
}
async function answerTheAddress(answer) {
	question.value = null;
	if (answer.email_id) person.email_id = answer.email_id;
	// the watch of the address has forgotten what was answered of the former one
	await nextTick();
	answered = { ...answered, ...answer };
	return create();
}
const choose = (row) => give({ customer: row.name });
function walkIn() {
	// two presses made two drafts of the appointment: the window takes a moment to go
	if (working.value) return;
	working.value = true;
	show.value = false;
	emit("answered", null);
}
</script>

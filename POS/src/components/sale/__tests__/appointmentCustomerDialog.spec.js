//// Neoffice — added file (no upstream equivalent). « Who is this customer? », asked before the appointment of somebody noted on the phone is collected (29.12.2026):
// a customer is made with what was noted, one the house has is chosen, or nobody is. Closed, nothing is collected.
// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (text, args = []) =>
		(args || []).reduce((out, arg, at) => out.replace(`{${at}}`, arg), text);
});
const lane = vi.hoisted(() => ({
	setCustomer: vi.fn(),
	refusal: { __v_isRef: true, value: "" },
	call: vi.fn(async () => []),
	addToCache: vi.fn(async () => undefined),
	valid: true,
}));
vi.mock("frappe-ui", () => ({
	Dialog: {
		props: ["modelValue", "options"],
		template:
			'<div v-if="modelValue"><h2>{{ options.title }}</h2><slot name="body-content" /></div>',
	},
}));
vi.mock("@/components/common/PhoneField.vue", () => ({
	default: {
		props: ["modelValue", "inputClass"],
		emits: ["update:modelValue"],
		methods: { check: () => lane.valid, focus: () => undefined },
		template:
			'<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
	},
}));
vi.mock("@/composables/useAppointment", () => ({ useAppointment: () => lane }));
vi.mock("@/stores/customerSearch", () => ({
	useCustomerSearchStore: () => ({ addCustomerToCache: lane.addToCache }),
}));
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till A" }) }));
vi.mock("@/utils/apiWrapper", () => ({ call: lane.call }));

const { default: AppointmentCustomerDialog } = await import("../AppointmentCustomerDialog.vue");

const MADE = {
	customer: "CUST-9",
	customer_name: "Daniela Rey",
	mobile_no: "+41790416207",
	email_id: "",
};
const KNOWN = { name: "CUST-1", customer_name: "Paul Rey", mobile_no: "+41790416207" };
const open = (noted = { name: "Daniela Rey", phone: "+41790416207", email: "" }) =>
	mount(AppointmentCustomerDialog, {
		props: { modelValue: true, appointment: { booking: "BKG-1", noted } },
		global: { mocks: { __: globalThis.__ } },
	});
const at = (wrapper, name) => wrapper.get(`[data-test='who-${name}']`);
const answers = (wrapper) => wrapper.emitted("answered");
const MISSING = {
	title: "You did not enter an email address",
	lines: [{ text: "Ask for it.", strong: true }],
	suggestion: "",
	back: "Enter it",
	none: "They have none",
	use: "",
	keep: "",
};
const offered = (wrapper) =>
	wrapper
		.findAll("[data-test='address-question'] button")
		.map((button) => button.attributes("data-test"));

beforeEach(() => {
	lane.valid = true;
	lane.refusal.value = "";
	lane.call.mockReset().mockResolvedValue([]);
	lane.addToCache.mockClear();
	lane.setCustomer.mockReset().mockResolvedValue(MADE);
});
afterEach(() => vi.useRealTimers());

describe("who is this customer?", () => {
	it("opens on what was noted on the phone, and wants an address", () => {
		const wrapper = open();
		expect(
			["first-name", "last-name", "mobile", "email"].map(
				(field) => at(wrapper, field).element.value
			)
		).toEqual(["Daniela", "Rey", "+41790416207", ""]);
		expect(at(wrapper, "email").element.closest("label").textContent).toContain("Email *");
		expect(at(wrapper, "create").element.disabled).toBe(false);
	});

	it("makes nobody without an address until the cashier says that they have none", async () => {
		const wrapper = open();
		lane.setCustomer.mockResolvedValueOnce({ address: MISSING });
		await at(wrapper, "create").trigger("click");
		await flushPromises();
		expect(wrapper.get("[data-test='address-question']").text()).toContain("Ask for it.");
		expect(offered(wrapper)).toEqual(["address-back", "address-none"]);
		expect(answers(wrapper)).toBeUndefined();

		// back to the field: nothing is asked of the site, and the question comes again
		await wrapper.get("[data-test='address-back']").trigger("click");
		await flushPromises();
		expect(wrapper.find("[data-test='address-question']").exists()).toBe(false);
		expect(lane.setCustomer).toHaveBeenCalledTimes(1);
		lane.setCustomer.mockResolvedValueOnce({ address: MISSING });
		await at(wrapper, "create").trigger("click");
		await flushPromises();
		expect(lane.setCustomer.mock.lastCall[1].person.no_email).toBeUndefined();

		lane.setCustomer.mockResolvedValueOnce({ ...MADE, told: "Nothing will be sent." });
		await wrapper.get("[data-test='address-none']").trigger("click");
		await flushPromises();
		expect(lane.setCustomer.mock.lastCall[1].person).toMatchObject({
			no_email: 1,
			email_id: "",
		});
		expect(answers(wrapper)).toEqual([[{ ...MADE, told: "Nothing will be sent." }]]);
		expect(lane.addToCache).toHaveBeenCalledWith({ ...MADE, name: "CUST-9" });
	});

	it("takes the address that was meant, or the one typed, and forgets the answer when another is typed", async () => {
		const LOOKS = {
			...MISSING,
			back: "",
			none: "",
			use: "Use it",
			keep: "Keep it",
			suggestion: "lea@gmail.com",
		};
		const wrapper = open();
		await at(wrapper, "email").setValue("lea@gmial.com");
		for (const [answer, person] of [
			["use", { email_id: "lea@gmail.com" }],
			["keep", { email_id: "lea@gmail.com", email_kept: 1 }],
		]) {
			lane.setCustomer.mockResolvedValueOnce({ address: LOOKS });
			await at(wrapper, "create").trigger("click");
			await flushPromises();
			expect(offered(wrapper)).toEqual(["address-use", "address-keep"]);
			lane.setCustomer.mockResolvedValueOnce(null);
			await wrapper.get(`[data-test='address-${answer}']`).trigger("click");
			await flushPromises();
			expect(lane.setCustomer.mock.lastCall[1].person).toMatchObject(person);
		}
		await at(wrapper, "email").setValue("lea@bluewin.ch");
		await at(wrapper, "create").trigger("click");
		expect(lane.setCustomer.mock.lastCall[1].person.email_kept).toBeUndefined();
	});

	it("makes the customer once, keeps it for the search, and says who it is", async () => {
		const wrapper = open();
		await at(wrapper, "email").setValue("essais+daniela@neoemail.ch");
		at(wrapper, "create").trigger("click");
		await at(wrapper, "create").trigger("click");
		await flushPromises();
		expect(lane.setCustomer).toHaveBeenCalledTimes(1);
		expect(lane.setCustomer).toHaveBeenCalledWith("BKG-1", {
			person: {
				first_name: "Daniela",
				last_name: "Rey",
				mobile_no: "+41790416207",
				email_id: "essais+daniela@neoemail.ch",
				confirmed: 0,
			},
		});
		expect(lane.addToCache).toHaveBeenCalledWith({ ...MADE, name: "CUST-9" });
		expect(answers(wrapper)).toEqual([[MADE]]);
		expect(wrapper.emitted("update:modelValue")).toEqual([[false]]);
	});

	it("waits for a name and a way to reach them, and sends no number that is none", async () => {
		const wrapper = open({ name: "Daniela", phone: "", email: "" });
		expect(at(wrapper, "create").element.disabled).toBe(true);
		await at(wrapper, "mobile").setValue("+41 79 12");
		expect(at(wrapper, "create").element.disabled).toBe(false);
		lane.valid = false;
		await at(wrapper, "create").trigger("click");
		expect(lane.setCustomer).not.toHaveBeenCalled();
	});

	it("says a number that is a customer's already: that customer is taken, or another one is made", async () => {
		lane.setCustomer.mockResolvedValueOnce({ duplicates: [KNOWN] });
		const wrapper = open();
		await at(wrapper, "create").trigger("click");
		await flushPromises();
		expect(answers(wrapper)).toBeUndefined();
		expect(at(wrapper, "known").text()).toContain("Paul Rey");

		await at(wrapper, "create").trigger("click");
		await flushPromises();
		expect(lane.setCustomer.mock.lastCall[1].person.confirmed).toBe(1);

		lane.setCustomer.mockResolvedValueOnce({ duplicates: [KNOWN] });
		const other = open();
		await at(other, "create").trigger("click");
		await flushPromises();
		await at(other, "known-CUST-1").trigger("click");
		expect(lane.setCustomer).toHaveBeenLastCalledWith("BKG-1", { customer: "CUST-1" });
	});

	it("asks again when the number changes after that", async () => {
		lane.setCustomer.mockResolvedValueOnce({ duplicates: [KNOWN] });
		const wrapper = open();
		await at(wrapper, "create").trigger("click");
		await flushPromises();
		await at(wrapper, "mobile").setValue("+41 79 041 62 08");
		expect(wrapper.find("[data-test='who-known']").exists()).toBe(false);
		await at(wrapper, "create").trigger("click");
		expect(lane.setCustomer.mock.lastCall[1].person.confirmed).toBe(0);
	});

	it("finds a customer of the house, from the name noted", async () => {
		vi.useFakeTimers();
		lane.call.mockResolvedValue([KNOWN]);
		const wrapper = open();
		await at(wrapper, "turn").trigger("click");
		expect(at(wrapper, "search").element.value).toBe("Daniela Rey");
		await vi.advanceTimersByTimeAsync(300);
		expect(lane.call).toHaveBeenCalledWith("pos_next.api.customers.get_customers", {
			search_term: "Daniela Rey",
			pos_profile: "Till A",
			limit: 8,
		});
		await at(wrapper, "found-CUST-1").trigger("click");
		expect(lane.setCustomer).toHaveBeenCalledWith("BKG-1", { customer: "CUST-1" });
	});

	it("collects without a customer, and asks the site nothing", async () => {
		const wrapper = open();
		await at(wrapper, "walk-in").trigger("click");
		expect(lane.setCustomer).not.toHaveBeenCalled();
		expect(answers(wrapper)).toEqual([[null]]);
	});

	it("answers once, however often it is pressed while the window goes away", async () => {
		const alone = open();
		await at(alone, "walk-in").trigger("click");
		await at(alone, "walk-in").trigger("click");
		expect(answers(alone)).toEqual([[null]]);

		const made = open();
		await at(made, "create").trigger("click");
		await flushPromises();
		await at(made, "create").trigger("click");
		await flushPromises();
		expect(lane.setCustomer).toHaveBeenCalledTimes(1);
		expect(answers(made)).toHaveLength(1);
	});

	it("says what is missing to make a customer of somebody noted without a number", async () => {
		const wrapper = open({ name: "Daniela Rey", phone: "", email: "" });
		expect(at(wrapper, "create").element.disabled).toBe(true);
		expect(at(wrapper, "unreachable").text()).toBe(
			"Enter a mobile number or an email address to create the customer."
		);
		await at(wrapper, "mobile").setValue("+41790416207");
		expect(at(wrapper, "create").element.disabled).toBe(false);
		expect(wrapper.find("[data-test='who-unreachable']").exists()).toBe(false);
	});

	it("says why the site refuses, and stays open", async () => {
		lane.setCustomer.mockResolvedValueOnce(null);
		lane.refusal.value = "This appointment has already been billed.";
		const wrapper = open();
		await at(wrapper, "create").trigger("click");
		await flushPromises();
		expect(at(wrapper, "refused").text()).toBe("This appointment has already been billed.");
		expect([answers(wrapper), wrapper.emitted("update:modelValue")]).toEqual([
			undefined,
			undefined,
		]);
	});
});

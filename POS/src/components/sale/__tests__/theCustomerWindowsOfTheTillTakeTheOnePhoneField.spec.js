//// Neoffice — added file (no upstream equivalent). The customer windows of the till (the form, the one of the customer's own
//// screen) draw the one phone field of the design system (§6.23) through PhoneField.vue: no dial-code selector of their own, no flag fetched from a
//// CDN, a refused number stops the save, the number stored is the field's, in full. Read from their sources, as the other specs of the forms do.
//// Upstream's CreateCustomerDialog.vue is not read here since the merge of develop 74d22c81: no page of ours mounts it, and it is upstream's file untouched.
import { describe, expect, it } from "vitest";
import form from "../CustomerFormDialog.vue?raw";
import display from "../../customer-display/CreateCustomerModal.vue?raw";

const windows = {
	"the compact form": form,
	"the customer's own screen": display,
};

describe.each(Object.entries(windows))("%s", (_name, source) => {
	it("draws the one phone field and no selector of its own", () => {
		expect(source).toContain("<PhoneField");
		expect(source).toContain('import PhoneField from "@/components/common/PhoneField.vue"');
		expect(source).not.toContain("flagcdn.com");
		expect(source).not.toContain("showCountryDropdown");
		expect(source).not.toContain("selectedCountryCode");
		expect(source).not.toContain("countrySearchQuery");
		expect(source).not.toContain("handleFlagError");
	});

	it("stores the number the field gives, not a dial code joined to the digits with a dash", () => {
		expect(source).not.toMatch(/\$\{selectedCountryCode\.value\}-/);
		expect(source).not.toContain("updateMobileNumber");
		expect(source).toMatch(/v-model="(customerData|form)\.mobile_no"/);
	});
});

describe("the windows that save a customer", () => {
	it("do not save a refused number, and say why under the field", () => {
		expect(form).toContain("phoneField.value?.check()");
		expect(display).toContain("phoneField.value?.check()");
	});

	it("start the field in the country of the till's profile, and let a country picked by the person set the territory", () => {
		expect(form).toContain(':country="phoneCountry"');
		expect(form).toContain("@country-change");
		expect(display).toContain(':country="phoneCountry"');
	});
});

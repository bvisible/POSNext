//// Neoffice — added file (no upstream equivalent). What the customer form of the till asks before it saves: the fields it marks with a star are the ones it waits for.
import { describe, expect, it } from "vitest";
import { askedFields, isComplete } from "../customerFormFields";
import formSource from "../../components/sale/CustomerFormDialog.vue?raw";

const PERSON = { first_name: "Ada", last_name: "Martin", mobile_no: "+41 79 000 00 00", email_id: "essais+till@neoemail.ch" };
const COMPANY = { company_name: "Garage Martin", first_name: "", last_name: "", mobile_no: "", email_id: "essais+till@neoemail.ch" };

describe("a new customer", () => {
	it("is a person with a name, a phone and an e-mail", () => {
		expect(isComplete(PERSON, {})).toBe(true);
		for (const field of ["first_name", "last_name", "mobile_no", "email_id"]) {
			expect(isComplete({ ...PERSON, [field]: "  " }, {}), field).toBe(false);
		}
	});

	// 27.12.2026: the form let a company through on its name alone, and the site refused it: a customer is made with an e-mail, where its invoices go
	it("is a company with its name and its e-mail; the phone and the person are free", () => {
		expect(isComplete(COMPANY, { company: true })).toBe(true);
		expect(isComplete({ ...COMPANY, email_id: "" }, { company: true })).toBe(false);
		expect(isComplete({ ...COMPANY, company_name: "" }, { company: true })).toBe(false);
	});
});

describe("a customer who exists", () => {
	it("is saved with its name alone: an old one may have neither phone nor e-mail", () => {
		expect(isComplete({ first_name: "Ada", last_name: "Martin" }, { editing: true })).toBe(true);
		expect(isComplete({ company_name: "Garage Martin" }, { company: true, editing: true })).toBe(true);
		expect(isComplete({ first_name: "Ada" }, { editing: true })).toBe(false);
	});
});

describe("the form", () => {
	it("marks with a star the fields it waits for, and those only", () => {
		expect(askedFields({ company: true })).toEqual(["company_name", "email_id"]);
		for (const field of ["company_name", "first_name", "last_name", "mobile_no", "email_id"]) {
			expect(formSource, field).toMatch(new RegExp(`:placeholder="__\\('[^']+'\\) \\+ star\\('${field}'\\)"`));
		}
		expect(formSource).not.toMatch(/v-model="customerData\.[a-z_]+"[^>]*\+ ' \*'"/);
	});
});

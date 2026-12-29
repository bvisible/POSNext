//// Neoffice — added file (no upstream equivalent). Somebody booked on the phone by a name and a number (29.12.2026): what the windows make of what was typed.
import { describe, expect, it } from "vitest";
import { customerOfThePerson, isANumber, typedFor } from "../notedPerson";

describe("somebody who is no customer yet", () => {
	it("takes a number typed in the search for the mobile, and words for the name", () => {
		expect(typedFor(" Daniela Rey ")).toEqual({ name: "Daniela Rey", phone: "" });
		expect(typedFor("079 041 62 07")).toEqual({ name: "", phone: "079 041 62 07" });
		expect(typedFor("+41 79 041 62 07")).toEqual({ name: "", phone: "+41 79 041 62 07" });
		expect(typedFor(undefined)).toEqual({ name: "", phone: "" });
	});

	it("looks a number up once it is whole", () => {
		expect([isANumber("+41 79 04"), isANumber("079 041 62 07"), isANumber(null)]).toEqual([
			false,
			true,
			false,
		]);
	});

	it("proposes a first name and a last name of what was noted, the number and the address with them", () => {
		expect(
			customerOfThePerson({
				name: "Daniela  Montandon Rey",
				phone: "+41790416207",
				email: "",
			})
		).toEqual({
			first_name: "Daniela",
			last_name: "Montandon Rey",
			mobile_no: "+41790416207",
			email_id: "",
		});
		expect(customerOfThePerson(null)).toEqual({
			first_name: "",
			last_name: "",
			mobile_no: "",
			email_id: "",
		});
	});
});

//// Neoffice — added file (no upstream equivalent). The till's one phone field (PhoneField.vue): the theme's field (flag that opens the list of
//// countries, Switzerland first, a bad number refused) in the three customer windows, where upstream drew a dial-code selector of its own.
//// The theme's script is faked (a handle with the members of neoffice.phone_field.attach); what is asserted is what the till does with it.
/**
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PhoneField from "../PhoneField.vue";

let handle;
let attach;
let wrapper;

function fakeHandle() {
	const listeners = [];
	const h = {
		edited: false,
		initial: "",
		valid_answer: true,
		error_text: "",
		typed: "",
		country_now: "ch",
		on(listener) {
			listeners.push(listener);
			return h;
		},
		get: () => (h.typed ? `+41 ${h.typed}` : ""),
		valid: () => h.valid_answer,
		error: () => h.error_text,
		set: vi.fn((value) => {
			h.initial = value;
			h.edited = false;
		}),
		tidy: vi.fn(),
		start_in: vi.fn(),
		country: () => h.country_now,
		destroy: vi.fn(),
		ready: Promise.resolve(),
		// What the person does: type a number (or choose a country).
		edit(text, type = "input") {
			h.edited = true;
			if (text !== null) h.typed = text;
			for (const listener of listeners) listener(h, { type });
		},
	};
	return h;
}

function theTheme() {
	handle = fakeHandle();
	attach = vi.fn(() => handle);
	window.neoffice_phone_site = { ready: vi.fn(() => Promise.resolve()) };
	window.neoffice = { phone_field: { attach } };
}

async function field(props = {}) {
	wrapper = mount(PhoneField, { props, attachTo: document.body });
	await flushPromises();
	return wrapper;
}

describe("the till's phone field", () => {
	beforeEach(() => {
		theTheme();
	});
	afterEach(() => {
		wrapper?.unmount();
		wrapper = null;
		window.neoffice_phone_site = undefined;
		window.neoffice = undefined;
	});

	it("is drawn by the theme's field, marked so the site script leaves it alone, and starts in the country it is given", async () => {
		await field({
			modelValue: "+41 79 123 45 67",
			country: "FR",
			placeholder: "Phone number *",
		});
		const input = wrapper.find("input");
		expect(input.attributes("data-neo-phone-skip")).toBeDefined();
		expect(input.attributes("type")).toBe("tel");
		expect(attach).toHaveBeenCalledTimes(1);
		expect(attach.mock.calls[0][0]).toBe(input.element);
		expect(attach.mock.calls[0][1]).toEqual({ country: "fr" });
		expect(input.element.value).toBe("+41 79 123 45 67");
		expect(input.attributes("placeholder")).toBe("Phone number *");
	});

	it("gives the number the theme's field gives, in full, only when the person edits it", async () => {
		await field({ modelValue: "079 123 45 67" });
		expect(wrapper.emitted("update:modelValue")).toBeUndefined();
		handle.edit("79 123 45 00");
		expect(wrapper.emitted("update:modelValue").at(-1)).toEqual(["+41 79 123 45 00"]);
	});

	it("says the country the person chose, and the number with it", async () => {
		await field({});
		handle.country_now = "fr";
		handle.edit(null, "countrychange");
		expect(wrapper.emitted("country-change").at(-1)).toEqual(["fr"]);
		handle.edit("6 12 34 56 78");
		expect(wrapper.emitted("country-change").length).toBe(1);
	});

	it("starts in the country of the till's profile when it answers after the field was drawn", async () => {
		await field({ country: "" });
		await wrapper.setProps({ country: "ch" });
		expect(handle.start_in).toHaveBeenCalledWith("ch");
	});

	it("shows what the window gives it afterwards (a customer loaded for editing) without making it an edit", async () => {
		await field({ modelValue: "" });
		await wrapper.setProps({ modelValue: "+41-791234567" });
		expect(handle.set).toHaveBeenCalledWith("+41-791234567");
		expect(wrapper.emitted("update:modelValue")).toBeUndefined();
		handle.edit("79 123 45 67");
		const given = wrapper.emitted("update:modelValue").at(-1)[0];
		await wrapper.setProps({ modelValue: given });
		expect(handle.set).toHaveBeenCalledTimes(1);
		await wrapper.setProps({ modelValue: "" });
		expect(handle.set).toHaveBeenLastCalledWith("");
	});

	it("refuses a number that is not one, under the field and in words, and puts the person back in it", async () => {
		await field({});
		handle.valid_answer = false;
		handle.error_text = "Ce numéro de téléphone est incomplet.";
		handle.edit("12345");
		expect(wrapper.find('[role="alert"]').exists()).toBe(false);
		expect(wrapper.vm.check()).toBe(false);
		await flushPromises();
		expect(wrapper.find('[role="alert"]').text()).toBe(
			"Ce numéro de téléphone est incomplet."
		);
		expect(document.activeElement).toBe(wrapper.find("input").element);
		handle.valid_answer = true;
		handle.edit("79 123 45 67");
		expect(wrapper.vm.check()).toBe(true);
		await flushPromises();
		expect(wrapper.find('[role="alert"]').exists()).toBe(false);
	});

	it("says it on leaving the field, and never refuses a number nobody touched", async () => {
		await field({ modelValue: "12345" });
		handle.valid_answer = false;
		handle.error_text = "Ce numéro de téléphone est incomplet.";
		expect(wrapper.vm.check()).toBe(true);
		handle.edit("123");
		await wrapper.find("input").trigger("blur");
		expect(handle.tidy).toHaveBeenCalled();
		expect(wrapper.find('[role="alert"]').text()).toContain("incomplet");
	});

	it("does not refuse a number while the validation data is not loaded", async () => {
		await field({});
		handle.valid_answer = null;
		handle.edit("79 123");
		expect(wrapper.vm.check()).toBe(true);
	});

	it("takes the field down with the window", async () => {
		await field({});
		wrapper.unmount();
		wrapper = null;
		expect(handle.destroy).toHaveBeenCalled();
	});

	it("stays a plain phone input, giving the text as typed, where the theme is absent", async () => {
		window.neoffice_phone_site = undefined;
		window.neoffice = undefined;
		await field({ modelValue: "079 123 45 67" });
		const input = wrapper.find("input");
		expect(input.element.value).toBe("079 123 45 67");
		expect(input.attributes("readonly")).toBeUndefined();
		await input.setValue("076 000 00 00");
		expect(wrapper.emitted("update:modelValue").at(-1)).toEqual(["076 000 00 00"]);
		expect(wrapper.vm.check()).toBe(true);
	});

	it("is read-only until the theme's field has taken the input over, so no digit is typed into the plain one", async () => {
		let release;
		window.neoffice_phone_site.ready = vi.fn(
			() =>
				new Promise((resolve) => {
					release = resolve;
				})
		);
		wrapper = mount(PhoneField, { props: {}, attachTo: document.body });
		await flushPromises();
		expect(wrapper.find("input").attributes("readonly")).toBeDefined();
		release();
		await flushPromises();
		expect(wrapper.find("input").attributes("readonly")).toBeUndefined();
	});

	it("keeps the list of countries inside the window and lets every clipping ancestor overflow only while the list is open", async () => {
		// A window of the till: a fixed layer (the backdrop, which scrolls), a panel that hides its overflow, a wrapper that scrolls it.
		// The list stays in the panel (a click on a country outside it would be an outside click and would close the window), so what
		// clips it must not, while it is open; the fixed layer keeps its own scrolling.
		const layer = document.createElement("div");
		layer.style.position = "fixed";
		layer.style.overflow = "auto";
		const panel = document.createElement("div");
		panel.style.overflow = "hidden";
		const scroller = document.createElement("div");
		scroller.style.overflow = "auto";
		panel.appendChild(scroller);
		layer.appendChild(panel);
		document.body.appendChild(layer);
		wrapper = mount(PhoneField, { props: {}, attachTo: scroller });
		await flushPromises();
		expect(attach.mock.calls[0][1]).toEqual({});
		const input = wrapper.find("input").element;
		input.dispatchEvent(new CustomEvent("open:countryselector", { bubbles: true }));
		expect(panel.style.overflow).toBe("visible");
		expect(scroller.style.overflow).toBe("visible");
		expect(layer.style.overflow).toBe("auto");
		input.dispatchEvent(new CustomEvent("close:countryselector", { bubbles: true }));
		expect(panel.style.overflow).toBe("hidden");
		expect(scroller.style.overflow).toBe("auto");
		// A window that goes away with its list open gives its overflow back, and a second close is harmless.
		input.dispatchEvent(new CustomEvent("open:countryselector", { bubbles: true }));
		wrapper.unmount();
		wrapper = null;
		expect(panel.style.overflow).toBe("hidden");
		expect(scroller.style.overflow).toBe("auto");
		layer.remove();
	});

	it("hands the panel of a window to the field, so a narrow screen draws its full-screen list inside the window and not on the page", async () => {
		// A Headless UI dialog makes the rest of the page inert: a list on <body> cannot be clicked.
		const panel = document.createElement("div");
		panel.setAttribute("role", "dialog");
		document.body.appendChild(panel);
		wrapper = mount(PhoneField, { props: { country: "ch" }, attachTo: panel });
		await flushPromises();
		expect(attach.mock.calls[0][1]).toEqual({ country: "ch", fullscreen_parent: panel });
		wrapper.unmount();
		wrapper = null;
		panel.remove();
	});

	it("leaves a field that is in no window alone when its list opens", async () => {
		// A page: the field sits in a box that hides its overflow, with no fixed layer above it: nothing is touched.
		const box = document.createElement("div");
		box.style.overflow = "hidden";
		document.body.appendChild(box);
		wrapper = mount(PhoneField, { props: {}, attachTo: box });
		await flushPromises();
		const input = wrapper.find("input").element;
		input.dispatchEvent(new CustomEvent("open:countryselector", { bubbles: true }));
		expect(box.style.overflow).toBe("hidden");
		input.dispatchEvent(new CustomEvent("close:countryselector", { bubbles: true }));
		expect(box.style.overflow).toBe("hidden");
		wrapper.unmount();
		wrapper = null;
		box.remove();
	});
});

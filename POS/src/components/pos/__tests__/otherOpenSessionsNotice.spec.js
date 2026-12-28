/**
 * //// Neoffice — added file (no upstream equivalent). The closing dialog names, at its top, the other sessions open on the till
 * //// (18.12.2026): closing only one's own session leaves them open, and the button that closes every session sat in the footer,
 * //// where nobody looks before the counting is done. A till manager sees who is still open and a button that closes them all; a
 * //// cashier, or a till with no other session, sees nothing.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";

vi.hoisted(() => {
	globalThis.__ = (s, args) =>
		args ? String(s).replace(/\{(\d+)\}/g, (m, i) => args[i] ?? m) : s;
});

const callMock = vi.hoisted(() => vi.fn());
vi.mock("@/utils/apiWrapper", () => ({ call: callMock }));
vi.mock("frappe-ui", () => ({
	Button: defineComponent({
		emits: ["click"],
		setup:
			(props, { slots, emit }) =>
			() =>
				h("button", { onClick: () => emit("click") }, slots.default?.()),
	}),
}));

import OtherOpenSessionsNotice from "../OtherOpenSessionsNotice.vue";

const ROSTER = [
	{ opening_shift: "OPN-1", user: "anna@example.com", full_name: "Anna" },
	{ opening_shift: "OPN-2", user: "ben@example.com", full_name: "Ben" },
	{ opening_shift: "OPN-3", user: "carla@example.com", full_name: "Carla" },
];

async function shown(props = {}, roster = ROSTER) {
	callMock.mockResolvedValue(roster);
	const wrapper = mount(OtherOpenSessionsNotice, {
		props: { posProfile: "Till", openingShift: "OPN-1", canCloseAll: true, ...props },
		global: { mocks: { __: globalThis.__ } },
	});
	await flushPromises();
	return wrapper;
}

afterEach(() => callMock.mockReset());

describe("the other sessions open on the till, at the top of the closing", () => {
	it("names the people whose session is still open, leaving out one's own", async () => {
		const wrapper = await shown();

		expect(wrapper.text()).toContain("Ben");
		expect(wrapper.text()).toContain("Carla");
		expect(wrapper.text()).not.toContain("Anna");
	});

	it("says that closing one's own session leaves the others open", async () => {
		const wrapper = await shown();

		expect(wrapper.text()).toContain("2 other sessions are open on this till");
		expect(wrapper.text()).toContain("Closing only yours leaves them open");
	});

	it("offers to close every session, and says so to the dialog", async () => {
		const wrapper = await shown();

		await wrapper.get("[data-close-all-sessions]").trigger("click");

		expect(wrapper.emitted("close-all")).toHaveLength(1);
	});

	it("shows nothing when one's own is the only session open", async () => {
		const wrapper = await shown({}, [ROSTER[0]]);

		expect(wrapper.find("[data-other-sessions]").exists()).toBe(false);
	});

	it("does not even ask the server when the person may not close the others", async () => {
		const wrapper = await shown({ canCloseAll: false });

		expect(callMock).not.toHaveBeenCalled();
		expect(wrapper.find("[data-other-sessions]").exists()).toBe(false);
	});

	it("shows nothing when the server refuses or answers badly, the dialog goes on", async () => {
		callMock.mockRejectedValue(new Error("refused"));
		const wrapper = mount(OtherOpenSessionsNotice, {
			props: { posProfile: "Till", openingShift: "OPN-1", canCloseAll: true },
			global: { mocks: { __: globalThis.__ } },
		});
		await flushPromises();

		expect(wrapper.find("[data-other-sessions]").exists()).toBe(false);
	});

	// It stays at the top of the closing while one counts; with a phone's keyboard up it stood over the amount being typed (seen in a tab of Chrome, 28.12.2026)
	it("scrolls away with the rest where the keyboard leaves little height", async () => {
		const wrapper = await shown();
		expect(wrapper.find("[data-other-sessions]").classes()).toEqual(expect.arrayContaining(["sticky", "[@media(max-height:480px)]:static"]));
	});

	it("reads again when the till or the session changes", async () => {
		const wrapper = await shown();
		callMock.mockClear();
		callMock.mockResolvedValue([ROSTER[0]]);

		await wrapper.setProps({ posProfile: "Other till" });
		await flushPromises();

		expect(callMock).toHaveBeenCalledTimes(1);
		expect(wrapper.find("[data-other-sessions]").exists()).toBe(false);
	});
});

//// Neoffice — added file (no upstream equivalent). A till closed by mistake is opened again from the opening window (asked on 2026-12-23): the
//// server lists the closings that can be reopened, to a till manager only; the window asks why, says what it does, and gives the session back.
//// The person's own session goes on at once; another person's waits for them, and the till can still be opened.
// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";

const server = vi.hoisted(() => ({ closed: [], call: null, session: null }));

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/\{(\d+)\}/g, (_, i) => args[i]) : s);
});
const TILL = vi.hoisted(() => ({ name: "Bar till", company: "Acme SA", currency: "CHF" }));

vi.mock("@/utils/apiWrapper", () => ({ call: (...args) => server.call(...args) }));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn() }),
}));
vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot /></button>" },
	Dialog: {
		template:
			"<div><slot name='body-header' /><slot name='body-content' /><slot name='actions' /></div>",
	},
	createResource: (options) => {
		const resource = {
			data: null,
			loading: false,
			error: null,
			fetch: vi.fn(async () => {
				if (options.url.endsWith("get_pos_profiles")) resource.data = [TILL];
				if (options.url.endsWith("get_opening_dialog_data")) {
					resource.data = {
						payments_method: [
							{
								name: "1",
								parent: TILL.name,
								mode_of_payment: "Cash",
								currency: "CHF",
								is_cash: 1,
							},
						],
					};
				}
				return resource.data;
			}),
			submit: vi.fn(async () => null),
			reset: vi.fn(),
		};
		return resource;
	},
}));
vi.mock("@/composables/useShift", () => ({
	useShift: () => ({
		createOpeningShift: { loading: false, error: null, reset: vi.fn(), submit: vi.fn() },
		getOpeningDialogData: {},
		checkOpeningShift: { fetch: vi.fn(async () => server.session) },
	}),
}));
vi.mock("@/composables/useFormatters", () => ({
	useFormatters: () => ({ formatDateTime: (value) => value }),
}));
vi.mock("@/components/ShiftClosingDialog.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/components/common/TranslatedHTML.vue", () => ({ default: { template: "<div />" } }));

const { default: ShiftOpeningDialog } = await import("../ShiftOpeningDialog.vue");

const day = (more = {}) => ({
	closing: "CLO-1",
	person: "Anna",
	mine: true,
	closed_on: "18:42",
	tickets: 14,
	refused: "",
	...more,
});

describe("a day closed by mistake", () => {
	let wrapper;
	const asked = () =>
		server.call.mock.calls.filter(([method]) => method.endsWith("reopen_the_day"));

	async function open(...closed) {
		server.closed = closed;
		const router = createRouter({
			history: createMemoryHistory(),
			routes: [{ path: "/", component: { template: "<div />" } }],
		});
		await router.push("/");
		await router.isReady();
		wrapper = mount(ShiftOpeningDialog, {
			props: { modelValue: true },
			global: { plugins: [router], mocks: { __: globalThis.__ } },
		});
		await flushPromises();
	}
	const ask = () => wrapper.find("[data-closing] button").trigger("click");
	const confirm = () => wrapper.find("[data-test=reopen-confirm]");

	beforeEach(() => {
		server.session = null;
		server.call = vi.fn(async (method) => ({
			message: method.endsWith("get_the_closed_day") ? server.closed : {},
		}));
	});
	afterEach(() => wrapper?.unmount());

	it("is proposed under the opening balances, and not to who the server lists nothing for", async () => {
		await open(day());
		expect(wrapper.find("[data-test=closed-day]").text()).toContain("Closed on 18:42 by Anna");
		expect(wrapper.find("[data-test=closed-day]").text()).toContain("its 14 tickets");
		wrapper.unmount();
		await open();
		expect(wrapper.find("[data-test=closed-day]").exists()).toBe(false);
	});

	it("says nothing of the tickets of a day that sold nothing", async () => {
		await open(day({ tickets: 0 }));
		expect(wrapper.find("[data-test=closed-day]").text()).toContain("Closed by mistake?");
		expect(wrapper.find("[data-test=closed-day]").text()).not.toContain("ticket");
		await ask();
		expect(wrapper.find("[data-test=reopen-question]").text()).not.toContain("0 tickets");
	});

	it("says why it stays closed, without a button", async () => {
		await open(day({ refused: "Marc has a session open at another till: close it first." }));
		expect(wrapper.find("[data-closing]").text()).toContain("close it first");
		expect(wrapper.find("[data-closing] button").exists()).toBe(false);
	});

	it("needs a reason, and a few words for « Other »", async () => {
		await open(day());
		await ask();
		expect(confirm().element.disabled).toBe(true);
		await wrapper.find('[data-reason="Other"]').trigger("click");
		expect(confirm().element.disabled).toBe(true);
		await wrapper.find("[data-test=reopen-question] input").setValue("The alarm rang");
		expect(confirm().element.disabled).toBe(false);
	});

	it("gives the person their own session back, and the till goes on with it", async () => {
		await open(day());
		await ask();
		await wrapper.find('[data-reason="Closed too early"]').trigger("click");
		await confirm().trigger("click");
		await flushPromises();
		expect(asked()).toEqual([
			[
				"pos_next.reopening.reopen_the_day",
				{ closing_shift: "CLO-1", reason: "Closed too early", note: "" },
			],
		]);
		expect(wrapper.emitted("shift-opened")).toHaveLength(1);
	});

	it("leaves another person's session to them, and stays on the opening", async () => {
		await open(day({ mine: false }));
		await ask();
		expect(wrapper.find("[data-test=reopen-question]").text()).toContain("session of Anna");
		await wrapper.find('[data-reason="Counted wrong"]').trigger("click");
		server.closed = [];
		await confirm().trigger("click");
		await flushPromises();
		expect(asked()).toHaveLength(1);
		expect(wrapper.emitted("shift-opened")).toBeUndefined();
		expect(wrapper.find("[data-test=closed-day]").exists()).toBe(false);
		expect(wrapper.find("[data-test=opening-cash]").exists()).toBe(true);
	});

	it("says what the server refuses, and lets the person answer again", async () => {
		await open(day());
		await ask();
		await wrapper.find('[data-reason="Counted wrong"]').trigger("click");
		const refused = Object.assign(new Error("x"), { messages: ["The day stays closed."] });
		server.call = vi.fn(async () => {
			throw refused;
		});
		await confirm().trigger("click");
		await flushPromises();
		expect(wrapper.find("[role=alert]").text()).toBe("The day stays closed.");
		expect(confirm().element.disabled).toBe(false);
	});
});

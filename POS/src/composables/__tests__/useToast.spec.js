/** Toasts show one at a time and the latest wins. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (s) => s;
});

const { useToast } = await import("../useToast");

describe("useToast", () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => {
		useToast().clearAllToasts();
		vi.useRealTimers();
	});

	it("replaces the visible toast instead of queueing", () => {
		const toast = useToast();
		toast.showSuccess("first");
		toast.showInfo("second");
		expect(toast.toastNotification.value).toMatchObject({ message: "second", type: "info" });
		expect(toast.toastQueue.value).toHaveLength(0);
		vi.advanceTimersByTime(10000);
		expect(toast.showToast.value).toBe(false);
	});

	it("keeps the latest toast for its full duration", () => {
		const toast = useToast();
		toast.showSuccess("first");
		vi.advanceTimersByTime(3000);
		toast.showError("second");
		vi.advanceTimersByTime(3000);
		expect(toast.showToast.value).toBe(true);
		expect(toast.toastNotification.value.message).toBe("second");
	});

	//// Neoffice — « No more paper […] open the drawer with its key » was gone before it was read (27.12.2026)
	it("keeps a warning that asks for a gesture as long as it is told to, and the next one no longer than usual", () => {
		const toast = useToast();
		toast.showWarning("No more paper", 10000);
		vi.advanceTimersByTime(9000);
		expect(toast.showToast.value).toBe(true);
		vi.advanceTimersByTime(1500);
		expect(toast.showToast.value).toBe(false);
		toast.showWarning("Offer removed");
		vi.advanceTimersByTime(4500);
		expect(toast.showToast.value).toBe(false);
	});

	it("titles warnings as a notice, not a validation error", () => {
		const toast = useToast();
		toast.showWarning("Offer removed");
		expect(toast.toastNotification.value.title).toBe("Warning");
	});

	//// Neoffice — a cut in the middle of a gesture (« Move », « Cancel the order ») ends in the browser's own words, whichever screen catches it (24.12.2026)
	it.each(["Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource."])("says a lost network in the till's words, not the browser's (%s)", (words) => {
		const toast = useToast();
		toast.showError(words);
		expect(toast.toastNotification.value).toMatchObject({ message: "The till could not reach the site.", type: "error" });
		toast.handleError(new TypeError(words), "The order could not be moved");
		expect(toast.toastNotification.value.message).toBe("The till could not reach the site.");
	});

	//// Neoffice — also after what the screen says itself: « Failed to generate QR code: Failed to fetch » (25.12.2026)
	it("says it in the till's words too at the end of a message of its own", () => {
		const toast = useToast();
		toast.showError("Failed to generate QR code: Failed to fetch");
		expect(toast.toastNotification.value.message).toBe("Failed to generate QR code: The till could not reach the site.");
	});

	//// Neoffice — and what a screen has to say of its own is left as it is
	it("leaves a message that says more than the browser's words", () => {
		const toast = useToast();
		toast.showError("Failed to fetch the products from the shop");
		expect(toast.toastNotification.value.message).toBe("Failed to fetch the products from the shop");
	});
});

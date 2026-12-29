//// Neoffice — upstream's composable served its banner (InstallAppBadge.vue): narrow screens only, over the header, in the view of the items only. The banner is gone since 28.12.2026: every screen of the
//// till is offered by one window (components/common/InstallOffer.vue), and so is a device a code has just opened (pages/PairDevice.vue). Left of upstream: the key and the seven days of « later », and
//// the call to the browser's own window.
import { computed, readonly, ref } from "vue";
import { GESTURES, MENU, installWay, runsAsAnApp } from "@/utils/installWay";

const DISMISS_KEY = "pwa-install-dismissed";
const DISMISS_WINDOW_DAYS = 7;
const DISMISS_WINDOW_MS = DISMISS_WINDOW_DAYS * 24 * 60 * 60 * 1000;

const isClient = () => typeof window !== "undefined";

//// Neoffice — upstream's isStandaloneDisplay left: utils/installWay.js says whether the page runs as the installed app (runsAsAnApp), for every screen that asks (28.12.2026).
const hasActiveDismissal = () => {
	if (!isClient()) return false;
	try {
		const stored = localStorage.getItem(DISMISS_KEY);
		if (!stored) return false;
		const dismissedAt = new Date(stored).getTime();
		if (Number.isNaN(dismissedAt)) {
			localStorage.removeItem(DISMISS_KEY);
			return false;
		}

		if (Date.now() - dismissedAt < DISMISS_WINDOW_MS) {
			return true;
		}

		localStorage.removeItem(DISMISS_KEY);
		return false;
	} catch (error) {
		console.warn("[PWA] Failed to read dismissal state", error);
		return false;
	}
};

//// Neoffice — at module level too, see below: « Later » says it for every screen of the till
const snooze = () => {
	try {
		localStorage.setItem(DISMISS_KEY, new Date().toISOString());
	} catch (error) {
		console.warn("[PWA] Failed to snooze the offer to install", error);
	}
};

//// Neoffice — the browser's install invitation is kept at MODULE level (kitchen test, 01.11): it is sent ONCE, when the page loads, long before the program of a slow tablet runs, so index.html takes it
//// from the first line of the page and this module finds it there (28.12.2026). One invitation opens the browser's window once; Chrome sends another after a refusal.
const invitation = ref(null);
// Null, « accepted » (the browser is installing it), « installed » (the browser says it is done)
const stage = ref(null);
// Whether this very page runs without tabs: on a computer Chrome turns the page into the app's window as soon as it is installed
const asAnApp = ref(false);

if (isClient()) {
	//// Neoffice — what the first line of the page kept (index.html)
	invitation.value = window.posInstallInvitation || null;
	asAnApp.value = runsAsAnApp();
	window.addEventListener("beforeinstallprompt", (event) => {
		event.preventDefault();
		//// Neoffice — one invitation for every screen, not one per component
		invitation.value = event;
	});
	window.addEventListener("appinstalled", () => {
		//// Neoffice — the browser says it is done: the offer says where the till is now
		invitation.value = null;
		stage.value = "installed";
	});
	//// Neoffice — on a computer the page becomes the app's window while it is open: upstream looked again only when the tab came back
	const look = () => {
		asAnApp.value = runsAsAnApp();
	};
	//// Neoffice — for the life of the page, as the state itself: upstream's listeners came and went with its banner
	window.matchMedia?.("(display-mode: standalone)")?.addEventListener?.("change", look);
	document.addEventListener("visibilitychange", look);
}

//// Neoffice — the way this browser installs the till, where upstream knew one only: the invitation
const isInstalled = computed(() => stage.value !== null);
const way = computed(() =>
	!isClient() || asAnApp.value || isInstalled.value ? null : installWay({ invited: Boolean(invitation.value) })
);

//// Neoffice — upstream's, for a page that has no component of its own to hide: a refusal is a « later », and a browser that throws is one too
/** Opens the browser's own window. To be called in the very press of a button: the browser refuses it otherwise. Whether the person agreed; a refusal is a « later ». */
async function promptInstall() {
	const event = invitation.value;
	if (!event) return false;
	invitation.value = null;
	try {
		event.prompt();
		const { outcome } = await event.userChoice;
		if (outcome === "accepted") {
			//// Neoffice — the browser may have said « installed » before this answer
			stage.value ??= "accepted";
			return true;
		}
	} catch (error) {
		//// Neoffice — no press behind the call, or an invitation used already
		console.warn("[PWA] The browser did not open its window", error);
	}
	snooze();
	return false;
}

//// Neoffice — the state is the module's: no listener per component any more, as the banner had
/**
 * The installation of the till, as one shared state: the `way` this browser installs it by (utils/installWay.js), null when there is nothing to install.
 */
export function usePWAInstall() {
	return { way, stage: readonly(stage), isInstalled, asAnApp: readonly(asAnApp), promptInstall, snooze, isSnoozed: hasActiveDismissal };
}

//// Neoffice — the « Install the app » entry of the user's menu (kitchen test, 01.11): there whenever the till can be installed from this browser, put off or not.
export function useInstallEntry() {
	const canInstall = computed(() => way.value !== null);

	/** @returns {Promise<{done: boolean}|{manual: true}>} `manual`: this browser has no window to open, the way by hand is to be shown */
	const install = async () => {
		//// Neoffice — by hand on an iPhone and an iPad too, where the window shows the gestures
		if (way.value === GESTURES || way.value === MENU) return { manual: true };
		return { done: await promptInstall() };
	};

	return { canInstall, install }; //// Neoffice — two answers for every device, where upstream gives its window six
}

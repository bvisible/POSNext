//// Neoffice — added file (no upstream equivalent). « Which beeper? » (NeoResto, beepers layer 1): the number of the beeper handed to the guest lives on the order. The till asks it the first time a table
//// (or the counter) is opened empty when the restaurant hands out beepers, and the waiter changes it, or takes it back, from the header. This file is the question and its answers; the window
//// (components/restaurant/BeeperDialog.vue) is mounted once by the page, and the number rides with the ticket (utils/beeperNumbers `beeperPayload`).
////
//// - The question is open while the cart's `beeperAsk` is "open" (asked by itself on an empty order) or "change" (asked from the header). « wait » means it is the next question, behind « How many
////   people? »: the page opens it when that one closes (`releaseAfterCovers`). It lives with the order in the cart store, so that clearing the cart can never leave a window open over an order that is gone.
//// - What the window offers is the server's: the numbers of the restaurant and the ones another open order holds (`get_beepers`), read each time the question opens, because another till may have
////   handed a beeper since. The numbers are shared by every instance of this composable.
//// - Confirming sets the number in the cart. When the order already exists on the server (a saved draft) the number is also saved there (`set_order_beeper`), and a refusal (another till took that number
////   a moment ago) keeps the previous number, reads the numbers again and leaves the window open. Without a draft the number just lives in the cart until the first « Valider » saves it with the order.
//// - Asking never blocks ordering: « Later » (or Escape, or a tap beside the window) leaves the beeper unset, and the header's pastille asks again whenever the waiter wants.
import { computed, ref } from "vue";
import { useToast } from "@/composables/useToast";
import { usePOSCartStore } from "@/stores/posCart";
import { usePOSShiftStore } from "@/stores/posShift";
import { useRestaurantStore } from "@/stores/restaurant";
import { call } from "@/utils/apiWrapper";
import { beeperChoices, normalizeBeeper } from "@/utils/beeperNumbers";

/** The question asked by itself, on an order opened empty: it offers « Later ». */
export const ASK_ON_OPEN = "open";
/** The question asked from the header's pastille: it offers « Cancel ». */
export const ASK_TO_CHANGE = "change";
/** The question that comes next, behind « How many people? ». */
export const ASK_AFTER_COVERS = "wait";

// What the server says of the beepers (`get_beepers`): shared by every instance, as there is one window at a time
const served = ref({ count: 0, taken: {} });
const loading = ref(false);

export function useBeeper() {
	const cartStore = usePOSCartStore();
	const shiftStore = usePOSShiftStore();
	const restaurantStore = useRestaurantStore();
	const { showError } = useToast();
	const busy = ref(false);

	const asking = computed(
		() => cartStore.beeperAsk === ASK_ON_OPEN || cartStore.beeperAsk === ASK_TO_CHANGE
	);
	const mode = computed(() => cartStore.beeperAsk);
	// What the window offers: every number of the restaurant with its state, the order's own one included
	const choices = computed(() =>
		beeperChoices({
			count: served.value.count || restaurantStore.beeperCount,
			taken: served.value.taken,
			current: cartStore.restaurantBeeper,
		})
	);
	// Whether the restaurant hands out beepers at all: the pastille of the header and every question depend on it
	const enabled = computed(() => restaurantStore.useBeepers);

	/** Reads the numbers of the restaurant and the ones in a guest's hand; a failure leaves the last answer (the window still lists the restaurant's numbers). */
	async function load() {
		loading.value = true;
		try {
			const answer = await call("pos_next.api.restaurant.get_beepers", {
				pos_profile: shiftStore.profileName,
			});
			served.value = {
				count: Number(answer?.count) || 0,
				taken: answer?.taken || {},
			};
		} catch (error) {
			console.error("[Beeper] Failed to read the beepers:", error);
		} finally {
			loading.value = false;
		}
	}

	/**
	 * Opens the question.
	 *
	 * @param {"open"|"change"} [how] - "open": asked by itself on a first opening; "change": asked from the header
	 */
	function ask(how = ASK_TO_CHANGE) {
		if (!enabled.value) return;
		cartStore.beeperAsk = how === ASK_ON_OPEN ? ASK_ON_OPEN : ASK_TO_CHANGE;
		load();
	}

	/**
	 * The question an order opened empty asks by itself: only when the restaurant chose to be asked at each opening (the other choice waits for the header's button) and nobody has given one yet. When « How many people? » is still open, this one waits behind it.
	 *
	 * @returns {boolean} Whether the question was opened (or queued)
	 */
	function askOnOpen() {
		if (!enabled.value || !restaurantStore.beeperAsksOnOpen || cartStore.isTakeaway)
			return false;
		if (cartStore.restaurantBeeper !== null) return false;
		if (cartStore.coversAsk !== null) {
			cartStore.beeperAsk = ASK_AFTER_COVERS;
			return true;
		}
		ask(ASK_ON_OPEN);
		return true;
	}

	/** « How many people? » has closed: the question that waited behind it opens now. */
	function releaseAfterCovers() {
		if (cartStore.beeperAsk === ASK_AFTER_COVERS && cartStore.coversAsk === null) {
			ask(ASK_ON_OPEN);
		}
	}

	/**
	 * Saves the beeper on the order that exists, else only in the cart.
	 *
	 * @param {number|null} beeper - 1 to 99, null for the beeper that came back
	 * @returns {Promise<boolean>} Whether the beeper was kept (false: no valid number, a save is on its way, or the server refused it; the previous beeper stays)
	 */
	async function keep(beeper) {
		if (busy.value) return false;
		const draft = cartStore.currentDraftId;
		if (draft) {
			busy.value = true;
			try {
				const saved = await call("pos_next.api.restaurant.set_order_beeper", {
					invoice: draft,
					beeper: beeper ?? 0,
				});
				// The order was left while the server answered: the number belongs to an order that is no longer in front of the waiter
				if (cartStore.currentDraftId !== draft) return false;
				cartStore.setRestaurantBeeper(saved?.beeper ?? beeper);
			} catch (error) {
				console.error("[Beeper] Failed to save the beeper:", error);
				showError(__("Failed to save the beeper"));
				// Another till may have handed that number a moment ago: the window shows what is free now
				load();
				return false;
			} finally {
				busy.value = false;
			}
		} else {
			cartStore.setRestaurantBeeper(beeper);
		}
		cartStore.beeperAsk = null;
		return true;
	}

	/** Keeps the number the waiter chose; anything that is no beeper number keeps nothing. */
	async function confirm(value) {
		const beeper = normalizeBeeper(value);
		return beeper === null ? false : keep(beeper);
	}

	/** « Beeper returned »: the guest brought it back, the order holds none. */
	const giveBack = () => keep(null);

	/** « Later »: the beeper stays unset (or as it was) and the question closes. */
	function later() {
		if (busy.value) return;
		cartStore.beeperAsk = null;
	}

	/** « Cancel »: the question closes and the beeper stays as it was. The same gesture as « Later », named for the header's question. */
	const cancel = later;

	return {
		asking,
		mode,
		busy,
		loading,
		choices,
		enabled,
		load,
		ask,
		askOnOpen,
		releaseAfterCovers,
		confirm,
		giveBack,
		later,
		cancel,
	};
}

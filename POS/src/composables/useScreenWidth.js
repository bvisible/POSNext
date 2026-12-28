//// Neoffice — added file (no upstream equivalent). Whether the screen has room for the card of a drawer beside its work (NeoDrawer.vue): a tablet does, a
//// phone shows one after the other (28.12.2026).
import { onScopeDispose, ref } from "vue";

/** `from`: 768 px for a card that sums up, 1 024 px for one that is read and acted on (`cardReads`), which takes 40 % of the drawer. */
export function useRoomForTheCard(from = 768) {
	const media = typeof matchMedia === "function" ? matchMedia(`(min-width: ${from}px)`) : null;
	const room = ref(media ? media.matches : true);
	const read = (event) => (room.value = event.matches);
	media?.addEventListener?.("change", read);
	onScopeDispose(() => media?.removeEventListener?.("change", read));
	return room;
}

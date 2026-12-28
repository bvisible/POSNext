//// Neoffice — added file (no upstream equivalent). Whether the screen has room for the card of a drawer beside its work (NeoDrawer.vue): a tablet does, a
//// phone shows one after the other (28.12.2026).
import { onScopeDispose, ref } from "vue";

const BESIDE = "(min-width: 768px)";

export function useRoomForTheCard() {
	const media = typeof matchMedia === "function" ? matchMedia(BESIDE) : null;
	const room = ref(media ? media.matches : true);
	const read = (event) => (room.value = event.matches);
	media?.addEventListener?.("change", read);
	onScopeDispose(() => media?.removeEventListener?.("change", read));
	return room;
}

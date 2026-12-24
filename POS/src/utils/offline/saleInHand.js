//// Neoffice — added file (no upstream equivalent). A sale kept on the device is in one hand at a time, across the tabs of this device: the one that sends it, or the waiter who corrects it
//// (24.12.2026). It left while he was correcting it, and was booked twice: as it was, and as he took it again.
import { checkoutTabGuard } from "@/utils/checkoutTabGuard"

/**
 * @param {string} offlineId - The key of the sale
 * @returns {Promise<(() => void)|null>} What lets go of it, or null when it is in another hand. A page that closes lets go of what it held
 */
export async function takeInHand(offlineId) {
	const { ok, release } = await checkoutTabGuard.acquire(`pos_next:kept-sale:${offlineId}`)
	return ok ? release : null
}

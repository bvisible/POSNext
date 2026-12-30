//// Neoffice — added file (no upstream equivalent). The till works the appointments of a salon (NeoSalon, step 2, lot G4; product owner, 10.11.2026):
//// the way it takes a phone's cart over by its code (useShopCart) or a table's order (useOpenTable), plus the gestures of the salon mode: move, cancel,
//// start / pause / finish the time, book. Everything goes through pos_next.api.appointments, which composes the day from the site's lanes.
//// The reservation prepares a draft invoice for the appointment; the till loads its lines into its own cart, each with the person the reservation gave
//// it, PRICED AGAIN at the day's prices (its offers apply, the salon's decision of 10.11), and its payment submits THAT draft (useInvoice.shopCartInvoice),
//// never a second invoice. Offline the cart is made from the agenda the till kept, the sale carries the number of the appointment, and the site
//// replaces the draft when it is synchronised.
import { ref } from "vue"
import { customerOfTheOrder } from "@/composables/useOpenTable"
import { useToast } from "@/composables/useToast"
import { useAppointmentsStore } from "@/stores/appointments"
import { usePOSCartStore } from "@/stores/posCart"
import { usePOSSettingsStore } from "@/stores/posSettings"
import { usePOSShiftStore } from "@/stores/posShift"
import { call } from "@/utils/apiWrapper"
import { stepsOfTheAppointment, textDidNotLeave } from "@/utils/appointments"
import { parseError } from "@/utils/errorHandler"
import { modifiersPriceAdjustment } from "@/utils/modifiersPrice"
import { getCachedItem } from "@/utils/offline"
import { offlineState } from "@/utils/offline/offlineState"

const API = "pos_next.api.appointments"

/** What the site answered, whether the wrapper hands it as `{ message }` or as it is. */
const answerOf = (answer) => answer?.message ?? answer

//// Neoffice — the price a line of the draft starts from, the offers not taken off yet: the cart takes them off its lines itself, and from the draft's own rate they were taken off twice
//// (a service at 65 with 20 % off was rung at 41.60 instead of 52, 24.12.2026). Offline, what the agenda kept of the announcement.
const announcedValueOf = (line) => line.price_list_rate || (line.rate ?? line.announced_rate)

/**
 * One line of a draft (or one step of an appointment, offline) as the cart takes it, at the day's price.
 * The person is the line's own and a line with none is NOT given the person who serves (the work was somebody else's): the payment asks.
 *
 * @param {object} line - `{ item_code, item_name, qty, uom, stock_uom, conversion_factor, image, sales_person, sales_person_name, posa_item_modifiers, price_list_rate }`
 * @param {number|null} dayRate - the unit price of the day, without the options (the till's price list); null: the line's own price
 * @param {boolean} announced - the till collects at the price the booking announced (setting « Price collected »): the line keeps the price of the draft as
 *   it is, the options already part of it (a line offline holds what the agenda kept of the announcement, `announced_rate`); a line with no announced price falls back
 *   to the day's price AND says so (`price_note`). What the reservation says everybody was told (`announced_price`, the offers of that day off) goes with the line: she pays no more
 * @returns {{ item: object, qty: number }}
 */
export function cartLineOfAppointment(line, dayRate = null, announced = false) {
	const adjustment = modifiersPriceAdjustment(line.posa_item_modifiers)
	const announcedValue = announcedValueOf(line)
	const announcedRate = announced && announcedValue != null ? Number(announcedValue) : Number.NaN
	const base = Number(dayRate ?? line.price_list_rate ?? line.rate) || 0
	const rate = Number.isFinite(announcedRate)
		? announcedRate
		: Math.round((base + adjustment) * 1e6) / 1e6
	// Set to collect the announced price, and the price is not known (offline, no price kept with the agenda): the line says so, it never takes the day's price in silence
	const priceNote =
		announced && !Number.isFinite(announcedRate)
			? __("Announced price not known offline: the price of the day is kept.")
			: null
	return {
		qty: Number(line.qty) || 1,
		item: {
			item_code: line.item_code,
			item_name: line.item_name || line.item_code,
			rate,
			price_list_rate: rate,
			uom: line.uom,
			stock_uom: line.stock_uom || line.uom,
			conversion_factor: line.conversion_factor || 1,
			image: line.image,
			// //// Neoffice — a service has no stock: a line that did not say so was an article of which none was left, and its quantity could not be raised (28.12.2026)
			is_stock_item: line.is_stock_item,
			actual_qty: line.actual_qty,
			posa_item_modifiers: line.posa_item_modifiers || null,
			_modifiers_applied: adjustment,
			price_note: priceNote,
			// //// Neoffice — the most she pays, whatever became of the offers since (utils/announcedPrice.js, 28.12.2026)
			announced_price: announced ? (line.announced_price ?? null) : null,
			sales_person: line.sales_person || null,
			sales_person_name: line.sales_person_name || null,
			// Whatever the line holds, the person who serves is not given to it
			keeps_its_person: true,
		},
	}
}

/**
 * The price an appointment step announced, from the agenda the till holds (the reservation's own `price` of the step, options included); for an
 * appointment of one step that says none, the amount the whole appointment announces (per unit); null when it is not known.
 *
 * @param {object} step - a step of the agenda row
 * @param {object} appointment - the row
 * @returns {number|null}
 */
export function announcedPriceOfStep(step, appointment) {
	const own = step?.price
	if (own !== null && own !== undefined && Number.isFinite(Number(own))) return Number(own)
	const steps = stepsOfTheAppointment(appointment).filter((each) => each?.item_code)
	const amount = Number(appointment?.amount)
	if (steps.length === 1 && Number.isFinite(amount) && amount > 0) {
		return Math.round((amount / (Number(step?.qty) || 1)) * 1e6) / 1e6
	}
	return null
}

/** The lines of the sale the site prepared, as one text: a ticket on hold keeps it, and says when they have changed since (`takeBack`). */
const preparedAs = (draft) =>
	JSON.stringify((draft.items || []).map((line) => [line.item_code, Number(line.qty) || 0, Number(line.rate) || 0]))

/**
 * What the cart is told of the appointment it collects: the payment submits the sale the site prepared (useInvoice.shopCartInvoice), never one of the
 * till's own, and what the customer already paid is an amount acquired, like a phone's paid cart.
 * @param {object} draft - the site's answer (take_appointment)
 * @param {object} shown - the appointment as the agenda, or the ticket on hold, showed it
 */
function saleOfTheAppointment(draft, shown) {
	return {
		shopCartInvoice: draft.invoice,
		guestPaidAmount: Number(draft.paid_amount) || 0,
		appointment: {
			booking: draft.booking,
			invoice: draft.invoice,
			// The name the agenda showed first: a booking made at the counter may be on the walk-in customer, whose name says nothing
			customer_name: shown.customer_name || draft.customer_name || null,
			starts_at: draft.starts_at || shown.starts_at || null,
			ends_at: draft.ends_at || shown.ends_at || null,
			paid_amount: Number(draft.paid_amount) || 0,
			payments: draft.payments || [],
			// What the customer chose to pay with online: the page applies it once the cart is there (POSSale.payAsChosenOnline)
			pay_with: draft.pay_with || null,
			prepared_as: preparedAs(draft),
		},
	}
}

//// Neoffice — an appointment on its way into the cart; one for the whole till, whichever window asks
let taking = false

export function useAppointment() {
	const { showSuccess, showWarning, showError } = useToast()
	//// Neoffice — the reason the site gave to the last question that asked for it (`reason`), for the window that is open to say it where the cashier is looking, instead of a toast that goes (the audit of 18.11, voie 4).
	const refusal = ref("")

	const profile = () => usePOSShiftStore().profileName

	//// Neoffice — the site says « Not permitted » and nothing more of an appointment that is not on the agenda this cashier reads that day: cancelled, moved, a colleague's (takeBack says it in words)
	let denied = false

	/**
	 * Ask the site, and say what it refuses in its own words; null when it did. A gesture on an appointment tells the site the day of the agenda it
	 * was touched on: the cashier's right to the appointment is read in the day view of that day.
	 */
	async function ask(method, args, { quiet = false, remember = false, timeout = 0 } = {}) {
		const day = args.booking ? { date: useAppointmentsStore().date } : {}
		//// Neoffice — a question that can stay unanswered (a slow link) gives up after `timeout` ms and says so: the window never stays « working » for ever (the audit of 18.11, voie 4).
		let timer = null
		try {
			const asking = call(`${API}.${method}`, { pos_profile: profile(), ...day, ...args })
			const waited = timeout
				? Promise.race([
						asking,
						new Promise((_, reject) => {
							timer = setTimeout(() => reject(new Error(__("The till did not get an answer in time."))), timeout)
						}),
					])
				: asking
			return answerOf(await waited)
		} catch (error) {
			const message = parseError(error).message
			if (remember) {
				refusal.value = message
				denied = error?.exc_type === "PermissionError"
			}
			if (!quiet) showError(message)
			return null
		} finally {
			clearTimeout(timer)
		}
	}

	/**
	 * The agenda of a day of the till. Nothing is asked without the network (the agenda is the site's).
	 * @returns {Promise<object|null>} `{ available, date, visibility, capabilities, mine, people, appointments }`, or null when it could not be read
	 */
	async function loadDay(date = null) {
		if (offlineState.isOffline) return null
		return ask("get_appointments", { date }, { quiet: true })
	}

	/**
	 * The week of a day at a glance, Monday to Sunday: how much time the team still has each day (NeoSalon B', 16.11.2026).
	 * @returns {Promise<object|null>} `{ available, days: [{ date, working, worked_minutes, free_minutes }] }`, or null
	 */
	async function loadWeek(date = null) {
		if (offlineState.isOffline) return null
		return ask("get_week", { date }, { quiet: true })
	}

	/** The price of the day of an item at this till (its price list, for this customer), or null when it cannot be asked. */
	async function dayRateOf(line, customer) {
		//// Neoffice — a variant of a service (long hair) or a person with a price of her own: the reservation says the day's price, the price list only knows the article's (24.12.2026)
		if (line.day_rate !== null && line.day_rate !== undefined && Number.isFinite(Number(line.day_rate))) return Number(line.day_rate)
		if (!offlineState.isOffline) {
			try {
				const details = answerOf(
					await call("pos_next.api.items.get_item_details", {
						item_code: line.item_code,
						pos_profile: profile(),
						customer: customer || undefined,
						qty: Number(line.qty) || 1,
						uom: line.uom,
					}),
				)
				const rate = Number(details?.price_list_rate ?? details?.rate)
				if (Number.isFinite(rate) && rate >= 0) return rate
			} catch {
				// The till's own cache then, and the draft's price in the last resort (a line is never lost for a price)
			}
		}
		const cached = await getCachedItem(line.item_code).catch(() => null)
		const rate = Number(cached?.price_list_rate ?? cached?.rate)
		return Number.isFinite(rate) && rate >= 0 ? rate : null
	}

	/**
	 * Put lines in the cart, each with its person: at the day's prices (proposed), or, where the till is set to collect the price announced at booking
	 * (« Price collected »), at the draft's own rates: the day's price is then not even asked.
	 */
	async function fillTheCart(lines, customer) {
		const cartStore = usePOSCartStore()
		const announced = usePOSSettingsStore().appointmentsAtTheAnnouncedPrice
		await cartStore.clearCart()
		for (const line of lines) {
			const { item, qty } = cartLineOfAppointment(
				line,
				announced && announcedValueOf(line) != null
					? null
					: await dayRateOf(line, customer),
				announced,
			)
			cartStore.addItem(item, qty)
		}
	}

	const cartIsEmpty = () => {
		if (!usePOSCartStore().invoiceItems.length) return true
		showWarning(__("Empty the cart before taking over an appointment."))
		return false
	}

	/**
	 * Take an appointment over: its draft is read, the cart is emptied and takes its lines at the day's prices.
	 * Offline (or with no draft to read) the cart is made from the agenda row: the sale then carries the appointment and the site replaces the draft.
	 * @param {object} appointment - a row of the agenda
	 * @returns {Promise<boolean>} whether the appointment is in the cart; false when it was refused (the message is said) or the cart is not empty
	 */
	async function takeAppointment(appointment) {
		//// Neoffice — « Collect » pressed twice: the first press is still reading the draft, the second would fill the cart on top of it (30.12.2026)
		if (taking) return false
		taking = true
		try {
			return await takeIntoTheCart(appointment)
		} finally {
			taking = false
		}
	}

	async function takeIntoTheCart(appointment) {
		if (!cartIsEmpty()) return false
		const cartStore = usePOSCartStore()
		if (offlineState.isOffline) return takeOffline(appointment)
		const draft = await ask("take_appointment", {
			booking: appointment.booking,
		})
		if (!draft?.invoice) return false
		await fillTheCart(
			draft.items.filter((line) => !line.is_free_item),
			draft.customer,
		)
		cartStore.$patch(saleOfTheAppointment(draft, appointment))
		if (draft.customer) await cartStore.setCustomer(customerOfTheOrder(draft))
		showSuccess(
			__("Appointment of {0} taken over.", [
				appointment.customer_name || draft.customer_name || draft.booking,
			]),
		)
		return true
	}

	/**
	 * A ticket held with an appointment in its cart is opened again: what the cart must hold for its payment to collect THAT appointment.
	 * The site is asked again, since the appointment may have been collected or cancelled while the ticket waited; without the network the ticket goes on as it was held.
	 * @param {object} held - the appointment the ticket kept (posDrafts.saveDraftInvoice)
	 * @returns {Promise<object|null>} what to patch the cart with, or null when the site refuses: its reason is said, and the ticket stays on hold
	 */
	async function takeBack(held) {
		if (offlineState.isOffline) {
			return { shopCartInvoice: held.invoice || null, guestPaidAmount: Number(held.paid_amount) || 0, appointment: { ...held } }
		}
		refusal.value = ""
		denied = false
		const day = held.starts_at?.slice(0, 10)
		const draft = await ask("take_appointment", { booking: held.booking, ...(day ? { date: day } : {}) }, { quiet: true, remember: true })
		if (!draft?.invoice) {
			const why = denied
				? __("It is no longer on your agenda of that day: it may have been cancelled or moved.")
				: refusal.value || __("The till did not get an answer in time.")
			showError(`${__("The appointment of this held ticket cannot be collected:")} ${why}`)
			return null
		}
		const sale = saleOfTheAppointment(draft, held)
		// Said above the cart until it is paid (AppointmentBanner), through another hold as well: the till shows one message at a time, and « Held invoice opened » hid this one
		sale.appointment.changed_on_hold = Boolean(held.changed_on_hold || (held.prepared_as && held.prepared_as !== sale.appointment.prepared_as))
		return sale
	}

	/** The cart of an appointment made from what the till kept of the agenda, for a till with no network: there is no draft to pay, there is a sale to make. */
	async function takeOffline(appointment) {
		const cartStore = usePOSCartStore()
		const steps = stepsOfTheAppointment(appointment).filter((step) => step?.item_code)
		if (!steps.length) {
			showWarning(__("This appointment cannot be taken without the network."))
			return false
		}
		await fillTheCart(
			steps.map((step) => ({
				item_code: step.item_code,
				item_name: step.label,
				qty: step.qty || 1,
				posa_item_modifiers: step.options,
				// Not `rate`: that one is a draft's, which the day's price may replace; this is what the agenda kept of the announcement
				announced_rate: announcedPriceOfStep(step, appointment),
				announced_price: step.announced_price,
				day_rate: step.day_rate,
				is_stock_item: step.is_stock_item, // //// Neoffice — see cartLineOfAppointment
				sales_person: step.sales_person,
				sales_person_name: step.sales_person_name,
			})),
			appointment.customer,
		)
		cartStore.$patch({
			shopCartInvoice: null,
			appointment: {
				booking: appointment.booking,
				invoice: null,
				customer_name: appointment.customer_name || null,
				starts_at: appointment.starts_at || null,
				ends_at: appointment.ends_at || null,
				paid_amount: 0,
				payments: [],
			},
		})
		if (appointment.customer) {
			await cartStore.setCustomer({
				name: appointment.customer,
				customer_name: appointment.customer_name || appointment.customer,
			})
		}
		showSuccess(
			__("Appointment of {0} taken over.", [
				appointment.customer_name || appointment.booking,
			]),
		)
		return true
	}

	/** Whether an appointment could go to this hour (and to this person): `{ ok, why }`, or null when it could not be asked. */
	//// Neoffice — `day`: the day the appointment is on, when it is not the one the agenda shows (set aside, 23.12.2026): the site reads there whether the cashier may work it
	function checkMove(booking, startsAt, salesPerson = null, day = null) {
		return ask(
			"check_appointment_move",
			{ booking, starts_at: startsAt, sales_person: salesPerson, ...(day ? { date: day } : {}) },
			{ quiet: true },
		)
	}

	/** The cabins an appointment could be in: `[{ name, label, color, current, free, why }]` (empty for a service that asks for none). */
	async function cabinsOf(booking) {
		const list = await ask("get_appointment_cabins", { booking }, { quiet: true })
		return Array.isArray(list) ? list : []
	}

	/**
	 * What each day from `start` to `end` is for the business, and who is away (NeoSalon, voie 4, 19.11.2026): `{ available, days, absences }`, or null when it could not be read.
	 */
	async function calendarOf(start, end) {
		if (offlineState.isOffline) return null
		return ask("get_calendar", { start, end }, { quiet: true })
	}

	/**
	 * The customer's file of an appointment, read only: `{ has_record, agreement: { state, on }, formula, allergy }`, or null (the site keeps none, or it could not be read). Never the health remarks.
	 */
	async function fileOf(booking) {
		return ask("get_appointment_file", { booking }, { quiet: true })
	}

	//// Neoffice — what a customer has already done and bought, beside the appointment being booked (23.12.2026): the site words it and decides who reads what.
	/** The card of a customer (the shape of `_brief`, pos_next.api.appointments), or null: nothing to say, nothing the cashier may read, no network. */
	async function briefOf(customer) {
		if (offlineState.isOffline || !customer) return null
		return ask("get_customer_brief", { customer }, { quiet: true, timeout: 8000 })
	}

	/** What the site's assistant says of it, asked once the card is on the screen; "" when it says nothing or takes too long. */
	async function sentenceOf(customer) {
		if (offlineState.isOffline || !customer) return ""
		return (await ask("get_customer_sentence", { customer }, { quiet: true, timeout: 12000 })) || ""
	}

	/** Put an appointment in another cabin (the reservation asks again, under its locks). @returns {Promise<object|null>} `{ booking, from, to }` */
	async function changeCabin(booking, equipment) {
		const done = await ask("change_appointment_cabin", { booking, equipment })
		if (done)
			showSuccess(
				done.to?.label
					? __("The appointment is now in {0}.", [done.to.label])
					: __("The cabin of the appointment has been changed."),
			)
		return done
	}

	//// Neoffice — another variant for an appointment already taken: she booked « short hair » and comes with long hair (24.12.2026)
	/**
	 * What the service of a step could be instead: `{ title, service, person, variants: [{ name, label, current, minutes, ends_at, price, over, notes }] }`, or null: the reservation
	 * refuses (`refusal` says why) or could not be asked.
	 */
	async function variantsOf(booking) {
		refusal.value = ""
		const answer = await ask("get_appointment_variants", { booking }, { quiet: true, remember: true, timeout: 15000 })
		return Array.isArray(answer?.variants) ? answer : null
	}

	/** Give the service of a step this variant: its length and its price follow. @returns {Promise<object|null>} `{ booking, label, from, to, price, over, notes, invoice }` */
	async function changeVariant(booking, variant) {
		const done = await ask("change_appointment_variant", { booking, variant })
		if (done) showSuccess(__("The appointment is now « {0} ».", [done.label]))
		return done
	}

	//// Neoffice — a text asked for that did not leave (30.12.2026): somebody still has to tell the customer
	function sayIfNotTexted(notify, done) {
		if (textDidNotLeave(notify, done)) showWarning(__("The SMS could not be sent: call the customer."))
	}

	/** Move an appointment, warning the customer as `notify` says (`notifyFor`). @returns {Promise<object|null>} `{ booking, from, to, provider_changed, notified }` */
	async function move(
		booking,
		startsAt,
		//// Neoffice — `day`: as for `checkMove`, above
		{ salesPerson = null, notify = 1, day = null } = {},
	) {
		const done = await ask("move_appointment", {
			booking,
			starts_at: startsAt,
			sales_person: salesPerson,
			notify,
			...(day ? { date: day } : {}),
		})
		if (done) showSuccess(__("The appointment has been moved."))
		sayIfNotTexted(notify, done)
		return done
	}

	//// Neoffice — the cashier takes an appointment nobody has: it becomes hers, alone (neoffice-maintenance#3185, Jérémy, 20.11.2026: « Oui, elle le prend »). Needs the network: the site decides, under its own lock,
	//// and says in words why not (somebody has it since, she does not give the service, she is busy then).
	/** Take an appointment nobody has. @returns {Promise<object|null>} `{ booking, sales_person, sales_person_name }` */
	async function claim(booking) {
		if (offlineState.isOffline) {
			showWarning(__("Taking an appointment needs the network."))
			return null
		}
		const done = await ask("claim_appointment", { booking })
		if (done) showSuccess(__("The appointment is yours."))
		return done
	}

	/**
	 * Cancel an appointment, or mark it absent (`reason`: `cancelled` | `no_show`).
	 * @returns {Promise<object|null>} `{ booking, state, refunded, to_refund, refund_notice, notified, card, charged }`
	 */
	//// Neoffice — `charge`: what was pressed for an appointment a card vouches for (28.12.2026), true to charge it, false to ask nothing. Left out, nothing is charged.
	async function cancel(booking, { reason = "cancelled", notify = 1, charge = null } = {}) {
		const done = await ask("cancel_appointment", {
			booking,
			reason,
			notify,
			...(charge == null ? {} : { charge: charge ? 1 : 0 }),
		})
		if (done)
			showSuccess(
				reason === "no_show"
					? __("The appointment is marked absent.")
					: __("The appointment has been cancelled."),
			)
		sayIfNotTexted(notify, done)
		return done
	}

	/**
	 * A gesture of the time (`start`, `undo_start`, `pause`, `finish`): the server reads its clock, the till sends no hour. Needs the network.
	 * `startedAt`: the start `undo_start` takes back, as the clock said it (`last_start`).
	 * @returns {Promise<object|null>} `{ booking, clock }`
	 */
	async function clock(booking, action, salesPerson = null, startedAt = null) {
		if (offlineState.isOffline) {
			showWarning(__("The time of an appointment needs the network."))
			return null
		}
		return ask("clock_appointment", {
			booking,
			action,
			sales_person: salesPerson,
			...(startedAt ? { started_at: startedAt } : {}),
		})
	}

	/** What can be booked at this till: `[{ item_code, label, price, duration_minutes, category, category_rank, options, people }]`. */
	async function services() {
		return (await ask("get_services", {}, { quiet: true })) || []
	}

	/** The free slots of a day for a chain of services, for a customer once she is chosen: `[{ starts_at, ends_at, sales_person, sales_person_name, fit, lost_minutes, more_minutes }]`. */
	async function slots(date, items, salesPerson = null, customer = null) {
		return (
			(await ask("get_slots", {
				date,
				items: JSON.stringify(items),
				sales_person: salesPerson,
				...(customer ? { customer } : {}),
			})) || []
		)
	}

	//// Neoffice — an appointment taken on the phone by a name and a number has no customer: who they are is said when they come (29.12.2026)
	/**
	 * Give an appointment its customer: `customer`, one the site has, or `person`, `{ first_name, last_name, mobile_no, email_id, confirmed }`, for whom one is made.
	 * @returns {Promise<object|null>} `{ customer, customer_name, mobile_no, email_id }`, `{ duplicates }` when the number is a customer's already, or null: refused (`refusal` says why)
	 */
	async function setCustomer(booking, { customer = null, person = null } = {}) {
		refusal.value = ""
		return ask(
			"set_appointment_customer",
			{ booking, customer, person: person ? JSON.stringify(person) : null },
			{ quiet: true, remember: true, timeout: 20000 },
		)
	}

	/** The customers who have this number already, `[{ name, customer_name, mobile_no }]`; [] when nobody has, or when the site cannot say. */
	async function customersOfNumber(phone) {
		try {
			return answerOf(await call("neoffice_theme.booking.noted.customers_of_number", { pos_profile: profile(), phone })) || []
		} catch {
			return []
		}
	}

	/** Book a new appointment. @returns {Promise<object|null>} `{ booking, starts_at }` */
	async function book(
		customer,
		items,
		startsAt,
		{ salesPerson = null, notify = true, person = null } = {},
	) {
		const done = await ask("book_appointment", {
			customer,
			//// Neoffice — somebody on the phone who is no customer yet, `{ name, phone }` (29.12.2026)
			...(person ? { person: JSON.stringify(person) } : {}),
			items: JSON.stringify(items),
			starts_at: startsAt,
			sales_person: salesPerson,
			notify: notify ? 1 : 0,
		})
		if (done) showSuccess(__("The appointment is booked."))
		return done
	}

	/**
	 * Repeat an appointment every so many weeks: the preview of its dates (`confirm` false: nothing is written), then their booking (`confirm` true).
	 * `changes` is `{ "<index>": "YYYY-MM-DD HH:MM" }`, a date the cashier changed by hand. Needs the network.
	 * @returns {Promise<object|null>} `{ mode: "preview", every_weeks, max, dates }` or `{ mode: "booked", series, booked, skipped }`
	 */
	async function repeat(
		booking,
		{ everyWeeks, count = null, until = null, changes = null, confirm = false } = {},
	) {
		refusal.value = ""
		if (offlineState.isOffline) {
			//// Neoffice — the window says it where it is open; a toast only for the booking, the gesture the cashier made.
			refusal.value = __("Repeating an appointment needs the network.")
			if (confirm) showWarning(refusal.value)
			return null
		}
		//// Neoffice — the dates asked are said by the window (`refusal`), the booking also by a toast; both stop waiting (15 s for the dates, 30 s for the booking: the reservation checks each date).
		const done = await ask(
			"repeat_appointment",
			{
				booking,
				every_weeks: everyWeeks,
				count,
				until,
				changes: changes && Object.keys(changes).length ? JSON.stringify(changes) : null,
				confirm: confirm ? 1 : 0,
			},
			{ quiet: !confirm, remember: true, timeout: confirm ? 30000 : 15000 },
		)
		return done
	}

	return {
		loadDay,
		loadWeek,
		takeAppointment,
		setCustomer,
		customersOfNumber,
		takeBack,
		checkMove,
		move,
		claim,
		cabinsOf,
		fileOf,
		briefOf,
		sentenceOf,
		calendarOf,
		changeCabin,
		variantsOf,
		changeVariant,
		cancel,
		clock,
		services,
		slots,
		book,
		repeat,
		refusal,
	}
}

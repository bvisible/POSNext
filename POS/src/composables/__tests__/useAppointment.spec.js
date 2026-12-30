//// Neoffice — added file (no upstream equivalent). The till works the appointments of a salon (NeoSalon, step 2, lot G4; product owner, 10.11.2026).
// The reservation's draft is loaded into the cart: each line with its person, priced again at the DAY'S prices (the till's offers apply), the customer, what was
// already paid, and the payment submits THAT draft. A refusal is said in the lane's words and leaves the cart as it was; a cart that is not empty refuses before
// asking; without the network the cart is made from the agenda the till kept; the time of an appointment needs the network.
// @vitest-environment jsdom
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { useAppointmentsStore } from "@/stores/appointments"

const toast = vi.hoisted(() => {
	globalThis.__ = (s, args) =>
		args ? args.reduce((out, arg, at) => out.replace(`{${at}}`, arg), s) : s
	return {}
})
const settings = vi.hoisted(() => ({
	enableSalesPersons: true,
	trackProductSalesByPerson: false,
	blockBeyondTheStock: false,
	shouldEnforceStockValidation() {
		return this.blockBeyondTheStock
	},
}))
const call = vi.hoisted(() => vi.fn())
const network = vi.hoisted(() => ({ isOffline: false }))
const cached = vi.hoisted(() => ({ items: {} }))

vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({ valid: true })),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
}))
vi.mock("@/composables/useToast", () => ({
	useToast: () => {
		Object.assign(toast, {
			showSuccess: vi.fn(),
			showError: vi.fn(),
			showWarning: vi.fn(),
			showInfo: vi.fn(),
		})
		return toast
	},
}))
vi.mock("@/utils/offline", () => ({
	isOffline: () => network.isOffline,
	getCachedItem: vi.fn(async (code) => cached.items[code] || null),
}))
vi.mock("@/utils/offline/offlineState", () => ({ offlineState: network }))
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => settings }))
vi.mock("@/stores/posShift", () => ({
	usePOSShiftStore: () => ({ profileName: "Till A" }),
}))
vi.mock("@/utils/apiWrapper", () => ({ call }))
vi.mock("@/composables/useOpenTable", () => ({
	customerOfTheOrder: (order) => ({
		name: order.customer,
		customer_name: order.customer_name || order.customer,
	}),
}))

const { usePOSCartStore } = await import("@/stores/posCart")
const { forgetItemKinds } = await import("@/utils/itemKinds")
const { useAppointment, cartLineOfAppointment, announcedPriceOfStep } = await import(
	"../useAppointment"
)

const line = (code, name, rate, person, extra = {}) => ({
	item_code: code,
	item_name: name,
	qty: 1,
	rate,
	price_list_rate: rate,
	uom: "Nos",
	stock_uom: "Nos",
	conversion_factor: 1,
	sales_person: person,
	sales_person_name: person,
	...extra,
})
const draft = {
	booking: "BKG-1",
	invoice: "ACC-SINV-1",
	customer: "CUST-7",
	customer_name: "Mme Dupont",
	starts_at: "2026-11-10 09:30:00",
	ends_at: "2026-11-10 12:15:00",
	paid_amount: 40,
	payments: [{ mode_of_payment: "Wallee", amount: 40 }],
	items: [
		line("COUPE", "Coupe femme", 65, "Sonia"),
		line("COULEUR", "Couleur", 78, "Luc"),
		line("SOIN", "Soin", 32, null),
	],
}
const row = {
	key: "BKG-1",
	booking: "BKG-1",
	customer: "CUST-7",
	customer_name: "Mme Dupont",
	starts_at: "2026-11-10 09:30:00",
	ends_at: "2026-11-10 12:15:00",
	steps: [
		{
			item_code: "COUPE",
			label: "Coupe femme",
			qty: 1,
			options: null,
			sales_person: "Sonia",
			sales_person_name: "Sonia",
		},
		{
			item_code: "COULEUR",
			label: "Couleur",
			qty: 1,
			options: JSON.stringify([
				{ group: "Length", options: [{ name: "Mid", price_adjustment: 15 }] },
			]),
			sales_person: "Luc",
			sales_person_name: "Luc",
		},
	],
}
const asked = (suffix) =>
	call.mock.calls.filter(([method]) => method.endsWith(suffix))
// The day's prices of the till: its price list says 70 for a cut and 80 for a colour
const DAY = { COUPE: 70, COULEUR: 80, SOIN: 32 }
const answerTheTill = (extra = {}) =>
	call.mockImplementation(async (method, args) => {
		if (method.endsWith("take_appointment")) return { message: draft }
		if (method.endsWith("get_item_details"))
			return { message: { price_list_rate: DAY[args.item_code] } }
		return { message: extra[method.split(".").pop()] ?? {} }
	})

describe("a line of an appointment, as the cart takes it", () => {
	it("is at the day's price plus its options, keeps its person and is never given the one who serves", () => {
		const options = JSON.stringify([
			{ group: "Length", options: [{ name: "Mid", price_adjustment: 15 }] },
		])

		const { item, qty } = cartLineOfAppointment(
			line("COULEUR", "Couleur", 78, "Luc", {
				posa_item_modifiers: options,
				qty: 2,
			}),
			80,
		)

		expect(qty).toBe(2)
		expect([item.rate, item.price_list_rate, item._modifiers_applied]).toEqual([
			95, 95, 15,
		])
		expect([
			item.sales_person,
			item.keeps_its_person,
			item.posa_item_modifiers,
		]).toEqual(["Luc", true, options])
	})

	it("falls back to the price of the draft when the day's price cannot be asked, and to nothing for a line with no person", () => {
		const { item } = cartLineOfAppointment(line("SOIN", "Soin", 32, null), null)

		expect([item.rate, item.sales_person, item.keeps_its_person]).toEqual([
			32,
			null,
			true,
		])
	})
})

describe("the till works an appointment", () => {
	let cart
	beforeEach(() => {
		setActivePinia(createPinia())
		useAppointmentsStore().day = "2026-11-10"
		forgetItemKinds()
		call.mockReset()
		network.isOffline = false
		cached.items = {}
		Object.assign(settings, {
			enableSalesPersons: true,
			trackProductSalesByPerson: false,
			appointmentsAtTheAnnouncedPrice: false,
		})
		cart = usePOSCartStore()
		cart.setPosProfile("Till A")
	})
	const lines = () => cart.invoiceItems.filter((item) => !item.is_free_item)

	it("fills the cart once when « Collect » is pressed twice", async () => {
		answerTheTill()

		const both = await Promise.all([
			useAppointment().takeAppointment(row),
			useAppointment().takeAppointment(row),
		])

		expect(both).toEqual([true, false])
		expect(asked("take_appointment")).toHaveLength(1)
		expect(lines()).toHaveLength(3)
	})

	it("takes the next one after a refusal", async () => {
		call.mockRejectedValueOnce(new Error("The site is away"))
		expect(await useAppointment().takeAppointment(row)).toBe(false)
		answerTheTill()
		expect(await useAppointment().takeAppointment(row)).toBe(true)
	})

	it("takes a draft over: the lines at the day's prices, each with its person, the acquired amount, the draft to pay and whose appointment it is", async () => {
		answerTheTill()

		const taken = await useAppointment().takeAppointment(row)

		expect(taken).toBe(true)
		expect(
			lines().map((item) => [item.item_code, item.rate, item.sales_person]),
		).toEqual([
			["COUPE", 70, "Sonia"],
			["COULEUR", 80, "Luc"],
			["SOIN", 32, null],
		])
		expect(cart.shopCartInvoice).toBe("ACC-SINV-1")
		expect(cart.guestPaidAmount).toBe(40)
		expect(cart.appointment).toMatchObject({
			booking: "BKG-1",
			invoice: "ACC-SINV-1",
			customer_name: "Mme Dupont",
			paid_amount: 40,
		})
		expect(asked("take_appointment")[0][1]).toEqual({
			pos_profile: "Till A",
			date: "2026-11-10",
			booking: "BKG-1",
		})
	})

	// 28.12.2026: « out of stock » for a second cut, a service the line did not say had no stock
	it("lets a service be sold twice, and still counts the stock of an article", async () => {
		settings.blockBeyondTheStock = true
		const [cut, colour, care] = draft.items
		const stocked = [{ ...cut, is_stock_item: 0 }, { ...colour, is_stock_item: 0 }, { ...care, is_stock_item: 1, actual_qty: 1 }]
		call.mockImplementation(async (method, args) => {
			if (method.endsWith("take_appointment")) return { message: { ...draft, items: stocked } }
			if (method.endsWith("get_item_details")) return { message: { price_list_rate: DAY[args.item_code] } }
			return { message: {} }
		})
		await useAppointment().takeAppointment(row)

		for (const code of ["COUPE", "SOIN"]) {
			const line = lines().find((item) => item.item_code === code)
			await cart.updateItemQuantity(line.item_code, 2, line.uom, line)
		}
		expect(lines().map((item) => [item.item_code, item.quantity])).toEqual([
			["COUPE", 2],
			["COULEUR", 1],
			["SOIN", 1],
		])
		settings.blockBeyondTheStock = false
	})

	it("knows without the network that a service of the agenda has no stock", async () => {
		network.isOffline = true
		cached.items = { COUPE: { item_code: "COUPE", item_name: "Coupe femme", rate: 70, price_list_rate: 70 } }
		await useAppointment().takeAppointment({ ...row, steps: [{ ...row.steps[0], is_stock_item: 0 }] })
		expect(lines().map((item) => [item.item_code, item.is_stock_item])).toEqual([["COUPE", 0]])
	})

	it("keeps what the customer chose to pay with online, for the page to apply, and nothing when she chose nothing", async () => {
		answerTheTill()
		await useAppointment().takeAppointment(row)
		expect(cart.appointment.pay_with).toBeNull()

		cart.clearCart()
		call.mockImplementation(async (method, args) =>
			method.endsWith("take_appointment")
				? { message: { ...draft, pay_with: { kind: "Code", code: "RENTREE" } } }
				: { message: { price_list_rate: DAY[args.item_code] } },
		)
		await useAppointment().takeAppointment(row)
		expect(cart.appointment.pay_with).toEqual({ kind: "Code", code: "RENTREE" })
	})

	it("names the appointment as the agenda did when its draft is on the walk-in customer", async () => {
		call.mockImplementation(async (method, args) => {
			if (method.endsWith("take_appointment")) return { message: { ...draft, customer: "Passage", customer_name: "Passage" } }
			if (method.endsWith("get_item_details")) return { message: { price_list_rate: DAY[args.item_code] } }
			return { message: {} }
		})

		await useAppointment().takeAppointment(row)

		expect(cart.appointment.customer_name).toBe("Mme Dupont")
	})

	it("prices each line with the till's price list for this customer", async () => {
		answerTheTill()

		await useAppointment().takeAppointment(row)

		const details = asked("get_item_details").map(([, args]) => [
			args.item_code,
			args.pos_profile,
			args.customer,
		])
		expect(details).toEqual([
			["COUPE", "Till A", "CUST-7"],
			["COULEUR", "Till A", "CUST-7"],
			["SOIN", "Till A", "CUST-7"],
		])
	})

	it("keeps the draft's price for a line when the day's price cannot be asked, and says nothing of it", async () => {
		call.mockImplementation(async (method) => {
			if (method.endsWith("take_appointment")) return { message: draft }
			throw new Error("no price")
		})

		await useAppointment().takeAppointment(row)

		expect(lines().map((item) => item.rate)).toEqual([65, 78, 32])
		expect(toast.showError).not.toHaveBeenCalled()
	})

	it("says the lane's own words when it refuses, and leaves the cart as it was", async () => {
		call.mockRejectedValue({
			exc_type: "ValidationError",
			_server_messages: JSON.stringify([
				JSON.stringify({ message: "This appointment is already collected." }),
			]),
		})

		const taken = await useAppointment().takeAppointment(row)

		expect(taken).toBe(false)
		expect(lines()).toHaveLength(0)
		expect(cart.shopCartInvoice).toBeNull()
		expect(cart.appointment).toBeNull()
		expect(toast.showError).toHaveBeenCalled()
	})

	it("asks nothing while the cart holds something", async () => {
		cart.addItem({
			item_code: "SHAMPOO",
			item_name: "Shampoo",
			rate: 30,
			price_list_rate: 30,
			uom: "Nos",
			stock_uom: "Nos",
			conversion_factor: 1,
		})

		const taken = await useAppointment().takeAppointment(row)

		expect(taken).toBe(false)
		// The cart asks the site what kind a line is when it is added: that is not the appointment's call
		expect([asked("take_appointment"), asked("get_item_details")]).toEqual([
			[],
			[],
		])
		expect(toast.showWarning).toHaveBeenCalled()
	})

	it("makes the cart from the agenda it kept when the till has no network, from the cached prices, and names the appointment for the sale", async () => {
		network.isOffline = true
		cached.items = {
			COUPE: { price_list_rate: 66 },
			COULEUR: { price_list_rate: 79 },
		}

		const taken = await useAppointment().takeAppointment(row)

		expect(taken).toBe(true)
		expect([asked("take_appointment"), asked("get_item_details")]).toEqual([
			[],
			[],
		])
		expect(
			lines().map((item) => [item.item_code, item.rate, item.sales_person]),
		).toEqual([
			["COUPE", 66, "Sonia"],
			["COULEUR", 94, "Luc"],
		])
		expect(cart.shopCartInvoice).toBeNull()
		expect(cart.appointment).toMatchObject({
			booking: "BKG-1",
			invoice: null,
			paid_amount: 0,
		})
		expect(cart.guestPaidAmount).toBe(0)
	})

	//// Neoffice — the card of a step after the first holds its own step; the offline cart takes every step of the appointment (voie 4, 19.11.2026)
	it("makes the offline cart of the WHOLE appointment from the card of one of its later steps", async () => {
		network.isOffline = true
		cached.items = {
			COUPE: { price_list_rate: 66 },
			COULEUR: { price_list_rate: 79 },
		}

		const taken = await useAppointment().takeAppointment({ ...row, booking: "BKG-2", steps: [row.steps[1]], chain: row.steps })

		expect(taken).toBe(true)
		expect(lines().map((item) => [item.item_code, item.sales_person])).toEqual([
			["COUPE", "Sonia"],
			["COULEUR", "Luc"],
		])
		expect(cart.appointment).toMatchObject({ booking: "BKG-2" })
	})

	it("refuses to make an offline cart from an appointment that carries no service", async () => {
		network.isOffline = true

		const taken = await useAppointment().takeAppointment({
			...row,
			steps: [{ label: "A busy one" }],
		})

		expect(taken).toBe(false)
		expect(toast.showWarning).toHaveBeenCalled()
		expect(lines()).toHaveLength(0)
	})

	it("forgets the appointment when the cart is cleared", async () => {
		answerTheTill()
		await useAppointment().takeAppointment(row)

		await cart.clearCart()

		expect(cart.appointment).toBeNull()
		expect(cart.shopCartInvoice).toBeNull()
	})
})

describe("the gestures of the salon", () => {
	beforeEach(() => {
		setActivePinia(createPinia())
		useAppointmentsStore().day = "2026-11-10"
		call.mockReset()
		network.isOffline = false
	})

	it("reads the day of the till, and nothing without the network", async () => {
		call.mockResolvedValue({
			message: {
				available: true,
				date: "2026-11-10",
				appointments: [{ booking: "BKG-1" }],
			},
		})

		const day = await useAppointment().loadDay("2026-11-10")

		expect(day.appointments).toEqual([{ booking: "BKG-1" }])
		expect(asked("get_appointments")[0][1]).toEqual({
			pos_profile: "Till A",
			date: "2026-11-10",
		})
		call.mockClear()
		network.isOffline = true
		expect(await useAppointment().loadDay()).toBeNull()
		expect(call).not.toHaveBeenCalled()
	})

	it("moves an appointment, warning the customer unless told otherwise, and says it", async () => {
		call.mockResolvedValue({
			message: { booking: "BKG-1", to: "2026-11-10 16:00:00" },
		})

		const done = await useAppointment().move("BKG-1", "2026-11-10 16:00:00", {
			salesPerson: "Luc",
		})
		await useAppointment().move("BKG-1", "2026-11-10 16:00:00", {
			notify: 0,
		})

		expect(done.to).toBe("2026-11-10 16:00:00")
		expect(
			asked("move_appointment").map(([, args]) => [
				args.sales_person,
				args.notify,
			]),
		).toEqual([
			["Luc", 1],
			[null, 0],
		])
		expect(toast.showSuccess).toHaveBeenCalled()
	})

	it("asks whether a move would fit without saying anything when it cannot be asked", async () => {
		call.mockRejectedValue(new Error("gone"))

		const answer = await useAppointment().checkMove(
			"BKG-1",
			"2026-11-10 16:00:00",
			"Luc",
		)

		expect(answer).toBeNull()
		expect(toast.showError).not.toHaveBeenCalled()
		expect(asked("check_appointment_move")[0][1]).toMatchObject({
			booking: "BKG-1",
			sales_person: "Luc",
		})
	})

	// //// Neoffice — the cabin of an appointment (NeoSalon, cabins level 2, 16.11.2026)
	it("asks the cabins an appointment could be in with the day of the agenda, and gets none for a service that asks for none, or when it cannot be asked", async () => {
		useAppointmentsStore().day = "2026-11-10"
		call.mockResolvedValue({ message: [{ name: "CAB-1", label: "Cabin 1", current: true, free: true }] })

		const listed = await useAppointment().cabinsOf("BKG-1")

		expect(listed).toHaveLength(1)
		expect(asked("get_appointment_cabins")[0][1]).toEqual({
			pos_profile: "Till A",
			date: "2026-11-10",
			booking: "BKG-1",
		})

		call.mockResolvedValue({ message: null })
		expect(await useAppointment().cabinsOf("BKG-1")).toEqual([])
		call.mockRejectedValue(new Error("gone"))
		expect(await useAppointment().cabinsOf("BKG-1")).toEqual([])
		expect(toast.showError).not.toHaveBeenCalled()
	})

	it("puts an appointment in another cabin and says which, or says the reservation's refusal", async () => {
		call.mockResolvedValue({
			message: { booking: "BKG-1", from: { name: "CAB-1", label: "Cabin 1" }, to: { name: "CAB-2", label: "Cabin 2" } },
		})

		const done = await useAppointment().changeCabin("BKG-1", "CAB-2")

		expect(done.to.label).toBe("Cabin 2")
		expect(asked("change_appointment_cabin")[0][1]).toMatchObject({ booking: "BKG-1", equipment: "CAB-2" })
		expect(toast.showSuccess).toHaveBeenCalledWith("The appointment is now in Cabin 2.")

		call.mockRejectedValue(new Error("That cabin is taken."))
		expect(await useAppointment().changeCabin("BKG-1", "CAB-3")).toBeNull()
		expect(toast.showError).toHaveBeenCalled()
	})

	//// Neoffice — another variant for an appointment already taken (24.12.2026)
	it("asks what a service could be instead, keeps the refusal for the window, and gives the variant chosen", async () => {
		useAppointmentsStore().day = "2026-11-10"
		call.mockResolvedValue({ message: { title: "Length of the hair", variants: [{ name: "long" }] } })
		expect((await useAppointment().variantsOf("BKG-1")).variants).toHaveLength(1)
		expect(asked("get_appointment_variants")[0][1]).toMatchObject({ booking: "BKG-1", date: "2026-11-10" })

		call.mockResolvedValue({ message: { booking: "BKG-1", label: "Long hair" } })
		await useAppointment().changeVariant("BKG-1", "long")
		expect(asked("change_appointment_variant")[0][1]).toMatchObject({ booking: "BKG-1", variant: "long" })
		expect(toast.showSuccess).toHaveBeenCalledWith("The appointment is now « Long hair ».")

		call.mockRejectedValue(new Error("This appointment has been billed at the till."))
		const lane = useAppointment()
		expect(await lane.variantsOf("BKG-1")).toBeNull()
		expect(lane.refusal.value).toContain("billed at the till")
		expect(toast.showError).not.toHaveBeenCalled()
	})

	it("cancels, or marks absent, with the reason asked", async () => {
		call.mockResolvedValue({
			message: {
				booking: "BKG-1",
				state: "cancelled",
				refunded: 40,
				to_refund: 0,
			},
		})

		await useAppointment().cancel("BKG-1")
		await useAppointment().cancel("BKG-1", { reason: "no_show", notify: 0 })

		expect(
			asked("cancel_appointment").map(([, args]) => [args.reason, args.notify]),
		).toEqual([
			["cancelled", 1],
			["no_show", 0],
		])
	})

	//// Neoffice — a text asked for that did not leave: the customer is still to be told (30.12.2026)
	it("says that the text did not leave, and only when one was asked for", async () => {
		for (const [notify, notified, said] of [
			["sms", { email: false, sms: false }, 1],
			[1, { email: true, sms: false }, 1],
			[1, { email: true, sms: true }, 0],
			["email", { email: true, sms: false }, 0],
			[1, undefined, 0],
		]) {
			call.mockResolvedValue({ message: { booking: "BKG-1", state: "cancelled", notified } })
			for (const gesture of [() => useAppointment().cancel("BKG-1", { notify }), () => useAppointment().move("BKG-1", "2026-11-10 16:00:00", { notify })]) {
				toast.showWarning.mockClear()
				await gesture()
				expect(toast.showWarning).toHaveBeenCalledTimes(said)
			}
		}
	})

	//// Neoffice — the cashier takes an appointment nobody has (neoffice-maintenance#3185, Jérémy, 20.11.2026: « Oui, elle le prend »)
	it("takes an appointment nobody has by the booking alone, on the day of the agenda, and says it is hers", async () => {
		call.mockResolvedValue({ message: { booking: "BKG-1", sales_person: "Luc", sales_person_name: "Luc" } })

		const done = await useAppointment().claim("BKG-1")

		expect(done).toEqual({ booking: "BKG-1", sales_person: "Luc", sales_person_name: "Luc" })
		expect(asked("claim_appointment")[0][1]).toEqual({ pos_profile: "Till A", date: "2026-11-10", booking: "BKG-1" })
		expect(toast.showSuccess).toHaveBeenCalledWith("The appointment is yours.")
	})

	it("says the site's words when it refuses (a colleague was first) and answers nothing", async () => {
		call.mockRejectedValue(new Error("This appointment is not free to take any more: somebody else has it."))

		const done = await useAppointment().claim("BKG-1")

		expect(done).toBeNull()
		expect(toast.showError).toHaveBeenCalledWith(expect.stringContaining("not free to take any more"))
		expect(toast.showSuccess).not.toHaveBeenCalled()
	})

	it("is not taken without the network: nothing is asked and the cashier is told", async () => {
		network.isOffline = true

		expect(await useAppointment().claim("BKG-1")).toBeNull()

		expect(call).not.toHaveBeenCalled()
		expect(toast.showWarning).toHaveBeenCalledWith("Taking an appointment needs the network.")
	})

	it("times an appointment by the gesture alone, never an hour, and only with the network", async () => {
		call.mockResolvedValue({
			message: { booking: "BKG-1", clock: { state: "running" } },
		})

		const done = await useAppointment().clock("BKG-1", "start", "Luc")

		expect(done.clock.state).toBe("running")
		expect(asked("clock_appointment")[0][1]).toEqual({
			pos_profile: "Till A",
			date: "2026-11-10",
			booking: "BKG-1",
			action: "start",
			sales_person: "Luc",
		})
		call.mockClear()
		network.isOffline = true
		expect(await useAppointment().clock("BKG-1", "finish")).toBeNull()
		expect(call).not.toHaveBeenCalled()
		expect(toast.showWarning).toHaveBeenCalled()
	})

	it("asks the dates of a series, then books them, with the dates changed by hand sent as text, and only with the network", async () => {
		call.mockResolvedValue({ message: { mode: "preview", every_weeks: 6, max: 12, dates: [] } })
		const gestures = useAppointment()

		await gestures.repeat("BKG-1", { everyWeeks: 6, count: 4 })
		await gestures.repeat("BKG-1", { everyWeeks: 4, until: "2027-06-30", changes: { 2: "2027-02-10 14:00" }, confirm: true })

		expect(asked("repeat_appointment").map(([, args]) => args)).toEqual([
			{ pos_profile: "Till A", date: "2026-11-10", booking: "BKG-1", every_weeks: 6, count: 4, until: null, changes: null, confirm: 0 },
			{ pos_profile: "Till A", date: "2026-11-10", booking: "BKG-1", every_weeks: 4, count: null, until: "2027-06-30", changes: JSON.stringify({ 2: "2027-02-10 14:00" }), confirm: 1 },
		])
		call.mockClear()
		network.isOffline = true
		expect(await gestures.repeat("BKG-1", { everyWeeks: 6, count: 4 })).toBeNull()
		expect(call).not.toHaveBeenCalled()
		// The window says it in its own words (the reason is kept for it); the toast is for the booking, the gesture the cashier made
		expect(gestures.refusal.value).toBe("Repeating an appointment needs the network.")
		expect(toast.showWarning).not.toHaveBeenCalled()
		expect(await gestures.repeat("BKG-1", { everyWeeks: 6, count: 4, confirm: true })).toBeNull()
		expect(toast.showWarning).toHaveBeenCalled()
	})

	// //// Neoffice — the audit of 18.11 (NeoSalon lots G14, voie 4): what the reservation refuses is said where the cashier is looking
	it("keeps the reservation's reason for the window when it refuses the dates, with no toast on top, and says it in a toast when it refuses the booking", async () => {
		call.mockRejectedValue(new Error("This appointment is already part of a series."))
		const gestures = useAppointment()

		expect(await gestures.repeat("BKG-1", { everyWeeks: 6, count: 4 })).toBeNull()
		expect(gestures.refusal.value).toBe("This appointment is already part of a series.")
		expect(toast.showError).not.toHaveBeenCalled()

		expect(await gestures.repeat("BKG-1", { everyWeeks: 6, count: 4, confirm: true })).toBeNull()
		expect(gestures.refusal.value).toBe("This appointment is already part of a series.")
		expect(toast.showError).toHaveBeenCalledWith("This appointment is already part of a series.")

		// the next question starts without the last reason
		call.mockResolvedValue({ message: { mode: "preview", every_weeks: 6, max: 12, dates: [] } })
		await gestures.repeat("BKG-1", { everyWeeks: 6, count: 4 })
		expect(gestures.refusal.value).toBe("")
	})

	it("stops waiting for the reservation after a while and says so, instead of leaving the window working for ever", async () => {
		vi.useFakeTimers()
		try {
			call.mockImplementation(() => new Promise(() => {}))
			const gestures = useAppointment()
			const answer = gestures.repeat("BKG-1", { everyWeeks: 6, count: 4, confirm: true })
			await vi.advanceTimersByTimeAsync(31000)

			expect(await answer).toBeNull()
			expect(gestures.refusal.value).toBe("The till did not get an answer in time.")
		} finally {
			vi.useRealTimers()
		}
	})

	it("lists what can be booked and the free slots, and books with the chain as the site reads it", async () => {
		call.mockImplementation(async (method) => ({
			message: method.endsWith("get_services")
				? [{ item_code: "COUPE" }]
				: method.endsWith("get_slots")
					? [{ starts_at: "2026-11-10 15:30:00" }]
					: { booking: "BKG-7" },
		}))
		const gestures = useAppointment()

		expect(await gestures.services()).toEqual([{ item_code: "COUPE" }])
		expect(
			await gestures.slots(
				"2026-11-10",
				[{ item_code: "COUPE", options: null }],
				"Luc",
			),
		).toEqual([{ starts_at: "2026-11-10 15:30:00" }])
		expect(
			await gestures.book(
				"CUST-7",
				[{ item_code: "COUPE", options: null }],
				"2026-11-10 15:30:00",
				{ notify: false },
			),
		).toEqual({ booking: "BKG-7" })

		expect(asked("get_slots")[0][1].items).toBe(
			'[{"item_code":"COUPE","options":null}]',
		)
		expect(asked("book_appointment")[0][1]).toMatchObject({
			customer: "CUST-7",
			starts_at: "2026-11-10 15:30:00",
			notify: 0,
			sales_person: null,
		})
	})

	it("hands back an empty list when the services cannot be read", async () => {
		call.mockRejectedValue(new Error("gone"))

		expect(await useAppointment().services()).toEqual([])
	})
})

describe("a service whose price of the day the price list does not know (long hair, a person's own price)", () => {
	let cart
	beforeEach(() => {
		setActivePinia(createPinia())
		useAppointmentsStore().day = "2026-11-10"
		forgetItemKinds()
		call.mockReset()
		network.isOffline = false
		cached.items = {}
		Object.assign(settings, { enableSalesPersons: true, trackProductSalesByPerson: false, appointmentsAtTheAnnouncedPrice: false })
		cart = usePOSCartStore()
		cart.setPosProfile("Till A")
	})
	const rung = () => cart.invoiceItems.filter((item) => !item.is_free_item).map((item) => [item.item_name, item.rate])
	const longHair = { ...draft, items: [line("COULEUR", "Couleur — Cheveux longs", 180, "Luc", { day_rate: 180 }), line("SOIN", "Soin", 30, null, { day_rate: null })] }

	it("is rung at the price the reservation says for the day, and the other lines at the price list's", async () => {
		call.mockImplementation(async (method, args) => {
			if (method.endsWith("take_appointment")) return { message: longHair }
			if (method.endsWith("get_item_details")) return { message: { price_list_rate: DAY[args.item_code] } }
			return { message: {} }
		})

		await useAppointment().takeAppointment(row)

		expect(rung()).toEqual([
			["Couleur — Cheveux longs", 180],
			["Soin", 32],
		])
		expect(asked("get_item_details").map(([, args]) => args.item_code)).toEqual(["SOIN"])
	})

	it("is rung at that price without the network too, from the agenda the till kept", async () => {
		network.isOffline = true
		cached.items = { COUPE: { price_list_rate: 70 }, COULEUR: { price_list_rate: 80 } }
		const steps = [row.steps[0], { ...row.steps[1], label: "Couleur — Cheveux longs", options: null, day_rate: 180 }]

		await useAppointment().takeAppointment({ ...row, steps })

		expect(rung()).toEqual([
			["Coupe femme", 70],
			["Couleur — Cheveux longs", 180],
		])
	})
})

describe("an appointment collected at the price announced at booking (setting « Price collected »)", () => {
	let cart
	beforeEach(() => {
		setActivePinia(createPinia())
		useAppointmentsStore().day = "2026-11-10"
		forgetItemKinds()
		call.mockReset()
		network.isOffline = false
		cached.items = {}
		Object.assign(settings, {
			enableSalesPersons: true,
			trackProductSalesByPerson: false,
			appointmentsAtTheAnnouncedPrice: true,
		})
		cart = usePOSCartStore()
		cart.setPosProfile("Till A")
	})
	const lines = () => cart.invoiceItems.filter((item) => !item.is_free_item)

	it("keeps the rate of the draft on each line and does not even ask the day's price", async () => {
		answerTheTill()

		await useAppointment().takeAppointment(row)

		expect(
			lines().map((item) => [item.item_code, item.rate, item.sales_person]),
		).toEqual([
			["COUPE", 65, "Sonia"],
			["COULEUR", 78, "Luc"],
			["SOIN", 32, null],
		])
		expect(asked("get_item_details")).toHaveLength(0)
		expect(cart.shopCartInvoice).toBe("ACC-SINV-1")
	})

	it("is the whole price of the draft: the options of a line are not added a second time, and they stay marked so saving them again does not take them off twice", () => {
		const options = JSON.stringify([
			{ group: "Length", options: [{ name: "Mid", price_adjustment: 15 }] },
		])

		const { item } = cartLineOfAppointment(
			line("COULEUR", "Couleur", 78, "Luc", { posa_item_modifiers: options }),
			80,
			true,
		)

		expect([item.rate, item.price_list_rate, item._modifiers_applied]).toEqual([
			78, 78, 15,
		])
	})

	//// Neoffice — the cart takes the offers off its lines itself: from the draft's own rate they were taken off twice (65 with 20 % off rung at 41.60, 24.12.2026)
	it("starts from the price of the draft before its offers, which the cart takes off itself", () => {
		const { item } = cartLineOfAppointment(line("COUPE", "Coupe femme", 52, "Sonia", { price_list_rate: 65 }), null, true)

		expect([item.rate, item.price_list_rate, item.price_note]).toEqual([65, 65, null])
	})

	//// Neoffice — the price announced is the most she pays (product owner, 28.12.2026): the line carries it, the cart holds it there (thePriceAnnouncedAtBookingIsAMaximum.spec.js)
	it("is the most she pays: the line carries what was announced, with the network and without it, at a till set to collect it only", async () => {
		const answered = line("COUPE", "Coupe femme", 90, "Sonia", { price_list_rate: 100, announced_price: 80 })
		expect(cartLineOfAppointment(answered, null, true).item.announced_price).toBe(80)
		expect(cartLineOfAppointment(answered, 100, false).item.announced_price).toBeNull()
		expect(cartLineOfAppointment(line("COUPE", "Coupe femme", 90, "Sonia"), null, true).item.announced_price).toBeNull()

		network.isOffline = true
		cached.items = { COUPE: { price_list_rate: 100 } }
		await useAppointment().takeAppointment({ ...row, steps: [{ ...row.steps[0], price: 100, announced_price: 80 }] })

		expect(lines().map((item) => [item.price_list_rate, item.amount])).toEqual([[100, 80]])
	})

	it("says so, and keeps the day's price, for a line whose announced price the agenda kept offline does not hold", async () => {
		network.isOffline = true
		cached.items = { COUPE: { price_list_rate: 70 }, COULEUR: { price_list_rate: 80 } }

		await useAppointment().takeAppointment(row)

		expect(lines().map((item) => [item.item_code, item.rate])).toEqual([
			["COUPE", 70],
			["COULEUR", 95],
		])
		expect(lines().map((item) => item.price_note)).toEqual([
			"Announced price not known offline: the price of the day is kept.",
			"Announced price not known offline: the price of the day is kept.",
		])
	})

	it("holds the price announced for each step offline, from the agenda it kept, and does not ask the day's price", async () => {
		network.isOffline = true
		cached.items = { COUPE: { price_list_rate: 70 }, COULEUR: { price_list_rate: 80 } }
		const priced = {
			...row,
			steps: [
				{ ...row.steps[0], price: 65 },
				{ ...row.steps[1], price: 93 },
			],
		}

		await useAppointment().takeAppointment(priced)

		expect(lines().map((item) => [item.item_code, item.rate, item.price_note ?? null])).toEqual([
			["COUPE", 65, null],
			["COULEUR", 93, null],
		])
		// The options are already part of the announced price: they are marked, never added a second time
		expect(lines()[1]._modifiers_applied).toBe(15)
	})

	it("takes the amount of a one-step appointment for the announced price of its step when the reservation says no price per step", async () => {
		network.isOffline = true
		cached.items = { COUPE: { price_list_rate: 70 } }
		const single = { ...row, steps: [row.steps[0]], amount: 65 }

		await useAppointment().takeAppointment(single)

		expect(lines().map((item) => [item.item_code, item.rate, item.price_note ?? null])).toEqual([["COUPE", 65, null]])
	})

	it("is still the day's price, with nothing said, for a till that did not choose the announced price", async () => {
		settings.appointmentsAtTheAnnouncedPrice = false
		network.isOffline = true
		cached.items = { COUPE: { price_list_rate: 70 }, COULEUR: { price_list_rate: 80 } }
		const priced = { ...row, steps: [{ ...row.steps[0], price: 65 }, { ...row.steps[1], price: 93 }] }

		await useAppointment().takeAppointment(priced)

		expect(lines().map((item) => [item.rate, item.price_note ?? null])).toEqual([
			[70, null],
			[95, null],
		])
	})

	it("is not what a till that says nothing does: the day's prices stay the proposal", async () => {
		settings.appointmentsAtTheAnnouncedPrice = false
		answerTheTill()

		await useAppointment().takeAppointment(row)

		expect(lines().map((item) => item.rate)).toEqual([70, 80, 32])
	})
})

describe("the announced price of a step, as the agenda the till holds says it", () => {
	const step = (extra = {}) => ({ item_code: "COUPE", qty: 1, ...extra })

	it("is the step's own price when the reservation states it", () => {
		expect(announcedPriceOfStep(step({ price: 65.5 }), { steps: [step(), step()], amount: 200 })).toBe(65.5)
	})

	it("is the amount per unit of a one-step appointment that states no price per step", () => {
		expect(announcedPriceOfStep(step({ qty: 2 }), { steps: [step({ qty: 2 })], amount: 130 })).toBe(65)
	})

	it("is unknown for a step of several that states none, and for an appointment that announces nothing", () => {
		expect(announcedPriceOfStep(step(), { steps: [step(), step()], amount: 200 })).toBeNull()
		expect(announcedPriceOfStep(step(), { steps: [step()], amount: 0 })).toBeNull()
		expect(announcedPriceOfStep(step(), { steps: [step()] })).toBeNull()
	})

	it("knows a price of zero when the reservation says zero (a gift)", () => {
		expect(announcedPriceOfStep(step({ price: 0 }), { steps: [step()], amount: 50 })).toBe(0)
	})

	//// Neoffice — the card of a step after the first holds its own step, the amount is the whole appointment's (voie 4, 19.11.2026)
	it("never gives the whole amount of an appointment to the one step its card holds", () => {
		const own = step({ booking: "COL-2" })
		const appointment = { steps: [own], chain: [step({ booking: "COL-1" }), own, step({ booking: "COL-3" })], amount: 150 }

		expect(announcedPriceOfStep(own, appointment)).toBeNull()
	})
})

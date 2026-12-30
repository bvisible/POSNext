# //// Neoffice — added file (no upstream equivalent).
"""The salon mode of the till: the day's agenda and what the till does with it (NeoSalon, step 2, lot G4; product owner, 10.11.2026).

A salon books its customers in a reservation app. In salon mode the till shows the day's agenda and works the appointments: it takes one over
(a DRAFT Sales Invoice the reservation prepared, loaded into the cart and paid as THAT draft, never a second invoice), moves it, cancels it,
starts, pauses and finishes its time, and books a new one.

POS Next never names a reservation app, nor a client: it calls functions of the site through extension points (hooks, like
`pos_next_bootstrap_settings`) and takes the first answer that is not None. The three lanes of the salon each fill theirs:

the day (the planning lane)
- `pos_next_salon_day`                `(pos_profile, date=None) -> {"day", "visibility", "people", "unassigned"} | None`  who is there, and what each holds;
- `pos_next_appointment_check_move`   `(pos_profile, booking, starts_at, sales_person=None) -> {"ok", "why"}`  can it go there;
- `pos_next_appointment_move`         `(pos_profile, booking, starts_at, sales_person=None, notify=1) -> dict`; `notify`, here and to cancel: 1 tells the customer
                                      by every way there is, "sms" or "email" by that one alone, 0 by none;
- `pos_next_appointment_cabins`       `(pos_profile, booking) -> [{"name", "label", "color", "current", "free", "why"}] | None`  the cabins (rooms, stations) an appointment
                                      could be in, each with why not when it is not free; None for a service that asks for none;
- `pos_next_appointment_cabin_check`  `(pos_profile, booking, equipment) -> {"ok", "why"}`  can it be put in this cabin;
- `pos_next_appointment_cabin_change` `(pos_profile, booking, equipment) -> {"booking", "from", "to"}`  put it there;
- `pos_next_appointment_variants`     `(pos_profile, booking) -> {"title", "service", "person", "starts_at", "ends_at", "variants": [{"name", "label", "current", "minutes",
                                      "ends_at", "price", "over", "notes"}]} | None`  the variants a service could be given (« long hair » instead of « short hair »), each
                                      with what it lasts and costs, what its new end runs into (`over`) and what it does to an invoice already made (`notes`), in sentences;
- `pos_next_appointment_variant_change` `(pos_profile, booking, variant) -> {"label", "from", "to", "price", "over", "notes", "invoice"}`  give it that variant: its length and
                                      its price follow, what follows in the same appointment too;

the money (the reservation lane)
- `pos_next_appointments_of_the_day`  `(pos_profile, date=None, providers=None) -> list | None`  where each stands, what it announces, what was paid, and what tells its
                                      customer of a change (`told_by`: `{"email", "sms"}`, a box for each in the windows);
- `pos_next_appointment_draft`        `(booking, pos_profile) -> {"invoice", "pay_with", ...} | None`  the draft of one appointment (made or found), and what the customer chose to pay with online;
- `pos_next_appointment_sold`         `(booking, invoice, pos_profile) -> dict | None`  a sale takes the place of the draft (a till that was offline);
- `pos_next_appointment_cancel`       `(booking, pos_profile, reason="cancelled", notify=True, charge=None) -> dict`  `charge` only for an appointment a card vouches
                                      for: 1, the cashier read the amount and pressed; 0, nothing is asked of the customer;
- `pos_next_appointment_services`     `(pos_profile) -> list[dict]`  what can be booked at the till, with its options and its people;
- `pos_next_appointment_slots`        `(pos_profile, date, items, sales_person=None, customer=None) -> list[dict]`  the free slots of a chain of services, for a customer
                                      once she is chosen (what she takes on top is counted), each with what it does to the day (`fit`: `tight`, `usable`, `lost`);
- `pos_next_appointment_book`         `(pos_profile, customer, items, starts_at, sales_person=None, notify=True) -> dict`;

the time (the margin lane)
- `pos_next_appointment_time_action`  `(appointment, action, pos_profile, employee=None, started_at=None) -> dict | None`  start, undo_start, pause,
                                      finish, close_unmeasured; `started_at` only with `undo_start` (a start pressed by mistake): the one to take back;
- `pos_next_appointment_time_state`   `(appointments, pos_profile) -> {appointment: state} | None`  a state that says its `last_start` can have it taken
                                      back;

the series (the package and series lane)
- `pos_next_appointment_repeat`       `(pos_profile, booking, every_weeks, count=None, until=None, changes=None, confirm=0) -> dict | None`  a preview of the dates
                                      of an appointment that comes back (`confirm=0`), then the booking of them (`confirm=1`);

the packages of sessions (the package and series lane)
- `pos_next_customer_packages`        `(pos_profile, customer) -> list | None`  the packages a customer can use today;
- `pos_next_use_package`              `(pos_profile, customer, package, item_code, qty=1, in_cart=0) -> dict | None`  may a line be paid by a package (writes nothing);

what the site runs today (the package and series lane)
- `pos_next_till_capabilities`        `() -> {"repeat": bool, "packages": bool}`  whether the site's appointments come back and whether it sells packages today. A
                                      theme declares the hooks of the gestures on every site and answers None where the feature is off, so the presence of a hook proves
                                      nothing: a gesture is offered when its hooks are declared AND this answer says so (no hook, a failure, another shape: no);

the people who rent their chair (the planning lane)
- `pos_next_independent_users`        `() -> list[str]`  the accounts the salon declared independent: what they do is theirs, so the till never offers
                                      one as the seller of a line (`pos_next.api.pos_profile.get_sales_persons`).

The day view also says how the salon stands that day (`salon`: open, closed, or other hours) and, on each appointment, why it needs somebody (`to_handle`:
« closed » when the salon is closed that day, « away » when its person is on leave or on a holiday). An appointment booked before is never cancelled by itself:
the till marks the ones nobody has begun « to handle », for the cashier to move or cancel with the customer. (`pos_next_salon_calendar`, the days and absences of a
period, is not read yet.)

The till never sends an hour for the time (the server's clock is the only one) and never shows a cost or a margin. The shapes are the contract of the
plan (note 10 of the vault, § G4, « Contrat v2 », and the notes of the lanes). The user of the session is the cashier: the hooks decide what that cashier may
see and do and mask the rest on the server (a colleague's appointment comes as « busy », without a name); the till reads only the keys it knows, with the
types it expects, cuts every list, composes the day from what the lanes answer, and shows a booking the day view does not show to nobody.

The mode is off until a till manager ticks `POS Settings.enable_appointments` (a shop till), and absent where the site has no hook: then the agenda is
not available and nothing is taken, moved, cancelled, timed or booked.
"""

import datetime
import json
import re
from inspect import signature

import frappe
from frappe import _
from frappe.utils import cint, flt, get_datetime, getdate, nowdate

from pos_next import collected_elsewhere  # //// Neoffice — 29.12.2026
from pos_next.db_errors import reraise_if_lock_error
from pos_next.stock_of_lines import with_their_stock  # //// Neoffice — 28.12.2026

# //// Neoffice — the day view is read under a name that says what it is (13.11.2026: a software for every trade, nothing named « salon » that a garage or a
# //// practice would read), and under the old name when the site still declares that one (a lane renames its declaration when it is ready)
DAY_HOOK = "pos_next_booking_day"
# //// Neoffice — who works each day and how much of it is booked, for the band of the week (NeoSalon B', 16.11.2026)
TEAM_HOOK = "pos_next_booking_team"
# //// Neoffice — what each day of a period is for the business, and who is away (NeoSalon, voie 4, 19.11.2026): the strip of days of the window « Move the appointment »
CALENDAR_HOOK = "pos_next_booking_calendar"
LEGACY_HOOKS = {
	DAY_HOOK: "pos_next_salon_day",
	TEAM_HOOK: "pos_next_salon_team",
	CALENDAR_HOOK: "pos_next_salon_calendar",
}
CHECK_MOVE_HOOK = "pos_next_appointment_check_move"
MOVE_HOOK = "pos_next_appointment_move"
# //// Neoffice — an appointment nobody has is taken by the cashier who gives the service: `(pos_profile, booking) -> {booking, steps, sales_person, sales_person_name} | None` (20.11.2026, neoffice-maintenance#3185)
CLAIM_HOOK = "pos_next_appointment_claim"
CABINS_HOOK = "pos_next_appointment_cabins"
CABIN_CHECK_HOOK = "pos_next_appointment_cabin_check"
CABIN_CHANGE_HOOK = "pos_next_appointment_cabin_change"
# //// Neoffice — another variant for an appointment already taken: she booked « short hair » and comes with long hair (24.12.2026)
VARIANTS_HOOK = "pos_next_appointment_variants"
VARIANT_CHANGE_HOOK = "pos_next_appointment_variant_change"
LIST_HOOK = "pos_next_appointments_of_the_day"
DRAFT_HOOK = "pos_next_appointment_draft"
SOLD_HOOK = "pos_next_appointment_sold"
CANCEL_HOOK = "pos_next_appointment_cancel"
SERVICES_HOOK = "pos_next_appointment_services"
SLOTS_HOOK = "pos_next_appointment_slots"
BOOK_HOOK = "pos_next_appointment_book"
# //// Neoffice — somebody booked on the phone by a name and a number is no customer yet: who they are is asked before their appointment is collected (29.12.2026)
CUSTOMER_HOOK = "pos_next_appointment_customer"
TIME_ACTION_HOOK = "pos_next_appointment_time_action"
TIME_STATE_HOOK = "pos_next_appointment_time_state"
INDEPENDENTS_HOOK = "pos_next_independent_users"
REPEAT_HOOK = "pos_next_appointment_repeat"
PACKAGES_HOOK = "pos_next_customer_packages"
USE_PACKAGE_HOOK = "pos_next_use_package"
TILL_CAPABILITIES_HOOK = "pos_next_till_capabilities"
# //// Neoffice — the customer's file, read only, from the appointment's sheet (NeoSalon, voie 4, 19.11.2026): the last colour formula, the allergy test and the agreement for health data
FILE_HOOK = "pos_next_appointment_customer_file"
# //// Neoffice — what the customer has already done and bought, for the window that books an appointment (23.12.2026): the facts, worded by the site, `(pos_profile, customer) -> dict | None`,
# //// and what the site's assistant says of them, `(pos_profile, customer) -> str | None`, asked once the facts are on the screen
BRIEF_HOOK = "pos_next_customer_brief"
SENTENCE_HOOK = "pos_next_customer_sentence"
# //// Neoffice — the e-mail address of a customer who has none, asked while they are there (29.12.2026; pos_next.api.email)
ADDRESS_HOOK = "pos_next_customer_address"
ADDRESS_WORDS = ("title", "note", "field", "save", "noted")

# More than a salon books in a day, and than one appointment holds lines: a hook that answers more is cut, never trusted
MOST_APPOINTMENTS = 300
MOST_PEOPLE = 60
MOST_STEPS = 50
MOST_LINES = 100
MOST_SERVICES = 300
MOST_SLOTS = 200
MOST_GROUPS = 12
MOST_CHOICES = 30
MOST_IN_A_CHAIN = 10
MOST_PERIODS = 6
MOST_CABINS = 30
# //// Neoffice — the variants of one service, and the sentences said of each (24.12.2026)
MOST_VARIANTS = 40
MOST_SENTENCES = 8
MOST_CALENDAR_DAYS = 62
MOST_ABSENCES = 300
MOST_REPEATS = 12
MOST_WEEKS = 52
MOST_FIGURES = 12
MOST_BEFORE = 30
MOST_LINES_OF_A_VISIT = 20
# //// Neoffice — what the site explains to the cashier in full sentences (`set_appointment_customer`, 29.12.2026)
LETTERS_OF_A_SENTENCE = 1000
SENTENCE_LENGTH = 400
OPTIONS_LENGTH = 5000

STATES = ("booked", "started", "finished", "paid", "absent")
STAFF_STATES = ("present", "break", "not_yet", "done", "scheduled", "on_leave", "holiday", "off")
# How the salon stands on a day (the planning lane's `salon` block), and why it is closed or has other hours
SALON_STATES = ("open", "closed", "special")
SALON_REASONS = ("holiday", "closure", "weekly_off", "special_hours", "no_hours")
GESTURES = ("collect", "move", "cancel", "clock")
# Why an appointment of a day needs somebody, as the planning lane says it
TO_HANDLE = ("closed", "away")
CLOCK_STATES = ("idle", "running", "paused", "done")
# What the time lane calls a state, and what the till calls it
TIME_STATUS = {"Not started": "idle", "In progress": "running", "Paused": "paused", "Finished": "done"}
CANCEL_REASONS = ("cancelled", "no_show")
CLOCK_ACTIONS = ("start", "undo_start", "pause", "finish", "close_unmeasured")

_HOUR = re.compile(r"^\d{2}:\d{2}$")


def _declared(hook: str) -> list[str]:
	"""The paths the site declares for an extension point: under its name, then under the old name it used to have (never twice)."""
	paths = list(frappe.get_hooks(hook) or [])
	old = LEGACY_HOOKS.get(hook)
	if old:
		paths += [path for path in (frappe.get_hooks(old) or []) if path not in paths]
	return paths


def site_has_appointments() -> bool:
	"""Whether the site declares a reservation app for the till (a hook of the day or of the list). Not whether it answers: see `site_takes_appointments`."""
	return bool(_declared(DAY_HOOK) or _declared(LIST_HOOK))


def site_takes_appointments(pos_profile: str | None) -> bool:
	"""Whether the site's booking ANSWERS for this till today: the day view, or failing it the list, says something other than None.

	A theme declares its hooks on every site and answers None where nothing is booked, so the presence of a hook proves nothing (13.11.2026: a till
	ticked on a site that did not book showed an agenda « unavailable »). The question is about the site, not about the account that asks: it is put
	as the administrator, so that nobody is told « no » for want of a right, and only whether there is an answer is kept.
	"""
	if not pos_profile or not site_has_appointments():
		return False
	today = str(getdate(nowdate()))
	user = frappe.session.user
	frappe.set_user("Administrator")
	try:
		for hook, args in ((DAY_HOOK, (pos_profile, today)), (LIST_HOOK, (pos_profile, today, None))):
			for path in _declared(hook):
				try:
					if frappe.get_attr(path)(*args) is not None:
						return True
				except Exception:
					_log_a_broken_hook(path)
		return False
	finally:
		frappe.set_user(user)


def appointments_enabled(pos_profile: str | None) -> bool:
	"""Whether this till is in salon mode: its tick, on an enabled till."""
	if not pos_profile:
		return False
	return bool(
		cint(
			frappe.db.get_value(
				"POS Settings", {"pos_profile": pos_profile, "enabled": 1}, "enable_appointments"
			)
		)
	)


# What a hook refuses, and the till passes on to the cashier as it is: a refusal the reservation words for her (`frappe.ValidationError`),
# or a right it refuses (`frappe.PermissionError`: a service or a person of another company than the till's, maintenance#2927). A refused
# right was taken for a hook that breaks: the free times answered « none » (200, []), the booking « could not be read » (417), and each
# refusal wrote an Error Log row (maintenance#2938).
REFUSALS = (frappe.ValidationError, frappe.PermissionError)


# //// Neoffice — a reservation that breaks is not a till that takes no appointment (30.12.2026): a cashier whose till named a warehouse deleted since read
# //// « This till does not take appointments », and the error was nowhere, its row of the Error Log gone with the refusal (the request is rolled back).
class ReservationBroke(frappe.ValidationError):
	"""The site's reservation failed on a gesture of the cashier: the message says it in words of hers, the Error Log holds the rest."""


# What a sale is made with that the settings of the till name. The till is given these settings whole (`get_pos_profile_data`): naming one tells the cashier nothing new.
SETTINGS_OF_A_SALE = (
	"warehouse",
	"selling_price_list",
	"customer",
	"taxes_and_charges",
	"cost_center",
	"income_account",
	"expense_account",
	"account_for_change_amount",
	"write_off_account",
	"write_off_cost_center",
)


def _what_the_till_lost(pos_profile: str) -> tuple[str, str] | None:
	"""The first setting of the till a sale is made with that names something gone from the site: `(its label, the name)`; None when all are there."""
	meta = frappe.get_meta("POS Profile")
	fields = [df for df in map(meta.get_field, SETTINGS_OF_A_SALE) if df and df.fieldtype == "Link"]
	kept = (
		frappe.db.get_value("POS Profile", pos_profile, [df.fieldname for df in fields], as_dict=True) or {}
	)
	for df in fields:
		name = kept.get(df.fieldname)
		if name and not frappe.db.exists(df.options, name):
			return _(df.label), name
	return None


def _say_the_reservation_broke(pos_profile: str) -> None:
	lost = _what_the_till_lost(pos_profile)
	if lost:
		frappe.throw(
			_(
				"This till is set to use something that no longer exists: {0} « {1} ». Ask a manager to choose another one in the settings of the till."
			).format(*lost),
			ReservationBroke,
		)
	frappe.throw(
		_(
			"An unexpected error came up with this appointment. It has been noted: if it comes back, tell a manager."
		),
		ReservationBroke,
	)


def _answer_or_say_why(pos_profile: str, hook: str, *args, **newer):
	"""`_first_answer` for what the cashier asks and cannot do without: None still means that the site has nothing to say, and a reservation that broke is said."""
	try:
		answer, broke = _ask(hook, args, newer)
	except (frappe.LinkValidationError, frappe.DoesNotExistError):
		# Frappe words itself what a sale names and is gone (« Could not find Price List: … »): the reservation refuses nothing, and a setting of the till is said better
		if not _what_the_till_lost(pos_profile):
			raise
		_log_a_broken_hook(hook)
		frappe.clear_last_message()
		answer, broke = None, True
	if answer is None and broke:
		_say_the_reservation_broke(pos_profile)
	return answer


def _first_answer(hook: str, *args, **newer):
	"""What the first hook that answers says (a hook that has nothing to say answers None); None when no hook answers. `newer`: what was added to the
	contract since, given to a function that takes it (the reservation app of the site may be older than this till).

	A refusal of the reservation (`REFUSALS`: a message worded for the cashier, a right refused) goes up as it is. Any other failure of a hook
	is logged and the next hook is tried: a reservation app that breaks must not break the till.
	"""
	return _ask(hook, args, newer)[0]


def _ask(hook: str, args: tuple, newer: dict) -> tuple:
	"""`(what the first hook that answers says, whether one broke before it)`: see `_first_answer`."""
	broke = False
	for path in _declared(hook):
		try:
			lane = frappe.get_attr(path)
			answer = lane(*args, **{key: newer[key] for key in newer if key in signature(lane).parameters})
		except REFUSALS:
			raise
		except Exception as exc:
			# //// Neoffice — a lock error (deadlock, wait timeout) is never swallowed here: InnoDB has rolled the whole sale back (see db_errors.py).
			reraise_if_lock_error(exc)
			_log_a_broken_hook(path)
			broke = True
			continue
		if answer is not None:
			return answer, broke
	return None, broke


def _log_a_broken_hook(path: str) -> None:
	# Deferred: a row written now goes with the transaction, and a refused gesture and every reading (GET) are rolled back
	frappe.log_error("The appointments hook failed", f"{path}\n{frappe.get_traceback()}", defer_insert=True)


# What a free hour does to the day it is taken in: no gap, a gap another appointment can take, a gap too short for any (23.12.2026)
FITS = ("tight", "usable", "lost")


def _fit(value) -> dict:
	"""`{"fit", "lost_minutes"}` as the reservation says it, nothing from one that does not (an older one, a class whose hour is the house's)."""
	fit = value.get("fit")
	return {"fit": fit, "lost_minutes": max(cint(value.get("lost_minutes")), 0)} if fit in FITS else {}


# A colour as the reservation gives it (`#RRGGBB`): what reaches a style attribute of the agenda is a colour and nothing else
COLOUR = re.compile(r"#[0-9A-Fa-f]{6}")


def _colour(value):
	"""The colour the reservation gives a person (NeoSalon B', 16.11.2026: the same on the till and on the planning of the desk), or None."""
	value = _text(value, 7)
	return value if value and COLOUR.fullmatch(value) else None


def _text(value, most=140):
	"""A text of at most `most` characters, or None."""
	return None if value in (None, "") else str(value)[:most]


def _number(value) -> float:
	return flt(value) if isinstance(value, int | float | str) else 0.0


def _amount_or_none(value) -> float | None:
	"""An amount the money lane may leave out (a reservation app that predates it says nothing): None, not 0, when it is not there."""
	return (
		flt(value) if isinstance(value, int | float) or (isinstance(value, str) and value.strip()) else None
	)


# //// Neoffice — the card kept for an appointment (28.12.2026): how a charge went, and what the dialog says of the card before the cashier presses
CHARGES = ("Paid", "Refused", "Waiting")


def _kept_card(value) -> dict | None:
	"""The card that vouches for an appointment, `{label, percent, accepted_on, absent, cancel, begun}`; None when none does. Only its brand and its
	last four digits ever reach the till. `begun`: False before the hour, when nobody can be absent yet; a reservation that does not say leaves the choice."""
	if not isinstance(value, dict) or not _text(value.get("label")):
		return None
	return {
		"label": _text(value.get("label"), 60),
		"percent": _number(value.get("percent")),
		"accepted_on": _text(value.get("accepted_on"), 40),
		"absent": max(_number(value.get("absent")), 0.0),
		"cancel": max(_number(value.get("cancel")), 0.0),
		"begun": value.get("begun") is not False,
	}


def _moment(value):
	"""A date and time as the site writes them (`YYYY-MM-DD HH:MM:SS`), or None."""
	return _text(value, 19)


def _hour(value):
	"""A time of the day as `HH:MM`, or None."""
	text = _text(value, 5)
	return text if text and _HOUR.match(text) else None


def _options(value):
	"""The options of a line as the line carries them (a JSON text), or None: a hook may give the text or the structure."""
	if value in (None, "", [], {}):
		return None
	text = value if isinstance(value, str) else json.dumps(value, default=str)
	return text if len(text) <= OPTIONS_LENGTH else None


def _clock(value) -> dict:
	"""The time of an appointment as the time lane states it: where it stands and how long it has really run. No cost, no margin: never."""
	value = value if isinstance(value, dict) else {}
	return {
		"state": TIME_STATUS.get(value.get("status"), "idle"),
		"started_at": _moment(value.get("started_at")),
		"ended_at": _moment(value.get("ended_at")),
		"active_seconds": max(cint(value.get("active_seconds")), 0),
		"paused_by": _text(value.get("paused_by")),
		# //// Neoffice — the clock was forgotten and the time lane stopped it at closing time, at the planned length (`estimated`): the till says that
		# //// the length it shows is an estimate, not a measure. A flag and nothing else: still no cost, no margin (NeoSalon, voie 4, 19.11.2026).
		"estimated": bool(cint(value.get("estimated"))),
		# //// Neoffice — the start that can be taken back, by its hour, as the time lane says it (neoffice-maintenance#3995): a lane that says nothing has not
		# //// the gesture, and the sheet does not offer it.
		"last_start": _moment(value.get("last_start")),
	}


def _cabin(value) -> dict | None:
	"""A cabin as the reservation gives it (NeoSalon, cabins level 2, 16.11.2026): `{name, label, color}`, names cut and the colour a colour and nothing else; None for no cabin."""
	if not isinstance(value, dict) or not _text(value.get("name")):
		return None
	return {
		"name": _text(value.get("name")),
		"label": _text(value.get("label")) or _text(value.get("name")),
		"color": _colour(value.get("color")),
	}


def _asked_variant(value) -> dict | None:
	"""//// Neoffice — which variant of its service a step is (24.12.2026): `{title, label, change}` (« Length of the hair », « Long hair », whether the reservation lets it be changed now), or
	None for a service that has none."""
	if not isinstance(value, dict) or not _text(value.get("title")):
		return None
	return {
		"title": _text(value.get("title")),
		"label": _text(value.get("label")),
		"change": bool(cint(value.get("change"))),
	}


def _cabin_move(value) -> dict | None:
	"""What a move does to the cabin, `{from, to, changed}`, or None when the site says nothing of it (a service that asks for no cabin)."""
	if not isinstance(value, dict):
		return None
	return {
		"from": _cabin(value.get("from")),
		"to": _cabin(value.get("to")),
		"changed": bool(cint(value.get("changed"))),
	}


def _step(row) -> dict | None:
	if not isinstance(row, dict):
		return None
	return {
		"step": cint(row.get("step")) or None,
		"label": _text(row.get("label")),
		"item_code": _text(row.get("item_code")),
		"qty": _number(row.get("qty")) or 1.0,
		"options": _options(row.get("options")),
		"starts_at": _moment(row.get("starts_at")),
		"ends_at": _moment(row.get("ends_at")),
		"sales_person": _text(row.get("sales_person")),
		"sales_person_name": _text(row.get("sales_person_name")),
		# //// Neoffice — the booking of the step (NeoSalon, voie 4, 19.11.2026): an appointment done in several times has a clock per step, and the till times
		# //// a step by its booking. None when the reservation does not say: that step then has no clock of its own.
		"booking": _text(row.get("booking")),
		# //// Neoffice — the price this step announced, options included, as the reservation states it (13.11.2026): kept with the agenda the till holds, so that
		# //// a till set to collect the price announced at booking holds that choice without the network too. None when the reservation does not say.
		"price": _amount_or_none(row.get("price")),
		# //// Neoffice — and what everybody was told of it, the offers of the day it was booked taken off (28.12.2026, `_hints`)
		"announced_price": _amount_or_none(row.get("announced_price")),
		# //// Neoffice — its price of the day where no price list knows it (24.12.2026, `_hints`), for the till that collects without the network.
		"day_rate": _amount_or_none(row.get("day_rate")),
		# //// Neoffice — the cabin of the step and whether it still has to be placed (a care taken before the cabins), as the reservation says it (16.11.2026)
		"cabin": _cabin(row.get("cabin")),
		"needs_cabin": bool(cint(row.get("needs_cabin"))),
		# //// Neoffice — the variant of the service (24.12.2026)
		"variant": _asked_variant(row.get("variant")),
	}


def _my_sales_people() -> set[str]:
	"""The sales persons the signed-in account is: those of the employee whose user she is."""
	employees = frappe.get_all(
		"Employee", filters={"user_id": frappe.session.user, "status": "Active"}, pluck="name"
	)
	if not employees:
		return set()
	return set(frappe.get_all("Sales Person", filters={"employee": ["in", employees]}, pluck="name"))


def without_independents(sales_persons: list[dict]) -> list[dict]:
	"""The sales persons of the picker, less the people who rent their chair (the accounts the site declares independent).

	What an independent does is hers, not the salon's: she is never offered as the seller of a line, nor chosen first as « the cashier ». A site with no
	planning lane declares none, and a hook that breaks declares none either (logged): the picker stays as it was.
	"""
	try:
		declared = _first_answer(INDEPENDENTS_HOOK)
	except REFUSALS:
		return sales_persons
	users = (
		{u for u in (_text(user) for user in declared) if u}
		if isinstance(declared, list | tuple | set)
		else set()
	)
	employees = [row["employee"] for row in sales_persons if row.get("employee")]
	if not users or not employees:
		return sales_persons
	hers = set(
		frappe.get_all(
			"Employee", filters={"name": ["in", employees], "user_id": ["in", list(users)]}, pluck="name"
		)
	)
	return [row for row in sales_persons if row.get("employee") not in hers]


def _what_the_site_runs() -> dict:
	"""`{"repeat": bool, "packages": bool, "file": bool}`: what the site says it runs today (hook `pos_next_till_capabilities`).

	A theme declares its hooks on every site, so the presence of a hook says nothing about whether the feature is on: a button shown for a feature that is off
	ends in a refusal. No hook, a hook that fails or that answers anything but a mapping says that nothing runs. It must never break the agenda.
	"""
	# //// Neoffice — `file`: the site keeps customer records and lets the till read them (19.11.2026); `noted`: it books somebody by a name and a number (29.12.2026)
	nothing = {"repeat": False, "packages": False, "file": False, "noted": False}
	try:
		answer = _first_answer(TILL_CAPABILITIES_HOOK)
	except REFUSALS:
		return nothing
	if not isinstance(answer, dict):
		return nothing
	return {key: answer.get(key) is True for key in nothing}


def _capabilities() -> dict:
	"""What the site can do for the till: a gesture whose hook the site does not declare is not offered, and `repeat` and `packages` also need the site to say it
	runs them today (`_what_the_site_runs`)."""
	runs = _what_the_site_runs()
	return {
		"check_move": bool(frappe.get_hooks(CHECK_MOVE_HOOK)),
		"move": bool(frappe.get_hooks(MOVE_HOOK)),
		# //// Neoffice — the cabins: listed, checked and changed (16.11.2026); a site whose reservation knows none answers None to each
		"cabin": bool(
			frappe.get_hooks(CABINS_HOOK)
			and frappe.get_hooks(CABIN_CHECK_HOOK)
			and frappe.get_hooks(CABIN_CHANGE_HOOK)
		),
		# //// Neoffice — another variant of the service, listed and given (24.12.2026)
		"variant": bool(frappe.get_hooks(VARIANTS_HOOK) and frappe.get_hooks(VARIANT_CHANGE_HOOK)),
		"cancel": bool(frappe.get_hooks(CANCEL_HOOK)),
		# //// Neoffice — the cashier takes an appointment nobody has (20.11.2026, neoffice-maintenance#3185)
		"claim": bool(frappe.get_hooks(CLAIM_HOOK)),
		# //// Neoffice — the days and the absences, for the window that moves an appointment (19.11.2026)
		"calendar": bool(_declared(CALENDAR_HOOK)),
		"clock": bool(frappe.get_hooks(TIME_ACTION_HOOK)),
		"repeat": bool(frappe.get_hooks(REPEAT_HOOK)) and runs["repeat"],
		"packages": bool(frappe.get_hooks(PACKAGES_HOOK) and frappe.get_hooks(USE_PACKAGE_HOOK))
		and runs["packages"],
		# //// Neoffice — the customer's file on the sheet (19.11.2026)
		"file": bool(frappe.get_hooks(FILE_HOOK)) and runs["file"],
		# //// Neoffice — an appointment for somebody who is no customer yet, and the customer asked when it is collected (29.12.2026)
		"noted": bool(frappe.get_hooks(CUSTOMER_HOOK)) and runs["noted"],
		"book": bool(
			frappe.get_hooks(BOOK_HOOK) and frappe.get_hooks(SERVICES_HOOK) and frappe.get_hooks(SLOTS_HOOK)
		),
	}


def _can(state: str, busy: bool, may: bool, capabilities: dict) -> dict:
	"""What the cashier may do with an appointment: what its state allows, if it is hers to work (or she sees the whole salon), and
	if the site has the gesture. A paid appointment lets nothing be done to it."""
	if busy or not may:
		return {"collect": False, "move": False, "cancel": False, "clock": False}
	return {
		"collect": state in ("booked", "started", "finished"),
		"move": state == "booked" and capabilities["move"],
		"cancel": state == "booked" and capabilities["cancel"],
		"clock": state in ("booked", "started") and capabilities["clock"],
	}


# //// Neoffice — added (no upstream equivalent): whom the till asks for before it collects, a name and a number taken on the phone (29.12.2026)
def _noted(value) -> dict | None:
	"""The person an appointment is for while they are no customer, `{"name", "phone", "email"}`; None for a customer's appointment."""
	if not isinstance(value, dict):
		return None
	return {key: _text(value.get(key)) or "" for key in ("name", "phone", "email")}


# //// Neoffice — added (no upstream equivalent): what really tells the customer that it moves or is cancelled (30.12.2026)
def _told_by(value) -> dict | None:
	"""What a notice to the customer leaves by, `{"email", "sms"}`, yes or no; None when the reservation does not say."""
	if not isinstance(value, dict):
		return None
	return {way: value.get(way) in (True, 1) for way in ("email", "sms")}


# //// Neoffice — added (no upstream equivalent): one box for each way to tell the customer, ticked beforehand (30.12.2026)
def _by_what(notify) -> int | str:
	"""What the boxes left ticked ask of the reservation: 1, every way there is; "sms" or "email", that one alone; 0, none."""
	return notify if notify in ("sms", "email") else 1 if cint(notify) else 0


def _notified(answer: dict) -> dict | None:
	"""What really left for the customer, `{"email", "sms"}`: the till says it when a text it asked for did not. None when the reservation does not say."""
	left = answer.get("notified")
	return {way: bool(cint(left.get(way))) for way in ("email", "sms")} if isinstance(left, dict) else None


def _gestures(value) -> dict | None:
	"""What the money lane says this cashier may do (`can`: collect, move, cancel, clock), or None when it says nothing."""
	if not isinstance(value, dict):
		return None
	return {gesture: bool(cint(value.get(gesture))) for gesture in GESTURES}


def _listed(row) -> dict | None:
	"""A row of the reservation's list, read as the money lane states it (contract v2): where it stands (`state`: booked, started, finished, paid,
	absent), whether a cashier holds its draft (`in_the_till`, and `invoice` is then the draft, or the sale once paid), what it announces, what was
	paid, its steps, and what this cashier may do (`can`)."""
	if not isinstance(row, dict) or not _text(row.get("booking")):
		return None
	return {
		"booking": _text(row.get("booking")),
		"starts_at": _moment(row.get("starts_at")),
		"ends_at": _moment(row.get("ends_at")),
		"customer": _text(row.get("customer")),
		"customer_name": _text(row.get("customer_name")),
		"noted": _noted(row.get("noted")),  # //// Neoffice — no customer yet (29.12.2026)
		"told_by": _told_by(row.get("told_by")),  # //// Neoffice — see _told_by (30.12.2026)
		"steps": [s for s in (_step(r) for r in (row.get("steps") or [])[:MOST_STEPS]) if s],
		"amount": _number(row.get("amount")),
		"paid_amount": _number(row.get("paid_amount")),
		# What marking her absent would keep of what she paid (the scale's fee of an absence, compensation) and give back to her card: the
		# dialog says it before the cashier marks it (12.11). None when the reservation app does not say.
		"absent_kept": _amount_or_none(row.get("absent_kept")),
		"absent_refund": _amount_or_none(row.get("absent_refund")),
		# ...and what cancelling it now would (the scale at this notice): a late cancellation keeps part of what she paid
		"cancel_kept": _amount_or_none(row.get("cancel_kept")),
		"cancel_refund": _amount_or_none(row.get("cancel_refund")),
		# //// Neoffice — past the notice the business asks for, the customer could no longer cancel it alone: said to the cashier, who still can (27.12.2026)
		"late": _text(row.get("late"), 300),
		# //// Neoffice — the card kept for this appointment, and what each gesture of the dialog charges to it (28.12.2026)
		"card": _kept_card(row.get("card")),
		"state": row.get("state") if row.get("state") in STATES else None,
		"in_the_till": bool(cint(row.get("in_the_till"))),
		"can": _gestures(row.get("can")),
		"invoice": _text(row.get("invoice")),
		# //// Neoffice — the invoice it was billed on away from the till, while it is still to pay (26.12.2026): what a customer who pays on invoice brings
		# //// back is billed from its booking, so the till neither collects it a second time nor says it is paid.
		"on_invoice": _text(row.get("on_invoice")),
	}


def _periods(value) -> list[list[str]]:
	"""The hours a person works, or the salon is open, as `[["09:00", "12:00"], ...]`: only well-formed periods."""
	if not isinstance(value, list | tuple):
		return []
	periods = []
	for period in value[:MOST_PERIODS]:
		if isinstance(period, list | tuple) and len(period) == 2 and _hour(period[0]) and _hour(period[1]):
			periods.append([_hour(period[0]), _hour(period[1])])
	return periods


# //// Neoffice — the note of a closed day, said by the till (voie 4, 19.11.2026, neoffice-maintenance#3160): a weekly day off has none. The holiday list names those rows after the weekday, in
# //// its own language (« Sunday » under a French till, 104 of them on a copy of osiris), and the reason says it better (« Weekly day off »).
def _note_of_the_day(reason, label) -> str | None:
	return None if reason == "weekly_off" else _text(label)


def _salon(view) -> dict | None:
	"""How the salon stands on the day (the planning lane's `salon` block): open, closed (a holiday, a closure, a weekly day off) or with other
	hours; None when the lane does not say (a site without the planning lane, or a lane that has not delivered it yet)."""
	block = view.get("salon") if isinstance(view, dict) else None
	if not isinstance(block, dict) or block.get("state") not in SALON_STATES:
		return None
	reason = block.get("reason") if block.get("reason") in SALON_REASONS else None
	return {
		"state": block["state"],
		"reason": reason,
		"label": _note_of_the_day(reason, block.get("label")),
		"periods": _periods(block.get("periods")),
	}


def _staff(row) -> dict | None:
	"""A column of the agenda: a person of the team, how she stands today and the hours she works."""
	if not isinstance(row, dict):
		return None
	person, user = _text(row.get("sales_person")), _text(row.get("user"))
	if not person and not user:
		return None
	periods = _periods(row.get("periods"))
	name = _text(row.get("sales_person_name")) or _text(row.get("name")) or person or user
	return {
		"key": person or user,
		"user": user,
		"sales_person": person,
		"sales_person_name": name,
		"color": _colour(row.get("color")),
		"status": row.get("state") if row.get("state") in STAFF_STATES else "unknown",
		"reason": _text(row.get("reason")),
		"periods": periods,
		"from": _hour(row.get("from")),
		"until": _hour(row.get("until")),
		"checked_in": _text(row.get("checked_in"), 40),
	}


def _people_of(appointments: list[dict]) -> list[dict]:
	"""The columns when the site gives no team: the people who have a step in the appointments, in the order of their first step."""
	seen = {}
	for appointment in appointments:
		for step in appointment["steps"]:
			if step["sales_person"] and step["sales_person"] not in seen:
				seen[step["sales_person"]] = {
					"key": step["sales_person"],
					"user": None,
					"sales_person": step["sales_person"],
					"sales_person_name": step["sales_person_name"] or step["sales_person"],
					"status": "unknown",
					"reason": None,
					"periods": [],
					"from": None,
					"until": None,
					"checked_in": None,
				}
	return list(seen.values())


def _appointment(row, listed, clock, may, capabilities, key, whole=None, claimant=False) -> dict | None:
	"""An appointment of the agenda, as the till reads it, from the day view (who, when, where it stands) and the money lane's list (what it
	announces, what was paid): only its own keys. A « busy » appointment (a colleague's, for a cashier who may not read it) carries only its
	hours and its person, whatever the hooks said besides.

	`whole` is the money lane's row of the appointment this card is a LATER step of (a colour's rinse and cut, in its person's column): the card keeps
	its own step (it is placed in the column of its person and says her service), and reads from the whole what the appointment announces, what was
	paid, where it stands and what may be done with it, and carries all its steps as `chain` for the sheet (NeoSalon, voie 4, 19.11.2026)."""
	if not isinstance(row, dict):
		return None
	person, person_name = _text(row.get("sales_person")), _text(row.get("sales_person_name"))
	if cint(row.get("busy")):
		return {
			"key": key,
			"booking": None,
			"starts_at": _moment(row.get("starts_at")),
			"ends_at": _moment(row.get("ends_at")),
			"customer": None,
			"customer_name": None,
			"noted": None,  # //// Neoffice — a colleague's says nobody (29.12.2026)
			"told_by": None,  # //// Neoffice — see _told_by (30.12.2026)
			"steps": [
				{
					"step": None,
					"label": None,
					"item_code": None,
					"qty": 1.0,
					"options": None,
					"starts_at": _moment(row.get("starts_at")),
					"ends_at": _moment(row.get("ends_at")),
					"sales_person": person,
					"sales_person_name": person_name,
				}
			],
			"amount": 0.0,
			"paid_amount": 0.0,
			"absent_kept": None,
			"absent_refund": None,
			"cancel_kept": None,
			"cancel_refund": None,
			"late": None,  # //// Neoffice — the notice of a customer (27.12.2026)
			"card": None,  # //// Neoffice — the card kept for it (28.12.2026)
			"state": "booked",
			"invoice": None,
			"on_invoice": None,  # //// Neoffice — billed away from the till (26.12.2026)
			"in_the_till": False,
			"to_handle": None,
			"busy": True,
			"claimable": False,
			"clock": _clock(None),
			"can": _can("booked", True, False, capabilities),
			# //// Neoffice — whether the cashier may work this appointment (neoffice-maintenance#3176): the door of every gesture says no to a colleague's, so the sheet does not ask for the customer's file
			"may": False,
			"chain": None,
		}
	booking = _text(row.get("booking"))
	if not booking:
		return None
	follows = bool(whole) and not listed
	listed = listed or whole or {}
	stands = listed.get("state")
	# Where the time stands is the time lane's word; the money lane's list says it too (from the same records) where the time lane says nothing
	worked = (
		clock["state"]
		if clock["state"] != "idle"
		else {"finished": "done", "started": "running"}.get(stands, "idle")
	)
	if row.get("attendance") == "No Show" or stands == "absent":
		state = "absent"
	elif stands == "paid" or row.get("payment_status") == "Paid":
		state = "paid"
	elif worked == "done":
		state = "finished"
	elif worked in ("running", "paused"):
		state = "started"
	else:
		state = "booked"
	can = _can(state, False, may, capabilities)
	# What the money lane says this cashier may do with it (a draft open in the till, a start already past) can only take gestures away
	if listed.get("can"):
		can = {gesture: can[gesture] and listed["can"][gesture] for gesture in GESTURES}
		# Paid online and not served yet: the reservation app says it may still be cancelled or marked absent, and the till offers it
		# (everything happens at the till, 10.11). Paid at the till, or an app that says nothing: nothing, as before.
		if state == "paid" and listed["can"]["cancel"] and capabilities["cancel"] and may:
			can["cancel"] = True
	own = _step(
		{
			"booking": booking,
			"label": row.get("label"),
			"item_code": row.get("item_code"),
			"starts_at": row.get("starts_at"),
			"ends_at": row.get("ends_at"),
			"sales_person": person,
			"sales_person_name": person_name,
		}
	)
	steps = [own] if follows else (listed.get("steps") or [own])
	# //// Neoffice — nobody has it (no person on the row nor on any step): the cashier who is one of the people of the salon (`claimant`: she has a sales person of her own) may take
	# //// it (neoffice-maintenance#3185). Not a gesture of `can` (that is what she may DO with an appointment she works): she does not work it before she has taken it. The site's own
	# //// refusal (she does not give the service, she is busy then) comes when she asks.
	claimable = bool(
		claimant
		and capabilities.get("claim")
		and state == "booked"
		and not listed.get("in_the_till")
		and not person
		and not any(step.get("sales_person") for step in steps)
	)
	return {
		"key": key,
		"booking": booking,
		"starts_at": _moment(row.get("starts_at")),
		"ends_at": _moment(row.get("ends_at")),
		"customer": _text(row.get("customer")),
		"customer_name": _text(row.get("customer_name")),
		# //// Neoffice — no customer yet: said on the sheet, and asked before it is collected; for whoever may work it (29.12.2026)
		"noted": listed.get("noted") if may else None,
		"told_by": listed.get("told_by") if may else None,  # //// Neoffice — see _told_by (30.12.2026)
		"steps": steps,
		"amount": listed.get("amount", 0.0),
		"paid_amount": listed.get("paid_amount", 0.0),
		"absent_kept": listed.get("absent_kept"),
		"absent_refund": listed.get("absent_refund"),
		"cancel_kept": listed.get("cancel_kept"),
		"cancel_refund": listed.get("cancel_refund"),
		"late": listed.get("late"),  # //// Neoffice — the notice of a customer (27.12.2026)
		"card": listed.get("card"),  # //// Neoffice — the card kept for it (28.12.2026)
		"state": state,
		"invoice": _text(row.get("invoice")) or listed.get("invoice"),
		# //// Neoffice — billed away from the till, still to pay (26.12.2026)
		"on_invoice": listed.get("on_invoice"),
		"in_the_till": bool(listed.get("in_the_till")),
		# Why it needs somebody (the planning lane's word, for an appointment nobody has begun): « closed » (the salon is closed that day) or
		# « away » (its person is on leave or on a holiday); None otherwise
		"to_handle": row.get("to_handle")
		if row.get("to_handle") in TO_HANDLE and state == "booked" and not listed.get("in_the_till")
		else None,
		"busy": False,
		"clock": clock,
		"can": can,
		"claimable": claimable,
		# //// Neoffice — the persons with whom it would last something else than now (23.12.2026): the block takes her length while it is dragged over her
		"minutes_with": _lengths(row.get("minutes_with")),
		# //// Neoffice — whether the cashier may work this appointment (neoffice-maintenance#3176): her own, or any when she sees the whole salon. The door of every gesture, the customer's file included, refuses the others (`_gate`),
		# //// and a state of the appointment (paid, absent) takes gestures away without taking the file: `can` cannot say it, this does.
		"may": bool(may),
		# The steps of the whole appointment, when this card is the card of one step after the first (copies: each card says what its cashier may time)
		"chain": [dict(step) for step in listed.get("steps") or []] if follows else None,
	}


def _lengths(rows) -> list:
	"""//// Neoffice — `[{"sales_person", "minutes"}]` of what the planning lane says of the length of an appointment with each person (23.12.2026): only these
	two keys, only a person the agenda has a column for, only a length."""
	return [
		{"sales_person": _text(row.get("sales_person")), "minutes": cint(row.get("minutes"))}
		for row in (rows if isinstance(rows, list) else [])[:MOST_PEOPLE]
		if isinstance(row, dict) and _text(row.get("sales_person")) and cint(row.get("minutes")) > 0
	]


def _hints(answer) -> dict:
	"""What a hook says of the lines of the draft that the invoice does not hold, by the name of the line: its step, its price of the day, what was announced for it."""
	hints = {}
	for row in (answer.get("items") or [])[:MOST_LINES]:
		if isinstance(row, dict) and _text(row.get("line")):
			hints[_text(row.get("line"))] = {
				"step": cint(row.get("step")) or None,
				"starts_at": _moment(row.get("starts_at")),
				# //// Neoffice — the day's price of a service the till's price list does not know (long hair, a person with a price of her own): asked of
				# //// the price list alone, long hair was rung at the price of short hair (24.12.2026). None when the reservation leaves it to the list.
				"day_rate": _amount_or_none(row.get("day_rate")),
				# //// Neoffice — what was announced for a unit when it was booked: the most a till set to collect that price asks (announced_price.py,
				# //// 28.12.2026). None when the reservation does not say.
				"announced_price": _amount_or_none(row.get("announced_price")),
			}
	return hints


def _person_names(codes) -> dict:
	"""The names the sales persons of the lines are known by."""
	codes = sorted({code for code in codes if code})
	if not codes:
		return {}
	rows = frappe.get_all(
		"Sales Person", filters={"name": ["in", codes]}, fields=["name", "sales_person_name"]
	)
	return {row.name: row.sales_person_name for row in rows}


def _line(row, hints, names) -> dict:
	"""A line of the draft, with the keys of a phone's cart (`shop_scan.cart.lines_of`) plus its sales person, its options and its step.

	The prices are the draft's, for the record: the till does not keep them, it prices the line again at the day's prices.
	"""
	hint = hints.get(row.name) or {}
	person = _text(row.get("sales_person"))
	return {
		"line": row.name,
		"item_code": row.item_code,
		"item_name": row.item_name,
		"image": _text(row.get("image"), 500) or frappe.db.get_value("Item", row.item_code, "image"),
		"qty": flt(row.qty),
		"uom": row.uom,
		"stock_uom": row.stock_uom,
		"conversion_factor": flt(row.conversion_factor) or 1.0,
		"price_list_rate": flt(row.price_list_rate),
		"rate": flt(row.rate),
		"discount_percentage": flt(row.discount_percentage),
		"amount": flt(row.amount),
		"is_free_item": cint(row.is_free_item),
		"posa_item_modifiers": _text(row.get("posa_item_modifiers"), OPTIONS_LENGTH),
		"sales_person": person,
		"sales_person_name": names.get(person) if person else None,
		"step": hint.get("step"),
		"starts_at": hint.get("starts_at"),
		"day_rate": hint.get("day_rate"),
		"announced_price": hint.get("announced_price"),
	}


def _draft_of_the_till(invoice: str | None, pos_profile: str):
	"""The invoice a hook names, when it is a draft of THIS till; refused otherwise."""
	row = (
		frappe.db.get_value("Sales Invoice", invoice, ["docstatus", "pos_profile", "is_pos"], as_dict=True)
		if invoice
		else None
	)
	if not row or cint(row.docstatus) != 0 or not cint(row.is_pos) or row.pos_profile != pos_profile:
		frappe.throw(_("This appointment is not a draft of this till."))
	return frappe.get_doc("Sales Invoice", invoice)


MOST_PAID_AHEAD = 10


def _paid_ahead(answer, limit: float) -> list[dict]:
	"""What the customer paid ahead and the reservation holds as an advance on the draft (a down payment taken online), as payment lines the till shows locked.

	//// Neoffice — the draft's payment lines are the till's own; a down payment is not one (the reservation writes it as an ADVANCE of the invoice, the money
	//// being on the customer's account), so a till that read only the lines asked the customer for the whole sale again and she paid twice (voie 4, 19.11.2026).
	Only the rows the answer gives count (a bare figure is nobody's money), each of a positive amount, and never more in all than the draft is worth."""
	rows = answer.get("payments") if isinstance(answer, dict) else None
	if not isinstance(rows, list):
		return []
	ahead, left = [], max(flt(limit), 0.0)
	for row in rows[:MOST_PAID_AHEAD]:
		amount = flt(row.get("amount")) if isinstance(row, dict) else 0.0
		if amount <= 0 or left <= 0:
			continue
		amount = min(amount, left)
		left -= amount
		ahead.append(
			{
				"mode_of_payment": _text(row.get("mode_of_payment"), 60),
				"amount": flt(amount, 2),
				"reference_no": _text(row.get("payment_entry") or row.get("reference_no")),
				"account": _text(row.get("account")),
			}
		)
	return ahead


PAID_BY = {"Code": "code", "Gift card": "code", "Package of sessions": "package"}


def _chosen_online(told) -> dict | None:
	"""What the customer said she pays with when she booked on the site, for the till to apply as a cashier would: `{"kind", "code"}` for a code or a
	gift card, `{"kind", "package", "title"}` for a session of her package; None for anything else. The till's own checks decide whether it still counts.
	"""
	kind = told.get("kind") if isinstance(told, dict) else None
	named = _text(told.get(PAID_BY[kind])) if isinstance(kind, str) and kind in PAID_BY else None
	if not named:
		return None
	return {"kind": kind, PAID_BY[kind]: named, "title": _text(told.get("title"))}


def _draft(answer, booking: str, pos_profile: str) -> dict:
	"""The draft of an appointment as the till takes it, read from the invoice the hook names: refused when it is not a draft of THIS till,
	or says it is another appointment's."""
	if not isinstance(answer, dict):
		frappe.throw(_("This appointment could not be taken."))
	named = _text(answer.get("booking"))
	if named and named != booking:
		frappe.throw(_("This appointment could not be taken."))
	doc = _draft_of_the_till(_text(answer.get("invoice")), pos_profile)
	rows = [row for row in doc.items[:MOST_LINES] if row.item_code]
	if not rows:
		frappe.throw(_("This appointment has nothing to collect."))
	hints = _hints(answer)
	names = _person_names(row.get("sales_person") for row in rows)
	# What the invoice's own payment lines hold, then what was paid ahead and the reservation holds as an advance
	paid = [
		{
			"mode_of_payment": row.mode_of_payment,
			"amount": flt(row.amount),
			"reference_no": _text(row.get("reference_no")),
			"account": _text(row.get("account")),
		}
		for row in doc.payments
		if flt(row.amount) > 0
	]
	ahead = _paid_ahead(answer, flt(doc.grand_total) - sum(row["amount"] for row in paid))
	return {
		"booking": booking,
		"invoice": doc.name,
		"customer": doc.customer,
		"customer_name": doc.customer_name,
		"starts_at": _moment(answer.get("starts_at")),
		"ends_at": _moment(answer.get("ends_at")),
		# //// Neoffice — with whether each article has a stock (pos_next/stock_of_lines.py, 28.12.2026)
		"items": with_their_stock([_line(row, hints, names) for row in rows], pos_profile),
		"additional_discount_percentage": flt(doc.additional_discount_percentage),
		"discount_amount": flt(doc.discount_amount),
		"apply_discount_on": doc.apply_discount_on,
		"grand_total": flt(doc.grand_total),
		"paid_amount": flt(doc.paid_amount) + sum(row["amount"] for row in ahead),
		# What the customer has already paid (online, a deposit): the till shows it as a locked payment, the amount acquired
		"payments": paid + ahead,
		# A code, a gift card or a session of a package she chose online: not on the draft, the till applies it on the day's prices
		"pay_with": _chosen_online(answer.get("pay_with")),
		"currency": doc.currency,
	}


def _names(value) -> list[str] | None:
	"""The names of sales persons the till filters by (a list, or the JSON of one); None for all."""
	if isinstance(value, str):
		value = json.loads(value) if value.strip() else None
	if value is None:
		return None
	if not isinstance(value, list) or not all(isinstance(name, str) for name in value):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	return value


def _may_work(pos_profile: str, booking: str, date=None, person: str | None = None) -> bool:
	"""Whether the signed-in cashier may work this booking: it is on the planning lane's day view of that day as an appointment she may read (never
	as a colleague's « busy » row) and either she sees the whole salon or it is one of her own; and, for a gesture that names the person timed, that
	person is one of hers too. The agenda hides a colleague's appointment from a cashier who may not read it; this is the same rule at the door of
	the gestures, because a hidden button is not a permission (found on the work site: a coiffeuse took, and started the time of, a colleague's)."""
	if not _declared(DAY_HOOK):
		# A site with no day view has no one to hide an appointment from: the whole list is the cashier's
		return True
	view = _answer_or_say_why(pos_profile, DAY_HOOK, pos_profile, str(getdate(date or nowdate())))
	if view is None:
		# A planning lane that cannot say who holds what shows nothing, and lets nothing be worked
		return False
	if not isinstance(view, dict):
		frappe.throw(_("The appointments could not be read."))
	own = view.get("visibility") == "own"
	mine = _my_sales_people() if own else set()
	if own and person is not None and person not in mine:
		return False
	held = [
		a
		for s in (view.get("people") or [])[:MOST_PEOPLE]
		if isinstance(s, dict)
		for a in (s.get("appointments") or [])
	]
	held += view.get("unassigned") or []
	for appointment in held:
		if (
			not isinstance(appointment, dict)
			or cint(appointment.get("busy"))
			or _text(appointment.get("booking")) != booking
		):
			continue
		return not own or _text(appointment.get("sales_person")) in mine
	return False


def _gate(pos_profile: str, booking: str | None = None, date=None, person: str | None = None) -> str | None:
	"""The door of every gesture: a cashier of this till, on a till in salon mode; the booking, when one is asked, cleaned, and one the cashier may
	not work refused (as a visitor is, before any lane hears of it).

	What the cashier reads says why without telling whether the appointment exists nor whose it is: cancelled from another screen while the till had it
	open, it was « Not permitted » and nothing more (30.12.2026)."""
	from pos_next.api.cash_entry import require_till_access

	require_till_access(pos_profile)
	if booking is not None:
		if not isinstance(booking, str) or not booking.strip():
			frappe.throw(_("Not permitted"), frappe.PermissionError)
		booking = booking.strip()
	if not appointments_enabled(pos_profile):
		frappe.throw(_("This till does not take appointments."))
	if booking is not None and not _may_work(pos_profile, booking, date, person):
		frappe.throw(
			_("This appointment is not on your agenda of that day: it may have been cancelled or moved."),
			frappe.PermissionError,
		)
	return booking


def _the_moment(value, what: str) -> str:
	"""A date and time the cashier or the till sends, as the site writes them; refused when it is none."""
	try:
		return get_datetime(value).strftime("%Y-%m-%d %H:%M:%S")
	except Exception:
		frappe.throw(_("{0} is not a valid date and time.").format(what))


def _a_person(sales_person) -> str | None:
	"""A sales person the cashier names, or None; refused when the site does not know her."""
	if sales_person in (None, ""):
		return None
	if not isinstance(sales_person, str) or not frappe.db.exists("Sales Person", sales_person):
		frappe.throw(_("This person is not known."))
	return sales_person


def _employee_of(sales_person: str | None) -> str | None:
	"""The employee behind a sales person (the time lane times a person, not a column); None for the appointment's own person."""
	return frappe.db.get_value("Sales Person", sales_person, "employee") if sales_person else None


def _chain(items) -> list[dict]:
	"""The services of an appointment to book, as the cashier sends them: `[{"item_code", "options"}]`, each an item the site knows."""
	if isinstance(items, str):
		try:
			items = json.loads(items) if items.strip() else None
		except ValueError:
			items = None
	if not isinstance(items, list) or not 0 < len(items) <= MOST_IN_A_CHAIN:
		frappe.throw(_("Choose at least one service."))
	chain = []
	for row in items:
		code = row.get("item_code") if isinstance(row, dict) else None
		if not isinstance(code, str) or not frappe.db.exists("Item", code):
			frappe.throw(_("This service is not known."))
		options = _options(row.get("options"))
		if row.get("options") not in (None, "", [], {}) and options is None:
			frappe.throw(_("These options are too long."))
		chain.append({"item_code": code, "options": options})
	return chain


def _clocks_of(bookings: list[str], pos_profile: str) -> dict:
	"""The state of the time of each appointment, from the time lane (nothing: every clock is idle)."""
	if not bookings or not frappe.get_hooks(TIME_STATE_HOOK):
		return {}
	try:
		answer = _first_answer(TIME_STATE_HOOK, bookings, pos_profile)
	except REFUSALS:
		return {}
	return answer if isinstance(answer, dict) else {}


def after_a_sale(booking, invoice: str, pos_profile, offline: bool, date=None) -> None:
	"""Tell the site that the sale of an appointment is booked.

	A sale replayed from a till that was offline REPLACES the appointment's draft (`pos_next_appointment_sold`: the reservation deletes the draft,
	points at the sale and does what a validation does). When it answers another invoice, a colleague had collected the appointment meanwhile: the customer has
	paid twice, and the sale says so (`collected_elsewhere.note_a_second_sale`, 29.12.2026). The time of the appointment is closed with the sale, every step of it (`_close_the_time`):
	one nobody started is closed as « unmeasured » by the time lane (so that its margin is known to be unknown), one still running or in pause is finished. Never raises: the sale
	is submitted, and a site that fails to hear of it must not turn it into an error. An appointment the cashier may not work (a colleague's, for a cashier
	who may only read her own; `date` is its day, today by default) is left alone, and said in the error log.
	"""
	if not isinstance(booking, str) or not booking.strip():
		return
	booking = booking.strip()
	try:
		allowed = _may_work(pos_profile, booking, date)
	except ReservationBroke:
		# //// Neoffice — logged where it broke (30.12.2026); the sale is booked, and its cashier is told nothing of it
		frappe.clear_last_message()
		return
	except Exception as exc:
		# //// Neoffice — a lock error (deadlock, wait timeout) is never swallowed here: InnoDB has rolled the whole sale back (see db_errors.py).
		reraise_if_lock_error(exc)
		frappe.log_error("The appointments hook failed", frappe.get_traceback())
		return
	if not allowed:
		frappe.log_error("A sale named an appointment its cashier may not work", f"{booking} on {invoice}")
		return
	try:
		if offline:
			told = _first_answer(SOLD_HOOK, booking, invoice, pos_profile)
			paid_on = told.get("invoice") if isinstance(told, dict) else None
			if paid_on and paid_on != invoice:
				collected_elsewhere.note_a_second_sale(invoice, paid_on)
	except Exception as exc:
		# //// Neoffice — a lock error (deadlock, wait timeout) is never swallowed here: InnoDB has rolled the whole sale back (see db_errors.py).
		reraise_if_lock_error(exc)
		frappe.log_error("The appointments hook failed", frappe.get_traceback())
	try:
		if frappe.get_hooks(TIME_ACTION_HOOK):
			_close_the_time(booking, pos_profile)
	except Exception as exc:
		# //// Neoffice — a lock error (deadlock, wait timeout) is never swallowed here: InnoDB has rolled the whole sale back (see db_errors.py).
		reraise_if_lock_error(exc)
		frappe.log_error("The appointments hook failed", frappe.get_traceback())


# //// Neoffice — the time of an appointment is closed with its sale, EVERY step of it (NeoSalon, voie 4, 19.11.2026): an appointment done in several times
# //// has a time per step, and the sale used to close the first step only (one never started kept no record, one still running was left to the forgotten-
# //// chrono job, which marks its length as an estimate). `close` is the time lane's gesture for it, whatever the first step says. A time lane that does not
# //// know it yet (a reservation app not updated: it refuses with a message) is told the older way, from where the first step stands. To drop the fallback
# //// once every reservation app of the fleet knows `close`.
def _close_the_time(booking: str, pos_profile: str) -> None:
	try:
		_first_answer(TIME_ACTION_HOOK, booking, "close", pos_profile, None)
		return
	except frappe.ValidationError:
		frappe.clear_last_message()
	state = _clock(_clocks_of([booking], pos_profile).get(booking))["state"]
	action = {"idle": "close_unmeasured", "running": "finish", "paused": "finish"}.get(state)
	if action:
		_first_answer(TIME_ACTION_HOOK, booking, action, pos_profile, None)


# //// Neoffice — the clock of each step of an appointment done in several times, and the appointment's own clock as the sum of them (NeoSalon, voie 4,
# //// 19.11.2026). The time lane keeps a time per booking, and a step is a booking: the money lane names the step's booking, the till asks the time lane where
# //// each stands (once, with the bookings of the day view) and says it step by step. What stands of the appointment (started, finished) comes from the sum,
# //// never from its first step alone: a first step done does not make a colour finished. Nothing but the clock of the lane: no cost, no margin.
def _the_clock_of_all(clocks: list[dict]) -> dict:
	"""The clock of an appointment from the clock of each of its steps: running when one runs, else in pause when one is, done when all are, else idle."""
	states = [clock["state"] for clock in clocks]
	if "running" in states:
		state = "running"
	elif "paused" in states:
		state = "paused"
	elif states and all(each == "done" for each in states):
		state = "done"
	else:
		state = "idle"
	started = sorted(clock["started_at"] for clock in clocks if clock["started_at"])
	ended = sorted(clock["ended_at"] for clock in clocks if clock["ended_at"])
	return {
		"state": state,
		"started_at": started[0] if started else None,
		"ended_at": ended[-1] if state == "done" and ended else None,
		"active_seconds": sum(clock["active_seconds"] for clock in clocks),
		"paused_by": None,
		"estimated": any(clock["estimated"] for clock in clocks),
		# //// Neoffice — a start is taken back on the step it was pressed on, never on the sum of them (neoffice-maintenance#3995)
		"last_start": None,
	}


def _clocks_of_the_day(bookings: list[str], listed: dict, pos_profile: str) -> dict:
	"""The clocks of the bookings the day view lists, and of the steps of the appointments done in several times that it does not (one question)."""
	steps = sorted(
		{
			step["booking"]
			for row in listed.values()
			if len(row["steps"]) > 1
			for step in row["steps"]
			if step["booking"]
		}
		- set(bookings)
	)
	return _clocks_of(bookings + steps, pos_profile)


def _clock_of_the_appointment(listed: dict | None, own: dict, clocks: dict) -> dict:
	"""The clock of an appointment: its own (the booking the agenda reads) when it has one step, else the sum of its steps, so that what stands
	of an appointment never rests on its first step alone (a first step done does not make a colour finished)."""
	steps = (listed or {}).get("steps") or []
	if len(steps) < 2:
		return own
	return _the_clock_of_all([_clock(clocks.get(step["booking"])) for step in steps])


def _later_steps(listed: dict) -> dict:
	"""{booking of a step after the first: the money lane's row of the appointment it belongs to}, for the cards the day view makes of them."""
	return {
		step["booking"]: row
		for row in listed.values()
		for step in row["steps"][1:]
		if step["booking"] and step["booking"] != row["booking"]
	}


def _time_the_steps(rows, clocks, capabilities, visibility, mine, day) -> None:
	"""Give each step of the agenda's appointments its `clock` and whether this cashier may time it (`can_time`).

	An appointment of one step shares its clock with its step; one of several steps (its own, or those of the whole appointment a card of a later
	step carries as `chain`) takes each step's from the time lane. A step can be timed while the appointment allows it (not paid, finished or absent)
	on a till that has a time lane, when the step names its booking, is of the day of the agenda, and is of a person this cashier may work (all of
	them, or her own). //// Neoffice — the variant of a step is changed under the same condition, less the clock (24.12.2026).
	"""
	for row in rows:
		if row["busy"]:
			continue
		several = len(row["chain"] or row["steps"]) > 1
		allowed = bool(capabilities.get("clock")) and bool(row["can"]["clock"])
		for step in [*row["steps"], *(row["chain"] or [])]:
			step["clock"] = _clock(clocks.get(step["booking"])) if several else row["clock"]
			hers = (
				bool(step["booking"])
				and (step["starts_at"] or "")[:10] == str(day)
				and (visibility == "all" or step["sales_person"] in mine)
			)
			step["can_time"] = allowed and hers
			if step["variant"]:
				step["variant"]["change"] = (
					step["variant"]["change"]
					and bool(capabilities.get("variant"))
					and bool(row["may"])
					and hers
				)


# //// Neoffice — added (maintenance#2798). `paid_at_the_till`: a paid appointment whose sale the till validated (a POS invoice, `is_pos`),
# //// so its money was collected at the counter; a sale validated elsewhere (the booking widget, the desk) or a down payment held is money
# //// paid ahead, online. The sheet words its « paid » line by it. Only a flag of the sale the agenda already names is read.
def _say_where_it_was_paid(rows: list[dict]) -> None:
	sales = sorted({row["invoice"] for row in rows if row.get("state") == "paid" and row.get("invoice")})
	at_the_till = (
		set(frappe.db.get_values("Sales Invoice", {"name": ["in", sales], "is_pos": 1}, "name", pluck=True))
		if sales
		else set()
	)
	for row in rows:
		row["paid_at_the_till"] = row.get("state") == "paid" and row.get("invoice") in at_the_till


@frappe.whitelist()
def get_appointments(pos_profile: str, date: str | None = None, providers=None) -> dict:
	"""The agenda of the day of the till: `{"available", "date", "visibility", "capabilities", "salon", "mine", "people", "appointments"}`
	(`salon`: how the salon stands that day, `{"state": open|closed|special, "reason", "label", "periods"}`, or None when the planning lane does not say).

	Not available (nothing to show, nothing done) while the till's tick is off or where the site has no reservation app. The agenda is composed:
	the planning lane gives who is there and what each holds (a colleague's appointment « busy » for a cashier who may not read it), the money
	lane where each stands, what it announces and what was paid, the time lane the state of the clock. A booking the day view does not show is shown
	to nobody, whatever the money lane lists. Without a day view the list of the money lane is the agenda, and the people are those of its steps.
	"""
	from pos_next.api.cash_entry import require_till_access

	require_till_access(pos_profile)
	day = getdate(date or nowdate())
	names = _names(providers)
	nothing = {
		"available": False,
		"date": str(day),
		"visibility": "all",
		"capabilities": {},
		"salon": None,
		"mine": [],
		"people": [],
		"appointments": [],
	}
	if not appointments_enabled(pos_profile) or not site_has_appointments():
		return nothing
	view = _first_answer(DAY_HOOK, pos_profile, str(day))
	listing = _first_answer(LIST_HOOK, pos_profile, str(day), names)
	if view is None and listing is None:
		return nothing
	if view is not None and not isinstance(view, dict):
		frappe.throw(_("The appointments could not be read."))
	if listing is not None and not isinstance(listing, list):
		frappe.throw(_("The appointments could not be read."))
	listed = {}
	for row in (listing or [])[:MOST_APPOINTMENTS]:
		row = _listed(row)
		if row:
			listed[row["booking"]] = row
	# //// Neoffice — a service has no stock, and the till must know it (pos_next/stock_of_lines.py, 28.12.2026): a sale made of the agenda without the network too
	with_their_stock([step for row in listed.values() for step in row["steps"]], pos_profile)
	capabilities = _capabilities()
	mine = _my_sales_people()
	rows, people = [], []
	if view is None:
		visibility = "all"
		clocks = _clocks_of_the_day([], listed, pos_profile)
		for row in listed.values():
			first = row["steps"][0] if row["steps"] else {}
			rows.append(
				_appointment(
					{
						"booking": row["booking"],
						"starts_at": row["starts_at"],
						"ends_at": row["ends_at"],
						"customer": row["customer"],
						"customer_name": row["customer_name"],
						"sales_person": first.get("sales_person"),
						"sales_person_name": first.get("sales_person_name"),
						"label": first.get("label"),
						"item_code": first.get("item_code"),
						"invoice": row["invoice"],
					},
					row,
					_clock_of_the_appointment(row, _clock(None), clocks),
					True,
					capabilities,
					row["booking"],
					claimant=bool(mine),
				)
			)
		people = _people_of([r for r in rows if r])
	else:
		visibility = "own" if view.get("visibility") == "own" else "all"
		staff = view.get("people") or []
		unassigned = view.get("unassigned") or []
		if not isinstance(staff, list) or not isinstance(unassigned, list):
			frappe.throw(_("The appointments could not be read."))
		taken = []
		for person in staff[:MOST_PEOPLE]:
			column = _staff(person)
			if column:
				people.append(column)
				taken.extend(a for a in (person.get("appointments") or []) if isinstance(a, dict))
		taken.extend(a for a in unassigned if isinstance(a, dict))
		taken = taken[:MOST_APPOINTMENTS]
		clocks = _clocks_of_the_day(
			[b for b in (_text(a.get("booking")) for a in taken if not cint(a.get("busy"))) if b],
			listed,
			pos_profile,
		)
		later = _later_steps(listed)
		for n, appointment in enumerate(taken):
			booking = _text(appointment.get("booking"))
			person = _text(appointment.get("sales_person"))
			may = visibility == "all" or (person is not None and person in mine)
			whole = later.get(booking)
			rows.append(
				_appointment(
					appointment,
					listed.get(booking),
					_clock_of_the_appointment(
						listed.get(booking) or whole, _clock(clocks.get(booking)), clocks
					),
					may,
					capabilities,
					booking if booking and not cint(appointment.get("busy")) else f"busy-{n}",
					whole,
					claimant=bool(mine),
				)
			)
	rows = [r for r in rows if r]
	if names:
		rows = [r for r in rows if any(s["sales_person"] in names for s in r["steps"])]
	rows.sort(key=lambda row: row["starts_at"] or "")
	_time_the_steps(rows, clocks, capabilities, visibility, mine, day)
	# //// Neoffice — where the money of a paid appointment came in (maintenance#2798): the money lane says how much was paid, not where, and
	# //// the sheet called a haircut paid by card at the counter « Already paid online ».
	_say_where_it_was_paid(rows)
	salon = _salon(view)
	if salon and salon["state"] == "closed":
		# An appointment booked on a day the salon then closes is never cancelled by itself (product owner, 10.11.2026): the till marks the ones nobody
		# has begun « to handle », for the cashier to move or cancel with the customer
		# (the planning lane says it on each appointment: a lane that does not leaves the day's own word to say it)
		for row in rows:
			if (
				not row["to_handle"]
				and not row["busy"]
				and row["state"] == "booked"
				and not row["in_the_till"]
			):
				row["to_handle"] = "closed"
	return {
		"available": True,
		"date": str(day),
		"visibility": visibility,
		"capabilities": capabilities,
		"salon": salon,
		"mine": sorted(mine),
		"people": people,
		"appointments": rows,
	}


@frappe.whitelist(methods=["POST"])
def take_appointment(booking: str, pos_profile: str, date: str | None = None) -> dict:
	"""The draft of one appointment, made or found, for the till to load into its cart: the draft of the contract, with its lines, each
	with its sales person and its options, the customer, and what the customer has already paid. The till then pays THIS draft. `date` is the day
	of the agenda the appointment was touched on (today by default): the day view of that day is where the cashier's right to it is read."""
	booking = _gate(pos_profile, booking, date)
	answer = _answer_or_say_why(pos_profile, DRAFT_HOOK, booking, pos_profile)
	if answer is None:
		frappe.throw(_("This till does not take appointments."))
	return _draft(answer, booking, pos_profile)


# //// Neoffice — added (no upstream equivalent; neoffice-maintenance#3185, Jérémy 20.11.2026: « Oui, elle le prend »). A cashier who only reads her own appointments sees one nobody
# //// has, and takes it: it becomes hers alone and every step of it carries her name. It is no gesture of the appointment (the door `_gate` refuses an appointment she may not work): it is
# //// the one gesture she may make on an appointment that is nobody's, and it needs no right of her role. The door is here: she is one of the people of the salon (a sales person of her
# //// own), and the planning lane's day view of that day shows the appointment, in full, as nobody's. The rest (somebody has it since, she does not give the service, she is away or busy,
# //// another company) is the site's, under its own lock, and its message reaches her as it is said.
def _nobody_has(pos_profile: str, booking: str, date=None) -> bool:
	"""Whether the day view of that day shows this booking in full as an appointment nobody has."""
	view = _answer_or_say_why(pos_profile, DAY_HOOK, pos_profile, str(getdate(date or nowdate())))
	if not isinstance(view, dict):
		return False
	for appointment in view.get("unassigned") or []:
		if (
			isinstance(appointment, dict)
			and not cint(appointment.get("busy"))
			and _text(appointment.get("booking")) == booking
			and not _text(appointment.get("sales_person"))
		):
			return True
	return False


@frappe.whitelist(methods=["POST"])
def claim_appointment(booking: str, pos_profile: str, date: str | None = None) -> dict:
	"""The cashier takes an appointment nobody has: `{"booking", "sales_person", "sales_person_name"}`. `date` is the day of the agenda it was touched on."""
	from pos_next.api.cash_entry import require_till_access

	require_till_access(pos_profile)
	if not isinstance(booking, str) or not booking.strip():
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	booking = booking.strip()
	if not appointments_enabled(pos_profile) or not frappe.get_hooks(CLAIM_HOOK):
		frappe.throw(_("This till does not take appointments."))
	if not _my_sales_people():
		frappe.throw(
			_(
				"You are not one of the people of the salon: only a person who gives services takes an appointment."
			)
		)
	if not _nobody_has(pos_profile, booking, date):
		# Somebody has it since (a colleague who took it between the agenda and the click), or it is not an appointment of this day: the same words, which tell nothing about a booking she may not see
		frappe.throw(_("This appointment is not free to take any more: somebody else has it."))
	answer = _answer_or_say_why(pos_profile, CLAIM_HOOK, pos_profile, booking)
	if answer is None:
		frappe.throw(_("This till does not take appointments."))
	if not isinstance(answer, dict):
		frappe.throw(_("The appointment could not be taken."))
	return {
		"booking": booking,
		"sales_person": _text(answer.get("sales_person")),
		"sales_person_name": _text(answer.get("sales_person_name")),
	}


@frappe.whitelist()
def check_appointment_move(
	booking: str, pos_profile: str, starts_at: str, sales_person: str | None = None, date: str | None = None
) -> dict:
	"""Whether an appointment could go to this hour (and to this person): `{"ok", "why"}`, and when it could, where the planning lane says it, how long it
	would last there (`ends_at`, `minutes`: a person may take her own time for a service). Not a promise: the move asks the engine again, under its lock."""
	booking = _gate(pos_profile, booking, date)
	answer = _answer_or_say_why(
		pos_profile,
		CHECK_MOVE_HOOK,
		pos_profile,
		booking,
		_the_moment(starts_at, _("The new time")),
		_a_person(sales_person),
	)
	if not isinstance(answer, dict):
		frappe.throw(_("This till does not take appointments."))
	cabin = _cabin_move(
		answer.get("cabin")
	)  # //// Neoffice — what the move would do to the cabin (16.11.2026)
	return {
		"ok": bool(cint(answer.get("ok"))),
		"why": _text(answer.get("why"), 300),
		# //// Neoffice — the length with the person it goes to (23.12.2026)
		**(
			{"ends_at": _moment(answer.get("ends_at")), "minutes": cint(answer.get("minutes"))}
			if cint(answer.get("ok")) and cint(answer.get("minutes")) > 0
			else {}
		),
		# //// Neoffice — what the hour does to the day of whoever it goes to (23.12.2026)
		**(_fit(answer) if cint(answer.get("ok")) else {}),
		**({"cabin": cabin} if cabin else {}),
		# //// Neoffice — past the notice the business asks for, the customer could no longer move it alone: the cashier still can (27.12.2026)
		**({"late": _text(answer.get("late"), 300)} if _text(answer.get("late"), 300) else {}),
	}


@frappe.whitelist(methods=["POST"])
def move_appointment(
	booking: str,
	pos_profile: str,
	starts_at: str,
	sales_person: str | None = None,
	notify=1,
	date: str | None = None,
) -> dict:
	"""Move an appointment to another hour, and to another person when one is named. The planning lane warns the customer when `notify`, checks the
	slot under its own lock and refuses in its own words; it answers `{"booking", "from", "to", "provider_changed", "notified"}`."""
	booking = _gate(pos_profile, booking, date)
	answer = _answer_or_say_why(
		pos_profile,
		MOVE_HOOK,
		pos_profile,
		booking,
		_the_moment(starts_at, _("The new time")),
		_a_person(sales_person),
		_by_what(notify),  # //// Neoffice — one way alone may be asked for (30.12.2026)
	)
	if not isinstance(answer, dict):
		frappe.throw(_("This till does not take appointments."))
	return {
		"booking": booking,
		"from": _moment(answer.get("from")),
		"to": _moment(answer.get("to")),
		"provider_changed": bool(cint(answer.get("provider_changed"))),
		"notified": _notified(answer),
		**(
			{"cabin": cabin} if (cabin := _cabin_move(answer.get("cabin"))) else {}
		),  # //// Neoffice — what the move did to the cabin (16.11.2026)
	}


# //// Neoffice — the cabins of an appointment: the list the sheet offers, the check, the change (NeoSalon, cabins level 2, 16.11.2026). The reservation decides what is free
# //// and why not; the till shows it and asks again under the engine's locks when the cashier presses the button.
@frappe.whitelist()
def get_appointment_cabins(booking: str, pos_profile: str, date: str | None = None) -> list:
	"""The cabins an appointment could be in: `[{"name", "label", "color", "current", "free", "why"}]`, `why` being `taken`, `closed` or `not_allowed`
	for a cabin that is not free. Empty for a service that asks for no cabin, and for a site whose reservation knows none."""
	booking = _gate(pos_profile, booking, date)
	answer = _first_answer(CABINS_HOOK, pos_profile, booking)
	if not isinstance(answer, list):
		return []
	options = []
	for row in answer[:MOST_CABINS]:
		cabin = _cabin(row)
		if not cabin:
			continue
		why = row.get("why") if row.get("why") in ("taken", "closed", "not_allowed") else None
		options.append(
			{
				**cabin,
				"current": bool(cint(row.get("current"))),
				"free": bool(cint(row.get("free"))),
				"why": why,
			}
		)
	return options


# //// Neoffice — the customer's file of an appointment, read only (NeoSalon, voie 4, 19.11.2026). The site decides what the till may read of it and says nothing of the health
# //// remarks, the photos or what an allergy test found: this only cleans what it gives (fixed shape, short texts, days as days) and cuts what is not in the contract.
FILE_AGREEMENTS = ("given", "withdrawn", "none")
FILE_ALLERGY_STATES = ("none", "current", "due", "before_each")
_DAY = re.compile(r"^\d{4}-\d{2}-\d{2}")


def _day(value) -> str | None:
	"""A day as the site writes it (`YYYY-MM-DD`), or None."""
	text = _text(str(value) if value is not None else None, 10)
	return text if text and _DAY.match(text) else None


def _file(value) -> dict | None:
	"""The customer's file as the till shows it: `{has_record, agreement: {state, on}, formula: {...} | None, allergy: {state, tested_on, valid_until, rule} | None}`; None for anything else."""
	if not isinstance(value, dict):
		return None
	agreement = value.get("agreement") if isinstance(value.get("agreement"), dict) else {}
	formula = value.get("formula") if isinstance(value.get("formula"), dict) else None
	allergy = value.get("allergy") if isinstance(value.get("allergy"), dict) else None
	state = agreement.get("state")
	return {
		"has_record": bool(cint(value.get("has_record"))),
		"agreement": {
			"state": state if state in FILE_AGREEMENTS else "none",
			"on": _day(agreement.get("on")),
		},
		"formula": (
			{
				"service": _text(formula.get("service")),
				"applied_on": _day(formula.get("applied_on")),
				"formula": _text(formula.get("formula"), 600),
				"developer": _text(formula.get("developer"), 80),
				"minutes": cint(formula.get("minutes")) or None,
				"remark": _text(formula.get("remark"), 300),
			}
			if formula
			else None
		),
		"allergy": (
			{
				"state": allergy.get("state") if allergy.get("state") in FILE_ALLERGY_STATES else "none",
				"tested_on": _day(allergy.get("tested_on")),
				"valid_until": _day(allergy.get("valid_until")),
				"rule": _text(allergy.get("rule"), 60),
			}
			if allergy
			else None
		),
	}


@frappe.whitelist()
def get_appointment_file(booking: str, pos_profile: str, date: str | None = None) -> dict | None:
	"""The file of the customer of an appointment, read only: where she stands on her colour formula, her allergy test and her agreement for health data.

	None where the site keeps no customer record. Never the health remarks, the photos or what a test found: the site does not give them, and this would not pass them on."""
	booking = _gate(pos_profile, booking, date)
	return _file(_first_answer(FILE_HOOK, pos_profile, booking))


# //// Neoffice — what a customer has already done and bought, beside the appointment being booked (23.12.2026). The site words every line and decides who reads what (an amount the
# //// cashier may not read comes empty); the till cuts it to this shape and shows it. Nothing here names a trade.
def _texts(value, most=MOST_LINES_OF_A_VISIT) -> list[str]:
	"""A list of texts, cut; a list only."""
	return [text for text in (_text(v) for v in value[:most]) if text] if isinstance(value, list) else []


def _codes(value) -> list[str]:
	return _texts(value, MOST_IN_A_CHAIN)


def _variants(value) -> dict:
	"""`{service: the choice she had}`, by the article or the row that names it: the choice of a service in several variants (short, long hair)."""
	pairs = list(value.items())[:MOST_IN_A_CHAIN] if isinstance(value, dict) else []
	return {
		_text(code): _text(name)
		for code, name in pairs
		if isinstance(code, str) and isinstance(name, str) and _text(code) and _text(name)
	}


def _particulars(value) -> dict:
	"""What holds for her at every appointment, and only what does: the minutes she takes on top, the discount she always has."""
	value = value if isinstance(value, dict) else {}
	return {
		"more_minutes": max(cint(value.get("more_minutes")), 0),
		"discount_percentage": min(max(_number(value.get("discount_percentage")), 0), 100),
	}


def _brief(value) -> dict | None:
	"""The card of a customer as the till draws it, or None for anything but a mapping that says who she is."""
	if not isinstance(value, dict) or not _text(value.get("name")):
		return None

	def part(key):
		return value.get(key) if isinstance(value.get(key), dict) else None

	def rows(rows, most):
		return [row for row in rows[:most] if isinstance(row, dict)] if isinstance(rows, list) else []

	last, since, again, allergy = part("last"), part("since"), part("again"), part("allergy")
	return {
		"customer": _text(value.get("customer")),
		"name": _text(value.get("name")),
		"initials": _text(value.get("initials"), 3) or "",
		"kind": _text(value.get("kind")) or "",
		"short": _text(value.get("short"), SENTENCE_LENGTH) or "",
		"last": (
			{
				**{key: _text(last.get(key)) or "" for key in ("title", "ago", "when", "amount")},
				"services": _texts(last.get("services")),
				"products": _texts(last.get("products")),
			}
			if last
			else None
		),
		"since": (
			{
				"title": _text(since.get("title")) or "",
				"items": [
					{"name": _text(row.get("name")), "when": _text(row.get("when")) or ""}
					for row in rows(since.get("items"), MOST_LINES_OF_A_VISIT)
					if _text(row.get("name"))
				],
			}
			if since
			else None
		),
		"figures": [
			{
				**{key: _text(row.get(key)) or "" for key in ("key", "label", "value")},
				"tone": "warning" if row.get("tone") == "warning" else "",
			}
			for row in rows(value.get("figures"), MOST_FIGURES)
		],
		"before": [
			{key: _text(row.get(key), 300) or "" for key in ("when", "who", "services", "products")}
			for row in rows(value.get("before"), MOST_BEFORE)
		],
		"before_shown": cint(value.get("before_shown")),
		"particulars": _particulars(value.get("particulars")),
		"all_label": _text(value.get("all_label")) or "",
		"again": (
			{
				"items": _codes(again.get("items")),
				"label": _text(again.get("label"), 300) or "",
				"variants": _variants(again.get("variants")),
				# those the house no longer offers: the window says so, and asks
				"gone": _codes(again.get("gone")),
			}
			if again and _codes(again.get("items"))
			else None
		),
		"allergy": (
			{
				"title": _text(allergy.get("title")) or "",
				"note": _text(allergy.get("note"), 300) or "",
				# The services the test is asked for; None: whatever is booked
				"for": _texts(allergy.get("for"), MOST_SERVICES)
				if isinstance(allergy.get("for"), list)
				else None,
			}
			if allergy and _text(allergy.get("title"))
			else None
		),
		"address": address_words(value.get("address")),
		"sentence": bool(value.get("nora")),
	}


# //// Neoffice — the words that ask for an e-mail address nobody gave (29.12.2026): they come from the site, and None when one of them is missing
def address_words(value) -> dict | None:
	words = {key: _text(value.get(key), 300) for key in ADDRESS_WORDS} if isinstance(value, dict) else {}
	return words if words and all(words.values()) else None


@frappe.whitelist()
def get_customer_brief(pos_profile: str, customer: str) -> dict | None:
	"""What this customer has already done and bought, for the cashier who books her an appointment; None where the site says nothing of it."""
	_gate(pos_profile)
	return _brief(_first_answer(BRIEF_HOOK, pos_profile, _text(customer)))


@frappe.whitelist()
def get_customer_sentence(pos_profile: str, customer: str) -> str:
	"""What the site's assistant says of those facts, in a sentence or two; empty when it has nothing to say."""
	_gate(pos_profile)
	answer = _first_answer(SENTENCE_HOOK, pos_profile, _text(customer))
	return (_text(answer, SENTENCE_LENGTH) or "") if isinstance(answer, str) else ""


@frappe.whitelist()
def check_appointment_cabin(booking: str, pos_profile: str, equipment: str, date: str | None = None) -> dict:
	"""Whether an appointment could be put in this cabin: `{"ok", "why"}`. Not a promise: the change asks again, under the engine's locks."""
	booking = _gate(pos_profile, booking, date)
	answer = _answer_or_say_why(pos_profile, CABIN_CHECK_HOOK, pos_profile, booking, _text(equipment))
	if not isinstance(answer, dict):
		frappe.throw(_("This till does not take appointments."))
	return {"ok": bool(cint(answer.get("ok"))), "why": _text(answer.get("why"), 300)}


@frappe.whitelist(methods=["POST"])
def change_appointment_cabin(booking: str, pos_profile: str, equipment: str, date: str | None = None) -> dict:
	"""Put an appointment in another cabin. The reservation refuses in its own words (a cabin that is not free) and writes nothing then; it answers
	`{"booking", "from", "to"}`, the cabins (`{name, label, color}`) it left and went to."""
	booking = _gate(pos_profile, booking, date)
	answer = _answer_or_say_why(pos_profile, CABIN_CHANGE_HOOK, pos_profile, booking, _text(equipment))
	if not isinstance(answer, dict):
		frappe.throw(_("This till does not take appointments."))
	return {"booking": booking, "from": _cabin(answer.get("from")), "to": _cabin(answer.get("to"))}


# //// Neoffice — another variant for an appointment already taken (24.12.2026): she booked « short hair » online and comes with long hair. The reservation says what each variant lasts, costs and
# //// runs into, and gives the one chosen: its length and its price follow, and the sale open for it.
def _sentences(value) -> list[str]:
	"""The sentences the reservation says, cut; a list only."""
	if not isinstance(value, list):
		return []
	return [text for text in (_text(v, 300) for v in value[:MOST_SENTENCES]) if text]


def _hours(value) -> dict:
	value = value if isinstance(value, dict) else {}
	return {"starts_at": _moment(value.get("starts_at")), "ends_at": _moment(value.get("ends_at"))}


@frappe.whitelist()
def get_appointment_variants(booking: str, pos_profile: str, date: str | None = None) -> dict | None:
	"""What the service of a step could be instead: `{"title", "service", "person", "starts_at", "ends_at", "variants": [{"name", "label", "current", "minutes",
	"ends_at", "price", "over": [...], "notes": [...]}]}`. None on a site whose reservation knows no variant; its refusal (a service that has none, an appointment
	already billed) reaches the cashier in its own words."""
	booking = _gate(pos_profile, booking, date)
	answer = _first_answer(VARIANTS_HOOK, pos_profile, booking)
	rows = answer.get("variants") if isinstance(answer, dict) else None
	if not isinstance(rows, list):
		return None
	return {
		"booking": booking,
		"title": _text(answer.get("title")),
		"service": _text(answer.get("service")),
		"person": _text(answer.get("person")),
		**_hours(answer),
		"variants": [
			{
				"name": _text(row.get("name")),
				"label": _text(row.get("label")) or _text(row.get("name")),
				"current": bool(cint(row.get("current"))),
				"minutes": max(cint(row.get("minutes")), 0),
				"ends_at": _moment(row.get("ends_at")),
				"price": _amount_or_none(row.get("price")),
				"over": _sentences(row.get("over")),
				"notes": _sentences(row.get("notes")),
			}
			for row in rows[:MOST_VARIANTS]
			if isinstance(row, dict) and _text(row.get("name"))
		],
	}


@frappe.whitelist(methods=["POST"])
def change_appointment_variant(booking: str, pos_profile: str, variant: str, date: str | None = None) -> dict:
	"""Give the service of a step this variant. The reservation refuses in its own words and writes nothing then; it answers `{"booking", "label", "from", "to", "price",
	"over", "notes", "invoice"}`: the hours it left and has now, what its new end runs into, what an invoice already made leaves to settle, and the sale open at the till
	whose line follows."""
	booking = _gate(pos_profile, booking, date)
	answer = _answer_or_say_why(pos_profile, VARIANT_CHANGE_HOOK, pos_profile, booking, _text(variant))
	if not isinstance(answer, dict):
		frappe.throw(_("This till does not take appointments."))
	return {
		"booking": booking,
		"label": _text(answer.get("label")),
		"from": _hours(answer.get("from")),
		"to": _hours(answer.get("to")),
		"price": _amount_or_none(answer.get("price")),
		"over": _sentences(answer.get("over")),
		"notes": _sentences(answer.get("notes")),
		"invoice": _text(answer.get("invoice")),
	}


@frappe.whitelist(methods=["POST"])
def cancel_appointment(
	booking: str,
	pos_profile: str,
	reason: str = "cancelled",
	notify=1,
	date: str | None = None,
	charge: int | str | None = None,
) -> dict:
	"""Cancel an appointment (the customer cancels) or mark it absent (she did not come). The reservation gives back what was paid online and answers
	`{"state", "refunded", "to_refund", "refund_notice"}`: what it refunded, what is still to be given back when the refund did not go through, and why
	something is left to give back or nothing goes back, in its own words (None when there is nothing to add).

	`charge`: what the cashier pressed for an appointment a card vouches for, once the amount was on the screen: 1 charges it, 0 asks nothing of the
	customer. `card` answers what became of it, in the reservation's words, and `charged` how it went (`Paid`, `Refused`, `Waiting`)."""
	booking = _gate(pos_profile, booking, date)
	if reason not in CANCEL_REASONS:
		frappe.throw(_("This reason is not known."))
	# //// Neoffice — the card kept for an appointment (28.12.2026): what was pressed goes to a reservation that knows of it, and to no other
	pressed = {} if charge in (None, "") else {"charge": 1 if cint(charge) else 0}
	answer = _answer_or_say_why(
		pos_profile, CANCEL_HOOK, booking, pos_profile, reason, _by_what(notify), **pressed
	)
	if not isinstance(answer, dict):
		frappe.throw(_("This till does not take appointments."))
	default = "absent" if reason == "no_show" else "cancelled"
	return {
		"booking": booking,
		"state": answer.get("state") if answer.get("state") in ("cancelled", "absent") else default,
		"refunded": max(_number(answer.get("refunded")), 0.0),
		"to_refund": max(_number(answer.get("to_refund")), 0.0),
		"refund_notice": _text(answer.get("refund_notice"), 300),
		"notified": _notified(answer),  # //// Neoffice — see _notified (30.12.2026)
		# //// Neoffice — what became of the card kept for it (28.12.2026)
		"card": _text(answer.get("card"), 300),
		"charged": answer.get("charged") if answer.get("charged") in CHARGES else None,
	}


REPEAT_STATES = ("free", "shifted", "skipped", "beyond")


def _repeat_dates(value) -> list[dict]:
	"""The dates of a preview as the till reads them: where each stands (free, shifted to the nearest free hour, skipped, beyond the booking horizon)."""
	dates = []
	if not isinstance(value, list):
		return dates
	for row in value[:MOST_REPEATS]:
		if not isinstance(row, dict) or row.get("state") not in REPEAT_STATES:
			continue
		dates.append(
			{
				"index": cint(row.get("index")),
				"date": _text(row.get("date"), 10),
				"starts_at": _moment(row.get("starts_at")) if _text(row.get("starts_at")) else None,
				"was": _hour(row.get("was")),
				"state": row["state"],
				"why": _text(row.get("why"), 300),
			}
		)
	return dates


def _changes(value) -> dict | None:
	"""The dates the cashier changed by hand, `{"<index>": "YYYY-MM-DD HH:MM"}`: only well-formed ones, at most one per date of the series."""
	if isinstance(value, str):
		try:
			value = json.loads(value) if value.strip() else None
		except ValueError:
			value = None
	if not isinstance(value, dict):
		return None
	changes = {}
	for index, moment in list(value.items())[:MOST_REPEATS]:
		text = _text(moment, 16)
		if (
			cint(index) in range(1, MOST_REPEATS + 1)
			and text
			and re.match(r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$", text)
		):
			changes[str(cint(index))] = text
	return changes or None


@frappe.whitelist(methods=["POST"])
def repeat_appointment(
	booking: str,
	pos_profile: str,
	every_weeks,
	count=None,
	until: str | None = None,
	changes=None,
	confirm=0,
	date: str | None = None,
) -> dict:
	"""Repeat an appointment every so many weeks: a preview of the dates, each checked one by one (`confirm` 0), then their booking (`confirm` 1).

	The preview answers `{"mode": "preview", "every_weeks", "max", "dates"}`; the booking `{"mode": "booked", "series", "booked", "skipped"}`. The same person, the same
	service and the same customer: the reservation books ordinary appointments, each paid on its day. Which dates are free is the reservation's word, asked again at the
	moment of the booking.
	"""
	booking = _gate(pos_profile, booking, date)
	weeks = cint(every_weeks)
	if not 1 <= weeks <= MOST_WEEKS:
		frappe.throw(_("Repeat every 1 to {0} weeks.").format(MOST_WEEKS))
	times = cint(count) if count not in (None, "") else None
	if times is not None and not 1 <= times <= MOST_REPEATS:
		frappe.throw(_("Repeat 1 to {0} times.").format(MOST_REPEATS))
	last = str(getdate(until)) if until else None
	if times is None and last is None:
		frappe.throw(_("Say how many times, or until when."))
	answer = _answer_or_say_why(
		pos_profile,
		REPEAT_HOOK,
		pos_profile,
		booking,
		weeks,
		times,
		last,
		_changes(changes),
		1 if cint(confirm) else 0,
	)
	if not isinstance(answer, dict):
		frappe.throw(_("This till does not repeat appointments."))
	if cint(confirm):
		return {
			"mode": "booked",
			"series": _text(answer.get("series")),
			"booked": [
				{
					"index": cint(row.get("index")),
					"booking": _text(row.get("booking")),
					"starts_at": _moment(row.get("starts_at")),
					"state": _text(row.get("state"), 20),
				}
				for row in (answer.get("booked") or [])[:MOST_REPEATS]
				if isinstance(row, dict) and _text(row.get("booking"))
			],
			"skipped": [
				{
					"index": cint(row.get("index")),
					"date": _text(row.get("date"), 10),
					"why": _text(row.get("why"), 300),
				}
				for row in (answer.get("skipped") or [])[:MOST_REPEATS]
				if isinstance(row, dict)
			],
		}
	return {
		"mode": "preview",
		"every_weeks": cint(answer.get("every_weeks")) or weeks,
		"max": min(cint(answer.get("max")) or MOST_REPEATS, MOST_REPEATS),
		"dates": _repeat_dates(answer.get("dates")),
	}


# //// Neoffice — the door holds what the screen hides (NeoSalon, voie 4, 19.11.2026): the sheet shows no time button on a paid, finished or absent
# //// appointment, and a cashier (or anything holding her session) can still call the gesture without the button: played on osiris, the start of an absent
# //// customer's appointment answered 200 and wrote a time in progress. The money lane's list of the day says what may be done with each appointment
# //// (`can.clock`, from where it stands): a start the sheet would not offer is refused, and so is taking one back (neoffice-maintenance#3995). Pausing and
# //// finishing stay possible, to stop a clock that runs.
def _refuse_a_clock_the_sheet_hides(pos_profile: str, booking: str, date) -> None:
	listing = _first_answer(LIST_HOOK, pos_profile, str(getdate(date or nowdate())), None)
	for row in (listing if isinstance(listing, list) else [])[:MOST_APPOINTMENTS]:
		listed = _listed(row)
		if not listed or booking not in [listed["booking"], *(step["booking"] for step in listed["steps"])]:
			continue
		may_not = listed["can"] is not None and not listed["can"]["clock"]
		if may_not or listed["state"] in ("paid", "absent", "finished"):
			frappe.throw(_("Not permitted"), frappe.PermissionError)
		return


@frappe.whitelist(methods=["POST"])
def clock_appointment(
	booking: str,
	pos_profile: str,
	action: str,
	sales_person: str | None = None,
	date: str | None = None,
	started_at: str | None = None,
) -> dict:
	"""Start, pause or finish the time of an appointment (a person has one running at a time: starting another puts hers in pause by itself), or take back
	a start pressed by mistake (`undo_start`, neoffice-maintenance#3995): the appointment stands as it did before, and the one it put in pause runs again.
	`started_at` names the start to take back, as the clock said it (`last_start`): pressed twice, it does not take back the good one before it.
	The till never sends an hour: the server reads its clock. `sales_person` only when the person timed is not the appointment's own one
	(the front desk that starts it for a colleague). Answers the state of the clock afterwards.
	`booking` is the booking of the step to time: an appointment done in several times has a clock per step (voie 4, 19.11.2026)."""
	_gate(pos_profile)
	person = _a_person(sales_person)
	booking = _gate(pos_profile, booking, date, person)
	if action not in CLOCK_ACTIONS:
		frappe.throw(_("This action is not known."))
	if action in ("start", "undo_start"):
		_refuse_a_clock_the_sheet_hides(pos_profile, booking, date)
	meant = {"started_at": _moment(started_at)} if action == "undo_start" else {}
	answer = _answer_or_say_why(
		pos_profile, TIME_ACTION_HOOK, booking, action, pos_profile, _employee_of(person), **meant
	)
	if not isinstance(answer, dict):
		frappe.throw(_("This till does not take appointments."))
	return {"booking": booking, "clock": _clock(answer)}


def _service(row) -> dict | None:
	if not isinstance(row, dict) or not _text(row.get("item_code")):
		return None
	groups = []
	for group in (row.get("options") or [])[:MOST_GROUPS]:
		if not isinstance(group, dict) or not _text(group.get("group")):
			continue
		# `item` is the article that sells the choice: it is what the reservation applies to the booking when the till sends the choice back
		choices = [
			{
				"item": _text(choice.get("item")),
				"label": _text(choice.get("label")),
				"price_delta": _number(choice.get("price_delta")),
				# //// Neoffice — what the service lasts with this choice, 0 where the choice does not change it: the length of the hair makes a
				# colour one hour or four, and the cashier says so before a time is taken (23.12.2026)
				"duration_minutes": cint(choice.get("duration_minutes")),
				# //// Neoffice — a variant of the service (long hair) has its whole price, and the people who ask a price of their own for it;
				# None where the choice only adds to the service: the window said everybody's price for a senior (25.12.2026)
				"price": _amount_or_none(choice.get("price")),
				"people": _who_gives(choice),
			}
			for choice in (group.get("choices") or [])[:MOST_CHOICES]
			if isinstance(choice, dict) and _text(choice.get("label"))
		]
		groups.append(
			{
				"group": _text(group.get("group")),
				"required": bool(cint(group.get("required"))),
				"choices": choices,
			}
		)
	return {
		"item_code": _text(row.get("item_code")),
		"label": _text(row.get("label")) or _text(row.get("item_code")),
		"price": _number(row.get("price")),
		"duration_minutes": cint(row.get("duration_minutes")),
		# //// Neoffice — the family the site sells it under, in the site's order: the window lists the services by family (23.12.2026)
		"category": _text(row.get("category")) or "",
		"category_rank": cint(row.get("category_rank")),
		"options": groups,
		"people": _who_gives(row),
	}


def _who_gives(row: dict) -> list:
	"""Who gives a service, or this variant of it: how long she takes, and what it costs with her (`price` None: what it costs with anybody)."""
	return [
		{
			"sales_person": _text(p.get("sales_person")),
			"duration_minutes": cint(p.get("duration_minutes")),
			# //// Neoffice — a senior asks a price of her own (25.12.2026)
			"price": _amount_or_none(p.get("price")),
		}
		for p in (row.get("people") or [])[:MOST_PEOPLE]
		if isinstance(p, dict) and _text(p.get("sales_person"))
	]


def _free_of_the_day(team) -> dict:
	"""How much time the team still has on a day: `{working, worked_minutes, free_minutes}`, what each person works (her periods) less what is
	booked for her, never below nothing. A person with no period does not work that day."""
	working = worked = free = 0
	for row in (team or [])[:MOST_PEOPLE]:
		if not isinstance(row, dict):
			continue
		minutes = 0
		for start, end in _periods(row.get("periods")):
			begin, finish = (int(start[:2]) * 60 + int(start[3:5])), (int(end[:2]) * 60 + int(end[3:5]))
			minutes += max(finish - begin, 0)
		if minutes <= 0:
			continue
		working += 1
		worked += minutes
		free += max(minutes - min(cint(row.get("booked_minutes")), minutes), 0)
	return {"working": working, "worked_minutes": worked, "free_minutes": free}


# //// Neoffice — the band of the week reads the site's CALENDAR for the days the site says are closed, the one the banner of the day reads: a closed day has no free hour, whatever the
# //// team's hours of that day say (the tester read « 8 h libres » on a closed Monday under a banner that said « Fermé ce jour-là », voie 4, 19.11.2026, neoffice-maintenance#3161).
def _closed_days_of(pos_profile: str, first, last) -> dict:
	"""The days of the period the site's calendar says are closed, `{day: {"reason", "label"}}`; empty where the site has no calendar or says nothing."""
	if not _declared(CALENDAR_HOOK):
		return {}
	answer = _first_answer(CALENDAR_HOOK, pos_profile, str(first), str(last))
	if not isinstance(answer, dict):
		return {}
	rows = (answer.get("days") or [])[:MOST_CALENDAR_DAYS]
	shut = (_calendar_day(row) for row in rows)
	return {
		d["day"]: {"reason": d["reason"], "label": d["label"]} for d in shut if d and d["state"] == "closed"
	}


@frappe.whitelist()
def get_week(pos_profile: str, date: str | None = None) -> dict:
	"""The week of the day at a glance, Monday to Sunday (NeoSalon B', 16.11.2026: « vous avez de la place jeudi ? » answered in a second):
	`{"available", "days": [{"date", "working", "worked_minutes", "free_minutes"}]}`, each day's free time the team's (`_free_of_the_day`),
	read through the reservation's team of the day, the hours as the reservation reads them. A day the site's calendar says is closed has no free time:
	`closed: True`, with its `reason` and `label` (the banner of the agenda says the same). Not available where the agenda is not."""
	from pos_next.api.cash_entry import require_till_access

	require_till_access(pos_profile)
	day = getdate(date or nowdate())
	if not appointments_enabled(pos_profile) or not site_has_appointments():
		return {"available": False, "days": []}
	monday = day - datetime.timedelta(days=day.weekday())
	# //// Neoffice — the days the site says are closed (see _closed_days_of above)
	closed = _closed_days_of(pos_profile, monday, monday + datetime.timedelta(days=6))
	days = []
	for offset in range(7):
		one = monday + datetime.timedelta(days=offset)
		if str(one) in closed:
			days.append(
				{
					"date": str(one),
					"working": 0,
					"worked_minutes": 0,
					"free_minutes": 0,
					"closed": True,
					**closed[str(one)],
				}
			)
			continue
		team = _first_answer(TEAM_HOOK, pos_profile, str(one))
		days.append({"date": str(one), **_free_of_the_day(team if isinstance(team, list) else [])})
	return {"available": True, "days": days}


# //// Neoffice — the calendar of the business at the till (NeoSalon, voie 4, 19.11.2026): what each day is for it (open, closed and why, other hours) and who is away, so that
# //// the window that moves an appointment shows the days where it cannot go before the cashier tries one. The reservation says it; the till cleans it and cuts it.
ABSENCE_KINDS = ("leave", "holiday")


def _calendar_day(row) -> dict | None:
	"""One day of the calendar as the till shows it: `{day, state, reason, label, periods}`; None for a row that is not a day or says no known state."""
	if not isinstance(row, dict) or row.get("state") not in SALON_STATES or not _day(row.get("day")):
		return None
	reason = row.get("reason") if row.get("reason") in SALON_REASONS else None
	return {
		"day": _day(row.get("day")),
		"state": row["state"],
		"reason": reason,
		"label": _note_of_the_day(reason, row.get("label")),
		"periods": _periods(row.get("periods")),
	}


def _absence(row) -> dict | None:
	"""A run of days a person is away: `{sales_person, sales_person_name, from, to, kind}`; None for a row without a person or without its days.

	Never why: a leave type is the HR's, not the till's (the tester read another company's leave reasons at a till, 19.11.2026). Whatever
	the site sends under `reason` stops here, so a lane that forgets to withhold it does not reach a cashier's screen; the screen only says who is away."""
	if not isinstance(row, dict) or not _day(row.get("from")) or not _day(row.get("to")):
		return None
	person = _text(row.get("sales_person"))
	if not person:
		return None
	return {
		"sales_person": person,
		"sales_person_name": _text(row.get("sales_person_name")) or person,
		"from": _day(row.get("from")),
		"to": _day(row.get("to")),
		"kind": row.get("kind") if row.get("kind") in ABSENCE_KINDS else "leave",
	}


@frappe.whitelist()
def get_calendar(pos_profile: str, start: str | None = None, end: str | None = None) -> dict:
	"""What each day from `start` to `end` is for the business, and who is away: `{"available", "days": [{day, state, reason, label, periods}], "absences": [...]}`.

	Fourteen days from `start` (today) when no end is given, never more than two months. Not available where the site has no calendar."""
	from pos_next.api.cash_entry import require_till_access

	require_till_access(pos_profile)
	if not appointments_enabled(pos_profile) or not _declared(CALENDAR_HOOK):
		return {"available": False, "days": [], "absences": []}
	first = getdate(start or nowdate())
	last = getdate(end) if end else first + datetime.timedelta(days=13)
	if last < first:
		frappe.throw(_("The end of the period is before its start."))
	last = min(last, first + datetime.timedelta(days=MOST_CALENDAR_DAYS - 1))
	answer = _first_answer(CALENDAR_HOOK, pos_profile, str(first), str(last))
	if not isinstance(answer, dict):
		return {"available": False, "days": [], "absences": []}
	days = [d for d in (_calendar_day(row) for row in (answer.get("days") or [])[:MOST_CALENDAR_DAYS]) if d]
	absences = [a for a in (_absence(row) for row in (answer.get("absences") or [])[:MOST_ABSENCES]) if a]
	return {"available": True, "days": days, "absences": absences}


@frappe.whitelist()
def get_services(pos_profile: str) -> list[dict]:
	"""What can be booked at this till: the services, their options and who does them."""
	_gate(pos_profile)
	answer = _first_answer(SERVICES_HOOK, pos_profile)
	if answer is None:
		return []
	if not isinstance(answer, list):
		frappe.throw(_("The services could not be read."))
	return [s for s in (_service(r) for r in answer[:MOST_SERVICES]) if s]


def _what_she_pays(value) -> dict | None:
	"""`{"total", "why"}` of the site for a customer with a discount of her own (her discount, or a stronger offer of the house); None for everybody else."""
	if not isinstance(value, dict):
		return None
	return {"total": flt(value.get("total")), "why": _text(value.get("why")) or ""}


@frappe.whitelist()
def get_slots(
	pos_profile: str, date: str, items, sales_person: str | None = None, customer: str | None = None
) -> list[dict]:
	"""The free slots of the day for a chain of services, with the person of its first step (none named: whoever the reservation puts there).
	`customer`, once she is chosen: what she takes on top at every appointment is counted, and said (`more_minutes`), and what she pays for it
	when she has a discount of her own (`costs`)."""
	_gate(pos_profile)
	answer = _answer_or_say_why(
		pos_profile,
		SLOTS_HOOK,
		pos_profile,
		str(getdate(date)),
		_chain(items),
		_a_person(sales_person),
		customer=_text(customer),
	)
	if answer is None:
		return []
	if not isinstance(answer, list):
		frappe.throw(_("The free slots could not be read."))
	slots = []
	for row in answer[:MOST_SLOTS]:
		if isinstance(row, dict) and _moment(row.get("starts_at")):
			slots.append(
				{
					"starts_at": _moment(row.get("starts_at")),
					"ends_at": _moment(row.get("ends_at")),
					"sales_person": _text(row.get("sales_person")),
					"sales_person_name": _text(row.get("sales_person_name")),
					"more_minutes": max(cint(row.get("more_minutes")), 0),
					"costs": _what_she_pays(row.get("costs")),
					**_fit(row),
				}
			)
	return slots


@frappe.whitelist(methods=["POST"])
def book_appointment(
	pos_profile: str,
	customer: str | None = None,
	items=None,
	starts_at: str | None = None,
	sales_person: str | None = None,
	notify=1,
	person=None,
) -> dict:
	"""Book a new appointment for a customer: the services in their order, the hour of the first one, and a person or none (the reservation
	places each step). The customer pays at the till: nothing is paid here. Answers the booking made, as `{"booking"}` at least.
	Without a customer, `person`, `{"name", "phone"}`, is somebody on the phone who is no customer yet: the reservation notes them."""
	_gate(pos_profile)
	# //// Neoffice — somebody on the phone, a name and a number, without a customer file (29.12.2026)
	person = None if customer else _somebody(person, ("name", "phone"))
	if not person and not (isinstance(customer, str) and frappe.db.exists("Customer", customer)):
		frappe.throw(_("This customer is not known."))
	answer = _answer_or_say_why(
		pos_profile,
		BOOK_HOOK,
		pos_profile,
		customer,
		_chain(items),
		_the_moment(starts_at, _("The time of the appointment")),
		_a_person(sales_person),
		bool(cint(notify)),
		**({"person": person} if person else {}),
	)
	if not isinstance(answer, dict) or not _text(answer.get("booking")):
		frappe.throw(_("This appointment could not be read."))
	return {"booking": _text(answer.get("booking")), "starts_at": _moment(answer.get("starts_at"))}


# //// Neoffice — added (no upstream equivalent; 29.12.2026: « at the hairdresser's they make no invoice, they make a receipt: how do we offer to create the customer at the till
# //// if the customer does not exist? »). An appointment taken on the phone by a name and a number has no customer. The till asks who they are before it collects; the
# //// reservation makes the customer or takes the one the house has, and gives them the appointment and the draft that waits.
def _somebody(value, fields) -> dict | None:
	"""What a window typed of a person, only the `fields` asked and as texts; None when nothing was."""
	value = frappe.parse_json(value) if isinstance(value, str) and value.strip() else value
	if not isinstance(value, dict):
		return None
	typed = {field: (_text(value.get(field)) or "").strip() for field in fields}
	return typed if any(typed.values()) else None


@frappe.whitelist(methods=["POST"])
def set_appointment_customer(
	booking: str, pos_profile: str, customer: str | None = None, person=None, date: str | None = None
) -> dict:
	"""Whose appointment this is, said when they come: `customer`, one the house has, or `person`, `{"first_name", "last_name", "mobile_no",
	"email_id", "confirmed", "no_email", "email_kept"}`, for whom one is made. Answers `{"customer", "customer_name", "mobile_no", "email_id",
	"told"}`; or a question, and nothing is made: `{"duplicates": [{"name", "customer_name", "mobile_no"}]}` while that number is somebody's
	already and the cashier has not said it is another person, `{"address": {...}}` while the site wants an e-mail address (`_question`)."""
	booking = _gate(pos_profile, booking, date)
	typed = _somebody(person, ("first_name", "last_name", "mobile_no", "email_id"))
	if not customer and not typed:
		frappe.throw(_("This customer is not known."))
	if typed:
		said = frappe.parse_json(person)
		typed.update({key: cint(said.get(key)) for key in ("confirmed", "no_email", "email_kept")})
	answer = _answer_or_say_why(
		pos_profile, CUSTOMER_HOOK, booking, pos_profile, _text(customer), None if customer else typed
	)
	if not isinstance(answer, dict):
		frappe.throw(_("This till does not take appointments."))
	fields = ("name", "customer_name", "mobile_no")
	if answer.get("duplicates"):
		rows = [row for row in answer["duplicates"][:MOST_GROUPS] if isinstance(row, dict)]
		return {"duplicates": [{key: _text(row.get(key)) for key in fields} for row in rows]}
	if question := _question(answer.get("address")):
		return {"address": question}
	fields = ("customer", "customer_name", "mobile_no", "email_id")
	return {
		**{key: _text(answer.get(key)) for key in fields},
		"told": _text(answer.get("told"), LETTERS_OF_A_SENTENCE),
	}


def _question(said) -> dict | None:
	"""What the site asks before it makes a customer whose e-mail address is missing or reaches nobody, in its own words: `title`, `lines`,
	`[{"text", "strong"}]`, the `suggestion` of an address, and the label of each answer it takes, "" for one it does not: `back` (to the
	field), `none` (they have no address), `use` (the suggestion), `keep` (what was typed). None when it asks nothing."""
	if not isinstance(said, dict) or not said.get("title"):
		return None
	lines = [line for line in (said.get("lines") or [])[:MOST_GROUPS] if isinstance(line, dict)]
	return {
		**{key: _text(said.get(key)) or "" for key in ("title", "suggestion", "back", "none", "use", "keep")},
		# whole sentences to read, never cut: at the 140 characters of a name, the two that explain lost their end (seen on the screen on 29.12.2026)
		"lines": [
			{"text": _text(line.get("text"), LETTERS_OF_A_SENTENCE) or "", "strong": bool(line.get("strong"))}
			for line in lines
		],
	}

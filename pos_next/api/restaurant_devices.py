# //// Neoffice — added file (no upstream equivalent). Opening a tablet as the kitchen's or the runner's screen by a
# //// QR code, with no password typed (NeoResto lot 1, task 16). The till asks for a one-time token, shows it as a QR
# //// code, lists the restaurant's tablets, disconnects one, and retires its unused tokens when its dialog closes; the
# //// tablet redeems the token and is signed in with its own device account. The rules are pos_next.restaurant.devices'.
# //// Since 28.12.2026 a code is made for a waiter too: his phone or his tablet scans it and he is signed in as himself (staff_codes).
"""The endpoints of the restaurant's tablets: make a pairing token, redeem it, list the tablets, disconnect one, retire
the tokens nobody used; and the same for its waiters, each with his own account (pos_next.restaurant.staff_codes).

Making a token, listing the tablets, disconnecting one and retiring tokens are the restaurant's set-up: they need the
right to set the restaurant up (pos_next.restaurant.permissions, `manage_settings`: write on the Restaurant, checked on
the restaurant named, where per-restaurant user permissions apply). A visitor, a portal account, a device account and a
cashier are refused. Redeeming a token is a visitor's: the tablet has no session yet; the token is all it brings.
Asking where a tablet's own screen is (`my_screen`) is the tablet's: its session is the whole right, and nobody else has it.
"""

import frappe
from frappe import _
from frappe.utils import add_to_date, get_datetime, get_fullname, get_url, now_datetime

from pos_next.restaurant import devices, permissions, scope, staff_codes
from pos_next.restaurant.mode import require_neoresto


def _restaurant_to_set_up(restaurant=None) -> str:
	"""The restaurant whose tablets are set up: the one named, else the till's. Refuses whoever may not set it up."""
	permissions.require_right("manage_settings")
	restaurant = restaurant or scope.current_restaurant()
	if not restaurant or not isinstance(restaurant, str) or not frappe.db.exists("Restaurant", restaurant):
		frappe.throw(_("This till belongs to no restaurant."))
	permissions.require("Restaurant", "write", restaurant)
	return restaurant


@frappe.whitelist(methods=["POST"])
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def create_pairing_code(screen, station: str | None = None, restaurant=None):
	"""A one-time token that opens a tablet as the kitchen's screen (of every station, or of one) or the runner's.

	Returns the address the till shows as a QR code (the token is in its fragment, which a browser never sends to the
	server) and how many seconds it stays valid. Only the token's hash is kept. The tokens its maker made earlier for
	the same screen, and nobody used, stop opening anything: the till shows one at a time. `last_opening` is when that
	screen was last paired: the till waits for a later one.
	"""
	# Who may set the restaurant up first: anyone else is refused whether the site runs NeoResto or not
	restaurant = _restaurant_to_set_up(restaurant)
	require_neoresto()
	if screen not in devices.SCREENS:
		frappe.throw(_("A tablet opens the kitchen screen or the runner screen."))
	# //// Neoffice — a runner screen can be one place's too: the pass of the kitchen, the bar (21.12.2026)
	if station and (
		not isinstance(station, str)
		or not frappe.db.exists("Preparation Station", {"name": station, "is_active": 1})
		or scope.restaurant_of_record("Preparation Station", station) != restaurant
	):
		frappe.throw(_("This station is not a station of the restaurant."))
	made = _make_a_token(
		restaurant, screen, station=station or None, device_name=devices.device_label(screen, station)
	)
	# //// Neoffice — said with the code: the list a till holds may be from before the last tablet opened (02.01.2027)
	tablet = devices.find_device(devices.device_key(restaurant, screen, station or None))
	return {
		**made,
		"screen": screen,
		"station": station or None,
		"last_opening": tablet and tablet.paired_at,
	}


def _make_a_token(restaurant: str, screen: str, station: str | None = None, **what_it_opens) -> dict:
	"""A new token of the caller for a screen or a person of the restaurant, in the place of the one he made before for the same and nobody
	used: its address, how long it lives, and the name it is withdrawn by. The token is in the address alone; its hash is what the site keeps."""
	devices.retire_tokens(frappe.session.user, restaurant, screen, station, what_it_opens.get("staff_user"))
	token = devices.new_token()
	pairing = frappe.get_doc(
		{
			"doctype": devices.PAIRING,
			"token_hash": devices.token_hash(token),
			"restaurant": restaurant,
			"screen": screen,
			"station": station,
			"expires_at": add_to_date(now_datetime(), seconds=devices.TOKEN_LIFETIME),
			**what_it_opens,
		}
	).insert(ignore_permissions=True)
	devices.forget_old_tokens()
	return {
		"url": f"{get_url('/pos/pair')}#{token}",
		"expires_in": devices.TOKEN_LIFETIME,
		"restaurant": restaurant,
		"code": pairing.name,
	}


# //// Neoffice — a code for a person (28.12.2026): the waiter's phone or tablet scans it and he is signed in as himself, with no password
@frappe.whitelist(methods=["POST"])
def create_staff_code(user: str, restaurant=None):
	"""A one-time token that signs a waiter of the restaurant in on the phone or the tablet that scans it.

	The token and its life are a tablet's; whom it may be made for is staff_codes.why_not's, asked again when it is scanned. The code this
	maker made before for the same person stops opening anything. One made for somebody else goes on: the phones of a team are opened one
	after the other, sometimes from two tills signed in with one account, and each window withdraws its own when it closes.
	`last_opening` is when a code last signed the person in here: the till waits for a later one.
	"""
	restaurant = _restaurant_to_set_up(restaurant)
	require_neoresto()
	if not isinstance(user, str) or not user:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	reason = staff_codes.why_not(user, frappe.session.user, restaurant)
	if reason:
		staff_codes.refuse(reason, user, frappe.session.user)
	made = _make_a_token(restaurant, staff_codes.TILL, staff_user=user)
	return {**made, "user": user, "last_opening": staff_codes.codes_used(restaurant).get(user)}


@frappe.whitelist(allow_guest=True, methods=["POST"])
def redeem_pairing_code(token=None):
	"""Open what a token was made for: sign this browser in with the tablet's own account, or with the account of the waiter it names, and
	say where its screen, or the till, is.

	The token is hashed and dropped at once (it is named `token`, which Frappe's error snapshots redact, and is held
	nowhere after). It is spent here, once: its row is read with a lock, so that two tablets scanning the same token
	cannot both pass, and marked used before anything else. An unknown (or missing), used or expired token is refused,
	saying which, and the refusal is counted against the address: one that was refused too often is held back, good token
	or not. A sign-in another app refuses once the session is made is undone, token included, so that the till and the
	tablet agree that nothing opened.
	"""
	# Hashed and dropped before anything else runs: no frame of this request holds the token after this line
	hashed = devices.token_hash(token) if devices.well_formed(token) else None
	del token
	devices.hold_back_a_guessing_address()
	require_neoresto()
	if not hashed:
		devices.refuse_token()
	found = frappe.db.sql(
		"""select name, restaurant, screen, station, device_name, expires_at, used_at, owner
		from `tabRestaurant Device Pairing` where token_hash = %s for update""",
		hashed,
		as_dict=True,
	)
	if not found:
		devices.refuse_token()
	if found[0].used_at:
		devices.refuse_token("used")
	if get_datetime(found[0].expires_at) <= now_datetime():
		devices.refuse_token("expired")
	pairing = found[0]
	frappe.db.set_value(devices.PAIRING, pairing.name, "used_at", now_datetime(), update_modified=False)
	# //// Neoffice — made for a person: nobody's tablet is paired (28.12.2026)
	if pairing.screen == staff_codes.TILL:
		pairing.staff_user = frappe.db.get_value(devices.PAIRING, pairing.name, "staff_user")
		return staff_codes.open_the_till(pairing)
	device, before = devices.pair(pairing)
	frappe.db.set_value(devices.PAIRING, pairing.name, "device", device.name, update_modified=False)
	try:
		devices.sign_in(device, pairing.owner)
	except Exception:
		devices.undo_pairing(pairing, device, before)
		raise
	devices.log_pairing(device, pairing.owner)
	# //// Neoffice — the tablet says what it is now, before its screen opens (28.12.2026)
	return {
		"redirect": devices.screen_path(device),
		"screen": device.screen,
		"station_name": devices.station_name(device.station),
		"station_type": device.station
		and frappe.db.get_value("Preparation Station", device.station, "station_type"),
	}


@frappe.whitelist(methods=["GET"])
def my_screen():
	"""Where the tablet signed in right now has its screen: the address its pairing answered, asked again.

	The app installed on a tablet starts at the till's address, whatever screen the tablet was paired for: it asks here,
	and goes to the screen it is told. Answered to a tablet's session only (pos_next.restaurant.devices.own_screen_path
	holds the gate); every other caller gets the refusal any endpoint of the tablets gives. A read: a GET.
	"""
	return {"redirect": devices.own_screen_path()}


@frappe.whitelist()
def get_devices(restaurant=None):
	"""The tablets of the restaurant (the till's unless one is named): name, screen, station, who paired it, when it
	was last seen, on how many tablets it is open now, and whether it is disconnected."""
	restaurant = _restaurant_to_set_up(restaurant)
	rows = frappe.get_all(
		devices.DEVICE,
		filters={"restaurant": restaurant},
		fields=[
			"name",
			"device_name",
			"screen",
			"station",
			"user",
			"paired_by",
			"paired_at",
			"last_seen",
			"disconnected",
		],
		order_by="screen asc, device_name asc",
	)
	stations = scope.labels_of("Preparation Station", "station_name", {row.station for row in rows})
	types = scope.labels_of("Preparation Station", "station_type", {row.station for row in rows})
	sessions = devices.open_sessions([row.user for row in rows if row.user])
	for row in rows:
		row["station_name"] = stations.get(row.station) or row.station or ""
		row["station_type"] = types.get(row.station)
		row["paired_by_name"] = get_fullname(row.paired_by) if row.paired_by else ""
		row["disconnected"] = bool(row.disconnected)
		row["sessions"] = int(sessions.get(row.pop("user"), 0))
	return rows


@frappe.whitelist(methods=["POST"])
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def disconnect_device(device: str | None):
	"""End every session of a tablet, drop its OAuth tokens and refuse it until it scans a new token (its account can be
	paired again)."""
	permissions.require_right("manage_settings")
	if not isinstance(device, str) or not device:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	row = frappe.db.get_value(devices.DEVICE, device, ["name", "restaurant", "user"], as_dict=True)
	if not row:
		frappe.throw(_("This tablet no longer exists."), frappe.DoesNotExistError)
	permissions.require("Restaurant", "write", row.restaurant)
	ended = devices.disconnect(row.name, row.user, _("Disconnected by {0}").format(get_fullname()))
	return {"ended_sessions": ended}


@frappe.whitelist(methods=["POST"])
def retire_pairing_codes(restaurant=None, codes: list | str | None = None):
	"""The tokens the caller made for the restaurant and nobody used stop opening anything: those the till's window made, by the names it
	was given with them, now that it closes; or all of them when it names none."""
	restaurant = _restaurant_to_set_up(restaurant)
	if codes is not None:
		try:
			codes = frappe.parse_json(codes)
		except ValueError:
			codes = None
		if not isinstance(codes, list) or not all(isinstance(name, str) for name in codes):
			frappe.throw(_("Not permitted"))
	devices.retire_tokens(frappe.session.user, restaurant, names=codes)
	return {"retired": True}


# //// Neoffice — the waiters beside the tablets, in the same window of the till (28.12.2026)
@frappe.whitelist()
def get_staff(restaurant=None):
	"""The people of the restaurant's tills: whether a code may be made for each, and on how many devices a waiter is signed in."""
	restaurant = _restaurant_to_set_up(restaurant)
	require_neoresto()
	return staff_codes.staff_of(restaurant, frappe.session.user)


@frappe.whitelist(methods=["POST"])
def disconnect_staff(user: str, restaurant=None):
	"""Sign a waiter out of every device he is signed in on (a phone that is lost). He comes back with a new code or his password.

	Every device is every one: the computer he works at in the office too. So the sessions of a manager are not ended from here, nor of
	somebody who has more rights than the caller, nor of anybody who is not on the list of the restaurant's tills.
	"""
	restaurant = _restaurant_to_set_up(restaurant)
	if not isinstance(user, str) or not user:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	reason = staff_codes.why_not(user, frappe.session.user, restaurant)
	if reason in staff_codes.NONE_OF_THEIR_BUSINESS:
		staff_codes.refuse(reason, user, frappe.session.user)
	return {"ended_sessions": staff_codes.sign_out_everywhere(user, frappe.session.user)}

# //// Neoffice — added file (no upstream equivalent).
"""A waiter opens the till on a phone or a tablet by scanning a code shown at the till, with no password (28.12.2026).

The code is the tablets' one-time token (test_restaurant_devices), made for a person instead of a screen: valid five minutes, spent once,
kept as its hash. What is new is WHO it may be made for. The person is a waiter of the restaurant: on the list of one of its tills in use,
holding the cashier's role, never somebody who manages the restaurant or the till, never an account that also asks for a second code, and
never one that opens more than the account of whoever makes the code. All of it is asked when the code is made and again when it is
scanned. The session it opens is the person's own, as after his password; a lost phone is signed out from the till.

Everything is played on real sessions, on two restaurants and tills of the test's own, and rolled back.
"""

import json
from unittest.mock import patch

import frappe
from frappe.auth import LoginManager
from frappe.utils import add_to_date, now_datetime

from pos_next.restaurant import devices, permissions
from pos_next.tests.test_keeping_staff_signed_in import kept_under, stamped_in_the_row
from pos_next.tests.test_restaurant_devices import (
	ADMIN,
	CASHIER_ROLE,
	CREATE,
	DEVICE,
	MANAGER,
	PAIRING,
	REDEEM,
	REDEEM_LIMIT,
	RETIRE,
	UNKNOWN,
	Tablets,
	as_user,
	call,
	sha256,
	token_of,
)
from pos_next.tests.test_till_writes_need_the_till import _user

API = "pos_next.api.restaurant_devices"
STAFF = f"{API}.get_staff"
CREATE_FOR = f"{API}.create_staff_code"
DISCONNECT_STAFF = f"{API}.disconnect_staff"
KEEP = "pos_next.api.session.keep_signed_in"
TILL_MANAGER = "code-till-manager@yopmail.com"
WAITER = "code-waiter@yopmail.com"
COLLEAGUE = "code-colleague@yopmail.com"
BAR_WAITER = "code-bar-waiter@yopmail.com"
OUTSIDER = "code-outsider@yopmail.com"
STORE = "code-store-cashier@yopmail.com"
NO_ROLE = "code-no-role@yopmail.com"
WEBSITE = "code-website@yopmail.com"
DISABLED = "code-disabled@yopmail.com"
# An account that waits on tables and also opens something its manager's account does not
BOOKKEEPER = "code-bookkeeper@yopmail.com"
# A role of the desk made for the test, held by the bookkeeper alone
LEDGERS = "_Test Ledgers"
# A role that opens only the person's own file, as the ERP gives it to every employee
OWN_FILE = "Employee"


class Waiters(Tablets):
	"""The two restaurants of the tablets' tests, each with a till and its people."""

	def setUp(self):
		super().setUp()
		# Frappe 16 writes the Activity Log of a sign-out with the request's address; a test outside a request has none
		if not getattr(frappe.local, "request_ip", None):
			frappe.local.request_ip = "127.0.0.1"
		for role, desk in ((LEDGERS, 1), (OWN_FILE, 1)):
			if not frappe.db.exists("Role", role):
				self.insert("Role", role_name=role, desk_access=desk)
		_user(TILL_MANAGER, [permissions.TILL_MANAGER_ROLE, CASHIER_ROLE], "System User")
		_user(WAITER, [CASHIER_ROLE], "System User")
		_user(COLLEAGUE, [CASHIER_ROLE, OWN_FILE], "System User")
		_user(BAR_WAITER, [CASHIER_ROLE], "System User")
		_user(OUTSIDER, [CASHIER_ROLE], "System User")
		_user(STORE, [CASHIER_ROLE], "System User")
		_user(NO_ROLE, [], "System User")
		_user(WEBSITE, [CASHIER_ROLE], "Website User")
		_user(DISABLED, [CASHIER_ROLE], "System User")
		_user(BOOKKEEPER, [CASHIER_ROLE, LEDGERS], "System User")
		frappe.db.set_value("User", DISABLED, "enabled", 0)
		self.till(
			"_Test Code Till Bistro",
			self.bistro,
			[MANAGER, TILL_MANAGER, WAITER, COLLEAGUE, NO_ROLE, WEBSITE, DISABLED, BOOKKEEPER],
			keep_signed_in_days=30,
		)
		# A second till of the same restaurant: the waiter is on both lists, and is one person
		self.till("_Test Code Till Terrace", self.bistro, [WAITER])
		self.till("_Test Code Till Bar", self.bar, [BAR_WAITER])
		self.till("_Test Code Till Store", None, [STORE])

	def till(self, name, restaurant, people, disabled=0, **settings):
		"""A till as the rules read it: its POS Profile, the people it lists, its settings."""
		frappe.db.delete("POS Settings", {"pos_profile": name})
		frappe.db.delete("POS Profile User", {"parent": name})
		frappe.db.delete("POS Profile", {"name": name})
		frappe.get_doc(
			{"doctype": "POS Profile", "name": name, "company": self.company, "disabled": disabled}
		).db_insert()
		for idx, user in enumerate(people, start=1):
			frappe.get_doc(
				{
					"doctype": "POS Profile User",
					"parent": name,
					"parenttype": "POS Profile",
					"parentfield": "applicable_for_users",
					"idx": idx,
					"user": user,
				}
			).db_insert()
		frappe.get_doc(
			{
				"doctype": "POS Settings",
				"name": name,
				"pos_profile": name,
				"enabled": 1,
				"enable_restaurant_mode": 1 if restaurant else 0,
				"restaurant": restaurant,
				**settings,
			}
		).db_insert()
		return name

	def code(self, user=WAITER, maker=MANAGER, restaurant=None):
		"""The token of a code made at the till by `maker` for `user`."""
		with as_user(maker):
			made = call(CREATE_FOR, user=user, restaurant=restaurant or self.bistro)
		return token_of(made["url"])

	def opened(self, token):
		"""The till a token opens, in a browser of its own: (what the redeem answered, who is signed in, the session's id)."""
		with self.browser():
			answer = self.redeem(token)
			return answer, frappe.session.user, frappe.session.sid

	def staff(self, user=MANAGER, restaurant=None):
		with as_user(user):
			return {row["user"]: row for row in call(STAFF, restaurant=restaurant or self.bistro)}


class TestMakingACodeForAWaiter(Waiters):
	def test_only_who_sets_up_the_restaurant_makes_one(self):
		for user in (WAITER, COLLEAGUE, "Guest"):
			with self.subTest(user=user):
				self.assert_refused(user, "create_staff_code", call, CREATE_FOR, WAITER, self.bistro)
				self.assert_refused(user, "get_staff", call, STAFF, restaurant=self.bistro)
				self.assert_refused(user, "disconnect_staff", call, DISCONNECT_STAFF, WAITER, self.bistro)
		self.assertFalse(frappe.db.exists(PAIRING, {"restaurant": self.bistro}))
		for maker in (MANAGER, TILL_MANAGER, ADMIN):
			with self.subTest(maker=maker):
				self.assertTrue(self.code(maker=maker))

	def test_a_code_is_random_kept_as_its_hash_and_valid_five_minutes(self):
		with as_user(MANAGER):
			made = call(CREATE_FOR, user=WAITER, restaurant=self.bistro)
		token = token_of(made["url"])
		# The very page of the tablets, the token in the fragment, which no request carries
		self.assertTrue(made["url"].endswith(f"/pos/pair#{token}"))
		self.assertEqual((made["expires_in"], made["user"]), (300, WAITER))
		row = frappe.get_doc(PAIRING, self.pairing_of(token))
		self.assertEqual((row.restaurant, row.staff_user, row.owner), (self.bistro, WAITER, MANAGER))
		self.assertIsNone(row.used_at)
		self.assert_no_token(token, json.dumps(row.as_dict(), default=str), "its row")
		self.assertNotEqual(token, self.code())

	def test_nobody_but_a_waiter_of_the_restaurant_gets_one(self):
		for user, why in (
			(MANAGER, "manages the restaurant"),
			(TILL_MANAGER, "manages the restaurant"),
			(NO_ROLE, "cannot open the till"),
			(WEBSITE, "cannot open the till"),
			(DISABLED, "switched off"),
			(OUTSIDER, "not on the list"),
			(BAR_WAITER, "not on the list"),
			(STORE, "not on the list"),
			("Administrator", "not on the list"),
			("Guest", "not on the list"),
			("nobody-of-this-name@yopmail.com", "not on the list"),
		):
			with self.subTest(user=user), as_user(MANAGER):
				with self.assertRaisesRegex(frappe.ValidationError, why):
					call(CREATE_FOR, user=user, restaurant=self.bistro)
		self.assertFalse(frappe.db.exists(PAIRING, {"restaurant": self.bistro}))

	def test_a_name_is_a_text(self):
		for user in (None, "", ["!=", ""], {"name": WAITER}):
			with self.subTest(user=user), as_user(MANAGER), self.assertRaises(Exception):
				call(CREATE_FOR, user=user, restaurant=self.bistro)
		self.assertFalse(frappe.db.exists(PAIRING, {"restaurant": self.bistro}))

	def test_a_code_never_opens_more_than_its_maker_has(self):
		with as_user(MANAGER), self.assertRaisesRegex(frappe.ValidationError, LEDGERS):
			call(CREATE_FOR, user=BOOKKEEPER, restaurant=self.bistro)
		# The maker holds that role as well: nothing more is opened
		self.insert("Has Role", parent=MANAGER, parenttype="User", parentfield="roles", role=LEDGERS)
		frappe.clear_cache(user=MANAGER)
		self.assertTrue(self.code(user=BOOKKEEPER))
		# Whoever may write the account can set its password already
		with patch.object(frappe, "has_permission", self.may_write_users(ADMIN)):
			self.assertTrue(self.code(user=BOOKKEEPER, maker=ADMIN))

	@staticmethod
	def may_write_users(user):
		"""frappe.has_permission, where `user` may write the accounts of the site (the customer's administrator)."""
		asked = frappe.has_permission

		def answer(doctype=None, ptype="read", *args, **kwargs):
			if doctype == "User" and ptype == "write":
				return (kwargs.get("user") or frappe.session.user) == user
			return asked(doctype, ptype, *args, **kwargs)

		return answer

	def test_the_role_of_ones_own_file_is_no_more(self):
		# `Employee` opens the person's own file; a waiter with one is still a waiter
		self.assertTrue(self.code(user=COLLEAGUE))

	def test_an_account_with_a_second_code_keeps_its_password(self):
		with patch("frappe.twofactor.should_run_2fa", lambda user: user == WAITER):
			with as_user(MANAGER), self.assertRaisesRegex(frappe.ValidationError, "second code"):
				call(CREATE_FOR, user=WAITER, restaurant=self.bistro)
			self.assertTrue(self.code(user=COLLEAGUE))

	def test_a_till_out_of_use_lists_nobody(self):
		self.till("_Test Code Till Old", self.bistro, [OUTSIDER], disabled=1)
		self.till("_Test Code Till Off", self.bistro, [OUTSIDER], enabled=0)
		self.till("_Test Code Till Shop", self.bistro, [OUTSIDER], enable_restaurant_mode=0)
		with as_user(MANAGER), self.assertRaisesRegex(frappe.ValidationError, "not on the list"):
			call(CREATE_FOR, user=OUTSIDER, restaurant=self.bistro)

	def test_a_new_code_retires_the_one_made_before_for_the_same_person(self):
		first = self.code()
		# The phones of a team are opened one after the other, sometimes from two tills signed in with one account: a code for one never
		# puts out the code another is scanning
		colleagues = self.code(user=COLLEAGUE)
		grill = self.token(station=self.grill)
		by_somebody_else = self.code(maker=ADMIN)
		second = self.code()
		with self.browser():
			self.assert_refused_token(first)
		for still_valid in (second, colleagues, by_somebody_else, grill):
			self.opened(still_valid)

	def test_closing_the_window_retires_the_codes_it_made_and_no_other(self):
		def made(maker, user):
			with as_user(maker):
				answer = call(CREATE_FOR, user=user, restaurant=self.bistro)
			return answer["code"], token_of(answer["url"])

		(here, token), (theirs, other_makers) = made(MANAGER, WAITER), made(ADMIN, COLLEAGUE)
		# The same account at another till, whose window stays open
		other_tills = self.token(station=self.grill)
		with as_user(MANAGER):
			# Naming a code somebody else made does nothing to it
			call(RETIRE, restaurant=self.bistro, codes=json.dumps([here, theirs]))
		with self.browser():
			self.assert_refused_token(token)
		for still_valid in (other_makers, other_tills):
			self.opened(still_valid)

	def test_a_window_that_names_no_code_retires_all_its_maker_made(self):
		token, grill = self.code(), self.token(station=self.grill)
		for nonsense in ({"name": ["!=", ""]}, [["!=", ""]], "x"):
			with self.subTest(codes=nonsense), as_user(MANAGER), self.assertRaises((frappe.ValidationError, TypeError)):
				call(RETIRE, restaurant=self.bistro, codes=nonsense)
		with as_user(MANAGER):
			call(RETIRE, restaurant=self.bistro, codes=[])
		self.assertGreater(frappe.db.get_value(PAIRING, self.pairing_of(token), "expires_at"), now_datetime())
		with as_user(MANAGER):
			call(RETIRE, restaurant=self.bistro)
		with self.browser():
			self.assert_refused_token(token)
			self.assert_refused_token(grill)

	def test_where_neoresto_is_off_nothing_is_made(self):
		token = self.code()
		with patch.dict(frappe.conf, {"neoresto_active": 0}):
			with as_user(MANAGER), self.assertRaises(frappe.ValidationError):
				call(CREATE_FOR, user=WAITER, restaurant=self.bistro)
			with self.browser(), self.assertRaises(frappe.ValidationError):
				self.redeem(token)


class TestTheTillACodeOpens(Waiters):
	def test_the_waiter_is_signed_in_as_himself_once(self):
		token = self.code()
		with self.browser():
			answer = self.redeem(token)
			self.assertEqual(frappe.session.user, WAITER)
			# The cookie of a normal sign-in; the session's id is in no answer
			self.assertEqual(frappe.local.cookie_manager.cookies["sid"]["value"], frappe.session.sid)
			for secret in ("sid", "user_id", "home_page", "redirect_to"):
				self.assertNotIn(secret, frappe.local.response)
			self.assertEqual(answer["redirect"], "/pos?mode=restaurant")
			self.assertEqual(answer["user"], WAITER)
			self.assert_no_token(frappe.session.sid, json.dumps(answer), "the answer")
		with self.browser():
			self.assert_refused_token(token)
		# He is nobody's tablet: no row and no account were made for him
		self.assertFalse(frappe.db.exists(DEVICE, {"user": WAITER}))
		self.assertFalse(frappe.db.exists(DEVICE, {"restaurant": self.bistro}))

	def test_his_till_keeps_him_signed_in_as_after_a_password(self):
		with self.browser():
			self.redeem(self.code())
			# A session minted in somebody's name for an audit is never kept: this one is the waiter's own
			self.assertFalse(frappe.local.session_obj.data.data.get("audit_user"))
			call(KEEP, "_Test Code Till Bistro")
			self.assertEqual(stamped_in_the_row(frappe.session.sid), 30 * 24 * 3600)

	def test_the_rules_are_asked_again_when_it_is_scanned(self):
		def taken_off_the_list():
			frappe.db.delete("POS Profile User", {"user": WAITER})

		def made_a_manager():
			self.insert(
				"Has Role", parent=WAITER, parenttype="User", parentfield="roles", role=permissions.MANAGER_ROLE
			)
			frappe.clear_cache(user=WAITER)

		def switched_off():
			frappe.db.set_value("User", WAITER, "enabled", 0)

		def its_maker_switched_off():
			frappe.db.set_value("User", MANAGER, "enabled", 0)

		for change in (taken_off_the_list, made_a_manager, switched_off, its_maker_switched_off):
			with self.subTest(change=change.__name__):
				token = self.code()
				frappe.db.savepoint("before_the_change")
				change()
				with self.browser():
					self.assert_refused_token(token)
				frappe.db.rollback(save_point="before_the_change")
				frappe.clear_cache(user=WAITER)

	def test_an_expired_or_unknown_code_is_refused_and_counted(self):
		token = self.code()
		frappe.db.set_value(PAIRING, self.pairing_of(token), "expires_at", add_to_date(now_datetime(), seconds=-1))
		with self.browser():
			self.assert_refused_token(token)
		address = "198.51.100.23"
		for _attempt in range(REDEEM_LIMIT):
			with self.browser(address=address):
				self.assert_refused_token(UNKNOWN)
		with self.browser(address=address), self.assertRaises(frappe.RateLimitExceededError):
			self.redeem(self.code())

	def test_the_session_the_browser_came_with_ends(self):
		# One phone, handed from one waiter to the other, then to the kitchen's own tablet that a waiter takes
		waiters, colleagues, kitchens, again = (
			self.code(),
			self.code(user=COLLEAGUE, maker=ADMIN),
			self.token(station=self.grill),
			self.code(user=COLLEAGUE, maker=TILL_MANAGER),
		)
		with self.browser():
			self.redeem(waiters)
			first = frappe.session.sid
			self.redeem(colleagues)
			self.assertEqual(frappe.session.user, COLLEAGUE)
			self.assertNotEqual(frappe.session.sid, first)
		self.assertEqual(self.sessions_of(WAITER), [])
		self.assertEqual(len(self.sessions_of(COLLEAGUE)), 1)
		self.assertFalse(frappe.cache.hget("session", kept_under(first)))
		with self.browser():
			self.redeem(kitchens)
			tablet = frappe.session.user
			self.redeem(again)
			self.assertEqual(frappe.session.user, COLLEAGUE)
		self.assertEqual(self.sessions_of(tablet), [])

	def test_the_hours_and_the_address_of_an_account_hold(self):
		token = self.code()
		frappe.db.set_value("User", WAITER, "restrict_ip", "192.0.2.1")
		with self.browser(address="198.51.100.40"):
			with self.assertRaises(frappe.AuthenticationError):
				self.redeem(token)
		self.assertEqual(self.sessions_of(WAITER), [])

	def test_a_sign_in_another_app_refuses_leaves_nothing_open(self):
		# An `on_session_creation` hook refuses the account once the session is made, which committed the spend
		token = self.code()
		original = LoginManager.run_trigger

		def refusing(manager, event="on_login"):
			if event == "on_session_creation":
				raise frappe.AuthenticationError("refused by another app")
			return original(manager, event)

		with self.browser(), patch.object(LoginManager, "run_trigger", refusing):
			with self.assertRaises(frappe.AuthenticationError):
				self.redeem(token)
			self.assertEqual(frappe.session.user, "Guest")
		self.assertEqual(self.sessions_of(WAITER), [])
		# The code is the till's again: once the refusal is lifted, it opens the till
		self.assertIsNone(self.pairing_of(token, "used_at"))
		self.assertEqual(self.opened(token)[1], WAITER)

	def test_the_journal_says_who_made_the_code(self):
		self.opened(self.code())
		row = frappe.get_all(
			"Activity Log",
			filters={"user": WAITER, "link_name": MANAGER},
			fields=["subject", "operation", "status"],
		)
		self.assertEqual(len(row), 1)
		self.assertEqual((row[0].operation, row[0].status), ("Login", "Success"))
		self.assertIn("code", row[0].subject)


class TestThePeopleOfARestaurant(Waiters):
	def test_the_till_lists_who_a_code_can_be_made_for(self):
		staff = self.staff()
		self.assertEqual({user for user, row in staff.items() if row["code"]}, {WAITER, COLLEAGUE})
		self.assertEqual({user: row["why"] for user, row in staff.items() if not row["code"]}, {
			MANAGER: "manager",
			TILL_MANAGER: "manager",
			NO_ROLE: "no_role",
			WEBSITE: "no_role",
			DISABLED: "disabled",
			BOOKKEEPER: "more_rights",
		})
		self.assertEqual(staff[WAITER]["full_name"], "code-waiter")
		self.assertEqual(set(self.staff(restaurant=self.bar, user=ADMIN)), {BAR_WAITER})

	def test_it_says_on_how_many_devices_a_waiter_is_signed_in(self):
		self.assertEqual(self.staff()[WAITER]["sessions"], 0)
		self.opened(self.code())
		old = self.a_session_of(WAITER)
		self.assertEqual(self.staff()[WAITER]["sessions"], 2)
		# One that is over is no device any more, though its row waits for the nightly sweep
		frappe.db.sql(
			"update `tabSessions` set lastupdate = %s where sid = %s", (add_to_date(now_datetime(), days=-60), old)
		)
		self.assertEqual(self.staff()[WAITER]["sessions"], 1)
		# What a manager has open is not the till's to say, nor what somebody with more rights than who looks has
		for user in (MANAGER, BOOKKEEPER):
			self.a_session_of(user)
			self.assertFalse(self.staff()[user]["sessions"], user)
			self.assertIsNone(self.staff()[user]["last_seen"], user)

	def test_the_till_learns_that_a_code_was_used(self):
		# The till waits for it: how many devices he is signed in on may stay the same (an account that opens one device at a time)
		self.assertIsNone(self.staff()[WAITER]["code_used_at"])
		token = self.code()
		self.assertIsNone(self.staff()[WAITER]["code_used_at"])
		self.opened(token)
		first = self.staff()[WAITER]["code_used_at"]
		self.assertEqual(first, frappe.db.get_value(PAIRING, self.pairing_of(token), "used_at"))
		self.assertTrue(first)
		# The last one counts, his own, in this restaurant
		again = self.code()
		self.opened(again)
		later = add_to_date(first, seconds=90)
		frappe.db.set_value(PAIRING, self.pairing_of(again), "used_at", later)
		self.assertEqual(self.staff()[WAITER]["code_used_at"], later)
		self.assertIsNone(self.staff()[COLLEAGUE]["code_used_at"])
		self.assertIsNone(self.staff(restaurant=self.bar, user=ADMIN)[BAR_WAITER]["code_used_at"])

	def test_a_new_code_says_when_the_last_one_was_used(self):
		# The till waits for a later one: its own list may be from before the person scanned the code it has just replaced
		def made(user=WAITER, maker=MANAGER, restaurant=None):
			with as_user(maker):
				return call(CREATE_FOR, user=user, restaurant=restaurant or self.bistro)

		first = made()
		self.assertIsNone(first["last_opening"])
		self.assertIsNone(made()["last_opening"], "a code nobody used is no opening")
		token = self.code()
		self.opened(token)
		used_at = frappe.db.get_value(PAIRING, self.pairing_of(token), "used_at")
		self.assertTrue(used_at)
		self.assertEqual(made()["last_opening"], used_at)
		self.assertEqual(self.staff()[WAITER]["code_used_at"], used_at)
		# His own, in this restaurant
		self.assertIsNone(made(COLLEAGUE)["last_opening"])
		self.assertIsNone(made(BAR_WAITER, maker=ADMIN, restaurant=self.bar)["last_opening"])

	def test_a_lost_phone_is_signed_out(self):
		self.opened(self.code())
		self.a_session_of(WAITER)
		self.an_oauth_token_of(WAITER)
		other = self.a_session_of(COLLEAGUE)
		with as_user(MANAGER):
			ended = call(DISCONNECT_STAFF, user=WAITER, restaurant=self.bistro)
		self.assertEqual(ended["ended_sessions"], 2)
		self.assertEqual(self.sessions_of(WAITER), [])
		self.assertFalse(frappe.db.exists("OAuth Bearer Token", {"user": WAITER}))
		self.assertEqual(self.sessions_of(COLLEAGUE), [other])
		# He comes back with a new code
		self.opened(self.code())
		self.assertEqual(len(self.sessions_of(WAITER)), 1)

	def test_nobody_signs_out_a_manager_a_stranger_or_somebody_with_more_rights(self):
		for user in (MANAGER, TILL_MANAGER, OUTSIDER, BAR_WAITER, BOOKKEEPER, "Administrator"):
			sid = self.a_session_of(user)
			with self.subTest(user=user), as_user(MANAGER), self.assertRaises(frappe.ValidationError):
				call(DISCONNECT_STAFF, user=user, restaurant=self.bistro)
			self.assertIn(sid, self.sessions_of(user))

	def test_the_tablets_stay_the_tablets(self):
		# The screen of a person is not one a tablet is paired for
		with as_user(MANAGER), self.assertRaises(frappe.ValidationError):
			call(CREATE, screen="Till", restaurant=self.bistro)
		self.assertEqual(devices.SCREENS, ("Kitchen", "Runner"))
		self.assertEqual(sha256("a"), devices.token_hash("a"))

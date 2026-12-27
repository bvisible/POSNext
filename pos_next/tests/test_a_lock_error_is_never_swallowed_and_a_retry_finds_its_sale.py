# //// Neoffice — added file (no upstream equivalent)
# //// The tests of what we took from upstream's checkout work of 12.2026 (#448, #449): a deadlock or a wait
# //// timeout is never swallowed by a handler that catches everything, a retry with the same key finds the
# //// sale it already made, and the step timer never breaks the caller. Upstream's own file
# //// (test_invoice_submit_performance.py) is not taken: it builds sales with a benchmark module that
# //// upstream has since removed, and it asserts the parts of #448 we did not take (see
# //// NEOFFICE_FORK_MARKERS.md, "Merged from upstream, 12.2026").
"""A lock error is never swallowed, and a retry with the same key finds its sale."""

import json
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase

from pos_next.api import invoices
from pos_next.perf import StepTimer


class TestDbErrorClassification(FrappeTestCase):
	"""Errors are told apart by the real MariaDB error number, never by message text alone."""

	def _wrapped(self, errno, wrapper):
		import pymysql

		driver = pymysql.err.OperationalError(errno, "text")
		try:
			raise wrapper(driver) from driver
		except wrapper as exc:
			return exc

	def test_each_failure_kind_has_its_own_class(self):
		from pos_next.db_errors import classify

		cases = {
			1213: (frappe.QueryDeadlockError, "deadlock_1213"),
			1020: (frappe.QueryDeadlockError, "snapshot_conflict_1020"),  # Frappe also calls this a deadlock
			1205: (frappe.QueryTimeoutError, "lock_wait_timeout_1205"),
			3024: (Exception, "query_time_limit"),
			2013: (Exception, "connection_lost"),
		}
		for errno, (wrapper, kind) in cases.items():
			result = classify(self._wrapped(errno, wrapper))
			self.assertEqual((result["kind"], result["errno"]), (kind, errno), errno)

	def test_only_lock_errors_are_reraised_by_the_guard(self):
		from pos_next.db_errors import reraise_if_lock_error

		for errno, wrapper in ((1213, frappe.QueryDeadlockError), (1205, frappe.QueryTimeoutError)):
			with self.assertRaises(wrapper):
				reraise_if_lock_error(self._wrapped(errno, wrapper))
		reraise_if_lock_error(ValueError("not a lock error"))  # must not raise


class TestLockErrorsStopTheHandlersThatCatchEverything(FrappeTestCase):
	"""A lock error raised under a handler that used to log and go on must reach the caller.

	InnoDB rolls the whole transaction back on a deadlock (1213) and one statement on a wait
	timeout (1205): a handler that swallows either lets the request go on in a new transaction and
	answer "sold" for a sale that has no stock or ledger entries. The wallet hook of a new customer
	stands for the handlers that were changed: the lock errors pass through, any other error is
	still logged and tolerated.
	"""

	def _create_wallet_with(self, error):
		from pos_next.api import wallet

		doc = frappe._dict(name="_Test Lock Customer")
		with (
			patch.object(frappe, "get_cached_value", return_value="_Test Company"),
			patch.object(frappe.db, "get_value", return_value="_Test Profile"),
			patch.object(wallet, "is_external_loyalty_mode", return_value=False),
			patch.object(wallet, "get_pos_settings", return_value={"auto_create_wallet": 1}),
			patch.object(wallet, "get_or_create_wallet", side_effect=error),
			patch.object(frappe, "log_error") as log_error,
		):
			wallet.create_wallet_on_customer_insert(doc)
		return log_error

	def test_a_deadlock_passes_through_the_wallet_hook(self):
		with self.assertRaises(frappe.QueryDeadlockError):
			self._create_wallet_with(frappe.QueryDeadlockError("deadlock"))

	def test_a_wait_timeout_passes_through_the_wallet_hook(self):
		with self.assertRaises(frappe.QueryTimeoutError):
			self._create_wallet_with(frappe.QueryTimeoutError("wait timeout"))

	def test_any_other_error_is_still_logged_and_tolerated(self):
		log_error = self._create_wallet_with(ValueError("bad wallet config"))
		log_error.assert_called_once()


class TestRetryKeyLookup(FrappeTestCase):
	"""Concurrent or overlapping requests with the same key (offline_id or client_request_id)."""

	def _other_connection(self):
		conn = frappe.db.create_connection()  # by the driver of the engine in use
		conn.autocommit(True)
		return conn

	def test_row_committed_after_our_snapshot_is_found_not_reported_missing(self):
		"""'Offline Invoice Sync <name> not found' on an overlapping retry.

		Another request commits the sync record after this request's snapshot was taken.
		A locking read sees it; a later plain read would not.
		"""
		if frappe.db.db_type != "mariadb":
			self.skipTest("MariaDB only")

		frappe.db.sql("select count(*) from `tabItem`")  # take this transaction's snapshot
		key, name = "pos_online_test-snapshot-1", "locksnap0001"
		other = self._other_connection()
		try:
			with other.cursor() as cur:
				cur.execute(
					"insert into `tabOffline Invoice Sync` "
					"(name, creation, modified, modified_by, owner, docstatus, idx, offline_id, status, sales_invoice) "
					"values (%s, now(6), now(6), 'Administrator', 'Administrator', 0, 0, %s, 'Failed', '')",
					(name, key),
				)
			result = invoices._ensure_offline_uniqueness(key)
			self.assertEqual(result["sync_record_name"], name)
			self.assertFalse(result["already_synced"])
			self.assertEqual(frappe.db.get_value("Offline Invoice Sync", name, "status"), "Pending")
		finally:
			frappe.db.rollback()
			with other.cursor() as cur:
				cur.execute("delete from `tabOffline Invoice Sync` where name = %s", (name,))
			other.close()

	def test_synced_invoice_is_read_with_a_current_read(self):
		sync_row = frappe._dict(
			name="syncrow1", sales_invoice="ACC-SINV-X", status="Synced", modified=frappe.utils.now_datetime()
		)
		sync_row.owner = frappe.session.user  # whoever sent it is told (invoices._require_a_sale_of_theirs)
		invoice_row = frappe._dict(
			name="ACC-SINV-X",
			docstatus=1,
			grand_total=10,
			total=10,
			net_total=9,
			outstanding_amount=0,
			paid_amount=10,
			change_amount=0,
		)
		reads = []

		# //// Neoffice — answers for its two doctypes only: Frappe reads the definition of any other through the same function when it is not in
		# //// memory, and got the invoice for it (AttributeError: 'Meta' object has no attribute 'istable', seen on Frappe 16).
		read_for_real = frappe.db.get_value

		def fake_get_value(doctype, filters=None, fieldname="name", *args, **kwargs):  # //// Neoffice — as the real one
			if doctype not in ("Offline Invoice Sync", "Sales Invoice"):  # //// Neoffice
				return read_for_real(doctype, filters, fieldname, *args, **kwargs)
			reads.append((doctype, kwargs.get("for_update")))
			return sync_row if doctype == "Offline Invoice Sync" else invoice_row

		with patch.object(frappe.db, "get_value", side_effect=fake_get_value):
			result = invoices._ensure_offline_uniqueness("key-1")

		self.assertTrue(result["already_synced"])
		self.assertTrue(result["invoice_data"]["duplicate_prevented"])
		self.assertEqual(result["invoice_data"]["name"], "ACC-SINV-X")
		self.assertIn(("Sales Invoice", True), reads)  # not a snapshot read
		self.assertIn(("Offline Invoice Sync", True), reads)  # existing row: locking, current read

	def test_lookup_gives_up_cleanly_instead_of_recursing_forever(self):
		with (
			patch.object(invoices, "_read_sync_record", return_value=None),
			patch.object(frappe, "get_doc") as get_doc,
		):
			get_doc.return_value.insert.side_effect = frappe.UniqueValidationError(
				"Offline Invoice Sync", "x"
			)
			with self.assertRaises(frappe.ValidationError) as ctx:
				invoices._ensure_offline_uniqueness("key-2")
		self.assertIn("currently being processed", str(ctx.exception))
		self.assertEqual(get_doc.return_value.insert.call_count, invoices.SYNC_LOOKUP_ATTEMPTS)

	def test_malformed_request_ids_are_ignored(self):
		clean = invoices._clean_client_request_id
		self.assertEqual(clean("  abc  "), "abc")
		self.assertIsNone(clean(None))
		self.assertIsNone(clean(""))
		self.assertIsNone(clean(123))
		self.assertIsNone(clean({"a": 1}))
		# //// Neoffice — upstream v3.0.0 REJECTS a too-long key (ignoring it would switch the duplicate protection off for that sale): its answer wins.
		with self.assertRaises(frappe.ValidationError):
			clean("x" * (invoices.CLIENT_REQUEST_ID_MAX_LENGTH + 1))

	def test_request_id_lookup_does_not_take_gap_lock(self):
		with patch.object(frappe.db, "get_value", wraps=frappe.db.get_value) as get_value:
			invoices._ensure_offline_uniqueness("pos_online_test-lock")
		lookups = [c for c in get_value.call_args_list if c.args and c.args[0] == "Offline Invoice Sync"]
		self.assertEqual(len(lookups), 1)  # missing key: one plain read, no locking read
		self.assertFalse(lookups[0].kwargs.get("for_update"))


class TestStepTimer(FrappeTestCase):
	def test_records_steps_and_total(self):
		# //// Neoffice — upstream v3.0.0 removed the in-memory collector of the timer (`pos_next_collect_perf`, test-site-only tooling): the record is read from the log line, as upstream's own test does
		with patch.object(frappe, "logger") as get_logger:
			with patch.dict(frappe.conf, {"pos_next_perf_log_all": 1}):
				timer = StepTimer("unit", pos_profile="P")
				timer.mark("a")
				timer.mark("b")
				total = timer.finish(invoice="X")
		record = json.loads(get_logger.return_value.info.call_args.args[0])

		self.assertEqual(record["op"], "unit")
		self.assertEqual(set(record["steps_ms"]), {"a", "b"})
		self.assertEqual(record["invoice"], "X")
		self.assertEqual(record["total_ms"], total)

	def test_slow_call_is_logged_as_warning(self):
		with patch.object(frappe, "logger") as get_logger:
			with patch.dict(frappe.conf, {"pos_next_slow_submit_ms": 0}):
				StepTimer("slow").finish()
		get_logger.return_value.warning.assert_called_once()

	def test_logging_failure_never_breaks_the_caller(self):
		with patch.object(frappe, "logger", side_effect=RuntimeError("disk full")):
			StepTimer("x").finish()  # must not raise

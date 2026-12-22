# //// Neoffice — added file (no upstream equivalent). The tips handed out after the closing, by the week or by the month (asked on 22.12.2026):
# //// the card and Twint tips reach the bank first, and the manager gives them in cash later. The document keeps the trace of it: which day, who
# //// gave, to whom, how much, where the money came from, and the sheet the staff signed.
import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import flt

from pos_next import tips_payout


class TipPayout(Document):
	"""Made and submitted in one go by pos_next.api.tips.hand_out, which holds the tips it pays (`flags.tips`)."""

	def validate(self):
		if not self.flags.tips:
			frappe.throw(_("The tips are handed out from the « Tips » tab, never from this form."))
		paid = flt(sum(flt(tip.amount) for tip in self.flags.tips), 2)
		received = flt(sum(flt(person.amount) for person in self.people), 2)
		if paid != received:
			frappe.throw(_("The amounts of the people do not add up to the tips handed out."))
		self.total = paid

	def on_submit(self):
		tips_payout.pay(self)

	def before_cancel(self):
		tips_payout.refuse_a_closed_session(self)

	def on_cancel(self):
		self.ignore_linked_doctypes = ("Journal Entry", "Restaurant Tip")
		tips_payout.take_back(self)

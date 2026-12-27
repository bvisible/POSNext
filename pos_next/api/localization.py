# Copyright (c) 2024, POS Next and contributors
# For license information, please see license.txt

# //// Neoffice — `os` is imported for get_supported_locales(), which lists the languages by
# //// scanning locale/*.po. Upstream hard-coded a default set of {'ar', 'en'} and hid the rest,
# //// which is wrong for a fork whose translations are PO files (RULE: PO only, never CSV): an
# //// empty allowed_locales now means "every language actually shipped" (c081f418, 2026-01-12).
# //// show all languages when allowed_locales is empty — c081f41
import hashlib
import json
import os
import frappe

# //// Neoffice — `_` added: the refusals below were bare English strings, shown as is.
from frappe import _
from frappe import translate


# //// Neoffice — added (semantic collisions). The till reads ONE flat dictionary: every installed app's
# //// French, merged in load order, so a bare English key is won by whichever app loads last. The till's own
# //// senses of three bare keys lost to other apps' (`Endpoint`: a payment terminal, not an API address;
# //// `Taken`: a table in use, not equipment taken; `courses`: the courses of a menu, not training courses).
# //// The SPA is a committed build that cannot pass a translation context, so the dictionary handed to it
# //// carries the till's sense under the bare key, looked up through its context. A language without the
# //// context entry keeps its bare word (Frappe's own fallback), so nothing changes for it.
def _keep_till_senses(messages):
	"""Put the till's own sense of a bare key back into the dictionary handed to the SPA.

	One explicit `_()` call per sense: `bench generate-pot-file` then extracts the context and
	`update-po-files` keeps its French.
	"""
	for text, word in (
		("Endpoint", _("Endpoint", context="Payment terminal")),
		("Taken", _("Taken", context="Table status")),
		("courses", _("courses", context="Menu courses")),
	):
		messages[text] = word
	return messages


# //// Neoffice — the dictionary is public text (the strings are in the open-source repo), and the page a guest opens from the QR code of a table needs it in the
# //// guest's language: it stayed in English (NeoResto lot 1, Daniel's test, 01.11). A guest is answered in the language the request asks for.
# //// Neoffice — upstream (develop 74d22c81) asks a desk account on every method of this file, this public one included. The guest pages of a restaurant (order by QR) are read by visitors and
# //// by customers signed in to the portal, who get their texts and their own language here: each method keeps the check it had, and reads or writes the caller's own language only.
@frappe.whitelist(allow_guest=True)
def get_app_translations():
	"""
	Get all translations for the current user's language.
	This is a wrapper around frappe.translate.get_all_translations
	since the original function is not whitelisted.

	pos_next's own translations override other apps' for the same source string;
	the site's Translation records still override both.

	Returns:
		dict: Translation dictionary {source: translated}
	"""
	# //// Neoffice — the dictionary is built in _dictionary() so the stamp below fingerprints exactly what is handed out here.
	return _dictionary()


def _dictionary():
	lang = frappe.local.lang or "en"
	# //// Neoffice — the till's own senses go back on top of upstream's dictionary (see
	# //// _keep_till_senses()); upstream returns the merged dictionary as is.
	return _keep_till_senses(
		{
			**translate.get_all_translations(lang),
			**translate.get_translations_from_apps(lang, ["pos_next"]),
			**translate.get_user_translations(lang),
		}
	)


# //// Neoffice — added (NeoResto lot 1, kitchen test of 01.11). A phone that kept a dictionary fetched before a French word was added showed that word in
# //// English for up to 24 hours: a release that only carries new words does not change the front build the cache is keyed by. The till now asks for this
# //// short stamp of the dictionary (cheap: Frappe caches the merged dictionary) and fetches the dictionary itself only when the stamp is not the one it holds.
@frappe.whitelist(allow_guest=True)
def get_translations_stamp():
	"""A 16-character fingerprint of the dictionary get_app_translations() hands out, in the user's language."""
	return _stamp_of(_dictionary())


def _stamp_of(messages):
	"""The fingerprint of a dictionary: the same words give the same stamp, whatever the order they were added in."""
	payload = json.dumps(messages, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
	return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:16]


@frappe.whitelist()
def get_user_language():
	"""
	Get the language preference for the current user.

	Returns:
		dict: User's language preference

	Security checks:
	- User must be authenticated (not Guest)
	"""
	# Check if user is authenticated
	# //// Neoffice — the refusals in this file were bare English strings, shown as is; they go through _()
	# //// (the same sentences are already translated in bootstrap.py and utilities.py).
	if frappe.session.user == "Guest":
		frappe.throw(_("Authentication required"), frappe.AuthenticationError)

	# Get user's language preference
	language = frappe.db.get_value("User", frappe.session.user, "language") or "en"

	return {"success": True, "locale": language.lower()}


@frappe.whitelist()
def get_allowed_locales():
	"""
	Get list of allowed locales from POS Settings for the language switcher.

	Returns:
		dict: List of allowed locale codes
	"""
	# //// Neoffice — ours: the customer display and the restaurant's devices ask it too, with an account that is no desk user's
	allowed = get_allowed_locales_from_settings()
	return {"success": True, "locales": list(allowed)}


# //// Neoffice — added (no upstream equivalent, c081f418): the languages the app has a .po file for,
# //// offered when the POS Settings language list is empty.
def get_supported_locales():
	"""
	Get all supported locales by scanning available .po translation files.
	Always includes 'en' as the base language.

	Returns:
		set: Set of supported locale codes
	"""
	supported = {"en"}  # English is always supported as base language

	try:
		# Get the locale directory path for pos_next app
		locale_path = frappe.get_app_path("pos_next", "locale")

		if os.path.exists(locale_path):
			for filename in os.listdir(locale_path):
				if filename.endswith(".po"):
					# Extract locale code from filename (e.g., 'fr.po' -> 'fr')
					locale_code = filename[:-3]  # Remove '.po' extension
					if locale_code != "main":  # Skip template file
						supported.add(locale_code.lower())
	except Exception:
		# Fallback to known locales if directory scan fails
		supported = {"en", "ar", "pt_br", "fr"}

	return supported


# //// configurable language settings and Brazilian Portuguese support — 148cec7
# //// Neoffice — upstream fell back to a hardcoded {'ar', 'en'} whitelist whenever POS Settings
# //// listed no allowed_locales, so a fresh site could not offer French at all. An empty table
# //// now means "no restriction" and returns an empty set; get_supported_locales() above
# //// derives the real list from the locale/*.po files the app ships (the fork moved its
# //// translations from CSV to PO) (c081f418, 2026-01-12 "feat(i18n): show all languages when
# //// allowed_locales is empty"). The docstring and the three `return set()` below are the
# //// same change.
def get_allowed_locales_from_settings():
	"""
	Get allowed locales from POS Settings.
	Returns empty set if not configured (frontend will show all languages).

	Returns:
		set: Set of allowed locale codes, or empty set for all languages
	"""
	# //// Neoffice — upstream's {'ar','en'} default stood here; see the marker above (c081f418).
	# //// Only the two database reads are guarded now. The set comprehension used to sit inside
	# //// this try as well, and it read `row.locale` — a field POS Allowed Locale has never had,
	# //// it stores the code in `language`. The AttributeError landed in the bare `except` and
	# //// came back as an empty set, which this fork reads as "no restriction": every configured
	# //// whitelist was silently ignored, everywhere. A read that fails must be loud, and only
	# //// an infrastructure failure (missing table during install, database unreachable) may
	# //// fall back to "all languages" — and it now says so in the Error Log.
	try:
		# Get the first POS Settings (or we could use a specific one based on user's profile)
		pos_settings_list = frappe.get_all("POS Settings", filters={"enabled": 1}, fields=["name"], limit=1)

		if not pos_settings_list:
			# //// Neoffice — empty allowed_locales now means "all languages"; see the marker above (c081f418).
			return set()  # Empty = all languages allowed

		pos_settings = frappe.get_doc("POS Settings", pos_settings_list[0].name)
	except Exception:
		# //// Neoffice — added. The bare `except` used to swallow the AttributeError raised by
		# //// the `row.locale` lookup and answer "no restriction"; a read that fails is now
		# //// recorded, so an infrastructure failure stops looking like a working whitelist.
		frappe.log_error("POS allowed locales", frappe.get_traceback())
		# //// Neoffice — empty allowed_locales now means "all languages"; see the marker above (c081f418).
		return set()  # Empty = all languages allowed

	# //// Neoffice — empty allowed_locales now means "all languages"; see the marker above (c081f418).
	if not pos_settings.allowed_locales:
		return set()  # Empty = all languages allowed

	# //// Neoffice — `language` is the only field POS Allowed Locale defines (see the marker
	# //// above); lowercased because the frontend keys SUPPORTED_LOCALES in useLocale.js in
	# //// lowercase (pt-br, not pt-BR).
	return {row.language.lower() for row in pos_settings.allowed_locales if row.language}


# //// Neoffice — POST only: a write that commits, and a GET is not checked against CSRF, so a link followed
# //// from another site wrote with the session of whoever opened it. The till posts (frappe-ui's `call` and
# //// `createResource`) (maintenance#2296).
@frappe.whitelist(methods=["POST"])
def change_user_language(locale):
	"""
	Change the language preference for the current user.

	Args:
		locale (str): Language code (e.g., 'en', 'ar')

	Returns:
		dict: Success status and message

	Security checks:
	- User must be authenticated (not Guest)
	- User must be enabled
	"""
	# Check if user is authenticated
	# //// Neoffice — bare English refusals now go through _(), see get_user_language.
	if frappe.session.user == "Guest":
		frappe.throw(_("Authentication required"), frappe.AuthenticationError)

	# Verify user is enabled
	if not frappe.db.get_value("User", frappe.session.user, "enabled"):
		# //// Neoffice — fix(i18n): translate validation messages, composed templates and the receipt footer (5a6f5a99, 2026-10-04).
		frappe.throw(_("User is disabled"), frappe.AuthenticationError)

	# Validate locale parameter
	if not locale:
		# //// Neoffice — fix(i18n): translate validation messages, composed templates and the receipt footer (5a6f5a99, 2026-10-04).
		frappe.throw(_("Locale parameter is required"), frappe.ValidationError)

	# Normalize locale to lowercase
	locale = locale.lower()

	# //// Neoffice — an empty allowed_locales now means "all languages", so change_user_language
	# //// must validate against the locales actually shipped as .po files instead of refusing
	# //// everything (c081f418, 2026-01-12).
	# Get dynamically supported locales from translation files
	all_supported_locales = get_supported_locales()

	allowed_locales = get_allowed_locales_from_settings()
	# //// Neoffice — validated against the shipped .po locales; see the marker above (c081f418).
	# If allowed_locales is empty, all supported locales are allowed
	effective_allowed = allowed_locales if allowed_locales else all_supported_locales

	if locale not in effective_allowed:
		# //// Neoffice — template translated first, the locale formatted in after (the f-string was bare English).
		frappe.throw(_("Locale '{0}' is not supported").format(locale), frappe.ValidationError)

	# Update user's language preference
	try:
		frappe.db.set_value("User", frappe.session.user, "language", locale)
		frappe.db.commit()

		return {"success": True, "message": f"Language changed to {locale}", "locale": locale}
	except Exception as e:
		frappe.log_error(f"Failed to change user language: {e!s}")
		# //// Neoffice — template translated first, the error text formatted in after (the f-string was bare English).
		frappe.throw(_("Failed to change language: {0}").format(str(e)), frappe.ValidationError)

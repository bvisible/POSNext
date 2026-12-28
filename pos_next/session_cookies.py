# //// Neoffice — added file (no upstream equivalent).
"""What the browser asks by itself puts back no session (28.12.2026).

Frappe writes the cookies of the session on every answer, and takes them away with the answer to a session that has ended. An answer
to something asked before somebody signs in, and received after, so puts the session of before back: he is signed out at once, and
his code of the till is spent.

The till makes way for a sign-in (POS/src/utils/signInsGoAlone.js), but the browser asks for two things nobody can hold back: the
till's background script, which it looks at again at each opening, and the page itself, which goes on being asked for once the
browser has opened its own copy of it on a slow network.
"""

from urllib.parse import quote

import frappe

# Those Frappe writes on every answer (frappe/auth.py). A cookie of another app is none of our business
OF_THE_SESSION = ("sid", "full_name", "system_user", "user_id", "user_image")
PAGE = "/pos"
# Nothing of a session is said here: the background script, and the page a code of the till opens, where he signs in at once
SAYS_NOTHING = ("/pos-sw.js", "/pos/pair")


def leave_the_cookies_alone(response=None, request=None):
	"""after_request, before the cookies are written on the answer."""
	manager = getattr(frappe.local, "cookie_manager", None)
	if not manager or request is None or request.method not in ("GET", "HEAD"):
		return
	path, held, written = request.path.rstrip("/"), request.cookies, manager.cookies
	if path in SAYS_NOTHING:
		manager.to_delete.clear()
		leave = OF_THE_SESSION
	elif (path == PAGE or path.startswith(PAGE + "/")) and (written.get("sid") or {}).get("value") == held.get("sid"):
		# What the browser holds already is not written again. Only `sid` outlives the browser: started again, it is told who is signed in, which the page reads there.
		# A session that has ended is still taken away.
		leave = [name for name in OF_THE_SESSION if name == "sid" or held.get(name) == quote((written.get(name) or {}).get("value") or "")]
	else:
		return
	for name in leave:
		written.pop(name, None)

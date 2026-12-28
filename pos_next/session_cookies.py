# //// Neoffice — added file (no upstream equivalent).
"""What the browser asks by itself neither puts a session back nor takes one away (28.12.2026).

Frappe writes the cookies of the session on every answer, and takes them away with the answer to a session that has ended. An answer
to something asked before somebody signs in, and received after, so puts the session of before back, or takes the new one away: he is
signed out at once, and his code of the till is spent.

The till makes way for a sign-in (POS/src/utils/signInsGoAlone.js), but the browser asks for two things nobody can hold back: the
till's background script, which it looks at again at each opening, and the page itself, which goes on being asked for once the
browser has opened its own copy of it on a slow network. Neither says anything of a session any more. The page's program asks the
site who is signed in as it starts (main.js), and that answer writes the cookies, or takes away those of a session that has ended.
"""

from urllib.parse import quote

import frappe

# Those Frappe writes on every answer (frappe/auth.py). A cookie of another app is none of our business
OF_THE_SESSION = ("sid", "full_name", "system_user", "user_id", "user_image")
PAGE = "/pos"
# Not even who is signed in is said here: the background script, and the page a code of the till opens, where somebody else signs in at once
SAYS_NOTHING = ("/pos-sw.js", "/pos/pair")


def leave_the_cookies_alone(response=None, request=None):
	"""after_request, before the cookies are written on the answer."""
	manager = getattr(frappe.local, "cookie_manager", None)
	if not manager or request is None or request.method not in ("GET", "HEAD"):
		return
	path, held, written = request.path.rstrip("/"), request.cookies, manager.cookies
	if path not in SAYS_NOTHING and path != PAGE and not path.startswith(PAGE + "/"):
		return
	manager.to_delete = [name for name in manager.to_delete if name not in OF_THE_SESSION]
	# Only `sid` outlives the browser: started again, it lacks the others, and the till's page tells it who is signed in
	tells = path not in SAYS_NOTHING and (written.get("sid") or {}).get("value") == held.get("sid")
	for name in OF_THE_SESSION:
		if not tells or held.get(name) == quote((written.get(name) or {}).get("value") or ""):
			written.pop(name, None)

//// Neoffice — added file (no upstream equivalent). Who signs in goes alone to the site.
////
//// The site writes the cookie of the session on EVERY answer it gives, and takes it away with the answer to a session that has ended. So an answer to a question asked before somebody signs in, and received
//// after, put the session of before back: he was signed out at once, and his code of the till was spent (28.12.2026: a phone signed in already that opened a new code on a slow network, one time out of three).
////
//// So the request that signs somebody in leaves once nothing else of this browser is on its way to the site, and nothing leaves until its answer is here. Everything of the till that asks the site goes
//// through here: the page and its offline worker (utils/makeWayForSignIns.js), and through a channel the other windows of the till, which share the cookie.
////
//// What the browser asks by itself cannot be told to wait: on those answers the site leaves the cookie alone (pos_next/session_cookies.py).

/** What signs somebody in: his password, or a code shown at the till (utils/tillCode.js). A new way in belongs here. */
const SIGNS_IN = /^\/api\/method\/(?:login|pos_next\.api\.restaurant_devices\.redeem_pairing_code)\/?$/
const CHANNEL = "neopos-sign-in"
/** A request that hangs keeps nobody out longer than that. */
export const WAITS_FOR_OTHERS_MS = 5000
/** The time another window has to say that something of its own is on its way. */
const ANSWERS_WITHIN_MS = 80
/** A window shut while it was signing somebody in never says that it is over. */
export const HELD_AT_MOST_MS = 15000

const after = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** A promise kept by somebody else. */
function promised() {
	const one = {}
	one.kept = new Promise((resolve) => {
		one.keep = resolve
	})
	return one
}

/** The other windows of the till, or null where a browser has no such channel or refuses it: the till opens all the same. */
function openChannel({ BroadcastChannel: Channel }) {
	try {
		return Channel ? new Channel(CHANNEL) : null
	} catch {
		return null
	}
}

/**
 * Has the requests of a window, or of a worker, make way for who signs in. To be called before anything else wraps its `fetch`: what counts is what really leaves.
 *
 * @param {{ target?: typeof globalThis }} [options] - for the tests
 * @returns {() => void} puts the window's own `fetch` back
 */
export function signInsGoAlone({ target = globalThis } = {}) {
	const own = target.fetch
	const ask = own.bind(target)
	const me = `${Date.now()}-${Math.random()}`
	/** The requests of this window that have no answer yet. */
	const onTheirWay = new Set()
	/** The sign-ins under way in this browser, of this window or of another. */
	const underWay = new Map()
	/** Those of this window: which other windows still wait for an answer. */
	const mine = new Map()
	const channel = openChannel(target)
	let turn = 0
	let theOneBefore = Promise.resolve()

	function send(input, init) {
		const request = ask(input, init)
		const answered = () => onTheirWay.delete(request)
		onTheirWay.add(request)
		request.then(answered, answered)
		return request
	}
	const allAnswered = () => Promise.allSettled([...onTheirWay])

	function begins(who) {
		if (underWay.has(who)) return
		const over = promised()
		underWay.set(who, { over, timer: setTimeout(() => isOver(who), HELD_AT_MOST_MS) })
	}
	function isOver(who) {
		const one = underWay.get(who)
		if (!one) return
		clearTimeout(one.timer)
		underWay.delete(who)
		one.over.keep()
	}
	/** Until nobody signs in any more, or the caller gives his request up: the browser tells him so itself. */
	async function everybodyIsIn(signal) {
		const givenUp = new Promise((resolve) => signal?.addEventListener("abort", resolve, { once: true }))
		while (underWay.size && !signal?.aborted) await Promise.race([givenUp, ...[...underWay.values()].map(({ over }) => over.kept)])
	}

	/** One at a time in this window: a second press waits for what the first one gave. */
	function inTurn(input, init) {
		const his = theOneBefore.then(() => alone(input, init))
		theOneBefore = his.catch(() => {})
		return his
	}
	async function alone(input, init) {
		await everybodyIsIn(init?.signal)
		const who = `${me}-${++turn}`
		const others = new Map()
		mine.set(who, others)
		begins(who)
		channel?.postMessage({ says: "begins", who })
		const theOthers = async () => {
			await after(ANSWERS_WITHIN_MS)
			await Promise.all([...others.values()].map(({ kept }) => kept))
		}
		try {
			await Promise.race([after(WAITS_FOR_OTHERS_MS), Promise.all([allAnswered(), channel && theOthers()])])
			return await send(input, init)
		} finally {
			mine.delete(who)
			isOver(who)
			channel?.postMessage({ says: "is over", who })
		}
	}

	function hears({ says, who, from }) {
		if (says === "opens") {
			for (const each of mine.keys()) channel.postMessage({ says: "begins", who: each })
		} else if (says === "begins") {
			begins(who)
			if (!onTheirWay.size) return
			channel.postMessage({ says: "waits", who, from: me })
			allAnswered().then(() => channel.postMessage({ says: "is still", who, from: me }))
		} else if (says === "is over") isOver(who)
		else if (says === "waits") mine.get(who)?.set(from, promised())
		else if (says === "is still") mine.get(who)?.get(from)?.keep()
	}
	if (channel) {
		channel.onmessage = ({ data }) => hears(data || {})
		// Somebody may be signing in at this moment
		channel.postMessage({ says: "opens" })
	}

	function signsIn(input) {
		try {
			const { origin, pathname } = new URL(typeof input === "string" ? input : input?.url || String(input), target.location.href)
			return origin === target.location.origin && SIGNS_IN.test(pathname)
		} catch {
			return false
		}
	}

	function makeWay(input, init) {
		if (signsIn(input)) return inTurn(input, init)
		if (!underWay.size) return send(input, init)
		return everybodyIsIn(init?.signal || input?.signal).then(() => send(input, init))
	}
	target.fetch = makeWay
	return () => {
		channel?.close()
		if (target.fetch === makeWay) target.fetch = own
	}
}

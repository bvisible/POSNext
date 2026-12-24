/**
 * //// Neoffice — added file (no upstream equivalent). A paired tablet may call what one list of the server names (TABLET_METHODS, pos_next/restaurant/devices.py), and its screens go on being
 * //// changed. The kitchen's receipt was given to the screen and not to the list: every kitchen tablet was refused, and the till said « Not received » of orders the cook was looking at (24.12.2026).
 */
import { existsSync, readFileSync } from "node:fs"
import { expect, it } from "vitest"

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8")
const list = read("../../../../pos_next/restaurant/devices.py").split("TABLET_METHODS = frozenset(")[1].split("\n)\n")[0]
const allowed = new Set([...list.matchAll(/^\s*"([\w.]+)",/gm)].map(([, method]) => method))

/** The page, and the files it names itself. A store is shared with the till, and holds calls that no tablet makes. */
function ofTheScreen(page) {
	const source = read(`../../pages/${page}`)
	const named = [...source.matchAll(/from "@\/((?:components|composables|utils)\/[^"]+)"/g)].flatMap(([, path]) => [path, `${path}.js`])
	return [source, ...named.filter((path) => /\.\w+$/.test(path) && existsSync(new URL(`../../${path}`, import.meta.url))).map((path) => read(`../../${path}`))].join("\n")
}

it.each(["KDS.vue", "Runner.vue"])("a tablet may call what the files of %s call", (page) => {
	const called = [...new Set(ofTheScreen(page).match(/pos_next\.api(?:\.\w+){2}/g))]

	expect(called.length).toBeGreaterThan(1)
	expect(called.filter((method) => !allowed.has(method))).toEqual([])
})

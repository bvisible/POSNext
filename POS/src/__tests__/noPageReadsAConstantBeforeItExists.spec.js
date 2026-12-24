/**
 * //// Neoffice — added file (no upstream equivalent). A component whose `<script setup>` hands a constant to a call written above it throws
 * //// « Cannot access … before initialization » as it opens: the page is empty, whoever opens it. 33713b05 turned a function of the till's page
 * //// into `const … = () => …` below the call that takes it (24.12.2026): every test was green, for none mounts that page, and the build does not
 * //// say it either. Read here for every component, statement by statement: what a statement evaluates at once (not what is inside a function, which
 * //// runs later) must be declared above it.
 */
import { readFileSync, readdirSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { join, relative } from "node:path"
import { parse as parseScript } from "@babel/parser"
import { parse } from "vue/compiler-sfc"
import { describe, expect, it } from "vitest"

const SRC = fileURLToPath(new URL("..", import.meta.url))
const LATER = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression", "ObjectMethod", "ClassMethod", "ClassPrivateMethod"])

/** The names a pattern declares: `a`, `{ a, b: c }`, `[a, ...b]`. */
function namesOf(pattern) {
	if (!pattern) return []
	if (pattern.type === "Identifier") return [pattern.name]
	if (pattern.type === "ObjectPattern") return pattern.properties.flatMap((p) => namesOf(p.type === "RestElement" ? p.argument : p.value))
	if (pattern.type === "ArrayPattern") return pattern.elements.flatMap(namesOf)
	if (pattern.type === "AssignmentPattern") return namesOf(pattern.left)
	if (pattern.type === "RestElement") return namesOf(pattern.argument)
	return []
}

/** The names a statement reads as it runs. A function called on the spot, `(() => …)()`, is read too. */
function readAtOnce(node, found = []) {
	if (!node || typeof node.type !== "string") return found
	if (LATER.has(node.type)) return found
	if (node.type === "Identifier") {
		found.push(node)
		return found
	}
	if (node.type === "CallExpression" && LATER.has(node.callee.type)) readAtOnce(node.callee.body, found)
	for (const [key, child] of Object.entries(node)) {
		if (key === "loc" || key.endsWith("Comments")) continue
		if (key === "property" && !node.computed) continue
		if (key === "key" && !node.computed) continue
		if (key === "id" || key === "label") continue
		for (const one of Array.isArray(child) ? child : [child]) if (one && typeof one === "object") readAtOnce(one, found)
	}
	return found
}

export function readBeforeTheyExist(source) {
	const { descriptor } = parse(source)
	if (!descriptor.scriptSetup) return []
	const { body } = parseScript(descriptor.scriptSetup.content, { sourceType: "module", plugins: ["typescript"] }).program
	const declaredAt = new Map()
	body.forEach((statement, at) => {
		if (statement.type === "VariableDeclaration" && statement.kind !== "var")
			for (const one of statement.declarations) for (const name of namesOf(one.id)) declaredAt.set(name, at)
	})
	const { offset } = descriptor.scriptSetup.loc.start
	const lineOf = (id) => source.slice(0, offset + id.start).split("\n").length
	// an import reads nothing of the page: `import { a as b }` with an `a` of the page's own below
	return body.flatMap((statement, at) =>
		statement.type === "ImportDeclaration"
			? []
			: readAtOnce(statement)
					.filter((id) => declaredAt.get(id.name) > at)
					.map((id) => `${id.name} (line ${lineOf(id)})`)
	)
}

const components = readdirSync(SRC, { recursive: true }).filter((file) => file.endsWith(".vue"))

describe("a component opens: what it reads at once is written above", () => {
	it("sees the defect it is made for, and not what a function reads later", () => {
		const setup = (code) => `<script setup>\n${code}\n</script>`
		expect(readBeforeTheyExist(setup("use({ send: tell })\nconst tell = () => 1"))).toEqual(["tell (line 2)"])
		expect(readBeforeTheyExist(setup("use({ send: () => tell() })\nconst tell = () => 1"))).toEqual([])
		expect(readBeforeTheyExist(setup("use({ send: tell })\nfunction tell() {}"))).toEqual([])
		expect(readBeforeTheyExist(setup("use({ tell: 1 }, a.tell)\nconst tell = 1\nconst a = 2"))).toEqual(["a (line 2)"])
		expect(readBeforeTheyExist(setup('import { tell as say } from "x"\nconst tell = () => say()'))).toEqual([])
	})

	it("reads every component of the till", () => {
		expect(components.length).toBeGreaterThan(150)
		const wrong = components.flatMap((file) =>
			readBeforeTheyExist(readFileSync(join(SRC, file), "utf8")).map((what) => `${relative(SRC, join(SRC, file))}: ${what}`)
		)
		expect(wrong).toEqual([])
	})
})

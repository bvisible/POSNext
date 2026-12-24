//// Neoffice — added file (no upstream equivalent). A database in memory with what `serviceStore.js` asks of Dexie, for the specs that play its own rules (24.12.2026): `vi.mock("dexie", () => import("./inMemoryDexie"))`.
//// Every row is a copy, as IndexedDB makes them. The rows of a table are its `rows`, for the spec to look at.
const copy = (value) => (value === undefined ? undefined : structuredClone(value))

function aTable(keys) {
	const key = keys.split(",")[0].replace("&", "").trim()
	const rows = new Map()
	const all = () => [...rows.values()].map(copy)
	const put = async (row) => void rows.set(row[key], copy(row))
	return {
		rows,
		put,
		get: async (name) => copy(rows.get(name)),
		delete: async (name) => void rows.delete(name),
		clear: async () => rows.clear(),
		toArray: async () => all(),
		bulkPut: async (list) => list.forEach(put),
		bulkDelete: async (names) => names.forEach((name) => rows.delete(name)),
		where: (field) => ({ equals: (value) => ({ toArray: async () => all().filter((row) => row[field] === value) }) }),
	}
}

export default class {
	#last = Promise.resolve()

	version() {
		return {
			stores: (tables) => {
				for (const [name, keys] of Object.entries(tables)) this[name] ||= aTable(keys)
			},
		}
	}

	async open() {
		return this
	}

	/** One after the other, as IndexedDB runs the transactions that write the same table. */
	transaction(_mode, _table, work) {
		const done = this.#last.then(work)
		this.#last = done.catch(() => {})
		return done
	}
}

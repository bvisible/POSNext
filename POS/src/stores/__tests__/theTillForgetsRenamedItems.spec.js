/**
 * //// Neoffice — added file (no upstream equivalent). The reference of a dish follows its name (asked on 23.12.2026): the till keeps its articles in the browser and only ever adds to them, so
 * //// the one renamed would stay there under a reference the server no longer knows. The till is told when references moved, and empties its copy once before it reads the articles again.
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const clearItemsCache = vi.hoisted(() => vi.fn(async () => {}))
vi.mock("@/utils/offline/workerClient", () => ({ offlineWorker: { clearItemsCache } }))

const { forgetRenamedItems } = await import("@/utils/renamedItems")

beforeEach(() => {
	localStorage.clear()
	clearItemsCache.mockReset()
	clearItemsCache.mockResolvedValue()
})

describe("a till told that references moved", () => {
	it("empties its copy of the articles once, and again only at the next move", async () => {
		await forgetRenamedItems("2026-12-24 02:00:00")
		await forgetRenamedItems("2026-12-24 02:00:00")
		expect(clearItemsCache).toHaveBeenCalledTimes(1)

		await forgetRenamedItems("2026-12-26 02:00:00")
		expect(clearItemsCache).toHaveBeenCalledTimes(2)
	})

	it("keeps its copy where nothing ever moved", async () => {
		await forgetRenamedItems("")
		await forgetRenamedItems(undefined)

		expect(clearItemsCache).not.toHaveBeenCalled()
	})

	it("tries again at the next opening when the copy could not be emptied, and never stops the till", async () => {
		clearItemsCache.mockRejectedValueOnce(new Error("no"))
		await expect(forgetRenamedItems("2026-12-24 02:00:00")).resolves.toBeUndefined()
		await forgetRenamedItems("2026-12-24 02:00:00")

		expect(clearItemsCache).toHaveBeenCalledTimes(2)
	})
})

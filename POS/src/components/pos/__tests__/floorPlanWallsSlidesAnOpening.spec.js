/**
 * //// Neoffice — added file (no upstream equivalent). A door or a window already on the plan is slid along its wall (18.12.2026).
 * //// Found by the tester on osiris: on a page just loaded, with the select tool only, the slide did nothing and threw
 * //// « closest is not a function » on every move, because the layer's canvas was first read from the document's pointer events.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (s) => s;
});

import FloorPlanWalls from "../FloorPlanWalls.vue";

const WALLS = [
	{ id: "w1", x1: 0, y1: 100, x2: 400, y2: 100 },
	{ id: "w2", x1: 0, y1: 300, x2: 400, y2: 300 },
];
const DOORS = [{ id: "d1", wallId: "w1", position: 0.5, width: 50, swing: "cw" }];

function layer() {
	return mount(FloorPlanWalls, {
		props: { walls: WALLS, doors: DOORS, windows: [], isEditMode: true, activeTool: "select" },
		attachTo: document.body,
	});
}

function pointer(type, target, x, y) {
	const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
	target.dispatchEvent(event);
}

afterEach(() => {
	document.body.innerHTML = "";
});

describe("a door already on the plan, slid with the select tool alone", () => {
	it("follows the pointer along its wall on a layer nobody hovered before", async () => {
		const wrapper = layer();
		const door = wrapper.find("g path").element.closest("g");

		pointer("pointerdown", door, 200, 100);
		pointer("pointermove", document, 300, 100);
		pointer("pointerup", document, 300, 100);

		const moved = wrapper.emitted("update:doors")?.at(-1)?.[0];
		expect(moved?.[0]).toMatchObject({ id: "d1", wallId: "w1", position: 0.75 });
	});

	it("goes over to another wall when the pointer is brought onto it", async () => {
		const wrapper = layer();
		const door = wrapper.find("g path").element.closest("g");

		pointer("pointerdown", door, 200, 100);
		pointer("pointermove", document, 100, 300);
		pointer("pointerup", document, 100, 300);

		const moved = wrapper.emitted("update:doors")?.at(-1)?.[0];
		expect(moved?.[0]).toMatchObject({ wallId: "w2", position: 0.25 });
	});

	it("stays where it was when the pointer is far from every wall", async () => {
		const wrapper = layer();
		const door = wrapper.find("g path").element.closest("g");

		pointer("pointerdown", door, 200, 100);
		pointer("pointermove", document, 200, 200);
		pointer("pointerup", document, 200, 200);

		expect(wrapper.emitted("update:doors")).toBeUndefined();
	});
});

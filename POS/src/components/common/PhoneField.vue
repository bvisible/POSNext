<!--
  //// Neoffice — added file (no upstream equivalent). The till's one phone field, for the customer windows: the field of the design
  //// system (§6.23: the flag that opens the list of countries, Switzerland first or the country of the till's profile, a bad number
  //// refused in one line under the field, what is stored never rewritten until the person edits it), drawn by the theme
  //// (neoffice_theme phone_field.js, loaded by phone_field_site.js). Upstream draws a dial-code selector of its own in each window,
  //// with flags fetched from a CDN and no refusal. The input carries data-neo-phone-skip: the theme's site script, which turns every
  //// other <input type="tel"> of the till into this field by itself, must not take this one twice. Where the theme is absent the input
  //// stays a plain phone input that gives the text as typed.
-->
<template>
	<div class="neo-till-phone-field min-w-0">
		<!-- The library moves the input into a box of its own: this wrapper is what the template keeps hold of. -->
		<div ref="host">
			<input
				ref="input"
				type="tel"
				data-neo-phone-skip
				autocomplete="tel"
				:placeholder="placeholder"
				:required="required"
				:disabled="disabled"
				:readonly="!settled"
				@input="onPlainInput"
				@blur="onBlur"
			/>
		</div>
		<p
			v-if="refusal && revealed"
			role="alert"
			class="mt-1 text-start text-sm text-red-600"
			data-test="phone-refusal"
		>
			{{ refusal }}
		</p>
	</div>
</template>

<script setup>
import { logger } from "@/utils/logger";
import { normalizeClass, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";

const log = logger.create("PhoneField");

const props = defineProps({
	// The number as the window holds it: "" for none, the field's own form ("+41 79 123 45 67") once the person has edited it,
	// else whatever was stored (any form: "079 123 45 67", "+41-791234567").
	modelValue: { type: String, default: "" },
	// The country the field starts in (an ISO 2 code, any case); "" lets the theme choose (the site's country, else Switzerland).
	country: { type: String, default: "" },
	placeholder: { type: String, default: "" },
	required: { type: Boolean, default: false },
	disabled: { type: Boolean, default: false },
	// The classes of the input: each window keeps the look of its other fields.
	inputClass: { type: [String, Array, Object], default: "" },
});

const emit = defineEmits(["update:modelValue", "country-change"]);

const host = ref(null);
const input = ref(null);
const handle = shallowRef(null);
// The input is read-only until the theme's field has taken it over (or it is known it will not): a digit typed into the plain input
// while the library loads would be read by the library as what the page had stored.
const settled = ref(false);
const refusal = ref("");
const revealed = ref(false);

// What this component last gave to or took from its window: a value that comes back unchanged is not news.
let known = props.modelValue ?? "";
let gone = false;

const isoOf = (country) => String(country || "").toLowerCase();

// A window of the till (a Headless UI dialog, the customer display's modal) clips what is drawn inside it: its panel hides or scrolls its
// overflow. The list of countries stays inside the panel (drawn outside it, a click on a country is an outside click and closes the whole
// window), so every ancestor that clips, up to the fixed layer that holds the window, lets it overflow for as long as the list is open
// and takes its own overflow back when the list closes. A field that is in no window (no fixed layer above it) is left alone.
let released = [];
function onListOpen() {
	onListClose();
	const clipping = [];
	let layer = null;
	for (let node = input.value?.parentElement; node && node !== document.body; node = node.parentElement) {
		const style = getComputedStyle(node);
		if (style.position === "fixed") {
			layer = node;
			break;
		}
		if ([style.overflow, style.overflowX, style.overflowY].some((value) => value && value !== "visible")) clipping.push(node);
	}
	if (!layer) return;
	for (const node of clipping) {
		released.push([node, node.style.overflow]);
		node.style.overflow = "visible";
	}
}
function onListClose() {
	for (const [node, overflow] of released) node.style.overflow = overflow;
	released = [];
}

function judge(show) {
	const field = handle.value;
	// A number nobody touched is the stored one, never refused; an unanswered check (null: the validation data is not there yet) neither.
	refusal.value = field?.edited && field.valid() === false ? field.error() : "";
	revealed.value = Boolean(refusal.value) && show;
	input.value?.classList.toggle("!border-red-500", Boolean(refusal.value) && show);
	input.value?.setAttribute("aria-invalid", refusal.value && show ? "true" : "false");
}

function onEdit(field, event) {
	known = field.get();
	emit("update:modelValue", known);
	judge(false);
	if (event?.type === "countrychange") emit("country-change", field.country());
}

function onPlainInput() {
	if (handle.value) return;
	known = input.value.value;
	emit("update:modelValue", known);
}

function onBlur() {
	if (!handle.value) return;
	handle.value.tidy();
	judge(true);
}

onMounted(async () => {
	const element = input.value;
	element.className = normalizeClass(props.inputClass);
	element.value = known;
	const site = window.neoffice_phone_site;
	if (!site || typeof site.ready !== "function") {
		settled.value = true;
		return;
	}
	try {
		await site.ready();
		if (gone) return;
		// A window (a Headless UI dialog) makes everything outside its panel inert: on a narrow screen the library draws its full-screen
		// list on <body>, out of reach of a click. Handed the panel, it draws that list inside it.
		const options = {};
		if (props.country) options.country = isoOf(props.country);
		const panel = element.closest('[role="dialog"]');
		if (panel) options.fullscreen_parent = panel;
		const phone = window.neoffice?.phone_field?.attach(element, options);
		if (!phone) {
			settled.value = true;
			return;
		}
		handle.value = phone;
		phone.on(onEdit);
		element.addEventListener("open:countryselector", onListOpen);
		element.addEventListener("close:countryselector", onListClose);
		// The validation data comes after the field: a number written before it came is judged when it has.
		phone.ready?.then(() => !gone && judge(false));
	} catch (error) {
		log.error("The phone field of the theme did not load, the input stays a plain one", error);
	}
	settled.value = true;
});

onBeforeUnmount(() => {
	gone = true;
	onListClose();
	handle.value?.destroy();
	handle.value = null;
});

watch(
	() => props.modelValue,
	(value) => {
		const next = value ?? "";
		if (next === known) return;
		known = next;
		if (handle.value) {
			// What a window shows is not the person's edit: the field shows it in its own form and keeps it as it was stored.
			handle.value.set(next);
			judge(false);
		} else if (input.value) {
			input.value.value = next;
		}
	}
);

watch(
	() => props.country,
	(country) => {
		if (!country || !handle.value) return;
		try {
			handle.value.start_in(isoOf(country));
		} catch (error) {
			log.warn(`Country "${country}" is not one of the field's`, error);
		}
	}
);

// For a window that saves: true when the number may be saved. A number the person typed and the field refuses is said under the field,
// and the person is put back in it.
function check() {
	judge(true);
	if (refusal.value) {
		input.value?.focus();
		return false;
	}
	return true;
}

defineExpose({ check, focus: () => input.value?.focus() });
</script>

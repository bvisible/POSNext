<!--
  BVISIBLE-FORK divergence markers vs upstream BrainWise-DEV/POSNext.
  Each line corresponds to a logical block of fork-specific change in this file.
  Grep the sha7 to find the originating commit via `git log`.
  //// Neoffice — two separate reasons. First, the language switcher moved out of the header
  //// into this menu (it was duplicated, and on a narrow till the header copy fell off screen),
  //// and the @toggle-restaurant binding upstream had left inside a slot template — where Vue
  //// rendered it as literal text — was put back on the element (5e5db360, 2026-03-21). Later
  //// the menu also became where the cashier picks the colour mode: the POS is served outside
  //// the NeoCockpit chrome, so nothing else gives it a theme (3754fe8f + c83a22ce, 2026-06).
  //// move toggle-restaurant to correct position + language to dropdown — 5e5db36
  //// remove BrainWise branding, add restaurant mode, and code formatting — 458d81a
-->
<template>
	<div ref="menuRef" class="relative">
		<!-- //// Neoffice — tighter on a phone (upstream: gap-3 px-3): in the header of a restaurant's till it left a screen of 360 px by 12 px (27.12.2026). -->
		<button
			@click="isOpen = !isOpen"
			class="flex items-center gap-1 px-1.5 sm:gap-3 sm:px-3 py-2 hover:bg-gray-50 rounded-lg transition-colors"
		>
			<!-- //// Neoffice — nameGivesWay: a sign of the header takes the room of the name (see the props) -->
			<div class="text-end mx-1 hidden sm:block" :class="nameGivesWay && 'max-xl:!hidden'">
				<!-- //// Neoffice — a long name is cut, by the width of the screen (upstream: as long as it is): of two people of the same name one carries her -->
				<!-- //// e-mail address, 355 px, and the name of the till was cut to a few letters (27.12.2026). Whole at the pointer, and in the menu. -->
				<p class="truncate max-w-28 lg:max-w-40 min-[1536px]:max-w-72 text-sm font-semibold text-gray-900" :title="userName" data-test="user-name">{{ userName }}</p>
			</div>
			<Avatar :image="profileImage" :name="userName" :initials="userInitials" size="sm" />
			<svg
				class="w-4 h-4 text-gray-500"
				fill="none"
				stroke="currentColor"
				viewBox="0 0 24 24"
			>
				<path
					stroke-linecap="round"
					stroke-linejoin="round"
					stroke-width="2"
					d="M19 9l-7 7-7-7"
				/>
			</svg>
		</button>

		<!-- Dropdown Menu -->
		<!-- //// Neoffice — the menu is capped to the height of the screen and laid out as three bands: the user, then the two ways out ("Close shift", "Logout"), then the entries (they scroll). Upstream let the menu grow past the bottom of a short tablet screen, and "Logout", the last entry, was then out of reach. The two top bands never scroll, so the way out is always on screen, and at the top. -->
		<div
			v-if="isOpen"
			@click="handleMenuItemClick"
			class="absolute end-0 mt-2 w-60 bg-white rounded-xl shadow-xl border border-gray-200 z-[250] flex flex-col overflow-hidden"
			style="max-height: calc(100vh - 5rem); max-height: calc(100dvh - 5rem)"
		>
			<!-- User Info Header -->
			<!-- //// Neoffice — the user band keeps its height: the dropdown is a column capped to the screen, and only the band of entries below it scrolls. -->
			<div class="flex-none px-4 py-3 border-b border-gray-100 flex items-center">
				<Avatar
					:image="profileImage"
					:name="userName"
					:initials="userInitials"
					size="md"
				/>
				<div class="flex-1 mx-2 min-w-0">
					<!-- //// Neoffice — on as many lines as it needs (upstream: cut): the one place that says it whole on a tablet. -->
					<p class="text-sm font-semibold text-gray-900 [overflow-wrap:anywhere]">{{ userName }}</p>
					<p v-if="profileName" class="text-xs text-gray-500 mt-0.5 truncate">
						{{ profileName }}
					</p>
				</div>
			</div>

			<!-- //// Neoffice — the appearance switch (System / Light / Dark) is the first row of the menu, right under the user (asked on 18.12.2026: it must be at the very top). It was the second to last row, under ten entries, and a cashier looking for the dark look did not find it. A band of its own that never scrolls, like the two ways out under it, so it is on screen whatever the height of the screen. -->
			<!-- //// Neoffice — the switch itself has no upstream equivalent: the till runs outside the NeoCockpit chrome and never receives the shared data-theme, so this writes the same neocockpit-colormode key the cockpit uses (3754fe8f, 2026-06-14). -->
			<div
				data-test="menu-appearance"
				class="flex-none border-b border-gray-100 px-4 py-2 flex items-center gap-3"
			>
				<svg
					class="w-5 h-5 text-gray-500"
					fill="none"
					stroke="currentColor"
					viewBox="0 0 24 24"
				>
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						stroke-width="2"
						d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"
					/>
				</svg>
				<span class="flex-1 text-sm text-gray-700">{{ __("Appearance") }}</span>
				<div class="flex items-center gap-0.5 rounded-lg bg-gray-100 p-0.5">
					<button
						v-for="m in colorModes"
						:key="m.value"
						@click.stop="applyColorMode(m.value)"
						:title="__(m.label)"
						class="flex h-7 w-7 items-center justify-center rounded-md transition-colors"
						:class="
							colorMode === m.value
								? 'bg-white text-gray-900 shadow-sm'
								: 'text-gray-500 hover:text-gray-700'
						"
					>
						<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								:d="m.icon"
							/>
						</svg>
					</button>
				</div>
			</div>

			<!-- //// Neoffice — the two ways out sit at the top, right under the user and the appearance row: closing the shift (the till page's `additional-actions`, "Clôturer la session") and "Logout". They were the last entries of a long menu, out of reach on a short screen; the scrolling band below holds everything else. -->
			<div
				v-if="showLogout || $slots['additional-actions']"
				class="flex-none border-b border-gray-100 py-1"
			>
				<slot name="additional-actions"></slot>
				<!-- //// Neoffice — the Logout button now sits in the top band, right under the user and beside « Close shift » (upstream puts it last). -->
				<button
					v-if="showLogout"
					@click="handleLogout"
					class="w-full text-start px-4 py-2.5 text-sm text-red-600 hover:bg-red-50 flex items-center gap-3 transition-colors"
				>
					<!-- //// Neoffice — the Logout icon is upstream's, moved up with its button. -->
					<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<!-- //// Neoffice — upstream's Logout icon path, moved up with its button. -->
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-width="2"
							d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
						/>
					</svg>
					<!-- //// Neoffice — no side margin: the label lines up with "Close Shift" and the entries under it. --><span
						>{{ __("Logout") }}</span
					>
				</button>
			</div>

			<!-- //// Neoffice — the scrolling band (see the dropdown above): every entry under the two ways out at the top. -->
			<div class="min-h-0 flex-1 overflow-y-auto overscroll-contain py-2">
				<!-- Menu Items -->
				<div class="py-1">
					<!-- //// Neoffice — the tasks between colleagues (neoffice_theme/tasks), first of the entries: on a phone or a tablet the management -->
					<!-- //// rail is hidden, and this is the only way to them. Shown to an account that has tasks (composables/useTasks.js). -->
					<button
						v-if="tasksOffered"
						@click="openTasks()"
						data-test="menu-tasks"
						class="w-full text-start px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-3 transition-colors"
					>
						<!-- //// Neoffice — a ticked box, the icon of the tasks in the till's rail -->
						<svg
							class="w-5 h-5 text-gray-600"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
							aria-hidden="true"
						>
							<!-- //// Neoffice — its two strokes -->
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M9 11l3 3L22 4M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11"
							/>
						</svg>
						<!-- //// Neoffice — its name, and how many are waited for today -->
						<span>{{ __("Tasks") }}</span>
						<span
							v-if="tasksWaited > 0"
							class="ms-auto text-xs bg-orange-500 text-gray-900 font-bold px-1.5 py-0.5 rounded-full"
						>
							{{ tasksWaited > 99 ? "99+" : tasksWaited }}
						</span>
					</button>
					<slot name="menu-items"></slot>
				</div>

				<!-- Divider -->
				<hr v-if="showDivider" class="my-2 border-gray-100" />

				<!-- //// Neoffice — re-indented one level, markup unchanged: upstream's Appearance / Language block now lives inside the scrolling band (see the marker above the band). -->
				<!-- Language Switcher -->
				<div>
					<hr class="my-2 border-gray-100" />
					<!-- //// Neoffice — re-indented one level, markup unchanged: upstream's Appearance / Language block now lives inside the scrolling band (see the marker above the band). -->
					<button
						@click.stop="showLanguageDropdown = !showLanguageDropdown"
						class="w-full text-start px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-3 transition-colors"
					>
						<!-- //// Neoffice — re-indented one level, markup unchanged: upstream's Appearance / Language block now lives inside the scrolling band (see the marker above the band). -->
						<svg
							class="w-5 h-5 text-gray-500"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<!-- //// Neoffice — re-indented one level, markup unchanged: upstream's Appearance / Language block now lives inside the scrolling band (see the marker above the band). -->
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M3 5h12M9 3v2m1.048 9.5A18.022 18.022 0 016.412 9m6.088 9h7M11 21l5-10 5 10M12.751 5C11.783 10.77 8.07 15.61 3 18.129"
							/>
						</svg>
						<!-- //// Neoffice — re-indented one level, markup unchanged: upstream's Appearance / Language block now lives inside the scrolling band (see the marker above the band). -->
						<span class="flex-1">{{ __("Language") }}</span>
						<div class="flex items-center gap-2">
							<img
								:src="supportedLocales[locale]?.flagUrlSvg"
								:alt="supportedLocales[locale]?.name"
								class="w-5 h-3.5 object-cover rounded-sm shadow-sm"
							/>
							<svg
								class="w-4 h-4 text-gray-400 transition-transform"
								:class="{ 'rotate-180': showLanguageDropdown }"
								fill="none"
								stroke="currentColor"
								viewBox="0 0 24 24"
							>
								<path
									stroke-linecap="round"
									stroke-linejoin="round"
									stroke-width="2"
									d="M19 9l-7 7-7-7"
								/>
							</svg>
						</div>
					</button>
					<!-- //// Neoffice — re-indented one level, markup unchanged: upstream's Appearance / Language block now lives inside the scrolling band (see the marker above the band). -->

					<!-- Language Dropdown -->
					<div v-if="showLanguageDropdown" class="bg-gray-50 border-t border-gray-100">
						<button
							v-for="(config, code) in supportedLocales"
							:key="code"
							@click.stop="handleLanguageChange(code)"
							class="w-full text-start px-4 py-2.5 text-sm flex items-center gap-3 transition-colors"
							:class="
								locale === code
									? 'bg-blue-50 text-blue-700'
									: 'text-gray-600 hover:bg-gray-100'
							"
						>
							<img
								:src="config.flagUrlSvg"
								:alt="config.name"
								class="w-5 h-3.5 object-cover rounded-sm shadow-sm ms-6"
							/>
							<span class="flex-1">{{ config.nativeName }}</span>
							<svg
								v-if="locale === code"
								class="w-4 h-4 text-blue-600"
								fill="currentColor"
								viewBox="0 0 20 20"
							>
								<path
									fill-rule="evenodd"
									d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
									clip-rule="evenodd"
								/>
							</svg>
						</button>
					</div>
				</div>
				<!-- //// Neoffice — closes the scrolling band opened above: upstream's dropdown had no band, its entries sat directly in the dropdown. -->
			</div>
		</div>
	</div>
</template>

<script setup>
import { computed, h, onMounted, onUnmounted, ref, watch } from "vue";
import { useLocale } from "@/composables/useLocale";
//// Neoffice — the shared colour mode (task 38a-2, ruling 131)
import { applyColorMode as sharedApplyColorMode, readColorMode } from "@/utils/colorMode";
//// Neoffice — the tasks between colleagues, whose drawer is the theme's (neoffice_theme/tasks)
import { useTasks } from "@/composables/useTasks";

// Avatar Sub-component
const Avatar = (props) => {
	//// Neoffice — formatting only, no behaviour change: Biome rewrote this h() call across 20
	//// lines during the whole-source formatter pass (458d81a9, 2026-03-20 "remove BrainWise
	//// branding, add restaurant mode, and code formatting"). The Avatar itself is upstream's.
	const sizeClass = props.size === "sm" ? "w-9 h-9" : "w-10 h-10";
	//// Neoffice — white initials on the clay 500..600 gradient were 3.6:1; clay 600..700 hold 5.2:1 or more (neoffice-maintenance#3222).
	const bgClass = props.image ? "bg-gray-200" : "bg-gradient-to-br from-blue-600 to-blue-700";

	return h(
		"div",
		{
			class: `${sizeClass} rounded-full flex items-center justify-center shadow-md overflow-hidden flex-shrink-0 ${bgClass}`,
		},
		[
			props.image
				? h("img", {
						src: props.image,
						alt: props.name,
						class: "w-full h-full object-cover",
				  })
				: h("span", { class: "text-sm font-bold text-white" }, props.initials),
		]
	);
};

const { locale, supportedLocales, changeLocale } = useLocale();
//// Neoffice — whether this account has tasks, how many wait today, and the way to them
const { offered: tasksOffered, waited: tasksWaited, openTasks } = useTasks();

const props = defineProps({
	userName: {
		type: String,
		required: true,
	},
	//// Neoffice — a sign of the header needs the room of the name, on what is narrower than a laptop (27.12.2026)
	nameGivesWay: {
		type: Boolean,
		default: false,
	},
	profileName: {
		type: String,
		default: null,
	},
	profileImage: {
		type: String,
		default: null,
	},
	showLogout: {
		type: Boolean,
		default: true,
	},
	showDivider: {
		type: Boolean,
		default: true,
	},
});

const emit = defineEmits(["logout", "menu-opened", "menu-closed"]);

const menuRef = ref(null);
const isOpen = ref(false);
const showLanguageDropdown = ref(false);

//// Neoffice — colour-mode plumbing with no upstream counterpart. It mirrors the NeoCockpit
//// toggle (localStorage neocockpit-colormode plus theme_active for other open surfaces) and
//// also writes Frappe's native User.desk_theme through frappe.client.set_value, because the
//// desk reads that from boot as authoritative on a fresh load; switch_theme would write the
//// row but leave the boot cache stale, so the choice would not survive a reload (3754fe8f
//// 2026-06-14, c83a22ce 2026-06-15 "persist User.desk_theme on theme change").
// Appearance / colour mode (System / Light / Dark). POS runs without the
// NeoCockpit chrome, so it never receives the shared data-theme attribute;
// drive it here, synced via the same `neocockpit-colormode` localStorage key
// used by the cockpit so the till matches the rest of the product.
const colorModes = [
	{
		value: "system",
		label: "System",
		icon: "M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z",
	},
	{
		value: "light",
		label: "Light",
		icon: "M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z",
	},
	{
		value: "dark",
		label: "Dark",
		icon: "M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z",
	},
];
const colorMode = ref("system");
//// Neoffice — the body moved to utils/colorMode.js (NeoResto lot 1, task 38a-2, ruling 131): the theme button of the kitchen and runner screens and
//// main.js use the same function, so that the three cannot drift. The user menu still persists the desk theme (`User.desk_theme`) as it always did.
function applyColorMode(mode) {
	colorMode.value = mode;
	sharedApplyColorMode(mode, { persistDeskTheme: true });
}

const userInitials = computed(() => {
	const parts = (props.userName || "").split(" ").filter(Boolean);
	if (parts.length >= 2) {
		return (parts[0][0] + parts[1][0]).toUpperCase();
	}
	return (props.userName || "U").substring(0, 2).toUpperCase() || "U";
});

// Watch isOpen and emit events
watch(isOpen, (newValue) => {
	if (newValue) {
		emit("menu-opened");
	} else {
		emit("menu-closed");
		showLanguageDropdown.value = false;
	}
});

function handleMenuItemClick() {
	isOpen.value = false;
}

function handleLogout() {
	isOpen.value = false;
	emit("logout");
}

async function handleLanguageChange(code) {
	if (code === locale.value) {
		return;
	}
	isOpen.value = false;
	await changeLocale(code);
}

function handleClickOutside(event) {
	if (isOpen.value && menuRef.value && !menuRef.value.contains(event.target)) {
		isOpen.value = false;
	}
}

onMounted(() => {
	//// Neoffice — the POS runs standalone, outside the NeoCockpit chrome, so it never receives
	//// the shared data-theme the rest of Neoffice is themed by. It adopts the saved
	//// neocockpit-colormode on startup instead, and the user menu carries a System/Light/Dark
	//// switch. Upstream POSNext has no theme concept. (3754fe8f, 2026-06-14 "appearance
	//// (System/Light/Dark) switch in the user menu"; c83a22ce persists User.desk_theme so a
	//// fresh desk load matches what the cashier chose.)
	// adopt the saved colour mode on startup so the till follows the product theme
	//// Neoffice — read through the shared helper (task 38a-2, ruling 131)
	colorMode.value = readColorMode();
	//// Neoffice — adopting the saved mode at start only paints it: it wrote the user's `User.desk_theme` (an ORM write, on_update and a Version) at EVERY load of the till, for a value
	//// the user had not just chosen, and wrote over the desk's own choice with the till's device mode (maintenance#2929, the audit of 18.11). A choice made in this menu still writes it.
	sharedApplyColorMode(colorMode.value, { persistDeskTheme: false });
	document.addEventListener("click", handleClickOutside);
});

onUnmounted(() => {
	document.removeEventListener("click", handleClickOutside);
});
</script>

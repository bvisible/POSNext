<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The menus (formulas at a fixed price) edited at the till, from the card editor
	     (product owner, 13.12.2026: « modifier le menu depuis la caisse », « un menu par jour configuré pour la semaine »). A drawer at the right, like
	     the other wide windows: the menus as tabs, the fields of the one open (name, price, on or off, dates), its courses and their dishes, and for each
	     dish the days of the week it is offered (no day lit: every day), so that a menu of the day is set up once for the week and the till shows the
	     dishes of today. One scroll for the window; the ink button saves. A menu is taken away at the foot: deleted when it was never sold, else put away, switched off and off the cards (the tickets name it; asked on 24.12.2026). -->
	<div
		data-test="menu-editor"
		role="dialog"
		aria-modal="true"
		:aria-label="__('Menus')"
		class="fixed inset-0 z-[320] flex justify-end bg-black/40"
		@click.self="close"
		@keydown.esc.stop="close"
	>
		<div
			class="flex h-full w-full max-w-[760px] flex-col bg-[#FFFDF8] dark:bg-[#14161b] text-[#141414] dark:text-ds-paper shadow-xl sm:m-3 sm:h-[calc(100%-1.5rem)] sm:rounded-[16px]"
		>
			<div class="flex shrink-0 items-start justify-between gap-3 px-5 pb-3 pt-4">
				<div class="min-w-0">
					<p
						class="m-0 text-[13px] font-bold uppercase leading-snug tracking-wide text-[#524B41] dark:text-ds-sand-300"
					>
						{{ __("Restaurant Cards") }}
					</p>
					<h2
						class="m-0 text-[20px] font-bold leading-tight text-[#141414] dark:text-ds-paper"
					>
						{{ __("Menus") }}
					</h2>
					<p
						data-test="menu-today"
						class="m-0 mt-0.5 text-[13px] leading-snug text-[#524B41] dark:text-ds-sand-300"
					>
						{{ __("Today: {0}", [dayLabel(today)]) }}
					</p>
				</div>
				<button
					type="button"
					data-test="menu-close"
					class="h-9 w-9 shrink-0 rounded-[10px] text-[#524B41] dark:text-ds-sand-300 hover:bg-black/5 dark:hover:bg-[rgba(255,251,245,0.10)]"
					:aria-label="__('Close')"
					@click="close"
				>
					<svg
						class="mx-auto h-5 w-5"
						fill="none"
						stroke="currentColor"
						viewBox="0 0 24 24"
					>
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-width="2"
							d="M6 18L18 6M6 6l12 12"
						/>
					</svg>
				</button>
			</div>

			<!-- The menus as tabs: a menu that is off carries a grey dot; the tabs wait while a draft has changes -->
			<div
				class="flex shrink-0 flex-nowrap items-center gap-2 overflow-x-auto border-b border-black/10 dark:border-[rgba(255,251,245,0.14)] px-5 pb-3"
			>
				<button
					v-for="menu in menus"
					:key="menu.name"
					type="button"
					data-test="menu-chip"
					:data-selected="draft.name === menu.name || null"
					:disabled="changed && draft.name !== menu.name"
					:title="
						changed && draft.name !== menu.name
							? __('Save or cancel your changes first')
							: menu.menu_name
					"
					:class="[
						'inline-flex h-9 max-w-[220px] shrink-0 items-center gap-1.5 rounded-[10px] border px-3 text-[14px] font-medium touch-manipulation disabled:opacity-40',
						draft.name === menu.name
							? 'border-[#141414] bg-[#141414] text-[#FFFDF8] dark:border-ds-paper dark:bg-ds-paper dark:text-ds-ink'
							: 'border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white text-[#141414] dark:text-ds-paper hover:bg-black/5 dark:hover:bg-[rgba(255,251,245,0.10)]',
					]"
					@click="select(menu)"
				>
					<span
						:class="[
							'h-2 w-2 shrink-0 rounded-full',
							menu.is_active ? 'bg-[#F55D1A]' : 'bg-gray-300',
						]"
						aria-hidden="true"
					/>
					<span class="truncate">{{ menu.menu_name }}</span>
				</button>
				<button
					type="button"
					data-test="menu-new"
					:disabled="changed && !isNew"
					class="inline-flex h-9 shrink-0 items-center rounded-[10px] border border-dashed border-black/30 dark:border-[rgba(255,251,245,0.24)] px-3 text-[14px] font-medium text-[#141414] dark:text-ds-paper touch-manipulation hover:bg-black/5 dark:hover:bg-[rgba(255,251,245,0.10)] disabled:opacity-40"
					@click="startNew"
				>
					+ {{ __("New menu") }}
				</button>
			</div>

			<div class="min-h-0 flex-1 overflow-y-auto px-5 py-4">
				<p v-if="loading" class="m-0 text-[14px] text-[#524B41] dark:text-ds-sand-300">
					{{ __("Loading...") }}
				</p>
				<p
					v-else-if="loadFailed"
					data-test="menu-load-failed"
					class="m-0 text-[14px] text-red-700 dark:text-ds-danger"
				>
					{{ __("Failed to load the menus") }}
				</p>
				<p
					v-else-if="menus.length === 0 && !isNew"
					data-test="menu-none"
					class="m-0 text-[14px] text-[#524B41] dark:text-ds-sand-300"
				>
					{{ __("No menu yet. Create the first one.") }}
				</p>

				<template v-else>
					<!-- //// Neoffice — on or off is what one comes for most: it stands first, before the name (asked on 24.12.2026: « activer des menus de manière pratique ») -->
					<label class="mb-3 flex items-center gap-2 text-[15px] font-medium text-[#141414] dark:text-ds-paper">
						<input v-model="draft.is_active" data-test="menu-active" type="checkbox" class="h-5 w-5" />
						{{ __("Offered at the till") }}
					</label>
					<div class="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_140px]">
						<label class="block">
							<span
								class="mb-1 block text-[13px] font-bold text-[#524B41] dark:text-ds-sand-300"
								>{{ __("Name") }}</span
							>
							<input
								v-model="draft.menu_name"
								data-test="menu-name"
								maxlength="140"
								:disabled="!isNew"
								:title="
									isNew
										? ''
										: __(
												'A menu keeps its name: create another menu to use another name.'
										  )
								"
								class="h-10 w-full rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white px-3 text-[15px] disabled:bg-black/5 disabled:text-[#524B41] dark:disabled:bg-[rgba(255,251,245,0.10)] dark:disabled:text-ds-sand-300"
							/>
						</label>
						<label class="block">
							<span
								class="mb-1 block text-[13px] font-bold text-[#524B41] dark:text-ds-sand-300"
								>{{ __("Price") }}</span
							>
							<input
								v-model="draft.price"
								data-test="menu-price"
								type="number"
								min="0"
								step="0.05"
								inputmode="decimal"
								class="h-10 w-full rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white px-3 text-[15px] tabular-nums"
							/>
						</label>
					</div>

					<label class="mt-3 block">
						<span
							class="mb-1 block text-[13px] font-bold text-[#524B41] dark:text-ds-sand-300"
							>{{ __("Description") }}</span
						>
						<input
							v-model="draft.description"
							data-test="menu-description"
							maxlength="500"
							class="h-10 w-full rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white px-3 text-[15px]"
						/>
					</label>

					<!-- //// Neoffice — the kind of the menu (layer 1 of the gastro menus, 13.12.2026): of the day, or of the card (one price per guest, a page of its own at the till) -->
					<div class="mt-3" role="radiogroup" :aria-label="__('Kind of menu')">
						<span
							class="mb-1 block text-[13px] font-bold text-[#524B41] dark:text-ds-sand-300"
							>{{ __("Kind of menu") }}</span
						>
						<div class="inline-flex gap-2">
							<button
								v-for="kind in KINDS"
								:key="kind.card ? 'card' : 'day'"
								type="button"
								role="radio"
								:aria-checked="draft.is_card_menu === kind.card"
								:data-test="kind.card ? 'menu-kind-card' : 'menu-kind-day'"
								:title="kind.hint()"
								:class="[
									'h-10 rounded-[10px] border px-4 text-[14px] font-medium',
									draft.is_card_menu === kind.card
										? 'border-[#141414] bg-[#141414] text-[#FFFDF8] dark:border-ds-paper dark:bg-ds-paper dark:text-ds-ink'
										: 'border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white text-[#141414] dark:text-ds-paper hover:bg-black/5 dark:hover:bg-[rgba(255,251,245,0.10)]',
								]"
								@click="draft.is_card_menu = kind.card"
							>
								{{ kind.label() }}
							</button>
						</div>
					</div>

					<div class="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
						<label class="block">
							<span
								class="mb-1 block text-[13px] font-bold text-[#524B41] dark:text-ds-sand-300"
								>{{ __("From") }}</span
							>
							<input
								v-model="draft.available_from"
								data-test="menu-from"
								type="date"
								class="h-10 w-full rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white px-3 text-[15px]"
							/>
						</label>
						<label class="block">
							<span
								class="mb-1 block text-[13px] font-bold text-[#524B41] dark:text-ds-sand-300"
								>{{ __("Until") }}</span
							>
							<input
								v-model="draft.available_to"
								data-test="menu-until"
								type="date"
								class="h-10 w-full rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white px-3 text-[15px]"
							/>
						</label>
					</div>
					<p
						class="m-0 mt-1 text-[13px] leading-snug text-[#524B41] dark:text-ds-sand-300"
					>
						{{ __("Leave the dates empty: the menu has no limit.") }}
					</p>
					<!-- //// Neoffice — when the menu is served and by how many guests at least (layer 2 of the gastro menus, 13.12.2026): empty is every day, every hour, any number of guests -->
					<div class="mt-3" data-test="menu-served">
						<span
							class="mb-1 block text-[13px] font-bold text-[#524B41] dark:text-ds-sand-300"
							>{{ __("Served on") }}</span
						>
						<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
							<div
								class="flex items-center gap-1"
								role="group"
								:aria-label="__('Days of the week')"
							>
								<button
									v-for="day in WEEK"
									:key="day"
									type="button"
									:data-test="`menu-day-${day}`"
									:aria-pressed="draft.days.includes(day)"
									:title="dayLabel(day)"
									:class="[
										'h-8 min-w-[34px] rounded-[8px] border px-1 text-[12px] font-bold touch-manipulation',
										draft.days.includes(day)
											? 'border-[#141414] bg-[#141414] text-[#FFFDF8] dark:border-ds-paper dark:bg-ds-paper dark:text-ds-ink'
											: 'border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white text-[#524B41] dark:text-ds-sand-300 hover:bg-black/5 dark:hover:bg-[rgba(255,251,245,0.10)]',
									]"
									@click="draft.days = toggleDay(draft.days, day)"
								>
									{{ dayLabel(day) }}
								</button>
							</div>
							<span
								data-test="menu-days-label"
								class="text-[12px] text-[#524B41] dark:text-ds-sand-300"
								>{{ daysLabel(draft.days) }}</span
							>
						</div>
						<div class="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
							<label class="block">
								<span
									class="mb-1 block text-[13px] font-bold text-[#524B41] dark:text-ds-sand-300"
									>{{ __("From hour") }}</span
								>
								<input
									v-model="draft.served_from"
									data-test="menu-served-from"
									type="time"
									class="h-10 w-full rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white px-3 text-[15px]"
								/>
							</label>
							<label class="block">
								<span
									class="mb-1 block text-[13px] font-bold text-[#524B41] dark:text-ds-sand-300"
									>{{ __("Until hour") }}</span
								>
								<input
									v-model="draft.served_to"
									data-test="menu-served-to"
									type="time"
									class="h-10 w-full rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white px-3 text-[15px]"
								/>
							</label>
							<label class="block">
								<span
									class="mb-1 block text-[13px] font-bold text-[#524B41] dark:text-ds-sand-300"
									>{{ __("Fewest guests") }}</span
								>
								<!-- //// Neoffice — a text field with a numeric keypad, not a number field: a number field hands back nothing for what is typed wrong, and the menu was saved with no minimum (gastro menus, layer 2, tester, 13.12.2026) -->
								<input
									v-model="draft.min_guests"
									data-test="menu-min-guests"
									type="text"
									inputmode="numeric"
									maxlength="3"
									:placeholder="__('Any number')"
									class="h-10 w-full rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white px-3 text-[15px]"
								/>
							</label>
						</div>
						<!-- //// Neoffice — how many of the menu the kitchen makes in a service, to start from; the till can say another number or add menus during the service (21.12.2026) -->
						<label class="mt-3 block max-w-[240px]">
							<span class="mb-1 block text-[13px] font-bold text-[#524B41] dark:text-ds-sand-300">{{ __("Menus per service") }}</span>
							<input
								v-model="draft.portions_per_service"
								data-test="menu-per-service"
								type="text"
								inputmode="numeric"
								maxlength="6"
								:placeholder="__('Any number')"
								class="h-10 w-full rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white px-3 text-[15px]"
							/>
						</label>
						<p
							class="m-0 mt-1 text-[13px] leading-snug text-[#524B41] dark:text-ds-sand-300"
						>
							{{
								__(
									"Leave the days and the hours empty: the menu is served every day, at every hour. With fewer guests than the minimum, the till warns and still lets the order through."
								)
							}}
						</p>
					</div>

					<!-- //// Neoffice — a menu reaches the till only by a row of a card: the card being edited holds it, or does not. Unticked, it leaves the card (asked on 24.12.2026; the box was shut) -->
					<label
						v-if="card"
						class="mt-3 flex items-center gap-2 text-[15px] font-medium text-[#141414] dark:text-ds-paper"
					>
						<input
							v-model="draft.on_card"
							data-test="menu-on-card"
							type="checkbox"
							class="h-5 w-5"
						/>
						{{ __("On the card {0}", [card]) }}
					</label>

					<!-- //// Neoffice — what the menu says when a guest wants another dish than those of its courses (layer 3b, 14.12.2026) -->
					<div
						class="mt-4"
						role="radiogroup"
						:aria-label="__('A guest wants another dish')"
						data-test="menu-dish-change"
					>
						<span
							class="mb-1.5 block text-[14px] font-bold text-[#141414] dark:text-ds-paper"
							>{{ __("A guest wants another dish") }}</span
						>
						<div class="flex flex-wrap gap-2">
							<button
								v-for="choice in DISH_CHANGES"
								:key="choice.value"
								type="button"
								role="radio"
								:aria-checked="draft.dish_change === choice.value"
								data-test="menu-dish-change-choice"
								:class="[
									'h-10 rounded-[10px] border px-4 text-[14px] font-medium',
									draft.dish_change === choice.value
										? 'border-[#141414] bg-[#141414] text-[#FFFDF8] dark:border-ds-paper dark:bg-ds-paper dark:text-ds-ink'
										: 'border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white text-[#141414] dark:text-ds-paper hover:bg-black/5 dark:hover:bg-[rgba(255,251,245,0.10)]',
								]"
								@click="draft.dish_change = choice.value"
							>
								{{ choice.label() }}
							</button>
						</div>
					</div>

					<h3 class="m-0 mt-5 text-[16px] font-bold text-[#141414] dark:text-ds-paper">
						{{ __("Courses and dishes") }}
					</h3>
					<p
						class="m-0 mt-0.5 text-[13px] leading-snug text-[#524B41] dark:text-ds-sand-300"
					>
						{{
							__(
								"Light the days a dish is offered. No day lit: the dish is offered every day."
							)
						}}
					</p>

					<div
						v-for="(course, index) in draft.courses"
						:key="index"
						data-test="menu-course"
						class="mt-3 rounded-[12px] border border-black/10 dark:border-[rgba(255,251,245,0.14)] bg-white p-3"
					>
						<div class="flex items-center gap-2">
							<span
								class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#141414] dark:bg-ds-paper text-[12px] font-bold text-[#FFFDF8] dark:text-ds-ink"
								>{{ index + 1 }}</span
							>
							<input
								v-model="course.course_name"
								data-test="course-name"
								list="menu-course-names"
								maxlength="140"
								:placeholder="__('Course name (Starter, Main, Dessert)')"
								class="h-9 min-w-0 flex-1 rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white px-3 text-[15px] font-medium"
							/>
							<button
								type="button"
								data-test="course-up"
								:disabled="index === 0"
								:aria-label="__('Move up')"
								:title="__('Move up')"
								class="h-9 w-9 rounded-[10px] text-[#524B41] dark:text-ds-sand-300 hover:bg-black/5 dark:hover:bg-[rgba(255,251,245,0.10)] disabled:opacity-30"
								@click="moveCourse(draft, index, -1)"
							>
								↑
							</button>
							<button
								type="button"
								data-test="course-down"
								:disabled="index === draft.courses.length - 1"
								:aria-label="__('Move down')"
								:title="__('Move down')"
								class="h-9 w-9 rounded-[10px] text-[#524B41] dark:text-ds-sand-300 hover:bg-black/5 dark:hover:bg-[rgba(255,251,245,0.10)] disabled:opacity-30"
								@click="moveCourse(draft, index, 1)"
							>
								↓
							</button>
							<button
								type="button"
								data-test="course-remove"
								:aria-label="__('Remove the course')"
								:title="__('Remove the course')"
								class="h-9 w-9 rounded-[10px] text-red-700 dark:text-ds-danger hover:bg-red-50 dark:hover:bg-[rgba(255,99,105,0.14)]"
								@click="removeCourse(draft, index)"
							>
								✕
							</button>
						</div>

						<!-- //// Neoffice — the dishes each guest takes in the course (layer 1 of the gastro menus): a course with one dish is served to everyone -->
						<div
							class="mt-2 flex items-center gap-2 text-[13px] text-[#524B41] dark:text-ds-sand-300"
						>
							<span
								v-if="course.items.length < 2"
								data-test="course-served-to-all"
								:title="__('Add a second dish to let each guest choose.')"
								class="rounded-full bg-black/5 dark:bg-[rgba(255,251,245,0.10)] px-2.5 py-0.5 font-medium"
								>{{ __("Served to everyone") }}</span
							>
							<template v-else>
								<span>{{ __("Each guest takes") }}</span>
								<button
									type="button"
									data-test="course-choose-less"
									:disabled="(course.choose || 1) <= 1"
									:aria-label="__('Fewer dishes')"
									class="h-7 w-7 rounded-[8px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] text-[#141414] dark:text-ds-paper disabled:opacity-30"
									@click="setChoose(course, (course.choose || 1) - 1)"
								>
									−
								</button>
								<span
									data-test="course-choose"
									class="w-5 text-center text-[15px] font-bold tabular-nums text-[#141414] dark:text-ds-paper"
									>{{ course.choose || 1 }}</span
								>
								<button
									type="button"
									data-test="course-choose-more"
									:disabled="(course.choose || 1) >= course.items.length"
									:aria-label="__('More dishes')"
									class="h-7 w-7 rounded-[8px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] text-[#141414] dark:text-ds-paper disabled:opacity-30"
									@click="setChoose(course, (course.choose || 1) + 1)"
								>
									+
								</button>
								<span>{{ __("of {0} dishes", [course.items.length]) }}</span>
							</template>
						</div>

						<div
							v-for="(dish, dishIndex) in course.items"
							:key="dish.item"
							data-test="dish-row"
							class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-black/5 dark:border-[rgba(255,251,245,0.14)] pt-2"
						>
							<span
								class="min-w-[140px] flex-1 break-words text-[15px] text-[#141414] dark:text-ds-paper"
								:title="dish.item_name"
								>{{ dish.item_name }}</span
							>
							<!-- //// Neoffice — the recipe behind this dish (22.12.2026): what it says at a glance (written and priced, to link, none), and the drawer where it is read, written or taken from the free library -->
							<button
								v-if="overviewRead"
								type="button"
								data-test="dish-recipe"
								:data-tone="chipOfDish(dish).tone"
								:class="[
									'h-8 max-w-[260px] truncate rounded-[8px] border-[1.5px] px-2 text-[12.5px] font-bold',
									CHIP_TONES[chipOfDish(dish).tone],
								]"
								:title="chipOfDish(dish).text"
								@click="recipeOf = dish.item"
							>
								{{ chipOfDish(dish).text }}
							</button>
							<!-- //// Neoffice — the portions the kitchen makes of this dish, set where the dish is (asked at the till 18.12.2026: the menu lost what the card buttons have). -->
							<button
								type="button"
								data-test="dish-portions-toggle"
								:aria-expanded="portionsOpen === dish.item"
								class="rounded-[8px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] px-2 py-1 text-[13px] font-medium text-[#141414] dark:text-ds-paper"
								@click="portionsOpen = portionsOpen === dish.item ? null : dish.item"
							>
								{{ __("Portions") }}
							</button>
							<ItemPortionsSection
								v-if="portionsOpen === dish.item"
								:item-code="dish.item"
								auto-save
								data-test="dish-portions"
								class="basis-full"
							/>
							<!-- //// Neoffice — what a guest pays more than the menu for this dish (gastro menus, layer 3, 13.12.2026); a dish served to everyone has none -->
							<!-- //// Neoffice — a text field, read by amountOf: a number field gave « 1e » as empty and the supplement was saved as none. It stays when a value is left on a dish that became the only one of its course, so that the manager can clear it (tester, 14.12.2026) -->
							<span
								v-if="course.items.length > 1 || String(dish.supplement ?? '') !== ''"
								class="flex items-center gap-1 text-[14px] text-[#141414] dark:text-ds-paper"
								>+
							<input
								v-model="dish.supplement"
								data-test="dish-supplement"
								type="text"
								inputmode="decimal"
								:placeholder="__('Supplement')"
								:aria-label="__('Supplement')"
								:title="
									__(
										'What a guest pays more than the price of the menu when he takes this dish.'
									)
								"
								class="h-8 w-[104px] rounded-[8px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white dark:bg-transparent px-2 text-right text-[14px] text-[#141414] dark:text-ds-paper"
							/></span>
							<div
								class="flex items-center gap-1"
								role="group"
								:aria-label="__('Days of the week')"
							>
								<button
									v-for="day in WEEK"
									:key="day"
									type="button"
									:data-test="`dish-day-${day}`"
									:aria-pressed="dish.days.includes(day)"
									:title="dayLabel(day)"
									:class="[
										'h-8 min-w-[34px] rounded-[8px] border px-1 text-[12px] font-bold touch-manipulation',
										dish.days.includes(day)
											? 'border-[#141414] bg-[#141414] text-[#FFFDF8] dark:border-ds-paper dark:bg-ds-paper dark:text-ds-ink'
											: 'border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white text-[#524B41] dark:text-ds-sand-300 hover:bg-black/5 dark:hover:bg-[rgba(255,251,245,0.10)]',
										day === today && !dish.days.includes(day)
											? 'ring-1 ring-[#F55D1A]'
											: '',
									]"
									@click="dish.days = toggleDay(dish.days, day)"
								>
									{{ dayLabel(day) }}
								</button>
							</div>
							<span
								data-test="dish-days-label"
								class="w-[92px] text-[12px] text-[#524B41] dark:text-ds-sand-300"
								>{{ daysLabel(dish.days) }}</span
							>
							<button
								type="button"
								data-test="dish-remove"
								:aria-label="__('Remove the dish')"
								:title="__('Remove the dish')"
								class="h-8 w-8 rounded-[8px] text-red-700 dark:text-ds-danger hover:bg-red-50 dark:hover:bg-[rgba(255,99,105,0.14)]"
								@click="removeDish(course, dishIndex)"
							>
								✕
							</button>
						</div>

						<div class="relative mt-2">
							<!-- //// Neoffice — added (18.12.2026, asked at the till): the course names already used by the restaurant's menus are offered while typing, and a dish name that matches no article for sale says so instead of staying silent -->
							<datalist id="menu-course-names">
								<option v-for="name in knownCourseNames" :key="name" :value="name" />
							</datalist>
							<input
								v-model="finder.text[index]"
								data-test="dish-search"
								:placeholder="__('Add a dish: type its name')"
								class="h-9 w-full rounded-[10px] border border-dashed border-black/30 dark:border-[rgba(255,251,245,0.24)] bg-white px-3 text-[14px]"
								@focus="finder.course = index"
								@input="search(index)"
							/>
							<p
								v-if="finder.course === index && finder.searched && finder.results.length === 0"
								data-test="dish-no-match"
								class="mt-1 text-[13px] text-[#524B41] dark:text-ds-sand-300"
							>
								{{ __("No article for sale matches. A dish is an article of the catalogue: create it first.") }}
							</p>
							<!-- //// Neoffice — the other way, from a recipe to a dish sold (22.12.2026): a recipe the restaurant has becomes the dish, with its family and its price, and goes on the course -->
							<div
								v-if="finder.course === index && finder.searched && finder.results.length === 0 && finder.recipes.length"
								data-test="dish-from-recipe"
								class="mt-1 rounded-[10px] border border-black/10 dark:border-[rgba(255,251,245,0.14)] bg-white dark:bg-transparent p-2 text-[13px]"
							>
								<p class="m-0 mb-1 font-bold">{{ __("A recipe of the restaurant can become the dish:") }}</p>
								<div v-for="found in finder.recipes" :key="found.name" class="flex items-center gap-2 py-0.5">
									<span class="min-w-0 flex-1 truncate">{{ found.recipe }}</span>
									<button
										type="button"
										data-test="dish-from-recipe-pick"
										class="h-7 rounded-[8px] border border-black/20 dark:border-[rgba(255,251,245,0.24)] px-2 font-bold"
										@click="startMaking(found, index)"
									>
										{{ __("Make the dish") }}
									</button>
								</div>
							</div>
							<div
								v-if="making.recipe && making.course === index"
								data-test="dish-making"
								class="mt-1 flex flex-wrap items-center gap-2 rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.24)] bg-white dark:bg-transparent p-2 text-[13px]"
							>
								<b class="min-w-0 basis-full">{{ __("The dish «{0}»", [making.recipe.recipe]) }}</b>
								<select
									v-model="making.family"
									data-test="dish-making-family"
									:aria-label="__('Family of the dish')"
									class="h-8 min-w-[160px] flex-1 rounded-[8px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white dark:bg-transparent px-2 py-0 text-[14px]"
								>
									<option value="" disabled>{{ __("Family of the dish") }}</option>
									<option v-for="family in families" :key="family.name" :value="family.name">
										{{ family.name }}
									</option>
								</select>
								<input
									v-model="making.price"
									data-test="dish-making-price"
									type="text"
									inputmode="decimal"
									:placeholder="__('Selling price')"
									:aria-label="__('Selling price')"
									class="h-8 w-[110px] rounded-[8px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white dark:bg-transparent px-2 text-end"
								/>
								<button
									type="button"
									data-test="dish-making-go"
									:disabled="!making.family || making.busy"
									class="h-8 rounded-[8px] bg-[#141414] dark:bg-ds-paper px-3 font-bold text-[#FFFDF8] dark:text-ds-ink disabled:opacity-40"
									@click="makeDish(course, index)"
								>
									{{ __("Make the dish") }}
								</button>
							</div>
							<div
								v-if="finder.course === index && finder.results.length > 0"
								data-test="dish-results"
								class="absolute inset-x-0 top-full z-10 mt-1 rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white shadow-lg"
							>
								<button
									v-for="found in finder.results"
									:key="found.item"
									type="button"
									data-test="dish-result"
									class="flex w-full items-center justify-between gap-2 px-3 py-2 text-start text-[14px] hover:bg-black/5 dark:hover:bg-[rgba(255,251,245,0.10)]"
									@click="pickDish(course, index, found)"
								>
									<span class="truncate">{{ found.item_name }}</span>
									<span
										class="shrink-0 text-[12px] text-[#524B41] dark:text-ds-sand-300"
										>{{ found.item_group }}</span
									>
								</button>
							</div>
						</div>
					</div>

					<button
						type="button"
						data-test="course-add"
						:disabled="draft.courses.length >= MOST_COURSES"
						class="mt-3 inline-flex h-9 items-center rounded-[10px] border border-dashed border-black/30 dark:border-[rgba(255,251,245,0.24)] px-3 text-[14px] font-medium text-[#141414] dark:text-ds-paper touch-manipulation hover:bg-black/5 dark:hover:bg-[rgba(255,251,245,0.10)] disabled:opacity-40"
						@click="addCourse(draft)"
					>
						+ {{ __("Add a course") }}
					</button>
				</template>
			</div>

			<div
				class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-black/10 dark:border-[rgba(255,251,245,0.14)] px-5 py-3"
			>
				<p
					v-if="problem && changed"
					data-test="menu-problem"
					class="m-0 min-w-0 flex-1 text-[13px] leading-snug text-red-700 dark:text-ds-danger"
				>
					{{ problemText }}
				</p>
				<!-- //// Neoffice — a menu nobody wants any more (asked on 24.12.2026): the first press asks, the second does it -->
				<div v-else class="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
					<button
						v-if="removable && !removing"
						type="button"
						data-test="menu-remove"
						:title="saved.sold ? __('It was sold: the tickets name it. It leaves the till and the cards, and can be switched on again.') : ''"
						class="text-[14px] text-[#524B41] underline-offset-2 hover:text-red-700 hover:underline dark:text-ds-sand-300 dark:hover:text-ds-danger"
						@click="removing = true"
					>
						{{ saved.sold ? __("Put this menu away") : __("Delete this menu") }}
					</button>
					<template v-else-if="removable">
						<button
							type="button"
							data-test="menu-remove-sure"
							:disabled="saving"
							class="h-10 rounded-[10px] border border-red-700 px-4 text-[15px] font-bold text-red-700 hover:bg-red-50 disabled:opacity-40 dark:border-ds-danger dark:text-ds-danger dark:hover:bg-[rgba(255,251,245,0.10)]"
							@click="removeMenu"
						>
							{{ saved.sold ? __("Yes, put away") : __("Yes, delete") }}
						</button>
						<button
							type="button"
							data-test="menu-remove-no"
							class="h-10 rounded-[10px] px-3 text-[15px] font-medium text-[#141414] hover:bg-black/5 dark:text-ds-paper dark:hover:bg-[rgba(255,251,245,0.10)]"
							@click="removing = false"
						>
							{{ __("No") }}
						</button>
					</template>
				</div>
				<div class="flex shrink-0 items-center gap-2">
					<!-- //// Neoffice — what the menu needs from the shops, from the recipes of its dishes (22.12.2026): worked out for so many guests, then put on the shopping list -->
					<button
						v-if="saved?.name && overviewRead"
						type="button"
						data-test="menu-shopping-open"
						:disabled="changed"
						:title="changed ? __('Save the menu first.') : ''"
						class="h-10 rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white dark:bg-transparent px-4 text-[15px] font-medium text-[#141414] dark:text-ds-paper hover:bg-black/5 dark:hover:bg-[rgba(255,251,245,0.10)] disabled:opacity-40"
						@click="shoppingOpen = true"
					>
						{{ __("Shopping list") }}
					</button>
					<button
						v-if="changed"
						type="button"
						data-test="menu-cancel"
						class="h-10 rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white px-4 text-[15px] font-medium text-[#141414] dark:text-ds-paper hover:bg-black/5 dark:hover:bg-[rgba(255,251,245,0.10)]"
						@click="cancelChanges"
					>
						{{ __("Cancel changes") }}
					</button>
					<button
						type="button"
						data-test="menu-save"
						:disabled="!changed || !!problem || saving"
						class="h-10 rounded-[10px] bg-[#141414] dark:bg-ds-paper px-5 text-[15px] font-bold text-[#FFFDF8] dark:text-ds-ink disabled:opacity-40"
						@click="save"
					>
						{{ __("Save") }}
					</button>
				</div>
			</div>
		</div>
		<!-- //// Neoffice — the recipe of a dish and the shopping list of the menu, in drawers of their own over this one (22.12.2026) -->
		<RecipeSheetDialog
			v-if="recipeOf"
			:dish="recipeOf"
			:menu-name="draft.menu_name"
			:orderable="!!restaurantStore.can?.manage_shopping"
			@close="recipeOf = null"
			@changed="loadOverview"
			@order="orderOf = $event"
		/>
		<!-- //// Neoffice — what one dish needs, on the shopping list (22.12.2026) -->
		<CardOrderDialog
			v-if="orderOf"
			:dish="orderOf.item"
			:dish-name="orderOf.item_name"
			:portions="orderOf.portions"
			@close="orderOf = null"
		/>
		<MenuShoppingDialog
			v-if="shoppingOpen && saved?.name"
			:menu="saved.name"
			:menu-name="saved.menu_name"
			:guests="Number(saved.portions_per_service) || Number(saved.min_guests) || 10"
			@close="shoppingOpen = false"
		/>
	</div>
</template>

<script setup>
/**
 * The menus of the restaurant, edited at the till (see menu_edit.py for the rules the server holds to).
 * Emits `saved` after a menu is written, so that the till's menu buttons read the menus again, and `close`.
 */
import { computed, onMounted, reactive, ref } from "vue";
import { useToast } from "@/composables/useToast";
import ItemPortionsSection from "./ItemPortionsSection.vue";
//// Neoffice — the recipe behind a dish and the shopping of a menu (22.12.2026)
import CardOrderDialog from "./CardOrderDialog.vue";
import MenuShoppingDialog from "./MenuShoppingDialog.vue";
import RecipeSheetDialog from "./RecipeSheetDialog.vue";
import { useRestaurantStore } from "@/stores/restaurant";
import { call } from "@/utils/apiWrapper";
import { formatCurrency } from "@/utils/currency";
import { parseError } from "@/utils/errorHandler";
import { chipOf } from "@/utils/menuSheet";
import {
	amountOf,
	MOST_COURSES,
	MOST_GUESTS,
	MOST_PER_SERVICE,
	MOST_PRICE,
	WEEK,
	addCourse,
	addDish,
	draftOf,
	isChanged,
	moveCourse,
	normalDays,
	payloadOf,
	problemDishOf,
	problemOf,
	removeCourse,
	removeDish,
	setChoose,
	toggleDay,
} from "@/utils/menuEditor";
//// Neoffice — what a menu says about changing a dish (layer 3b)
import { AT_THE_DIFFERENCE, FREE, NOT_ALLOWED } from "@/utils/menuChange";

// The card being edited: a new menu is put on it, and each menu says whether it is already there
const props = defineProps({
	card: { type: String, default: "" },
	//// Neoffice — the menu to open first (the name of its document), when the card view asks for one of its menus (18.12.2026); none, or one that is not there: the first
	openMenu: { type: String, default: "" },
	//// Neoffice — open on a blank menu to write, from the card's « + Menu » button (21.12.2026)
	startNew: { type: Boolean, default: false },
});
const emit = defineEmits(["close", "saved"]);
const restaurantStore = useRestaurantStore();
const { showSuccess, showError } = useToast();

const loading = ref(true);
const loadFailed = ref(false);
const saving = ref(false);
const menus = ref([]);
const today = ref(1);
// The menu open on the screen, as the cashier is changing it, and as the server has it (null for a menu not written yet)
const draft = ref(draftOf(null));
const saved = ref(null);
const isNew = computed(() => !draft.value.name);

const changed = computed(() => isChanged(draft.value, saved.value, !!props.card));
//// Neoffice — what the foot offers to take away: a menu as it is written, unless it is already away (asked on 24.12.2026)
const removing = ref(false);
const removable = computed(() => !!saved.value?.name && !changed.value && (!saved.value.sold || !!saved.value.is_active || !!saved.value.on_card));
const problem = computed(() => problemOf(draft.value));
const PROBLEMS = {
	name: () => __("Name the menu."),
	price: () => __("Give the menu a price."),
	"price-high": () => __("A menu costs {0} at most.", [MOST_PRICE]),
	dates: () => __("The menu cannot end before it starts."),
	"hours-same": () => __("The service cannot start and end at the same hour."),
	guests: () => __("The fewest guests is a whole number, up to {0}.", [MOST_GUESTS]),
	"per-service": () => __("The menus per service is a whole number, up to {0}.", [MOST_PER_SERVICE]),
	"course-name": () => __("Name each course."),
	"course-twice": () => __("Two courses have the same name."),
	"course-empty": () => __("Each course needs a dish."),
	"choose-high": () => __("A guest cannot take more dishes than a course holds."),
	supplement: (dish) => __("The supplement of {0} is an amount of zero or more.", [dish]),
	"supplement-high": (dish) =>
		__("The supplement of {0} cannot be more than {1}.", [dish, MOST_PRICE.toLocaleString("de-CH")]),
	"supplement-alone": (dish) =>
		__("The dish {0} is served to everyone: its supplement belongs in the price of the menu.", [dish]),
	"no-course": () => __("Add a course with its dishes before the menu is switched on."),
};
// The two kinds of menu, as the manager chooses between them
//// Neoffice — the three answers to « a guest wants another dish » (utils/menuChange.js holds the values the server takes)
const DISH_CHANGES = [
	{ value: NOT_ALLOWED, label: () => __("Refused", null, "Change of a dish") },
	{ value: FREE, label: () => __("Free", null, "Change of a dish") },
	{ value: AT_THE_DIFFERENCE, label: () => __("At the difference", null, "Change of a dish") },
];
const KINDS = [
	{
		card: false,
		label: () => __("Menu of the day"),
		hint: () => __("A choice in each course, the dishes of the day."),
	},
	{
		card: true,
		label: () => __("Menu of the card"),
		hint: () =>
			__("One price per guest: a course is served to everyone or each guest chooses."),
	},
];
const problemText = computed(() =>
	problem.value ? PROBLEMS[problem.value](problemDishOf(draft.value, problem.value)) : ""
);

// The initials of the week come with the translations (Monday first, as the server counts)
const DAY_LABELS = {
	1: () => __("Mon"),
	2: () => __("Tue"),
	3: () => __("Wed"),
	4: () => __("Thu"),
	5: () => __("Fri"),
	6: () => __("Sat"),
	7: () => __("Sun"),
};
const dayLabel = (day) => DAY_LABELS[day]();
function daysLabel(days) {
	const kept = normalDays(days);
	return kept.length === 0 ? __("Every day") : kept.map(dayLabel).join(" ");
}

function select(menu) {
	removing.value = false;
	saved.value = menu;
	draft.value = draftOf(menu);
	finder.course = -1;
	making.recipe = null;
	loadOverview();
}

function startNew() {
	removing.value = false;
	saved.value = null;
	draft.value = draftOf(null);
	loadOverview();
	// A menu made here is meant to be sold: it goes on the card being edited unless the manager says otherwise
	draft.value.on_card = !!props.card;
	finder.course = -1;
}

function cancelChanges() {
	if (saved.value) select(saved.value);
	else if (menus.value.length) select(menus.value[0]);
	else startNew();
}

async function load() {
	loading.value = true;
	loadFailed.value = false;
	try {
		const answer = await call("pos_next.api.restaurant.get_menus_to_edit", {
			...restaurantStore.ofTheRestaurant(),
			card: props.card || undefined,
		});
		menus.value = answer.menus || [];
		today.value = answer.today || 1;
		if (props.startNew || !menus.value.length) startNew();
		else select(menus.value.find((menu) => menu.name === props.openMenu) || menus.value[0]);
	} catch {
		loadFailed.value = true;
	} finally {
		loading.value = false;
	}
}

async function save() {
	if (!changed.value || problem.value || saving.value) return;
	saving.value = true;
	try {
		const answer = await call("pos_next.api.restaurant.save_menu", {
			menu: payloadOf(draft.value),
			card: props.card || undefined,
			...restaurantStore.ofTheRestaurant(),
		});
		const index = menus.value.findIndex((menu) => menu.name === answer.menu.name);
		if (index >= 0) menus.value.splice(index, 1, answer.menu);
		else menus.value.push(answer.menu);
		select(answer.menu);
		showSuccess(__("Menu saved"));
		// The till's buttons read the menus again: a price or a dish changed here shows on the next order
		restaurantStore.fetchActiveMenus?.();
		emit("saved", answer.menu);
	} catch (error) {
		const told = error?._server_messages || error?.messages?.length;
		showError((told && parseError(error).message) || __("Failed to save the menu"));
	} finally {
		saving.value = false;
	}
}

//// Neoffice — the menu is taken away: gone when it was never sold, else kept in the list, off and on no card (asked on 24.12.2026)
async function removeMenu() {
	if (saving.value || !removable.value) return;
	saving.value = true;
	try {
		const answer = await call("pos_next.api.restaurant.remove_menu", {
			menu: saved.value.name,
			...restaurantStore.ofTheRestaurant(),
		});
		const index = menus.value.findIndex((menu) => menu.name === answer.name);
		if (answer.deleted) menus.value.splice(index, 1);
		else menus.value.splice(index, 1, answer.menu);
		if (!answer.deleted) select(answer.menu);
		else if (menus.value.length) select(menus.value[0]);
		else startNew();
		showSuccess(answer.deleted ? __("Menu deleted") : __("Menu put away"));
		restaurantStore.fetchActiveMenus?.();
		emit("saved", answer.menu);
	} catch (error) {
		const told = error?._server_messages || error?.messages?.length;
		showError((told && parseError(error).message) || __("Failed to remove the menu"));
	} finally {
		saving.value = false;
	}
}

function close() {
	if (saving.value) return;
	if (changed.value && !window.confirm(__("Close without saving your changes?"))) return;
	emit("close");
}

// The dish a manager adds to a course: the articles for sale whose name holds the letters typed
// The dish whose portions are open under its row
const portionsOpen = ref(null);
const finder = reactive({ course: -1, text: {}, results: [], searched: false, recipes: [] });

//// Neoffice — the recipe behind each dish of the open menu (22.12.2026): read from the server once the menu is a saved one, so that every dish says at a glance whether its recipe is
//// written, priced, still to link, or missing. Where the site does not run NeoResto, or the person may not read recipes, the server refuses and the dishes simply wear no chip.
const overview = ref(null);
const overviewRead = ref(false);
const recipeOf = ref(null);
//// Neoffice — the dish whose ingredients are being ordered, from its recipe (22.12.2026)
const orderOf = ref(null);
const shoppingOpen = ref(false);
const CHIP_TONES = {
	ok: "border-[#9AD2AF] bg-[#E9F7EE] text-[#11663A] dark:border-[#2F7A52] dark:bg-[rgba(17,102,58,0.28)] dark:text-[#9AD2AF]",
	warn: "border-[#E9C779] bg-[#FCF2DD] text-[#8a5a00] dark:border-[#8a6a1f] dark:bg-[rgba(233,199,121,0.16)] dark:text-[#E9C779]",
	none: "border-dashed border-[#AA3700] text-[#AA3700] dark:border-[#FF9A6B] dark:text-[#FF9A6B]",
};
let overviewAsked = 0;
async function loadOverview() {
	const name = saved.value?.name;
	const mine = ++overviewAsked;
	if (!name) {
		overview.value = null;
		overviewRead.value = false;
		return;
	}
	try {
		const answer = await call("pos_next.api.menu_sheet.get_menu_overview", { menu: name });
		// Only the answer to the menu open now
		if (mine !== overviewAsked) return;
		overview.value = answer?.courses ? answer : null;
		overviewRead.value = !!answer?.courses;
	} catch {
		if (mine !== overviewAsked) return;
		overview.value = null;
		overviewRead.value = false;
	}
}
const recipeOfItem = computed(() => {
	const found = {};
	for (const course of overview.value?.courses || []) {
		for (const dish of course.items) found[dish.item] = dish.recipe;
	}
	return found;
});
const money = (amount) => formatCurrency(amount, overview.value?.currency || undefined);
//// Neoffice — a dish made from a recipe in this window is not in the saved menu yet, so the server's overview does not know it: its chip says it follows its recipe until the menu is saved (22.12.2026)
const madeFromRecipe = reactive({});
const chipOfDish = (dish) => {
	const known = recipeOfItem.value[dish.item];
	if (!known && madeFromRecipe[dish.item]) return { tone: "ok", text: __("Follows its recipe · save to see the cost") };
	return chipOf(known ?? null, money);
};

//// Neoffice — a recipe becomes a dish sold (22.12.2026): the family and the price are asked, the server makes the article (or links the dish of that name that exists) and the course takes it
const making = reactive({ recipe: null, course: -1, family: "", price: "", busy: false });
const families = ref([]);
async function startMaking(found, index) {
	making.recipe = found;
	making.course = index;
	making.family = "";
	making.price = "";
	if (families.value.length) return;
	try {
		families.value = (await call("pos_next.api.restaurant.get_card_families", {})) || [];
	} catch {
		making.recipe = null;
		showError(__("The families could not be read."));
	}
}
async function makeDish(course, index) {
	if (!making.recipe || !making.family || making.busy) return;
	const price = amountOf(making.price);
	if (Number.isNaN(price) || price < 0) {
		showError(__("The price is an amount of zero or more."));
		return;
	}
	making.busy = true;
	try {
		const answer = await call("pos_next.api.menu_sheet.sell_recipe", {
			recipe: making.recipe.name,
			item_group: making.family,
			price: price || undefined,
		});
		addDish(course, { item: answer.dish, item_name: making.recipe.recipe });
		madeFromRecipe[answer.dish] = true;
		finder.text[index] = "";
		finder.results = [];
		finder.recipes = [];
		showSuccess(
			answer.created
				? __("The dish {0} is made and follows its recipe.", [making.recipe.recipe])
				: __("The dish {0} follows its recipe.", [making.recipe.recipe])
		);
		making.recipe = null;
		loadOverview();
	} catch (error) {
		const told = error?._server_messages || error?.messages?.length;
		showError((told && parseError(error).message) || __("The dish could not be made."));
	} finally {
		making.busy = false;
	}
}
// The course names the restaurant's menus already use (Starter, Main, Dessert…), offered when a course is named
const knownCourseNames = computed(() => {
	const names = new Set();
	for (const menu of menus.value) {
		for (const course of menu.courses || []) {
			const name = (course.course_name || "").trim();
			if (name) names.add(name);
		}
	}
	return [...names];
});
let searchTimer = null;
function search(index) {
	finder.course = index;
	clearTimeout(searchTimer);
	finder.searched = false;
	finder.recipes = [];
	const text = (finder.text[index] || "").trim();
	if (text.length < 2) {
		finder.results = [];
		finder.searched = false;
		return;
	}
	searchTimer = setTimeout(async () => {
		try {
			const found = await call("pos_next.api.restaurant.search_menu_dishes", {
				text,
				...restaurantStore.ofTheRestaurant(),
			});
			// Only the answer to what is typed now
			if (finder.course === index && (finder.text[index] || "").trim() === text) {
				finder.results = (found || []).slice(0, 6);
				finder.searched = true;
				// No article for sale matches: the recipes of the restaurant that do can become the dish
				if (!finder.results.length && overview.value?.can?.create_dish) lookRecipes(index, text);
			}
		} catch {
			finder.results = [];
			finder.searched = false;
		}
	}, 250);
}

async function lookRecipes(index, text) {
	try {
		const answer = await call("pos_next.api.recipes.search_recipes", { query: text, limit: 4 });
		if (finder.course === index && (finder.text[index] || "").trim() === text) finder.recipes = answer?.recipes || [];
	} catch {
		finder.recipes = [];
	}
}

function pickDish(course, index, found) {
	addDish(course, found);
	finder.text[index] = "";
	finder.results = [];
}

onMounted(load);
</script>

<template>
	<!-- //// Neoffice — the type of this screen is one step bigger (Daniel, 01.11: « la police est relativement petite […] il faut aligner sur le standard de l'ERP »): the 8, 9 and 10 px texts are 12 px (the least the till writes anywhere), the 12 px ones 14, the 14 px ones 16, the titles a size up. -->
	<!-- //// Neoffice — added file (no upstream equivalent). Editor for the restaurant's cards -->
	<!-- //// (menus): categories, items, per-card price, drag-and-drop ordering, rename and -->
	<!-- //// duplicate, item search and item creation. A retail till like upstream POSNext sells -->
	<!-- //// one item catalogue and has no notion of a card served only at certain hours. -->
	<!-- //// (Introduced by d08c57e7, 2026-03-23, whose subject "set tip account type to Income -->
	<!-- //// Account and French label" describes another part of the same commit; the feature is -->
	<!-- //// 77267945, 2026-03-23 "Product Options and Card editors in POS", then cd15eb8a -->
	<!-- //// drag-drop and stock, f0d29663 Create Item, d526332f the permanent card, b6e757dd -->
	<!-- //// the badges and menu PDF.) -->
	<Transition name="fade">
		<div v-if="show" class="fixed inset-0 bg-black bg-opacity-50 z-[300]" @click.self="handleClose">
			<div class="fixed inset-0 flex items-center justify-center p-4">
				<div class="w-full h-full max-w-[95vw] max-h-[95vh] bg-white rounded-lg shadow-2xl overflow-hidden flex flex-col">
					<div class="flex items-center justify-between px-6 py-4 border-b bg-gradient-to-r from-amber-50 to-orange-50">
						<h2 class="text-2xl font-bold text-gray-800">{{ __('Restaurant Cards') }}</h2>
						<button @click="handleClose" class="text-gray-400 hover:text-gray-600">
							<svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
							</svg>
						</button>
					</div>
					<div class="flex-1 overflow-hidden p-6">
						<div class="flex gap-4 h-full overflow-hidden">
				<!-- Loading -->
				<div v-if="loading" class="flex justify-center py-8 w-full">
					<div class="animate-spin rounded-full h-8 w-8 border-b-2 border-gray-900"></div>
				</div>

				<template v-else>
					<!-- Left: Card list -->
					<div class="w-48 flex-shrink-0 space-y-2 overflow-y-auto">
						<!-- Normal cards -->
						<div v-for="card in normalCards" :key="card.name"
							@click="leaveCard(() => selectCard(card.name))"
							class="px-3 py-2 rounded-lg cursor-pointer transition-all text-base"
							:class="selectedCard === card.name
								? 'bg-amber-100 text-amber-800 font-bold border border-amber-300'
								: 'hover:bg-gray-100 text-gray-700'">
							<div class="flex items-center justify-between">
								<span class="truncate">{{ card.card_name }}</span>
								<span v-if="card.is_active" class="w-2 h-2 rounded-full bg-green-500 flex-shrink-0"></span>
							</div>
						</div>

						<!-- New card button -->
						<div v-if="!showNewCard" class="border-2 border-dashed border-gray-300 rounded-lg p-2 hover:border-gray-400 transition-colors">
							<button @click="showNewCard = true" class="text-sm font-medium text-gray-500 hover:text-gray-700 flex items-center gap-1 w-full justify-center">
								<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
									<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4" />
								</svg>
								{{ __("New Card") }}
							</button>
						</div>
						<div v-else class="space-y-2">
							<input v-model="newCardName" class="w-full px-2 py-1 border rounded text-base" :placeholder="__('Card name')" />
							<div class="flex gap-1">
								<Button variant="subtle" size="sm" class="flex-1" @click="showNewCard = false">{{ __("Cancel") }}</Button>
								<Button variant="solid" size="sm" class="flex-1" @click="createCard" :disabled="!newCardName">{{ __("Create") }}</Button>
							</div>
						</div>

						<!-- //// Neoffice — « Compose with Nora » (Daniel, 03.11): the wizard of the card starts from the card. The server tells the -->
						<!-- //// till whether to offer it (`compose_card_with_nora`); the till has no chat of Nora's, the desk's list of the cards has. -->
						<div v-if="restaurantStore.can?.compose_card_with_nora && !showNewCard" class="rounded-lg p-2 border border-gray-300 bg-white hover:bg-gray-50 transition-colors">
							<button @click="composeWithNora" class="text-sm font-medium text-gray-700 flex items-center gap-1 w-full justify-center">
								{{ __("Compose with Nora") }}
							</button>
						</div>

						<!-- Separator -->
						<div class="border-t border-gray-200 pt-2 mt-2">
							<span class="text-xs font-bold text-gray-400 uppercase tracking-wider px-1">{{ __("Always available") }}</span>
						</div>

						<!-- Permanent card -->
						<div
							@click="leaveCard(selectOrCreatePermanentCard)"
							class="px-3 py-2 rounded-lg cursor-pointer transition-all text-base"
							:class="selectedCard === permanentCardName
								? 'bg-indigo-100 text-indigo-800 font-bold border border-indigo-300'
								: 'hover:bg-indigo-50 text-indigo-600 border border-dashed border-indigo-200'">
							<div class="flex items-center gap-1.5">
								<svg class="w-3.5 h-3.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
									<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
								</svg>
								<span class="truncate">{{ __("Permanent items") }}</span>
							</div>
						</div>
					</div>

					<!-- Right: Card detail editor -->
					<!-- //// Neoffice — the card's title, its actions and the buttons that add a category, a sub-category or a dish stay at the top while the rows scroll under them (NeoResto lot 1, product owner, 05.11.2026: « les boutons qui sont tout au fond, catégorie, sous-catégorie, article. Il faut les mettre en haut […] c'est absurde que ce soit en bas »): the pane no longer scrolls as a whole, only the rows do. -->
					<div class="flex-1 min-w-0 flex flex-col border rounded-xl overflow-hidden bg-gray-50/50">
						<div v-if="!selectedCard" class="flex flex-col items-center justify-center flex-1 text-gray-400 p-4 py-12">
							<svg class="w-10 h-10 mb-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M4 6h16M4 10h16M4 14h16M4 18h16" />
							</svg>
							<p class="text-base">{{ __("Select a card to edit") }}</p>
						</div>

						<div v-else-if="cardDetail" class="flex flex-col flex-1 min-h-0">
							<!-- Card header -->
							<div class="shrink-0 border-b bg-white px-4 pt-4 pb-3">
								<div class="flex items-center justify-between">
									<div class="flex items-center gap-2">
										<input v-if="editingName" v-model="cardDetail.card_name" ref="nameInput"
											@blur="finishRename" @keyup.enter="finishRename"
											class="font-bold text-xl border-b-2 border-amber-400 outline-none bg-transparent w-48" />
										<h3 v-else class="font-bold text-xl cursor-pointer hover:text-amber-700" @click="startRename">
											{{ cardLabel(cardDetail) }}
										</h3>
										<template v-if="isPermanentCard">
										<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-indigo-100 text-indigo-700">
											<svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
												<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
											</svg>
											{{ __("Permanent") }}
										</span>
									</template>
									<template v-else>
										<span v-if="cardDetail.is_active"
											class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-green-100 text-green-700">
											<span class="w-1.5 h-1.5 rounded-full bg-green-500"></span>
											{{ __("Active") }}
										</span>
										<span v-else
											class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-gray-100 text-gray-500">
											{{ __("Inactive") }}
										</span>
									</template>
									</div>
									<div class="flex items-center gap-2">
										<!-- //// Neoffice — a colour of a category, a move: said while it waits for this button (23.12.2026) -->
										<span v-if="cardIsUnsaved" data-card-unsaved class="text-xs font-medium text-amber-700">{{ __("Unsaved changes") }}</span>
										<Button variant="solid" size="sm" @click="saveCard" :loading="saving">{{ __("Save") }}</Button>
										<!-- //// Neoffice — ordering what the card sells and what its dishes are made of (22.12.2026) -->
										<button v-if="restaurantStore.can?.manage_shopping" @click="showOrder = true" data-order-from-card :title="__('Order from the card')"
											class="text-sm px-3 py-1.5 rounded-lg border border-gray-200 hover:bg-gray-50 text-gray-700 font-medium whitespace-nowrap transition-colors">
											{{ __("Order…") }}
										</button>
										<button v-if="!isPermanentCard" @click="openDesigner"
											class="text-sm px-3 py-1.5 rounded-lg border border-purple-200 bg-purple-50 hover:bg-purple-100 text-purple-700 font-medium transition-colors">
											{{ __("Designer & PDF") }}
										</button>
										<button v-if="!isPermanentCard" @click="duplicateCard"
											class="text-sm px-3 py-1.5 rounded-lg border border-gray-200 hover:bg-gray-50 text-gray-600 transition-colors">
											{{ __("Duplicate") }}
										</button>
										<button v-if="!isPermanentCard" @click="deleteCard"
											class="text-sm px-3 py-1.5 rounded-lg border border-red-200 hover:bg-red-50 text-red-600 transition-colors">
											{{ __("Delete") }}
										</button>
									</div>
								</div>
								<!-- Visibility summary - compact pills (hidden for permanent cards) -->
								<div v-if="!isPermanentCard" class="flex flex-wrap items-center gap-1 mt-2">
									<template v-if="cardSlots.length > 0">
										<span v-for="(slot, i) in cardSlots" :key="i"
											class="inline-flex items-center px-2 py-0.5 rounded-full text-xs bg-gray-100 text-gray-600">
											{{ slot }}
										</span>
										<!-- The schedule lives in the till's settings: the link is for whoever may save them -->
										<button v-if="restaurantStore.can?.manage_restaurant_settings" @click="openScheduleSettings"
											class="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-xs text-blue-600 hover:bg-blue-50 transition-colors">
											<svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
												<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
											</svg>
											{{ __("Edit schedule") }}
										</button>
									</template>
									<template v-else>
										<!-- //// Neoffice — a card in no time slot is shown at every hour since maintenance#1754 (it was -->
										<!-- //// hidden from the till as soon as another card had a slot): say so, as information. -->
										<span class="text-xs text-gray-500">
											{{ __("No time slot: this card is shown at all hours.") }}
										</span>
										<button v-if="restaurantStore.can?.manage_restaurant_settings" @click="openScheduleSettings"
											class="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-xs text-blue-600 hover:bg-blue-50 font-medium transition-colors">
											<svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
												<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
											</svg>
											{{ __("Configure schedule in Settings") }}
										</button>
									</template>
									<label class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs cursor-pointer ml-auto"
										:class="cardDetail.is_active ? 'bg-green-50 text-green-600' : 'bg-gray-50 text-gray-500'">
										<input type="checkbox" v-model="cardDetail.is_active"
											:true-value="true" :false-value="false"
											class="w-3 h-3 rounded" @change="toggleCardActive" />
										{{ cardDetail.is_active ? __("Card active") : __("Card inactive") }}
									</label>
								</div>
								<!-- Permanent card notice -->
								<div v-else class="mt-2">
									<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs bg-indigo-100 text-indigo-700 font-medium">
										<svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
											<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
										</svg>
										{{ __("Always visible in POS, regardless of time slots") }}
									</span>
								</div>
								<!-- //// Neoffice — one button for a category, whose window asks first where it goes (asked on 23.12.2026: « on n'a pas besoin de deux manières de créer au sommet ») -->
								<div class="flex flex-wrap items-center gap-2 mt-3" data-card-toolbar>
									<button @click="openCategoryDialog()" data-add-category class="inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-gray-700 bg-white rounded-lg border border-gray-300 hover:bg-gray-50 transition-colors">
										<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4" /></svg>
										{{ __("Category") }}
									</button>
									<button @click="openItemSearch()" data-add-item class="inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-gray-700 bg-white rounded-lg border border-gray-300 hover:bg-gray-50 transition-colors">
										<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4" /></svg>
										{{ __("Item") }}
									</button>
									<!-- //// Neoffice — a menu is added like a dish, from the buttons above the card; its row opens its drawer (asked on 21.12.2026: « le bouton menu à gauche doit venir comme article ») -->
									<button v-if="restaurantStore.can?.manage_menus" @click="addMenu" data-add-menu data-test="open-menu-editor" class="inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-gray-700 bg-white rounded-lg border border-gray-300 hover:bg-gray-50 transition-colors">
										<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4" /></svg>
										{{ __("Menu") }}
									</button>
									<!-- //// Neoffice — the card as a list to edit, or as the till shows it (asked on 18.12.2026) -->
									<div class="ms-auto inline-flex overflow-hidden rounded-lg border border-gray-300" data-view-switch role="group" :aria-label="__('View')">
										<button type="button" data-view="list" :aria-pressed="view === 'list'" @click="view = 'list'"
											class="px-3 py-1.5 text-sm transition-colors"
											:class="view === 'list' ? 'bg-amber-100 font-semibold text-amber-800' : 'bg-white text-gray-600 hover:bg-gray-50'">{{ __("List") }}</button>
										<button type="button" data-view="card" :aria-pressed="view === 'card'" @click="view = 'card'"
											class="border-s border-gray-300 px-3 py-1.5 text-sm transition-colors"
											:class="view === 'card' ? 'bg-amber-100 font-semibold text-amber-800' : 'bg-white text-gray-600 hover:bg-gray-50'">{{ __("Card") }}</button>
									</div>
								</div>
							</div>
							<div class="flex-1 min-h-0 overflow-y-auto p-4">
							<!-- Card items -->
							<!-- //// Neoffice — what a row says without a click (NeoResto lot 1, product owner, 03.11.2026: « sans aucun clic, on ne voit pas grand-chose »): the picture or the colour of the dish, its name and its code,
							     //// its family, its description and badges, its price (the card's, else the global one in grey), and a heading may be a sub-category, one level under the category above it -->
							<!-- //// Neoffice — the whole list takes the drop, so that the pointer in the gap between two rows still drops where the bar is shown (asked on 20.12.2026) -->
							<div v-if="view === 'list'" class="space-y-1" data-card-list
								@dragover.prevent="onListDragOver"
								@dragleave="onListDragLeave"
								@drop.prevent="onListDrop">
								<!-- //// Neoffice — a heading takes its group along when it is dragged (asked on 18.12.2026: dragging « Drinks » moved the title and left the dishes behind), and a chevron folds a group away while the cards are put in order. The rows of a folded group stay in the page, hidden, so that their places do not change. -->
								<div v-for="(item, idx) in cardDetail.items" :key="idx"
									v-show="!hidden[idx]"
									draggable="true"
									@dragstart="onDragStart(idx, $event)"
									@dragover.prevent="onDragOver(idx, $event)"
									@drop="onDrop(idx)"
									@dragend="endDrag"
									@click="item.item_type === 'Item' ? leaveItem(() => selectItemForBadges(item, idx)) : item.item_type === 'Menu' && restaurantStore.can?.manage_menus && editMenuFromCard(item.menu)"
									data-card-row
									:data-landing="landingMark(idx)"
									:data-spread="landingSpread(idx)"
									class="flex items-center gap-2 px-3 py-2 rounded-lg transition-all cursor-pointer"
									:class="[
										item.item_type === 'Category'
											? (item.is_subcategory
												? 'bg-white border border-amber-200 font-semibold text-amber-700 mt-2 ml-4'
												: 'bg-amber-50 border border-amber-200 font-bold text-amber-800 mt-3 first:mt-0')
											: 'bg-white border border-gray-100 hover:border-gray-200 ' + (levels[idx] === 2 ? 'ml-8' : 'ml-4'),
										dragIdx !== null && idx >= dragIdx && idx < dragEnd ? 'opacity-50' : '',
										item.disabled ? 'opacity-40' : '',
										selectedBadgeItemIdx === idx ? 'ring-2 ring-emerald-400' : ''
									]"
									:style="rowEdge(item, idx)">

									<!-- Drag handle -->
									<span class="text-gray-300 cursor-grab active:cursor-grabbing select-none">&#x2807;</span>

									<!-- Category or Item content -->
									<template v-if="item.item_type === 'Category'">
										<!-- Chevron: every group opens unfolded; folding it hides what it holds, and the heading still moves it all -->
										<button type="button" data-group-toggle @click.stop="toggleGroup(item)"
											:aria-expanded="!folded.has(item)"
											:title="folded.has(item) ? __('Expand') : __('Collapse')"
											class="flex-shrink-0 -ml-1 p-0.5 rounded hover:bg-amber-100 transition-colors">
											<svg class="w-4 h-4 transition-transform" :class="folded.has(item) ? '-rotate-90' : ''" fill="none" stroke="currentColor" viewBox="0 0 24 24">
												<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
											</svg>
										</button>
										<!-- //// Neoffice — a long title is cut with an ellipsis on its line, so that the buttons of the heading stay on it (found by the independent test, 20.12.2026) -->
										<span class="text-sm uppercase tracking-wider flex-1 min-w-0 flex items-center gap-1.5" :class="item.is_subcategory ? 'text-amber-600' : 'text-amber-500 font-bold'">
											<span v-if="cardColor(item.color)" data-heading-dot class="h-2.5 w-2.5 flex-shrink-0 rounded-full" :style="{ backgroundColor: cardColor(item.color) }" />
											<span class="truncate" :title="item.label">{{ item.label || __("Category") }}</span>
										</span>
										<span v-if="holderOf(idx)" class="text-xs font-medium normal-case text-amber-600 bg-amber-50 rounded px-1.5 py-0.5" data-row-in>{{ __("In {0}", [holderOf(idx)]) }}</span>
										<!-- //// Neoffice — the group the till shows first when a table is opened (asked on 18.12.2026): one per card, on a category only; a second press gives it up -->
										<button v-if="!item.is_subcategory" type="button" data-opening-group
											:aria-pressed="cardDetail.default_category === item.label"
											:title="cardDetail.default_category === item.label ? __('Click to stop opening the till on this group') : __('When a table is opened, the till shows this group first')"
											@click.stop="toggleOpeningGroup(item)"
											class="flex-shrink-0 text-xs font-medium normal-case rounded px-2 py-1 border transition-colors"
											:class="cardDetail.default_category === item.label ? 'bg-amber-500 border-amber-500 text-white' : 'bg-white border-amber-300 text-amber-700 hover:bg-amber-100'">
											{{ cardDetail.default_category === item.label ? __("Opens here") : __("Open on this group") }}
										</button>
										<span v-if="folded.has(item)" data-group-count class="text-xs font-medium normal-case text-gray-500">{{ __("{0} items", [dishesIn(cardDetail.items, idx)]) }}</span>
										<!-- //// Neoffice — a dish into THIS heading, and the heading's own window: rename it, change its level, take it off (asked on 20.12.2026: « on peut pas modifier une catégorie, une sous-catégorie ») -->
										<button type="button" data-heading-add :title="__('Add an item to this category')" @click.stop="openItemSearch(idx)"
											class="flex-shrink-0 inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium normal-case border border-amber-300 bg-white text-amber-700 hover:bg-amber-100 transition-colors">
											<svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4" /></svg>
											{{ __("Item") }}
										</button>
										<button type="button" data-heading-edit :title="__('Edit the category')" :aria-label="__('Edit the category')" @click.stop="openHeadingDrawer(idx)"
											class="flex-shrink-0 p-1 rounded text-amber-700 hover:bg-amber-100 transition-colors">
											<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536M9 13l6.768-6.768a2 2 0 112.828 2.828L11.828 15.83a2 2 0 01-.89.514L7 17l.656-3.938a2 2 0 01.514-.89L9 13z" /></svg>
										</button>
									</template>
									<template v-else>
										<!-- Active indicator -->
										<span class="w-2 h-2 rounded-full flex-shrink-0"
											:class="item.disabled ? 'bg-gray-300' : 'bg-green-500'"
											:title="item.disabled ? __('Disabled') : __('Active')"></span>
										<!-- The dish's picture, else its colour with its initial -->
										<img v-if="extraOf(item)?.image" :src="extraOf(item).image" alt="" loading="lazy"
											class="w-10 h-10 rounded-lg object-cover flex-shrink-0" data-row-image />
										<span v-else class="w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0 text-sm font-bold text-gray-600"
											:style="{ backgroundColor: colorOf(item, idx) ? tintOf(colorOf(item, idx)) : '#F3F4F6' }" data-row-initial>
											{{ initialOf(item) }}
										</span>
										<div class="flex-1 min-w-0">
											<div class="flex items-center gap-1.5 flex-wrap">
												<span class="text-base" :class="item.disabled ? 'text-gray-400 line-through' : ''" data-row-name>{{ nameOf(item) }}</span>
												<span v-if="item.item && nameOf(item) !== item.item" class="text-xs text-gray-400">{{ item.item }}</span>
												<span v-if="extraOf(item)?.item_group" class="text-xs text-gray-500 bg-gray-100 rounded px-1.5 py-0.5" data-row-group>{{ extraOf(item).item_group }}</span>
												<!-- Spice level -->
												<span v-if="extraOf(item)?.spice_level" class="flex gap-0 flex-shrink-0" :title="__('Spice level {0}', [extraOf(item).spice_level])">
													<span v-for="s in extraOf(item).spice_level" :key="s" class="text-xs leading-none">🌶</span>
												</span>
												<!-- Badges inline -->
												<div v-if="extraOf(item)?.badges?.length" class="flex gap-0.5 flex-shrink-0">
													<span
														v-for="badge in extraOf(item).badges.slice(0, 4)"
														:key="badge.badge_name"
														class="w-4 h-4 rounded-full flex items-center justify-center flex-shrink-0"
														:style="{ backgroundColor: badge.color || '#9ca3af' }"
														:title="badgeLabel(badge)"
													>
														<img
															v-if="badge.icon"
															:src="`/assets/pos_next/icons/badges/${badge.icon}`"
															class="w-2.5 h-2.5"
															style="filter: brightness(0) invert(1);"
														/>
													</span>
													<span v-if="extraOf(item).badges.length > 4"
														class="text-xs text-gray-400 flex items-center">
														+{{ extraOf(item).badges.length - 4 }}
													</span>
												</div>
											</div>
											<!-- Description (1 line, truncated) -->
											<div v-if="extraOf(item)?.description" data-row-description class="text-xs text-gray-400 mt-0.5 truncate max-w-[420px]">
												{{ extraOf(item).description }}
											</div>
											<!-- //// Neoffice — a dish with no description says where to write it (asked 18.12.2026): the button opens the article's page, where its description is written (asked on 23.12.2026: one place to change an article) -->
											<button
												v-else-if="item.item_type === 'Item' && item.item && canEditArticles"
												type="button"
												class="text-xs text-blue-600 hover:underline mt-0.5"
												data-test="add-description"
												@click.stop="openArticle(item.item)"
											>
												+ {{ __("Add a description") }}
											</button>
											<!-- Stock display -->
											<div v-if="stockData[item.item]" class="text-xs text-gray-400 mt-0.5">
												<span v-for="(bin, bi) in stockData[item.item]" :key="bi"
													:class="bin.qty <= 0 ? 'text-red-500' : ''">
													{{ bin.warehouse.split(' - ')[0] }}: {{ bin.qty }}<span v-if="bi < stockData[item.item].length - 1"> | </span>
												</span>
												<span v-if="stockData[item.item].length === 0" class="text-red-500">{{ __("Out of stock") }}</span>
											</div>
										</div>
										<!-- The price: the card's own, else the global price in grey -->
										<div class="text-right flex-shrink-0 tabular-nums" data-row-price>
											<span v-if="Number(item.price)" class="text-base font-medium text-gray-700">{{ formatPrice(item.price) }}</span>
											<template v-else>
												<span class="text-base font-medium text-gray-400">{{ formatPrice(extraOf(item)?.default_price || 0) }}</span>
												<div class="text-xs text-gray-400 leading-none">{{ __("Global") }}</div>
											</template>
										</div>
									</template>

									<!-- Delete -->
									<button @click.stop="cardDetail.items.splice(idx, 1)" class="text-gray-300 hover:text-red-500 transition-colors flex-shrink-0">
										<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
											<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
										</svg>
									</button>
								</div>
							</div>
							<CardPreview v-else :rows="previewRows" :format-price="formatPrice" :open-index="selectedBadgeItemIdx" :can-edit-menus="!!restaurantStore.can?.manage_menus" @move="moveInCardView" @edit="editFromCard" @edit-menu="editMenuFromCard" />
							</div>
						</div>
					</div>

					<!-- //// Neoffice — a heading's panel is a drawer docked at the right, like the dish's (asked on 20.12.2026: « faire plutôt sur le tiroir »): where it stands, the structure of the card, and what it holds -->
					<div v-if="headingRow && headingAt >= 0" class="fixed inset-0 z-30 flex justify-end" data-test="heading-drawer">
						<div class="absolute inset-0 bg-black/30" @click="closeHeadingDrawer"></div>
						<div class="relative h-full bg-white shadow-2xl overflow-hidden" data-heading-drawer-shell style="width: min(100vw, clamp(860px, 67vw, 960px)); border-radius: 20px 0 0 20px;">
							<HeadingPanel
								:rows="cardDetail.items"
								:at="headingAt"
								:card-label="cardLabel(cardDetail)"
								:name="headingName"
								:problem="headingProblem"
								:dish-name="nameOf"
								:dish-color="colorOf"
								:dish-price="dishPriceText"
								:unsaved="cardIsUnsaved"
								:saving="saving"
								@close="closeHeadingDrawer"
								@save="saveOpenHeading"
								@select="selectHeading"
								@rename="renameOpenHeading"
								@place="placeOpenHeading"
								@color="colourOpenHeading"
								@remove="removeOpenHeading"
								@open-dish="openDishOfHeading"
								@move-dish="moveDishOfHeading"
							/>
						</div>
					</div>

					<!-- Right: Item Edit Panel -->
					<!-- //// Neoffice — a dish's panel is a drawer docked at the right, the height of the screen, over a veil (design system §6.18): it was a 320 px column squeezed beside the list -->
					<div v-if="selectedBadgeItem" class="fixed inset-0 z-30 flex justify-end" data-test="item-drawer">
						<div class="absolute inset-0 bg-black/30" @click="leaveItem(closeItemPanel)"></div>
						<!-- //// Neoffice — the drawer is the standard one of the design system (§6.18): 67 % of the screen between 860 and 960 px (asked on 20.12.2026: « le tiroir n'est pas assez grand »), and the whole screen on a narrow one -->
						<div class="relative h-full bg-white shadow-2xl overflow-hidden" data-item-drawer-shell style="width: min(100vw, clamp(860px, 67vw, 960px)); border-radius: 20px 0 0 20px;">
						<ItemEditPanel
							ref="itemPanel"
							:item-code="selectedBadgeItem.item"
							:item-name="nameOf(selectedBadgeItem)"
							:local-price="selectedBadgeItem.price || 0"
							:card-name="cardDetail.name"
							:card-display-name="cardLabel(cardDetail)"
							:is-disabled="!!selectedBadgeItem.disabled"
							:categories="categories"
							:category-at="categoryOfOpenDish"
							:heading-color="colourGivenToOpenDish.color"
							:heading-name="colourGivenToOpenDish.name"
							:pos-profile="till.profile"
							:place-changed="openDishWaits"
							@move-to="moveOpenDishTo"
							@edit-article="openArticle"
							@saved="onItemEditSaved"
							@close="leaveItem(closeItemPanel)"
						/>
						</div>
					</div>
				</template>
						</div>
					</div>
				</div>
			</div>
		</div>
	</Transition>

	<!-- //// Neoffice — the menus of the restaurant, edited at the till (product owner, 13.12.2026) -->
	<MenuEditorDialog
		v-if="showMenuEditor"
		:card="selectedCard || ''"
		:open-menu="menuToOpen"
		:start-new="menuIsNew"
		@close="showMenuEditor = false"
		@saved="menuSaved"
	/>

	<!-- //// Neoffice — the articles of the card, ordered: on the shopping list (22.12.2026) -->
	<CardOrderDialog
		v-if="showOrder && selectedCard"
		:card="selectedCard"
		:card-name="cardDetail ? cardLabel(cardDetail) : ''"
		@close="showOrder = false"
	/>

	<!-- Menu Designer Dialog -->
	<MenuDesignerDialog
		v-if="showDesigner"
		:show="showDesigner"
		:card-name="selectedCard"
		:cards="cards"
		@close="showDesigner = false"
	/>

	<!-- //// Neoffice — the dish panel holds edits that are not saved, or the card holds moves that are not (asked on 18.12.2026) -->
	<UnsavedQuestion
		v-if="showUnsaved"
		:text="asking === 'card' ? __('This card has changes that are not saved yet.') : __('This item has changes that are not saved yet.')"
		:saving="savingBeforeLeaving"
		@save="saveThenGoOn"
		@drop="goOn"
		@stay="stayOnItem"
	/>

	<!-- Add Category Dialog -->
	<Dialog v-model="showCategoryDialog" :options="{ title: __('Add Category'), size: 'sm' }">
		<template #body-content>
			<!-- //// Neoffice — first where it goes (asked on 23.12.2026: « on choisit où c'est qu'on veut, puis on crée la catégorie »): one choice, in place of a level and a category to go under -->
			<div class="mb-3" data-new-heading-place>
				<label class="flex items-center gap-1 text-start text-base font-medium text-gray-700 mb-1" for="new-category-place">
					{{ __("Where does it go?") }}
					<HelpBulb v-model:open="placeHelpOpen" :text="placeHelp" />
				</label>
				<select id="new-category-place" :value="newCategoryParent" class="w-full px-3 py-2 border border-gray-300 rounded-lg text-base bg-white focus:outline-none focus:ring-2 focus:ring-blue-500" @change="choosePlace(Number($event.target.value))">
					<option v-for="place in placesOfNewCategory" :key="place.at" :value="place.at">{{ place.text }}</option>
				</select>
				<p v-if="placeHelpOpen" class="mt-1 text-start text-sm text-gray-600">{{ placeHelp }}</p>
			</div>
			<!-- //// Neoffice — a heading can start from an item group of the ERP (asked on 20.12.2026: « il faut proposer le max »): its name, its colour and its items. The heading stays a text of the card, free of the group afterwards. -->
			<div v-if="familyOptions.length" class="mb-3" data-new-heading-family>
				<label class="block text-start text-base font-medium text-gray-700 mb-1">{{ __("Start from an item group") }}</label>
				<select v-model="newCategoryFamily" class="w-full px-3 py-2 border border-gray-300 rounded-lg text-base bg-white focus:outline-none focus:ring-2 focus:ring-blue-500">
					<option value="">{{ __("None, I type the name") }}</option>
					<option v-for="family in familyOptions" :key="family.name" :value="family.name">{{ family.indent }}{{ family.name }}</option>
				</select>
			</div>
			<div>
				<label class="block text-start text-base font-medium text-gray-700 mb-1">
					{{ __("Category Name") }} <span class="text-red-500">*</span>
				</label>
				<!-- //// Neoffice — the Input of frappe-ui hands its text over when the field is left, so « Add » stayed grey and the « already on the card » line stayed hidden while the name was typed: the text is taken at each key (found on screen, 20.12.2026) -->
				<Input
					v-model="newCategoryName"
					type="text"
					@input="newCategoryName = $event"
					:maxlength="HEADING_MAX"
					:placeholder="__('e.g. Desserts, Boissons...')"
				/>
				<!-- //// Neoffice — a name the card already has, where this heading would stand, is said before « Add » (found by the independent test, 20.12.2026) -->
				<p v-if="newCategoryProblem" class="mt-1 text-start text-sm text-red-600" data-new-heading-problem>{{ newCategoryProblem }}</p>
			</div>
			<!-- //// Neoffice — the colour of the heading (asked on 20.12.2026): the dishes under it that have no colour of their own, and none from their group, take it -->
			<div class="mt-3" data-new-heading-color>
				<label class="block text-start text-base font-medium text-gray-700 mb-1">{{ __("Colour") }}</label>
				<ColorSwatches v-model="newCategoryColor" :label="__('Colour of this heading')" :clear-label="__('None')" :clear-title="__('No colour: the dishes keep their own')" />
			</div>
			<div v-if="newCategoryFamily && familyPlan.total" class="mt-3 flex flex-col gap-1.5 text-start text-sm text-gray-700" data-new-heading-bring>
				<label class="flex items-start gap-2">
					<input v-model="takeFamilyDishes" type="checkbox" class="mt-0.5 h-4 w-4 rounded border-gray-300" data-bring-dishes />
					<span>{{ familyPlan.already ? __("Add its {0} items under this heading ({1} already on the card)", [familyPlan.total, familyPlan.already]) : __("Add its {0} items under this heading", [familyPlan.total]) }}</span>
				</label>
				<label v-if="canMakeSubs" class="flex items-start gap-2">
					<input v-model="makeSubs" type="checkbox" class="mt-0.5 h-4 w-4 rounded border-gray-300" data-bring-subs />
					<span>{{ __("Also create its {0} sub-groups inside it", [familyChildren.length]) }}</span>
				</label>
			</div>
		</template>
		<template #actions>
			<div class="flex gap-2">
				<Button variant="subtle" @click="showCategoryDialog = false">{{ __("Cancel") }}</Button>
				<Button variant="solid" :disabled="!newCategoryName || !!newCategoryProblem" @click="addCategory">{{ __("Add") }}</Button>
			</div>
		</template>
	</Dialog>

	<!-- Add Item Search Dialog -->
	<Dialog v-model="showItemSearchDialog" :options="{ title: __('Add Item'), size: 'md' }">
		<template #body-content>
			<div class="flex flex-col gap-3">
				<!-- //// Neoffice — the category the dish goes into, asked before the dish (asked on 20.12.2026: « il faut demander dans quelle catégorie on le met ») -->
				<div v-if="categories.length" data-add-in-category>
					<label class="block text-start text-sm font-medium text-gray-700 mb-1">{{ __("Category on this card") }}</label>
					<select v-model.number="addHeading" class="w-full px-3 py-2 border border-gray-300 rounded-lg text-base bg-white focus:outline-none focus:ring-2 focus:ring-blue-500">
						<option v-for="heading in categories" :key="heading.at" :value="heading.at">{{ heading.isSub ? '\u00A0\u00A0\u00A0' : '' }}{{ heading.text }}</option>
					</select>
				</div>
				<input
					v-model="itemSearchQuery"
					type="text"
					:placeholder="__('Search items by name...')"
					class="w-full px-3 py-2 border border-gray-300 rounded-lg text-base focus:outline-none focus:ring-2 focus:ring-blue-500"
				/>
				<div class="max-h-48 overflow-y-auto space-y-1">
					<div v-for="item in searchResults" :key="item.name"
						@click="addItem(item)"
						class="px-3 py-2 rounded-lg hover:bg-blue-50 cursor-pointer text-base flex justify-between items-center border border-gray-100">
						<span class="font-medium">{{ item.item_name }}</span>
						<span class="text-sm text-gray-400">{{ item.standard_rate || 0 }}</span>
					</div>
					<div v-if="searchResults.length === 0 && itemSearchQuery && itemSearchQuery.length >= 2" class="text-center py-4">
						<p class="text-base text-gray-400 mb-3">{{ __("No items found for '{0}'", [itemSearchQuery]) }}</p>
						<!-- Creating an item takes the ERP's right to create items (restaurant_can.create_items) -->
						<Button v-if="restaurantStore.can?.create_items" variant="solid" theme="green" size="sm" @click="openCreateItemFromSearch">
							<template #prefix>
								<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
									<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4" />
								</svg>
							</template>
							{{ __("Create '{0}'", [itemSearchQuery]) }}
						</Button>
					</div>
				</div>
			</div>
		</template>
		<template #actions>
			<div class="flex justify-between w-full">
				<Button v-if="restaurantStore.can?.create_items" variant="subtle" size="sm" @click="openCreateItemFromSearch">
					<template #prefix>
						<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4" />
						</svg>
					</template>
					{{ __("Create new item") }}
				</Button>
				<Button variant="subtle" @click="closeItemSearch">{{ __("Close") }}</Button>
			</div>
		</template>
	</Dialog>

	<!-- //// Neoffice — an article is made and changed on the page of « Product Management », opened on that article alone (asked on 23.12.2026: « on a une page exprès pour la création de l'article,
	     //// on reprend cette présentation »): the card editor had a window of its own, with other fields in other places -->
	<ProductManagement
		v-if="articlePage"
		:model-value="true"
		:article="articlePage.article"
		:draft="articlePage.draft"
		:pos-profile="till.profile"
		:company="till.company"
		:currency="till.currency"
		:may-leave="mayLeave"
		@saved="onArticleSaved"
		@update:model-value="articlePage = null"
	/>
</template>

<script setup>
import { ref, reactive, computed, onMounted, onBeforeUnmount, watch, nextTick } from "vue"
import { Button, Dialog, Input } from "frappe-ui"
import { call } from "@/utils/apiWrapper"
import { useToast } from "@/composables/useToast"
import { useRestaurantStore } from "@/stores/restaurant"
import { usePOSShiftStore } from "@/stores/posShift"
//// Neoffice — the article page (asked on 23.12.2026)
import ProductManagement from "@/components/sale/ProductManagement.vue"
import UnsavedQuestion from "@/components/common/UnsavedQuestion.vue"
import { groupForHeading } from "@/utils/dishGroup"
import ItemEditPanel from "@/components/restaurant/ItemEditPanel.vue"
//// Neoffice — the panel of a heading, a drawer like the dish's (asked on 20.12.2026)
import HeadingPanel from "@/components/restaurant/HeadingPanel.vue"
import MenuDesignerDialog from "@/components/restaurant/MenuDesignerDialog.vue"
//// Neoffice — the menus edited at the till (13.12.2026)
import MenuEditorDialog from "@/components/restaurant/MenuEditorDialog.vue"
//// Neoffice — ordering from the card (22.12.2026)
import CardOrderDialog from "@/components/restaurant/CardOrderDialog.vue"
import { badgeLabel } from "@/utils/badgeLabel"
import { cardLabel } from "@/utils/cardLabel"
import { cardColor } from "@/utils/phoneCard"
//// Neoffice — the groups of a card: moved whole, folded by their chevron (asked on 18.12.2026)
import { dishesIn, groupEnd, hiddenRows, landing, moveGroup, moveInto } from "@/utils/cardGroupMoves"
import { headingColorsOf, openingCategory } from "@/utils/cardGroups"
//// Neoffice — the colour choice, wider (asked on 20.12.2026)
import HelpBulb from "@/components/settings/HelpBulb.vue"
import ColorSwatches from "@/components/restaurant/ColorSwatches.vue"
//// Neoffice — where a dish goes on a card: into the category chosen, not at the end (asked on 20.12.2026)
import { HEADING_MAX, categoryOf, defaultHeading, headingNameTaken, headingOf, headingsOf, insertInto, moveToHeading, placeHeading, removeHeading, renameHeading } from "@/utils/cardPlacement"
import CardPreview from "@/components/restaurant/CardPreview.vue"
import { rowsAsTheTillGetsThem } from "@/utils/cardPreview"
import { spellingsOf } from "@/utils/spellings"
import { tintOf } from "@/utils/ticketFamilies"

// initialCard: the card the editor opens on (the till's settings' « Edit » of a card, NeoResto lot 1, task 13)
//// Neoffice — mayLeave: false on the phone of a waiter, whose article page opens no document of the desk
const props = defineProps({ modelValue: Boolean, initialCard: { type: String, default: "" }, mayLeave: { type: Boolean, default: true },
	//// Neoffice — the till the editor works for when no shift is open: the management screen of the desk names it, and until 23.12.2026 the editor read there the prices of no till
	posProfile: { type: String, default: "" }, company: { type: String, default: "" }, currency: { type: String, default: "" } })
const emit = defineEmits([
	"update:modelValue",
	"cards-updated",
	"open-settings",
])

//// Neoffice — closing the editor with a dish panel that holds unsaved edits, or a card whose moves are not saved, asks first (asked on 18.12.2026)
const show = computed({
	get: () => props.modelValue,
	set: (v) => (v ? emit("update:modelValue", v) : leaveCard(() => emit("update:modelValue", false))),
})

function handleClose() {
	show.value = false
	emit("cards-updated")
}

const { showSuccess, showError } = useToast()
const restaurantStore = useRestaurantStore()
const shiftStore = usePOSShiftStore()
const till = computed(() => ({ profile: props.posProfile || shiftStore.profileName || "", company: props.company || shiftStore.profileCompany, currency: props.currency || shiftStore.profileCurrency }))
const cards = ref([])
const cardDetail = ref(null)
const selectedCard = ref(null)
const loading = ref(true)
const saving = ref(false)
const showNewCard = ref(false)
const newCardName = ref("")
const stockData = ref({})
const itemExtraData = ref({})
const openingHours = ref([])
const editingName = ref(false)
const nameInput = ref(null)

// Computed: normal vs permanent cards
const normalCards = computed(() => cards.value.filter((c) => !c.is_permanent))
const permanentCard = computed(() => cards.value.find((c) => c.is_permanent))
const permanentCardName = computed(() => permanentCard.value?.name || null)
const isPermanentCard = computed(
	() => cardDetail.value && permanentCardName.value === cardDetail.value.name,
)

// Category dialog
const showCategoryDialog = ref(false)
const newCategoryName = ref("")
//// Neoffice — the colour of the heading being made, and the item group of the ERP it may start from, with the items that come with it (asked on 20.12.2026)
const newCategoryColor = ref("")
const cardFamilies = ref([])
const newCategoryFamily = ref("")
const familyItems = ref({ own: [], children: [] })
const takeFamilyDishes = ref(true)
const makeSubs = ref(true)

// Item search dialog
const showItemSearchDialog = ref(false)
//// Neoffice — the heading (its place in the list) a dish added goes into, and the category a sub-category goes under (asked on 20.12.2026)
const addHeading = ref(-1)
const newCategoryParent = ref(-1)
//// Neoffice — where the category being made goes is one choice (asked on 23.12.2026): -1 is the card itself, else the category that takes it; a choice made by hand is kept when a group is chosen
const newCategoryIsSub = computed(() => newCategoryParent.value >= 0)
const placeChosen = ref(false)
const placeHelpOpen = ref(false)
const itemSearchQuery = ref("")
const searchResults = ref([])

//// Neoffice — the article page: `{ article }` on an article, by its code, `{ draft }` on a new one, null while it is closed
const articlePage = ref(null)
const canEditArticles = computed(() => Boolean(restaurantStore.can?.edit_items && restaurantStore.can?.edit_prices))

// Drag state: the row held, where its group ends (exclusive), and the row it is over
const dragIdx = ref(null)
const dragEnd = ref(0)
const dragOverIdx = ref(null)
//// Neoffice — the headings folded away by their chevron. Kept by the row itself and not by its place, which changes when a group moves; a card opens with every group unfolded.
const folded = reactive(new Set())
const hidden = computed(() => hiddenRows(cardDetail.value?.items || [], (row) => folded.has(row)))
//// Neoffice — where the group held would land if it were dropped now (asked on 20.12.2026: « on voit pas visuellement assez bien là où on va le poser »): between the visible rows `prev` and `next`,
//// a bar is drawn there and the two rows draw apart. It is the place `moveGroup` really gives (utils/cardGroupMoves.js `landing`), so that the mark and the drop cannot differ.
const landingSlot = computed(() => {
	if (dragIdx.value === null || dragOverIdx.value === null) return null
	const items = cardDetail.value?.items || []
	const told = landing(items, dragIdx.value, dragOverIdx.value)
	if (!told) return null
	let next = null
	for (let i = told.at; i < items.length; i++)
		if (!hidden.value[i]) {
			next = i
			break
		}
	let prev = null
	for (let i = told.at - 1; i >= 0; i--)
		if (!hidden.value[i]) {
			prev = i
			break
		}
	return { next, prev }
})
// The mark a row wears: the bar before it, or after it when it is the last row, and the side it draws away to
const landingMark = (idx) => {
	const slot = landingSlot.value
	if (!slot) return undefined
	if (slot.next === idx) return "before"
	return slot.next === null && slot.prev === idx ? "after" : undefined
}
const landingSpread = (idx) => {
	const slot = landingSlot.value
	if (!slot) return undefined
	if (slot.next === idx) return "down"
	return slot.prev === idx ? "up" : undefined
}
function toggleGroup(row) {
	if (folded.has(row)) folded.delete(row)
	else folded.add(row)
}

// Badge panel state
const selectedBadgeItem = ref(null)
const selectedBadgeItemIdx = ref(null)

//// Neoffice — the categories of the card a manager may put a dish under, and the one the open dish is under (asked on 20.12.2026)
const categories = computed(() => headingsOf(cardDetail.value?.items || []))
const topCategories = computed(() => categories.value.filter((heading) => !heading.isSub))
const categoryOfOpenDish = computed(() =>
	selectedBadgeItemIdx.value === null || !cardDetail.value ? -1 : headingOf(cardDetail.value.items, selectedBadgeItemIdx.value),
)

// The dish open is moved to the end of another category, in the list as it stands
//// Neoffice — saved with the sheet the category was chosen on (`onItemEditSaved`): its « Save » left the move to the card's own, and nothing said so (23.12.2026).
//// So is a dish just put on the card, which has no row of the server's yet: its colour was saved and the dish was not on the card
const openDishMoved = ref(false)
const openDishWaits = computed(() => openDishMoved.value || (!!selectedBadgeItem.value && !selectedBadgeItem.value.name))
watch(selectedBadgeItem, () => (openDishMoved.value = false))
function moveOpenDishTo(heading) {
	const from = selectedBadgeItemIdx.value
	if (from === null || !cardDetail.value) return
	moveToHeading(cardDetail.value.items, from, Number(heading))
	openDishMoved.value = true
	keepOpenDishSelected()
}

// Designer dialog state
const showDesigner = ref(false)
//// Neoffice — the window of the menus, opened from the card editor's list
const showMenuEditor = ref(false)
//// Neoffice — the window that orders from the card (22.12.2026)
const showOrder = ref(false)
//// Neoffice — the menu the menus window opens on: the one whose button was clicked in the card view, none from the list's button (the first)
const menuToOpen = ref("")
//// Neoffice — the menus window opens on a blank menu when it comes from the « + Menu » button
const menuIsNew = ref(false)

// Auto-select first card when dialog opens
watch(show, (val) => {
	if (val) {
		loadCards()
		loadOpeningHours()
	}
})

// Visibility summary: which time slots use this card
function fmtTime(t) {
	if (!t) return ""
	const parts = t.split(":")
	return `${parts[0].padStart(2, "0")}:${parts[1] || "00"}`
}
const cardSlots = computed(() => {
	if (!selectedCard.value) return []
	return openingHours.value
		.filter((slot) => slot.restaurant_card === selectedCard.value)
		.map(
			(slot) =>
				`${slot.day_of_week} ${fmtTime(slot.from_time)}-${fmtTime(slot.to_time)}${slot.label ? " (" + slot.label + ")" : ""}`,
		)
})

//// Neoffice — a menu saved from the menu editor may have been put on the card on screen: read the card again, and tell the till
function menuSaved() {
	//// Neoffice — rows moved or added and not saved are not read over: the card says of its menus (name, price) what is read again, the rows stay as the manager left them
	if (selectedCard.value && rowsAreUnsaved()) loadItemExtraData(selectedCard.value)
	else if (selectedCard.value) loadCardDetail(selectedCard.value)
	emit("cards-updated")
}

//// Neoffice — a menu button of the card view sets its menu (asked on 18.12.2026: what is in the button, not its place, which is the till's)
function editMenuFromCard(menu) {
	menuToOpen.value = menu || ""
	menuIsNew.value = false
	showMenuEditor.value = true
}

//// Neoffice — « + Menu »: the drawer opens on a menu still to write, put on this card
function addMenu() {
	menuToOpen.value = ""
	menuIsNew.value = true
	showMenuEditor.value = true
}

function selectCard(name) {
	selectedCard.value = name
	selectedBadgeItem.value = null
	selectedBadgeItemIdx.value = null
	loadCardDetail(name)
}

async function selectOrCreatePermanentCard() {
	if (permanentCard.value) {
		selectCard(permanentCard.value.name)
		return
	}
	// Auto-create the restaurant's permanent card. The server picks its name: a card is named by its card name, unique on
	// the whole site, and another restaurant may already hold "Permanent items".
	try {
		const permanent = await call(
			"pos_next.api.restaurant.get_or_create_permanent_card",
			restaurantStore.ofTheRestaurant(),
		)
		if (permanent?.created) showSuccess(__("Permanent card created"))
		await loadCards()
		if (permanent) selectCard(permanent.name)
	} catch (error) {
		showError(__("Failed to create permanent card"))
	}
}

async function loadCards() {
	loading.value = true
	try {
		// The cards of the till's restaurant, by the server's rule (a card that names no restaurant is the default
		// restaurant's)
		const res = await call(
			"pos_next.api.restaurant.get_restaurant_cards",
			restaurantStore.ofTheRestaurant(),
		)
		if (res) cards.value = res
		// The card asked for, when it is one of the restaurant's; else the first one, if none is selected
		if (props.initialCard && !selectedCard.value && cards.value.some((card) => card.name === props.initialCard)) {
			selectCard(props.initialCard)
		} else if (cards.value.length > 0 && !selectedCard.value) {
			selectCard(cards.value[0].name)
		}
	} catch (error) {
		showError(__("Failed to load cards"))
	} finally {
		loading.value = false
	}
}

async function loadOpeningHours() {
	try {
		const res = await call(
			"pos_next.api.restaurant.get_restaurant_settings",
			restaurantStore.ofTheRestaurant(),
		)
		openingHours.value = res?.opening_hours || []
	} catch {
		openingHours.value = []
	}
}

async function loadCardDetail(name) {
	try {
		const doc = await call("frappe.client.get", {
			doctype: "Restaurant Card",
			name,
		})
		if (doc) {
			folded.clear()
			cardDetail.value = {
				name: doc.name,
				card_name: doc.card_name,
				is_permanent: !!doc.is_permanent,
				is_active: !!doc.is_active,
				// //// Neoffice — the group the till opens on (asked on 18.12.2026), kept only when it is a category the card has
				default_category: openingCategory({ default_category: doc.default_category, items: doc.items }) || "",
				items: (doc.items || []).map((i) => ({
					//// Neoffice — which row of the card it is: the save finds it again (see saveCard)
					name: i.name,
					item_type: i.item_type,
					label: i.label,
					item: i.item,
					item_name: i.item_name,
					menu: i.menu,
					price: i.price,
					sort_order: i.sort_order,
					disabled: !!i.disabled,
					is_subcategory: !!i.is_subcategory,
					color: cardColor(i.color) || "",
				})),
			}
			loadedStructure.value = structureOf(cardDetail.value.items)
			// Load stock data and extra data (description, badges)
			loadStockData(name)
			loadItemExtraData(name)
		}
	} catch (error) {
		showError(__("Failed to load card"))
	}
}

//// Neoffice — what the card's rows are and in which order, as the server last gave them (or the editor saved them): what the manager has moved or added since is not saved yet, and a dish saved in
//// its panel must not read the card again over it (asked on 18.12.2026: the card view makes moving easy, and the reading dropped the moves without a word)
const loadedStructure = ref("")
const structureOf = (items) =>
	JSON.stringify((items || []).map((row) => [row.item_type, row.label, row.item, row.menu, row.is_subcategory ? 1 : 0, cardColor(row.color) || ""]))
const rowsAreUnsaved = () => structureOf(cardDetail.value?.items) !== loadedStructure.value
//// Neoffice — the same, for the screen: what waits for the save of the card is said beside its button (23.12.2026)
const cardIsUnsaved = computed(() => !!cardDetail.value && rowsAreUnsaved())

async function loadStockData(cardName) {
	try {
		const res = await call("pos_next.api.restaurant.get_card_items_stock", {
			card_name: cardName,
		})
		stockData.value = res || {}
	} catch {
		stockData.value = {}
	}
}

async function loadItemExtraData(cardName) {
	try {
		const res = await call("pos_next.api.restaurant.get_card_items_extra", {
			card_name: cardName,
			//// Neoffice — the articles on screen, those added since the last save too: the list said « Add a description » of an article just made, which had one (asked on 23.12.2026)
			items: JSON.stringify([...new Set((cardDetail.value?.items || []).filter((row) => row.item_type === "Item" && row.item).map((row) => row.item))]),
		})
		itemExtraData.value = res || {}
	} catch {
		itemExtraData.value = {}
	}
}

function onItemEditSaved(changes) {
	// Refresh extra data and stock after item edit
	if (cardDetail.value?.name) {
		loadItemExtraData(cardDetail.value.name)
		loadStockData(cardDetail.value.name)
		// Update the item in the card detail with new values
		if (selectedBadgeItem.value) {
			if (changes?.cardPrice !== undefined) {
				selectedBadgeItem.value.price = changes.cardPrice
			}
			if (changes?.disabled !== undefined) {
				selectedBadgeItem.value.disabled = changes.disabled
			}
		}
		if (rowsAreUnsaved()) {
			//// Neoffice — rows moved or added and not saved: the card is not read again over them. The dish was saved by its panel, so its other rows on this card follow it here.
			if (selectedBadgeItem.value && changes?.disabled !== undefined)
				for (const row of cardDetail.value.items)
					if (row.item_type === "Item" && row.item === selectedBadgeItem.value.item) row.disabled = !!changes.disabled
			if (openDishWaits.value) saveCard()
		} else {
			// Reload card detail to get fresh data
			cardReading = loadCardDetail(cardDetail.value.name)
		}
	}
	selectedBadgeItemIdx.value = null
	selectedBadgeItem.value = null
	//// Neoffice — the till behind shows it at once: it kept the old colour and the old options until the editor was closed (asked on 23.12.2026)
	emit("cards-updated")
}

async function saveCard() {
	saving.value = true
	try {
		const doc = await call("frappe.client.get", {
			doctype: "Restaurant Card",
			name: cardDetail.value.name,
		})
		//// Neoffice — a row the card already has keeps what the editor does not show (the text printed in place of a price, typed at the desk): the save wrote it anew without it (23.12.2026)
		const held = new Map((doc.items || []).filter((row) => row.name).map((row) => [row.name, row]))
		doc.items = cardDetail.value.items.map((item, idx) => ({
			...held.get(item.name),
			idx: idx + 1,
			item_type: item.item_type,
			label: item.label,
			item: item.item,
			menu: item.menu,
			price: item.price || 0,
			sort_order: idx,
			disabled: item.disabled ? 1 : 0,
			is_subcategory: item.item_type === "Category" && item.is_subcategory ? 1 : 0,
			//// Neoffice — the colour of a heading (asked on 20.12.2026)
			color: item.item_type === "Category" ? cardColor(item.color) || "" : "",
		}))
		// //// Neoffice — the group the till opens on: a group taken off the card is forgotten (asked on 18.12.2026)
		doc.default_category = openingCategory(cardDetail.value) || ""
		const kept = await call("frappe.client.save", { doc })
		//// Neoffice — a row just made has its name now: the next save finds it again
		cardDetail.value.items.forEach((row, at) => (row.name = kept?.items?.[at]?.name || row.name))
		loadedStructure.value = structureOf(cardDetail.value.items)
		showSuccess(__("Card saved"))
		loadCards()
		emit("cards-updated")
		return true
	} catch (error) {
		showError(__("Failed to save card"))
		return false
	} finally {
		saving.value = false
	}
}

async function createCard() {
	try {
		const doc = await call("frappe.client.insert", {
			doc: {
				doctype: "Restaurant Card",
				restaurant: restaurantStore.tillRestaurant,
				card_name: newCardName.value,
				is_active: 1,
				items: [],
			},
		})
		showSuccess(__("Card created"))
		showNewCard.value = false
		newCardName.value = ""
		loadCards()
		if (doc) {
			leaveCard(() => selectCard(doc.name))
		}
	} catch (error) {
		showError(__("Failed to create card"))
	}
}

async function deleteCard() {
	try {
		await call("frappe.client.delete", {
			doctype: "Restaurant Card",
			name: cardDetail.value.name,
		})
		showSuccess(__("Card deleted"))
		cardDetail.value = null
		selectedCard.value = null
		loadCards()
	} catch (error) {
		showError(__("Failed to delete card"))
	}
}

//// Neoffice — the edits of a dish are not lost when another dish is opened: the panel says what it holds, and the editor asks
// (asked on 18.12.2026: « on perd ce qu'on a fait dans le premier »). Save and go on, drop the edits and go on, or stay.
const itemPanel = ref(null)
const showUnsaved = ref(false)
const savingBeforeLeaving = ref(false)
//// Neoffice — what the question is about: the dish open in its panel, or the rows of the card (moved or added, not saved)
const asking = ref("item")
let afterQuestion = null
let cardReading = null

function closeItemPanel() {
	selectedBadgeItemIdx.value = null
	selectedBadgeItem.value = null
}

function leaveItem(go) {
	if (selectedBadgeItem.value && itemPanel.value?.hasChanges) {
		afterQuestion = go
		asking.value = "item"
		showUnsaved.value = true
		return
	}
	go()
}

//// Neoffice — the moves of a card are not lost without a word (asked on 18.12.2026: the card view makes moving easy, and choosing another card on the left,
//// or closing the editor, dropped them). The dish open is asked about first, then the card. Save and go on, drop and go on, or stay.
const holdsMoves = () => !!cardDetail.value && rowsAreUnsaved()

function leaveCard(go) {
	leaveItem(() => {
		if (holdsMoves()) {
			afterQuestion = go
			asking.value = "card"
			showUnsaved.value = true
			return
		}
		go()
	})
}

// The browser asks before the page is left or reloaded, with its own words
function warnBeforeUnload(event) {
	if (!props.modelValue || !holdsMoves()) return
	event.preventDefault()
	event.returnValue = ""
}

function goOn() {
	const go = afterQuestion
	afterQuestion = null
	showUnsaved.value = false
	if (go) go()
}

async function saveThenGoOn() {
	if (savingBeforeLeaving.value) return
	savingBeforeLeaving.value = true
	try {
		if (asking.value === "card") {
			// the card was refused (the toast says why): it stays, with its moves
			if (!(await saveCard())) return
			goOn()
			return
		}
		const saved = await itemPanel.value?.save()
		if (!saved) return // the panel said why (a refusal, a cancelled question): the dish stays open with its edits
		// the card is read again after a save: go on with the fresh rows
		if (cardReading) await cardReading
		goOn()
	} finally {
		savingBeforeLeaving.value = false
	}
}

function stayOnItem() {
	afterQuestion = null
	showUnsaved.value = false
}

function selectItemForBadges(item, idx) {
	if (selectedBadgeItemIdx.value === idx) {
		selectedBadgeItem.value = null
		selectedBadgeItemIdx.value = null
	} else {
		selectedBadgeItem.value = item
		selectedBadgeItemIdx.value = idx
	}
}

function openDesigner() {
	showDesigner.value = true
}

// //// Neoffice — the wizard of the card is Nora's chat, which the desk holds: its list of the cards starts it at once with this link
function composeWithNora() {
	window.open("/app/restaurant-card#compose-with-nora", "_blank", "noopener")
}

// The opening hours are the till's settings' « Hours and cards » tab (NeoResto lot 1, task 13)
function openScheduleSettings() {
	//// Neoffice — the editor is left only when the question about its unsaved changes is answered
	leaveCard(() => {
		emit("update:modelValue", false)
		emit("open-settings", "hours")
	})
}

async function duplicateCard() {
	try {
		const res = await call("pos_next.api.restaurant.duplicate_card", {
			card_name: cardDetail.value.name,
		})
		showSuccess(__("Card duplicated"))
		await loadCards()
		if (res) {
			leaveCard(() => selectCard(res.name))
		}
	} catch (error) {
		showError(__("Failed to duplicate card"))
	}
}

async function toggleCardActive() {
	try {
		await call("frappe.client.set_value", {
			doctype: "Restaurant Card",
			name: cardDetail.value.name,
			fieldname: "is_active",
			value: cardDetail.value.is_active ? 1 : 0,
		})
		loadCards()
	} catch {
		/* silent */
	}
}

function startRename() {
	editingName.value = true
	nextTick(() => {
		nameInput.value?.focus()
		nameInput.value?.select()
	})
}

async function finishRename() {
	editingName.value = false
	if (!cardDetail.value.card_name) return
	const oldName = cardDetail.value.name
	const newName = cardDetail.value.card_name.trim()
	if (oldName === newName) return
	try {
		await call("frappe.client.rename_doc", {
			doctype: "Restaurant Card",
			old_name: oldName,
			new_name: newName,
		})
		cardDetail.value.name = newName
		selectedCard.value = newName
		await loadCards()
		showSuccess(__("Card renamed"))
	} catch (error) {
		showError(__("Failed to rename card"))
		cardDetail.value.card_name = oldName
	}
}

// //// Neoffice — one group at a time opens the till; pressing the one chosen gives it up (asked on 18.12.2026)
function toggleOpeningGroup(row) {
	cardDetail.value.default_category = cardDetail.value.default_category === row.label ? "" : row.label
}

//// Neoffice — the places a category may go (asked on 23.12.2026), as the options of one choice: the card itself, then each category of the card
const placesFor = (headings) => [{ at: -1, text: __("Directly on the card") }, ...headings.map((heading) => ({ at: heading.at, text: __("In {0}", [heading.label]) }))]
const placesOfNewCategory = computed(() => placesFor(topCategories.value))
const placeHelp = computed(() => __("Directly on the card, it has its own button in the first row at the till. In another category, its button shows once that one is chosen. It takes the last place there: drag it to move it."))

function choosePlace(at) {
	newCategoryParent.value = at
	placeChosen.value = true
}

// The category of the card that bears the name of a group above the one chosen, the nearest first: « Digestives », a group of « Drinks », goes into « Drinks »
function placeOfFamily(name) {
	const byName = new Map(cardFamilies.value.map((family) => [family.name, family]))
	const seen = new Set()
	for (let parent = byName.get(name)?.parent; parent && !seen.has(parent); parent = byName.get(parent)?.parent) {
		seen.add(parent)
		const held = topCategories.value.find((heading) => heading.label.trim().toLowerCase() === parent.trim().toLowerCase())
		if (held) return held.at
	}
	return -1
}

// The name of the category a heading of the list is in, "" for one that stands on the card itself
const holderOf = (idx) => cardDetail.value?.items[categoryOf(cardDetail.value.items, idx)]?.label || ""

//// Neoffice — the item groups of the ERP that hold articles for sale, as the options of the window, in the order of their tree (a group under its parent, indented), each with the number of its articles
const familyOptions = computed(() => {
	const known = new Set(cardFamilies.value.map((family) => family.name))
	const out = []
	const walk = (parent, depth) => {
		for (const family of cardFamilies.value.filter((f) => (known.has(f.parent) ? f.parent : "") === parent).sort((a, b) => a.name.localeCompare(b.name))) {
			out.push({ ...family, indent: "\u00a0\u00a0".repeat(depth) })
			walk(family.name, depth + 1)
		}
	}
	walk("", 0)
	return out
})
const familyChildren = computed(() => familyItems.value.children || [])
// A sub-group becomes a sub-category only under a category: a card has two levels
const canMakeSubs = computed(() => !newCategoryIsSub.value && familyChildren.value.some((child) => child.items.length))
// What the group chosen brings: its own articles, and its sub-groups as sub-categories or folded in, the articles already on the card left out
const familyPlan = computed(() => {
	const onCard = new Set((cardDetail.value?.items || []).filter((row) => row.item_type === "Item").map((row) => row.item))
	const fresh = (list) => (list || []).filter((dish) => !onCard.has(dish.name))
	const everything = (familyItems.value.own?.length || 0) + familyChildren.value.reduce((sum, child) => sum + child.items.length, 0)
	const own = fresh(familyItems.value.own)
	let subs = []
	let folded = []
	if (canMakeSubs.value && makeSubs.value) subs = familyChildren.value.map((child) => ({ label: child.name, color: child.color, items: fresh(child.items) })).filter((child) => child.items.length)
	else folded = familyChildren.value.flatMap((child) => fresh(child.items))
	const total = own.length + folded.length + subs.reduce((sum, sub) => sum + sub.items.length, 0)
	return { own: [...own, ...folded], subs, total, already: everything - (own.length + familyChildren.value.reduce((sum, child) => sum + fresh(child.items).length, 0)) }
})

async function loadFamilies() {
	try {
		cardFamilies.value = (await call("pos_next.api.restaurant.get_card_families", { pos_profile: till.value.profile })) || []
	} catch {
		cardFamilies.value = []
	}
}

// Choosing a group fills the name and the colour, and reads its articles
watch(newCategoryFamily, async (name) => {
	familyItems.value = { own: [], children: [] }
	if (!placeChosen.value) newCategoryParent.value = placeOfFamily(name)
	if (!name) return
	newCategoryName.value = name
	const family = cardFamilies.value.find((f) => f.name === name)
	if (family?.color) newCategoryColor.value = family.color
	try {
		const answer = await call("pos_next.api.restaurant.get_family_items", { item_group: name, pos_profile: till.value.profile })
		if (newCategoryFamily.value === name) familyItems.value = { own: answer?.own || [], children: answer?.children || [] }
	} catch {
		/* the heading is made without the articles */
	}
})

const dishRowOf = (dish) => ({ item_type: "Item", item_name: dish.item_name, item: dish.name, menu: null, price: dish.standard_rate || 0, disabled: false })

//// Neoffice — the name asked for, cut to the length the card stores, and refused when the card already has it there
const newCategoryProblem = computed(() => {
	const name = newCategoryName.value.trim()
	if (!name) return ""
	const parent = newCategoryIsSub.value ? topCategories.value.find((heading) => heading.at === newCategoryParent.value)?.label || "" : ""
	return headingNameTaken(cardDetail.value?.items || [], name, Boolean(parent), parent) ? __("This card already has a category with this name") : ""
})

function addCategory() {
	if (newCategoryName.value.trim() && !newCategoryProblem.value) {
		const row = {
			item_type: "Category",
			label: newCategoryName.value.trim().slice(0, HEADING_MAX),
			item: null,
			menu: null,
			price: 0,
			disabled: false,
			// //// Neoffice — a sub-category: a second level under the category above it
			is_subcategory: newCategoryIsSub.value,
			//// Neoffice — the colour the heading was given (asked on 20.12.2026)
			color: cardColor(newCategoryColor.value) || "",
		}
		const items = cardDetail.value.items
		//// Neoffice — what a group of the ERP brings, read before the heading goes in (the articles already on the card are left out)
		const plan = takeFamilyDishes.value && newCategoryFamily.value ? familyPlan.value : { own: [], subs: [] }
		let at
		//// Neoffice — a sub-category goes at the end of the category chosen, a category at the end of the card (asked on 20.12.2026)
		if (newCategoryIsSub.value && newCategoryParent.value >= 0 && newCategoryParent.value < items.length) {
			at = groupEnd(items, newCategoryParent.value)
			items.splice(at, 0, row)
		} else {
			items.push(row)
			at = items.length - 1
		}
		for (const dish of plan.own) insertInto(items, at, dishRowOf(dish))
		//// Neoffice — the sub-groups of the group, as sub-categories one after the other at the end of the new category
		for (const sub of plan.subs) {
			const subAt = groupEnd(items, at)
			items.splice(subAt, 0, { item_type: "Category", label: sub.label, item: null, menu: null, price: 0, disabled: false, is_subcategory: true, color: cardColor(sub.color) || "" })
			for (const dish of sub.items) insertInto(items, subAt, dishRowOf(dish))
		}
		newCategoryName.value = ""
		showCategoryDialog.value = false
		if (plan.own.length || plan.subs.length) loadItemExtraData(cardDetail.value.name)
	}
}

// //// Neoffice — what a row of the card says without a click (see the template): the colour, the name, the initial, the price, and the level of a row under a category or a sub-category
function openCategoryDialog() {
	newCategoryParent.value = -1
	placeChosen.value = false
	placeHelpOpen.value = false
	//// Neoffice — a fresh window each time: no colour, no group chosen, the groups of the ERP read again (asked on 20.12.2026)
	newCategoryColor.value = ""
	newCategoryName.value = ""
	newCategoryFamily.value = ""
	takeFamilyDishes.value = true
	makeSubs.value = true
	loadFamilies()
	showCategoryDialog.value = true
}

//// Neoffice — the panel of a heading is a drawer docked at the right, like the dish's (asked on 20.12.2026: « il faut faire ça beaucoup plus grand, beaucoup plus visuel, qu'on sache où on est »,
//// « faire plutôt sur le tiroir »). It shows where the heading stands and the structure of the card, and what is changed in it is made to the card's list at once, saved by the card's « Save ».
//// The heading is held by its row, not by its place, which changes when a group moves.
const headingRow = ref(null)
const headingName = ref("")
const headingProblem = ref("")
const headingAt = computed(() => (headingRow.value && cardDetail.value ? cardDetail.value.items.indexOf(headingRow.value) : -1))
// Another card opened, or the heading taken off: there is no heading to show any more
watch(headingAt, (at) => {
	if (at < 0 && headingRow.value) headingRow.value = null
})

function openHeadingDrawer(idx) {
	const row = cardDetail.value?.items[idx]
	if (!row || row.item_type !== "Category") return
	headingRow.value = row
	headingName.value = row.label || ""
	headingProblem.value = ""
}

//// Neoffice — the sheet of a category saves the card it is on, as the sheet of a dish saves the dish (23.12.2026): refused, the sheet stays, the toast says why
async function saveOpenHeading() {
	if (await saveCard()) closeHeadingDrawer()
}

function closeHeadingDrawer() {
	headingRow.value = null
	headingProblem.value = ""
}

// Another heading of the card, one click from the structure
function selectHeading(at) {
	openHeadingDrawer(at)
}

// A change is tried on a copy of the list first: a name another heading of the same place already has, or a level the place does not allow, is refused with its reason and changes nothing
function headingChangeProblem(change) {
	const card = cardDetail.value
	const at = headingAt.value
	if (!card || at < 0) return ""
	const copy = { items: card.items.map((row) => ({ ...row })), default_category: card.default_category }
	const moved = change(copy, at)
	const headings = headingsOf(copy.items)
	const mine = headings.find((heading) => heading.at === (moved >= 0 ? moved : at))?.text
	if (headings.filter((heading) => String(heading.text).trim().toLowerCase() === String(mine).trim().toLowerCase()).length > 1) return __("This card already has a category with this name")
	return ""
}

function renameOpenHeading(value) {
	headingName.value = value
	const name = value.trim().slice(0, HEADING_MAX)
	if (!name) {
		headingProblem.value = __("A category needs a name")
		return
	}
	headingProblem.value = headingChangeProblem((copy, at) => {
		renameHeading(copy, at, name)
	})
	if (!headingProblem.value) renameHeading(cardDetail.value, headingAt.value, name)
}

//// Neoffice — the heading goes, with everything it holds, where the one choice of its drawer says (asked on 23.12.2026)
function placeOpenHeading(parent) {
	headingProblem.value = headingChangeProblem((copy, at) => placeHeading(copy, at, parent))
	if (!headingProblem.value) placeHeading(cardDetail.value, headingAt.value, parent)
}

function colourOpenHeading(value) {
	if (headingRow.value) headingRow.value.color = cardColor(value) || ""
}

function removeOpenHeading(withDishes) {
	const at = headingAt.value
	if (at < 0 || !cardDetail.value) return
	// The dish open may be one of those that leave: its panel closes with it
	const open = selectedBadgeItem.value
	removeHeading(cardDetail.value, at, withDishes)
	if (open && !cardDetail.value.items.includes(open)) closeItemPanel()
	else keepOpenDishSelected()
	closeHeadingDrawer()
}

// A dish of the heading opens in its own drawer, which takes the place of this one
function openDishOfHeading(at) {
	const row = cardDetail.value?.items[at]
	if (!row) return
	closeHeadingDrawer()
	leaveItem(() => selectItemForBadges(row, cardDetail.value.items.indexOf(row)))
}

function moveDishOfHeading({ from, to }) {
	const rows = cardDetail.value?.items
	if (!rows || to === headingAt.value) return
	moveToHeading(rows, from, to)
}

const dishPriceText = (row) => (Number(row.price) ? formatPrice(row.price) : formatPrice(extraOf(row)?.default_price || 0))

//// Neoffice — Esc closes the heading drawer, as it closes the dish's
function onHeadingEscape(event) {
	if (event.key !== "Escape" || !headingRow.value) return
	if (document.querySelector("[role='dialog']")) return
	event.stopPropagation()
	closeHeadingDrawer()
}
watch(headingRow, (open, before) => {
	if (open && !before) document.addEventListener("keydown", onHeadingEscape, true)
	if (!open && before) document.removeEventListener("keydown", onHeadingEscape, true)
})
onBeforeUnmount(() => document.removeEventListener("keydown", onHeadingEscape, true))



// What the server says of the dish of a row, or of the menu of a menu row (see get_card_items_extra)
//// Neoffice — the card seen as the till draws it (asked on 18.12.2026), layer 1 of the visual editor: the list stays the way to edit, the card is only seen. What it draws is what the list holds now,
//// not what was saved.
const view = ref("list")
const previewRows = computed(() => rowsAsTheTillGetsThem(cardDetail.value?.items || [], extraOf))

function extraOf(item) {
	return itemExtraData.value[item.item_type === "Menu" ? item.menu : item.item]
}

//// Neoffice — a dish with no colour of its own takes the one of its heading, else its item group's (asked on 20.12.2026; the heading first since 23.12.2026: the category's colour is the one chosen on the card)
const rowColors = computed(() => headingColorsOf(cardDetail.value?.items || []))
function colorOf(item, idx) {
	const extra = extraOf(item) || {}
	return cardColor(extra.custom_color) || (idx === undefined ? null : rowColors.value[idx]) || cardColor(extra.service_color) || null
}

//// Neoffice — the colour the open dish has from the card, and the heading that gives it: the one it stands under, else the category above that one
const colourGivenToOpenDish = computed(() => {
	const rows = cardDetail.value?.items || []
	const own = categoryOfOpenDish.value
	const giver = own < 0 ? null : [rows[own], rows[categoryOf(rows, own)]].find((row) => cardColor(row?.color))
	return giver ? { color: cardColor(giver.color), name: giver.label } : { color: "", name: "" }
})

// The coloured edge of a row of the list: a dish's colour, or the colour a heading was given
function rowEdge(item, idx) {
	const color = item.item_type === "Category" ? cardColor(item.color) : item.item_type === "Item" ? colorOf(item, idx) : null
	return color ? { borderLeft: `4px solid ${color}` } : null
}

//// Neoffice — a dish is said by its article's name, never by one the card kept (asked on 23.12.2026); the card's text is the last resort, for an article that can no longer be read
function nameOf(item) {
	return extraOf(item)?.item_name || item.item_name || item.label || item.item || item.menu
}

function initialOf(item) {
	return (nameOf(item) || "").trim().charAt(0).toUpperCase()
}

function formatPrice(value) {
	return Number(value || 0).toFixed(2)
}

// 0: a category, 1: a sub-category or an item under a category, 2: an item under a sub-category
const levels = computed(() => {
	let current = 1
	return (cardDetail.value?.items || []).map((row) => {
		if (row.item_type === "Category") {
			current = row.is_subcategory ? 2 : 1
			return row.is_subcategory ? 1 : 0
		}
		return current
	})
})

//// Neoffice — the dish goes into the category chosen, after its dishes, and not at the end of the card (asked on 20.12.2026: « il me le plante tout au fond »)
function openItemSearch(heading = null) {
	addHeading.value = heading === null ? defaultHeading(cardDetail.value?.items || [], selectedBadgeItemIdx.value) : heading
	showItemSearchDialog.value = true
}

function addItem(item) {
	const row = {
		item_type: "Item",
		item_name: item.item_name,
		item: item.name,
		menu: null,
		price: item.standard_rate || 0,
		disabled: false,
	}
	insertInto(cardDetail.value.items, addHeading.value, row)
	closeItemSearch()
	loadItemExtraData(cardDetail.value.name)
	return row
}

function closeItemSearch() {
	showItemSearchDialog.value = false
	itemSearchQuery.value = ""
	searchResults.value = []
}

//// Neoffice — the article page on a new article: the name searched, and the item group the category suggests (asked on 23.12.2026: « j'ai créé des bières […] j'ai tout laissé dans produits »)
async function openCreateItemFromSearch() {
	showItemSearchDialog.value = false
	const draft = { item_name: itemSearchQuery.value.trim(), item_group: "", is_stock_item: false }
	try {
		const [groups, defaults] = await Promise.all([
			call("pos_next.api.product_management.get_item_groups", { pos_profile: till.value.profile }),
			call("pos_next.api.product_management.get_product_defaults"),
		])
		draft.item_group = groupForHeading(cardDetail.value.items, addHeading.value, {
			names: (groups || []).map((group) => group.name),
			groupOf: (row) => extraOf(row)?.item_group || "",
			usual: defaults?.item_group || "",
		})
	} catch (error) {
		// The page asks for the group
		console.warn("[CardEditor] No item group could be proposed", error)
	}
	articlePage.value = { article: "", draft }
}

function openArticle(code) {
	articlePage.value = { article: code, draft: null }
}

function onArticleSaved(article) {
	if (article.created) {
		const row = addItem({ name: article.name, item_name: article.item_name, standard_rate: article.price })
		//// Neoffice — a dish just made opens on its sheet, with how it is sold on the card (portions, spice, badges, colour): asked on 20.12.2026
		nextTick(() => leaveItem(() => selectItemForBadges(row, cardDetail.value.items.indexOf(row))))
		return
	}
	//// Neoffice — the buttons that had the article's price follow it, as they do on the server (item_prices.follow); a price of the card's own stays
	const rows = cardDetail.value.items.filter((row) => row.item_type === "Item" && row.item === article.name)
	const before = Number(itemExtraData.value[article.name]?.default_price) || 0
	for (const row of rows) {
		row.item_name = article.item_name
		if (before && Number(row.price) === before) row.price = article.price
	}
	loadItemExtraData(cardDetail.value.name)
	itemPanel.value?.readArticle?.()
	emit("cards-updated")
}

let searchTimeout = null
function searchItems() {
	clearTimeout(searchTimeout)
	searchTimeout = setTimeout(async () => {
		if (!itemSearchQuery.value || itemSearchQuery.value.length < 2) {
			searchResults.value = []
			return
		}
		try {
			//// Neoffice — one condition per spelling of the word (« roesti » finds « Rœsti », asked on 18.12.2026), and the price the till sells the dish at, from its price list
			//// (the list read the standard rate alone and showed « 0 » beside a dish that has a price, asked on 20.12.2026)
			const res = await call("pos_next.api.restaurant.search_items_for_card", {
				forms: JSON.stringify(spellingsOf(itemSearchQuery.value)),
				pos_profile: till.value.profile,
			})
			searchResults.value = res || []
		} catch {
			searchResults.value = []
		}
	}, 300)
}

// Trigger search when query changes
watch(itemSearchQuery, () => searchItems())

// --- Drag and Drop ---
function onDragStart(idx, event) {
	dragIdx.value = idx
	//// Neoffice — a heading carries the rows of its group, a dish only itself
	dragEnd.value = groupEnd(cardDetail.value.items, idx)
	event.dataTransfer.effectAllowed = "move"
}

function endDrag() {
	dragIdx.value = null
	dragOverIdx.value = null
}

function onDragOver(idx, event) {
	event.dataTransfer.dropEffect = "move"
	dragOverIdx.value = idx
}

//// Neoffice — the pointer between two rows, or past the last one, keeps the place last aimed at and still lets the drop through; leaving the list clears it
function onListDragOver(event) {
	if (dragIdx.value !== null && event.dataTransfer) event.dataTransfer.dropEffect = "move"
}

function onListDragLeave(event) {
	if (!event.currentTarget.contains(event.relatedTarget)) dragOverIdx.value = null
}

function onListDrop() {
	// A drop on a row was made by the row (and ended the drag); this one is on the gap between rows
	if (dragIdx.value !== null && dragOverIdx.value !== null) onDrop(dragOverIdx.value)
	else endDrag()
}

function onDrop(targetIdx) {
	const fromIdx = dragIdx.value
	if (fromIdx === null || fromIdx === targetIdx) {
		dragOverIdx.value = null
		return
	}
	//// Neoffice — the whole group moves, not its heading alone (it left the dishes behind)
	moveGroup(cardDetail.value.items, fromIdx, targetIdx)
	keepOpenDishSelected()
	dragIdx.value = null
	dragOverIdx.value = null
}

//// Neoffice — a move asked in the card view (layer 2, asked on 18.12.2026: « déplacer les boutons »): the same move as in the list, made in the same list, saved by « Save » like any other
function moveInCardView({ from, to, into }) {
	if (into) moveInto(cardDetail.value.items, from, to)
	else moveGroup(cardDetail.value.items, from, to)
	keepOpenDishSelected()
}

//// Neoffice — a dish opened from the card view (layer 3, asked on 18.12.2026: « un double clic […] un petit crayon »): the same panel as the list's, and the same question when the dish open holds edits.
//// The dish already open stays open (a click on its row in the list closes it).
function editFromCard(idx) {
	const row = cardDetail.value?.items[idx]
	if (!row || row.item_type !== "Item" || selectedBadgeItemIdx.value === idx) return
	leaveItem(() => selectItemForBadges(row, idx))
}

//// Neoffice — the dish open is found again by the row itself after a move: the number of its place changed
function keepOpenDishSelected() {
	if (!selectedBadgeItem.value) return
	const at = cardDetail.value.items.indexOf(selectedBadgeItem.value)
	selectedBadgeItemIdx.value = at >= 0 ? at : null
}

//// Neoffice — Esc closes the dish drawer, asking first when it holds unsaved edits (the key is shown in its foot)
function onDrawerEscape(event) {
	if (event.key !== "Escape" || !selectedBadgeItem.value) return
	// A dialog opened from the drawer (image search, save question) takes the key first
	if (document.querySelector("[role='dialog']")) return
	event.stopPropagation()
	leaveItem(closeItemPanel)
}
watch(selectedBadgeItem, (open, before) => {
	if (open && !before) document.addEventListener("keydown", onDrawerEscape, true)
	if (!open && before) document.removeEventListener("keydown", onDrawerEscape, true)
})
onBeforeUnmount(() => document.removeEventListener("keydown", onDrawerEscape, true))
onBeforeUnmount(() => window.removeEventListener("beforeunload", warnBeforeUnload))

onMounted(() => {
	window.addEventListener("beforeunload", warnBeforeUnload)
	loadCards()
	loadOpeningHours()
})
</script>

<style scoped>
.fade-enter-active,
.fade-leave-active {
	transition: opacity 0.2s;
}

.fade-enter-from,
.fade-leave-to {
	opacity: 0;
}

/* //// Neoffice — where a dragged group will land (asked on 20.12.2026: « on voit pas visuellement assez bien là où on va le poser »): the two rows beside the place draw apart to open it, and a bar
   //// in the signal colour, a gesture's colour, fills it; the bar belongs to the row after the place (before it), or to the last row when the group goes last. */
[data-card-row][data-spread="down"] {
	transform: translateY(7px);
}

[data-card-row][data-spread="up"] {
	transform: translateY(-7px);
}

[data-card-row][data-landing] {
	position: relative;
}

[data-card-row][data-landing="before"]::before,
[data-card-row][data-landing="after"]::after {
	content: "";
	position: absolute;
	left: -4px;
	right: -4px;
	height: 4px;
	border-radius: 2px;
	background: #f55d1a;
	box-shadow: 0 0 0 3px rgb(245 93 26 / 0.18);
	pointer-events: none;
	z-index: 5;
}

[data-card-row][data-landing="before"]::before {
	top: -11px;
}

[data-card-row][data-landing="after"]::after {
	bottom: -11px;
}

@media (prefers-reduced-motion: reduce) {
	[data-card-row][data-spread] {
		transition: none;
	}
}
</style>

<style>
/* Ensure frappe-ui Dialogs render above CardEditor overlay (z-300) */
.dialog-overlay {
	z-index: 400 !important;
}
</style>

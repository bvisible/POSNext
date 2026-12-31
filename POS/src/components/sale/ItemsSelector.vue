<!--
  BVISIBLE-FORK divergence markers vs upstream BrainWise-DEV/POSNext.
  Each line corresponds to a logical block of fork-specific change in this file.
  Grep the sha7 to find the originating commit via `git log`.
  //// align POS design with Neoffice theme and improve customer display — 87f168f
  //// add image and color support for items in POS restaurant — 26f5a3f + 3e25c3b
  //// persist grid/list view preference in localStorage — e80f113
-->
<template>
	<div class="flex flex-col h-full bg-[var(--neo-bg)] rounded-neo-lg overflow-hidden">
		<!-- //// Neoffice — divergence map for this file. Each marker below carries a tag. -->
		<!-- //// [D] design tokens: upstream styles with stock Tailwind (rounded-lg/md, -->
		<!-- ////     shadow-sm/xl, bg-gray-50). The fork swaps them for the Neoffice theme -->
		<!-- ////     scale (rounded-neo-*, shadow-neo-*, the neo-bg custom property) so the -->
		<!-- ////     POS looks like the rest of Neoffice and follows the theme in one place -->
		<!-- ////     (87f168fe, 2026-03-20 "align POS design with Neoffice theme"). -->
		<!-- //// [F] format only: the fork runs Biome (no semicolons, double quotes, 80 -->
		<!-- ////     columns) where upstream is Prettier-shaped. A hunk tagged [F] carries -->
		<!-- ////     no behaviour: at the next upstream merge take their line and re-run -->
		<!-- ////     `yarn lint` rather than resolving by hand (87f168fe, 3e25c3b6). -->
		<!-- //// [IMG] item image and colour: a restaurant catalogue has few photos, so an -->
		<!-- ////     Item carries a custom_color and the card falls back to colour plus name -->
		<!-- ////     instead of upstream's grey placeholder. Upstream has neither the field -->
		<!-- ////     nor the fallback (26f5a3f1, 2026-03-25 "add image and color support for -->
		<!-- ////     items in POS restaurant"). -->
		<!-- //// [VM] grid/list preference: upstream recomputes the view on every load, so -->
		<!-- ////     the cashier's choice was lost at each reload (e80f113f). -->
		<!-- Item Groups Filter Tabs -->
		<div class="relative px-1.5 sm:px-3 py-1.5 bg-white border-b border-gray-200">
			<!-- Scroll back: fade edge plus button, shown only when categories are hidden on that side -->
			<div
				v-if="chipScroll.start"
				class="absolute inset-y-0 start-0 z-[1] flex items-center ps-1 pe-6 bg-gradient-to-r rtl:bg-gradient-to-l from-white via-white to-transparent"
			>
				<button
					type="button"
					class="pos-btn pos-btn-outline pos-btn-icon rounded-full shadow-sm"
					:aria-label="__('Show previous categories')"
					@click="scrollChips(-1)"
				>
					<svg
						class="w-4 h-4 rtl:-scale-x-100"
						fill="none"
						stroke="currentColor"
						viewBox="0 0 24 24"
						aria-hidden="true"
					>
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-width="2"
							d="M15 19l-7-7 7-7"
						/>
					</svg>
				</button>
			</div>
			<div
				ref="chipStripRef"
				class="flex items-center gap-1.5 sm:gap-2 overflow-x-auto scrollbar-hide snap-x"
				@scroll.passive="updateChipScroll"
			>
				<!-- //// Neoffice — [D] Neoffice theme tokens on the class below, not stock Tailwind (87f168fe). -->
				<button
					@click="handleAllFilterClick"
					:aria-pressed="!activeFilterValue"
					:class="[
						'flex items-center gap-1.5 min-h-target px-3 rounded-neo-sm border text-pos-sm font-medium whitespace-nowrap transition-[background-color,border-color] duration-75 touch-manipulation snap-start flex-shrink-0 pos-focus',
						!activeFilterValue
							? 'bg-pos-action-soft text-pos-action border-pos-action font-semibold'
							: 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50 active:bg-gray-100',
					]"
				>
					<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-width="2"
							d="M4 6h16M4 12h16M4 18h16"
						/>
					</svg>
					<span>{{ isBrandSortActive ? __("All Brands") : __("All Items") }}</span>
				</button>
				<!-- //// Neoffice — [D] Neoffice theme tokens on the class below, not stock Tailwind (87f168fe). -->
				<button
					v-for="option in activeFilterOptions"
					:key="option.value"
					@click="handleFilterClick(option.value)"
					:aria-pressed="activeFilterValue === option.value"
					dir="auto"
					:class="[
						'flex items-center min-h-target px-3 rounded-neo-sm border text-pos-sm font-medium whitespace-nowrap transition-[background-color,border-color] duration-75 touch-manipulation snap-start flex-shrink-0 pos-focus',
						activeFilterValue === option.value
							? 'bg-pos-action-soft text-pos-action border-pos-action font-semibold'
							: 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50 active:bg-gray-100',
					]"
				>
					<!-- //// Neoffice — the label is already in the reader's words (utils/arrangedList.js labelOf): a category of the price list -->
					<!-- //// carries the name the person gave it, which no dictionary may change. -->
					<span>{{ option.label }}</span>
				</button>
			</div>
			<!-- Scroll forward: the fade edge is the cue that more categories exist -->
			<div
				v-if="chipScroll.end"
				class="absolute inset-y-0 end-0 z-[1] flex items-center pe-1 ps-6 bg-gradient-to-l rtl:bg-gradient-to-r from-white via-white to-transparent"
			>
				<button
					type="button"
					class="pos-btn pos-btn-outline pos-btn-icon rounded-full shadow-sm"
					:aria-label="__('Show more categories')"
					@click="scrollChips(1)"
				>
					<svg
						class="w-4 h-4 rtl:-scale-x-100"
						fill="none"
						stroke="currentColor"
						viewBox="0 0 24 24"
						aria-hidden="true"
					>
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-width="2"
							d="M9 5l7 7-7 7"
						/>
					</svg>
				</button>
			</div>
		</div>

		<!-- Cache Sync Indicator -->
		<div v-if="cacheSyncing" class="px-1.5 sm:px-3 py-1 bg-blue-50 border-b border-blue-200">
			<div
				class="flex items-center justify-center gap-2 text-[10px] sm:text-xs text-blue-700"
			>
				<div class="animate-spin rounded-full h-3 w-3 border-b-2 border-blue-600"></div>
				<span>{{
					__("Syncing catalog in background... {0} items cached", [cacheStats.items])
				}}</span>
			</div>
		</div>

		<!-- Search Bar with Barcode Scanner and View Controls -->
		<div class="px-1.5 sm:px-3 py-1.5 bg-white border-b border-gray-200">
			<div class="flex items-center gap-1.5 sm:gap-2">
				<div class="flex-1 relative min-w-0">
					<!-- Search Icon -->
					<div
						class="absolute inset-y-0 start-0 ps-2 sm:ps-3 flex items-center pointer-events-none"
					>
						<svg
							class="h-4 w-4 text-gray-500"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
							/>
						</svg>
					</div>
					<!-- Search Input -->
					<!-- //// Neoffice — [D] Neoffice theme tokens on the class below, not stock Tailwind (87f168fe). -->
					<input
						id="item-search"
						name="item-search"
						ref="searchInputRef"
						:value="searchTerm"
						@input="handleSearchInput"
						@keydown="handleKeyDown"
						@click="handleSearchClick"
						type="text"
						spellcheck="false"
						autocomplete="off"
						:placeholder="searchPlaceholder"
						:class="[
							'w-full min-h-target text-pos-sm text-pos-ink placeholder:text-gray-500 border rounded-neo-sm px-2 sm:px-3 py-2 ps-8 sm:ps-10 pe-36 sm:pe-36 text-ellipsis focus:outline-none transition-all',
							searchTerm
								? 'pe-[calc(var(--pos-target)_*_3_+_0.75rem)]'
								: 'pe-[calc(var(--pos-target)_*_2_+_2.5rem)]',
							autoAddEnabled
								? 'border-blue-400 bg-blue-50 focus:ring-2 focus:ring-blue-500 focus:border-transparent'
								: scannerEnabled
								? 'border-green-400 bg-green-50 focus:ring-2 focus:ring-green-500 focus:border-transparent'
								: 'border-gray-300 focus:ring-2 focus:ring-blue-500 focus:border-transparent',
						]"
						:aria-label="__('Search items')"
					/>
					<!-- Clear, F4 hint, barcode scan icon and auto-add toggle -->
					<div class="absolute inset-y-0 end-0 pe-0.5 flex items-center gap-0.5">
						<button
							v-if="searchTerm"
							type="button"
							class="flex items-center justify-center min-h-target min-w-target rounded-md text-gray-500 hover:text-pos-ink hover:bg-gray-100 pos-focus"
							:title="__('Clear search')"
							:aria-label="__('Clear search')"
							@click="clearSearchAndResetInput"
						>
							<svg
								class="w-4 h-4"
								fill="none"
								stroke="currentColor"
								viewBox="0 0 24 24"
								aria-hidden="true"
							>
								<path
									stroke-linecap="round"
									stroke-linejoin="round"
									stroke-width="2"
									d="M6 18L18 6M6 6l12 12"
								/>
							</svg>
						</button>
						<!-- //// Neoffice — the hint shows "/", the item search shortcut that needs no function key: -->
						<!-- //// a Mac sends the F-keys to the system, and F4 still works (see useKeyboardShortcuts). -->
						<kbd
							v-else
							class="hidden sm:inline-block px-1.5 py-0.5 me-1 rounded border border-gray-300 bg-white text-xs font-medium text-gray-600 tabular-nums"
							dir="ltr"
							:title="__('Search items ({0})', ['/'])"
							>/</kbd
						>
						<button
							@click="toggleBarcodeScanner"
							:class="[
								'flex items-center justify-center min-h-target min-w-target rounded-md transition-[background-color] duration-75 touch-manipulation pos-focus',
								scannerEnabled
									? 'bg-green-100 hover:bg-green-200 active:bg-green-300 text-green-700'
									: 'hover:bg-gray-100 active:bg-gray-200 text-gray-600',
							]"
							:title="
								scannerEnabled
									? __('Barcode Scanner: ON (Click to disable)')
									: __('Barcode Scanner: OFF (Click to enable)')
							"
							:aria-label="
								scannerEnabled
									? __('Disable barcode scanner')
									: __('Enable barcode scanner')
							"
						>
							<svg
								class="w-[18px] h-[18px]"
								fill="none"
								stroke="currentColor"
								viewBox="0 0 24 24"
							>
								<path
									stroke-linecap="round"
									stroke-linejoin="round"
									stroke-width="2"
									d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z"
								/>
							</svg>
						</button>
						<button
							@click="toggleAutoAdd"
							:class="[
								'flex items-center justify-center min-h-target min-w-target rounded-md transition-[background-color] duration-75 touch-manipulation pos-focus',
								autoAddEnabled
									? 'bg-blue-100 hover:bg-blue-200 active:bg-blue-300 text-blue-700'
									: 'hover:bg-gray-100 active:bg-gray-200 text-gray-600',
							]"
							:title="
								autoAddEnabled
									? __('Auto-Add: ON - Press Enter to add items to cart')
									: __(
											'Auto-Add: OFF - Click to enable automatic cart addition on Enter'
									  )
							"
							:aria-label="
								autoAddEnabled ? __('Disable auto-add') : __('Enable auto-add')
							"
						>
							<svg
								class="w-4 h-4"
								fill="none"
								stroke="currentColor"
								viewBox="0 0 24 24"
							>
								<path
									stroke-linecap="round"
									stroke-linejoin="round"
									stroke-width="2"
									d="M12 4v16m8-8H4"
								/>
							</svg>
						</button>
					</div>
				</div>
				<!-- //// Neoffice — [D] Neoffice theme tokens on the class below, not stock Tailwind (87f168fe). -->
				<div
					class="flex items-center gap-0.5 bg-gray-100 rounded-neo-sm p-0.5 flex-shrink-0"
				>
					<button
						@click="setViewMode('grid')"
						:aria-pressed="viewMode === 'grid'"
						:class="[
							'flex items-center justify-center min-h-target min-w-target rounded-md transition-[background-color,box-shadow] duration-75 touch-manipulation pos-focus',
							viewMode === 'grid'
								? 'bg-white shadow-sm'
								: 'hover:bg-gray-200 active:bg-gray-300',
						]"
						:title="__('Grid View')"
						:aria-label="__('Switch to grid view')"
					>
						<svg
							class="w-[18px] h-[18px]"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z"
							/>
						</svg>
					</button>
					<button
						@click="setViewMode('list')"
						:aria-pressed="viewMode === 'list'"
						:class="[
							'flex items-center justify-center min-h-target min-w-target rounded-md transition-[background-color,box-shadow] duration-75 touch-manipulation pos-focus',
							viewMode === 'list'
								? 'bg-white shadow-sm'
								: 'hover:bg-gray-200 active:bg-gray-300',
						]"
						:title="__('List View')"
						:aria-label="__('Switch to list view')"
					>
						<svg
							class="w-[18px] h-[18px]"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M4 6h16M4 12h16M4 18h16"
							/>
						</svg>
					</button>
				</div>

				<!-- Sort Dropdown -->
				<div class="relative z-50">
					<!-- //// Neoffice — [D] Neoffice theme tokens on the class below, not stock Tailwind (87f168fe). -->
					<button
						@click="toggleSortDropdown"
						data-sort-button
						:class="[
							'flex items-center justify-center min-h-target min-w-target rounded-neo-sm transition-[background-color,box-shadow] duration-75 touch-manipulation border pos-focus',
							sortBy
								? 'bg-blue-50 border-blue-400 text-blue-700 shadow-neo'
								: 'bg-white border-gray-300 text-gray-600 hover:bg-gray-50 active:bg-gray-100',
						]"
						:title="
							sortBy
								? sortOrder === 'asc'
									? __('Sorted by {0} A-Z', [getSortLabel(sortBy)])
									: __('Sorted by {0} Z-A', [getSortLabel(sortBy)])
								: __('Sort items')
						"
						:aria-label="__('Sort items')"
					>
						<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4"
							/>
						</svg>
					</button>

					<!-- Dropdown Menu -->
					<!-- //// Neoffice — [D] Neoffice theme tokens on the class below, not stock Tailwind (87f168fe). -->
					<div
						v-if="showSortDropdown"
						@click.stop
						class="absolute end-0 mt-1 w-56 bg-white rounded-neo-md shadow-neo-lg border border-gray-200 z-[9999]"
						style="
							box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1),
								0 10px 10px -5px rgba(0, 0, 0, 0.04);
						"
					>
						<div class="py-2">
							<div
								class="px-3 py-2 text-xs font-semibold text-gray-600 border-b border-gray-100"
							>
								{{ __("Sort Items") }}
							</div>
							<div class="py-1">
								<!-- Clear Sort -->
								<button
									@click="handleSortToggle(null)"
									:class="[
										'w-full min-h-target px-3 py-2 text-sm transition-colors flex items-center justify-between group',
										!sortBy
											? 'bg-blue-50 text-blue-700'
											: 'text-gray-700 hover:bg-gray-50',
									]"
								>
									<span class="flex items-center gap-2.5">
										<svg
											class="w-4 h-4 text-gray-500 group-hover:text-gray-700"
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
										<span>{{ __("No Sorting") }}</span>
									</span>
								</button>

								<div class="h-px bg-gray-100 my-1"></div>

								<!-- Sort Options Loop -->
								<button
									v-for="option in sortOptions"
									:key="option.field"
									@click="handleSortToggle(option.field)"
									:class="[
										'w-full min-h-target px-3 py-2 text-sm transition-colors flex items-center justify-between group',
										sortBy === option.field
											? 'bg-blue-50 text-blue-700'
											: 'text-gray-700 hover:bg-gray-50',
									]"
								>
									<span class="flex items-center gap-2.5">
										<svg
											class="w-4 h-4 text-gray-500 group-hover:text-gray-700"
											fill="none"
											stroke="currentColor"
											viewBox="0 0 24 24"
										>
											<path
												stroke-linecap="round"
												stroke-linejoin="round"
												stroke-width="2"
												:d="option.icon"
											/>
										</svg>
										<span>{{ option.label }}</span>
									</span>
									<!-- Sort direction icon -->
									<svg
										class="w-5 h-5"
										:class="
											sortBy === option.field
												? 'text-pos-action'
												: 'text-gray-400'
										"
										fill="none"
										stroke="currentColor"
										viewBox="0 0 24 24"
									>
										<path
											stroke-linecap="round"
											stroke-linejoin="round"
											stroke-width="2"
											:d="SORT_ICONS[getSortIconState(option.field)]"
										/>
									</svg>
								</button>
							</div>
						</div>
					</div>
				</div>
			</div>
		</div>

		<!-- Initial Loading State - Show spinner while fetching items -->
		<div
			v-if="loading && (!filteredItems || filteredItems.length === 0)"
			class="flex-1 flex items-center justify-center p-3"
		>
			<div class="text-center py-8">
				<div
					class="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500 mx-auto"
				></div>
				<p class="mt-3 text-xs text-gray-500">{{ __("Loading items...") }}</p>
			</div>
		</div>

		<!-- Empty State - Only show when NOT loading and truly no items -->
		<div
			v-else-if="!loading && (!filteredItems || filteredItems.length === 0)"
			class="flex-1 flex items-center justify-center p-3"
		>
			<div class="text-center py-8">
				<svg
					class="mx-auto h-8 w-8 text-gray-400"
					fill="none"
					stroke="currentColor"
					viewBox="0 0 24 24"
				>
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						stroke-width="2"
						d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"
					/>
				</svg>
				<p
					v-if="searchTerm || selectedFilterLabel"
					class="mt-2 text-xs font-medium text-gray-700"
				>
					<span v-if="searchTerm && selectedFilterLabel">{{
						__("No results for {0} in {1}", [searchTerm, selectedFilterLabel])
					}}</span>
					<span v-else-if="selectedFilterLabel">{{
						__("No results in {0}", [selectedFilterLabel])
					}}</span>
					<span v-else>{{ __("No results for {0}", [searchTerm]) }}</span>
				</p>
				<p v-else class="mt-2 text-xs text-gray-500">{{ __("No items available") }}</p>
				<!-- //// Neoffice — a till that has no article yet said so and stopped there: who may manage the products adds the first one from here -->
				<Button
					v-if="mayAddProduct && !searchTerm && !selectedFilterLabel"
					data-test="add-first-product"
					variant="solid"
					class="mt-3"
					@click="emit('add-product')"
				>
					{{ __("Add Product") }}
				</Button>
			</div>
		</div>

		<!-- Grid View -->
		<div
			v-if="viewMode === 'grid'"
			key="grid"
			class="flex-1 flex flex-col overflow-hidden min-h-0"
		>
			<div
				ref="gridScrollContainer"
				class="flex-1 overflow-y-auto p-2 sm:p-3"
				style="min-height: 0"
			>
				<!-- Columns follow the pane's own width (auto-fill), not the viewport -->
				<!-- //// Neoffice — or the till's « Tiles per row », a number from 3 to 8 (POS Settings.tiles_per_row, -->
				<!-- //// NeoResto lot 1, task 13): « Automatic » leaves the grid exactly as upstream draws it. -->
				<div
					class="pos-item-grid grid gap-2 sm:gap-2.5"
					:class="tileGridClass(settingsStore.settings.tiles_per_row)"
					:style="tileGridStyle(settingsStore.settings.tiles_per_row)"
				>
					<!-- //// Neoffice — [D] Neoffice theme tokens on the class below, not stock Tailwind (87f168fe). -->
					<!-- //// Neoffice — `tile--text`: in a fixed grid, an item without a picture, its name its face (task 13). -->
					<!-- //// Neoffice — the loop is on a template (upstream: on the tile): where the business keeps a price list, the titles of -->
					<!-- //// its categories and sub-categories stand before their first article, across the grid; elsewhere `titles` is empty. -->
					<template v-for="item in displayedItems" :key="item.item_code">
					<component
						:is="title.kind === 'category' ? 'h2' : 'h3'"
						v-for="title in titles[item.item_code] || []"
						:key="title.key"
						:class="[
							'list-title',
							`list-title--${title.kind}`,
							title.kind === 'category' ? 'bg-gray-100 text-gray-600' : 'text-pos-ink',
						]"
						:data-test="`list-title-${title.kind}`"
						dir="auto"
					>
						<span
							v-if="title.kind === 'sub' && title.color"
							class="list-title-dot"
							:style="{ backgroundColor: title.color }"
							aria-hidden="true"
						></span>
						{{ title.label }}
					</component>
					<!-- //// Neoffice — the tile: its loop is on the template above. -->
					<div
						role="button"
						tabindex="0"
						:data-item-code="item.item_code"
						:aria-label="item.item_name"
						@touchstart.passive="getOptimizedClickHandler(item).touchstart"
						@touchmove.passive="getOptimizedClickHandler(item).touchmove"
						@touchend.passive="getOptimizedClickHandler(item).touchend"
						@click="getOptimizedClickHandler(item).click"
						@keydown.enter.prevent="selectItem(item)"
						@keydown.space.prevent="selectItem(item)"
						:class="[
							'group relative flex flex-col bg-white border rounded-neo-md p-2 sm:p-2.5 touch-manipulation transition-[border-color,box-shadow] duration-100 cursor-pointer hover:border-pos-action hover:shadow-neo-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pos-action focus-visible:ring-offset-1',
							activeHighlightCode === item.item_code
								? 'border-pos-action ring-2 ring-pos-action ring-offset-1'
								: isListed(item) && listedStyle(item)['--tile-color']
								? '' /* //// Neoffice — the edge is the title's colour (.tile--listed) */
								: 'border-gray-200',
							fixedGrid && !item.image && !isListed(item) ? 'tile--text' : '',
							isListed(item) ? 'tile--listed' : '' /* //// Neoffice — and its colours, in the style */,
						]"
						:style="listedStyle(item)"
					>
						<!-- Stock Badge -->
						<div
							v-if="(item.is_stock_item || item.is_bundle) && !item.has_variants"
							:class="[
								'absolute -top-1.5 -end-1.5 rounded-md shadow-sm z-10 border-2 border-white select-none pointer-events-none',
								'min-w-[1.75rem] px-1.5 py-0.5 text-xs font-semibold text-center tabular-nums',
								getItemStockStatus(item).color,
								getItemStockStatus(item).textColor,
							]"
							:title="getItemStockStatus(item).label"
						>
							{{ Math.floor(item.actual_qty ?? item.stock_qty ?? 0) }}
						</div>

						<!-- //// Neoffice — [IMG] upstream draws a fixed grey square when an Item has no -->
						<!-- //// picture. A restaurant catalogue is mostly photoless, so the card paints the -->
						<!-- //// Item's custom_color (or grey) and prints the name over it, which is what -->
						<!-- //// staff actually recognise at the till (26f5a3f1, 2026-03-25). -->
						<!-- Item Image / Color / Name -->
						<!-- //// Neoffice — in a fixed grid, the well of an item without a picture is shorter (task 13). -->
						<!-- //// Neoffice — an article of the price list without a picture has no well: its name is written once, on the colour of its title. -->
						<div
							v-if="!isListed(item)"
							class="relative aspect-square rounded-neo-sm mb-2 overflow-hidden"
							:class="fixedGrid && !item.image ? 'tile-well--text' : ''"
							:style="getCardBackgroundStyle(item)"
						>
							<div
								:class="[
									'w-full h-full',
									isOutOfStock(item) ? 'grayscale opacity-60' : '',
								]"
							>
								<!-- //// Neoffice — [IMG] state 1 of 3 (photo). States 2 and 3 (colour, then grey -->
								<!-- //// plus name) follow below; upstream only has the photo case (26f5a3f1). -->
								<!-- State 1: Has image -->
								<LazyImage
									v-if="item.image"
									:src="item.image"
									:alt="item.item_name"
									container-class="relative w-full h-full"
									img-class="w-full h-full object-cover"
									root-margin="100px"
								>
									<template #error>
										<!-- //// Neoffice — [IMG] a broken/missing image falls back to the same colour and -->
										<!-- //// name treatment instead of an empty tile (26f5a3f1). -->
										<div
											class="w-full h-full flex items-center justify-center p-2"
											:style="getCardBackgroundStyle(item, true)"
										>
											<!-- //// Neoffice — feat: add image and color support for items in POS restaurant (26f5a3f1, 2026-03-25). -->
											<span
												:class="getCardTextClasses(item)"
												class="text-center leading-tight"
											>
												{{ item.item_name }}
											</span>
										</div>
									</template>
								</LazyImage>
								<!-- //// Neoffice — [IMG] states 2 and 3: Item custom_color, else grey, with the -->
								<!-- //// item name over it. No upstream equivalent (26f5a3f1). -->
								<!-- State 2 & 3: Color bg or gray bg with name -->
								<!-- //// Neoffice — in a fixed grid the name keeps clear of the stock badge (task 13). -->
								<div
									v-else
									class="w-full h-full flex items-center justify-center p-2"
									:class="fixedGrid ? 'tile-well-name' : ''"
								>
									<span
										:class="getCardTextClasses(item)"
										class="text-center leading-tight"
									>
										<!-- //// Neoffice — feat: add image and color support for items in POS restaurant (26f5a3f1, 2026-03-25). -->
										{{ item.item_name }}
									</span>
								</div>
							</div>

							<!-- Out of stock: always visible, no hover needed -->
							<div
								v-if="isOutOfStock(item)"
								class="absolute inset-x-0 bottom-0 bg-red-700 text-white text-xs font-semibold text-center py-1"
							>
								{{ getItemStockStatus(item).label }}
							</div>
						</div>

						<!-- Item Details -->
						<div class="min-w-0 flex flex-col flex-1">
							<!-- //// Neoffice — in a fixed grid the well already shows the name of an item without a picture (task 13). -->
							<h3
								dir="auto"
								class="text-pos-sm font-medium text-pos-ink line-clamp-2 leading-snug min-h-[2.75em]"
								:class="fixedGrid && !isListed(item) ? 'tile-name-repeat' : ''"
								:title="item.item_name"
							>
								{{ item.item_name }}
							</h3>
							<p
								v-if="item.attributes"
								dir="auto"
								class="text-xs text-gray-600 truncate leading-tight mt-0.5"
							>
								{{ Object.values(item.attributes).join(" / ") }}
							</p>
							<!-- //// Neoffice — without a well, « out of stock » is said here. -->
							<p
								v-if="isListed(item) && isOutOfStock(item)"
								class="text-xs font-semibold leading-tight mt-0.5 text-red-700"
							>
								{{ getItemStockStatus(item).label }}
							</p>
							<!-- //// Neoffice — in a fixed grid the price always shows whole: a narrow tile drops the info button (task 13). -->
							<div
								class="mt-auto pt-1 flex items-center justify-between gap-1 min-h-target"
							>
								<!-- //// Neoffice — the `tile-price` class in a fixed grid (task 13), see the note above -->
								<p
									class="min-w-0 truncate leading-tight"
									:class="fixedGrid ? 'tile-price' : ''"
								>
									<span
										class="text-[14px] font-semibold text-pos-ink tabular-nums"
										>{{
											formatCurrency(item.rate || item.price_list_rate || 0)
										}}</span
									>
									<span
										v-if="isNonDefaultUom(item)"
										class="text-xs text-gray-500"
									>
										/ {{ item.uom }}</span
									>
								</p>
								<!-- //// Neoffice — how long a service takes, beside its price (the price list of the business). -->
								<span
									v-if="durationOf(item)"
									class="flex-shrink-0 text-xs text-gray-600 tabular-nums"
									data-test="tile-duration"
									>{{ durationOf(item) }}</span
								>
								<!-- Other warehouses: visible affordance (was a hidden long-press) -->
								<!-- //// Neoffice — `tile-info`: the button a narrow tile of a fixed grid drops (task 13). -->
								<button
									v-if="
										(item.is_stock_item || item.is_bundle) &&
										!isOutOfStock(item)
									"
									type="button"
									class="flex-shrink-0 flex items-center justify-center min-h-target min-w-target -me-1.5 rounded-md text-gray-500 hover:text-pos-action hover:bg-pos-action-soft pos-focus"
									:class="fixedGrid ? 'tile-info' : ''"
									:title="__('Check availability in other warehouses')"
									:aria-label="__('Check availability in other warehouses')"
									@touchstart.stop
									@touchend.stop
									@click.stop="showWarehouseAvailability(item)"
									@keydown.enter.stop
									@keydown.space.stop
								>
									<svg
										class="w-[18px] h-[18px]"
										fill="none"
										stroke="currentColor"
										viewBox="0 0 24 24"
										aria-hidden="true"
									>
										<path
											stroke-linecap="round"
											stroke-linejoin="round"
											stroke-width="2"
											d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
										/>
									</svg>
								</button>
							</div>
							<!-- Out of stock: offer the other warehouses as a labelled action -->
							<button
								v-if="isOutOfStock(item)"
								type="button"
								class="pos-btn pos-btn-outline w-full mt-1 text-pos-action"
								@touchstart.stop
								@touchend.stop
								@click.stop="showWarehouseAvailability(item)"
								@keydown.enter.stop
								@keydown.space.stop
							>
								<svg
									class="w-4 h-4"
									fill="none"
									stroke="currentColor"
									viewBox="0 0 24 24"
									aria-hidden="true"
								>
									<path
										stroke-linecap="round"
										stroke-linejoin="round"
										stroke-width="2"
										d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
									/>
								</svg>
								{{ __("Other warehouses") }}
							</button>
						</div>
					</div>
					<!-- //// Neoffice — the end of the loop over the articles, on a template here. -->
					</template>
				</div>

				<!-- Loading More Indicator for Grid View -->
				<div v-if="loadingMore" class="flex justify-center items-center py-4">
					<div
						class="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-500"
					></div>
					<p class="ms-2 text-xs text-gray-500">{{ __("Loading more items...") }}</p>
				</div>

				<!-- End of Results Indicator - Show on last page when no more data -->
				<div
					v-else-if="
						filteredItems.length > 0 &&
						!searchTerm &&
						currentPage === totalPages &&
						totalPages >= 1
					"
					class="flex justify-center items-center py-3"
				>
					<p class="text-xs text-gray-500">{{ __("All items loaded") }}</p>
				</div>

				<!-- Search Results Count -->
				<div
					v-else-if="searchTerm && filteredItems.length > 0"
					class="flex justify-center items-center py-3"
				>
					<p class="text-xs text-gray-500">
						{{ __("{0} items found", [filteredItems.length]) }}
					</p>
				</div>
			</div>

			<!-- Pagination Controls for Grid View -->
			<ItemsPagination
				v-if="totalPages > 1"
				:current-page="currentPage"
				:total-pages="totalPages"
				:items-per-page="itemsPerPage"
				:total="paginationTotal"
				@go="goToPage"
			/>
		</div>

		<!-- Table View -->
		<div
			v-if="viewMode === 'list'"
			key="list"
			class="flex-1 flex flex-col overflow-hidden min-h-0"
		>
			<div
				ref="listScrollContainer"
				class="flex-1 overflow-x-auto overflow-y-auto"
				style="min-height: 0"
			>
				<table
					v-if="displayedItems.length > 0"
					class="min-w-full divide-y divide-gray-200"
				>
					<thead class="bg-gray-50 sticky top-0 z-10">
						<tr>
							<th
								scope="col"
								class="px-2 sm:px-3 py-2 sm:py-2.5 text-start text-xs font-semibold text-gray-700 bg-gray-50 border-b-2 border-gray-200 sticky top-0 z-10 w-[50px] sm:w-[60px]"
							>
								{{ __("Image") }}
							</th>
							<th
								scope="col"
								class="px-2 sm:px-3 py-2 sm:py-2.5 text-start text-xs font-semibold text-gray-700 bg-gray-50 border-b-2 border-gray-200 sticky top-0 z-10 max-w-[120px] sm:max-w-[180px] md:max-w-[200px]"
							>
								{{ __("Name") }}
							</th>
							<th
								v-if="settingsStore.displayItemCode"
								scope="col"
								class="hidden sm:table-cell px-2 sm:px-3 py-2 sm:py-2.5 text-start text-xs font-semibold text-gray-700 bg-gray-50 border-b-2 border-gray-200 sticky top-0 z-10 sm:max-w-[150px]"
							>
								{{ __("Code") }}
							</th>
							<th
								scope="col"
								class="px-2 sm:px-3 py-2 sm:py-2.5 text-start text-xs font-semibold text-gray-700 bg-gray-50 border-b-2 border-gray-200 sticky top-0 z-10 w-[70px] sm:w-[100px]"
							>
								{{ __("Rate") }}
							</th>
							<th
								scope="col"
								class="px-2 sm:px-3 py-2 sm:py-2.5 text-start text-xs font-semibold text-gray-700 bg-gray-50 border-b-2 border-gray-200 sticky top-0 z-10 w-[70px] sm:w-[100px]"
							>
								{{ __("Qty") }}
							</th>
						</tr>
					</thead>
					<tbody class="bg-white divide-y divide-gray-200">
						<!-- //// Neoffice — the loop is on a template here too: the titles of the price list, a row each. -->
						<template v-for="item in displayedItems" :key="item.item_code">
						<tr
							v-for="title in titles[item.item_code] || []"
							:key="title.key"
							class="bg-gray-50"
							:data-test="`list-title-${title.kind}`"
						>
							<th scope="colgroup" colspan="5" class="px-2 sm:px-3 py-2 text-start" dir="auto">
								<span
									:class="[
										'list-title',
										`list-title--${title.kind}`,
										title.kind === 'category' ? 'text-gray-600' : 'text-pos-ink',
									]"
								>
									<span
										v-if="title.kind === 'sub' && title.color"
										class="list-title-dot"
										:style="{ backgroundColor: title.color }"
										aria-hidden="true"
									></span>
									{{ title.label }}
								</span>
							</th>
						</tr>
						<!-- //// Neoffice — the article's row: its loop is on the template above. -->
						<tr
							@touchstart.passive="getOptimizedClickHandler(item).touchstart"
							@touchmove.passive="getOptimizedClickHandler(item).touchmove"
							@touchend.passive="getOptimizedClickHandler(item).touchend"
							@click="getOptimizedClickHandler(item).click"
							tabindex="0"
							:data-item-code="item.item_code"
							@keydown.enter.prevent="selectItem(item)"
							@keydown.space.prevent="selectItem(item)"
							:class="
								activeHighlightCode === item.item_code
									? 'bg-pos-action-soft ring-2 ring-inset ring-pos-action'
									: ''
							"
							class="group cursor-pointer focus-visible:outline-none focus-visible:bg-pos-action-soft focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-pos-action hover:bg-blue-50 hover:shadow-md transition-[background-color,box-shadow] duration-100 touch-manipulation active:bg-blue-100"
						>
							<td class="px-2 sm:px-3 py-2 whitespace-nowrap w-[50px] sm:w-[60px]">
								<!-- //// Neoffice — [IMG] the list thumbnail follows the same rule as the grid card: -->
								<!-- //// photo, else the Item colour, else grey with a truncated name (26f5a3f1). -->
								<div
									class="w-8 h-8 sm:w-10 sm:h-10 rounded flex items-center justify-center overflow-hidden"
									:style="getCardBackgroundStyle(item)"
								>
									<LazyImage
										v-if="item.image"
										:src="item.image"
										:alt="item.item_name"
										container-class="relative w-full h-full"
										img-class="w-full h-full object-cover"
										root-margin="100px"
									>
										<template #error>
											<!-- //// Neoffice — [IMG] text flips to white on a dark Item colour, so the name -->
											<!-- //// stays readable whatever colour the manager picked (26f5a3f1). -->
											<span
												class="text-[7px] sm:text-[8px] font-bold leading-tight text-center px-0.5"
												:class="
													item.custom_color &&
													!isLightColor(item.custom_color)
														? 'text-white'
														: 'text-[#524B41]' /* //// Neoffice — on the light inline tile in both themes: not a grey the dark remap turns light (neoffice-maintenance#3222) */
												"
											>
												<!-- //// Neoffice — feat: add image and color support for items in POS restaurant (26f5a3f1, 2026-03-25). -->
												{{ item.item_name.substring(0, 6) }}
											</span>
										</template>
									</LazyImage>
									<!-- //// Neoffice — [IMG] same fallback when the Item has no image at all (26f5a3f1). -->
									<span
										v-else
										class="text-[7px] sm:text-[8px] font-bold leading-tight text-center px-0.5"
										:class="
											item.custom_color && !isLightColor(item.custom_color)
												? 'text-white'
												: 'text-[#524B41]' /* //// Neoffice — on the light inline tile in both themes: not a grey the dark remap turns light (neoffice-maintenance#3222) */
										"
									>
										<!-- //// Neoffice — feat: add image and color support for items in POS restaurant (26f5a3f1, 2026-03-25). -->
										{{ item.item_name.substring(0, 6) }}
									</span>
								</div>
							</td>
							<td
								class="px-2 sm:px-3 py-2 max-w-[120px] sm:max-w-[180px] md:max-w-[200px]"
							>
								<div
									dir="auto"
									class="text-pos-sm font-medium text-pos-ink truncate"
									:title="item.item_name"
								>
									{{ item.item_name }}
								</div>
								<div
									v-if="item.attributes"
									dir="auto"
									class="text-xs text-gray-600 truncate leading-tight"
								>
									{{ Object.values(item.attributes).join(" / ") }}
								</div>
								<!-- //// Neoffice — how long a service takes (the price list of the business). -->
								<div v-if="durationOf(item)" class="text-xs text-gray-600 leading-tight tabular-nums">
									{{ durationOf(item) }}
								</div>
							</td>
							<td
								v-if="settingsStore.displayItemCode"
								class="hidden sm:table-cell px-2 sm:px-3 py-2 whitespace-nowrap sm:max-w-[150px]"
							>
								<div
									dir="ltr"
									class="text-pos-sm text-gray-600 truncate tabular-nums"
									:title="item.item_code"
								>
									{{ item.item_code }}
								</div>
							</td>
							<td class="px-2 sm:px-3 py-2 whitespace-nowrap w-[70px] sm:w-[100px]">
								<div class="text-pos-sm font-semibold text-pos-ink tabular-nums">
									{{ formatCurrency(item.rate || item.price_list_rate || 0) }}
								</div>
								<!-- Unit merged into the rate cell; only shown when not the stock unit -->
								<!-- //// Neoffice — not taken: our tiles say an article has no price in their own way -->
								<div v-if="isNonDefaultUom(item)" class="text-xs text-gray-500">
									/ {{ item.uom }}
								</div>
							</td>
							<td class="px-2 sm:px-3 py-2 whitespace-nowrap w-[70px] sm:w-[100px]">
								<div
									v-if="
										(item.is_stock_item || item.is_bundle) &&
										!item.has_variants
									"
									class="flex items-center gap-0.5"
								>
									<span
										:class="[
											'inline-block min-w-[2rem] px-2 py-1 rounded-md text-pos-sm font-semibold text-center tabular-nums select-none',
											getItemStockStatus(item).color,
											getItemStockStatus(item).textColor,
										]"
										:title="getItemStockStatus(item).label"
									>
										{{ Math.floor(item.actual_qty ?? item.stock_qty ?? 0) }}
									</span>
									<button
										type="button"
										class="flex items-center justify-center min-h-target min-w-target rounded-md text-gray-500 hover:text-pos-action hover:bg-pos-action-soft pos-focus"
										:title="__('Check availability in other warehouses')"
										:aria-label="__('Check availability in other warehouses')"
										@touchstart.stop
										@touchend.stop
										@click.stop="showWarehouseAvailability(item)"
										@keydown.enter.stop
										@keydown.space.stop
									>
										<svg
											class="w-[18px] h-[18px]"
											fill="none"
											stroke="currentColor"
											viewBox="0 0 24 24"
											aria-hidden="true"
										>
											<path
												stroke-linecap="round"
												stroke-linejoin="round"
												stroke-width="2"
												d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
											/>
										</svg>
									</button>
								</div>
								<!-- Template stock is per variant; the list payload carries no sum -->
								<span
									v-else-if="item.has_variants"
									class="text-pos-sm text-gray-600"
									:title="__('Stock varies by variant')"
								>
									{{ __("variants") }}
								</span>
								<span v-else class="text-pos-sm text-gray-500">
									{{ __("N/A") }}
								</span>
							</td>
						</tr>
						<!-- //// Neoffice — the end of the loop over the articles, on a template here too. -->
						</template>
						<!-- Loading More Indicator Row -->
						<tr v-if="loadingMore">
							<td colspan="5" class="px-2 sm:px-3 py-4 text-center bg-white">
								<div class="flex justify-center items-center">
									<div
										class="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-500"
									></div>
									<p class="ms-2 text-xs text-gray-500">
										{{ __("Loading more items...") }}
									</p>
								</div>
							</td>
						</tr>

						<!-- End of Results Indicator Row - Show on last page when no more data -->
						<tr
							v-else-if="
								filteredItems.length > 0 &&
								!searchTerm &&
								currentPage === totalPages &&
								totalPages >= 1
							"
						>
							<td colspan="5" class="px-2 sm:px-3 py-3 text-center bg-white">
								<p class="text-xs text-gray-400">{{ __("All items loaded") }}</p>
							</td>
						</tr>

						<!-- Search Results Count Row -->
						<tr v-else-if="searchTerm && filteredItems.length > 0">
							<td colspan="5" class="px-2 sm:px-3 py-3 text-center bg-white">
								<p class="text-xs text-gray-500">
									{{ __("{0} items found", [filteredItems.length]) }}
								</p>
							</td>
						</tr>
					</tbody>
				</table>
			</div>

			<!-- Pagination Controls for List View -->
			<ItemsPagination
				v-if="totalPages > 1"
				:current-page="currentPage"
				:total-pages="totalPages"
				:items-per-page="itemsPerPage"
				:total="paginationTotal"
				@go="goToPage"
			/>
		</div>
	</div>

	<!-- Warehouse Availability Dialog -->
	<WarehouseAvailabilityDialog
		v-if="warehouseDialogItem"
		v-model="showWarehouseDialog"
		:item-code="warehouseDialogItem.itemCode"
		:item-name="warehouseDialogItem.itemName"
		:uom="warehouseDialogItem.uom"
		:company="warehouseDialogItem.company"
	/>
</template>

<script setup>
import LazyImage from "@/components/common/LazyImage.vue";
//// Neoffice — [IMG] added: luminance helper used to pick black or white text over
//// an Item's custom_color. No upstream equivalent (26f5a3f1, 2026-03-25).
import { isLightColor } from "@/utils/itemColors";
import ItemsPagination from "@/components/sale/ItemsPagination.vue";
import WarehouseAvailabilityDialog from "@/components/sale/WarehouseAvailabilityDialog.vue";
import { useItemSearchStore } from "@/stores/itemSearch";
import { usePOSSettingsStore } from "@/stores/posSettings";
import { useStock } from "@/composables/useStock";
import { useItemsViewMode } from "@/composables/useItemsViewMode";
import { session } from "@/data/session";
import { useDialogState } from "@/composables/useDialogState";
import { useSearchInput } from "@/composables/useSearchInput";
//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
import { DEFAULT_CURRENCY, formatCurrency as formatCurrencyUtil } from "@/utils/currency";
import { useToast } from "@/composables/useToast";
//// Neoffice — scanning in the shop: the cart of a customer's phone, taken over by its code
import { useShopCart } from "@/composables/useShopCart";
import { storeToRefs } from "pinia";
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import {
	createOptimizedClickHandler,
	throttleRAF,
	addPassiveListener,
	//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
	runWhenIdle,
} from "@/utils/lowEndOptimizations";
import { performanceConfig } from "@/utils/performanceConfig";
import { shouldValidateItemStock } from "@/utils/stockValidator";
//// Neoffice — the till's « Tiles per row » (NeoResto lot 1, task 13).
import { tileGridClass, tileGridStyle, tilesPerRow } from "@/utils/tileGrid";
//// Neoffice — the price list the business arranged: titles, colours, durations.
import { labelOf, minutesFor, sectionFor, tileColors, titlesBefore } from "@/utils/arrangedList";
import { lengthOf } from "@/utils/appointments";

const props = defineProps({
	posProfile: String,
	cartItems: {
		type: Array,
		default: () => [],
	},
	currency: {
		type: String,
		default: DEFAULT_CURRENCY,
	},
	// Item code of the keyboard-highlighted result (ring on that card/row)
	highlightedCode: {
		type: String,
		default: null,
	},
	//// Neoffice — whether who holds the till may manage its products (the page asks the server, get_product_management_permissions)
	mayAddProduct: {
		type: Boolean,
		default: false,
	},
});

//// Neoffice — add-product: the page opens its window of the products
const emit = defineEmits(["item-selected", "add-product"]);

// Use composables
const { getItemStockStatus } = useStock();
const settingsStore = usePOSSettingsStore();
//// Neoffice — a fixed number of tiles per row (task 13): the tiles then fit their width.
const fixedGrid = computed(() => tilesPerRow(settingsStore.settings.tiles_per_row) !== null);
const { showError, showWarning } = useToast();
//// Neoffice — scanning in the shop (see useSearchInput's onCartCode)
const { takeOver: takeOverAPhonesCart } = useShopCart();
const { isAnyDialogOpen } = useDialogState();

//// Neoffice — [IMG] added: the three card states (photo / Item colour / grey plus
//// name). Upstream renders a single grey placeholder, which is unusable for a
//// restaurant catalogue where almost no Item has a photo but each has a colour
//// (26f5a3f1, 2026-03-25 "add image and color support for items in POS restaurant").
// Item card display helpers for grid view (image / color / name fallback)
function getCardBackgroundStyle(item, skipImage = false) {
	if (!skipImage && item.image) return {};
	if (item.custom_color) return { backgroundColor: item.custom_color };
	return { backgroundColor: "#F3F4F6" };
}

function getCardTextClasses(item) {
	const base = "font-bold line-clamp-3";
	if (item.custom_color) {
		//// Neoffice — the ink of the design system (#141414), not a grey: on a mid-tone colour (red 500) a grey 800 was 3.6:1 (neoffice-maintenance#3222).
		const textColor = isLightColor(item.custom_color) ? "text-[#141414]" : "text-white";
		return `${base} ${textColor} text-sm sm:text-base`;
	}
	return `${base} text-gray-500 text-xs sm:text-sm`;
}

// Use Pinia store
const itemStore = useItemSearchStore();
const {
	filteredItems,
	searchTerm,
	selectedItemGroup,
	selectedBrand,
	itemGroups,
	brands,
	loading,
	loadingMore,
	hasMore,
	cacheSyncing,
	cacheStats,
	sortBy,
	sortOrder,
	totalServerItems,
	//// Neoffice — the price list the business arranged; a test's store may not have one.
	priceList = ref(null),
} = storeToRefs(itemStore);

// Search input composable — owns search/scanner state, timers, concurrency
const {
	//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
	searchInputRef,
	scannerEnabled,
	autoAddEnabled,
	handleSearchInput,
	handleKeyDown,
	handleSearchClick,
	toggleBarcodeScanner,
	toggleAutoAdd,
	focusSearchInput,
	clearSearchAndResetInput,
	highlightedCode: searchHighlightedCode = ref(null),
	cleanup: cleanupSearchInput,
} = useSearchInput({
	//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
	itemStore,
	onItemFound: selectItem,
	showWarning,
	isAnyDialogOpen,
	//// Neoffice — the code a customer's phone shows is the cart the till takes over (scanning in the shop)
	onCartCode: takeOverAPhonesCart,
});

// Keyboard-highlighted result: the parent's prop wins, else the search composable's
const activeHighlightCode = computed(
	() => props.highlightedCode ?? searchHighlightedCode.value ?? null
);

// Local state
// Grid/list choice, remembered per user
//// Neoffice — tiles are the till's view unless the cashier picks the list (remembered per user): upstream
//// switched to the list by itself whenever a search or a category showed more than 50 items, so the same till
//// opened in tiles or in a list depending on the last filter. Its threshold and counter are removed with it.
const { viewMode, setViewMode } = useItemsViewMode(session.user);
const showSortDropdown = ref(false); // Sort dropdown visibility
const skipPageReset = ref(false); // Skip page reset when navigating via pagination

// Warehouse availability dialog state
const showWarehouseDialog = ref(false);
const warehouseDialogItem = ref(null);

// Infinite scroll refs
const gridScrollContainer = ref(null);
const listScrollContainer = ref(null);

// Store scroll listener cleanup functions
const scrollCleanupFns = ref([]);

// Pagination state (for client-side display)
const currentPage = ref(1);
//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
const itemsPerPage = ref(performanceConfig.get("itemsPerPage") || 100);
const lastFilterSignature = ref("");

// Computed paginated items — server fetches one page at a time,
// so filteredItems already contains only the current page's items.
const displayedItems = computed(() => {
	if (!filteredItems.value) return [];
	return filteredItems.value;
});

// Total item count for pagination display
const paginationTotal = computed(() => {
	if (searchTerm.value?.trim()) return filteredItems.value?.length || 0;
	return totalServerItems.value || filteredItems.value?.length || 0;
});

// Total pages is based on server-side total count (not local array length).
// During search, fall back to local results since server count is for browsing.
const totalPages = computed(() => {
	if (searchTerm.value?.trim()) {
		// During search, we don't paginate server-side — show all results
		return 1;
	}
	if (totalServerItems.value > 0) {
		return Math.ceil(totalServerItems.value / itemsPerPage.value);
	}
	if (!filteredItems.value) return 0;
	return Math.ceil(filteredItems.value.length / itemsPerPage.value);
});

const SEARCH_PLACEHOLDERS = Object.freeze({
	auto: __("Auto-Add ON - Type or scan barcode"),
	scanner: __("Scanner ON - Enable Auto for automatic addition"),
	default: __("Search by item code, name, item group or scan barcode"),
});

// Sort configuration
const BASE_SORT_OPTIONS = Object.freeze([
	{
		//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
		field: "name",
		label: __("Name"),
		icon: "M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z",
	},
	{
		//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
		field: "quantity",
		label: __("Quantity"),
		icon: "M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4",
	},
	{
		//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
		field: "price",
		label: __("Price"),
		icon: "M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
	},
	{
		//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
		field: "item_code",
		label: __("Item Code"),
		icon: "M7 20l4-16m2 16l4-16M6 9h14M4 15h14",
	},
]);

const CONTEXT_SORT_OPTIONS = Object.freeze({
	brand: {
		//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
		field: "brand",
		label: __("Brand"),
		icon: "M20 13V7a2 2 0 00-2-2h-4V3H10v2H6a2 2 0 00-2 2v6M8 21h8a2 2 0 002-2v-5H6v5a2 2 0 002 2z",
	},
	item_group: {
		//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
		field: "item_group",
		label: __("Item Group"),
		icon: "M9 12l2 2 4-4m5.586 1.414l-6.172 6.172a2 2 0 01-2.828 0L3.414 9.414a2 2 0 010-2.828l6.172-6.172a2 2 0 012.828 0l8.172 8.172a2 2 0 010 2.828z",
	},
});

const SORT_ICONS = Object.freeze({
	//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
	ascending: "M3 4h13M3 8h9m-9 4h6m4 0l4-4m0 0l4 4m-4-4v12",
	descending: "M3 4h13M3 8h9m-9 4h9m5-4v12m0 0l-4-4m4 4l4-4",
	inactive: "M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4",
});

const searchMode = computed(() => {
	if (autoAddEnabled.value) {
		return "auto";
	}

	if (scannerEnabled.value) {
		return "scanner";
	}

	return "default";
});

const searchPlaceholder = computed(() => SEARCH_PLACEHOLDERS[searchMode.value]);
//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
const isBrandSortActive = computed(() => sortBy.value === "brand");
const sortOptions = computed(() => {
	// Context switcher:
	// - In Item Group mode, offer Brand.
	// - In Brand mode, offer Item Group.
	const contextSort = isBrandSortActive.value
		? CONTEXT_SORT_OPTIONS.item_group
		: CONTEXT_SORT_OPTIONS.brand;

	return [
		BASE_SORT_OPTIONS[0],
		contextSort,
		BASE_SORT_OPTIONS[1],
		BASE_SORT_OPTIONS[2],
		BASE_SORT_OPTIONS[3],
	];
});
//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
const activeFilterValue = computed(() =>
	isBrandSortActive.value ? selectedBrand.value : selectedItemGroup.value
);
const activeFilterOptions = computed(() =>
	isBrandSortActive.value
		? //// Neoffice — translated here, as every filter was in the button before a category could bear its own name.
		  (brands.value || []).map((b) => ({ value: b.brand, label: __(b.brand) }))
		: //// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
		  (itemGroups.value || []).map((g) => ({
				value: g.item_group,
				//// Neoffice — the category's name where the group is one of the price list; upstream: the group's own.
				label: labelOf(g),
		  }))
);
//// Neoffice — upstream: the group's own name; a category of the price list says the name the person gave it.
const selectedFilterLabel = computed(
	() =>
		selectedBrand.value ||
		labelOf((itemGroups.value || []).find((g) => g.item_group === selectedItemGroup.value)) ||
		selectedItemGroup.value ||
		null
);

//// Neoffice — the price list of the business (utils/arrangedList.js): the titles of its categories and sub-categories stand before their first
//// article, unless the cashier asked for a sort or searches; a tile without a picture takes the colour of its title and says its duration.
const titles = computed(() =>
	sortBy.value || searchTerm.value?.trim()
		? {}
		: titlesBefore(filteredItems.value, priceList.value, !selectedItemGroup.value)
);
const isListed = (item) => Boolean(!item.image && sectionFor(item, priceList.value));
const listedStyle = (item) =>
	isListed(item) ? tileColors(item.custom_color || sectionFor(item, priceList.value).color) : {};
const durationOf = (item) => {
	const minutes = minutesFor(item, priceList.value);
	return minutes ? lengthOf(minutes) : "";
};

// Watch for cart items and pos profile changes (optimized - uses length + hash instead of deep watch)
// Tracks: length, item_code, quantity, and amount to detect all cart changes including array replacements
watch(
	() =>
		`${props.cartItems.length}-${props.cartItems
			.map((i) => `${i.item_code}:${i.quantity || 0}:${i.amount || 0}`)
			.join("|")}`,
	() => {
		itemStore.setCartItems(props.cartItems);
	},
	//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
	{ immediate: true, flush: "sync" } // Synchronous to ensure immediate stock updates
);

watch(
	() => props.posProfile,
	(newProfile) => {
		if (newProfile) {
			itemStore.setPosProfile(newProfile);
		}
	},
	{ immediate: true }
);

// Reset to page 1 when filtered items meaningfully change (group switch, search, etc.)
// Skip reset when the change is from pagination navigation (fetchPage)
watch(
	filteredItems,
	(newItems) => {
		if (!newItems) return;

		// Skip page reset for pagination-driven changes
		if (skipPageReset.value) {
			skipPageReset.value = false;
			return;
		}

		const itemCount = newItems.length;
		const firstCode = itemCount > 0 ? newItems[0]?.item_code || "" : "";
		const lastCode = itemCount > 0 ? newItems[itemCount - 1]?.item_code || "" : "";
		const middleIndex = itemCount > 2 ? Math.floor(itemCount / 2) : -1;
		const middleCode = middleIndex >= 0 ? newItems[middleIndex]?.item_code || "" : "";
		const signature = `${itemCount}|${firstCode}|${middleCode}|${lastCode}`;

		if (signature !== lastFilterSignature.value) {
			currentPage.value = 1;
			lastFilterSignature.value = signature;
		}
		//// Neoffice — removed upstream's automatic switch to the list for more than 50 items: the view is the
		//// cashier's choice only (see the note at useItemsViewMode above).
	},
	{ immediate: false }
);

// Throttle scroll handler for better performance
let scrollTimeout = null;

// Scroll handler — pagination controls handle page navigation now.
// Scroll is only used for scrolling within the current page.
const handleScrollRAF = throttleRAF(() => {
	// No-op: pagination handles page navigation via goToPage
});

function handleScroll(event) {
	handleScrollRAF(event);
}

onMounted(() => {
	// Items are now loaded automatically by setPosProfile() in the watcher
	// This ensures item group filters are loaded BEFORE fetching items

	// Add passive scroll listeners for better performance
	// Only bind to the currently active view
	//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
	if (viewMode.value === "grid" && gridScrollContainer.value) {
		const cleanup = addPassiveListener(
			gridScrollContainer.value,
			//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
			"scroll",
			handleScroll,
			//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
			{ passive: true }
		);
		scrollCleanupFns.value.push(cleanup);
		//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
	} else if (viewMode.value === "list" && listScrollContainer.value) {
		const cleanup = addPassiveListener(
			listScrollContainer.value,
			//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
			"scroll",
			handleScroll,
			//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
			{ passive: true }
		);
		scrollCleanupFns.value.push(cleanup);
	}

	// Add click outside listener for sort dropdown
	//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
	document.addEventListener("click", handleClickOutside);

	if (chipStripRef.value && typeof ResizeObserver !== "undefined") {
		chipResizeObserver = new ResizeObserver(updateChipScroll);
		chipResizeObserver.observe(chipStripRef.value);
	}
});

onUnmounted(() => {
	// Cleanup background sync when component unmounts
	itemStore.cleanup();

	// Clear scroll timeout
	if (scrollTimeout) {
		clearTimeout(scrollTimeout);
		scrollTimeout = null;
	}

	// Cleanup passive listeners
	//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
	scrollCleanupFns.value.forEach((cleanup) => cleanup());
	scrollCleanupFns.value = [];

	// Clear handlers and timers
	optimizedClickHandlers.clear();
	chipResizeObserver?.disconnect();
	cleanupSearchInput();

	// Remove click outside listener for sort dropdown
	//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
	document.removeEventListener("click", handleClickOutside);
});

// Create optimized click handlers for better touch response
const optimizedClickHandlers = new Map();

function getOptimizedClickHandler(item) {
	const key = item.item_code;
	if (!optimizedClickHandlers.has(key)) {
		//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
		const handler = createOptimizedClickHandler(
			() => {
				handleItemClick(item.item_code);
			},
			{
				feedback: true,
			}
		);
		optimizedClickHandlers.set(key, handler);
	}
	return optimizedClickHandlers.get(key);
}

/**
 * Validates stock and emits item-selected if valid
 * @param {Object} item - Item to select
 * @param {boolean} autoAdd - Auto-add flag for barcode scanning
 * @returns {boolean} - True if item was emitted, false if blocked
 */
function selectItem(item, autoAdd = false) {
	if (!item) return false;

	// Early out-of-stock guard — full qty validation happens in cartStore.addItem()
	//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
	if (
		!item.has_variants &&
		settingsStore.shouldEnforceStockValidation() &&
		shouldValidateItemStock(item)
	) {
		const qty = item.actual_qty ?? item.stock_qty ?? 0;
		if (qty <= 0) {
			//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
			showError(
				__('"{0}" is out of stock in warehouse "{1}".', [
					item.item_name,
					item.warehouse || "",
				])
			);
			return false;
		}
	}

	emit("item-selected", item, autoAdd);
	return true;
}

function handleItemClick(itemCode) {
	const item = filteredItems.value.find((i) => i.item_code === itemCode);
	selectItem(item);
}

function isOutOfStock(item) {
	return Boolean(
		(item.is_stock_item || item.is_bundle) &&
			!item.has_variants &&
			(item.actual_qty ?? item.stock_qty ?? 0) <= 0
	);
}

// The stock unit is the default, so only another unit is worth printing
function isNonDefaultUom(item) {
	return Boolean(item.uom && item.uom !== item.stock_uom);
}

// Category strip: which sides have hidden chips (drives the fade + scroll buttons)
const chipStripRef = ref(null);
const chipScroll = ref({ start: false, end: false });
let chipResizeObserver = null;

function updateChipScroll() {
	const el = chipStripRef.value;
	if (!el) return;
	// scrollLeft is negative in RTL, so measure the distance from the start edge
	const offset = Math.abs(el.scrollLeft);
	chipScroll.value = {
		start: offset > 2,
		end: offset < el.scrollWidth - el.clientWidth - 2,
	};
}

function scrollChips(direction) {
	const el = chipStripRef.value;
	if (!el) return;
	const rtl = getComputedStyle(el).direction === "rtl" ? -1 : 1;
	el.scrollBy({ left: direction * rtl * el.clientWidth * 0.8, behavior: "smooth" });
}

watch(activeFilterOptions, () => nextTick(updateChipScroll));

function formatCurrency(amount) {
	return formatCurrencyUtil(Number.parseFloat(amount || 0), props.currency);
}

// Show warehouse availability dialog
function showWarehouseAvailability(item) {
	warehouseDialogItem.value = {
		itemCode: item.item_code,
		itemName: item.item_name,
		//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
		uom: item.uom || item.stock_uom || "Nos",
		company: settingsStore.company,
	};
	showWarehouseDialog.value = true;
}

// Expose methods for parent component
defineExpose({
	loadItems: () => itemStore.loadAllItems(props.posProfile),
	loadItemGroups: () => itemStore.loadItemGroups(),
	loadMoreItems: () => itemStore.loadMoreItems(),
	focusSearchInput,
});

// Watch for view mode changes and rebind scroll listeners
watch(viewMode, async () => {
	// Wait for DOM to update
	await nextTick();

	// Clean up existing listeners
	//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
	scrollCleanupFns.value.forEach((cleanup) => cleanup());
	scrollCleanupFns.value = [];

	// Rebind listeners to the new active container
	//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
	if (viewMode.value === "grid" && gridScrollContainer.value) {
		const cleanup = addPassiveListener(
			gridScrollContainer.value,
			//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
			"scroll",
			handleScroll,
			//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
			{ passive: true }
		);
		scrollCleanupFns.value.push(cleanup);
		//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
	} else if (viewMode.value === "list" && listScrollContainer.value) {
		const cleanup = addPassiveListener(
			listScrollContainer.value,
			//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
			"scroll",
			handleScroll,
			//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
			{ passive: true }
		);
		scrollCleanupFns.value.push(cleanup);
	}
});

function handleAllFilterClick() {
	if (isBrandSortActive.value) {
		itemStore.setSelectedBrand(null);
		return;
	}
	itemStore.setSelectedItemGroup(null);
}

function handleFilterClick(value) {
	if (isBrandSortActive.value) {
		itemStore.setSelectedBrand(value);
		return;
	}
	itemStore.setSelectedItemGroup(value);
}

// Pagination functions — each page fetches fresh data from server
function goToPage(page) {
	if (page >= 1 && page <= totalPages.value && page !== currentPage.value) {
		skipPageReset.value = true;
		currentPage.value = page;
		itemStore.fetchPage(page);
	}
}

// Sort dropdown functions
function toggleSortDropdown() {
	showSortDropdown.value = !showSortDropdown.value;
}

function handleSortToggle(field) {
	if (!field) {
		// Clear sorting
		itemStore.clearSortFilter();
		showSortDropdown.value = false;
		return;
	}

	// If clicking the same field, toggle between asc/desc
	if (sortBy.value === field) {
		//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
		const newOrder = sortOrder.value === "asc" ? "desc" : "asc";
		itemStore.setSortFilter(field, newOrder);
	} else {
		// New field - start with ascending
		//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
		itemStore.setSortFilter(field, "asc");
	}
}

watch(sortBy, async (newSortBy, oldSortBy) => {
	//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
	if (newSortBy === "brand") {
		await itemStore.loadBrands();
		if (selectedItemGroup.value) {
			await itemStore.setSelectedItemGroup(null);
		}
		return;
	}

	//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
	if (oldSortBy === "brand" && selectedBrand.value) {
		await itemStore.setSelectedBrand(null);
	}
});

function getSortLabel(sortByValue) {
	//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
	return (
		CONTEXT_SORT_OPTIONS[sortByValue]?.label ||
		BASE_SORT_OPTIONS.find((opt) => opt.field === sortByValue)?.label ||
		sortByValue
	);
}

function getSortIconState(field) {
	//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
	if (sortBy.value !== field) return "inactive";
	return sortOrder.value === "asc" ? "ascending" : "descending";
}

// Close dropdown when clicking outside
function handleClickOutside(event) {
	if (showSortDropdown.value) {
		//// Neoffice — [F] Biome reformat only, no behaviour change (87f168fe); see file map.
		const dropdown = event.target.closest(".relative");
		if (
			!dropdown ||
			!dropdown.querySelector("button[data-sort-button]")?.contains(event.target)
		) {
			showSortDropdown.value = false;
		}
	}
}

// Check if an item can be added to cart based on stock
</script>

<style scoped>
/* Hide scrollbar for Chrome, Safari and Opera */
.scrollbar-hide::-webkit-scrollbar {
	display: none;
}

/* Hide scrollbar for IE, Edge and Firefox */
.scrollbar-hide {
	-ms-overflow-style: none; /* IE and Edge */
	scrollbar-width: none; /* Firefox */
}

/* Columns come from the product pane's width, not viewport breakpoints */
.pos-item-grid {
	grid-template-columns: repeat(auto-fill, minmax(9.5rem, 1fr));
}

/* //// Neoffice — a fixed number of tiles per row (POS Settings.tiles_per_row, NeoResto lot 1, task 13): each
   //// tile is measured by its own width. An item without a picture shows its name in a well shorter than a
   //// picture's, clear of the stock badge that overhangs the corner, and not again under it; the price always
   //// shows whole, a narrow tile dropping the info button for it. Nothing here touches the automatic grid. */
.tile-grid-fixed > div {
	container-type: inline-size;
}

/* The well of an item without a picture holds three lines of its name at least, and takes the height its row
   leaves: a row of names only is shorter than a row of pictures */
.tile-grid-fixed .tile-well--text {
	aspect-ratio: auto;
	min-height: 4.5rem;
	flex: 1 0 auto;
	display: flex;
	flex-direction: column;
}

.tile-grid-fixed .tile-well--text > div:first-child {
	height: auto;
	flex: 1 1 auto;
	display: flex;
}

.tile-grid-fixed .tile--text > div:last-child {
	flex: 0 0 auto;
}

/* Out of stock is said under the name, not over it */
.tile-grid-fixed .tile-well--text > .absolute {
	position: static;
}

.tile-grid-fixed .tile-well-name {
	height: auto;
	padding: 0.875rem 0.375rem 0.375rem;
}

/* A long word breaks rather than leaving the tile */
.tile-grid-fixed .tile-well-name span,
.tile-grid-fixed .tile-name-repeat {
	overflow-wrap: anywhere;
	hyphens: auto;
}

.tile-grid-fixed .tile--text .tile-name-repeat {
	display: none;
}

@container (max-width: 7.5rem) {
	.tile-info {
		display: none;
	}

	/* The price a little smaller, on one line; a dear one breaks after its currency rather than losing figures */
	.tile-price {
		overflow: visible;
		text-overflow: clip;
		white-space: normal;
	}

	.tile-price > span:first-child {
		font-size: 13px;
	}
}

/* //// Neoffice — the price list of the business in the grid (utils/arrangedList.js): a title crosses it, a category on a band of the page's
   //// surface, a sub-category with the dot of its colour; a tile without a picture is tinted with that colour, its top edge in full. The tint is
   //// laid over the tile's own surface, so that the dark till keeps its own. */
.pos-item-grid > .list-title {
	grid-column: 1 / -1;
}

.list-title {
	display: flex;
	align-items: center;
	gap: 0.5rem;
	min-width: 0;
	overflow-wrap: anywhere;
}

.list-title--category {
	font-size: 0.75rem;
	font-weight: 600;
	letter-spacing: 0.08em;
	text-transform: uppercase;
}

.pos-item-grid > .list-title--category {
	padding: 0.5rem 0.75rem;
	margin-top: 0.5rem;
	border-radius: 0.5rem;
}

.pos-item-grid > .list-title:first-child {
	margin-top: 0;
}

.list-title--sub {
	font-size: 0.875rem;
	font-weight: 600;
}

.pos-item-grid > .list-title--sub {
	padding: 0.25rem 0.25rem 0;
}

.list-title-dot {
	flex: none;
	width: 0.625rem;
	height: 0.625rem;
	border-radius: 9999px;
}

.tile--listed[style] {
	background-image: linear-gradient(var(--tile-tint), var(--tile-tint));
	border-color: var(--tile-edge);
	border-top: 0.25rem solid var(--tile-color);
}

/* Performance optimizations for low-end devices */
.pos-item-grid > div {
	/* Tell browser which properties will change */
	will-change: opacity;
	/* Use GPU acceleration for transforms */
	transform: translateZ(0);
	/* Optimize for speed over quality */
	backface-visibility: hidden;
}

/* Optimize scroll containers */
.overflow-y-auto,
.overflow-x-auto {
	/* Enable smooth scrolling with GPU acceleration */
	-webkit-overflow-scrolling: touch;
	/* Create stacking context for better compositing */
	transform: translateZ(0);
	will-change: scroll-position;
}

/* Reduce paint areas */
.relative {
	/* Isolate paint regions */
	isolation: isolate;
}

/* Optimize images */
img {
	/* Use browser's image optimization */
	image-rendering: -webkit-optimize-contrast;
	image-rendering: crisp-edges;
}

/* Minimal transitions for performance */

/* Performance hints for list rows */
tbody tr {
	/* Optimize for compositing */
	will-change: opacity, background-color;
	/* Create rendering layer */
	contain: layout style paint;
}

/* Remove will-change when not hovering to save resources */
tbody tr:not(:hover):not(:active) {
	will-change: auto;
}
</style>

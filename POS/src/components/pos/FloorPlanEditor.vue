<template>
	<!-- //// Neoffice — added file (no upstream equivalent), and the largest single piece of the -->
	<!-- //// divergence. Upstream POSNext is a retail till with no table service, so nothing here -->
	<!-- //// has a counterpart: drag-and-drop table positioning and resizing, per-area tabs, seat -->
	<!-- //// indicators, walls, doors and windows (FloorPlanWalls), pinch-zoom and pan persisted -->
	<!-- //// per area, table states (Occupied, Paid, Cleaning), preparation stations with live -->
	<!-- //// KDS badges and delivery chevrons, the Runner and Takeaway pills, per-table QR codes, -->
	<!-- //// and reload of the server-side draft invoice when a cashier returns to an occupied -->
	<!-- //// table. (0ebfda03, 2026-03-20 "Phase 2 - visual floor plan editor with drag-and-drop -->
	<!-- //// table positioning" plus some sixty follow-ups: 4087a695 stations and area -->
	<!-- //// management, a1b911c2 the station activity bar, 032298a3 walls and background image, -->
	<!-- //// 9ccfe0d8 pinch-to-zoom, 2aad6b2a the Paid state, 644ad918 takeaway, cc0fc583 table -->
	<!-- //// deletion, 32f2415d the closed-hours banner, e4769383 the clay retheme. Run git log -->
	<!-- //// on this path for the full list.) -->
	<div class="flex flex-col h-full bg-white dark:bg-gray-900 overflow-hidden">
		<!-- On a phone the tables open on their list (NeoResto lot 1, task 26), under the waiter mockup's top: « Tables »
		     on the ink bar, the user and the time, the switch « List | Floor plan ». Not while the plan is edited: the
		     editor is the line's. -->
		<TablesPhoneTop
			v-if="isPhone && !isEditMode"
			:view="shownView"
			:user-name="userName"
			:time="clockText"
			@update:view="setView"
		/>
		<!-- One line (NeoResto lot 1, Ruling 48), with the look of the line the runner and the kitchen screen share
		     (RoomStationFilterLine, Ruling 44): the rooms on the left; on the right the stations and the Runner and
		     Takeaway pills, or Save and Cancel while the plan is edited; the « ⋯ » menu at the very end. It was two rows
		     (49 and 39 px, measured) and an Edit button within every finger's reach. A phone's list has its own filters
		     and bar instead (task 26); a phone's plan keeps the rooms and the « ⋯ » of this line, as the mockup. -->
		<div
			v-show="!(isPhone && shownView === 'list')"
			ref="lineRef"
			data-test="floor-line"
			class="px-4 py-1 border-b dark:border-gray-800 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 flex-shrink-0"
		>
			<!-- Rooms: a tap switches the plan (they are not a filter: there is no « all rooms » plan). Over the list they
			     are put away: the list has its own filters, which a room of the plan would only repeat -->
			<div v-show="shownView === 'plan'" data-test="floor-rooms" :class="GROUP">
				<template v-if="areas.length > 1">
					<button
						v-for="area in areas"
						:key="area.name"
						type="button"
						data-test="room-tab"
						@click="selectedArea = area.name"
						:draggable="isEditMode"
						@dragstart="onAreaDragStart($event, area)"
						@dragover.prevent="onAreaDragOver($event, area)"
						@drop="onAreaDrop($event, area)"
						class="relative"
						:class="[
							CHIP,
							selectedArea === area.name
								? 'bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-300'
								: 'text-gray-500 hover:text-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800',
							isEditMode ? 'cursor-grab' : ''
						]"
					>
						{{ area.area_name }}
						<span
							v-if="occupiedCount(area.name) > 0"
							class="inline-flex items-center justify-center w-5 h-5 text-[10px] font-bold text-white bg-red-500 rounded-full"
						>
							{{ occupiedCount(area.name) }}
						</span>
						<!-- //// Neoffice — a room with tables that WAIT says so on its tab, with the same pulse as the table's number (product owner, 05.11.2026: « si on n'est pas sur la bonne salle, on ne voit pas ce qui se passe »): the red number counts the occupied tables, this one the tables that need the waiter -->
						<span
							v-if="waitingCount(area.name) > 0"
							data-test="room-waiting"
							class="floor-waiting-pulse relative z-10 inline-flex items-center justify-center min-w-5 h-5 px-1 ml-0.5 text-[11px] font-bold text-white dark:text-ds-ink bg-orange-500 rounded-full"
							:title="__('Waiting')"
						>
							{{ waitingCount(area.name) }}
						</span>
					</button>

					<!-- Area management buttons (edit mode) -->
					<template v-if="isEditMode && selectedArea">
						<button
							@click.stop="openRenameAreaDialog(areas.find(a => a.name === selectedArea))"
							class="w-7 h-7 flex items-center justify-center rounded-lg bg-gray-100 text-gray-600 hover:bg-blue-100 hover:text-blue-600 transition-colors flex-shrink-0"
							:title="__('Rename area')"
						>
							<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
							</svg>
						</button>
						<button
							@click.stop="openDeleteAreaDialog(areas.find(a => a.name === selectedArea))"
							class="w-7 h-7 flex items-center justify-center rounded-lg bg-gray-100 text-red-500 hover:bg-red-100 hover:text-red-600 transition-colors flex-shrink-0"
							:title="__('Delete area')"
						>
							<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
							</svg>
						</button>
					</template>
				</template>
				<div v-else class="inline-flex items-center h-8 text-sm font-medium text-gray-700 dark:text-gray-300">
					{{ __("Floor Plan") }}
				</div>

				<!-- Add Area Button (edit mode): whatever the number of rooms, a plan with one room or none can add the next -->
				<button
					v-if="isEditMode"
					type="button"
					data-test="add-room"
					@click="showAddAreaDialog = true"
					class="w-7 h-7 flex items-center justify-center rounded-lg bg-green-100 text-green-700 hover:bg-green-200 dark:bg-green-900/30 dark:text-green-400 dark:hover:bg-green-900/50 transition-colors"
					:title="__('Add Area')"
				>
					<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4" />
					</svg>
				</button>
			</div>

			<!-- Stations and pills (view mode), Save and Cancel (edit mode), the « ⋯ » menu: kept to the right edge -->
			<div ref="actionsRef" data-test="floor-actions" :class="[GROUP, 'justify-end ml-auto']">
				<!-- A phone's plan has the mockup's rooms only: its takeaway is in the list's bar, its runner in the phone's top
				     (task 26, fix round 1) -->
				<template v-if="!isEditMode && !isPhone && allStations.length > 0">
					<!-- Preparation stations: a tap opens the kitchen screen of the station -->
					<div v-for="station in allStations" :key="'sbar-' + station.name"
						:ref="(el) => setStationChip(station.name, el)"
						data-test="station-chip"
						class="inline-flex items-center gap-1.5 h-8 px-3 text-sm rounded-lg whitespace-nowrap cursor-pointer transition-all hover:shadow-sm touch-manipulation"
						:class="[worksHere(station)
							? 'border-2'
							: 'border border-dashed opacity-60 hover:opacity-90',
							//// Neoffice — something waits at a station that opens on the till: the chip blinks in the signal colour (Daniel, 17.12.2026)
							chipBlinks(station) ? 'motion-safe:animate-pulse !opacity-100' : '']"
						:data-blinking="chipBlinks(station) ? 'true' : null"
						:style="{
							borderColor: station.color || '#6B7280',
							backgroundColor: chipBlinks(station) ? '#F55D1A' : worksHere(station) ? (station.color || '#6B7280') + '15' : 'transparent',
							color: chipBlinks(station) ? '#141414' : (station.color || '#6B7280')
						}"
						@click="openStationKDS(station)">
						<span class="w-2 h-2 rounded-full flex-shrink-0" :style="{ backgroundColor: station.color || '#6B7280' }"></span>
						<span class="font-semibold">{{ station.station_name }}</span>
						<span v-if="!worksHere(station)" class="text-[9px] opacity-50">
							({{ getAreaName(station.area) }})
						</span>
						<!-- //// Neoffice — on the blinking chip (signal-coloured) the counts were clay on orange and could not be read (Daniel, 20.12.2026): white ink on a dark pill there -->
						<span v-if="getStationPreparingCount(station.name) > 0"
							data-test="station-chip-preparing"
							class="text-[10px] font-bold px-1.5 py-0.5 rounded"
							:style="chipBlinks(station) ? { backgroundColor: '#141414', color: '#FFFFFF' } : { backgroundColor: '#d68a5920', color: '#d68a59' }">
							{{ getStationPreparingCount(station.name) }}p
						</span>
						<span v-if="getStationReadyCount(station.name) > 0"
							data-test="station-chip-ready"
							class="text-[10px] font-bold px-1.5 py-0.5 rounded animate-pulse"
							:style="chipBlinks(station) ? { backgroundColor: '#141414', color: '#86EFAC' } : { backgroundColor: '#22C55E30', color: '#16A34A' }">
							{{ getStationReadyCount(station.name) }}✓
						</span>
					</div>

					<!-- Runner pill (only when runner is enabled) -->
					<div v-if="restaurantStore.runnerEnabled"
						data-test="runner-pill"
						class="inline-flex items-center gap-1.5 h-8 px-3 text-sm font-bold rounded-lg whitespace-nowrap cursor-pointer transition-all flex-shrink-0 touch-manipulation"
						:class="totalReadyCount > 0
							? 'bg-green-500 text-white hover:bg-green-600 shadow-sm'
							: 'border border-gray-300 text-gray-400 hover:text-gray-600 hover:border-gray-400 dark:border-gray-600 dark:text-gray-500'"
						@click="openRunnerTab">
						<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 7l5 5m0 0l-5 5m5-5H6" />
						</svg>
						{{ __("Runner") }}
						<span class="bg-white/30 px-1.5 py-0.5 rounded text-[10px]"
							:class="totalReadyCount > 0 ? 'animate-pulse' : ''">
							{{ totalReadyCount }}
						</span>
					</div>
					<!-- Takeaway pill -->
					<div v-if="restaurantStore.takeawayEnabled"
						data-test="takeaway-pill"
						class="inline-flex items-center gap-1.5 h-8 px-3 text-sm font-bold rounded-lg whitespace-nowrap cursor-pointer transition-all flex-shrink-0 touch-manipulation"
						:class="takeawayReadyCount > 0
							? 'bg-blue-500 text-white hover:bg-blue-600 shadow-sm'
							: 'border border-gray-300 text-gray-400 hover:text-gray-600 hover:border-gray-400 dark:border-gray-600 dark:text-gray-500'"
						@click="startNewTakeaway">
						<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
						</svg>
						{{ __("Takeaway") }}
						<span class="bg-white/30 px-1.5 py-0.5 rounded text-[10px] cursor-pointer"
							:class="takeawayReadyCount > 0 ? 'animate-pulse' : ''"
							@click.stop="openTakeawayTab">
							{{ takeawayReadyCount }}/{{ takeawayTotalCount }}
						</span>
					</div>
				</template>

				<!-- The tables as the plan or as their list, on a tablet and a PC (task 26): 32 px, the line's chips, right
				     before the « ⋯ ». A phone has the switch of its top instead -->
				<TablesViewSwitch v-if="!isEditMode && !isPhone" size="line" :view="shownView" @update:view="setView" />

				<!-- Edit mode: Save leaves the editor with the plan saved, Cancel without -->
				<template v-if="isEditMode">
					<button
						type="button"
						data-test="save-floor-plan"
						@click="toggleEditMode"
						class="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg transition-colors bg-green-100 text-green-700 hover:bg-green-200"
					>
						<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
						</svg>
						{{ __("Save") }}
					</button>
					<button
						type="button"
						@click="cancelEditMode"
						class="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg transition-colors bg-red-50 text-red-600 hover:bg-red-100"
					>
						<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
						</svg>
						{{ __("Cancel") }}
					</button>
				</template>

				<!-- //// Neoffice — on the management page the plan's editing is a button of the line, not an item of the « ⋯ » (asked on 21.12.2026: nobody finds it behind three dots) -->
				<button
					v-if="editButton && !isEditMode && canManageFloor"
					type="button"
					data-test="edit-floor-plan-button"
					class="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg transition-colors bg-gray-900 text-white hover:bg-gray-700 flex-shrink-0"
					@click="toggleEditMode"
				>
					<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" :d="ICON_PENCIL" />
					</svg>
					{{ __("Edit the floor plan") }}
				</button>

				<!-- The « ⋯ » menu, the last thing on the line: small and grey on purpose, so that it is not pressed by
				     accident. It holds the plan's occasional actions (see menuItems) and is shown when one of them is. -->
				<div v-if="!isEditMode && menuItems.length > 0" ref="menuRoot" data-test="floor-line-menu" class="relative flex-shrink-0">
					<button
						type="button"
						data-test="floor-line-more"
						class="inline-flex items-center justify-center w-8 h-8 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:text-gray-500 dark:hover:text-gray-300 dark:hover:bg-gray-800 transition-colors touch-manipulation"
						aria-haspopup="menu"
						:aria-expanded="menuOpen"
						:aria-label="__('Actions')"
						:title="__('Actions')"
						@click="toggleMenu"
					>
						<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" :d="ICON_MORE" />
						</svg>
					</button>
					<div
						v-if="menuOpen"
						role="menu"
						class="absolute end-0 top-full mt-1 z-30 w-max min-w-[14rem] max-w-xs py-1 rounded-lg bg-white dark:bg-gray-800 shadow-lg ring-1 ring-black/5"
					>
						<button
							v-for="item in menuItems"
							:key="item.key"
							type="button"
							role="menuitem"
							:data-test="'menu-' + item.key"
							class="flex items-center gap-2 w-full min-h-target px-4 text-sm text-start text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-700 transition-colors"
							@click="runMenuItem(item)"
						>
							<svg class="w-4 h-4 flex-shrink-0 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" :d="item.icon" />
							</svg>
							{{ item.label }}
						</button>
					</div>
				</div>
			</div>
		</div>

		<!-- No active card warning -->
		<div v-if="restaurantStore.hasCardWarning"
			class="mx-4 mt-2 mb-0 px-3 py-2 bg-amber-50 border border-amber-200 rounded-lg flex items-center gap-2">
			<svg class="w-4 h-4 text-amber-600 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
				<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/>
			</svg>
			<span class="text-xs text-amber-800 font-medium">
				{{ restaurantStore.restaurantStatus.warning || __('No active card for the current time slot') }}
			</span>
		</div>

		<!-- Wall Drawing Toolbar (edit mode only) -->
		<!-- //// Neoffice — dark mode: `bg-blue-50/50` has no dark value, so the bar was light grey under light words (24.12.2026) -->
		<div v-if="isEditMode" class="flex items-center gap-1 px-4 py-1.5 border-b bg-blue-50/50 dark:bg-white/5 flex-shrink-0" data-gesture-ignore>
			<span class="text-[10px] text-gray-500 font-medium mr-1">{{ __("Draw") }}:</span>
			<button v-for="tool in [
				{ id: 'select', icon: 'M3 3l7.07 16.97 2.51-7.39 7.39-2.51L3 3z', label: __('Select') },
				{ id: 'wall', icon: 'M4 12h16', label: __('Wall') },
				{ id: 'door', icon: 'M3 12h4l1-4h8l1 4h4', label: __('Door') },
				{ id: 'window', icon: 'M4 8h16M4 12h16M4 16h16', label: __('Window') },
			]" :key="tool.id"
				@click="wallTool = tool.id"
				class="flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors"
				:class="wallTool === tool.id
					? 'bg-blue-500 text-white'
					: 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'"
				:title="tool.label"
			>
				<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
					<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" :d="tool.icon" />
				</svg>
				{{ tool.label }}
			</button>
			<div class="flex-grow" />
			<!-- Wall opacity -->
			<label class="flex items-center gap-1 text-[10px] text-gray-500">
				{{ __("Opacity") }}
				<input type="range" min="0.1" max="1" step="0.1" v-model.number="wallOpacity"
					class="w-16 h-3 accent-gray-500" />
			</label>
			<!-- Background image toggle -->
			<label v-if="floorPlanBgUrl" class="flex items-center gap-1 text-[10px] text-gray-500 cursor-pointer">
				<input type="checkbox" v-model="showFloorBg" class="w-3 h-3" />
				{{ __("Background") }}
			</label>
			<!-- //// Neoffice — the background could be hidden for the page only, never taken off the room (asked 18.12.2026): this clears it for good -->
			<button v-if="floorPlanBgUrl" type="button" data-test="remove-floor-bg" @click="removeFloorBg"
				class="px-2 py-1 text-[10px] font-medium rounded bg-white text-gray-600 border border-gray-200 hover:bg-gray-50">
				{{ __("Remove background") }}
			</button>
			<!-- Upload background image -->
			<label class="flex items-center gap-1 px-2 py-1 text-[10px] font-medium rounded bg-white text-gray-600 border border-gray-200 hover:bg-gray-50 cursor-pointer">
				<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
					<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
				</svg>
				{{ __("Image") }}
				<input type="file" accept="image/*" class="hidden" @change="onBgImageUpload" />
			</label>
		</div>

		<!-- //// Neoffice — dark mode (NeoResto lot 1, smoke-test fix): the canvas was a fixed light sheet in an inline style, which no dark class can reach, under table names written in light text (1.1:1). The colour and the dots are classes now (`canvasClass`): the same light ones, and in dark the ground the till's dark remap gives `bg-gray-50` with faint white dots, as the runner's plan has them. Only the size stays inline. -->
		<!-- Canvas. Put away, not removed, while the list is shown: its gestures are bound to it once, when it mounts.
		     It hears the pointer of a pressed table to its end (task 26): a tap opens the table when the finger lifts, a
		     long press shows its QR code, a press that moves pans the plan, a second finger pinches it (useTablePress) -->
		<div
			v-show="shownView === 'plan'"
			ref="canvasRef"
			data-test="floor-canvas"
			class="flex-1 relative overflow-hidden"
			:class="canvasClass"
			style="touch-action: none;"
			:style="canvasBackgroundStyle"
			@pointerdown="(e) => { tablePress.otherPointer(e); onCanvasPress(e) }"
			@pointermove="tablePress.move"
			@pointerup="tablePress.up"
			@pointercancel="tablePress.cancel()"
			@pointerleave="tablePress.cancel()"
		>
			<!-- Zoom controls -->
			<div class="absolute bottom-3 right-3 flex flex-col gap-1 z-20" data-gesture-ignore>
				<button
					@click="zoomIn"
					class="w-8 h-8 flex items-center justify-center bg-white/90 border border-gray-200 rounded-lg shadow-sm hover:bg-gray-50 text-gray-700 text-lg font-bold transition-colors"
					:title="__('Zoom in')"
				>+</button>
				<button
					v-if="zoomLevel !== 1"
					@click="zoomToHundred"
					class="w-8 h-8 flex items-center justify-center bg-white/90 border border-gray-200 rounded-lg shadow-sm hover:bg-gray-50 text-gray-500 text-[10px] font-medium transition-colors"
					:title="__('Reset zoom')"
				>{{ Math.round(zoomLevel * 100) }}%</button>
				<button
					@click="zoomOut"
					class="w-8 h-8 flex items-center justify-center bg-white/90 border border-gray-200 rounded-lg shadow-sm hover:bg-gray-50 text-gray-700 text-lg font-bold transition-colors"
					:title="__('Zoom out')"
				>&minus;</button>
				<!-- //// Neoffice — fit the plan to the visible screen: 100 % is the base scale and does not adapt to the screen (asked 18.12.2026) -->
				<button
					@click="fitToScreen"
					data-fit-to-screen
					class="w-8 h-8 flex items-center justify-center bg-white/90 border border-gray-200 rounded-lg shadow-sm hover:bg-gray-50 text-gray-700 transition-colors"
					:title="__('Fit to screen')"
					:aria-label="__('Fit to screen')"
				>
					<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4" /></svg>
				</button>
			</div>
			<!-- Empty state -->
			<!-- //// Neoffice — not while the room is not chosen yet: the plan is about to draw it, its tables are not missing (neoffice-maintenance#2163) -->
			<div v-if="filteredTables.length === 0 && !isEditMode && (selectedArea || !areas.length)" class="flex flex-col items-center justify-center h-full text-gray-400">
				<svg class="w-16 h-16 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
					<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M4 5a1 1 0 011-1h14a1 1 0 011 1v2a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM4 13a1 1 0 011-1h6a1 1 0 011 1v6a1 1 0 01-1 1H5a1 1 0 01-1-1v-6zM16 13a1 1 0 011-1h2a1 1 0 011 1v6a1 1 0 01-1 1h-2a1 1 0 01-1-1v-6z" />
				</svg>
				<p class="text-lg font-medium">{{ __("No tables in this area") }}</p>
				<p class="text-sm">{{ __("Switch to Edit mode to add tables") }}</p>
			</div>

			<!-- Floor plan walls/doors/windows (OUTSIDE zoom container for full canvas coverage) -->
			<FloorPlanWalls
				ref="wallsRef"
				:walls="localWalls"
				:doors="localDoors"
				:windows="localWindows"
				:is-edit-mode="isEditMode"
				:active-tool="wallTool"
				:zoom-level="zoomLevel"
				:pan-x="panX"
				:pan-y="panY"
				:wall-opacity="wallOpacity"
				@update:walls="localWalls = $event; keepTheWalls()"
				@update:doors="localDoors = $event; keepTheWalls()"
				@update:windows="localWindows = $event; keepTheWalls()"
				@add-wall="onAddWall"
				@add-door="onAddDoor"
				@add-window="onAddWindow"
			/>

			<!-- Zoomable container -->
			<!-- //// Neoffice — in the editor with the select tool, the tables sit above the walls layer and only they catch the pointer: the invisible hit areas of a wall, a door or a window no longer take the press of a table under them (found by the tester on osiris, 18.12.2026) -->
			<div
				:style="[gestureTransformStyle, tablesAboveWalls ? { zIndex: 2 } : null]"
				:class="tablesAboveWalls ? 'pointer-events-none' : ''"
				class="w-full h-full relative"
			>

			<!-- Background image -->
			<img v-if="floorPlanBgUrl && showFloorBg"
				:src="floorPlanBgUrl"
				class="absolute top-0 left-0 pointer-events-none select-none"
				style="opacity: 0.2; max-width: none;"
			/>

			<!-- SVG Delivery Arrows (rendered FIRST = behind tables/stations) -->
			<svg v-if="showDeliveryArrows && deliveryArrows.length > 0"
				class="absolute inset-0 pointer-events-none overflow-visible"
				width="100%" height="100%">

				<g v-for="arrow in deliveryArrows" :key="'arrow-' + arrow.key">
					<!-- Subtle guide line -->
					<line :x1="arrow.x1" :y1="arrow.y1" :x2="arrow.x2" :y2="arrow.y2"
						:stroke="arrow.color" stroke-width="1" stroke-opacity="0.08" />

					<!-- Invisible path for animateMotion -->
					<path :id="'dpath-' + arrow.key"
						:d="`M${arrow.x1},${arrow.y1} L${arrow.x2},${arrow.y2}`"
						fill="none" stroke="none" />

					<!-- Flowing chevrons along the path (8 evenly spaced, slow) -->
					<polygon v-for="i in 8" :key="'chev-' + arrow.key + '-' + i"
						points="0,-2.5 4,0 0,2.5" :fill="arrow.color" :fill-opacity="0.4">
						<animateMotion
							:dur="arrow.duration || '5s'"
							repeatCount="indefinite"
							:begin="((i - 1) * parseFloat(arrow.duration || '5') / 8) + 's'"
							rotate="auto">
							<mpath :href="'#dpath-' + arrow.key" />
						</animateMotion>
					</polygon>
				</g>

				<!-- Item count badge at midpoint -->
				<g v-for="arrow in deliveryArrows.filter(a => a.itemCount > 1)" :key="'count-' + arrow.key">
					<circle :cx="(arrow.x1 + arrow.x2) / 2" :cy="(arrow.y1 + arrow.y2) / 2" r="7"
						:fill="arrow.color" fill-opacity="0.7" />
					<text :x="(arrow.x1 + arrow.x2) / 2" :y="(arrow.y1 + arrow.y2) / 2 + 3"
						fill="white" font-size="8" font-weight="bold" text-anchor="middle">
						{{ arrow.itemCount }}
					</text>
				</g>
			</svg>

			<!-- Tables -->
			<div
				v-for="table in filteredTables"
				:key="table.name"
				data-test="table"
				class="absolute flex flex-col items-center justify-center select-none [-webkit-touch-callout:none] transition-shadow duration-150"
				:class="[
					getTableClasses(table),
					isEditMode ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer hover:shadow-lg',
					tablesAboveWalls ? 'pointer-events-auto' : '',
				]"
				:style="getTableStyle(table)"
				@pointerdown="onTablePointerDown($event, table)"
				@contextmenu.prevent
			>
				<!-- Seats around table -->
				<div
					v-for="(seat, si) in getSeatPositions(table)"
					:key="'seat-' + si"
					data-test="table-seat"
					class="absolute w-3.5 h-3.5 rounded-sm border-2 pointer-events-none"
					:class="looksLike(table) === 'Occupied' ? 'bg-gray-400 border-gray-500 dark:bg-ds-sand-400 dark:border-ds-sand-300' : 'bg-white border-gray-300'"
					:style="seat"
				/>

				<!-- Status dot -->
				<!-- //// Neoffice — `looksLike`: a table whose order is still on this device looks busy, its seats and its tile too (24.12.2026) -->
				<!-- //// Neoffice — not while the plan is edited: on a small table it stood under the bin (24.12.2026) -->
				<div
					v-if="!isEditMode"
					class="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full z-[5]"
					:class="{
						'bg-green-500': looksLike(table) === 'Empty',
						'bg-red-500': looksLike(table) === 'Occupied',
						'bg-yellow-500': looksLike(table) === 'Reserved',
						'bg-blue-500': looksLike(table) === 'Paid',
						'bg-emerald-500': looksLike(table) === 'Cleaning',
					}"
				/>

				<!-- //// Neoffice — the pencil and the bin grow when the plan is seen from further away, as far as the table has room: at 40 % they were 8 px on the screen (24.12.2026) -->
				<div
					v-if="isEditMode"
					data-test="table-tools"
					class="absolute top-1 left-1 flex gap-1 origin-top-left z-[5]"
					:style="{ transform: `scale(${toolsScale(table, 2)})` }"
				>
				<!-- Edit button (edit mode only) -->
				<button
					type="button"
					@pointerdown.stop
					@click.stop="openEditTableDialog(table)"
					class="w-5 h-5 flex items-center justify-center rounded bg-white/80 hover:bg-blue-100 border border-gray-300 cursor-pointer"
					:title="__('Edit table')"
					:aria-label="__('Edit table')"
				>
					<svg class="w-3 h-3 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
					</svg>
				</button>

				<!-- //// Neoffice — the bin of the table, beside its pencil (asked on 23.12.2026: « je vois pas comment je peux supprimer une table »): it was a line at the bottom of the pencil's window -->
				<button
					type="button"
					data-test="delete-table"
					@pointerdown.stop
					@click.stop="openDeleteTableDialog(table)"
					class="w-5 h-5 flex items-center justify-center rounded bg-white/80 hover:bg-red-100 border border-gray-300 text-red-500 hover:text-red-600 cursor-pointer"
					:title="__('Delete this table')"
					:aria-label="__('Delete this table')"
				>
					<svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
					</svg>
				</button>
				</div>

				<!-- Table info -->
				<!-- //// Neoffice — dark mode (smoke-test fix): the words on a tile were written for a light tile. On the dark tile, in the system's dark ramp: the free, in-service and reserved words in the dark ramp's success, danger and warning colours (the light ones read 3.5:1 or less), the order's count in the pale red on its red wash, the waiting count in ink on its orange (white on it was 3.2:1), and the time in the system's secondary text colour (the till's remap of `text-gray-500` is `!important`, so `[&&]` doubles the selector for this variant to outrank it). The Paid words and the opened-by initials keep the clay the till's remap gives `text-blue-600`, which reads on the dark tile; the Cleaning words (no emerald in this build) are the neutral's secondary colour. Light mode keeps every class it had. -->
				<span class="font-bold text-sm text-gray-900 dark:text-white leading-tight text-center max-w-full break-words px-1">{{ table.table_name }}</span>
				<!-- //// Neoffice — but for a table whose bill was paid here without the network: the floor still tells the order that was paid (24.12.2026) -->
				<template v-if="table.order_summary && !isEditMode && !tablesPaidHere.has(table.name)">
					<!-- //// Neoffice — the words of the tile follow the shape of the table (asked on 20.12.2026): one under the other on a table taller than wide, in a line that wraps on the others, never over the edges -->
					<div
						data-test="table-words"
						:data-stacked="stacksItsWords(table) ? '' : undefined"
						class="flex items-center max-w-full mt-0.5"
						:class="stacksItsWords(table) ? 'flex-col gap-0.5' : 'flex-wrap justify-center gap-x-1 gap-y-0.5'"
					>
						<span class="text-[9px] font-semibold bg-red-100 text-red-700 dark:text-ds-danger-soft px-1 rounded">{{ table.order_summary.item_count }}</span>
						<!-- //// Neoffice — the bill of this table is settled and its dishes are not all served: the tile says so instead of looking like a table with an open order (the product owner, 08.11.2026) -->
						<span v-if="table.order_summary.paid" data-test="table-paid" class="text-[9px] font-bold text-blue-600">{{ __("Paid") }}</span>
						<!-- //// Neoffice — everything on the table is served and nothing has moved for the restaurant's minutes: the waiter is asked, while the guests are still there (the product owner, 08.11.2026) -->
						<span v-if="table.order_summary.to_cash_in" data-test="table-to-cash-in" class="relative z-10 bg-amber-100 text-amber-900 dark:bg-ds-warning/20 dark:text-ds-warning text-[9px] font-bold rounded-full px-1.5 py-0.5" :title="__('Everything is served, nothing has moved for {0} min', [table.order_summary.idle_minutes])">{{ __("Cash in?") }}</span>
						<!-- //// Neoffice — the number of dishes WAITING at a table GROWS AND SHRINKS (product owner, 05.11.2026: « un 2 qui s'agrandit, qui rétrécit […] de telle manière qu'on voit vraiment quelque chose qu'il faut faire sur cette table »): `animate-pulse` only faded it, to half its opacity -->
						<!-- //// Neoffice — the order was sent and no kitchen screen has shown it: a red pill on the tile, as the list says it (the kitchen's receipt, 15.12.2026) -->
						<span v-if="kitchenUnseen(table.order_summary, clock.wall)" data-test="table-unseen" class="relative z-10 bg-red-100 text-red-800 dark:bg-ds-danger/20 dark:text-ds-danger-soft text-[9px] font-bold rounded-full px-1.5 py-0.5" :title="__('No kitchen screen has displayed this order yet')">{{ __("Not received") }}</span>
						<span v-if="table.waiting_items_count > 0" data-test="table-waiting" class="floor-waiting-pulse relative z-10 bg-orange-500 text-white dark:text-ds-ink text-[9px] font-bold rounded-full px-1.5 py-0.5" :title="__('Waiting')">{{ table.waiting_items_count }}</span>
						<span class="text-[9px] text-gray-500 dark:[&&]:!text-ds-sand-300">{{ formatTime(table.order_summary.opened_at) }}</span>
						<span class="text-[9px] font-bold text-blue-600">{{ table.order_summary.opened_by }}</span>
					</div>
					<!-- //// Neoffice — a table with several groups (.1, .2) says how many; the tile's count of lines, like its total, is the sum of the groups (NeoResto lot 1, notes) -->
					<span v-if="tableNotesInfo(table).count > 1" data-test="table-groups" class="mt-0.5 text-[9px] font-semibold text-gray-700 dark:[&&]:!text-ds-sand-300">{{ __("{0} groups", [tableNotesInfo(table).count]) }}</span>
				</template>
				<span v-else-if="looksLike(table) === 'Paid' && !isEditMode" class="text-[10px] font-semibold text-blue-600 mt-0.5 flex items-center gap-0.5">
					<svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M5 13l4 4L19 7"/></svg>
					{{ __('Paid') }}
				</span>
				<span v-else-if="table.status === 'Cleaning' && !isEditMode" class="text-[10px] font-semibold text-emerald-600 dark:text-ds-sand-300 mt-0.5">
					{{ __('Cleaning') }}
				</span>
				<!-- //// Neoffice — the word of the state, except on a table whose order is still on this device: the floor does not know it (24.12.2026) -->
				<span v-else-if="isEditMode || !tablesToSend.has(table.name)" class="text-[10px] font-medium mt-0.5" :class="{
					'text-green-600 dark:text-ds-success': table.status === 'Empty',
					'text-red-600 dark:text-ds-danger': table.status === 'Occupied',
					'text-yellow-600 dark:text-ds-warning': table.status === 'Reserved',
					'text-blue-600': table.status === 'Paid',
					'text-emerald-600 dark:text-ds-sand-300': table.status === 'Cleaning',
				}">{{ table.direct_service ? __("Direct service") : __(table.status) }}</span>
				<!-- //// Neoffice — its order was validated without the network and is still on this device (24.12.2026) -->
				<span v-if="tablesToSend.has(table.name) && !isEditMode" data-test="table-to-send" class="relative z-10 mt-0.5 rounded-full bg-red-100 px-1.5 py-0.5 text-[9px] font-bold text-red-800 dark:bg-ds-danger/20 dark:text-ds-danger-soft">{{ __("To send") }}</span>
				<!-- //// Neoffice — the table went to Cleaning by itself (bill paid with nothing to serve, or last dish delivered) and has waited for the restaurant's minutes: the guests may be at their digestif or gone (the product owner, 08.11.2026) -->
				<span v-if="table.guests_left_ask && !isEditMode" data-test="table-guests-left" class="relative z-10 mt-0.5 bg-amber-100 text-amber-900 dark:bg-ds-warning/20 dark:text-ds-warning text-[9px] font-bold rounded-full px-1.5 py-0.5" :title="__('Waiting to be cleaned for {0} min', [table.cleaning_minutes])">{{ __("Guests left?") }}</span>

				<!-- Resize handles (edit mode only) -->
				<template v-if="isEditMode">
					<div
						v-for="handle in ['nw', 'ne', 'sw', 'se']"
						:key="handle"
						class="absolute bg-blue-500 border border-white rounded-sm z-10"
						:style="handleStyle(handle)"
						:class="{
							'cursor-nw-resize': handle === 'nw',
							'cursor-ne-resize': handle === 'ne',
							'cursor-sw-resize': handle === 'sw',
							'cursor-se-resize': handle === 'se',
						}"
						@pointerdown.stop="onResizePointerDown($event, table, handle)"
					/>
				</template>
			</div>

			<!-- Stations on floor plan -->
			<!-- //// Neoffice — a station drawn on the plan is a landmark on a phone, not a door to the kitchen's screen (product owner, 06.11.2026: no kitchen or runner access on the waiter's phone) -->
			<div
				v-for="station in filteredStations"
				:key="'station-' + station.name"
				class="absolute flex flex-col items-center justify-center select-none transition-shadow duration-150 rounded-lg"
				:class="[tablesAboveWalls ? 'pointer-events-auto' : '', isEditMode ? 'cursor-grab active:cursor-grabbing border-2 border-dashed' : isPhone ? 'border-2' : 'cursor-pointer hover:shadow-lg border-2']"
				:style="{
					left: (station.pos_x || 0) + 'px',
					top: (station.pos_y || 0) + 'px',
					width: (station.width || 120) + 'px',
					height: (station.height || 60) + 'px',
					backgroundColor: (station.color || '#6B7280') + '20',
					borderColor: station.color || '#6B7280',
					'--station-color': station.color,
					'--station-on-dark': onDark(station.color || '#6B7280'),
				}"
				@pointerdown="isEditMode && !$event.target.closest('.edit-btn') ? (wallsRef?.clearSelection?.(), handleDragStart($event, station)) : null"
				@click="!isEditMode && !isPhone ? openStationKDS(station) : null"
			>
				<!-- Station icon -->
				<!-- //// Neoffice — dark mode (smoke-test fix): the station's name and icon are written in its own colour, which a dark canvas does not read (a blue station 2.1:1). The colour moves from the inline style to a variable the box carries, so that in dark it can be the same colour lightened (`onDark`, as on the runner's plan); in light it is the very colour it was. -->
				<svg v-if="station.station_type === 'Kitchen'" class="w-5 h-5 mb-0.5 text-[color:var(--station-color)] dark:text-[color:var(--station-on-dark)]" fill="currentColor" viewBox="0 0 24 24">
					<path d="M11 9H9V2H7v7H5V2H3v7c0 2.12 1.66 3.84 3.75 3.97V22h2.5v-9.03C11.34 12.84 13 11.12 13 9V2h-2v7zm5-3v8h2.5v8H21V2c-2.76 0-5 2.24-5 4z"/>
				</svg>
				<svg v-else class="w-5 h-5 mb-0.5 text-[color:var(--station-color)] dark:text-[color:var(--station-on-dark)]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
					<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/>
				</svg>
				<span class="text-xs font-bold text-[color:var(--station-color)] dark:text-[color:var(--station-on-dark)]">{{ station.station_name }}</span>

				<!-- Edit button (edit mode only) -->
				<button
					v-if="isEditMode"
					type="button"
					@pointerdown.stop
					@click.stop="openEditStationDialog(station)"
					:style="{ transform: `scale(${toolsScale(station, 1)})` }"
					class="edit-btn origin-top-left absolute top-1 left-1 w-5 h-5 flex items-center justify-center rounded bg-white/80 hover:bg-orange-100 border border-gray-300 z-[5] cursor-pointer"
					:title="__('Edit station')"
				>
					<svg class="w-3 h-3 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
					</svg>
				</button>

				<!-- Live activity badges (view mode) -->
				<div v-if="!isEditMode && (getStationPreparingCount(station.name) > 0 || getStationReadyCount(station.name) > 0)"
					class="flex gap-0.5 mt-0.5">
					<span v-if="getStationPreparingCount(station.name) > 0"
						class="text-[8px] font-bold px-1 py-0.5 rounded bg-blue-500/20 text-blue-700 dark:text-blue-300">
						{{ getStationPreparingCount(station.name) }}p
					</span>
					<span v-if="getStationReadyCount(station.name) > 0"
						class="text-[8px] font-bold px-1 py-0.5 rounded bg-green-500/25 text-green-700 dark:text-green-300 animate-pulse">
						{{ getStationReadyCount(station.name) }}✓
					</span>
				</div>

				<!-- Resize handles (edit mode) -->
				<template v-if="isEditMode">
					<div
						v-for="handle in ['nw', 'ne', 'sw', 'se']"
						:key="handle"
						class="absolute border border-white rounded-sm z-10"
						:style="{ ...handleStyle(handle), backgroundColor: station.color || '#6B7280' }"
						:class="{
							'cursor-nw-resize': handle === 'nw',
							'cursor-ne-resize': handle === 'ne',
							'cursor-sw-resize': handle === 'sw',
							'cursor-se-resize': handle === 'se',
						}"
						@pointerdown.stop="onResizePointerDown($event, station, handle)"
					/>
				</template>
			</div>

			</div><!-- /Zoomable container -->

			<!-- Delivery arrows toggle -->
			<button
				v-if="!isEditMode"
				@click="toggleDeliveryArrows"
				class="absolute bottom-3 left-3 w-8 h-8 flex items-center justify-center rounded-lg shadow-sm transition-colors z-20"
				:class="showDeliveryArrows
					? 'bg-green-500 text-white hover:bg-green-600 dark:bg-ds-success dark:text-ds-ink dark:hover:bg-ds-success'
					: 'bg-white/90 border border-gray-200 text-gray-500 hover:bg-gray-50'"
				:title="showDeliveryArrows ? __('Hide delivery arrows') : __('Show delivery arrows')"
			>
				<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
					<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 7l5 5m0 0l-5 5m5-5H6" />
				</svg>
			</button>

			<!-- Add buttons (edit mode) -->
			<div v-if="isEditMode" class="absolute bottom-4 left-4 flex gap-2 z-20" data-gesture-ignore>
				<button
					@click="showAddStationDialog = true"
					class="flex items-center gap-2 px-4 py-2 bg-orange-500 text-white rounded-lg shadow-lg hover:bg-orange-600 transition-colors"
				>
					<svg class="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
						<path d="M11 9H9V2H7v7H5V2H3v7c0 2.12 1.66 3.84 3.75 3.97V22h2.5v-9.03C11.34 12.84 13 11.12 13 9V2h-2v7zm5-3v8h2.5v8H21V2c-2.76 0-5 2.24-5 4z"/>
					</svg>
					{{ __("Add Station") }}
				</button>
				<button
					@click="showAddTableDialog = true"
					class="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg shadow-lg hover:bg-blue-700 transition-colors"
				>
					<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4" />
					</svg>
					{{ __("Add Table") }}
				</button>
			</div>
		</div>

		<!-- « Open a tablet » of the « ⋯ » menu: pairs a tablet as the kitchen's or the runner's screen, by a QR code -->
		<OpenTabletDialog
			v-if="canSetUpTheRestaurant && tabletDialogOpen"
			v-model="tabletDialogOpen"
			:restaurant="restaurantStore.tillRestaurant"
		/>

		<!-- //// Neoffice — « Open a smartphone » of the « ⋯ » menu (kitchen test, 01.11): gives the till's address as a QR code and a link, so that a waiter's phone opens it without typing it -->
		<OpenPhoneDialog v-if="canSetUpTheRestaurant && phoneDialogOpen" v-model="phoneDialogOpen" />

		<!-- //// Neoffice — « Close the service » of the « ⋯ » menu (the product owner, 08.11.2026): the restaurant's closing, not a till's shift -->
		<CloseServiceDialog v-if="canManageFloor && closeServiceOpen" v-model="closeServiceOpen" />

		<!-- A phone's plan ends with the mockup's line: what a tap does, and a long press (task 26) -->
		<p
			v-if="isPhone && shownView === 'plan' && !isEditMode"
			data-test="plan-hint"
			class="px-4 pt-2.5 pb-[max(14px,env(safe-area-inset-bottom))] text-center text-[13px] text-[#6F665A] bg-[#FAF3EA] dark:text-ds-sand-300 dark:bg-[#181b21] flex-shrink-0"
		>
			{{ qrEnabled ? __("Tap a table to open its order · long press: its QR code") : __("Tap a table to open its order") }}
		</p>

		<!-- The list of the tables (NeoResto lot 1, task 26): what the plan shows, sorted by what needs the waiter first.
		     It reads the plan's data (the floor, the pass's orders) and its events, and opens a table as the plan does -->
		<TablesList
			v-if="shownView === 'list'"
			:model="tablesModel"
			:qr-enabled="qrEnabled"
			:currency="listCurrency"
			:phone="isPhone"
			:takeaway-enabled="Boolean(restaurantStore.takeawayEnabled)"
			:search="listSearch"
			@update:search="(text) => (listSearch = text)"
			@open-table="selectTable"
			@show-qr="showTableQR"
			@start-takeaway="startNewTakeaway"
			@select-room="(room) => (listRoom = room)"
		/>

		<!-- Add Table Dialog -->
		<Dialog v-model="showAddTableDialog" :options="{ title: __('Add Table'), size: 'sm' }">
			<template #body-content>
				<div class="space-y-4 p-4">
					<div>
						<label class="block text-sm font-medium text-gray-700 mb-1">{{ __("Table Name") }}</label>
						<input v-model="newTable.table_name" type="text" class="w-full px-3 py-2 border rounded-lg text-sm" :placeholder="__('e.g. Table 5')" />
					</div>
					<div>
						<label class="block text-sm font-medium text-gray-700 mb-1">{{ __("Capacity") }}</label>
						<input v-model.number="newTable.capacity" type="number" min="1" class="w-full px-3 py-2 border rounded-lg text-sm" />
					</div>
					<div>
						<label class="block text-sm font-medium text-gray-700 mb-1">{{ __("Shape") }}</label>
						<div class="flex gap-2">
							<button
								@click="newTable.shape = 'Square'"
								class="flex-1 py-2 text-sm font-medium rounded-lg border-2 transition-colors"
								:class="newTable.shape === 'Square' ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-600'"
							>{{ __("Square") }}</button>
							<button
								@click="newTable.shape = 'Round'"
								class="flex-1 py-2 text-sm font-medium rounded-lg border-2 transition-colors"
								:class="newTable.shape === 'Round' ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-600'"
							>{{ __("Round") }}</button>
						</div>
					</div>
					<!-- //// Neoffice — where the seats stand around a rectangular table: by its proportions, or the manager's choice for this table (asked on 20.12.2026: « choisir dans quel sens on le veut ») -->
					<div v-if="newTable.shape !== 'Round'" data-test="new-table-seat-layout">
						<label class="block text-sm font-medium text-gray-700 mb-1">{{ __("Where the seats stand") }}</label>
						<div class="grid grid-cols-2 gap-2">
							<button
								v-for="choice in SEAT_LAYOUTS"
								:key="choice"
								type="button"
								:data-seat-layout="choice"
								@click="newTable.seat_layout = choice"
								class="py-2 text-sm font-medium rounded-lg border-2 transition-colors"
								:class="newTable.seat_layout === choice ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-600'"
							>{{ seatLayoutLabel(choice) }}</button>
						</div>
						<p class="text-xs text-gray-500 mt-1">{{ __("Automatic follows the shape of the table: facing each other along its long sides.") }}</p>
					</div>
				</div>
			</template>
			<template #actions>
				<div class="flex gap-2 w-full">
					<Button class="flex-1" variant="subtle" @click="showAddTableDialog = false">{{ __("Cancel") }}</Button>
					<Button class="flex-1" variant="solid" @click="handleAddTable" :disabled="!newTable.table_name">{{ __("Add") }}</Button>
				</div>
			</template>
		</Dialog>

		<!-- Edit Table Dialog -->
		<Dialog v-model="showEditTableDialog" :options="{ title: __('Edit Table'), size: 'sm' }">
			<template #body-content>
				<div class="space-y-4 p-4">
					<div>
						<label class="block text-sm font-medium text-gray-700 mb-1">{{ __("Table Name") }}</label>
						<input v-model="editTable.table_name" type="text" class="w-full px-3 py-2 border rounded-lg text-sm" />
					</div>
					<div>
						<label class="block text-sm font-medium text-gray-700 mb-1">{{ __("Capacity") }}</label>
						<input v-model.number="editTable.capacity" type="number" min="1" class="w-full px-3 py-2 border rounded-lg text-sm" />
					</div>
					<div>
						<label class="block text-sm font-medium text-gray-700 mb-1">{{ __("Shape") }}</label>
						<div class="flex gap-2">
							<button
								@click="editTable.shape = 'Square'"
								class="flex-1 py-2 text-sm font-medium rounded-lg border-2 transition-colors"
								:class="editTable.shape === 'Square' ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-600'"
							>{{ __("Square") }}</button>
							<button
								@click="editTable.shape = 'Round'"
								class="flex-1 py-2 text-sm font-medium rounded-lg border-2 transition-colors"
								:class="editTable.shape === 'Round' ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-600'"
							>{{ __("Round") }}</button>
						</div>
					</div>
					<!-- //// Neoffice — where the seats stand around a rectangular table: by its proportions, or the manager's choice for this table (asked on 20.12.2026: « choisir dans quel sens on le veut ») -->
					<div v-if="editTable.shape !== 'Round'" data-test="edit-table-seat-layout">
						<label class="block text-sm font-medium text-gray-700 mb-1">{{ __("Where the seats stand") }}</label>
						<div class="grid grid-cols-2 gap-2">
							<button
								v-for="choice in SEAT_LAYOUTS"
								:key="choice"
								type="button"
								:data-seat-layout="choice"
								@click="editTable.seat_layout = choice"
								class="py-2 text-sm font-medium rounded-lg border-2 transition-colors"
								:class="editTable.seat_layout === choice ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-600'"
							>{{ seatLayoutLabel(choice) }}</button>
						</div>
						<p class="text-xs text-gray-500 mt-1">{{ __("Automatic follows the shape of the table: facing each other along its long sides.") }}</p>
					</div>
					<!-- //// Neoffice — a table of direct service: a bar, a counter, a window where the ticket is typed and paid in one go (the product owner, 08.11.2026) -->
					<div>
						<label class="flex items-center gap-2 cursor-pointer">
							<input v-model="editTable.direct_service" type="checkbox" data-test="edit-table-direct" class="rounded border-gray-300" />
							<span class="text-sm font-medium text-gray-700">{{ __("Direct service") }}</span>
						</label>
						<p class="text-xs text-gray-500 mt-1">{{ __("A bar or a counter: the ticket is typed and paid in one go, and the till comes back to this table for the next one.") }}</p>
					</div>
				</div>
				<!-- Delete -->
				<div class="pt-3 border-t">
					<button @click="openDeleteTableDialog(editTable)" class="text-sm text-red-600 hover:text-red-800 font-medium">
						{{ __("Delete this table") }}
					</button>
				</div>
			</template>
			<template #actions>
				<div class="flex gap-2 w-full">
					<Button class="flex-1" variant="subtle" @click="showEditTableDialog = false">{{ __("Cancel") }}</Button>
					<Button class="flex-1" variant="solid" @click="handleEditTable">{{ __("Save") }}</Button>
				</div>
			</template>
		</Dialog>

		<!-- Add Area Dialog -->
		<Dialog v-model="showAddAreaDialog" :options="{ title: __('Add Area'), size: 'sm' }">
			<template #body-content>
				<div class="space-y-4 p-4">
					<div>
						<label class="block text-sm font-medium text-gray-700 mb-1">{{ __("Area Name") }}</label>
						<input v-model="newAreaName" type="text" class="w-full px-3 py-2 border rounded-lg text-sm" :placeholder="__('e.g. Main Hall')" />
					</div>
				</div>
			</template>
			<template #actions>
				<div class="flex gap-2 w-full">
					<Button class="flex-1" variant="subtle" @click="showAddAreaDialog = false">{{ __("Cancel") }}</Button>
					<Button class="flex-1" variant="solid" @click="handleAddArea" :disabled="!newAreaName.trim()">{{ __("Add") }}</Button>
				</div>
			</template>
		</Dialog>

		<!-- Rename Area Dialog -->
		<Dialog v-model="showRenameAreaDialog" :options="{ title: __('Rename Area'), size: 'sm' }">
			<template #body-content>
				<div class="space-y-4 p-4">
					<div>
						<label class="block text-sm font-medium text-gray-700 mb-1">{{ __("Area Name") }}</label>
						<input v-model="editAreaName" type="text" class="w-full px-3 py-2 border rounded-lg text-sm" />
					</div>
					<!-- //// Neoffice — the room's short code, the chip a kitchen ticket opens with (task 38b, ruling 126): left empty, it follows the name -->
					<div>
						<label class="block text-sm font-medium text-gray-700 mb-1">{{ __("Short Code") }}</label>
						<input v-model="editAreaCode" type="text" maxlength="6" data-test="area-short-code" class="w-full px-3 py-2 border rounded-lg text-sm uppercase" :placeholder="derivedAreaCode" />
						<p class="mt-1 text-xs text-gray-500">{{ __("At most 6 characters, shown on the kitchen tickets before the table. Left empty, it follows the name.") }}</p>
					</div>
				</div>
			</template>
			<template #actions>
				<div class="flex gap-2 w-full">
					<Button class="flex-1" variant="subtle" @click="showRenameAreaDialog = false">{{ __("Cancel") }}</Button>
					<Button class="flex-1" variant="solid" @click="handleRenameArea" :disabled="!editAreaName.trim()">{{ __("Save") }}</Button>
				</div>
			</template>
		</Dialog>

		<!-- Delete Area Dialog -->
		<Dialog v-model="showDeleteAreaDialog" :options="{ title: __('Delete Area'), size: 'sm' }">
			<template #body-content>
				<div class="space-y-4 p-4">
					<!-- //// Neoffice — the window names what leaves with the room (asked on 23.12.2026): the bin of a room that had tables only answered « failed » -->
					<p class="text-gray-700">{{ deleteAreaQuestion }}</p>
					<p v-if="tablesToDelete.length" class="text-sm text-gray-500">{{ __("Tickets and invoices already made do not change.") }}</p>
				</div>
			</template>
			<template #actions>
				<div class="flex gap-2 w-full">
					<Button class="flex-1" variant="subtle" @click="showDeleteAreaDialog = false">{{ __("Cancel") }}</Button>
					<Button class="flex-1" variant="solid" theme="red" @click="handleDeleteArea">{{ __("Delete") }}</Button>
				</div>
			</template>
		</Dialog>

		<!-- //// Neoffice — the window that asks before a table leaves the plan, in place of the browser's own question (asked on 23.12.2026) -->
		<Dialog v-model="showDeleteTableDialog" :options="{ title: __('Delete Table'), size: 'sm' }">
			<template #body-content>
				<div class="space-y-4 p-4">
					<p class="text-gray-700">{{ __("Delete table {0}?", [tableToDelete?.table_name]) }}</p>
					<p class="text-sm text-gray-500">{{ __("Tickets and invoices already made do not change.") }}</p>
				</div>
			</template>
			<template #actions>
				<div class="flex gap-2 w-full">
					<Button class="flex-1" variant="subtle" @click="showDeleteTableDialog = false">{{ __("Cancel") }}</Button>
					<Button class="flex-1" variant="solid" theme="red" @click="handleDeleteTable">{{ __("Delete") }}</Button>
				</div>
			</template>
		</Dialog>

		<!-- Add Station Dialog -->
		<Dialog v-model="showAddStationDialog" :options="{ title: __('Add Station'), size: 'sm' }">
			<template #body-content>
				<div class="space-y-4 p-4">
					<div>
						<label class="block text-sm font-medium text-gray-700 mb-1">{{ __("Station Name") }}</label>
						<input v-model="newStation.station_name" type="text" class="w-full px-3 py-2 border rounded-lg text-sm" :placeholder="__('e.g. Kitchen, Bar')" />
					</div>
					<div>
						<label class="block text-sm font-medium text-gray-700 mb-1">{{ __("Type") }}</label>
						<div class="flex gap-2">
							<button v-for="t in ['Kitchen', 'Bar', 'Other']" :key="t"
								@click="newStation.station_type = t"
								class="flex-1 py-2 text-sm font-medium rounded-lg border-2 transition-colors"
								:class="newStation.station_type === t ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-gray-200 text-gray-600'"
							>{{ __(t) }}</button>
						</div>
					</div>
					<div>
						<label class="block text-sm font-medium text-gray-700 mb-1">{{ __("Color") }}</label>
						<input v-model="newStation.color" type="color" class="w-full h-10 rounded-lg border cursor-pointer" />
					</div>
				</div>
			</template>
			<template #actions>
				<div class="flex gap-2 w-full">
					<Button class="flex-1" variant="subtle" @click="showAddStationDialog = false">{{ __("Cancel") }}</Button>
					<Button class="flex-1" variant="solid" @click="handleAddStation" :disabled="!newStation.station_name">{{ __("Add") }}</Button>
				</div>
			</template>
		</Dialog>

		<!-- Edit Station Dialog -->
		<ServiceFlowEditor v-if="showFlowEditor" v-model="showFlowEditor" />
		<Dialog v-model="showEditStationDialog" :options="{ title: __('Edit Station'), size: 'xl' }">
			<template #body-content>
				<div class="space-y-5 p-4 max-h-[70vh] overflow-y-auto">
					<!-- The details did not load: the form would show, and save, what was never read -->
					<p v-if="!stationLoaded" class="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
						{{ __("Failed to load station details") }}
					</p>
					<!-- Basic Settings -->
					<div v-if="stationLoaded" class="grid grid-cols-2 gap-4">
						<div>
							<label class="block text-sm font-medium text-gray-700 mb-1">{{ __("Station Name") }}</label>
							<input v-model="editStation.station_name" type="text" class="w-full px-3 py-2 border rounded-lg text-sm" />
						</div>
						<div>
							<label class="block text-sm font-medium text-gray-700 mb-1">{{ __("Type") }}</label>
							<div class="flex gap-2">
								<button v-for="t in ['Kitchen', 'Bar', 'Other']" :key="t"
									@click="editStation.station_type = t"
									class="flex-1 py-2 text-sm font-medium rounded-lg border-2 transition-colors"
									:class="editStation.station_type === t ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-gray-200 text-gray-600'"
								>{{ __(t) }}</button>
							</div>
						</div>
						<div>
							<label class="block text-sm font-medium text-gray-700 mb-1">{{ __("Color") }}</label>
							<input v-model="editStation.color" type="color" class="w-full h-10 rounded-lg border cursor-pointer" />
						</div>
						<!-- //// Neoffice — the steps and the runner of a station are the flow, set in one place only: « Stations and flows » (21.12.2026) -->
						<div class="flex items-end">
							<button type="button" data-test="station-open-flow" @click="openFlowFromStation"
								class="w-full px-3 py-2 border-2 border-gray-200 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50">
								{{ __("Stations and flows") }}
							</button>
						</div>
					</div>

					<!-- Toggles -->
					<div v-if="stationLoaded" class="flex items-center gap-6 py-2">
						<label class="flex items-center gap-2 cursor-pointer">
							<input type="checkbox" v-model="editStation.is_active" :true-value="1" :false-value="0"
								class="w-4 h-4 rounded border-gray-300 text-orange-500 focus:ring-orange-500" />
							<span class="text-sm font-medium text-gray-700">{{ __("Active") }}</span>
						</label>
					</div>

					<!-- Items Section -->
					<div v-if="stationLoaded" class="border-t pt-4">
						<label class="block text-sm font-semibold text-gray-800 mb-2">{{ __("Items") }}</label>
						<div class="relative mb-2">
							<input
								v-model="itemSearchInput"
								@input="searchItems"
								type="text"
								class="w-full px-3 py-2 border rounded-lg text-sm"
								:placeholder="__('Search items...')"
							/>
							<!-- Search results dropdown -->
							<div v-if="itemSearchResults.length > 0" class="absolute z-20 w-full mt-1 bg-white border rounded-lg shadow-lg max-h-40 overflow-y-auto">
								<button
									v-for="result in itemSearchResults"
									:key="result.name"
									@click="addItem(result)"
									class="w-full px-3 py-2 text-left text-sm hover:bg-gray-50 flex justify-between"
								>
									<span>{{ result.item_name || result.name }}</span>
									<span class="text-xs text-gray-400">{{ result.item_group }}</span>
								</button>
							</div>
						</div>
						<!-- Items table -->
						<div v-if="editStation.items.length > 0" class="border rounded-lg overflow-hidden">
							<table class="w-full text-sm">
								<thead class="bg-gray-50">
									<tr>
										<th class="px-3 py-2 text-left font-medium text-gray-600">{{ __("Item") }}</th>
										<th class="px-3 py-2 text-center font-medium text-gray-600 w-24">{{ __("Prep (min)") }}</th>
										<th class="px-3 py-2 text-center font-medium text-gray-600 w-28">{{ __("Priority") }}</th>
										<th class="w-10"></th>
									</tr>
								</thead>
								<tbody>
									<tr v-for="(item, idx) in editStation.items" :key="idx" class="border-t">
										<td class="px-3 py-2 text-gray-800">{{ item.item_name || item.item }}</td>
										<td class="px-3 py-1 text-center">
											<input v-model.number="item.prep_time" type="number" min="0"
												class="w-16 px-2 py-1 border rounded text-sm text-center" />
										</td>
										<td class="px-3 py-1 text-center">
											<select v-model="item.priority" class="px-2 py-1 border rounded text-sm">
												<option value="Normal">Normal</option>
												<option value="Urgent">Urgent</option>
											</select>
										</td>
										<td class="px-1 py-1 text-center">
											<button @click="removeItem(idx)" class="text-red-400 hover:text-red-600 p-1">
												<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
													<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
												</svg>
											</button>
										</td>
									</tr>
								</tbody>
							</table>
						</div>
						<p v-else class="text-xs text-gray-400 italic">{{ __("No items assigned") }}</p>
					</div>

					<!-- Item Groups Section -->
					<div v-if="stationLoaded" class="border-t pt-4">
						<label class="block text-sm font-semibold text-gray-800 mb-2">{{ __("Item Groups") }}</label>
						<p class="text-xs text-gray-500 mb-2">{{ __("All items in these groups will be routed to this station (unless individually assigned to another).") }}</p>
						<div class="relative mb-2">
							<input
								v-model="groupSearchInput"
								@input="searchItemGroups"
								type="text"
								class="w-full px-3 py-2 border rounded-lg text-sm"
								:placeholder="__('Search item groups...')"
							/>
							<!-- Search results dropdown -->
							<div v-if="groupSearchResults.length > 0" class="absolute z-20 w-full mt-1 bg-white border rounded-lg shadow-lg max-h-40 overflow-y-auto">
								<button
									v-for="result in groupSearchResults"
									:key="result.name"
									@click="addItemGroup(result)"
									class="w-full px-3 py-2 text-left text-sm hover:bg-gray-50"
								>
									{{ result.name }}
								</button>
							</div>
						</div>
						<!-- Item groups table -->
						<div v-if="editStation.item_groups.length > 0" class="border rounded-lg overflow-hidden">
							<table class="w-full text-sm">
								<thead class="bg-gray-50">
									<tr>
										<th class="px-3 py-2 text-left font-medium text-gray-600">{{ __("Item Group") }}</th>
										<th class="px-3 py-2 text-center font-medium text-gray-600 w-24">{{ __("Prep (min)") }}</th>
										<th class="px-3 py-2 text-center font-medium text-gray-600 w-28">{{ __("Priority") }}</th>
										<th class="w-10"></th>
									</tr>
								</thead>
								<tbody>
									<tr v-for="(group, idx) in editStation.item_groups" :key="idx" class="border-t">
										<td class="px-3 py-2 text-gray-800">{{ group.item_group }}</td>
										<td class="px-3 py-1 text-center">
											<input v-model.number="group.prep_time" type="number" min="0"
												class="w-16 px-2 py-1 border rounded text-sm text-center" />
										</td>
										<td class="px-3 py-1 text-center">
											<select v-model="group.priority" class="px-2 py-1 border rounded text-sm">
												<option value="Normal">Normal</option>
												<option value="Urgent">Urgent</option>
											</select>
										</td>
										<td class="px-1 py-1 text-center">
											<button @click="removeItemGroup(idx)" class="text-red-400 hover:text-red-600 p-1">
												<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
													<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
												</svg>
											</button>
										</td>
									</tr>
								</tbody>
							</table>
						</div>
						<p v-else class="text-xs text-gray-400 italic">{{ __("No item groups assigned") }}</p>
					</div>

					<!-- Delete -->
					<div class="pt-2 border-t">
						<button @click="handleDeleteStation" class="text-sm text-red-600 hover:text-red-800 font-medium">
							{{ __("Delete this station") }}
						</button>
					</div>
				</div>
			</template>
			<template #actions>
				<div class="flex gap-2 w-full">
					<Button class="flex-1" variant="subtle" @click="showEditStationDialog = false">{{ __("Cancel") }}</Button>
					<Button class="flex-1" variant="solid" @click="handleSaveStation" :disabled="!stationLoaded || !editStation.station_name">{{ __("Save") }}</Button>
				</div>
			</template>
		</Dialog>
	</div>
</template>

<script setup>
import { ref, computed, nextTick, onMounted, onUnmounted, onUpdated, watch } from "vue"
import { useRestaurantStore } from "@/stores/restaurant"
import { usePOSCartStore } from "@/stores/posCart"
import { usePOSDraftsStore } from "@/stores/posDrafts"
import { usePOSShiftStore } from "@/stores/posShift"
import { useDraggable } from "@/composables/useDraggable"
import { useCanvasGestures } from "@/composables/useCanvasGestures"
import { useToast } from "@/composables/useToast"
import { call } from "@/utils/apiWrapper"
import { SEAT_LAYOUTS, seatsOf } from "@/utils/tableSeats" //// Neoffice — where the seats stand around a table (asked on 20.12.2026)
import { stacksItsWords } from "@/utils/floorTableWords" //// Neoffice — the words of a tile follow the shape of the table (asked on 20.12.2026)
import { roomCode } from "@/utils/kitchenRoomCode"
//// Neoffice — a station's colour lightened for a dark canvas (smoke-test fix; task 46's helper, as the runner's plan uses it)
import { onDark } from "@/utils/stationColors"
import { initSocket } from "@/socket"
import { followLiveReading } from "@/utils/followLiveReading" //// Neoffice — the floor reads again when the phone wakes or its connection comes back (asked on 20.12.2026)
//// Neoffice — opening a table (and the Paid/Cleaning rule that goes with it) is one function now, shared with the notices of a guest's order (composables/useOpenTable.js; Daniel, 01.11). It carried « Offert » (NeoResto lot 1, task 24): what an offered row of a table's draft keeps when the table is opened.
import { useOpenTable } from "@/composables/useOpenTable"
//// Neoffice — the tables whose order was validated without the network and has not left this device (24.12.2026)
import { useOrdersToSend } from "@/composables/useOrdersToSend"
//// Neoffice — how many groups (.1, .2) a table seats, from its order summary (NeoResto lot 1, notes)
import { tableNotesInfo } from "@/utils/tableNotes"
//// Neoffice — and the table paid while dishes are still to serve is told apart from one to clean (08.11.2026)
import { tableIsPaidAtService, tableIsPaidHere, tableNeedsCleaning } from "@/utils/tableStatus"
import { Button, Dialog } from "frappe-ui"
//// Neoffice — « Close the service » of the « ⋯ » menu: the restaurant's closing, with its question « is the room empty? » (the product owner, 08.11.2026)
import CloseServiceDialog from "@/components/pos/CloseServiceDialog.vue"
import FloorPlanWalls from "@/components/pos/FloorPlanWalls.vue"
import OpenTabletDialog from "@/components/restaurant/OpenTabletDialog.vue"
import OpenPhoneDialog from "@/components/restaurant/OpenPhoneDialog.vue"
import TablesList from "@/components/restaurant/TablesList.vue"
import ServiceFlowEditor from "@/components/restaurant/ServiceFlowEditor.vue"
import { openScreen } from "@/utils/openScreen"
//// Neoffice — the screen of a station as a panel over the till (Daniel, 17.12.2026): the page hosts the panel (it opens from its strip too), the plan only asks for it
import { blinksWhenSomethingWaits, screenOpensHere } from "@/utils/stationScreen"
import TablesPhoneTop from "@/components/restaurant/TablesPhoneTop.vue"
import TablesViewSwitch from "@/components/restaurant/TablesViewSwitch.vue"
import { useTablesView } from "@/composables/useTablesView"
import { openAnotherCardMenuItem } from "@/composables/useCardPicker"
import { isFinger, useTablePress } from "@/composables/useTablePress"
import {
	ALL_ROOMS,
	kitchenUnseen,
	reservationDays,
	siteClock,
	tablesOfTheService,
} from "@/utils/tablesOfTheService"

//// Neoffice — what the options of a line loaded from the table's draft add to its price moved with the opening of a table (composables/useOpenTable.js).

const props = defineProps({
	//// Neoffice — the management page shows « Edit the floor plan » as a button of the line, and takes it out of the « ⋯ » menu
	editButton: { type: Boolean, default: false },
	// The till user's name, as the till's header shows it: a phone's top says the first name (task 26)
	userName: { type: String, default: "" },
	// The site's time zone (System Settings, the bootstrap's `system_timezone`): the server writes its times on that clock,
	// and the list reads its own clock there, whatever zone the device is set to (task 26, fix round 1)
	siteTimezone: { type: String, default: "" },
	//// Neoffice — the tickets waiting at each station, by its document name (stores/stationWatch): the chip of a station that opens on the till blinks while one waits (Daniel, 17.12.2026)
	stationWaiting: { type: Object, default: () => ({}) },
})

const emit = defineEmits([
	"table-selected",
	"load-table-draft",
	"load-server-draft",
	"start-takeaway",
	"cleaning-table-clicked",
	// A table's QR code is asked for (its card in the list, a long press on the plan): the page shows it through the
	// one entry of the order view (task 26)
	"show-table-qr",
	//// Neoffice — a chip asks for the station's screen over the till (the page opens it)
	"open-station",
])

const restaurantStore = useRestaurantStore()
const cartStore = usePOSCartStore()
const draftsStore = usePOSDraftsStore()
const shiftStore = usePOSShiftStore()
const { openTable } = useOpenTable()
const { tables: tablesToSend, paid: ordersPaidHere } = useOrdersToSend()
// Somebody sits at it, though the floor does not know: a free tile would be offered to the next guests
//// Neoffice — and the ones whose bill was paid on this device without the network
const tablesPaidHere = computed(() => new Set((restaurantStore.tables || []).filter((table) => tableIsPaidHere(table, ordersPaidHere.value)).map((table) => table.name)))
function looksLike(table) {
	if (tablesToSend.value.has(table.name)) return "Occupied"
	return tablesPaidHere.value.has(table.name) ? "Paid" : table.status
}
let floorSocket = null
//// Neoffice — one handler per signal, so that leaving the floor lets go of ITS listeners only: `off("kds_update")` with no handler removed the listeners of every screen of the page
//// (the strip that counts the tickets of a station listens to the same connection)
//// Neoffice — was: the whole restaurant (eight requests: the cards, the menus, the options and the settings with the tables) at each table that changed. What changes seldom says so itself
//// (`pos_card_updated`, `pos_restaurant_settings_updated`), and a table that changed is one reading, the tables' (asked on 26.12.2026)
const onTableUpdate = () => restaurantStore.fetchTables()
const onKdsUpdate = () => {
	loadRunnerOrders()
	loadKdsOrders()
	if (restaurantStore.takeawayEnabled) restaurantStore.fetchTakeawayOrders()
}
const onTakeawayUpdate = () => {
	if (restaurantStore.takeawayEnabled) restaurantStore.fetchTakeawayOrders()
}
//// Neoffice — what the floor reads again when a signal was lost: the tables, and what the list of tables reads beside them
function readTheFloorAgain() {
	restaurantStore.fetchTables()
	onKdsUpdate()
}
let stopFollowingTheFloor = null
//// Neoffice — the floor was left (see onMounted)
let left = false
const { showSuccess, showError, showInfo, handleError } = useToast()

const canvasRef = ref(null)
const isEditMode = ref(false)
const isDirty = ref(false)
// Laying out the floor (rooms, tables, stations, walls) is for whoever the server lets manage the floor (NeoResto lot
// 1, task 3): a cashier sees the plan and serves its tables, the Edit button is not his
const canManageFloor = computed(() => Boolean(restaurantStore.can?.manage_floor))
// Setting the status of a table is the service's, not the layout's: a cashier may (the server checks it again)
const canSetTableStatus = computed(() => Boolean(restaurantStore.can?.set_table_status))
// Pairing a tablet as the kitchen's or the runner's screen is for whoever may set the restaurant up (NeoResto lot 1,
// task 16; the server checks it again)
const canSetUpTheRestaurant = computed(() => Boolean(restaurantStore.can?.manage_settings))
const tabletDialogOpen = ref(false)
const phoneDialogOpen = ref(false)
//// Neoffice — closing the service is the floor's manager's, as the layout is: the server refuses anyone else, the menu does not offer it (the product owner, 08.11.2026)
const closeServiceOpen = ref(false)

// ─── The tables as the plan or as their list (NeoResto lot 1, task 26) ──────
// Product owner, 31.10.2026: « on the phone, show the list of the tables by default rather than the plan »,
// « on phones the table's QR code must be easy to reach ». A phone opens on the list, a tablet and a PC
// on the plan; the choice is kept on the device (useTablesView). The editor always shows the plan, without touching the
// choice. The list reads what the plan reads: the floor (the store's tables and rooms), the pass's orders (runnerOrders,
// below) and, for « Soon », the day's reservations; its own events are the plan's.
const { view, isPhone, setView } = useTablesView()
const shownView = computed(() => (isEditMode.value ? "plan" : view.value))
// The restaurant takes QR orders: a table's code is one tap from its card, and a long press away on the plan
const qrEnabled = computed(() => Boolean(restaurantStore.qrOrderingEnabled))
// The states whose table may have a QR code: a table in service or free (as the list's cards say, utils/tablesOfTheService)
const QR_STATES = ["Occupied", "Empty"]
const listRoom = ref(ALL_ROOMS)
//// Neoffice — what was typed to find a table by its name or the name of one of its groups (NeoResto lot 1, notes)
const listSearch = ref("")
const reservations = ref([])
const listCurrency = computed(() => shiftStore.profileCurrency || "CHF")
// The till's clock, for the minutes since a table was seated, « Soon » and the phone's top, read on the site's clock. It
// moves only what is on the screen: nothing is asked of the server at its tick, but for « Soon » when the days it needs
// change (the hour before and after midnight, the day itself)
const now = ref(new Date())
const CLOCK_TICK_MS = 30 * 1000
let clockTimer = null
const clock = computed(() => siteClock(props.siteTimezone, now.value))
const clockText = computed(() => {
	const pad = (n) => String(n).padStart(2, "0")
	return `${pad(Math.floor(clock.value.minutes / 60))}:${pad(clock.value.minutes % 60)}`
})

const tablesModel = computed(() =>
	tablesOfTheService({
		tables: restaurantStore.tables || [],
		areas: areas.value || [],
		runnerOrders: runnerOrders.value,
		reservations: reservations.value,
		now: now.value,
		timezone: props.siteTimezone,
		//// Neoffice — idem
		toSend: tablesToSend.value,
		paidHere: tablesPaidHere.value,
		room: listRoom.value,
		search: listSearch.value,
	}),
)

// The one way to a table's QR code from the floor: the page shows it through the order view's own entry
function showTableQR(table) {
	emit("show-table-qr", table)
}

// A finger on a table of the plan, in the service: a tap opens the table, a long press shows its QR code
const tablePress = useTablePress({
	onTap: (table) => selectTable(table),
	onLongPress: (table) => showTableQR(table),
	canLongPress: (table) => qrEnabled.value && QR_STATES.includes(table.status),
})

// « Soon »: the reservations of the till's restaurant, read as the reservations list reads them, and only while the list
// is shown: the site's today, with tomorrow in the hour before midnight and yesterday in the hour after it
// (reservationDays). A read that fails keeps the last list read (a blip of the network empties nothing); a user who may
// not read the reservations has never had one, and sees no « Soon »
async function loadReservations() {
	if (shownView.value !== "list") return
	try {
		const answers = await Promise.all(
			reservationDays(clock.value).map((date) =>
				call("pos_next.api.reservations.get_reservations", {
					date,
					status: JSON.stringify(["Pending", "Confirmed"]),
					...restaurantStore.ofTheRestaurant(),
				}),
			),
		)
		// A booking once, whichever day's read brought it
		const byName = new Map()
		for (const answer of answers) for (const booking of Array.isArray(answer) ? answer : []) byName.set(booking.name, booking)
		reservations.value = [...byName.values()]
	} catch {
		// The last list stays
	}
}
watch(shownView, (shown) => {
	if (shown === "list") loadReservations()
})
// The days « Soon » needs change at 23:00, at midnight and at 01:00 of the site's clock: read them again then
watch(
	() => reservationDays(clock.value).join(),
	() => loadReservations(),
)
const onReservationUpdate = () => loadReservations()

// ─── The line at the top ─────────────────────────────────────────────────────
// The look of the line is the one of RoomStationFilterLine, the runner's and the kitchen's (Ruling 44, then 48): chips
// 32 px high in text-sm, 8 px between chips, a line of 41 px (32 + 2 x 4 + its border). It is repeated here instead of
// shared: the rooms of the plan switch the plan, they are not a filter, so the component would have to be bent.
// floorPlanOneLine.spec.js mounts both and fails when the two drift apart. The one difference is the side padding, 12 px
// (the tabs and the pills had it before) where the shared line has 16: the plan gets 852 px at 1366, and three rooms, two
// stations and both pills take 833 px of it in French, 873 px with the wider padding, which would wrap.
const CHIP =
	"inline-flex items-center gap-1.5 h-8 px-3 text-sm font-medium rounded-lg transition-colors whitespace-nowrap touch-manipulation"
const GROUP = "flex flex-wrap items-center gap-x-2 gap-y-1"

// The glyphs of the app (24 px, 2 px stroke): « more-horizontal » as settings/SettingsSection.vue draws it, and the pencil
// of the Edit button that the menu replaces
const ICON_MORE =
	"M5 12h.01M12 12h.01M19 12h.01M6 12a1 1 0 11-2 0 1 1 0 012 0zm7 0a1 1 0 11-2 0 1 1 0 012 0zm7 0a1 1 0 11-2 0 1 1 0 012 0z"
const ICON_PENCIL =
	"M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
// The tick of Save and of a paid table
const ICON_CHECK = "M5 13l4 4L19 7"
// A tablet, for « Open a tablet »
const ICON_TABLET = "M12 18h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z"
// A phone, for « Open a smartphone »
const ICON_PHONE = "M12 18h.01M8 21h8a1 1 0 001-1V4a1 1 0 00-1-1H8a1 1 0 00-1 1v16a1 1 0 001 1z"
//// Neoffice — a moon, for « Close the service » (the day is over)
const ICON_MOON = "M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"

// ─── The « ⋯ » menu, at the very end of the line ─────────────────────────────
// Product owner, 30.10.2026: the Edit button was too easy to hit on the line, so it went to a quiet « ⋯ » that opens a
// menu. The menu is a list of items; each says who sees it (`visible`) and what it does (`run`). It is drawn from the items
// that are shown, and the « ⋯ » is shown when at least one is. A new action of the plan is one more entry of this list.
const menuOpen = ref(false)
const menuRoot = ref(null)
const menuItems = computed(() =>
	[
		{
			key: "edit-floor-plan",
			label: __("Edit the floor plan"),
			icon: ICON_PENCIL,
			// Laying out the floor is for whoever the server lets manage it (the server checks it again)
			//// Neoffice — on the management page the edit is a button of the line, so it leaves this menu (asked on 21.12.2026)
			visible: canManageFloor.value && !props.editButton,
			run: toggleEditMode,
		},
		{
			key: "free-cleaning-tables",
			label: __("Free the tables being cleaned"),
			icon: ICON_CHECK,
			// A cashier may set the status of a table without laying out the floor (the server checks it again). It frees
			// the room on the screen (Ruling 60): over the list there is none, so it is the plan's only (task 26)
			visible: canSetTableStatus.value && shownView.value === "plan",
			run: freeCleaningTables,
		},
		//// Neoffice — the restaurant's closing (the product owner, 08.11.2026: « quand on clôture le restaurant, toutes les tables sont fermées »): one question, then the orders left are settled
		{
			key: "close-the-service",
			label: __("Close the service"),
			icon: ICON_MOON,
			// The floor's manager closes it (the server checks it again): a waiter closes his own till, never the restaurant's
			visible: canManageFloor.value,
			run: () => {
				closeServiceOpen.value = true
			},
		},
		//// Neoffice — another card, the one the opening hours keep off the till (Daniel, 02.11: no such entry in this menu): built by the card picker, seen by every cashier where a card is hidden
		openAnotherCardMenuItem(),
		{
			key: "open-a-tablet",
			label: __("Open a tablet"),
			icon: ICON_TABLET,
			// Pairing a tablet is for whoever may set the restaurant up (the server checks it again)
			visible: canSetUpTheRestaurant.value,
			run: () => {
				tabletDialogOpen.value = true
			},
		},
		{
			key: "open-a-smartphone",
			label: __("Open the till on a device"),
			icon: ICON_PHONE,
			// The link to the till is given by whoever may set the restaurant up, as the tablets are
			visible: canSetUpTheRestaurant.value,
			run: () => {
				phoneDialogOpen.value = true
			},
		},
	].filter((item) => item.visible),
)

// « Free the tables being cleaned »: the tables of the room shown that are being cleaned go back to Empty, in one call, with
// no question first (the product owner dislikes extra clicks). The server frees them for the till's restaurant; a short
// toast says how many, and in which room: the one on the screen (Ruling 60), as it was when the item was tapped.
async function freeCleaningTables() {
	if (!selectedArea.value) return
	const room = getAreaName(selectedArea.value)
	try {
		const freed = await restaurantStore.freeCleaningTables(selectedArea.value)
		const told = [freed, room]
		if (!freed) showInfo(__("No table is being cleaned in {1}", told))
		else if (freed === 1) showSuccess(__("{0} table freed in {1}", told))
		else showSuccess(__("{0} tables freed in {1}", told))
	} catch (error) {
		handleError(error, __("Failed to update table status"))
	}
}

function toggleMenu() {
	if (menuOpen.value) closeMenu()
	else menuOpen.value = true
}

// The focus goes back to the « ⋯ » when the menu is closed from the keyboard
function closeMenu({ restoreFocus = false } = {}) {
	if (!menuOpen.value) return
	menuOpen.value = false
	if (restoreFocus) nextTick(() => menuRoot.value?.querySelector("button")?.focus())
}

// The menu closes before the action runs: an action that opens a dialog or the editor leaves nothing hanging over it
async function runMenuItem(item) {
	closeMenu()
	await item.run()
}

function onMenuPointerDown(event) {
	if (menuRoot.value?.contains(event.target)) return
	// A tap outside the menu only closes it: it is not a tap on what lies under it (a table would open, a tab would switch
	// the room), nor is the click that goes with it
	event.stopPropagation()
	event.preventDefault()
	closeMenu()
	swallowTheTap()
}

// The click of a tap that dismissed the menu is stopped on its way down as well. Cancelling the pointer does not cancel the
// click, which a browser makes of the tap all the same, once the pointer is up and right after it. So it is listened for until
// the pointer is up and the click, if there is one, has passed; a pointer that never comes up is let go of after a while
const SWALLOW_GRACE_MS = 100
const SWALLOW_LIMIT_MS = 2000
let letTheTapGo = null

function swallowTheTap() {
	letTheTapGo?.()
	const swallowClick = (event) => {
		event.stopPropagation()
		event.preventDefault()
	}
	let timer = null
	const end = () => {
		clearTimeout(timer)
		document.removeEventListener("click", swallowClick, true)
		document.removeEventListener("pointerup", pointerUp, true)
		document.removeEventListener("pointercancel", pointerUp, true)
		letTheTapGo = null
	}
	const pointerUp = () => {
		clearTimeout(timer)
		timer = setTimeout(end, SWALLOW_GRACE_MS)
	}
	document.addEventListener("click", swallowClick, true)
	document.addEventListener("pointerup", pointerUp, true)
	document.addEventListener("pointercancel", pointerUp, true)
	timer = setTimeout(end, SWALLOW_LIMIT_MS)
	letTheTapGo = end
}

function onMenuKeyDown(event) {
	if (event.key === "Escape") closeMenu({ restoreFocus: true })
}

function stopListeningToTheMenu() {
	document.removeEventListener("pointerdown", onMenuPointerDown, true)
	document.removeEventListener("keydown", onMenuKeyDown)
}

// Heard on the whole page while it is open and not a moment longer. The pointer is heard on the way down (capture): a table
// stops its pointer from rising, and a tap on the canvas has to close the menu all the same.
watch(menuOpen, async (open) => {
	if (!open) return stopListeningToTheMenu()
	document.addEventListener("pointerdown", onMenuPointerDown, true)
	document.addEventListener("keydown", onMenuKeyDown)
	await nextTick()
	menuRoot.value?.querySelector('[role="menuitem"]')?.focus()
})
// No menu once the editor is open, nor once its last item is gone (the user's rights changed under it)
watch(isEditMode, () => closeMenu())
watch(
	() => menuItems.value.length,
	(shown) => {
		if (!shown) closeMenu()
	},
)
//// Neoffice — « Fit to screen » shows the whole room on a tablet too: held at 40 %, a wide room was cut on both sides (24.12.2026)
const ZOOM_MIN = 0.25
const ZOOM_STORAGE_KEY = "pos_next_floor_zoom"
const savedZoom = Number.parseFloat(localStorage.getItem(ZOOM_STORAGE_KEY)) || 1

// Pan is blocked only when a drawing tool is active (wall/door/window)
//// Neoffice — and the whole time the plan is edited (18.12.2026): a press on the empty plan slid every table, wall and station on the screen, which looked like a move of the layout and never fell on the grid. Two fingers still pan and zoom, the wheel zooms, and « Fit to screen » centres the plan.
const blockPan = computed(() => isEditMode.value)

const {
	zoomLevel,
	panX,
	panY,
	transformStyle: gestureTransformStyle,
	zoomIn,
	zoomOut,
	zoomReset,
	zoomToFit,
	resetPan,
	cleanup: cleanupGestures,
} = useCanvasGestures({
	containerRef: canvasRef,
	initialZoom: savedZoom,
	zoomMin: ZOOM_MIN,
	zoomMax: 2,
	isEditMode: blockPan,
	onZoomChange(newZoom) {
		localStorage.setItem(ZOOM_STORAGE_KEY, newZoom.toString())
	},
	onViewChange: () => keepTheView(),
})

//// Neoffice — dark mode (smoke-test fix): the canvas colour and its dots are classes, whole literals for Tailwind's scan, with the light values the inline style had (`#f8fafc` and `#cbd5e1` in service, `#f9fafb` and `#d1d5db` while the plan is edited) and, in dark, the ground the till's dark remap gives `bg-gray-50` and faint white dots. Only the size of the grid stays in the style.
const CANVAS_VIEW =
	"bg-[#f8fafc] dark:bg-[#181b21] [--plan-dot:#cbd5e1] dark:[--plan-dot:rgba(255,255,255,0.1)] bg-[radial-gradient(circle,var(--plan-dot)_1px,transparent_1px)]"
const CANVAS_EDIT =
	"bg-[#f9fafb] dark:bg-[#181b21] [--plan-dot:#d1d5db] dark:[--plan-dot:rgba(255,255,255,0.1)] bg-[radial-gradient(circle,var(--plan-dot)_1px,transparent_1px)]"
const canvasClass = computed(() =>
	isEditMode.value ? CANVAS_EDIT : CANVAS_VIEW,
)
//// Neoffice — magnetic grid (asked 18.12.2026: tables, stations and their sizes could not be aligned by hand). While the plan is edited, a move or a resize lands on the dots: the dots are drawn at the middle of each 20 px tile, so the tile is shifted by half a step to put them on multiples of 20, where the edges land. Alt held while dragging gives the free move back.
const EDIT_GRID_STEP = 20
const canvasBackgroundStyle = computed(() => {
	const gridSize = isEditMode.value ? EDIT_GRID_STEP : 25
	return {
		backgroundSize: `${gridSize}px ${gridSize}px`,
		...(isEditMode.value
			? { backgroundPosition: `-${EDIT_GRID_STEP / 2}px -${EDIT_GRID_STEP / 2}px` }
			: {}),
	}
})
const selectedArea = ref(null)
const showAddTableDialog = ref(false)
const newTable = ref({ table_name: "", capacity: 4, shape: "Square", seat_layout: "Automatic" })
const showAddStationDialog = ref(false)
const newStation = ref({
	station_name: "",
	station_type: "Kitchen",
	color: "#F97316",
})
// Floor plan walls/doors/windows
const wallTool = ref("select") // 'select' | 'wall' | 'door' | 'window'
const wallOpacity = ref(1)
const localWalls = ref([])
const localDoors = ref([])
const localWindows = ref([])
const floorPlanBgUrl = ref("")
const showFloorBg = ref(true)
const wallsRef = ref(null)
// The walls layer keeps the pointer only for the drawing tools: with the select tool the tables are above it
const tablesAboveWalls = computed(() => isEditMode.value && wallTool.value === "select")

const showEditStationDialog = ref(false)
// Whether the details of the station in the dialog were read from the server. A dialog whose details did not load shows
// the failure and cannot save: what it would send (the lists, the workflow, the toggles) was never read, and an empty
// list that was not loaded would wipe the real one
const stationLoaded = ref(false)
const editStation = ref({
	name: "",
	station_name: "",
	station_type: "Kitchen",
	color: "#F97316",
	is_active: 1,
	items: [],
	item_groups: [],
})
//// Neoffice — the flow of a station (its steps, its runner, where it arrives) is edited in « Stations and flows », not here (21.12.2026)
const showFlowEditor = ref(false)
function openFlowFromStation() {
	showEditStationDialog.value = false
	showFlowEditor.value = true
}
const itemSearchInput = ref("")
const itemSearchResults = ref([])
const groupSearchInput = ref("")
const groupSearchResults = ref([])
let itemSearchTimeout = null
let groupSearchTimeout = null
const showEditTableDialog = ref(false)
const editTable = ref({
	name: "",
	table_name: "",
	capacity: 4,
	shape: "Square",
	seat_layout: "Automatic",
	direct_service: false,
})
const showAddAreaDialog = ref(false)
const showRenameAreaDialog = ref(false)
const showDeleteAreaDialog = ref(false)
const newAreaName = ref("")
const editAreaName = ref("")
//// Neoffice — the short code typed in the room dialog (task 38b); empty gives the code back to the name
const editAreaCode = ref("")
const derivedAreaCode = computed(() => roomCode(editAreaName.value))
const areaToRename = ref(null)
const areaToDelete = ref(null)
//// Neoffice — « Delete » pressed twice asks the server once: the second press found nothing left and showed an error (24.12.2026)
let deleting = false
const showDeleteTableDialog = ref(false)
const tableToDelete = ref(null)
const draggedArea = ref(null)

const areas = computed(() => restaurantStore.areas)

// Local reactive copy of tables for rendering — mutations here trigger re-render
const localTables = ref([])

//// Neoffice — what the hand is moving or resizing at this instant (a table or a station, null otherwise). The floor is read again every 30 seconds, under the hand too: the copy drawn was replaced,
//// so the table jumped back to its old place and the rest of the move was drawn nowhere (asked on 23.12.2026). What is held keeps its own copy until it is let go.
let inTheHand = null
const copyOrHeld = (row) => (inTheHand?.name === row.name ? inTheHand : { ...row })

function syncLocalTables() {
	localTables.value = restaurantStore.tables.map(copyOrHeld)
}

function syncLocalWalls() {
	if (!selectedArea.value) return
	const data = restaurantStore.getFloorPlanWalls(selectedArea.value)
	localWalls.value = (data.walls || []).map((w) => ({ ...w }))
	localDoors.value = (data.doors || []).map((d) => ({ ...d }))
	localWindows.value = (data.windows || []).map((w) => ({ ...w }))
	floorPlanBgUrl.value = restaurantStore.getFloorPlanBg(selectedArea.value)
	wallOpacity.value = parseFloat(localStorage.getItem(`pos_wall_opacity_${selectedArea.value}`)) || 1
}

// Local reactive copy of stations for rendering
const localStations = ref([])

function syncLocalStations() {
	localStations.value = (restaurantStore.floorStations || []).map(copyOrHeld)
}

// Keep local copies in sync when store data changes
watch(
	() => restaurantStore.tables,
	() => {
		syncLocalTables()
		//// Neoffice — a room never laid out is laid out again after each reading of the floor: its tables fell back on top of each other in the corner (24.12.2026)
		autoLayoutTables()
		if (!isEditMode.value) showWhatStandsBeforeTheOrigin()
	},
	{ deep: true },
)
watch(() => restaurantStore.floorStations, syncLocalStations, { deep: true })
//// Neoffice — the walls follow the tables when the floor is read again (23.12.2026): a room moved from another device showed its tables at their new place inside the old walls, until the page was loaded again.
//// Not while the plan is edited: what is being drawn is the person's.
watch(
	() => restaurantStore.areas,
	() => {
		if (!isEditMode.value) syncLocalWalls()
	},
)

//// Neoffice — there is no « all rooms » plan: while no room is chosen yet, a restaurant that has rooms draws no table and no
//// station, never those of every room on top of each other (neoffice-maintenance#2163: on each return to the tables, every
//// room's tables flashed superposed for about 0.2 s, until the room was chosen). A floor with no room at all keeps its tables.
const filteredTables = computed(() => {
	if (!selectedArea.value) return areas.value.length ? [] : localTables.value
	return localTables.value.filter((t) => t.area === selectedArea.value)
})

const filteredStations = computed(() => {
	if (!selectedArea.value) return areas.value.length ? [] : localStations.value
	return localStations.value.filter((s) => s.area === selectedArea.value)
})

//// Neoffice — the box around the tables, stations and walls of the room drawn, in plan units (null while the room is empty)
function planBox() {
	const items = [
		...filteredTables.value.map((t) => ({ x: t.pos_x || 0, y: t.pos_y || 0, w: t.width || 100, h: t.height || 100 })),
		...filteredStations.value.map((st) => ({ x: st.pos_x || 0, y: st.pos_y || 0, w: st.width || 120, h: st.height || 60 })),		// The walls are the room: a plan fitted without them no longer looks like one (found on osiris, 18.12.2026)
		...localWalls.value.flatMap((w) => [
			{ x: Math.min(w.x1, w.x2), y: Math.min(w.y1, w.y2), w: Math.abs(w.x2 - w.x1), h: Math.abs(w.y2 - w.y1) },
		]),
	]
	if (!items.length) return null
	const x = Math.min(...items.map((i) => i.x))
	const y = Math.min(...items.map((i) => i.y))
	const right = Math.max(...items.map((i) => i.x + i.w))
	const bottom = Math.max(...items.map((i) => i.y + i.h))
	return { x, y, width: right - x, height: bottom - y }
}

//// Neoffice — « Fit to screen »: the zoom and the offset that make the plan fill the visible plan
function fitToScreen() {
	const box = planBox()
	if (!box) return zoomReset()
	// 64 px around: the zoom column at the right and the buttons at the bottom stand over the plan
	zoomToFit(box, { margin: 64 })
}

//// Neoffice — « 100 % »: the base scale, with the plan centred as « Fit to screen » centres it. It used to jump to the top left corner of the plan, which shifted the plan under the person's eyes (asked 18.12.2026)
function zoomToHundred() {
	const box = planBox()
	if (!box) return zoomReset()
	zoomToFit(box, { margin: 0, min: 1, max: 1 })
}

function occupiedCount(areaName) {
	return restaurantStore.occupiedCountByArea[areaName] || 0
}

//// Neoffice — the tables of a room that have dishes waiting (the tile's orange number), counted by table: one thing to do each (product owner, 05.11.2026)
function waitingCount(areaName) {
	return (restaurantStore.tables || []).filter((t) => t.area === areaName && Number(t.waiting_items_count) > 0).length
}

// ─── Delivery Arrows ─────────────────────────────────────────────────────────
const ARROWS_STORAGE_KEY = "pos_show_delivery_arrows"
const showDeliveryArrows = ref(
	localStorage.getItem(ARROWS_STORAGE_KEY) !== "false",
)
const runnerOrders = ref([])

function toggleDeliveryArrows() {
	showDeliveryArrows.value = !showDeliveryArrows.value
	localStorage.setItem(ARROWS_STORAGE_KEY, showDeliveryArrows.value.toString())
	if (showDeliveryArrows.value) loadRunnerOrders()
}

async function loadRunnerOrders() {
	// Always load — needed for station bar counters and runner button, not just arrows
	try {
		// The orders are the till's restaurant's
		const res = await call("pos_next.api.restaurant.get_runner_orders", {
			_: Date.now(),
			...restaurantStore.ofTheRestaurant(),
		})
		if (res) runnerOrders.value = res
	} catch {
		// Silent fail — arrows are optional
	}
}

// ─── KDS Orders for station activity counters ────────────────────────────────
const kdsOrders = ref([])

async function loadKdsOrders() {
	if (isEditMode.value) return
	try {
		// The orders are the till's restaurant's
		const res = await call("pos_next.api.restaurant.get_kds_orders", {
			_: Date.now(),
			...restaurantStore.ofTheRestaurant(),
		})
		if (res) kdsOrders.value = res
	} catch {
		/* silent */
	}
}

//// Neoffice — a station made in « Stations and flows » stands in no room (25.12.2026): it works for every room, its chip was drawn as another room's, with « () »
const worksHere = (station) => !station.area || station.area === selectedArea.value

// All stations sorted: current area first, then others
const allStations = computed(() => {
	//// Neoffice — the chips open a station's kitchen screen: a station that works on paper alone has none, so no chip (NeoResto lot 1, Daniel, 02.11.2026)
	const shown = localStations.value.filter((s) => !Number(s.paper_only))
	//// Neoffice — was the room's own stations first; those of no room stand with them (25.12.2026)
	const current = shown.filter(worksHere)
	const others = shown.filter((s) => !worksHere(s))
	return [...current, ...others]
})

function getAreaName(areaId) {
	const area = areas.value.find((a) => a.name === areaId)
	return area?.area_name || areaId || ""
}

function getStationPreparingCount(stationName) {
	let count = 0
	for (const order of kdsOrders.value) {
		for (const item of order.items || []) {
			if (
				item.preparation_station === stationName &&
				item.kds_status &&
				!["Delivered", "Waiting"].includes(item.kds_status)
			) {
				count++
			}
		}
	}
	// Items that are "ready" are already counted in kdsOrders but should show as ready not preparing
	return Math.max(0, count - getStationReadyCount(stationName))
}

function getStationReadyCount(stationName) {
	let count = 0
	for (const order of runnerOrders.value) {
		for (const item of order.items || []) {
			if (item.preparation_station === stationName) count++
		}
	}
	return count
}

const totalReadyCount = computed(() => {
	let count = 0
	for (const order of runnerOrders.value) {
		count += (order.items || []).length
	}
	return count
})

// ─── Where the station chips are ─────────────────────────────────────────────
// A delivery arrow from a station of another room leaves the top of the plan, right under the chip of its station. The chips
// are in the line above the plan, where the line puts them (at its right, in one row or wrapped), so their place is measured
// and not guessed: the centre of each chip, in pixels from the left edge of the plan. It is measured when the plan is shown,
// when the window or the line is resized (a wrap included), and after a render while an arrow from another room is drawn
// (a count that grows widens its chip): a render that has no such arrow to place measures nothing (see hasCrossRoomArrow).
const lineRef = ref(null)
const actionsRef = ref(null)
const stationChipEls = new Map()
const stationChipCentres = ref({})
let lineObserver = null

// Each chip hands over its element when it is drawn, and takes it back when it goes
function setStationChip(name, el) {
	if (el) stationChipEls.set(name, el)
	else stationChipEls.delete(name)
}

function measureStationChips() {
	const canvas = canvasRef.value
	if (!canvas) return
	const known = stationChipCentres.value
	// No chip and none known (the editor, which renders at each frame of a drag): there is nothing to read from the layout
	if (!stationChipEls.size && !Object.keys(known).length) return
	const origin = canvas.getBoundingClientRect().left
	const centres = {}
	for (const [name, el] of stationChipEls) {
		const box = el.getBoundingClientRect()
		// A chip with no width is not laid out (hidden): it has no place to measure
		if (box.width > 0) centres[name] = Math.round(box.left + box.width / 2 - origin)
	}
	// Only a chip that moved is news: a measure that finds the same places draws nothing again
	const names = Object.keys(centres)
	if (names.length === Object.keys(known).length && names.every((name) => known[name] === centres[name])) return
	stationChipCentres.value = centres
}

onMounted(() => {
	window.addEventListener("resize", measureStationChips)
	if (typeof ResizeObserver !== "undefined") {
		lineObserver = new ResizeObserver(measureStationChips)
		for (const el of [lineRef.value, actionsRef.value]) if (el) lineObserver.observe(el)
	}
	measureStationChips()
})

const deliveryArrows = computed(() => {
	if (!showDeliveryArrows.value || !runnerOrders.value.length) return []

	const arrows = []
	const seen = new Set()
	let ghostIndex = 0

	for (const order of runnerOrders.value) {
		const table = filteredTables.value.find(
			(t) => t.name === order.restaurant_table,
		)
		if (!table) continue // Table not in current area view

		for (const item of order.items || []) {
			const stationId = item.preparation_station
			if (!stationId) continue

			const pairKey = `${stationId}-${order.restaurant_table}`
			if (seen.has(pairKey)) continue
			seen.add(pairKey)

			const station = localStations.value.find((s) => s.name === stationId)
			const itemCount = (order.items || []).filter(
				(i) => i.preparation_station === stationId,
			).length

			if (station && station.area === selectedArea.value) {
				// Same area: arrow from station EDGE to table EDGE
				const sc = {
					x: (station.pos_x || 0) + (station.width || 120) / 2,
					y: (station.pos_y || 0) + (station.height || 60) / 2,
				}
				const tc = {
					x: (table.pos_x || 0) + (table.width || 100) / 2,
					y: (table.pos_y || 0) + (table.height || 100) / 2,
				}
				const edge1 = edgePoint(
					sc,
					station.width || 120,
					station.height || 60,
					tc,
				)
				const edge2 = edgePoint(tc, table.width || 100, table.height || 100, sc)
				const dist = Math.sqrt(
					(edge2.x - edge1.x) ** 2 + (edge2.y - edge1.y) ** 2,
				)
				arrows.push({
					key: pairKey,
					x1: edge1.x,
					y1: edge1.y,
					x2: edge2.x,
					y2: edge2.y,
					color: station.color || "#22C55E",
					stationName: station.station_name,
					isGhost: false,
					itemCount,
					duration: arrowDuration(dist),
				})
			} else if (station) {
				// Cross-area: the arrow leaves the top of the plan, right under the chip of its station in the line above.
				// That is a place on the screen (measured, see stationChipCentres); the plan is drawn translate(pan)
				// scale(zoom), so the start is worked out in the plan's own pixels, and the arrow stays under its chip
				// whatever the view. Where there is no chip to measure (the editor hides them), the old guess stands in.
				const stationIdx = allStations.value.findIndex(
					(s) => s.name === stationId,
				)
				const chipX =
					stationChipCentres.value[stationId] ??
					16 + (stationIdx >= 0 ? stationIdx : ghostIndex) * 130 + 65
				ghostIndex++
				const startX = (chipX - panX.value) / zoomLevel.value
				const startY = (0 - panY.value) / zoomLevel.value
				const te = edgePoint(
					{
						x: (table.pos_x || 0) + (table.width || 100) / 2,
						y: (table.pos_y || 0) + (table.height || 100) / 2,
					},
					table.width || 100,
					table.height || 100,
					{ x: startX, y: startY },
				)
				const dist = Math.sqrt((te.x - startX) ** 2 + (te.y - startY) ** 2)
				arrows.push({
					key: pairKey,
					x1: startX,
					y1: startY,
					x2: te.x,
					y2: te.y,
					color: station.color || "#22C55E",
					stationName: station.station_name,
					isGhost: true,
					itemCount,
					duration: arrowDuration(dist),
				})
			}
		}
	}
	return arrows
})

// Only an arrow from another room needs to know where a chip is, so a render measures for it and for nothing else: a pan
// renders at each frame, and has no business reading the layout when there is no such arrow. The measures made on a resize
// and on a wrap (above) go on, whatever arrows there are, so that an arrow that appears finds the chips measured
const hasCrossRoomArrow = computed(() => deliveryArrows.value.some((arrow) => arrow.isGhost))
onUpdated(() => {
	if (hasCrossRoomArrow.value) measureStationChips()
})

// How long an arrow takes, from its length, in quarters of a second: the length of an arrow from another room moves with
// the pan (its start stays under its chip), and a time that followed it pixel by pixel would be rewritten at each frame
// of a pan, under the animation that is running
function arrowDuration(length) {
	return Math.round(Math.max(3, length / 60) * 4) / 4 + "s"
}

// Compute the point on the edge of a rectangle (center, w, h) facing toward target
function edgePoint(center, w, h, target) {
	const dx = target.x - center.x
	const dy = target.y - center.y
	if (dx === 0 && dy === 0) return { x: center.x, y: center.y }
	const hw = w / 2 + 4 // 4px margin outside the element
	const hh = h / 2 + 4
	const absDx = Math.abs(dx)
	const absDy = Math.abs(dy)
	// Find which edge the line intersects
	const scaleX = absDx > 0 ? hw / absDx : Number.POSITIVE_INFINITY
	const scaleY = absDy > 0 ? hh / absDy : Number.POSITIVE_INFINITY
	const scale = Math.min(scaleX, scaleY)
	return { x: center.x + dx * scale, y: center.y + dy * scale }
}

// Draggable composable
const { handleDragStart, handleResizeStart, destroy } = useDraggable({
	canvasRef,
	zoomLevel,
	snapStep: computed(() => (isEditMode.value ? EDIT_GRID_STEP : 0)),
	onHold: (obj) => {
		inTheHand = obj
		if (obj) keepTheAutomaticLayout()
	},
	slidePlan: (x, y) => {
		panX.value += x
		panY.value += y
	},
	onDragEnd: (obj) => {
		isDirty.value = true
		bringIntoSight(obj)
		// Check if this is a station or table
		if (obj.station_name) {
			const storeStation = restaurantStore.floorStations.find(
				(s) => s.name === obj.name,
			)
			if (storeStation)
				Object.assign(storeStation, { pos_x: obj.pos_x, pos_y: obj.pos_y })
			restaurantStore.updateStationPosition(
				obj.name,
				obj.pos_x,
				obj.pos_y,
				obj.width,
				obj.height,
			)
		} else {
			const storeTable = restaurantStore.tables.find((t) => t.name === obj.name)
			if (storeTable)
				Object.assign(storeTable, { pos_x: obj.pos_x, pos_y: obj.pos_y })
			restaurantStore.updateTablePosition(
				obj.name,
				obj.pos_x,
				obj.pos_y,
				obj.width,
				obj.height,
			)
		}
	},
	onResizeEnd: (obj) => {
		bringIntoSight(obj)
		//// Neoffice — a size is a change like a place: leaving the editor asks before it is lost (23.12.2026)
		isDirty.value = true
		// Check if this is a station or table
		if (obj.station_name) {
			const storeStation = restaurantStore.floorStations.find(
				(s) => s.name === obj.name,
			)
			if (storeStation)
				Object.assign(storeStation, {
					pos_x: obj.pos_x,
					pos_y: obj.pos_y,
					width: obj.width,
					height: obj.height,
				})
			restaurantStore.updateStationPosition(
				obj.name,
				obj.pos_x,
				obj.pos_y,
				obj.width,
				obj.height,
			)
		} else {
			const storeTable = restaurantStore.tables.find((t) => t.name === obj.name)
			if (storeTable)
				Object.assign(storeTable, {
					pos_x: obj.pos_x,
					pos_y: obj.pos_y,
					width: obj.width,
					height: obj.height,
				})
			restaurantStore.updateTablePosition(
				obj.name,
				obj.pos_x,
				obj.pos_y,
				obj.width,
				obj.height,
			)
		}
	},
})

/**
 * Calculate seat positions around a table.
 * For round tables: seats are distributed in a circle.
 * For rectangular tables: seats stand along the sides the table's proportions or its choice say (utils/tableSeats.js).
 */
//// Neoffice — the seats are placed by the rule of utils/tableSeats.js: two facing each other for a table of two, along the long sides of an elongated table, round a square one, or where the manager
//// chose (asked on 20.12.2026). They used to go one per side in turn, which put the two seats of a table for two at twelve and three o'clock.
function getSeatPositions(table) {
	const w = table.width || 100
	const h = table.height || 100
	// Border width of the table element (border-2 = 2px)
	// Absolute children are positioned relative to the padding box,
	// so we need to offset by -border to reach the visual outer edge
	const b = 2
	const t = "translate(-50%, -50%)"
	const innerW = w - 2 * b // padding box width
	const innerH = h - 2 * b // padding box height
	const cx = innerW / 2
	const cy = innerH / 2

	return seatsOf(table).map((seat) => {
		if (seat.side === "round") {
			// From twelve o'clock, clockwise, on the table's own ellipse
			const angle = seat.angle - Math.PI / 2
			return {
				left: `${cx + (w / 2) * Math.cos(angle)}px`,
				top: `${cy + (h / 2) * Math.sin(angle)}px`,
				transform: t,
			}
		}
		// All seats use transform to center on the visual outer edge
		if (seat.side === "top") return { left: `${innerW * seat.along}px`, top: `${-b}px`, transform: t }
		if (seat.side === "bottom") return { left: `${innerW * seat.along}px`, top: `${innerH + b}px`, transform: t }
		if (seat.side === "left") return { left: `${-b}px`, top: `${innerH * seat.along}px`, transform: t }
		return { left: `${innerW + b}px`, top: `${innerH * seat.along}px`, transform: t }
	})
}

//// Neoffice — what the hand takes hold of while the plan is edited, in plan units: it keeps its size on the screen when the plan is seen from further away, within the room there is (24.12.2026)
function toolsScale(row, buttons) {
	const across = ((row.width || 100) - 16) / (20 * buttons + 4 * (buttons - 1))
	const down = ((row.height || 60) * 0.4) / 20
	return Math.round(Math.max(1, Math.min(1 / zoomLevel.value, across, down)) * 100) / 100
}

/** The padding that puts the number of a table and its state (two lines, 36 px) under its pencil and its bin, never behind them; none where they do not reach it. */
function wordsUnderTheTools(table) {
	const inside = (table.height || 100) - 4
	const toolsEnd = 4 + 20 * toolsScale(table, 2)
	return Math.ceil(Math.max(0, Math.min(2 * toolsEnd - 4 - inside + 36, inside - 36)))
}

/** A resize handle grows outwards from its corner, so that it never covers the pencil. */
function handleStyle(handle) {
	const size = Math.round(12 * Math.max(1, Math.min(1 / zoomLevel.value, 2)))
	const out = `${6 - size}px`
	return {
		width: `${size}px`,
		height: `${size}px`,
		[handle[0] === "n" ? "top" : "bottom"]: out,
		[handle[1] === "w" ? "left" : "right"]: out,
	}
}

function getTableStyle(table) {
	const style = {
		left: `${table.pos_x || 0}px`,
		top: `${table.pos_y || 0}px`,
		width: `${table.width || 100}px`,
		height: `${table.height || 100}px`,
	}
	if (table.shape === "Round") {
		style.borderRadius = "50%"
	} else {
		style.borderRadius = "0.75rem"
	}
	const pushed = isEditMode.value ? wordsUnderTheTools(table) : 0
	if (pushed) style.paddingTop = `${pushed}px`
	return style
}

function formatTime(dateStr) {
	if (!dateStr) return ""
	try {
		const d = new Date(dateStr)
		return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
	} catch {
		return ""
	}
}

function getTableClasses(table) {
	if (isEditMode.value) {
		return "border-2 border-dashed border-blue-400 bg-white/90 dark:bg-gray-800/90 shadow-md"
	}
	//// Neoffice — dark mode (smoke-test fix): the fill of a tile in dark is the till's own remap of `bg-green-50`, `bg-red-50`... (index.css, `!important`: a tint of the state's colour over the dark canvas), which the `dark:bg-*-900/20` beside it never outranked, so those are left as they were. A table being cleaned has no emerald in this build (`emerald` is not one of its colours: the light mode draws it as a plain bordered tile, and in dark the remap tinted it green like a free table inside a near-black edge that vanished on the dark canvas): in dark it is the system's neutral, a wash of the paper colour (`--color-primary-soft`) edged with the tertiary text colour; `[&&]` doubles the selector so that this outranks the remap.
	//// Neoffice — the free and the busy tile stand out of the floor's background: a deeper green with a stronger edge, a pink-red for a busy table (asked 18.12.2026: « le vert est relativement clair »). The dark mode remaps `bg-green-100` and `bg-red-100` like the lighter ones.
	const statusClasses = {
		Empty:
			"border-2 border-green-500 bg-green-100 hover:border-green-600 dark:bg-green-900/20 dark:border-green-800",
		Occupied:
			"border-2 border-red-400 bg-red-100 hover:border-red-500 dark:bg-red-900/20 dark:border-red-800",
		Reserved:
			"border-2 border-yellow-200 bg-yellow-50 hover:border-yellow-400 dark:bg-yellow-900/20 dark:border-yellow-800",
		Paid:
			"border-2 border-blue-300 bg-blue-50 hover:border-blue-400 dark:bg-blue-900/20 dark:border-blue-800",
		Cleaning:
			"border-2 border-emerald-300 bg-emerald-50 hover:border-emerald-400 dark:border-ds-sand-400 dark:hover:border-ds-sand-300 dark:[&&]:!bg-[rgba(255,251,245,0.10)]",
	}
	return statusClasses[looksLike(table)] || statusClasses.Empty
}

function onTablePointerDown(event, table) {
	if (isEditMode.value) {
		// A press on a table ends the selection of a wall, a door or a window
		wallsRef.value?.clearSelection?.()
		// The editor: a press drags the table, and the plan must not pan under it (useCanvasGestures)
		event.stopPropagation()
		handleDragStart(event, table)
	} else {
		// The service: the table opened as soon as the pointer went down; it now opens when the finger lifts, so that a
		// long press can show its QR code and a press that moves can pan the plan (the pointer goes on to the canvas,
		// whose gestures pan it). The canvas hears the rest of the press (task 26, useTablePress). A mouse neither
		// long-presses nor pans from a table, as before: its pointer stops here, and a click that slips opens the table
		if (!isFinger(event)) event.stopPropagation()
		tablePress.down(event, table)
	}
}

function onResizePointerDown(event, table, handle) {
	handleResizeStart(event, table, handle)
}

//// Neoffice — each stroke is told to the store, with the rest of what is not saved (24.12.2026): the walls are found again when the person looked at another room or another page of the till before
//// saving, and a save sends the walls of a room only when they were touched. They were sent every time, so a till put back the walls that another one had just changed.
function keepTheWalls() {
	isDirty.value = true
	if (!selectedArea.value) return
	restaurantStore.updateFloorPlanWalls(selectedArea.value, {
		walls: localWalls.value,
		doors: localDoors.value,
		windows: localWindows.value,
	})
}

// Wall drawing event handlers
function onAddWall(wall) {
	localWalls.value = [...localWalls.value, wall]
	keepTheWalls()
}
function onAddDoor(door) {
	localDoors.value = [...localDoors.value, door]
	keepTheWalls()
}
function onAddWindow(win) {
	localWindows.value = [...localWindows.value, win]
	keepTheWalls()
}
async function onBgImageUpload(event) {
	const file = event.target.files?.[0]
	if (!file || !selectedArea.value) return
	try {
		const formData = new FormData()
		formData.append("file", file)
		formData.append("doctype", "Restaurant Area")
		formData.append("docname", selectedArea.value)
		formData.append("fieldname", "floor_plan_bg")
		formData.append("is_private", "0")
		const res = await fetch("/api/method/upload_file", {
			method: "POST",
			body: formData,
			headers: { "X-Frappe-CSRF-Token": window.csrf_token || "" },
		})
		const data = await res.json()
		if (data.message?.file_url) {
			floorPlanBgUrl.value = data.message.file_url
			showFloorBg.value = true
			await restaurantStore.saveFloorPlanBg(selectedArea.value, data.message.file_url)
			showSuccess(__("Background image uploaded"))
		}
	} catch (e) {
		showError(__("Failed to upload image"))
	}
	event.target.value = ""
}

// //// Neoffice — takes the background image off the room (the file stays in the files of the site)
async function removeFloorBg() {
	if (!selectedArea.value) return
	try {
		await restaurantStore.saveFloorPlanBg(selectedArea.value, "")
		floorPlanBgUrl.value = ""
		showSuccess(__("Background removed"))
	} catch (e) {
		showError(__("Failed to remove the background"))
	}
}

// //// Neoffice — a press anywhere on the plan outside the walls layer ends the selection of a wall, a door or a window (it only left with Escape)
function onCanvasPress(event) {
	if (!isEditMode.value) return
	if (event.target?.closest?.("[data-gesture-ignore]")) return
	wallsRef.value?.clearSelection?.()
}

function onWallKeyDown(event) {
	if (!isEditMode.value) return
	if (event.key === "Delete" || event.key === "Backspace") {
		// //// Neoffice — Backspace typed in a field of a window (the name of a table…) must not delete the selected wall
		const target = event.target
		if (target?.closest?.("input, textarea, select, [contenteditable='true'], [role='dialog']")) return
		wallsRef.value?.deleteSelected()
	}
	if (event.key === "Escape") {
		wallsRef.value?.cancelDraw()
		wallsRef.value?.clearSelection?.()
		wallTool.value = "select"
	}
}

// The new tab is a page of its own, with no till settings loaded yet: it is told the till's restaurant in its address
function restaurantQuery() {
	const restaurant = restaurantStore.tillRestaurant
	return restaurant ? `restaurant=${encodeURIComponent(restaurant)}` : ""
}

// Every page opened in a tab of its own (the kitchen screen, the pass, the takeaway counter) is told the restaurant
function openRestaurantTab(path, ...query) {
	const parts = [...query, restaurantQuery()].filter(Boolean)
	//// Neoffice — on a phone the screen opens in THIS tab (kitchen test, 01.11): a second tab left the waiter stuck on the runner, its back arrow leading to
	//// another till in that tab (utils/openScreen)
	openScreen(parts.length ? `${path}?${parts.join("&")}` : path, { samePage: isPhone.value })
}

//// Neoffice — a station that opens on the till and has tickets waiting makes its chip blink, unless its field says it does not (utils/stationScreen)
function chipBlinks(station) {
	return blinksWhenSomethingWaits(station) && (props.stationWaiting[station.name] || 0) > 0
}

function openStationKDS(station) {
	//// Neoffice — the screen of a station opens as a PANEL over the till unless the station has a screen of its own (Daniel, 17.12.2026): no tab, the till is not left
	//// Neoffice — the till's own choice « Stations screens » (Automatic follows the device), not the station alone (Daniel, 20.12.2026)
	if (screenOpensHere(station, restaurantStore.stationScreens)) {
		emit("open-station", station.name)
		return
	}
	// Open KDS page filtered by this station in a new tab
	openRestaurantTab("/pos/kds", `station=${encodeURIComponent(station.name)}`)
}

function openRunnerTab() {
	openRestaurantTab("/pos/runner")
}

// Takeaway
const takeawayTotalCount = computed(() => restaurantStore.takeawayOrders.length)
const takeawayReadyCount = computed(
	() =>
		restaurantStore.takeawayOrders.filter((o) => o.kds_status === "Ready")
			.length,
)
function openTakeawayTab() {
	openRestaurantTab("/pos/takeaway")
}
function startNewTakeaway() {
	emit("start-takeaway")
}

async function selectTable(table) {
	// Paid/Cleaning tables get special handling — no draft loading
	//// Neoffice — and so does a table paid while dishes are still to serve: a tap shows what was paid and what is left, it does not open a new order under the plates (the product owner, 08.11.2026)
	if (tableNeedsCleaning(table) || tableIsPaidAtService(table)) {
		emit("cleaning-table-clicked", table)
		return
	}

	//// Neoffice — the body of this function moved to composables/useOpenTable.js, so that the notice of a guest's order (« View table ») opens a table the way a tap in the list does, through the same function
	//// (NeoResto lot 1, Daniel, 01.11). Nothing changed in what it does: the order is read first, then the cart is cleared and rebuilt.
	await openTable(table)

	emit("table-selected", table)
}

async function cancelEditMode() {
	if (isDirty.value) {
		const save = confirm(__("You have unsaved changes. Do you want to save before leaving?"))
		if (save) {
			await toggleEditMode()
			return
		}
	}
	// Reload from server without saving
	restaurantStore.discardUnsavedLayout()
	await restaurantStore.fetchFromNetwork()
	syncLocalTables()
	syncLocalStations()
	syncLocalWalls()
	isEditMode.value = false
	isDirty.value = false
	wallTool.value = "select"
}

async function toggleEditMode() {
	if (isEditMode.value) {
		// Save positions and exit edit mode
		try {
			await restaurantStore.saveAllPositions()
			if (restaurantStore.floorStations.length > 0) {
				await restaurantStore.saveStationPositions()
			}
			// Save current zoom and pan as default for this area
			keepTheView()
			showSuccess(__("Floor plan saved"))
		} catch (e) {
			//// Neoffice — the editor stays open with what was done, and the server's reason is shown: it used to close as if the plan had been saved, and the next reading put everything back (23.12.2026)
			handleError(e, __("Failed to save floor plan"))
			return
		}
		isEditMode.value = false
		isDirty.value = false
		wallTool.value = "select"
		// What another till changed in the walls while this one was editing
		syncLocalWalls()
	} else {
		// Entering the editor takes the right to lay out the floor, whatever calls this
		if (!canManageFloor.value) return
		syncLocalWalls()
		isDirty.value = false
		isEditMode.value = true
	}
}

function onAreaDragStart(event, area) {
	if (!isEditMode.value) return
	draggedArea.value = area.name
	event.dataTransfer.effectAllowed = "move"
}

function onAreaDragOver(event, area) {
	if (!isEditMode.value || !draggedArea.value) return
	event.dataTransfer.dropEffect = "move"
}

async function onAreaDrop(event, targetArea) {
	if (
		!isEditMode.value ||
		!draggedArea.value ||
		draggedArea.value === targetArea.name
	) {
		draggedArea.value = null
		return
	}

	const names = areas.value.map((a) => a.name)
	const fromIdx = names.indexOf(draggedArea.value)
	const toIdx = names.indexOf(targetArea.name)
	if (fromIdx === -1 || toIdx === -1) return

	names.splice(fromIdx, 1)
	names.splice(toIdx, 0, draggedArea.value)

	await restaurantStore.reorderAreas(names)
	draggedArea.value = null
}

async function handleAddTable() {
	if (!newTable.value.table_name) return
	try {
		// Calculate position: center of visible canvas area (accounting for pan/zoom)
		const canvas = canvasRef.value
		const pos_x = canvas ? Math.round((canvas.clientWidth / 2 - panX.value) / zoomLevel.value - 50) : 200
		const pos_y = canvas ? Math.round((canvas.clientHeight / 2 - panY.value) / zoomLevel.value - 50) : 200

		await restaurantStore.addTable({
			table_name: newTable.value.table_name,
			area: selectedArea.value,
			capacity: newTable.value.capacity || 4,
			shape: newTable.value.shape || "Square",
			//// Neoffice — where the seats stand around the table (asked on 20.12.2026)
			seat_layout: newTable.value.seat_layout || "Automatic",
			pos_x,
			pos_y,
		})
		showAddTableDialog.value = false
		newTable.value = { table_name: "", capacity: 4, shape: "Square", seat_layout: "Automatic" }
		syncLocalTables()
		showSuccess(__("Table added"))
	} catch (error) {
		// The server says why when it can (a label already taken, a number of seats below one)
		handleError(error, __("Failed to add table"))
	}
}

async function openEditStationDialog(station) {
	stationLoaded.value = false
	// Load full station details from server
	try {
		const details = await call("pos_next.api.restaurant.get_station_details", {
			name: station.name,
		})
		editStation.value = {
			name: details.name,
			station_name: details.station_name,
			station_type: details.station_type || "Kitchen",
			color: details.color || "#F97316",
			is_active: details.is_active ?? 1,
			items: details.items || [],
			item_groups: details.item_groups || [],
		}
		stationLoaded.value = true
	} catch (error) {
		// The server says why when it can. The dialog keeps the station as the floor plan knows it, so that it can still
		// be deleted by its name, and cannot be saved
		handleError(error, __("Failed to load station details"))
		// A slower open that fails after a faster one succeeded must not leave Save on over the empty lists below
		stationLoaded.value = false
		editStation.value = {
			name: station.name,
			station_name: station.station_name,
			station_type: station.station_type || "Kitchen",
			color: station.color || "#F97316",
			is_active: 1,
			items: [],
			item_groups: [],
		}
	}
	// Reset search state
	itemSearchInput.value = ""
	itemSearchResults.value = []
	groupSearchInput.value = ""
	groupSearchResults.value = []
	showEditStationDialog.value = true
}

async function handleSaveStation() {
	// Nothing is sent for a station whose details did not load: the lists it would send were never read
	if (!stationLoaded.value) return
	try {
		await call("pos_next.api.restaurant.update_station", {
			name: editStation.value.name,
			station_name: editStation.value.station_name,
			station_type: editStation.value.station_type,
			color: editStation.value.color,
			is_active: editStation.value.is_active,
			items: JSON.stringify(editStation.value.items),
			item_groups: JSON.stringify(editStation.value.item_groups),
		})
		showEditStationDialog.value = false
		await restaurantStore.fetchFromNetwork()
		await restaurantStore.fetchStationItemsMap()
		syncLocalStations()
		showSuccess(__("Station updated"))
	} catch (error) {
		showError(__("Failed to update station"))
	}
}

function searchItems() {
	clearTimeout(itemSearchTimeout)
	const query = itemSearchInput.value.trim()
	if (!query || query.length < 2) {
		itemSearchResults.value = []
		return
	}
	itemSearchTimeout = setTimeout(async () => {
		try {
			//// Neoffice — a word in every way it is written (« roe » finds « Rœsti », utils/spellings.js), asked on 25.12.2026 (it was a Frappe list on the letters as typed, articles out of use included)
			const res = await call("pos_next.api.items.find_items", { search: query })
			// Exclude already added items
			const existingItems = editStation.value.items.map((i) => i.item)
			itemSearchResults.value = (res || []).filter(
				(i) => !existingItems.includes(i.name),
			)
		} catch {
			itemSearchResults.value = []
		}
	}, 300)
}

function addItem(item) {
	editStation.value.items.push({
		item: item.name,
		item_name: item.item_name,
		prep_time: 0,
		priority: "Normal",
	})
	itemSearchInput.value = ""
	itemSearchResults.value = []
}

function removeItem(idx) {
	editStation.value.items.splice(idx, 1)
}

function searchItemGroups() {
	clearTimeout(groupSearchTimeout)
	const query = groupSearchInput.value.trim()
	if (!query || query.length < 2) {
		groupSearchResults.value = []
		return
	}
	groupSearchTimeout = setTimeout(async () => {
		try {
			//// Neoffice — see searchItems
			const res = await call("pos_next.api.items.find_item_groups", { search: query })
			// Exclude already added groups
			const existingGroups = editStation.value.item_groups.map(
				(g) => g.item_group,
			)
			groupSearchResults.value = (res || []).filter(
				(g) => !existingGroups.includes(g.name),
			)
		} catch {
			groupSearchResults.value = []
		}
	}, 300)
}

function addItemGroup(group) {
	editStation.value.item_groups.push({
		item_group: group.name,
		prep_time: 0,
		priority: "Normal",
	})
	groupSearchInput.value = ""
	groupSearchResults.value = []
}

function removeItemGroup(idx) {
	editStation.value.item_groups.splice(idx, 1)
}

async function handleDeleteStation() {
	try {
		await call("pos_next.api.restaurant.delete_station", {
			name: editStation.value.name,
		})
		showEditStationDialog.value = false
		await restaurantStore.fetchFromNetwork()
		syncLocalStations()
		showSuccess(__("Station deleted"))
	} catch (error) {
		handleError(error, __("Failed to delete station"))
	}
}

async function handleAddStation() {
	if (!newStation.value.station_name) return
	try {
		const canvas = canvasRef.value
		const pos_x = canvas ? Math.round(canvas.clientWidth / 2 - 60) : 200
		const pos_y = canvas ? Math.round(canvas.clientHeight / 2 - 30) : 200

		await call("pos_next.api.restaurant.create_station", {
			station_name: newStation.value.station_name,
			station_type: newStation.value.station_type || "Kitchen",
			color: newStation.value.color || "#F97316",
			area: selectedArea.value,
			pos_x,
			pos_y,
			// A station is created in the till's restaurant
			...restaurantStore.ofTheRestaurant(),
		})
		showAddStationDialog.value = false
		newStation.value = {
			station_name: "",
			station_type: "Kitchen",
			color: "#F97316",
		}
		await restaurantStore.fetchFromNetwork()
		syncLocalStations()
		showSuccess(__("Station added"))
	} catch (error) {
		showError(__("Failed to add station"))
	}
}

//// Neoffice — the words of the choices of the seats (the values stored are the English ones)
function seatLayoutLabel(choice) {
	if (choice === "Top and bottom") return __("Top and bottom")
	if (choice === "Left and right") return __("Left and right")
	if (choice === "All around") return __("All around")
	return __("Automatic")
}

function openEditTableDialog(table) {
	editTable.value = {
		name: table.name,
		table_name: table.table_name,
		capacity: table.capacity || 4,
		shape: table.shape || "Square",
		//// Neoffice — where the seats stand around the table (asked on 20.12.2026)
		seat_layout: table.seat_layout || "Automatic",
		//// Neoffice — a table of direct service (a bar, a counter), see the editor's checkbox (the product owner, 08.11.2026)
		direct_service: Boolean(table.direct_service),
	}
	showEditTableDialog.value = true
}

async function handleEditTable() {
	if (!editTable.value.name) return
	try {
		// Edits the table that was opened, in its room (it used to create another table under the new label)
		await call("pos_next.api.restaurant.update_table", {
			name: editTable.value.name,
			table_name: editTable.value.table_name,
			capacity: editTable.value.capacity,
			shape: editTable.value.shape,
			//// Neoffice — where the seats stand around the table (asked on 20.12.2026)
			seat_layout: editTable.value.seat_layout || "Automatic",
			//// Neoffice — the Check travels as 0 or 1 (the product owner, 08.11.2026)
			direct_service: editTable.value.direct_service ? 1 : 0,
		})
		showEditTableDialog.value = false
		await restaurantStore.fetchFromNetwork()
		syncLocalTables()
		isDirty.value = true
		showSuccess(__("Table updated"))
	} catch (error) {
		// The server says why when it can (a label another table of the restaurant already has, a missing right)
		handleError(error, __("Failed to update table"))
	}
}

function openDeleteTableDialog(table) {
	showEditTableDialog.value = false
	tableToDelete.value = { name: table.name, table_name: table.table_name }
	showDeleteTableDialog.value = true
}

//// Neoffice — a table is deleted by the server, which takes it off the plan and keeps its record when an invoice names it (pos_next.restaurant.removal). The floor is not read again, so that the tables just
//// moved stay where they are, and a refusal is told with its reason: « Failed to delete table » alone said nothing of the ticket still open (asked on 23.12.2026)
async function handleDeleteTable() {
	if (!tableToDelete.value || deleting) return
	deleting = true
	try {
		await restaurantStore.deleteTable(tableToDelete.value.name)
		showDeleteTableDialog.value = false
		tableToDelete.value = null
		showSuccess(__("Table deleted"))
	} catch (error) {
		handleError(error, __("Failed to delete table"))
	} finally {
		deleting = false
	}
}

async function handleAddArea() {
	if (!newAreaName.value.trim()) return

	try {
		const created = await restaurantStore.createArea(newAreaName.value.trim())
		syncLocalTables()
		syncLocalStations()
		// The first room of a plan that had none is the room shown: its tables and its walls need one to go to
		if (!selectedArea.value && created?.name) selectedArea.value = created.name
		showSuccess(__("Area created"))
		showAddAreaDialog.value = false
		newAreaName.value = ""
	} catch (e) {
		showError(__("Failed to create area"))
	}
}

function openRenameAreaDialog(area) {
	areaToRename.value = area
	editAreaName.value = area.area_name
	editAreaCode.value = area.short_code || ""
	showRenameAreaDialog.value = true
}

async function handleRenameArea() {
	if (!editAreaName.value.trim() || !areaToRename.value) return

	try {
		await restaurantStore.renameArea(
			areaToRename.value.name,
			editAreaName.value.trim(),
			editAreaCode.value.trim().toUpperCase(),
		)
		syncLocalTables()
		syncLocalStations()
		showSuccess(__("Area renamed"))
		showRenameAreaDialog.value = false
		areaToRename.value = null
		editAreaName.value = ""
		editAreaCode.value = ""
	} catch (e) {
		showError(__("Failed to rename area"))
	}
}

function openDeleteAreaDialog(area) {
	// The last room of the plan stays: with one room there is no button for it, and nothing else may open the dialog
	if (areas.value.length <= 1) return
	areaToDelete.value = area
	showDeleteAreaDialog.value = true
}

//// Neoffice — the tables that leave with the room, and the question that names them (asked on 23.12.2026)
const tablesToDelete = computed(() =>
	areaToDelete.value ? restaurantStore.tables.filter((t) => t.area === areaToDelete.value.name) : [],
)
const deleteAreaQuestion = computed(() => {
	const room = areaToDelete.value?.area_name
	const labels = tablesToDelete.value.map((t) => t.table_name)
	if (!labels.length) return __("Delete the area {0}?", [room])
	if (labels.length === 1) return __("Delete the area {0} and its table {1}?", [room, labels[0]])
	return __("Delete the area {0} and its {1} tables ({2})?", [room, labels.length, labels.join(", ")])
})

async function handleDeleteArea() {
	if (!areaToDelete.value || deleting) return

	deleting = true
	try {
		await restaurantStore.deleteArea(areaToDelete.value.name)
		syncLocalTables()
		syncLocalStations()
		if (
			selectedArea.value === areaToDelete.value.name &&
			areas.value.length > 0
		) {
			selectedArea.value = areas.value[0].name
		}
		showSuccess(__("Area deleted"))
		showDeleteAreaDialog.value = false
		areaToDelete.value = null
	} catch (e) {
		// The server says what holds the room: a table in use, a station that stands in it, a till that opens there
		handleError(e, __("Failed to delete area"))
	} finally {
		deleting = false
	}
}

/**
 * Auto-layout tables in a grid when they have no positions set (all at 0,0).
 * Adds margin between each element until the user manually arranges them.
 */
function autoLayoutTables() {
	// The plan put away behind the list has no width to lay the tables out in (it fell back on 800 px, 6 columns on a
	// phone of 390): it is laid out when it is shown (task 26, fix round 1, the watch below)
	if (shownView.value !== "plan") return
	const tbls = filteredTables.value
	if (tbls.length < 2) return

	// Check if all tables are stacked at origin (no layout done yet)
	const allAtOrigin = tbls.every((t) => !t.pos_x && !t.pos_y)
	if (!allAtOrigin) return

	const tableW = 110
	const tableH = 110
	const margin = 20
	const canvasW = canvasRef.value?.offsetWidth || 800
	const cols = Math.max(1, Math.floor(canvasW / (tableW + margin)))

	for (let i = 0; i < tbls.length; i++) {
		const col = i % cols
		const row = Math.floor(i / cols)
		tbls[i].pos_x = margin + col * (tableW + margin)
		tbls[i].pos_y = margin + row * (tableH + margin)
		if (!tbls[i].width) tbls[i].width = 100
		if (!tbls[i].height) tbls[i].height = 100
	}

	// Force Vue to re-render by reassigning localTables
	localTables.value = [...localTables.value]
}

//// Neoffice — the first table moved in a room never laid out keeps the place of all the others: they were saved in the corner, on top of each other (24.12.2026)
function keepTheAutomaticLayout() {
	for (const table of filteredTables.value) {
		const saved = restaurantStore.tables.find((t) => t.name === table.name)
		if (!saved || (saved.pos_x === table.pos_x && saved.pos_y === table.pos_y)) continue
		restaurantStore.updateTablePosition(table.name, table.pos_x, table.pos_y, table.width, table.height)
	}
}

//// Neoffice — the room the plan shows: the last one shown, else the restaurant's default, else the first. A room already chosen
//// that still exists is kept. It was chosen once, after the network had answered (neoffice-maintenance#2163, see onMounted).
function chooseTheRoom() {
	if (selectedArea.value && areas.value.find((a) => a.name === selectedArea.value)) return
	// Restore last selected area, or default
	const savedArea = localStorage.getItem("pos_selected_area")
	if (savedArea && areas.value.find((a) => a.name === savedArea)) {
		selectedArea.value = savedArea
	} else if (
		restaurantStore.defaultArea &&
		areas.value.find((a) => a.name === restaurantStore.defaultArea)
	) {
		selectedArea.value = restaurantStore.defaultArea
	} else if (areas.value.length > 0) {
		selectedArea.value = areas.value[0].name
	}
}

onMounted(async () => {
	//// Neoffice — the plan draws at once what the store already holds, in ONE room, and reads the network after: the room used
	//// to be chosen only once the network had answered, and meanwhile the store's tables of every room were drawn on top of each
	//// other, on each return to the tables (neoffice-maintenance#2163)
	syncLocalTables()
	syncLocalStations()
	chooseTheRoom()
	syncLocalWalls()
	reopenWhatWasNotSaved()

	//// Neoffice — the tables are always read, for their latest places and orders; the cards, the menus, the options and the settings only once they are a minute old: a floor is shown again at every
	//// order validated and every table left, and it read all of them each time (27.12.2026)
	await restaurantStore.fetchFromNetwork({ seldomAfterMs: 60 * 1000 })
	//// Neoffice — a table opened before the site had answered: onUnmounted has run, and what would start below would never stop. Each floor left so went on reading the site at every change and
	//// every 30 seconds until the page was reloaded: up to 65 of them in one service, which slowed the site down, which left more of them (asked on 26.12.2026)
	if (left) return

	// Create local reactive copies
	syncLocalTables()
	syncLocalStations()

	//// Neoffice — the room chosen above is kept; chosen now when the store held none (the first opening of the plan)
	chooseTheRoom()

	// Load walls for initial area
	syncLocalWalls()

	showTheRoom()

	// Auto-layout tables that have no positions yet
	await nextTick()
	if (left) return //// Neoffice — see above
	autoLayoutTables()

	// Keyboard events for wall deletion
	document.addEventListener("keydown", onWallKeyDown)

	// Start restaurant status polling for card warnings
	restaurantStore.startStatusPolling()

	// Load runner + KDS + takeaway orders
	loadRunnerOrders()
	loadKdsOrders()
	if (restaurantStore.takeawayEnabled) restaurantStore.fetchTakeawayOrders()

	// Listen for realtime table updates via frappe.realtime socket
	floorSocket = window.frappe?.realtime || initSocket()
	if (floorSocket) {
		if (floorSocket.disconnected) floorSocket.connect()
		floorSocket.on("table_update", onTableUpdate)
		floorSocket.on("kds_update", onKdsUpdate)
		floorSocket.on("takeaway_update", onTakeawayUpdate)
		// A reservation taken, seated or cancelled elsewhere: « Soon » of the list (task 26)
		floorSocket.on("reservation_update", onReservationUpdate)
	}
	//// Neoffice — a signal that arrives while a phone sleeps or has no network is lost for good: the floor also reads again when the connection comes back, when the page is looked at again,
	//// and every 30 s (every 4 s while the connection is down), as the kitchen's screens do (asked on 20.12.2026: « les pads ne se rafraîchissent pas »)
	stopFollowingTheFloor = followLiveReading({ socket: floorSocket, events: [], read: readTheFloorAgain, everyMs: 30000 })

	// The list of the tables: its reservations, and the clock of its minutes (task 26)
	loadReservations()
	clockTimer = setInterval(() => {
		now.value = new Date()
	}, CLOCK_TICK_MS)
})

// The plan shown after the list: laid out now that it has its width (task 26, fix round 1)
watch(shownView, async (shown) => {
	if (shown !== "plan") return
	await nextTick()
	autoLayoutTables()
	showWhatStandsBeforeTheOrigin()
})

// Re-layout when switching areas
watch(wallOpacity, (val) => {
	if (selectedArea.value) {
		localStorage.setItem("pos_wall_opacity_" + selectedArea.value, val.toString())
	}
})

//// Neoffice — the view of a room, kept on this device: how it was moved and zoomed, and how far the plan went at the left and above when it was looked at
const viewOf = (area) => {
	try {
		return JSON.parse(localStorage.getItem(`pos_floor_pan_${area}`))
	} catch {
		return null
	}
}

function keepTheView() {
	const area = selectedArea.value
	if (!area) return
	localStorage.setItem(`pos_floor_pan_${area}`, JSON.stringify({ x: panX.value, y: panY.value, ...startOfThePlan(area) }))
	localStorage.setItem(`pos_floor_zoom_${area}`, zoomLevel.value.toString())
}

/** Where the plan of a room starts, in plan units: its origin, or what stands at its left and above it. */
function startOfThePlan(area) {
	const rows = [...localTables.value, ...localStations.value].filter((row) => row.area === area)
	const { walls } = restaurantStore.getFloorPlanWalls(area)
	return {
		left: Math.min(0, ...rows.map((row) => row.pos_x || 0), ...walls.flatMap((w) => [w.x1, w.x2])),
		top: Math.min(0, ...rows.map((row) => row.pos_y || 0), ...walls.flatMap((w) => [w.y1, w.y2])),
	}
}

/** The room as this device last saw it. */
function showTheRoom() {
	const area = selectedArea.value
	if (!area) return
	const areaZoom = parseFloat(localStorage.getItem(`pos_floor_zoom_${area}`))
	if (areaZoom && areaZoom >= ZOOM_MIN && areaZoom <= 2) zoomLevel.value = areaZoom
	const view = viewOf(area)
	panX.value = view?.x || 0
	panY.value = view?.y || 0
	showWhatStandsBeforeTheOrigin()
}

//// Neoffice — a plan that goes further to the left of its origin, or above it, than this device ever saw is shown whole: what stands there would be out of sight (23.12.2026). In a room reached
//// by its tab too, and on a device that kept its view from before a table was put there (24.12.2026).
function showWhatStandsBeforeTheOrigin() {
	const area = selectedArea.value
	if (!area) return
	const start = startOfThePlan(area)
	// Asked at each reading of the floor: a plan that starts at its origin costs nothing more
	if (!start.left && !start.top) return
	const seen = viewOf(area)
	// Put away behind the list, the plan has no size to fit it in: it is asked again when it is shown
	if (!canvasRef.value?.getBoundingClientRect().width) return
	if (start.left < (seen?.left || 0) || start.top < (seen?.top || 0)) fitToScreen()
}

/** What was just let go half out of the screen comes whole into sight: the plan slides by what is missing. */
function bringIntoSight(row) {
	const screen = canvasRef.value?.getBoundingClientRect()
	if (!screen?.width) return
	const margin = 12
	const missing = (start, size, room) => {
		if (start < margin) return margin - start
		// Never so far that its other side goes out
		return -Math.max(0, Math.min(start + size + margin - room, start - margin))
	}
	const zoom = zoomLevel.value
	panX.value += missing(panX.value + row.pos_x * zoom, (row.width || 100) * zoom, screen.width)
	panY.value += missing(panY.value + row.pos_y * zoom, (row.height || 100) * zoom, screen.height)
	keepTheView()
}

//// Neoffice — the plan left before saving (another page of the till, on a tablet the cart) opens again in its editor, on what was done (24.12.2026): it was drawn at places nobody had saved, as if
//// they were, and the next save of the plan wrote them.
function reopenWhatWasNotSaved() {
	if (!restaurantStore.hasUnsavedLayout?.()) return
	if (!canManageFloor.value) return restaurantStore.discardUnsavedLayout()
	isEditMode.value = true
	isDirty.value = true
}

watch(selectedArea, async (newArea, oldArea) => {
	// Save pan/zoom of previous area; how far its plan was seen does not change by leaving it
	if (oldArea) {
		localStorage.setItem(`pos_floor_pan_${oldArea}`, JSON.stringify({ ...viewOf(oldArea), x: panX.value, y: panY.value }))
	}
	// Save selected area for "back" navigation
	localStorage.setItem("pos_selected_area", newArea)
	syncLocalWalls()
	showTheRoom()
	await nextTick()
	autoLayoutTables()
})

// Warn user about unsaved changes
function onBeforeUnload(e) {
	if (isEditMode.value && isDirty.value) {
		e.preventDefault()
		e.returnValue = ""
	}
}
window.addEventListener("beforeunload", onBeforeUnload)

onUnmounted(() => {
	left = true //// Neoffice — see onMounted
	window.removeEventListener("beforeunload", onBeforeUnload)
	window.removeEventListener("resize", measureStationChips)
	lineObserver?.disconnect()
	stopListeningToTheMenu()
	letTheTapGo?.()
	if (floorSocket) {
		floorSocket.off("table_update", onTableUpdate)
		floorSocket.off("kds_update", onKdsUpdate)
		floorSocket.off("takeaway_update", onTakeawayUpdate)
		floorSocket.off("reservation_update", onReservationUpdate)
	}
	stopFollowingTheFloor?.()
	clearInterval(clockTimer)
	destroy()
	cleanupGestures()
	document.removeEventListener("keydown", onWallKeyDown)
	restaurantStore.stopStatusPolling()
})
</script>

<!-- //// Neoffice — the number of dishes waiting at a table, and the same number on its room's tab, GROWS AND SHRINKS with a ring that opens (product owner, 05.11.2026): it must be seen from the other side of the room, and from another room. Where motion is turned down, a still ring says the same. -->
<style scoped>
@keyframes floor-waiting-pulse {
	0%,
	100% {
		transform: scale(1);
		box-shadow: 0 0 0 0 rgba(245, 93, 26, 0.6);
	}
	50% {
		transform: scale(1.65);
		box-shadow: 0 0 0 6px rgba(245, 93, 26, 0);
	}
}
.floor-waiting-pulse {
	animation: floor-waiting-pulse 1.1s ease-in-out infinite;
	transform-origin: center;
}
@media (prefers-reduced-motion: reduce) {
	.floor-waiting-pulse {
		animation: none;
		outline: 2px solid #f55d1a;
		outline-offset: 1px;
	}
}
</style>

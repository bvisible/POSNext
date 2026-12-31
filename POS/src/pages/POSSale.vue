<!--
  BVISIBLE-FORK divergence markers vs upstream BrainWise-DEV/POSNext.
  Each line corresponds to a logical block of fork-specific change in this file.
  Grep the sha7 to find the originating commit via `git log`.
  //// align POS design with Neoffice theme and improve customer display — 87f168f + f23daab (+3 more)
  //// UX improvements - Complete Payment full-width, Pay on Account as disc… — 2584aa5 + 548757f
  //// Neoffice — the header's restaurant switch (5e5db36, 8aa35c2, 5959928) and its purge dialog are gone: the till's own POS Settings decide restaurant or counter
  //// Phase 1 restaurant module - header toggle, UI cleanup, multi-room tabs — 8aa35c2 + 5959928 (+2 more)
  //// remove footer height from max-height calc to use full viewport — c0bf6f8
  //// add search bar and grid/list toggle to restaurant card display — 8357bf8 + 9f4e85d (+15 more)
  //// right panel minimum width 450px (was 360/300) — 7e3f945
  //// auto-open edit dialog for zero-price items (gift cards) — 5dddc52
  //// modifier dialog opens correct item (findLast), remove deletes only on… — 7e1376a
  //// rounding total, tips visibility, cash quick amounts — 4fdb5df
  //// table only marked Occupied when draft invoice exists, not before — c7f6932 + 4df0caf (+5 more)
  //// rebrand: rename POS Next to Neopos — 771950b
  //// show remaining to collect in cart + payment dialog accounts for guest… — 214125e
  //// calculate discount on net total after pricing rules — 8e06bb9
  //// add GiftCardCreatedDialog and debug logging — 703f204 + 4239ea8
  //// Phase 4B - restaurant menus with course selection dialog — 9f4e85d + 4df0caf (+2 more)
  //// hide permanent card from schedule settings, add edit schedule link — 6b38498
  //// cash in/out from POS using Journal Entry Templates — 6c59863 + d08c57e (+3 more)
  //// Runner accepts both workflow last step and 'Ready' status (fixes Fren… — a0084ae
  //// improve UX for customer creation flow — 912ef09 + 5959928
  //// improve payment UX - table release debug, lighter processing overlay,… — 548757f + 4239ea8
  //// add email invoice functionality with PDF attachment — 4239ea8 + 548757f (+1 more)
  //// keep success dialog open after Print or Email actions — 39a70d1
  //// Implement Sales Order in Point of Sale (POS) system with cart, invoic… — a046b16
  //// replace JS confirm with proper Dialog for QR confirmation — f3affea + 34751a2 (+6 more)
  //// Neoffice — the QR button of a table shows its code at once: the confirmation Dialog above is gone, the click path is composables/useTableQR.js
  //// set tip account type to Income Account and French label — d08c57e + 6c59863 (+2 more)
  //// merge all restaurant enhancements - station groups, realtime cards, s… — 34ee11a
  //// use dynamic customer group and territory lookup for customer display — 185c3c5 + 912ef09 (+1 more)
  //// Merge upstream/develop into version-15 — c87d0e9
  //// apply color/name display to restaurant card view + fix image text — 6a4ff7b
  //// defer guest payment recording until Wallee confirms (no premature Pai… — 02f7445
  //// restaurant card system (carte de restaurant) — f239211 + c7696bb (+17 more)
  //// payment summary in Paid table dialog + real-time cart refresh on gues… — 34751a2 + e762830 (+4 more)
  //// use setter functions for posProfile/posOpeningShift to avoid const as… — b44f194
  //// Merge feature/erpnext-coupon-sync: coupon sync, gift cards, large cat… — 1ec3ead + 2aafa99 (+1 more)
  //// Merge upstream/develop: latest upstream features (brands filter, over… — 7604810
  //// reload server draft when returning to occupied table - shows existing… — c8f9a36 + c5208ba (+20 more)
  //// move station-item relation into Preparation Station child table, add… — 831857f + 34ee11a
  //// add dedicated price entry numpad dialog for zero-price items — 1ff2fba + f23daab (+1 more)
  //// Phase 4A - structured item modifiers with groups, options, and price… — 4df0caf + eabe35e (+1 more)
  //// replace all direct cartStore property assignments with $patch to prev… — dd33c2f
  //// pass tip_amount through full payment chain (PaymentDialog → POSSale →… — e9d1622 + 104959e (+2 more)
  //// use discount_amount instead of additional_discount_amount for gift ca… — b657e65
  //// payment = auto-validate + partial payment confirmation dialog — f295bbe + 2584aa5
  //// Implement initial POS Sale page with item selection, cart management,… — f2ad259
  //// skip local draft deletion in restaurant mode (drafts are server-side… — c89fb98
  //// release restaurant table to Empty after successful payment — 130a613 + 185c3c5 (+2 more)
  //// replace direct invoiceItems assignment with addItem loop to avoid con… — cdef734
  //// add provisional ticket print button in restaurant table view — 71050fa + 4fdb5df
-->
<template>
	<!--
		No height: 100vh here. The page fills whatever the host leaves it (see the
		flex chain in index.css), so chrome above POS — Frappe's navbar, a demo
		countdown banner — shortens the page instead of pushing its bottom off the
		screen. padding-bottom keeps POSFooter's fixed strip from sitting on top of
		the cart's Checkout button; the footer publishes its own height, so this
		follows if it is ever restyled.
	-->
	<!-- //// Neoffice — the page ground is the Design System neo-bg token (warm paper -->
	<!-- //// #f8f8f8), not upstream's hardcoded bg-gray-50, so the till sits on the same -->
	<!-- //// canvas as the rest of the suite (87f168fe, 2026-03-20 "align POS design -->
	<!-- //// with Neoffice theme and improve customer display"). Upstream develop's flex -->
	<!-- //// sizing is taken (no 100vh), but not the padding-bottom described just above: -->
	<!-- //// POSFooter was removed with the BrainWise branding (458d81a9), nothing to leave room for. -->
	<div
		class="flex flex-1 flex-col min-h-0 bg-[var(--neo-bg)] overflow-x-hidden"
	>
		<!-- Loading State -->
		<LoadingSpinner v-if="uiStore.isLoading" />

		<!-- //// Neoffice — full-screen overlay while the invoice is submitted. Upstream -->
		<!-- //// leaves the payment dialog up and the screen idle for the second or two the -->
		<!-- //// server takes, and a cashier who taps again gets a second submit. The -->
		<!-- //// payment dialog is now closed the instant submission starts and this spinner -->
		<!-- //// takes the screen instead (2584aa58, 2026-03-24 "UX improvements ... -->
		<!-- //// processing overlay with spinner"; lightened by 548757f7 the same day). -->
		<!-- Payment Processing Overlay -->
		<div
			v-if="isProcessingPayment"
			class="fixed inset-0 bg-white/50 dark:bg-gray-900/50 backdrop-blur-sm z-[400] flex flex-col items-center justify-center"
		>
			<div class="animate-spin rounded-full h-12 w-12 border-b-3 border-blue-500 mb-4"></div>
			<p class="text-lg font-medium text-gray-700 dark:text-gray-200">
				{{ __("Processing payment...") }}
			</p>
			<p class="text-sm text-gray-400 mt-1">{{ __("Please wait") }}</p>
		</div>

		<!-- //// Neoffice — an appointment opened from the desk is paid: the desk's agenda takes a few seconds to open, and the till says where it goes (23.12.2026) -->
		<div
			v-else-if="leavingForTheAgenda"
			data-test="leaving-for-the-agenda"
			role="status"
			class="fixed inset-0 z-[400] flex flex-col items-center justify-center"
		>
			<div class="animate-spin rounded-full h-12 w-12 border-b-3 border-blue-500 mb-4"></div>
			<p class="text-lg font-medium text-gray-700 dark:text-gray-200">
				{{ __("Back to the agenda…") }}
			</p>
		</div>

		<!-- Main App -->
		<template v-else>
			<!-- Header -->
			<!-- //// Neoffice — the header emits no restaurant event and takes no toggle prop: it has no -->
			<!-- //// restaurant switch any more. A till is a restaurant till or a counter till by its own POS -->
			<!-- //// Settings (the tick on the desk's POS Settings form, counted only where the site runs -->
			<!-- //// NeoResto: the mode the server sends is the effective one), a device switch is not wanted. -->
			<!-- //// The header only labels a restaurant till, from that mode (NeoResto lot 1, task 4). -->
			<!-- //// Neoffice — the till's CloudPRNT printer (its state on the printer button) and its cash -->
			<!-- //// drawer button reach the header through cloudPrntStore (maintenance#1935). The chip that asks for a touch to enable the floor alerts' sound is drawn by the header while the till has such a sound (Daniel, 01.11). -->
			<!-- //// Neoffice — agenda-url: a till that takes appointments is left for its agenda (23.12.2026) -->
			<POSHeader
				:may-leave="waiterLock.mayLeave.value"
				:agenda-url="agendaUrl"
				:current-time="shiftStore.currentTime"
				:shift-duration="shiftStore.shiftDuration"
				:has-open-shift="shiftStore.hasOpenShift"
				:profile-name="shiftStore.profileName"
				:user-name="userName"
				:user-image="userImage"
				:is-offline="offlineStore.isOffline"
				:is-syncing="offlineStore.isSyncing"
				:pending-invoices-count="offlineStore.totalPendingCount"
				:orders-to-send="ordersToSend.list.value.length"
				:sales-refused="offlineStore.refusedSalesCount"
				:is-any-dialog-open="uiStore.isAnyDialogOpen"
				:cache-syncing="itemStore.cacheSyncing"
				:cache-stats="itemStore.cacheStats"
				:stock-sync-active="isStockSyncActive"
				:is-refreshing="stockStore.refreshing"
				:silent-print-enabled="posSettingsStore.silentPrint"
				:qz-connected="qzConnected"
				:is-restaurant-mode="Boolean(restaurantStore.isEnabled)"
				:customer-display-enabled="posSettingsStore.enableCustomerDisplay"
				:floor-sound-on="Boolean(restaurantStore.isEnabled) && floorNotices.soundOn"
				:cloud-printer-label="cloudPrntStore.receiptPrinter?.label || ''"
				:cloud-printer-status="cloudPrntStore.printerStatus || ''"
				:drawer-available="cloudPrntStore.drawerAvailable"
				:printer-troubles="cloudPrntStore.troubles"
				@drawer-click="showCashDrawer = true"
				@no-more-drawer="noMoreDrawer"
				@sync-click="handleSyncClick"
				@printer-click="openHistoryDialog"
				@refresh-click="handleRefresh"
				@clear-cache="handleClearCache"
				@logout="uiStore.showLogoutDialog = true"
			>
				<template #menu-items>
					<button
						v-if="shiftStore.hasOpenShift"
						@click="uiStore.showOpenShiftDialog = true"
						class="w-full text-start px-4 py-2.5 text-sm text-gray-700 hover:bg-blue-50 flex items-center gap-3 transition-colors"
					>
						<svg
							class="w-5 h-5 text-blue-600"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
							/>
						</svg>
						<span>{{ __("View Shift") }}</span>
					</button>
					<!-- //// Neoffice — the cash drawer from the menu too: the header button is hidden on a -->
					<!-- //// phone-sized screen (maintenance#1935). -->
					<button
						v-if="shiftStore.hasOpenShift && cloudPrntStore.drawerAvailable"
						@click="showCashDrawer = true"
						class="w-full text-start px-4 py-2.5 text-sm text-gray-700 hover:bg-orange-50 flex items-center gap-3 transition-colors"
					>
						<svg
							class="w-5 h-5 text-orange-600"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M3 10h18v9a1 1 0 01-1 1H4a1 1 0 01-1-1v-9zm2-5h14l2 5H3l2-5zm5 9h4"
							/>
						</svg>
						<span>{{ __("Open the cash drawer") }}</span>
					</button>
					<button
						v-if="canAccessShiftActions"
						@click="openDraftDialog"
						class="w-full text-start px-4 py-2.5 text-sm text-gray-700 hover:bg-purple-50 flex items-center gap-3 transition-colors relative"
					>
						<svg
							class="w-5 h-5 text-purple-600"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
							/>
						</svg>
						<span>{{ __("Draft Invoices") }}</span>
						<span
							v-if="draftsStore.draftsCount > 0"
							class="ms-auto text-xs bg-purple-600 text-white px-1.5 py-0.5 rounded-full"
						>
							{{ draftsStore.draftsCount }}
						</span>
					</button>
					<button
						v-if="canAccessShiftActions"
						@click="openHistoryDialog"
						class="w-full text-start px-4 py-2.5 text-sm text-gray-700 hover:bg-indigo-50 flex items-center gap-3 transition-colors"
					>
						<svg
							class="w-5 h-5 text-indigo-600"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
							/>
						</svg>
						<span>{{ __("Invoice History") }}</span>
					</button>
					<button
						@click="navigateToShiftHistory"
						class="w-full text-start px-4 py-2.5 text-sm text-gray-700 hover:bg-indigo-50 flex items-center gap-3 transition-colors"
					>
						<svg
							class="w-5 h-5 text-indigo-600"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"
							/>
						</svg>
						<span>{{ __("Shift History") }}</span>
					</button>
					<button
						v-if="offlineStore.pendingInvoicesCount > 0"
						@click="
							uiStore.showOfflineInvoicesDialog = true;
							offlineStore.loadPendingInvoices();
						"
						class="w-full text-start px-4 py-2.5 text-sm text-gray-700 hover:bg-orange-50 flex items-center gap-3 transition-colors relative"
					>
						<svg
							class="w-5 h-5 text-orange-600"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
							/>
						</svg>
						<span>{{ __("Offline Invoices") }}</span>
						<span
							class="ms-auto text-xs bg-orange-600 text-white px-1.5 py-0.5 rounded-full"
						>
							{{ offlineStore.pendingInvoicesCount }}
						</span>
					</button>
					<button
						v-if="canRecordPosExpense"
						@click="openExpenseDialog"
						class="w-full text-start px-4 py-2.5 text-sm text-gray-700 hover:bg-amber-50 flex items-center gap-3 transition-colors"
					>
						<svg
							class="w-5 h-5 text-amber-600"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z"
							/>
						</svg>
						<span>{{ __("POS Expense") }}</span>
					</button>
					<!-- //// Neoffice — only where the till allows returns (« Allow returns », bvisible/neoffice-maintenance#3063, decision of 01.12.2026) -->
					<button
						v-if="canAccessShiftActions && settingsStore.allowReturn"
						@click="openReturnDialog"
						class="w-full text-start px-4 py-2.5 text-sm text-gray-700 hover:bg-red-50 flex items-center gap-3 transition-colors"
					>
						<svg
							class="w-5 h-5 text-red-600"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6"
							/>
						</svg>
						<span>{{ __("Return Invoice") }}</span>
					</button>
					<button
						v-if="canAccessShiftActions && canSwitchToDesk"
						@click="switchToDesk"
						class="w-full text-start px-4 py-2.5 text-sm text-gray-700 hover:bg-emerald-50 flex items-center gap-3 transition-colors"
					>
						<svg
							class="w-5 h-5 text-emerald-600"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M3 7h18M3 12h18M3 17h18"
							/>
						</svg>
						<span>{{ __("Switch To Desk") }}</span>
					</button>
					<!-- //// Neoffice — added: where the cashier reads the keyboard shortcuts. A Mac keyboard -->
					<!-- //// sends the F-keys to the system, so the till has shortcuts that need no function key. -->
					<button
						@click="showShortcutsDialog = true"
						class="w-full text-start px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-3 transition-colors"
					>
						<svg
							class="w-5 h-5 text-gray-600"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M4 5h16a2 2 0 012 2v10a2 2 0 01-2 2H4a2 2 0 01-2-2V7a2 2 0 012-2zM6 9h.01M10 9h.01M14 9h.01M18 9h.01M8 13h.01M12 13h.01M16 13h.01M7 16h10"
							/>
						</svg>
						<span>{{ __("Keyboard shortcuts") }}</span>
					</button>
					<!-- //// Neoffice — added: « Contact support » (19.12). Opens the theme's support window (a question by e-mail, or remote -->
					<!-- //// assistance for someone already in touch with the support team). Upstream has no such entry. Shown only once the -->
					<!-- //// theme's assistance client is loaded (desk users, loadNeoAssist in main.js): a till account without desk access never -->
					<!-- //// sees it. The slot is read when the menu opens, so the client may arrive after the till did. -->
					<button
						v-if="supportAvailable()"
						@click="openSupport()"
						class="w-full text-start px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-3 transition-colors"
					>
						<svg
							class="w-5 h-5 text-gray-600"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M18.364 5.636l-3.536 3.536m0 5.656l3.536 3.536M9.172 9.172L5.636 5.636m3.536 9.192l-3.536 3.536M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-5 0a4 4 0 11-8 0 4 4 0 018 0z"
							/>
						</svg>
						<span>{{ __("Contact support") }}</span>
					</button>
					<hr class="my-1 border-gray-100" />
					<!-- //// Neoffice — the entries of the lock (NeoResto lot 1, product owner, 01.11.2026): "Lock" (at once, whatever the auto-lock -->
					<!-- //// setting says; it replaces upstream's "Lock Screen" button, which called lock() directly), "Set my till code" and -->
					<!-- //// "Remove my code". The dialog they open is mounted below, outside this menu, which closes on every click. -->
					<TillLockMenuItems />
					<!-- //// Neoffice — « Install the app » in the user's menu (kitchen test, 01.11): the install badge stands in the items view only, so a waiter on the tables never saw the offer. Shown on a phone or a tablet, or wherever the browser sent its invitation, and not once the app is installed. -->
					<button
						v-if="canInstallTheApp"
						type="button"
						data-test="install-the-app"
						@click="installTheApp()"
						class="w-full text-start px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-3 transition-colors"
					>
						<!-- //// Neoffice — the icon of the "Install the app" entry: a grey download arrow, hidden from screen readers (the label says it) -->
						<svg
							class="w-5 h-5 text-gray-600"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
							aria-hidden="true"
						>
							<!-- //// Neoffice — the download arrow of the "Install the app" entry -->
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M12 4v12m0 0l-4-4m4 4l4-4"
							/>
						</svg>
						<!-- //// Neoffice — the label of the entry that installs the app -->
						<span>{{ __("Install the app") }}</span>
					</button>
				</template>
				<template #additional-actions>
					<button
						v-if="canAccessShiftActions"
						@click="handleCloseShift()"
						class="w-full text-start px-4 py-2.5 text-sm text-gray-700 hover:bg-orange-50 flex items-center gap-3 transition-colors"
					>
						<svg
							class="w-5 h-5 text-orange-600"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
							/>
						</svg>
						<span>{{ __("Close Shift") }}</span>
					</button>
				</template>
			</POSHeader>

			<UnsettledCheckoutBanner
				v-if="shiftStore.hasOpenShift"
				:pos-profile="shiftStore.profileName"
				:is-offline="offlineStore.isOffline"
				:currency="shiftStore.profileCurrency"
			/>

			<!-- //// Neoffice — the notices of a guest who orders or pays from the QR code of a table (NeoResto lot 1, Daniel, 01.11: « regarde comment la caisse sommelier reçoit l'info (popup et autre) »). They stand in the page's -->
			<!-- //// column between the header and the work, never over the cart or the floor, and draw nothing when there is none. « View table » opens the table the way a tap in the list does (composables/useSeeFloorNotice). -->
			<FloorNotices
				v-if="restaurantStore.isEnabled"
				:notices="floorNotices.notices"
				:label-of="restaurantStore.tableLabel"
				:open-table="cartStore.restaurantTable?.name || ''"
				@see="seeFloorNotice"
				@dismiss="floorNotices.dismiss"
			/>

			<!-- //// Neoffice — what waits at the stations whose screen opens over the till, and that panel itself (NeoResto lot 1, Daniel, 17.12.2026). Not on a phone: it has no kitchen access (06.11.2026). -->
			<StationAlerts
				v-if="restaurantStore.isEnabled && !phoneLayout"
				:on-the-floor="!cartStore.restaurantTable && !cartStore.isTakeaway"
			/>

			<!-- Main Content: Responsive Layout -->
			<div
				v-if="shiftStore.hasOpenShift"
				class="flex-1 min-h-0 flex overflow-hidden relative"
			>
				<!-- Icon-Only Management Slider - Always Visible -->
				<!-- //// Neoffice — the rail's appointments entry: shown on a till whose tick is on, open while the middle column shows them, with the count still to collect (NeoSalon, lot G4). -->
				<ManagementSlider
					:can-access-product-management="canAccessProductManagement"
					:appointments-enabled="appointmentsOffered"
					:appointments-open="appointmentsShown"
					:appointments-to-collect="appointmentsStore.toCollectCount"
					@menu-clicked="handleManagementMenuClick"
				/>

				<!-- Main Content Container -->
				<div
					ref="containerRef"
					class="flex-1 flex flex-col lg:flex-row overflow-hidden relative"
				>
					<!-- Mobile Tab Navigation -->
					<div
						class="lg:hidden bg-white border-b border-gray-200 flex shadow-sm sticky top-0 z-[100]"
					>
						<!-- //// Neoffice — with appointments, the Items tab shows the items only: the appointments have their own tab next to it (NeoSalon, lot G4). -->
						<button
							@click="
								showAppointments = false;
								handleTabSwitch('items');
							"
							:class="[
								'flex-1 px-3 py-3 text-sm font-semibold transition-[color,background-color,border-color] duration-100 relative touch-manipulation',
								uiStore.mobileActiveTab === 'items' && !appointmentsShown
									? 'text-blue-600 border-b-3 border-blue-600 bg-blue-50'
									: 'text-gray-600 hover:text-gray-800 hover:bg-gray-50 active:bg-gray-100',
							]"
							:aria-label="__('View items')"
							:aria-selected="uiStore.mobileActiveTab === 'items' && !appointmentsShown"
							role="tab"
						>
							<div class="flex items-center justify-center gap-1.5">
								<svg
									class="w-5 h-5"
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
								<span>{{ __("Items") }}</span>
							</div>
						</button>
						<!-- //// Neoffice — the phone's third tab: the day's appointments, with the count still to collect (NeoSalon, lot G4, canvas « Rendez-vous 4 »). -->
						<button
							v-if="appointmentsOffered"
							data-test="tab-appointments"
							@click="
								showAppointments = true;
								handleTabSwitch('items');
							"
							:class="[
								'flex-1 px-3 py-3 text-sm font-semibold transition-[color,background-color,border-color] duration-100 relative touch-manipulation',
								uiStore.mobileActiveTab === 'items' && appointmentsShown
									? 'text-blue-600 border-b-3 border-blue-600 bg-blue-50'
									: 'text-gray-600 hover:text-gray-800 hover:bg-gray-50 active:bg-gray-100',
							]"
							:aria-label="__('View the agenda')"
							:aria-selected="uiStore.mobileActiveTab === 'items' && appointmentsShown"
							role="tab"
						>
							<div class="flex items-center justify-center gap-1.5">
								<!-- //// Neoffice — the label stays on one line and the icon gives way on a narrow phone: « Rendez-vous » and its count broke over two lines in a third of 375 px -->
								<svg class="w-5 h-5 hidden min-[400px]:block" fill="none" stroke="currentColor" viewBox="0 0 24 24">
									<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3M4 11h16M5 5h14a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1z" />
								</svg>
								<!-- //// Neoffice — see the block marker above: label stays on one line. The rail's word: « Agenda » (23.12.2026) -->
								<span class="whitespace-nowrap">{{ __("Agenda", null, "Schedule") }}</span>
								<span
									v-if="appointmentsStore.toCollectCount > 0"
									class="bg-blue-600 text-white text-[10px] font-bold rounded-full min-w-[20px] h-5 px-1.5 flex items-center justify-center shadow-sm"
								>
									{{ appointmentsStore.toCollectCount }}
								</span>
							</div>
						</button>
						<button
							@click="handleTabSwitch('cart')"
							:class="[
								'flex-1 px-3 py-3 text-sm font-semibold transition-[color,background-color,border-color] duration-100 relative touch-manipulation',
								uiStore.mobileActiveTab === 'cart'
									? 'text-blue-600 border-b-3 border-blue-600 bg-blue-50'
									: 'text-gray-600 hover:text-gray-800 hover:bg-gray-50 active:bg-gray-100',
							]"
							:aria-label="__('View cart')"
							:aria-selected="uiStore.mobileActiveTab === 'cart'"
							role="tab"
						>
							<div class="flex items-center justify-center gap-1.5">
								<svg
									class="w-5 h-5"
									fill="none"
									stroke="currentColor"
									viewBox="0 0 24 24"
								>
									<path
										stroke-linecap="round"
										stroke-linejoin="round"
										stroke-width="2"
										d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"
									/>
								</svg>
								<span>{{ __("Cart") }}</span>
								<span
									v-if="cartStore.itemCount > 0"
									class="bg-blue-600 text-white text-[10px] font-bold rounded-full min-w-[20px] h-5 px-1.5 flex items-center justify-center shadow-sm"
								>
									{{ cartStore.itemCount }}
								</span>
							</div>
						</button>
					</div>

					<!-- Left: Items Selector (Desktop) / Tab Content (Mobile) -->
					<!-- //// Neoffice — its width and its growth follow `layout` (tillLayout): the agenda open on a desktop takes the whole width (NeoSalon B', 16.11.2026) -->
					<keep-alive>
						<div
							v-if="uiStore.isDesktop || uiStore.mobileActiveTab === 'items'"
							:style="{
								width: layout.leftWidth,
							}"
							:class="[
								'flex flex-col bg-white overflow-hidden',
								layout.leftGrows ? 'flex-1' : 'flex-shrink-0',
							]"
							style="contain: layout style paint"
						>
							<!-- //// Neoffice — ▼▼▼ ~290 lines with no upstream counterpart: everything the -->
							<!-- //// left pane becomes in restaurant mode. Upstream POSNext always shows the -->
							<!-- //// item grid; a restaurant starts from the room. With no table picked we -->
							<!-- //// render the floor plan (0ebfda03 2026-03-20 "Phase 2 - visual floor plan -->
							<!-- //// editor", 8aa35c29 multi-room tabs), and once a table or a takeaway ticket -->
							<!-- //// is open (80c90631 2026-03-26) a banner, then the carte instead of the raw -->
							<!-- //// catalogue: cards, categories, grid/list, search, menus and per-item -->
							<!-- //// colours and images (f2392119 2026-03-22 "restaurant card system", -->
							<!-- //// c56eed4f + e172bdba + bd1794bb + 8357bf87 + af6d76d2 2026-03-22, 6a4ff7b3 -->
							<!-- //// 2026-03-25, d526332f 2026-03-27 permanent card, 9f4e85df 2026-03-21 -->
							<!-- //// menus), plus the QR self-ordering button (c5208ba7 2026-03-28, now in the -->
							<!-- //// banner of the table) and the guest-paid state (02f74451 2026-03-31). -->
							<!-- //// Returning to an occupied table -->
							<!-- //// reloads the SERVER draft, not a local one (c8f9a36c 2026-03-21). -->
							<!-- Restaurant Mode: Table Selector -->
							<template
								v-if="
									restaurantStore.isEnabled &&
									!cartStore.restaurantTable &&
									!cartStore.isTakeaway
								"
							>
								<!-- //// Neoffice — a phone's tables open on their list, whose top names the user and reads the site's clock, and a table's QR code is asked for from the floor (NeoResto lot 1, task 26): handleShowTableQR -->
								<FloorPlanEditor
									:station-waiting="stationWatch.waiting"
									@open-station="stationWatch.openPanel"
									:user-name="userName"
									:site-timezone="bootstrapStore.data?.system_timezone || ''"
									@table-selected="handleTableSelected"
									@load-table-draft="handleLoadTableDraft"
									@load-server-draft="handleLoadServerDraft"
									@start-takeaway="handleStartTakeaway"
									@cleaning-table-clicked="handleCleaningTableClicked"
									@show-table-qr="handleShowTableQR"
								/>
							</template>

							<!-- Normal Mode or Table Selected: Items Selector -->
							<template v-else>
								<!-- //// Neoffice — the banner of the open table is TableHeaderBar: the name, the lines, the kitchen status and, on the right, -->
								<!-- //// the QR button of the table beside "Back" — always in view, a 44 px target, at every width. The QR button used to sit -->
								<!-- //// at the right end of the row of the cards below, where a few cards pushed it off a phone's screen (NeoResto lot 1). -->
								<!-- Restaurant table / takeaway banner -->
								<!-- //// Neoffice — the title says « Table 5.2 · Dupont » once the table has a second group, « Table 5 » while it has one (NeoResto lot 1, notes: utils/tableNotes) -->
								<TableHeaderBar
									v-if="
										restaurantStore.isEnabled &&
										(cartStore.restaurantTable || cartStore.isTakeaway)
									"
									:title="
										cartStore.isTakeaway
											? cartStore.takeawayNumber
											: (notes.label.value || cartStore.restaurantTable?.table_name)
									"
									:is-takeaway="cartStore.isTakeaway"
									:item-count="cartStore.invoiceItems.length"
									:kds-status="cartStore.kdsStatus"
									:kds-status-label="cartStore.keptOrder ? '' : kitchenStatusLabel(cartStore.kdsStatus)"
									:show-qr="
										Boolean(
											restaurantStore.restaurantSettings.enable_qr_ordering &&
												cartStore.restaurantTable
										)
									"
									:covers="cartStore.restaurantCovers"
									:seats="Number(cartStore.restaurantTable?.capacity) || null"
									:beeper="cartStore.restaurantBeeper"
									:show-beeper="beeper.enabled.value"
									@qr="handleQRButtonClick"
									@back="closeTable"
									@covers="covers.ask('change')"
									@beeper="beeper.ask('change')"
									:can-add-note="notes.showAddGroup.value"
									:can-move-table="moveTable.canMove.value"
									@move-table="moveTable.ask"
									@add-note="notes.add"
									:can-name="notes.showName.value"
									@name="notes.askName"
								>
									<!-- //// Neoffice — where the order comes from when it is not from the server: not sent yet, or read before the network was cut (24.12.2026) -->
									<template v-if="cartStore.keptOrder || cartStore.readFromTheDevice" #place><OrderPlaceChip /></template>
									<!-- //// Neoffice — the groups of the table, `[.1 Dupont] [.2] [＋]`, in a thin row under the bar, from two notes on; the bar hands over its width so that a wide pane adds a caption (people and total) under each pill (NeoResto lot 1, notes) -->
									<template v-if="notes.showPills.value" #notes="{ wide }">
										<TableNotePills
											:pills="notes.pills.value"
											:can-add="notes.canAdd.value"
											:caption="wide"
											:currency="shiftStore.profileCurrency"
											:busy="notes.busy.value"
											@select="notes.select"
											@add="notes.add"
											@rename="notes.askName"
										/>
									</template>
									<!-- //// Neoffice — the counter of portions per course against the people seated: a thin row under the bar, only while the number is set and a course has a line (NeoResto lot 1, covers) -->
									<template v-if="covers.chips.value.length > 0" #counter>
										<CoverCounter :chips="covers.chips.value" />
									</template>
									<!-- //// Neoffice — the buttons of the cards are in the bar itself, beside the name on a wide pane (NeoResto lot 1, product owner, 03.11.2026: « fusionner le bandeau et la ligne des cartes ») -->
									<template v-if="restaurantStore.shownCards.length > 0 || restaurantStore.servedMenus.length > 0" #middle>
										<!-- //// Neoffice — the row of card buttons is a component since NeoResto lot 1, task 25: it marks the cards opened by hand and ends with the « ⋯ » that fetches a card the opening hours keep off the till. -->
										<RestaurantCardTabs
											:cards="restaurantStore.shownCards"
											:selected="menusShown ? null : selectedCard"
											@select="selectCard($event)"
											@close-card="restaurantStore.closeCardOpenedByHand($event)"
										>
											<!-- //// Neoffice — the menus of the restaurant, a tab of their own ahead of the cards: they are on no card any more (22.12.2026) -->
											<template #leading>
												<RestaurantMenusTab
													:menus="restaurantStore.servedMenus"
													:open="menusShown"
													:format-price="formatCurrency"
													@pick="openMenu"
													@toggle="menusOpen = !menusOpen"
												/>
											</template>
										</RestaurantCardTabs>
									</template>
								</TableHeaderBar>

								<!-- Restaurant Card Display (replaces items grid when cards are active) -->
								<!-- //// Neoffice — the cards on the till are the store's shownCards: those of the hours, and the ones a -->
								<!-- //// cashier opened by hand (NeoResto lot 1, task 25). -->
								<div
									v-if="
										restaurantStore.isEnabled &&
										(restaurantStore.shownCards.length > 0 || menusShown) &&
										(cartStore.restaurantTable || cartStore.isTakeaway)
									"
									class="flex flex-col flex-1 min-h-0 overflow-hidden"
								>
									<!-- //// Neoffice — the list of the menus takes the card's place while their tab is open (22.12.2026) -->
									<div v-if="menusShown" class="flex-1 overflow-y-auto p-1.5 sm:p-3" style="background-color: var(--neo-bg)">
										<RestaurantMenuGrid :menus="restaurantStore.servedMenus" :format-price="formatCurrency" @pick="openMenu" />
									</div>
									<template v-else>
									<!-- Category sub-filters -->
									<!-- //// Neoffice — families sized/shaped like a card button (2d9d148 "feat(restaurant-till): three lines above the dishes instead of four, the families as big as a card button; the editor's menu rows say their name and price") -->
									<CardFamilyChips
										:families="cardCategoryChips"
										:selected="selectedCardCategory"
										@select="selectedCardCategory = $event"
									>
										<!-- //// Neoffice — no menu button ahead of the families any more: the menus have their own tab (22.12.2026) -->
										<template #aside>
											<CardSearchBar v-model:query="cardSearchQuery" v-model:view="cardViewMode" />
										</template>
									</CardFamilyChips>
									<!-- //// Neoffice — the sub-categories of the category chosen, one level under its chip (NeoResto lot 1, product owner, 03.11.2026): « Boissons » then « Bières », « Vins blancs »… -->
									<CardFamilyChips
										v-if="cardSubcategories.length > 0"
										level="sub"
										:families="cardSubcategories"
										:selected="selectedCardSub"
										@select="selectedCardSub = $event"
									/>
									<!-- Items display -->
									<!-- //// Neoffice — not drawn while the phone's order screen covers it (NeoResto lot 1, task 27, -->
									<!-- //// fix round 1): mounted underneath, the card loaded every picture for nobody to see. -->
									<div
										v-if="!phoneOrderShown"
										class="flex-1 overflow-y-auto p-1.5 sm:p-3"
										style="background-color: var(--neo-bg)"
									>
										<!-- Grid view -->
										<!-- //// Neoffice — the card's grid is a component of its own since its number of tiles per row became the -->
										<!-- //// till's setting (POS Settings.tiles_per_row, NeoResto lot 1, task 13): same tiles, same clicks. -->
										<RestaurantCardGrid
											v-if="cardViewMode === 'grid'"
											:groups="filteredCardGroups"
											:show-categories="!selectedCardCategory"
											:show-subcategories="!selectedCardSub"
											:tiles-per-row="posSettingsStore.settings.tiles_per_row"
											:tile-height="posSettingsStore.settings.tile_height"
											:pictures="settingIsOn(posSettingsStore.settings.till_card_pictures)"
											:colors="settingIsOn(posSettingsStore.settings.tile_colors)"
											:stock-of="getCardItemStock"
											:counted-by="isCountedByPortions"
											:grey-out="greyOutSoldOut"
											:format-price="formatCurrency"
											@pick="handleCardItemClick"
											@add-portions="openAddPortions"
										/>

										<!-- List view -->
										<template v-else>
											<template
												v-for="(group, gi) in filteredCardGroups"
												:key="'l' + gi"
											>
												<!-- //// Neoffice — a category row may be a sub-category one level under; skip the category header when the row only holds a sub-category (7830619 "feat(restaurant): a card has sub-categories, the editor's rows say what they hold, and the item panel gives its family's colour back") -->
												<div
													v-if="group.category && !selectedCardCategory && !group.subcategory"
													class="bg-white border-b border-gray-200 px-3 py-1.5 mt-3 first:mt-0 rounded-t-lg"
												>
													<h3
														class="text-[10px] font-bold text-gray-400 uppercase tracking-wider"
													>
														{{ group.category }}
													</h3>
												</div>
												<!-- //// Neoffice — sub-headings row for sub-categories, one level under the card's categories (7830619 "feat(restaurant): a card has sub-categories, the editor's rows say what they hold, and the item panel gives its family's colour back") -->
												<div
													v-if="group.subcategory && !selectedCardSub"
													class="px-3 py-1 mt-2 text-xs font-semibold text-gray-600 bg-white border-b border-gray-100"
												>
													{{ group.subcategory }}
												</div>
												<!-- //// Neoffice — a row is a dish: the menus are on no card (22.12.2026) -->
												<div
													v-for="(li_item, li) in group.items"
													:key="li"
													@click="handleCardItemClick(li_item)"
													:class="[
														'flex items-center gap-3 px-2 py-2 border-b border-gray-100 transition-colors',
														isCardItemOutOfStock(li_item)
															? 'opacity-50 cursor-not-allowed'
															: 'hover:bg-blue-50 cursor-pointer',
													]"
												>
													<div class="relative flex-shrink-0">
														<img
															v-if="li_item.image"
															:src="li_item.image"
															class="w-10 h-10 rounded-lg object-cover"
														/>
														<div
															v-else
															class="w-10 h-10 rounded-lg flex items-center justify-center"
															:style="getCardItemBgStyle(li_item)"
														>
															<!-- //// Neoffice — the dish's name: no menu glyph, no menu here (22.12.2026) -->
															<span
																class="text-[7px] font-bold leading-tight text-center px-0.5"
																:class="
																	li_item.custom_color &&
																	!isLightColor(
																		li_item.custom_color
																	)
																		? 'text-white'
																		: 'text-gray-500'
																"
															>
																{{
																	(
																		li_item.item_name ||
																		li_item.label ||
																		""
																	).substring(0, 6)
																}}
															</span>
														</div>
														<span
															v-if="
																getCardItemStock(li_item) !== null
															"
															:class="[
																'absolute -top-1.5 -end-1.5 rounded-md shadow-sm z-10',
																'px-1.5 py-0.5 text-[9px] font-bold',
																'border border-white',
																getStockStatus(
																	getCardItemStock(li_item)
																).color,
																getStockStatus(
																	getCardItemStock(li_item)
																).textColor,
															]"
														>
															{{
																Math.floor(
																	getCardItemStock(li_item)
																)
															}}
														</span>
													</div>
													<div class="flex-1 min-w-0">
														<p
															class="text-xs font-semibold text-gray-900 truncate"
														>
															<!-- //// Neoffice — the dish's name, with no « Menu » tag under it (22.12.2026) -->
															{{
																li_item.item_name ||
																li_item.label
															}}
														</p>
													</div>
													<!-- //// Neoffice — one colour of price: no menu among the dishes (22.12.2026) -->
													<span
														class="text-xs font-bold flex-shrink-0 text-blue-600"
														>{{
															formatCurrency(
																li_item.price ||
																	li_item.default_price ||
																	0
															)
														}}</span
													>
												</div>
											</template>
										</template>
									</div>
									<!-- //// Neoffice — end of the card, which the list of the menus takes the place of (22.12.2026) -->
									</template>
								</div>

								<!-- Items Selector (default view, hidden when card is active) -->
								<!-- //// Neoffice — shownCards, like the row of cards above (NeoResto lot 1, task 25). -->
								<!-- //// Neoffice — the day's appointments take the items' place while the rail's entry is open (NeoSalon, lot G4). -->
								<ItemsSelector
									v-if="
										!appointmentsShown &&
										!(
											restaurantStore.isEnabled &&
											(restaurantStore.shownCards.length > 0 || menusShown) &&
											(cartStore.restaurantTable || cartStore.isTakeaway)
										)
									"
									ref="itemsSelectorRef"
									:pos-profile="shiftStore.profileName"
									:cart-items="cartStore.invoiceItems"
									:currency="shiftStore.profileCurrency"
									:may-add-product="canAccessProductManagement"
									@item-selected="handleItemSelected"
									@add-product="addFirstProduct"
								/>
								<!-- //// Neoffice — the agenda of a salon in the middle column: one column per person, a touch opens an appointment's sheet (NeoSalon, lot G4). -->
								<!-- //// Neoffice — an appointment dropped on another person or hour opens « Move » on what the drop proposes (NeoSalon B', 16.11.2026) -->
								<SalonAgenda
									v-if="appointmentsShown"
									@new-appointment="openNewAppointment"
									@move-to="openMoveAppointmentTo"
								/>
								<!-- //// Neoffice — the sheet's "Repeat" gesture opens the repeat-booking dialog, below (c729537 "feat(appointments): « Repeat this appointment » at the till"). -->
								<!-- //// Neoffice — on a phone the sheet covers the agenda; on a desktop it takes the cart's place on the right, below (layout, NeoSalon B', 16.11.2026) -->
								<AppointmentSheet
									v-if="layout.sheet === 'cover'"
									:appointment="appointmentsStore.selected"
									class="absolute inset-0 z-20"
									@close="appointmentsStore.select(null)"
									@collect="collectAppointment"
									@move="openMoveAppointment"
									@cancel="openCancelAppointment"
									@repeat="openRepeatAppointment"
								/>
							</template>
							<!-- //// Neoffice — ▲▲▲ end of the restaurant left-pane region opened at the -->
							<!-- //// "Restaurant Mode: Table Selector" marker above. -->
						</div>
					</keep-alive>

					<!-- Draggable Divider (Desktop Only) -->
					<!-- //// Neoffice — no divider while the agenda takes the whole width (layout, NeoSalon B', 16.11.2026) -->
					<div
						v-if="uiStore.isDesktop && layout.divider"
						ref="dividerRef"
						role="separator"
						aria-orientation="vertical"
						@pointerdown="startResize"
						class="w-1 bg-gray-200 hover:bg-blue-400 cursor-col-resize relative flex-shrink-0 transition-[background-color] duration-100 hidden lg:block"
						:class="{
							'bg-blue-500': uiStore.isResizing,
							'pointer-events-none opacity-0': uiStore.isAnyDialogOpen,
							'z-[1]': !uiStore.isAnyDialogOpen,
						}"
					>
						<div
							class="absolute inset-y-0 -left-2 -right-2"
							style="cursor: col-resize"
						></div>
						<div
							class="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 w-1 h-12 bg-gray-400 rounded-full"
							:class="{
								'bg-blue-600': uiStore.isResizing,
								'bg-blue-500': !uiStore.isResizing,
							}"
							style="transition: background-color 0.1s ease; opacity: 0.8"
						></div>
					</div>

					<!-- Right: Invoice Cart (Desktop) / Tab Content (Mobile) -->
					<!-- //// Neoffice — min-width on the style= attribute of the div below raised -->
					<!-- //// 300px -> 450px: the cart now carries table, KDS and modifier badges and -->
					<!-- //// no longer fits in upstream's width (7e3f9458, 2026-03-31 "right panel -->
					<!-- //// minimum width 450px (was 360/300)"). Marker sits above keep-alive, not -->
					<!-- //// inside it: a comment child would make KeepAlive see two children. -->
					<!-- //// Neoffice — the 450px minimum becomes `min(450px, 100%)` (kitchen test, 01.11): on a 375px phone the cart tab was -->
					<!-- //// forced 75px wider than the screen, so the prices, the coupon button and the bin were cut off at the right. A -->
					<!-- //// desktop panel still gets its 450px (its container is wider), a phone gets the width it has. -->
					<keep-alive>
						<!-- //// Neoffice — the cart is hidden while the agenda is open on a desktop; « Encaisser » closes the agenda and brings it back (layout, NeoSalon B', 16.11.2026) -->
						<div
							v-if="layout.cart"
							:class="[
								'flex flex-col bg-gray-50 overflow-hidden',
								uiStore.isDesktop ? 'flex-1' : 'flex-1',
							]"
							style="min-width: min(450px, 100%); contain: layout style paint"
						>
							<!-- //// Neoffice — the appointment this cart was taken from, said above the cart (NeoSalon, step 2, lot G4); the sheet of an open appointment opens over the agenda since 16.11.2026 (B'). -->
							<AppointmentBanner />
							<!-- //// Neoffice — two divergences inside this opening tag (no HTML comment can -->
							<!-- //// sit between attributes, so they are listed here): -->
							<!-- ////   :grand-total / :rounding-adjustment — CHF has a 0.05 smallest fraction, -->
							<!-- ////   so the cart shows the ROUNDED total and the adjustment line beside it; -->
							<!-- ////   upstream passes the raw grandTotal (4fdb5df4, 2026-04-04 "rounding -->
							<!-- ////   total, tips visibility, cash quick amounts"). -->
							<!-- ////   @send-to-kitchen / @open-kitchen-dialog / @print-provisional-ticket / -->
							<!-- ////   @send-item-to-kitchen / @open-modifiers — the cart exits a restaurant -->
							<!-- ////   order needs besides paying: fire the order (8aa35c29, c7f6932c), print -->
							<!-- ////   the pre-payment ticket (71050faf, 2026-03-25) and edit modifiers -->
							<!-- ////   (4df0caf1, 2026-03-21). -->
							<!-- //// Neoffice — the « + » of a line that carries a special note adds a plain unit, never one more on that line (the product owner, 08.11.2026) -->
							<!-- //// Neoffice — the cart is handed whether the till allows returns (maintenance#3063) -->
							<InvoiceCart
								:sending="isSendingToKitchen"
								:allow-return="settingsStore.allowReturn"
								@add-plain-unit="cartStore.addAPlainUnitOf"
								ref="invoiceCartRef"
								:items="cartStore.invoiceItems"
								:customer="cartStore.customer"
								:walk-in-customer="shiftStore.profileCustomer"
								:subtotal="cartStore.subtotal"
								:tax-amount="cartStore.totalTax"
								:discount-amount="cartStore.totalDiscount"
								:grand-total="cartStore.roundedGrandTotal"
								:rounding-adjustment="cartStore.roundingAdjustment"
								:pos-profile="shiftStore.profileName"
								:company="shiftStore.profileCompany"
								:currency="shiftStore.profileCurrency"
								:applied-offers="cartStore.appliedOffers"
								:warehouses="profileWarehouses"
								@send-to-kitchen="handleSendToKitchen"
								@open-kitchen-dialog="kitchenDialogRef?.open()"
								@save-changed-lines="saveChangedLines"
								@print-provisional-ticket="handlePrintProvisionalTicket"
								:kitchen-ticket="kitchenTicket"
								@print-kitchen-ticket="handlePrintKitchenTicket"
								@send-item-to-kitchen="handleSendSingleItem"
								@order-next-course="handleOrderHeldLines('next')"
								@order-everything="handleOrderHeldLines('all')"
								@open-modifiers="handleOpenModifiers"
								@update-quantity="cartStore.updateItemQuantity"
								@remove-item="
									(itemCode, uom) => cartStore.removeItem(itemCode, uom)
								"
								@select-customer="handleCustomerSelected"
								@create-customer="handleCreateCustomer"
								@edit-customer="handleEditCustomer"
								@proceed-to-payment="handleProceedToPayment"
								@clear-cart="handleClearCart"
								@save-draft="handleSaveDraft"
								@apply-coupon="uiStore.showCouponDialog = true"
								@show-offers="uiStore.showOffersDialog = true"
								@remove-offer="
									(offer) =>
										cartStore.removeOffer(
											offer,
											shiftStore.currentProfile,
											offersDialogRef.value
										)
								"
								@update-uom="cartStore.changeItemUOM"
								@edit-item="handleEditItem"
								@view-shift="uiStore.showOpenShiftDialog = true"
								@show-drafts="openDraftDialog"
								@show-history="openHistoryDialog"
								@show-return="openReturnDialog"
								@show-expense="openExpenseDialog"
								:allow-pos-expense="canRecordPosExpense"
								@close-shift="handleCloseShift"
								@show-shift-history="navigateToShiftHistory"
							/>
						</div>
					</keep-alive>
					<!-- //// Neoffice — an appointment chosen in the agenda: its sheet takes the cart's place on the right, the agenda keeps the rest (Jérémy, 16.11.2026: « c'est nickel »; layout) -->
					<AppointmentSheet
						v-if="layout.sheet === 'panel'"
						:appointment="appointmentsStore.selected"
						class="relative w-[430px] max-w-[45%] flex-shrink-0 border-l border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900"
						@close="appointmentsStore.select(null)"
						@collect="collectAppointment"
						@move="openMoveAppointment"
						@cancel="openCancelAppointment"
						@repeat="openRepeatAppointment"
					/>

					<!-- Mobile Floating Cart Button -->
					<button
						v-if="
							!uiStore.isDesktop &&
							uiStore.mobileActiveTab === 'items' &&
							cartStore.itemCount > 0
						"
						@click="uiStore.setMobileTab('cart')"
						class="lg:hidden fixed bottom-20 end-4 bg-gradient-to-r from-blue-600 to-blue-700 text-white rounded-full p-4 shadow-2xl hover:shadow-3xl hover:from-blue-700 hover:to-blue-800 active:from-blue-800 active:to-blue-900 transition-[background,box-shadow,transform] duration-200 z-50 touch-manipulation active:scale-95 ring-4 ring-blue-100"
						:aria-label="__('View cart with {0} items', [cartStore.itemCount])"
					>
						<div class="relative">
							<svg
								class="w-7 h-7"
								fill="none"
								stroke="currentColor"
								viewBox="0 0 24 24"
								stroke-width="2.5"
							>
								<path
									stroke-linecap="round"
									stroke-linejoin="round"
									d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"
								/>
							</svg>
							<!-- //// Neoffice — the count of the cart: white on red 700, was 500 at 3.8:1 (neoffice-maintenance#3222) -->
							<span
								class="absolute -top-2 -end-2 bg-red-700 text-white text-xs font-bold rounded-full min-w-[22px] h-[22px] px-1 flex items-center justify-center shadow-lg animate-pulse"
							>
								{{ cartStore.itemCount }}
							</span>
						</div>
					</button>

					<!-- //// Neoffice — upstream's banner « Install » (InstallAppBadge.vue) left on 28.12.2026: under 1024 px only, over the header, and never for a waiter who was on the tables when the -->
					<!-- //// browser sent its invitation. Every screen of the till is offered by one window instead, mounted in App.vue (components/common/InstallOffer.vue). -->
					<!-- //// Neoffice — on a phone (below 768 px) the order of an open table is taken on a screen of its -->
					<!-- //// own, as the waiter mockup draws it: the card as coloured buttons, a touch adding through the -->
					<!-- //// card grid's own path, a long press opening the options sheet, the order one tap away (NeoResto -->
					<!-- //// lot 1, task 27). Teleported over the till; a tablet and a computer keep the screen above. -->
					<!-- //// Neoffice — it lists the store's shownCards, like the row of cards above: the cards of the hours and those -->
					<!-- //// a cashier opened by hand from the floor plan's « ⋯ » (task 25 with task 27). -->
					<PhoneOrderScreen
						v-if="phoneOrderShown"
						v-model:selected-card="selectedCard"
						:cards="restaurantStore.shownCards"
						:stock-of="getCardItemStock"
						:grey-out="greyOutSoldOut"
						:counted-by="isCountedByPortions"
						@pick="
							(item) =>
								item.item_type === 'Menu'
									? openMenu(item)
									: handleCardItemClick(item)
						"
						@options="
							(item) =>
								item.item_type === 'Menu'
									? openMenu(item)
									: itemModifiersRef?.openForCardItem(item)
						"
						@back="closeTable"
						@qr="handleQRButtonClick"
						@open-order="handleTabSwitch('cart')"
						@note-select="notes.select"
						@note-add="notes.add"
						@note-rename="notes.askName"
						@covers="covers.ask('change')"
						@beeper="beeper.ask('change')"
						:can-move-table="moveTable.canMove.value"
						@move-table="moveTable.ask"
					/>
				</div>
			</div>

			<!-- No Shift Placeholder -->
			<div v-else class="flex-1 min-h-0 flex items-center justify-center bg-gray-50">
				<div class="text-center">
					<div
						class="mx-auto flex items-center justify-center h-24 w-24 rounded-full bg-blue-100"
					>
						<svg
							class="h-12 w-12 text-blue-600"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
							/>
						</svg>
					</div>
					<h3 class="mt-4 text-lg font-medium text-gray-900">
						<!-- //// Neoffice — product name: Neopos, not upstream's "POS Next" (771950bd, -->
						<!-- //// 2026-04-02 "rebrand: rename POS Next to Neopos"). -->
						{{ __("Welcome to Neopos") }}
					</h3>
					<p class="mt-2 text-sm text-gray-500">
						{{ __("Please open a shift to start making sales") }}
					</p>
					<Button
						variant="solid"
						theme="blue"
						@click="uiStore.showOpenShiftDialog = true"
						class="mt-6"
					>
						{{ __("Open Shift") }}
					</Button>
					<!-- //// Neoffice — the closing left by its cross is one tap away (28.12.2026) -->
					<div v-if="sessionEnd.session.value" class="mt-3">
						<button type="button" data-test="see-the-closing" class="min-h-[2.75rem] px-3 text-sm font-semibold text-gray-900 underline underline-offset-2" @click="sessionEnd.shown.value = true">
							{{ __("See the closing again") }}
						</button>
					</div>
				</div>
			</div>

			<!-- Payment Dialog -->
			<!-- //// Neoffice — two attribute changes inside this tag: :grand-total is the CHF -->
			<!-- //// 0.05-rounded total, so the amount tendered matches the amount printed -->
			<!-- //// (4fdb5df4, 2026-04-04); :guest-paid-amount tells the dialog what the -->
			<!-- //// guests already settled from their phones, so the cashier is asked for the -->
			<!-- //// remainder and not for the whole bill (214125e5, 2026-03-30 "show -->
			<!-- //// remaining to collect in cart + payment dialog accounts for guest -->
			<!-- //// payments"). -->
			<!-- //// Neoffice — :grand-total below is the CHF 0.05-rounded total, not upstream's raw -->
			<!-- //// grandTotal: what the cashier tenders has to match what the receipt prints, and the -->
			<!-- //// difference is shown as its own rounding line (4fdb5df4, 2026-04-04 "rounding total, -->
			<!-- //// tips visibility, cash quick amounts"). -->
			<PaymentDialog
				v-model="uiStore.showPaymentDialog"
				:grand-total="cartStore.roundedGrandTotal"
				:subtotal="cartStore.subtotal"
				:guest-paid-amount="cartStore.guestPaidAmount"
				:pos-profile="shiftStore.profileName"
				:currency="shiftStore.profileCurrency"
				:is-offline="offlineStore.isOffline"
				:allow-partial-payment="posSettingsStore.allowPartialPayment"
				:allow-credit-sale="posSettingsStore.allowCreditSale"
				:allow-customer-credit-payment="posSettingsStore.allowCustomerCreditPayment"
				:allow-write-off="posSettingsStore.allowWriteOffChange"
				:write-off-limit="shiftStore.writeOffLimit"
				:customer="cartStore.customer"
				:company="shiftStore.profileCompany"
				:additional-discount="cartStore.additionalDiscount"
				:items="cartStore.invoiceItems"
				:tax-amount="cartStore.totalTax"
				:discount-amount="cartStore.totalDiscount"
				:target-doctype="cartStore.targetDoctype"
				:is-submitting="cartStore.isSubmitting"
				:applied-offer-count="offersThatCount(cartStore.appliedOffers, cartStore.invoiceItems).length"
				@payment-completed="handlePaymentCompleted"
				@update-additional-discount="handleAdditionalDiscountUpdate"
				@show-offers="uiStore.showOffersDialog = true"
				@show-coupon="uiStore.showCouponDialog = true"
			/>

			<!-- Customer Selection Dialog -->
			<CustomerDialog
				v-model="uiStore.showCustomerDialog"
				:pos-profile="shiftStore.profileName"
				@customer-selected="handleCustomerSelected"
			/>

			<!-- Shift Opening Dialog -->
			<!-- //// Neoffice — the page the till stays on once its session is closed, from here or from the main till (validated on 28.12.2026); the window below is opened from it, never by itself -->
			<SessionEndDrawer @sign-out="signOutFromTheEnd" @open-session="openAfterTheEnd()" @reopen="openAfterTheEnd(sessionEnd.end.value.closing_shift)" />
			<ShiftOpeningDialog
				v-model="uiStore.showOpenShiftDialog"
				:profile="afterTheEnd.profile"
				:at-once="afterTheEnd.atOnce"
				:reopen="afterTheEnd.reopen"
				@shift-opened="handleShiftOpened"
			/>

			<!-- Shift Closing Dialog -->
			<!-- //// Neoffice — `stays-on-the-end`: the page of the end of the session takes over once it is closed (28.12.2026) -->
			<ShiftClosingDialog
				v-model="uiStore.showCloseShiftDialog"
				stays-on-the-end
				:opening-shift="shiftStore.currentShift?.name"
				@shift-closed="handleShiftClosed"
			/>

			<!-- Draft Invoices Dialog -->
			<!-- //// Neoffice — the seller's check of a cart paid on the phone (scanning in the shop, lot 4) -->
			<ShopCartControl />
			<DraftInvoicesDialog
				v-model="uiStore.showDraftDialog"
				:currency="shiftStore.profileCurrency"
				:allow-print-draft-invoices="posSettingsStore.allowPrintDraftInvoices"
				@load-draft="handleLoadDraft"
				@drafts-updated="draftsStore.updateDraftsCount"
			/>

			<!-- Return Invoice Dialog -->
			<!-- //// Neoffice — the ticket to refund is chosen in the till's tickets, the same drawer and the same search as the history (28.12.2026); upstream has a list of its own in ReturnInvoiceDialog -->
			<InvoiceHistoryDialog
				purpose="return"
				:allow-return="settingsStore.allowReturn"
				v-model="uiStore.showReturnDialog"
				:pos-profile="shiftStore.profileName"
				:pos-opening-shift="shiftStore.currentShift?.name"
				:currency="shiftStore.profileCurrency"
				@view-invoice="handleViewInvoice"
				@print-invoice="handlePrintInvoice"
				@return-created="handleReturnCreated"
			/>

			<!-- //// Neoffice — in a restaurant the order leaves for the stations long before -->
			<!-- //// it is paid, so the cart needs a second, non-payment exit. Upstream has -->
			<!-- //// only "pay" (c7f6932c, 2026-03-23 "table only marked Occupied when draft -->
			<!-- //// invoice exists, not before"). -->
			<!-- Send to Kitchen Dialog -->
			<SendToKitchenDialog ref="kitchenDialogRef" @items-sent="handleItemsSentToKitchen" />
			<!-- POS Expense Dialog -->
			<ExpenseDialog
				v-model="uiStore.showExpenseDialog"
				:pos-profile="shiftStore.profileName"
				:pos-opening-shift="shiftStore.currentShift?.name"
				:currency="shiftStore.companyCurrency"
				:maximum-expense-amount="shiftStore.maximumExpenseAmount"
				@expense-created="handleExpenseCreated"
				@expense-cancelled="handleExpenseCancelled"
			/>

			<!-- Coupon Dialog -->
			<!-- //// Neoffice — :net-total and :grand-total inside this tag. A gift card is -->
			<!-- //// capped on the net total AFTER pricing rules, not on the raw subtotal: -->
			<!-- //// capping on the subtotal let a card exceed the discounted price and the -->
			<!-- //// server refused the invoice (8e06bb9c, 2026-01-16 "calculate discount on -->
			<!-- //// net total after pricing rules"). The total is the CHF-rounded one -->
			<!-- //// (4fdb5df4, 2026-04-04). -->
			<!-- //// Neoffice — :due-before-discount: what a card may cover is what the customer owes WITH the VAT; capped on -->
			<!-- //// the total without it, a card worth more than the sale left the VAT of the sale to pay (5.75 on a 76.60 -->
			<!-- //// sale). The cart's amount due before the coupon, in the POS Profile's discount base. -->
			<!-- //// Neoffice — ref: the code an appointment was booked with online is applied through this window (payAsChosenOnline) -->
			<CouponDialog
				ref="couponDialogRef"
				v-model="uiStore.showCouponDialog"
				:subtotal="cartStore.subtotal"
				:net-total="cartStore.netTotalBeforeAdditionalDiscount"
				:due-before-discount="cartStore.amountDueBeforeAdditionalDiscount"
				:tax-amount="cartStore.totalTax"
				:grand-total="cartStore.roundedGrandTotal"
				:items="cartStore.invoiceItems"
				:pos-profile="shiftStore.profileName"
				:customer="cartStore.customer?.name || cartStore.customer"
				:company="shiftStore.profileCompany"
				:currency="shiftStore.profileCurrency"
				:applied-coupon="cartStore.appliedCoupon"
				:shop-codes="shopCodeRows"
				:left-of="leftOfTheCoupon"
				@discount-applied="handleDiscountApplied"
				@discount-removed="handleDiscountRemoved"
				@shop-code="cartStore.addShopCode($event)"
				@shop-code-removed="cartStore.removeShopCode($event)"
			/>

			<!-- //// Neoffice — a gift card sold at the till must be handed over with its -->
			<!-- //// code, so the codes created by the invoice are shown once, right after the -->
			<!-- //// sale. Upstream keeps gift cards server-side and never surfaces them -->
			<!-- //// (703f2046, 2026-01-14 "add GiftCardCreatedDialog and debug logging"). -->
			<!-- Gift Card Created Dialog -->
			<GiftCardCreatedDialog
				:open="showGiftCardCreatedDialog"
				:gift-cards="createdGiftCards"
				:currency="shiftStore.profileCurrency"
				@close="showGiftCardCreatedDialog = false"
			/>

			<!-- Offers Dialog -->
			<OffersDialog
				ref="offersDialogRef"
				v-model="uiStore.showOffersDialog"
				:subtotal="cartStore.subtotal"
				:items="cartStore.invoiceItems"
				:pos-profile="shiftStore.profileName"
				:customer="cartStore.customer?.name || cartStore.customer"
				:company="shiftStore.profileCompany"
				:currency="shiftStore.profileCurrency"
				:applied-offers="cartStore.appliedOffers"
				@apply-offer="handleApplyOffer"
				@remove-offer="
					(offer) =>
						cartStore.removeOffer(
							offer,
							shiftStore.currentProfile,
							offersDialogRef.value
						)
				"
			/>

			<!-- Batch/Serial Dialog -->
			<BatchSerialDialog
				v-model="uiStore.showBatchSerialDialog"
				:item="cartStore.pendingItem"
				:quantity="cartStore.pendingItemQty"
				:warehouse="shiftStore.profileWarehouse"
				:pos-profile="cartStore.posProfile"
				@batch-serial-selected="handleBatchSerialSelected"
			/>

			<!-- Generic Item Selection Dialog -->
			<ItemSelectionDialog
				v-model="uiStore.showItemSelectionDialog"
				:item="cartStore.pendingItem"
				:mode="cartStore.selectionMode"
				:pos-profile="shiftStore.profileName"
				:currency="shiftStore.profileCurrency"
				@option-selected="handleOptionSelected"
			/>

			<!-- //// Neoffice — three dialogs a dish needs and an article does not: structured -->
			<!-- //// modifiers (4df0caf1, 2026-03-21 "Phase 4A - structured item modifiers"), a -->
			<!-- //// numpad for an item whose price is entered at the till (1ff2fba2, -->
			<!-- //// 2026-03-27), and course-by-course menu selection (9f4e85df, 2026-03-21 -->
			<!-- //// "Phase 4B - restaurant menus with course selection dialog"). -->
			<!-- Item Modifiers Dialog -->
			<!-- //// Neoffice — on a phone the options open in a sheet from the bottom instead of this dialog, under the -->
			<!-- //// same handle, so every path that opens the dialog opens the sheet there (NeoResto lot 1, task 27). -->
			<PhoneOptionsSheet v-if="phoneLayout" ref="itemModifiersRef" @saved="handleModifiersSaved" />
			<ItemModifiersDialog v-else ref="itemModifiersRef" @saved="handleModifiersSaved" />
			<PriceEntryDialog ref="priceEntryRef" @price-confirmed="handlePriceConfirmed" />

			<!-- Menu Selection Dialog -->
			<!-- //// Neoffice — a dish the kitchen has no portion left of shows sold out in the menu's courses (NeoResto lot 1, Daniel, 02.11.2026). -->
			<MenuSelectionDialog
				ref="menuSelectionRef"
				:left-of="(code) => portionsStore.leftOf(code, cartQuantityOf(code))"
				:grey-out="greyOutSoldOut"
				:format-price="formatCurrency"
				:covers="cartStore.restaurantCovers || 0"
				:card-dishes="menuCardDishes"
				:menus-in-cart="(name) => menusInLines(cartStore.invoiceItems, name)"
				:exclude-invoice="cartStore.currentDraftId || null"
				@menu-confirmed="handleMenuConfirmed"
				@add-portions="(dish) => (portionsToAdd = { code: dish.item, name: dish.item_name, left: 0 })"
			/>

			<!-- Invoice History Dialog -->
			<!-- //// Neoffice — the history is handed whether the till allows returns (maintenance#3063) -->
			<InvoiceHistoryDialog
				:allow-return="settingsStore.allowReturn"
				v-model="uiStore.showHistoryDialog"
				:pos-profile="shiftStore.profileName"
				:pos-opening-shift="shiftStore.currentShift?.name"
				:currency="shiftStore.profileCurrency"
				@view-invoice="handleViewInvoice"
				@print-invoice="handlePrintInvoice"
				@return-created="handleReturnCreated"
			/>

			<!-- Shift History Dialog -->
			<!-- //// Neoffice — the phone of a waiter opens no document of the desk from here (the product owner, 08.11.2026) -->
			<ShiftHistoryDialog
				:may-leave="waiterLock.mayLeave.value"
				v-model="showShiftHistoryDialog"
				:pos-profile="shiftStore.profileName"
				:currency="shiftStore.profileCurrency"
			/>

			<!-- //// Neoffice — the orders validated without the network: shown to the cook in the cut, settled here afterwards (24.12.2026) -->
			<OrdersToSendDialog
				v-model="showOrdersToSend"
				:orders="ordersToSend.list.value"
				:paid="ordersToSend.paid.value"
				:offline="offlineStore.isOffline"
				:sending="sendingOrder"
				:sales="offlineStore.totalPendingCount"
				@open="openAWaitingOrder"
				@send="sendAWaitingOrder"
				@drop="dropAWaitingOrder"
				@sales="showTheSalesThatWait"
			/>
			<!-- Offline Invoices Dialog -->
			<!-- //// Neoffice — `tables`: a sale made without the network says its table (24.12.2026). `by-a-manager`: she may delete a colleague's (26.12.2026) -->
			<OfflineInvoicesDialog
				v-model="uiStore.showOfflineInvoicesDialog"
				:is-offline="offlineStore.isOffline"
				:pending-invoices="offlineStore.pendingInvoicesList"
				:tables="restaurantStore.tables"
				:by-a-manager="Boolean(restaurantStore.can?.manage_till_settings)"
				:is-syncing="offlineStore.isSyncing"
				:currency="shiftStore.profileCurrency"
				@sync-all="handleSyncAll"
				@delete-invoice="handleDeleteOfflineInvoice"
				@edit-invoice="handleEditOfflineInvoice"
				@print-invoice="handlePrintInvoice"
				@refresh="offlineStore.loadPendingInvoices"
			/>

			<!-- //// Neoffice — label narrowed from upstream's "Create/Edit Customer Dialog": -->
			<!-- //// this quick form now only creates. The cart pencil opens the meta-driven -->
			<!-- //// EditCustomerDialog below instead, which picks up custom fields and stays -->
			<!-- //// inside the SPA (82fbfd9e, 2026-07-10 "full meta-driven customer edit -->
			<!-- //// dialog (stays in the POS)"). -->
			<!-- Create Customer Dialog (quick form) -->
			<CreateCustomerDialog
				v-model="uiStore.showCreateCustomerDialog"
				:pos-profile="shiftStore.profileName"
				:initial-name="uiStore.initialCustomerName"
				:customer="editCustomer"
				@customer-created="handleCustomerCreated"
				@customer-updated="handleCustomerUpdated"
				@customer-verified="handleCustomerVerified"
			/>

			<!-- //// Neoffice — added dialog, no upstream equivalent. The cart pencil used to reopen the -->
			<!-- //// small quick-create form in edit mode; this one is built from the Customer doctype -->
			<!-- //// meta, so it picks up custom fields on its own, and it stays a dialog inside the SPA — -->
			<!-- //// which is what the PWA / tablet till needs (82fbfd9e, 2026-07-10 "full meta-driven -->
			<!-- //// customer edit dialog (stays in the POS)"). -->
			<!-- //// Full meta-driven Customer edit dialog (pencil icon) -->
			<EditCustomerDialog
				v-model="showEditCustomerDialog"
				:customer="editCustomer"
				@customer-updated="handleCustomerUpdated"
			/>

			<!-- Promotion Management -->
			<PromotionManagement
				v-model="showPromotionManagement"
				:pos-profile="shiftStore.profileName"
				:company="shiftStore.profileCompany"
				:currency="shiftStore.profileCurrency"
				@promotion-saved="handlePromotionSaved"
			/>

			<!-- Product Management -->
			<!-- //// Neoffice — the phone of a waiter opens no document of the desk from here (the product owner, 08.11.2026); :draft, see addFirstProduct -->
			<ProductManagement
				:may-leave="waiterLock.mayLeave.value"
				:draft="firstProduct"
				v-model="showProductManagement"
				:pos-profile="shiftStore.profileName"
				:company="shiftStore.profileCompany"
				:currency="shiftStore.profileCurrency"
			/>

			<!-- POS Settings -->
			<!-- //// Neoffice — :initial-tab inside this tag: the settings dialog can be opened -->
			<!-- //// straight on one tab, so "edit the schedule" in the card editor lands on -->
			<!-- //// the schedule rather than on the first tab (6b38498b, 2026-03-27 "hide -->
			<!-- //// permanent card from schedule settings, add edit schedule link"). -->
			<!-- //// Neoffice — open-card: the settings' « Edit » of a card opens it in the till's card editor, above them. -->
			<POSSettings
				v-model="showPOSSettings"
				:pos-profile="shiftStore.profileName"
				:current-warehouse="shiftStore.profileWarehouse"
				:initial-tab="settingsInitialTab"
				@open-card="openCardEditor"
			/>

			<!-- Stock Lookup Dialog (Products Menu) -->
			<WarehouseAvailabilityDialog
				v-model="showStockLookup"
				mode="search"
				:pos-profile="shiftStore.profileName"
				:company="shiftStore.profileCompany"
			/>

			<!-- //// Neoffice — the restaurant authoring surface, none of it upstream: the -->
			<!-- //// preparation-workflow editor and the product-options editor (d59036f1 -->
			<!-- //// 2026-03-23, f23daabe 2026-03-27), the carte editor (f2392119 2026-03-22), -->
			<!-- //// the tips panel — Swiss service tips are recorded per server (c4460c61, -->
			<!-- //// 2026-03-29 "record guest tips in Restaurant Tip + Tips panel") — the -->
			<!-- //// reservation dialog (ebc3ecc5, 2026-03-29) and cash in/out, which posts a -->
			<!-- //// Journal Entry from a template instead of leaving the drawer unexplained -->
			<!-- //// (6c598630, 2026-03-28 "cash in/out from POS using Journal Entry -->
			<!-- //// Templates"). -->
			<!-- Restaurant Editors -->
			<!-- //// Neoffice — the till opens the same « Stations and flows » screen as the management page: the old list of workflows is gone (21.12.2026) -->
			<ServiceFlowEditor v-if="showWorkflowEditor" v-model="showWorkflowEditor" />
			<ProductOptionsEditor
				v-if="showProductOptionsEditor"
				v-model="showProductOptionsEditor"
				@options-updated="restaurantStore.fetchModifierGroups()"
			/>
			<!-- //// Neoffice — initial-card: the card the till's settings asked for (NeoResto lot 1, task 13). -->
			<CardEditor
				v-if="showCardEditor"
				v-model="showCardEditor"
				:may-leave="waiterLock.mayLeave.value"
				:initial-card="cardEditorCard"
				@cards-updated="restaurantStore.fetchWhatTheCardsOffer()"
				@open-settings="openSettingsTab"
			/>
			<!-- //// Neoffice — the menus of the restaurant, from the rail: they are on no card any more (22.12.2026) -->
			<MenuEditorDialog v-if="showMenuEditor" @close="showMenuEditor = false" />
			<TipsPanel :show="showTipsPanel" @close="showTipsPanel = false" />
			<!-- //// Neoffice — the dialogs of the appointments of a salon (NeoSalon, lot G4). -->
			<MoveAppointmentDialog v-if="gestureTarget" v-model="showMoveAppointment" :appointment="gestureTarget" :proposal="moveProposal" />
			<CancelAppointmentDialog v-if="gestureTarget" v-model="showCancelAppointment" :appointment="gestureTarget" @cancelled="appointmentsStore.select(null)" />
			<NewAppointmentDialog v-model="showNewAppointment" :start="newAppointmentStart" />
			<!-- //// Neoffice — who is it? Asked before the appointment of somebody noted on the phone is collected (29.12.2026) -->
			<AppointmentCustomerDialog v-if="whoComes" v-model="showWhoComes" :appointment="whoComes" @answered="onWhoComes" />
			<!-- //// Neoffice — « Repeat this appointment » (NeoSalon, lot G14): opened by the sheet, as the move and the cancel above. -->
			<RepeatAppointmentDialog v-if="gestureTarget" v-model="showRepeatAppointment" :appointment="gestureTarget" />
			<ReservationDialog
				:show="showReservationDialog"
				@close="showReservationDialog = false"
			/>

			<!-- Cash In/Out -->
			<CashInOutDialog
				v-model="showCashInOut"
				:pos-profile="shiftStore.profileName"
				:company="shiftStore.profileCompany"
				:pos-opening-shift="cartStore.posOpeningShift"
				:currency="shiftStore.profileCurrency"
			/>

			<!-- //// Neoffice — opening the cash drawer without a sale, with a reason (maintenance#1935). -->
			<CashDrawerDialog
				v-model="showCashDrawer"
				:pos-profile="shiftStore.profileName"
				:pos-opening-shift="cartStore.posOpeningShift"
				:printer-label="cloudPrntStore.receiptPrinter?.label || ''"
				:trouble="cloudPrntStore.receiptTrouble"
				:drawers="cashDrawers"
			/>

			<!-- //// Neoffice — the keyboard shortcuts help, opened from the user menu. -->
			<ShortcutsDialog v-model="showShortcutsDialog" />

			<!-- Invoice Management -->
			<!-- //// Neoffice — :pos-opening-shift inside this tag, taken from the cart rather -->
			<!-- //// than the shift store, so the invoice list is scoped to the shift the cart -->
			<!-- //// actually belongs to (a0084ae0, 2026-03-24). -->
			<InvoiceManagement
				v-model="showInvoiceManagement"
				:pos-profile="shiftStore.profileName"
				:currency="shiftStore.profileCurrency"
				:pos-opening-shift="cartStore.posOpeningShift"
				:history-invoices="invoiceHistoryData"
				:draft-invoices="draftsStore.drafts"
				@view-invoice="handleViewInvoice"
				@print-invoice="handlePrintInvoice"
				@load-draft="handleLoadDraftFromManagement"
				@delete-draft="handleDeleteDraft"
				@refresh-history="loadInvoiceHistoryData"
			/>

			<!-- Invoice Detail Dialog -->
			<!-- //// Neoffice — ours: the windows of our till; upstream's about a total its server decided again, or a sale already saved, are not taken -->
			<InvoiceDetailDialog
				v-model="showInvoiceDetail"
				:invoice-name="selectedInvoiceForView"
				:pos-profile="shiftStore.profileName"
				:currency="shiftStore.profileCurrency"
				@print-invoice="handlePrintInvoice"
			/>

			<!-- Clear Cart Confirmation Dialog -->
			<!-- //// Neoffice — ours: the windows of our till; upstream's about a total its server decided again, or a sale already saved, are not taken -->
			<Dialog
				v-model="uiStore.showClearCartDialog"
				:options="{ title: __('Clear Cart?'), size: 'xs' }"
			>
				<template #body-content>
					<!-- //// Neoffice — the clear-cart confirmation had to grow a second line. Money -->
					<!-- //// already taken on the terminal but not yet booked lives in the cart store, -->
					<!-- //// so this dialog can name it: emptying the cart here is what made 10.- and -->
					<!-- //// a payment vanish on 2026-08-18 (92c0c5ed, 2026-08-19 — the commit -->
					<!-- //// that made a collected payment impossible to lose in silence). -->
					<div class="py-3 flex flex-col gap-3">
						<p class="text-sm text-gray-600">
							{{ __("Remove all {0} items from cart?", [cartStore.itemCount]) }}
						</p>
						<!-- //// Neoffice — the irreversible step. If a terminal payment was
						     already collected for this cart, clearing it loses the money:
						     the customer is charged and no sale exists. This dialog used to
						     talk only about items (18.08 — two payments lost that
						     way). Name the amount, and make the button say what it does. -->
						<div
							v-if="cartStore.collectedUnbookedTotal > 0"
							class="flex items-start gap-2 rounded-lg border-2 border-red-300 bg-red-50 px-3 py-2"
						>
							<span class="text-base leading-none mt-0.5">⚠️</span>
							<div class="text-xs text-red-900 leading-snug">
								<div class="font-bold">
									{{
										__("{0} has already been charged to the customer", [
											formatCurrency(cartStore.collectedUnbookedTotal),
										])
									}}
								</div>
								<div>
									{{
										__(
											"Clearing the cart abandons that payment: the money stays taken and no sale is recorded. Finish the sale, or refund the customer first."
										)
									}}
								</div>
							</div>
						</div>
					</div>
				</template>
				<template #actions>
					<div class="flex gap-2 w-full">
						<!-- //// Neoffice — ours: the windows of our till; upstream's about a total its server decided again, or a sale already saved, are not taken -->
						<Button
							class="flex-1"
							variant="subtle"
							@click="uiStore.showClearCartDialog = false"
						>
							{{ __("Cancel") }}
						</Button>
						<Button
							class="flex-1"
							variant="solid"
							theme="red"
							@click="confirmClearCart"
						>
							<!-- //// Neoffice — the destructive button renames itself: "Abandon the payment" -->
							<!-- //// instead of "Clear All" as soon as money was collected and not booked, so -->
							<!-- //// the cashier cannot read it as "just remove the items" (92c0c5ed, -->
							<!-- //// 2026-08-19). The dialog that follows this one is ours as well: the notice that a -->
							<!-- //// customer was just created on the second screen (912ef092, 2026-02-04 "improve UX -->
							<!-- //// for customer creation flow"). -->
							{{
								cartStore.collectedUnbookedTotal > 0
									? __("Abandon the payment")
									: __("Clear All")
							}}
						</Button>
					</div>
				</template>
			</Dialog>

			<!-- //// Neoffice — no restaurant-mode purge dialog: it belonged to the header switch, which is -->
			<!-- //// gone. Nothing flips a till's mode on the device, so the till no longer calls -->
			<!-- //// reset_all_tables to free every table. -->

			<!-- Customer Created from Display Dialog -->
			<Dialog
				v-model="uiStore.showCustomerCreatedDialog"
				:options="{ title: __('New Customer'), size: 'sm' }"
			>
				<template #body-content>
					<!-- //// Neoffice — ours: the windows of our till; upstream's about a total its server decided again, or a sale already saved, are not taken -->
					<div class="py-4 text-center">
						<div
							class="mx-auto flex items-center justify-center h-14 w-14 rounded-full bg-green-100 mb-4"
						>
							<svg
								class="h-8 w-8 text-green-600"
								fill="none"
								stroke="currentColor"
								viewBox="0 0 24 24"
							>
								<path
									stroke-linecap="round"
									stroke-linejoin="round"
									stroke-width="2"
									d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
								/>
							</svg>
						</div>
						<p class="text-gray-700 text-base mb-2">
							{{ __("Customer created from display:") }}
						</p>
						<p class="font-semibold text-lg text-gray-900">
							{{ uiStore.customerCreatedData?.customer_name }}
						</p>
						<p class="text-sm text-gray-500 mt-1">
							{{ __("Do you want to select this customer for the current sale?") }}
						</p>
					</div>
				</template>
				<template #actions>
					<div class="flex gap-2 w-full">
						<!-- //// Neoffice — ours: the windows of our till; upstream's about a total its server decided again, or a sale already saved, are not taken -->
						<Button
							class="flex-1"
							variant="subtle"
							@click="uiStore.clearCustomerCreatedNotification()"
						>
							<!-- //// Neoffice — see below -->
							{{ __("No") }}
						</Button>
						<!-- //// Neoffice — ours: the windows of our till; upstream's about a total its server decided again, or a sale already saved, are not taken -->
						<Button class="flex-1" variant="solid" @click="selectCustomerFromDisplay">
							{{ __("Yes, select") }}
						</Button>
					</div>
				</template>
			</Dialog>

			<!-- Logout Confirmation Dialog -->
			<Dialog
				v-model="uiStore.showLogoutDialog"
				:options="{ title: __('Sign Out Confirmation'), size: 'md' }"
				:dismissable="!session.logout.loading"
			>
				<template #body-content>
					<!-- //// Neoffice — signing out erases the tickets held on this device: say how many (NeoResto lot 1, 08.11.2026). -->
					<!-- //// Neoffice — and what was taken without the network, which has not left (25.12.2026) -->
					<div class="space-y-2 px-4 pt-4 empty:hidden">
						<HeldTicketsNotice />
						<WaitsForTheNetwork :count="offlineStore.pendingInvoicesCount + ordersToSend.list.value.length" />
					</div>
					<!-- WITH SHIFT OPEN -->
					<div v-if="shiftStore.hasOpenShift" class="px-4 py-5">
						<div class="text-center mb-6">
							<div
								class="mx-auto flex items-center justify-center h-16 w-16 rounded-full bg-gradient-to-br from-red-100 to-red-200 shadow-md mb-4"
							>
								<svg
									class="h-8 w-8 text-red-600"
									fill="none"
									stroke="currentColor"
									viewBox="0 0 24 24"
								>
									<path
										stroke-linecap="round"
										stroke-linejoin="round"
										stroke-width="2"
										d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
									/>
								</svg>
							</div>
							<h3 class="text-lg font-bold text-red-600 mb-2">
								{{ __("Your Shift is Still Open!") }}
							</h3>
							<p class="text-sm text-gray-600 max-w-sm mx-auto">
								{{
									__("Close your shift first to save all transactions properly")
								}}
							</p>
						</div>

						<!-- Action Buttons -->
						<div class="space-y-3 max-w-md mx-auto">
							<!-- Recommended Action - BLUE -->
							<button
								@click="logoutWithCloseShift"
								:disabled="session.logout.loading"
								class="w-full flex items-center justify-center px-5 py-4 bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white font-semibold rounded-lg shadow-lg hover:shadow-blue-500/30 transition-[background,box-shadow,opacity,transform] duration-200 disabled:opacity-50 disabled:cursor-not-allowed transform hover:scale-[1.02] active:scale-[0.98]"
							>
								<svg
									class="w-5 h-5 me-2"
									fill="none"
									stroke="currentColor"
									viewBox="0 0 24 24"
								>
									<path
										stroke-linecap="round"
										stroke-linejoin="round"
										stroke-width="2"
										d="M9 12l2 2 4-4M7.835 4.697a3.42 3.42 0 001.946-.806 3.42 3.42 0 014.438 0 3.42 3.42 0 001.946.806 3.42 3.42 0 013.138 3.138 3.42 3.42 0 00.806 1.946 3.42 3.42 0 010 4.438 3.42 3.42 0 00-.806 1.946 3.42 3.42 0 01-3.138 3.138 3.42 3.42 0 00-1.946.806 3.42 3.42 0 01-4.438 0 3.42 3.42 0 00-1.946-.806 3.42 3.42 0 01-3.138-3.138 3.42 3.42 0 00-.806-1.946 3.42 3.42 0 010-4.438 3.42 3.42 0 00.806-1.946 3.42 3.42 0 013.138-3.138z"
									/>
								</svg>
								{{ __("Close Shift & Sign Out") }}
							</button>

							<!-- Alternative Actions -->
							<div class="grid grid-cols-2 gap-2">
								<button
									@click="confirmLogout"
									:disabled="session.logout.loading"
									class="px-4 py-3 bg-gradient-to-r from-red-500 to-red-600 hover:from-red-600 hover:to-red-700 text-white font-semibold text-sm rounded-lg shadow-md hover:shadow-red-500/30 transition-[background,box-shadow,opacity] duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
								>
									{{ __("Skip & Sign Out") }}
								</button>
								<button
									@click="uiStore.showLogoutDialog = false"
									:disabled="session.logout.loading"
									class="px-4 py-3 bg-white hover:bg-gray-50 text-gray-700 font-semibold text-sm rounded-lg transition-[background-color,border-color,opacity] duration-200 disabled:opacity-50 disabled:cursor-not-allowed border border-gray-300 hover:border-gray-400"
								>
									{{ __("Cancel") }}
								</button>
							</div>
						</div>
					</div>

					<!-- WITHOUT SHIFT (Simple confirmation) -->
					<div v-else class="px-4 py-5">
						<div class="text-center mb-6">
							<div
								class="mx-auto flex items-center justify-center h-16 w-16 rounded-full bg-gradient-to-br from-red-100 to-red-200 shadow-md mb-4"
							>
								<svg
									class="h-8 w-8 text-red-600"
									fill="none"
									stroke="currentColor"
									viewBox="0 0 24 24"
								>
									<path
										stroke-linecap="round"
										stroke-linejoin="round"
										stroke-width="2"
										d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
									/>
								</svg>
							</div>
							<h3 class="text-lg font-bold text-red-600 mb-2">
								{{ __("Sign Out?") }}
							</h3>
							<p class="text-sm text-gray-600">
								<!-- //// Neoffice — product name, same rebrand (771950bd, 2026-04-02). -->
								{{ __("You will be logged out of Neopos") }}
							</p>
						</div>

						<div class="grid grid-cols-2 gap-3 max-w-sm mx-auto">
							<button
								@click="uiStore.showLogoutDialog = false"
								:disabled="session.logout.loading"
								class="px-5 py-4 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg shadow-md hover:shadow-blue-500/30 transition-[background-color,box-shadow,opacity,transform] duration-200 disabled:opacity-50 transform hover:scale-[1.02] active:scale-[0.98]"
							>
								{{ __("Cancel") }}
							</button>
							<button
								@click="confirmLogout"
								:disabled="session.logout.loading"
								class="px-5 py-4 bg-gradient-to-r from-red-600 to-red-700 hover:from-red-700 hover:to-red-800 text-white font-semibold rounded-lg shadow-lg hover:shadow-red-500/30 transition-[background,box-shadow,opacity,transform] duration-200 disabled:opacity-50 disabled:cursor-not-allowed transform hover:scale-[1.02] active:scale-[0.98]"
							>
								<span v-if="!session.logout.loading">{{ __("Sign Out") }}</span>
								<span v-else class="flex items-center justify-center">
									<svg
										class="animate-spin h-5 w-5 me-2"
										fill="none"
										viewBox="0 0 24 24"
									>
										<circle
											class="opacity-25"
											cx="12"
											cy="12"
											r="10"
											stroke="currentColor"
											stroke-width="4"
										></circle>
										<path
											class="opacity-75"
											fill="currentColor"
											d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
										></path>
									</svg>
									{{ __("Signing Out...") }}
								</span>
							</button>
						</div>
					</div>
				</template>
			</Dialog>

			<!-- Success Dialog -->
			<!-- //// Neoffice — its words are those of utils/afterThePayment.js: a sale the server does not know yet is not an invoice (24.12.2026) -->
			<Dialog
				v-model="uiStore.showSuccessDialog"
				:options="{ title: paidWindow.title, size: 'md' }"
			>
				<!-- //// Neoffice — ONE close cross (neoffice-maintenance#2163: the receipt window had two, the dialog's own and ours). The -->
				<!-- //// header is the dialog's, its title in its DialogTitle, with the 44 px cross a finger can hit (kitchen test, 01.11) -->
				<!-- //// in place of the dialog's own, a few pixels wide. -->
				<template #body-header>
					<div class="mb-6 flex items-center justify-between gap-2">
						<!-- //// Neoffice — the title says what became of the payment: booked, or kept on this device (utils/afterThePayment.js, 24.12.2026) -->
						<DialogTitle as="h3" class="text-2xl font-semibold leading-6 text-ink-gray-9">
							{{ paidWindow.title }}
						</DialogTitle>
						<!-- //// Neoffice — see the block marker above: single-cross header restructure -->
						<button
							type="button"
							data-test="success-close"
							class="-me-2 flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full text-gray-600 hover:bg-gray-100 active:bg-gray-200"
							:aria-label="__('Close')"
							@click="uiStore.showSuccessDialog = false"
						>
							<FeatherIcon name="x" class="h-6 w-6" />
						</button>
						<!-- //// Neoffice — see the block marker above: single-cross header restructure -->
					</div>
				</template>
				<template #body-content>
					<div class="text-center py-6">
						<!-- //// Neoffice — bigger success tick (h-12 -> h-14) and the whole icon collapsed -->
						<!-- //// from six lines to three. Cosmetic half of the success-dialog rework -->
						<!-- //// (548757f7, 2026-03-24 "improve payment UX ... better success dialog with -->
						<!-- //// Print/Email/Close buttons"). -->
						<div
							class="mx-auto flex items-center justify-center h-14 w-14 rounded-full bg-green-100"
						>
							<!-- //// Neoffice — fix: improve payment UX - table release debug, lighter processing overlay, better success dialog with Print/Email/Close buttons (548757f7, 2026-03-24). -->
							<svg
								class="h-7 w-7 text-green-600"
								fill="none"
								stroke="currentColor"
								viewBox="0 0 24 24"
							>
								<path
									stroke-linecap="round"
									stroke-linejoin="round"
									stroke-width="2"
									d="M5 13l4 4L19 7"
								/>
							</svg>
						</div>
						<h3 class="mt-4 text-lg font-medium text-gray-900">
							<!-- //// Neoffice — the invoice that is booked, or the sale kept on this device (utils/afterThePayment.js) -->
							{{ paidWindow.said }}
						</h3>
						<p class="mt-2 text-sm text-gray-500">
							{{ __("Paid: {0}", [formatCurrency(uiStore.lastPaidAmount)]) }}
						</p>
						<!-- //// Neoffice — the change handed back, below what the customer paid (neoffice-maintenance#2163). -->
						<p
							v-if="lastChangeSaid"
							data-test="success-change"
							class="mt-1 text-sm font-medium text-gray-700"
						>
							<!-- //// Neoffice — in francs, in euros, or both (2026-12-24) -->
							{{ __("Change given: {0}", [lastChangeSaid]) }}
						</p>
						<!-- //// Neoffice — what the guests had already paid from their phone is given back with it (utils/offline/moneyToGiveBack.js, 25.12.2026) -->
						<p v-if="paidTwiceSaid" data-test="success-paid-twice" class="mt-3 rounded-lg bg-amber-100 px-3 py-2 text-[15px] font-semibold text-amber-900">
							{{ paidTwiceSaid }}
						</p>
						<!-- //// Neoffice — no receipt came out, or the drawer stayed shut: why, and what to do (asked on 2026-12-27) -->
						<p v-if="paidWindow.canBeMailed && saidAfterTheSale" data-test="success-printer" role="status" class="mt-3 rounded-lg bg-red-100 px-3 py-2 text-[15px] font-semibold text-red-900">
							{{ saidAfterTheSale }}
						</p>
						<!-- //// Neoffice — what became of what the customer had paid online beyond the sale: said where the cashier reads what she tells her, not in a toast the next one replaces (voie 4, 19.11.2026). -->
						<p
							v-if="lastOnlineSurplusSaid"
							data-test="success-online-surplus"
							:class="[
								'mt-1 text-sm font-medium',
								lastOnlineSurplusSaid.type === 'warning' ? 'text-amber-700' : 'text-gray-700',
							]"
						>
							{{ lastOnlineSurplusSaid.text }}
						</p>
						<!-- //// Neoffice — on a credit or partial sale, what the customer still owes. -->
						<p v-if="uiStore.lastDueAmount > 0" class="mt-1 text-sm font-medium text-amber-700">
							{{ __("Remaining: {0}", [formatCurrency(uiStore.lastDueAmount)]) }}
						</p>
						<!-- //// Neoffice — whoever booked by telephone has no e-mail address: it is asked while they are there (29.12.2026) -->
						<AskForAddress
							v-if="missingAddress"
							class="mt-4"
							:words="missingAddress.words"
							:target="{ invoice_name: missingAddress.invoice }"
						/>
					</div>
				</template>
				<template #actions>
					<!-- //// Neoffice — the action row is centred and full-width because it now holds -->
					<!-- //// three buttons instead of two (548757f7, 2026-03-24). It wraps: « Back to the agenda » made the three wider than a phone of 375 px. -->
					<div class="flex flex-wrap justify-center gap-3 w-full">
						<!-- //// Neoffice — the sale of an appointment closes on the agenda: the button says where it leads (23.12.2026) -->
						<!-- //// Neoffice — the three buttons as high as a finger: frappe-ui's are 28 px (25.12.2026) -->
						<Button
							size="lg"
							class="min-h-[48px]"
							variant="subtle"
							data-test="success-done"
							@click="uiStore.showSuccessDialog = false"
						>
							{{ backFromAnAppointment ? __("Back to the agenda") : __("Close") }}
						</Button>
						<!-- //// Neoffice — Email button: the receipt can be sent as a PDF straight from -->
						<!-- //// the success dialog. Upstream only prints, which strands a customer who -->
						<!-- //// wants the invoice by mail (4239ea8d, 2026-03-24 "add email invoice -->
						<!-- //// functionality with PDF attachment"). -->
						<!-- //// Neoffice — not for a sale the server does not know yet: there is no invoice to mail (24.12.2026) -->
						<Button v-if="paidWindow.canBeMailed" size="lg" class="min-h-[48px]" variant="outline" @click="showEmailInvoiceDialog = true">
							<template #prefix>
								<FeatherIcon name="mail" class="w-4 h-4" />
							</template>
							{{ __("Email") }}
						</Button>
						<!-- //// Neoffice — the @click inside this tag collapsed from six lines to one, and -->
						<!-- //// the #prefix slot below adds the printer icon, so Print/Email/Close read as -->
						<!-- //// three peers (548757f7 + 4239ea8d, 2026-03-24). The dialog also stays open -->
						<!-- //// after Print or Email so the cashier can do both (39a70d18, 2026-03-24). -->
						<Button
							size="lg"
							class="min-h-[48px]"
							variant="solid"
							theme="blue"
							@click="printFromTheSuccessDialog"
						>
							<!-- //// Neoffice — printer icon on the Print button, added with the Email peer -->
							<!-- //// (548757f7 + 4239ea8d, 2026-03-24). -->
							<template #prefix>
								<FeatherIcon name="printer" class="w-4 h-4" />
							</template>
							{{ __("Print") }}
						</Button>
					</div>
				</template>
			</Dialog>

			<!-- //// Neoffice — host for the e-mail dialog opened by the Email button above -->
			<!-- //// (4239ea8d, 2026-03-24 "add email invoice functionality with PDF -->
			<!-- //// attachment"). -->
			<!-- Email Invoice Dialog -->
			<EmailInvoiceDialog
				v-model="showEmailInvoiceDialog"
				:invoice-name="uiStore.lastInvoiceName"
			/>

			<!-- Error Dialog -->
			<Dialog
				v-model="uiStore.showErrorDialog"
				:options="{ title: uiStore.errorDialogTitle || __('Error'), size: 'md' }"
			>
				<template #body-content>
					<div class="py-3">
						<p class="text-sm text-gray-700 whitespace-pre-line">
							{{ uiStore.errorDialogMessage || __("An unexpected error occurred.") }}
						</p>
						<div
							v-if="uiStore.errorDetails"
							class="mt-3 pt-3 border-t border-gray-200"
						>
							<p class="text-xs text-gray-500">{{ uiStore.errorDetails }}</p>
						</div>
					</div>
				</template>
				<template #actions>
					<!-- //// Neoffice — this window's buttons too are as high as a finger (25.12.2026) -->
					<div class="flex justify-between items-center w-full">
						<Button
							size="lg"
							class="min-h-[48px]"
							v-if="
								uiStore.errorRetryAction === 'sync' &&
								(uiStore.errorRetryActionData?.failedInvoiceId ||
									uiStore.errorRetryActionData?.failedExpenseId)
							"
							variant="outline"
							theme="red"
							@click="
								uiStore.errorRetryActionData?.failedInvoiceId
									? handleDeleteFailedInvoice()
									: handleDeleteFailedExpense()
							"
						>
							{{
								uiStore.errorRetryActionData?.failedInvoiceId
									? __("Delete Invoice")
									: __("Delete Expense")
							}}
						</Button>
						<div v-else></div>
						<div class="flex gap-2">
							<!-- //// Neoffice — idem -->
							<Button size="lg" class="min-h-[48px]" variant="subtle" @click="uiStore.clearError()">
								{{ __("Close") }}
							</Button>
							<!-- //// Neoffice — idem -->
							<!-- //// Neoffice — ours: the windows of our till; upstream's about a total its server decided again, or a sale already saved, are not taken -->
							<Button
								size="lg"
								class="min-h-[48px]"
								v-if="uiStore.errorRetryAction"
								variant="solid"
								@click="handleErrorRetry"
							>
								{{ __("Try Again") }}
							</Button>
						</div>
					</div>
				</template>
			</Dialog>

			<!-- Clear Cache Overlay -->
			<!-- //// Neoffice — ours: the windows of our till; upstream's about a total its server decided again, or a sale already saved, are not taken -->
			<ClearCacheOverlay
				ref="clearCacheOverlayRef"
				:show="showClearCacheDialog"
				@cancel="showClearCacheDialog = false"
				@confirm="confirmClearCache"
			/>

			<!-- //// Neoffice — the upstream Footer comment and its POSFooter element were -->
			<!-- //// REMOVED here: that strip was the BrainWise branding, and dropping it both -->
			<!-- //// removes the vendor mark and gives the till back a screen row (458d81a9 -->
			<!-- //// 2026-03-20 "remove BrainWise branding"; db22e2ae 2026-03-20 "remove -->
			<!-- //// POSFooter branding component to reclaim screen space"). -->
		</template>

		<!-- Session Lock Screen (outside v-if/v-else so it renders even during loading) -->
		<SessionLockScreen />
		<!-- //// Neoffice — the dialog of the personal till code, opened from the user's menu (it cannot live inside the menu). -->
		<TillCodeDialog />

		<!-- //// Neoffice — ▼▼▼ the QR self-ordering and table-lifecycle dialogs, none of them upstream: -->
		<!-- //// the table's QR itself (c5208ba7 2026-03-28 "QR button on table view"), then the -->
		<!-- //// end-of-service dialog on a table that guests already paid from their -->
		<!-- //// phones — Paid (blue) and Cleaning (green) are distinct states with -->
		<!-- //// different exits, and the dialog shows what was actually collected, tips -->
		<!-- //// included (07d0d493 2026-03-29, 2aad6b2a + 34751a29 + 6bfa3117 2026-03-30, -->
		<!-- //// ddf510f6 2026-03-31, 3b805c88 2026-03-29). The question that used to stand before the -->
		<!-- //// QR (a Dialog since f3affeaa, before that a raw window.confirm) is gone: the QR button -->
		<!-- //// shows the code at once, and the dialog says what it is for (NeoResto lot 1). -->
		<!-- QR Code Dialog for Guest Ordering -->
		<TableQRCode
			v-if="showQRDialog"
			:token="currentQR.token"
			:url="currentQR.url"
			:tableName="currentQR.tableName"
			@close="showQRDialog = false"
		/>

		<!-- //// Neoffice — the question « Back » asks when a dish that had left for the kitchen was taken off the order (NeoResto lot 1, product owner, 03.11.2026): the removal was dropped without a word and the kitchen cooked the dish. -->
		<LeaveTableDialog
			v-if="leaveTable.asking.value"
			:removed="leaveTable.removed.value"
			:can-put-back="leaveTable.canPutBack.value"
			:busy="leaveTable.busy.value"
			:emptied="leaveTable.emptied.value"
			:unsent="leaveTable.unsentCount.value"
			:changed="leaveTable.changedCount.value"
			:is-takeaway="cartStore.isTakeaway"
			@send="leaveTable.sendCancellation"
			@put-back="leaveTable.putTheOrderBack"
			@stay="leaveTable.stay"
			@leave="leaveTable.leaveAnyway"
		/>

		<!-- //// Neoffice — « How many people? » (NeoResto lot 1, covers): asked by itself when a table is opened empty and the restaurant asks it, and from the pastille of the table's header. The waiter can dismiss it and order at once. -->
		<MoveTableDialog
			v-if="moveTable.asking.value"
			:from="cartStore.restaurantTable?.name || ''"
			:label="dialogTable"
			:tables="restaurantStore.tables"
			:areas="restaurantStore.areas"
			:site-timezone="bootstrapStore.data?.system_timezone || ''"
			:busy="moveTable.busy.value"
			@pick="moveTable.pick"
			@cancel="moveTable.cancel"
		/>
		<CoversDialog
			v-if="covers.asking.value"
			:table="dialogTable"
			:mode="covers.mode.value"
			:seats="Number(cartStore.restaurantTable?.capacity) || null"
			:current="cartStore.restaurantCovers"
			:busy="covers.busy.value"
			@confirm="covers.confirm"
			@later="covers.later"
			@cancel="covers.cancel"
		/>

		<!-- //// Neoffice — a dish of a composed menu was taken off: the restaurant that asks the waiter is asked about the price (14.12.2026) -->
		<MenuDishRemovalDialog :format-price="formatCurrency" />

		<!-- //// Neoffice — « Which beeper? » (NeoResto, beepers layer 1): asked by itself when a table (or the counter) is opened empty and the restaurant hands out beepers, after « How many people? », and from the pastille of the header. The wait for the server is the dialog's `busy`. -->
		<BeeperDialog
			v-if="beeper.asking.value"
			:table="beeperTable"
			:mode="beeper.mode.value"
			:choices="beeper.choices.value"
			:current="cartStore.restaurantBeeper"
			:busy="beeper.busy.value"
			@confirm="beeper.confirm"
			@give-back="beeper.giveBack"
			@later="beeper.later"
			@cancel="beeper.cancel"
		/>

		<!-- //// Neoffice — the lines not sent when another group of the table is tapped (« Move the 3 new lines to .2? ») and the name of a group (NeoResto lot 1, notes). Mounted once, above the phone's screen like the question about the people. -->
		<MoveLinesDialog
			v-if="notes.moveAsk.value"
			:count="notes.moveAsk.value.count"
			:from="notes.fromLabel.value"
			:to="notes.toLabel.value"
			:busy="notes.busy.value"
			@move="notes.moveThem"
			@keep="notes.keepThem"
		/>
		<!-- //// Neoffice — the dialog says which table the name is about (product owner, 05.11.2026) -->
		<NoteNameDialog
			v-if="notes.nameAsk.value"
			:table="dialogTable"
			:label="notes.namedPill.value?.label || ''"
			:current="notes.namedPill.value?.name || ''"
			:busy="notes.busy.value"
			@save="notes.saveName"
			@cancel="notes.cancelName"
		/>

		<!-- Paid/Cleaning Table Dialog -->
		<Dialog
			v-model="showCleaningDialog"
			:options="{ title: cleaningTable?.table_name || __('Table'), size: 'sm' }"
		>
			<template #body-content>
				<div class="flex flex-col items-center text-center p-4">
					<div
						class="w-12 h-12 rounded-full flex items-center justify-center mb-3"
						:class="
							cleaningTable?.status === 'Paid' ? 'bg-blue-100' : 'bg-emerald-100'
						"
					>
						<svg
							class="w-7 h-7"
							:class="
								cleaningTable?.status === 'Paid'
									? 'text-blue-600'
									: 'text-emerald-600'
							"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2.5"
								d="M5 13l4 4L19 7"
							/>
						</svg>
					</div>
					<p class="text-base font-semibold text-gray-900">
						{{
							cleaningTable?.status === "Paid"
								? __("Table paid")
								: __("Table ready for cleanup")
						}}
					</p>
					<!-- //// Neoffice — a table that waited to be cleaned for the restaurant's minutes: are the guests gone? « Available » says yes, « Not left yet » asks again later (the product owner, 08.11.2026) -->
					<p v-if="cleaningTable?.guests_left_ask" data-test="guests-left-question" class="text-sm text-amber-800 mt-1">
						{{ __("Waiting to be cleaned for {0} min. Have the guests left?", [cleaningTable.cleaning_minutes]) }}
					</p>
					<!-- //// Neoffice — the dishes and drinks of the paid bill that are not served yet: the table stays seated until the last one is delivered (the product owner, 08.11.2026) -->
					<p v-if="dishesStillToServe" data-test="paid-table-left" class="text-sm text-gray-500 mt-1">
						{{ __("{0} still to serve", [dishesStillToServe]) }}
					</p>
				</div>

				<!-- Payment summary -->
				<div
					v-if="tablePaymentSummary"
					class="mx-4 mb-4 bg-gray-50 rounded-xl p-4 text-left"
				>
					<!-- Items -->
					<div class="space-y-1 mb-3">
						<div
							v-for="(item, idx) in tablePaymentSummary.items"
							:key="idx"
							class="flex justify-between text-sm"
						>
							<span class="text-gray-700"
								>{{ item.qty }}× {{ item.item_name }}
								<!-- //// Neoffice — where the kitchen stands on the line: a bill paid before the plates are out leaves the table seated, and the waiter reads what is still to come (the product owner, 08.11.2026) -->
								<span
									v-if="showsKitchenState(item, restaurantStore.isPaperOnly) && kitchenStateOfLine(item.kds_status)"
									data-test="paid-line-state"
									class="ms-1.5 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap"
									:class="KITCHEN_TONES[kitchenStateOfLine(item.kds_status).tone]"
									>{{ kitchenStateOfLine(item.kds_status).label }}</span
								></span
							>
							<span class="text-gray-500">{{
								formatCleaningPrice(item.amount)
							}}</span>
						</div>
					</div>
					<div class="border-t border-dashed border-gray-300 pt-2 space-y-1">
						<div class="flex justify-between text-sm">
							<span class="text-gray-700">{{ __("Order") }}</span>
							<span class="font-semibold">{{
								formatCleaningPrice(tablePaymentSummary.grand_total)
							}}</span>
						</div>
						<div
							v-if="tablePaymentSummary.tip_total > 0"
							class="flex justify-between text-sm"
						>
							<span class="text-gray-700">{{ __("Tips") }}</span>
							<span class="text-green-600 font-semibold"
								>+{{ formatCleaningPrice(tablePaymentSummary.tip_total) }}</span
							>
						</div>
						<div
							class="flex justify-between text-sm font-bold pt-1 border-t border-gray-200"
						>
							<span class="text-gray-900">{{ __("Total collected") }}</span>
							<!-- //// Neoffice — what the drawer kept, the change handed back taken off and the tip already in it (neoffice-maintenance#2163: 100 paid for 88 read « 100.00 »); see get_table_payment_summary -->
							<span class="text-green-700">{{
								formatCleaningPrice(tablePaymentSummary.collected_amount)
							}}</span>
						</div>
					</div>
					<!-- Invoice ref -->
					<p class="text-[10px] text-gray-400 mt-2">{{ tablePaymentSummary.invoice }}</p>
				</div>
				<div v-else-if="loadingPaymentSummary" class="flex justify-center py-4">
					<div
						class="animate-spin rounded-full h-6 w-6 border-b-2 border-gray-400"
					></div>
				</div>
			</template>
			<template #actions>
				<!-- //// Neoffice — the answers of a table to clean or paid are up to three (order again, not left yet, available): the small dialog wraps them onto a second line instead of cutting the last one off (the product owner, 08.11.2026) -->
				<div class="flex flex-wrap gap-2 w-full">
					<!-- //// Neoffice — order again on a paid table, whatever is left to serve: a paid table is not a table where the guests have left (a digestif, another bottle: the product owner, 08.11.2026) -->
					<Button
						class="flex-1"
						variant="subtle"
						data-test="paid-table-order-again"
						@click="orderAgainOnTheTable"
					>
						{{ __("Order again") }}
					</Button>
					<!-- //// Neoffice — the guests are still at the table: it stays to clean and the question comes back after the same minutes (the product owner, 08.11.2026) -->
					<Button
						v-if="cleaningTable?.guests_left_ask"
						class="flex-1 whitespace-nowrap"
						variant="subtle"
						data-test="guests-not-left-yet"
						@click="guestsNotLeftYet"
					>
						{{ __("Not left yet") }}
					</Button>
					<Button class="flex-1" variant="solid" @click="markTableAvailable">
						{{ __("Available") }}
					</Button>
					<!-- //// Neoffice — "Cleaning" is not offered while dishes are still to serve: the table goes to Cleaning by itself when the last one is delivered (the product owner, 08.11.2026) -->
					<Button
						v-if="cleaningTable?.status === 'Paid' && !dishesStillToServe"
						class="flex-1"
						variant="solid"
						theme="green"
						@click="confirmTableCleaning"
					>
						{{ __("Cleaning") }}
					</Button>
				</div>
			</template>
		</Dialog>
		<!-- //// Neoffice — ▲▲▲ end of the QR / table-lifecycle dialog region opened above. -->

		<!-- //// Neoffice — fetch another card: the dialog the floor plan's « ⋯ » menu opens (NeoResto lot 1, task 25). The -->
		<!-- //// « ⋯ » of the card row, below the floor plan, draws its own list in its menu. -->
		<CardPickerDialog v-if="restaurantStore.isEnabled" />
		<AddPortionsDialog :item="portionsToAdd" @close="portionsToAdd = null" />
	</div>
</template>

<script>
// Module-scoped init guard — prevents redundant heavy initialization
// when component remounts due to translationVersion changes.
// Tracks the profile+shift key so a user/shift change correctly re-initializes.
// biome-ignore lint/style/useConst: Reassigned from script setup lifecycle handlers.
let _initializedKey = null;
// biome-ignore lint/style/useConst: Reassigned from script setup lifecycle handlers.
let _posInitPromise = null;
</script>

<script setup>
import ShiftClosingDialog from "@/components/ShiftClosingDialog.vue";
//// Neoffice — the page of a closed session (28.12.2026; added files)
import SessionEndDrawer from "@/components/SessionEndDrawer.vue";
import { SESSION_CLOSED, useSessionEnd } from "@/composables/useSessionEnd";
import ShiftOpeningDialog from "@/components/ShiftOpeningDialog.vue";
import ClearCacheOverlay from "@/components/common/ClearCacheOverlay.vue";
import SessionLockScreen from "@/components/common/SessionLockScreen.vue";
//// Neoffice — the entries of the user's menu for the lock, and the dialog of the personal till code (NeoResto lot 1, 01.11.2026).
import TillCodeDialog from "@/components/common/TillCodeDialog.vue";
import TillLockMenuItems from "@/components/common/TillLockMenuItems.vue";
//// Neoffice — `import POSFooter from "@/components/common/POSFooter.vue";` was
//// REMOVED here with the BrainWise branding footer it imported (458d81a9 2026-03-20;
//// db22e2ae 2026-03-20 "remove POSFooter branding component to reclaim screen space").
import LoadingSpinner from "@/components/common/LoadingSpinner.vue";
import ManagementSlider from "@/components/pos/ManagementSlider.vue";
//// Neoffice — imports for the restaurant authoring dialogs rendered above: cash in/out
//// via Journal Entry Templates (6c598630, 2026-03-28), preparation workflows and
//// product options (d59036f1 2026-03-23, f23daabe 2026-03-27), the carte editor
//// (f2392119, 2026-03-22), the tips panel (c4460c61 + d08c57e7, 2026-03-23/29) and the
//// reservation dialog (ebc3ecc5, 2026-03-29). No upstream equivalent for any of them.
import CashInOutDialog from "@/components/pos/CashInOutDialog.vue";
//// Neoffice — the till's CloudPRNT printer and cash drawer (maintenance#1935).
import CashDrawerDialog from "@/components/pos/CashDrawerDialog.vue";
//// Neoffice — the sign-out dialog's notice of the held tickets it will erase (NeoResto lot 1, 08.11.2026).
import HeldTicketsNotice from "@/components/pos/HeldTicketsNotice.vue";
import WaitsForTheNetwork from "@/components/pos/WaitsForTheNetwork.vue"; //// Neoffice — said at the sign-out
import { useCloudPrntStore } from "@/stores/cloudPrnt";
//// Neoffice — asked on 2026-12-27
import { usePrinterNotices } from "@/composables/usePrinterNotices";
import { TIME_TO_ACT_MS } from "@/utils/printerTrouble";
//// Neoffice — « Stations and flows » replaces the workflows' list here too (21.12.2026)
import ServiceFlowEditor from "@/components/restaurant/ServiceFlowEditor.vue";
import ProductOptionsEditor from "@/components/restaurant/ProductOptionsEditor.vue";
import CardEditor from "@/components/restaurant/CardEditor.vue";
//// Neoffice — the menus: their tab, their list at the till, and their window (22.12.2026)
import MenuEditorDialog from "@/components/restaurant/MenuEditorDialog.vue";
import RestaurantMenuGrid from "@/components/restaurant/RestaurantMenuGrid.vue";
import RestaurantMenusTab from "@/components/restaurant/RestaurantMenusTab.vue";
import TipsPanel from "@/components/restaurant/TipsPanel.vue";
import ReservationDialog from "@/components/restaurant/ReservationDialog.vue";
import POSHeader from "@/components/pos/POSHeader.vue";
import BatchSerialDialog from "@/components/sale/BatchSerialDialog.vue";
import CouponDialog from "@/components/sale/CouponDialog.vue";
//// Neoffice — our customer form lives in CustomerFormDialog.vue (an added file); upstream's
//// CreateCustomerDialog.vue stays as upstream ships it. Same local name, so the template is unchanged.
import CreateCustomerDialog from "@/components/sale/CustomerFormDialog.vue";
import { applyVerificationPatch } from "@/utils/customerVerification";
//// Neoffice — the meta-driven customer editor (82fbfd9e, 2026-07-10) and the gift-card
//// hand-over dialog (703f2046, 2026-01-14); neither exists upstream.
import EditCustomerDialog from "@/components/sale/EditCustomerDialog.vue";
import GiftCardCreatedDialog from "@/components/sale/GiftCardCreatedDialog.vue";
import CustomerDialog from "@/components/sale/CustomerDialog.vue";
import DraftInvoicesDialog from "@/components/sale/DraftInvoicesDialog.vue";
//// Neoffice — the check of a cart paid on the phone (scanning in the shop, lot 4)
import ShopCartControl from "@/components/shop/ShopCartControl.vue";
//// Neoffice — send-to-kitchen dialog: the restaurant cart's non-payment exit
//// (c7f6932c, 2026-03-23).
import SendToKitchenDialog from "@/components/sale/SendToKitchenDialog.vue";
import InvoiceCart from "@/components/sale/InvoiceCart.vue";
import InvoiceHistoryDialog from "@/components/sale/InvoiceHistoryDialog.vue";
import ShiftHistoryDialog from "@/components/sale/ShiftHistoryDialog.vue";
import ItemSelectionDialog from "@/components/sale/ItemSelectionDialog.vue";
//// Neoffice — modifiers, the zero-price numpad and course selection: what a dish needs
//// and an article does not (4df0caf1 + 9f4e85df 2026-03-21, 1ff2fba2 2026-03-27).
import ItemModifiersDialog from "@/components/sale/ItemModifiersDialog.vue";
import { groupsAskedWhenOrdering } from "@/utils/optionGroups";
import PriceEntryDialog from "@/components/sale/PriceEntryDialog.vue";
import MenuSelectionDialog from "@/components/sale/MenuSelectionDialog.vue";
//// Neoffice — the dishes a menu's guest may have instead (layer 3b)
import { dishesOfCards } from "@/utils/menuChange";
import ItemsSelector from "@/components/sale/ItemsSelector.vue";
//// Neoffice — the day's appointments of a salon, in the middle column where the items are (NeoSalon, step 2, lot G4; added files).
import SalonAgenda from "@/components/sale/SalonAgenda.vue";
import AppointmentSheet from "@/components/sale/AppointmentSheet.vue";
import AppointmentBanner from "@/components/sale/AppointmentBanner.vue";
import MoveAppointmentDialog from "@/components/sale/MoveAppointmentDialog.vue";
import CancelAppointmentDialog from "@/components/sale/CancelAppointmentDialog.vue";
import NewAppointmentDialog from "@/components/sale/NewAppointmentDialog.vue";
import AppointmentCustomerDialog from "@/components/sale/AppointmentCustomerDialog.vue"; //// Neoffice
//// Neoffice — dialog for the "Repeat this appointment" gesture at the till (c729537 "feat(appointments): « Repeat this appointment » at the till").
import RepeatAppointmentDialog from "@/components/sale/RepeatAppointmentDialog.vue";
import { useAppointment } from "@/composables/useAppointment";
//// Neoffice — a phone's cart keeps its link on a held ticket, and a sale collected at another till is not collected here (28.12.2026)
import { OPEN_HELD_TICKET, phoneCartToHold, useShopCart } from "@/composables/useShopCart";
import { alreadyCollected, isAlreadyCollectedError, useSaleToCollect } from "@/composables/useSaleToCollect";
//// Neoffice — the door of an appointment (`/pos?appointment=`, voie 4, 19.11.2026; added file).
import { useAppointmentDoor } from "@/composables/useAppointmentDoor";
//// Neoffice — the way back to the agenda once an appointment is paid, and the agenda the till is left for (23.12.2026)
import { useBackToTheAgenda } from "@/composables/useBackToTheAgenda";
import { agendaOfTheTill } from "@/utils/wayBack";
import { useAppointmentsStore } from "@/stores/appointments";
//// Neoffice — the till's screen while its agenda is open: the whole width, no cart beside it, the sheet over the agenda (NeoSalon B', 16.11.2026)
import { tillLayout } from "@/utils/appointments";
//// Neoffice — the floor-plan editor and the per-table QR code: the POS starts from the room,
//// not the catalogue (0ebfda03 2026-03-20 "Phase 2 - visual floor plan editor"; c5208ba7
//// 2026-03-28 "QR button on table view"). The list of tables this block also imported
//// (TableSelector.vue) was never rendered: the floor plan selects the table. It is gone, with
//// its import (NeoResto lot 1, task 9; see NEOFFICE_FORK_MARKERS.md).
import FloorPlanEditor from "@/components/pos/FloorPlanEditor.vue";
//// Neoffice — the notices of a guest's order or payment, and what « View table » does (Daniel, 01.11).
import FloorNotices from "@/components/restaurant/FloorNotices.vue";
//// Neoffice — the strip of what waits at the stations that open over the till, and their panel (Daniel, 17.12.2026)
import StationAlerts from "@/components/restaurant/StationAlerts.vue";
import { useStationWatchStore } from "@/stores/stationWatch";
//// Neoffice — where the kitchen stands on each line of a paid table (the dialog of a table paid before the plates are out)
import { showsKitchenState } from "@/utils/lineKitchenState";
import { KITCHEN_TONES, kitchenStateOfLine, stillToServeCount } from "@/utils/paidTableLineState";
import { useFloorNoticesStore } from "@/stores/floorNotices";
import { useSeeFloorNotice } from "@/composables/useSeeFloorNotice";
//// Neoffice — the row of card buttons, and the dialog the floor plan's « ⋯ » menu opens to fetch another card (NeoResto lot 1, task 25).
import RestaurantCardTabs from "@/components/restaurant/RestaurantCardTabs.vue";
//// Neoffice — the families of the open card as buttons, and its search with the grid / list switch (NeoResto lot 1, 03.11.2026).
import CardFamilyChips from "@/components/restaurant/CardFamilyChips.vue";
import CardSearchBar from "@/components/restaurant/CardSearchBar.vue";
import CardPickerDialog from "@/components/restaurant/CardPickerDialog.vue";
import AddPortionsDialog from "@/components/restaurant/AddPortionsDialog.vue"; //// Neoffice — adds portions to a counted product (NeoResto lot 1, Daniel, 02.11.2026)
import TableQRCode from "@/components/restaurant/TableQRCode.vue";
//// Neoffice — the banner of the open table, with its QR button (NeoResto lot 1): it left this file, and the row of the cards.
import TableHeaderBar from "@/components/restaurant/TableHeaderBar.vue";
//// Neoffice — the click path of the QR button of a table: ask for its code and show it at once (NeoResto lot 1).
import { useTableQR } from "@/composables/useTableQR";
//// Neoffice — the tab of the till carries the till's name once a shift is open (NeoResto lot 1; utils/tabTitle.js).
import { useTillTabTitle } from "@/composables/useTillTabTitle";
//// Neoffice — the status badge of the open table is a label under its own context (NeoResto lot 1, task 9)
import { kitchenStatusLabel } from "@/utils/kitchenStatus";
//// Neoffice — the cart line of a card entry or of a menu course item, and the units it carries, are built in one place that a
//// test can reach (NeoResto lot 1, task 22).
import { cardItemToCartItem, menuItemToCartItem, withKnownUnits } from "@/utils/cartLineUnits";
//// Neoffice — « Commander la suite » / « Tout commander » release the courses a table holds back (service families, NeoResto lot 1).
import { orderHeldLines } from "@/composables/useHeldCourses";
import { heldLineTerms, storedRowTerms, storedRowWithoutItsCoupon } from "@/utils/linePriceTerms";
//// Neoffice — the payment window counts the offers that count, as the cart does (utils/offerOfTheLine.js)
import { offersThatCount } from "@/utils/offerOfTheLine";
import { lineBeyondTheLimit } from "@/utils/lineBeyondTheLimit"; //// Neoffice — the discount typed on a line and the limit of the till (27.12.2026)
//// Neoffice — the cart line an item stands for, for the price dialog (NeoResto lot 1, task 22, fix round 2).
import { cartLineOf } from "@/utils/cartRow";
import OffersDialog from "@/components/sale/OffersDialog.vue";
import OfflineInvoicesDialog from "@/components/sale/OfflineInvoicesDialog.vue";
//// Neoffice — the orders of the tables validated without the network: their list, and the chip of the table in front (24.12.2026)
import OrdersToSendDialog from "@/components/restaurant/OrdersToSendDialog.vue";
import OrderPlaceChip from "@/components/restaurant/OrderPlaceChip.vue";
import UnsettledCheckoutBanner from "@/components/sale/UnsettledCheckoutBanner.vue";
import { checkoutGuardName, checkoutTabGuard, currentUserId } from "@/utils/checkoutTabGuard";
import PaymentDialog from "@/components/sale/PaymentDialog.vue";
import ProductManagement from "@/components/sale/ProductManagement.vue";
import PromotionManagement from "@/components/sale/PromotionManagement.vue";
//// Neoffice — e-mail-the-invoice dialog (4239ea8d, 2026-03-24 "add email invoice
//// functionality with PDF attachment").
import AskForAddress from "@/components/sale/AskForAddress.vue";
import EmailInvoiceDialog from "@/components/sale/EmailInvoiceDialog.vue";
//// Neoffice — upstream imports ReturnInvoiceDialog here: it is opened by the tickets (InvoiceHistoryDialog) since 28.12.2026
import ExpenseDialog from "@/components/sale/ExpenseDialog.vue";
import WarehouseAvailabilityDialog from "@/components/sale/WarehouseAvailabilityDialog.vue";
import POSSettings from "@/components/settings/POSSettings.vue";
//// Neoffice — the grid of a restaurant card, drawn by its own component (NeoResto lot 1, task 13).
import RestaurantCardGrid from "@/components/restaurant/RestaurantCardGrid.vue";
//// Neoffice — on a phone, the order of an open table on a screen of its own and the options of a dish in a sheet
//// from the bottom, as the waiter mockup draws them (NeoResto lot 1, task 27).
import PhoneOrderScreen from "@/components/restaurant/phone/PhoneOrderScreen.vue";
import PhoneOptionsSheet from "@/components/restaurant/phone/PhoneOptionsSheet.vue";
import { PHONE_MAX_WIDTH, phoneOrderShown as tillShowsPhoneOrder } from "@/utils/phoneCard";
//// Neoffice — sub-category grouping helpers for the card's rows (7830619 "feat(restaurant): a card has sub-categories, the editor's rows say what they hold, and the item panel gives its family's colour back").
//// Neoffice — what chooses the flow of an order: the room of its table, on site or takeaway (22.12.2026)
import { orderPlace } from "@/utils/stationRouting";
import { categoryChipsOf, groupsOfCard, openingCategory, subcategoriesOf, visibleGroups } from "@/utils/cardGroups";
//// Neoffice — what the options of a line loaded from a server draft add to its price (task 27, fix round 1).
import { modifiersPriceAdjustment } from "@/utils/modifiersPrice";
import InvoiceManagement from "@/components/invoices/InvoiceManagement.vue";
import InvoiceDetailDialog from "@/components/invoices/InvoiceDetailDialog.vue";
import { useRealtimeStock } from "@/composables/useRealtimeStock";
// Card realtime updates are handled in restaurant.js store via startRealtimeCardListeners()
import { useSessionLock } from "@/composables/useSessionLock";
import { useGlobalShortcuts } from "@/composables/useKeyboardShortcuts";
//// Neoffice — the keyboard shortcuts help, a dialog opened from the user menu. It registers with
//// the global dialog state, which holds the shortcuts and the scanner capture back while it shows.
import ShortcutsDialog from "@/components/pos/ShortcutsDialog.vue";
import { useDialog } from "@/composables/useDialogState";
import { getDistinctUoms } from "@/utils/itemUoms";
import { usePOSEvents } from "@/composables/usePOSEvents";
//// Neoffice — see useCatalogueRefresh() below.
import { useCatalogueRefresh } from "@/composables/useCatalogueRefresh";
//// Neoffice — gift cards live on ERPNext-native Coupon Code / Promotional Scheme in our
//// fork, so the till needs this composable to read back the codes an invoice created
//// (703f2046, 2026-01-14 "add GiftCardCreatedDialog and debug logging").
import { useGiftCard } from "@/composables/useGiftCard";
import { useLocale } from "@/composables/useLocale";
//// Neoffice — the sync layer for the second, customer-facing screen; upstream has one
//// screen and no such composable (185c3c50, 2026-02-03 "use dynamic customer group and
//// territory lookup for customer display").
import { useCustomerDisplaySync } from "@/composables/useCustomerDisplaySync";
import { session } from "@/data/session";
import { useUserData } from "@/data/user";
import { parseError } from "@/utils/errorHandler";
import { syncFailure } from "@/utils/syncFailure"; //// Neoffice — see handleSyncAll
//// Neoffice — a session closed from another screen (utils/closedSession.js)
import { holdUnsentMarks, isClosedSessionError, sessionFate } from "@/utils/closedSession";
//// Neoffice — a table's order has several hands on it: what another device did of it meanwhile (24.12.2026)
import { isCheckoutCompletedError, isOrderChangedError, isOrderClosedError, othersChanged, othersChangedAfterThePayment } from "@/utils/sharedOrder";
import { useBillCheck } from "@/composables/useBillCheck";
import { useOpenTableFollowsTheRoom } from "@/composables/useOpenTableFollowsTheRoom";
import { cleanupUserSession } from "@/utils/sessionCleanup";
import { offlineWorker } from "@/utils/offline/workerClient";
import { balanceOf, whatIsLeftOf } from "@/utils/offline/couponsWaiting"; //// Neoffice — see theCouponIsTaken
//// Neoffice — the stock refresh is always on, every minute (NeoResto lot 1, task 13, ruling 84).
import { startAlwaysOnStockSync } from "@/utils/alwaysOnStockSync";
//// Neoffice — getItemWithPrice: the units the till keeps of an item, for the rows of an offline invoice taken back (task 22).
import { deductCachedBatchQty, getItemWithPrice } from "@/utils/offline/items";
import { cacheOfflineReceiptPayload } from "@/utils/offline/offlineReceiptCache";
//// Neoffice — the window after a payment, for an invoice and for a sale the server does not know yet (24.12.2026)
import { afterThePayment } from "@/utils/afterThePayment";
//// Neoffice — the tip of a sale still in the queue, on its paper (neoffice-maintenance#4252)
import { paperWithTheTip } from "@/utils/tillTips";
import { cacheInvoiceHistory, getCachedInvoiceHistory, toReplaceOfflineInvoice } from "@/utils/offline/sync"; //// Neoffice — `toReplaceOfflineInvoice`: see inPlaceOfTheCorrectedSale
import {
	hydrateLocalOnlyInvoice,
	//// Neoffice — asked before a receipt is sent to the printer of the server (24.12.2026)
	isLocalOnlyInvoiceName,
	printInvoice,
	printInvoiceByName,
	printWithSilentFallback,
	//// Neoffice — the pre-payment (provisional) ticket a restaurant hands the table before
	//// cashing in; it prints "THIS IS NOT A RECEIPT" (71050faf, 2026-03-25 "add provisional
	//// ticket print button in restaurant table view"). `git blame` credits the merge node
	//// c87d0e93 (2026-05-14) because that merge re-resolved this import list.
	printProvisionalTicket,
} from "@/utils/printInvoice";
//// Neoffice — what a restaurant's phone does once a sale is paid (kitchen test, 01.11): back to the tables, and the receipt window closes by itself after Print
import { closeAfterPrintMs, tabAfterPayment } from "@/utils/afterPayment";
//// Neoffice — the user's menu offers to install the app (kitchen test, 01.11)
import { useInstallEntry } from "@/composables/usePWAInstall";
//// Neoffice — the window that says how to install by hand, and what says that work is under way here (28.12.2026)
import { openInstallOffer } from "@/composables/useInstallOffer";
import { useWork } from "@/utils/atWork";
import { qzConnected, connect as qzConnect, disconnect as qzDisconnect } from "@/utils/qzTray";
//// Neoffice — the provisional ticket prints on the till's CloudPRNT printer, through the server (task 28a).
import { printProvisionalTicketFromTill } from "@/utils/provisionalTicket";
//// Neoffice — the kitchen ticket of the table's order, printed again from the till (utils/tillKitchenTicket.js).
import { kitchenTicketButton, printKitchenTicketFromTill, stationsWithAPrinter } from "@/utils/tillKitchenTicket";

//// Neoffice — FeatherIcon added to the frappe-ui import: the Neoffice header, the table
//// banner and the reworked success dialog draw their icons with it (87f168fe 2026-03-20
//// "align POS design with Neoffice theme"; 548757f7 2026-03-24).
import { Button, Dialog, FeatherIcon, createResource } from "frappe-ui";
//// Neoffice — the title of the receipt window, in the header that carries its one close cross (neoffice-maintenance#2163)
import { DialogTitle } from "reka-ui";
//// Neoffice — the opening of a table, and what the server is asked to read again the group of it (.1, .2) in front of the waiter (NeoResto lot 1, notes)
import { noteToReadAgain, useOpenTable } from "@/composables/useOpenTable";
//// Neoffice — a table paid while dishes are still to serve opens its payment, not a new order (the product owner, 08.11.2026)
import { tableIsPaidAtService } from "@/utils/tableStatus";
//// Neoffice — and a table of direct service (a bar, a counter) is opened again once its ticket is paid (the product owner, 08.11.2026)
import { defaultTableOf, orderIsUnderWay, reopenDirectTable } from "@/utils/directService";
//// Neoffice — the Back of a waiter's phone does not leave the till (the product owner, 08.11.2026)
import { useStayInTheApp } from "@/composables/useStayInTheApp";
import { useWaiterLock } from "@/composables/useWaiterLock";
//// Neoffice — see its file: what the page keeps running in a shared store while it is on screen (25.12.2026)
import { useWhileOnScreen } from "@/composables/useWhileOnScreen";
//// Neoffice — « Back » asks before it drops a dish taken off after it had left for the kitchen (NeoResto lot 1, product owner, 03.11.2026).
import LeaveTableDialog from "@/components/restaurant/LeaveTableDialog.vue";
import { useLeaveTable } from "@/composables/useLeaveTable";
//// Neoffice — the number of people at the table: the question, its dialog and the counter of portions per course (NeoResto lot 1, covers).
import CoversDialog from "@/components/restaurant/CoversDialog.vue";
//// Neoffice — « Move »: the order of a table goes to another table (asked on 20.12.2026)
import MoveTableDialog from "@/components/restaurant/MoveTableDialog.vue";
import { useMoveTable } from "@/composables/useMoveTable";
//// Neoffice — « Which beeper? » and its question (NeoResto, beepers layer 1)
import BeeperDialog from "@/components/restaurant/BeeperDialog.vue";
//// Neoffice — the question on the price of a menu one of whose dishes was taken off (14.12.2026)
import MenuDishRemovalDialog from "@/components/restaurant/MenuDishRemovalDialog.vue";
import { useBeeper } from "@/composables/useBeeper";
import CoverCounter from "@/components/restaurant/CoverCounter.vue";
import { useCovers } from "@/composables/useCovers";
//// Neoffice — on a phone, an order left brings the waiter back to the tables (product owner, 05.11.2026).
import { useReturnToTables } from "@/composables/useReturnToTables";
//// Neoffice — the till that opened in a cut reads everything again when the server is back (24.12.2026).
import { useReadAgainAfterACut } from "@/composables/useReadAgainAfterACut";
//// Neoffice — the open orders of the tables, kept on this device for a cut (24.12.2026)
import { useOrdersForACut } from "@/composables/useOrdersForACut";
//// Neoffice — an order validated while nobody answers stays on this device, and leaves by itself once the server is back (24.12.2026)
import { itStaysHere, useOrdersToSend, useSendingByItself, whyItCannotGo } from "@/composables/useOrdersToSend";
import { toTellTheCook } from "@/utils/atTheKitchen";
import { keyOf } from "@/utils/offline/ordersToSend";
import { checkoutAttempts } from "@/utils/checkoutAttempts";
import { begunOnline } from "@/utils/submitRequestId";
import { reasonOf } from "@/utils/noAnswer"; //// Neoffice — see mayBeBooked
import { NO_NUMBER_YET, saleOf } from "@/utils/offline/saleOfAnOrder";
//// Neoffice — what guests paid twice, from their phone and here (25.12.2026)
import { keepWhatWasPaidTwice, saidToGiveBack, toGiveBack } from "@/utils/offline/moneyToGiveBack";
//// Neoffice — one hand at a time on a sale of the queue: the one that sends it, or the waiter who corrects it (24.12.2026)
import { takeInHand } from "@/utils/offline/saleInHand";
//// Neoffice — whose a sale kept on this device is to delete (utils/offline/whoseExpense.js, 26.12.2026)
import { whyNotHerSale } from "@/utils/offline/whoseExpense";
import { sessionUserId } from "@/utils/offline/signedIn"; //// Neoffice — see correctedSale (stores/posCart.js)
//// Neoffice — the open orders the device keeps for a cut (utils/offline/tableOrders.js, 24.12.2026)
import { orderIsClosed } from "@/utils/offline/tableOrders";
//// Neoffice — the groups of the table (.1, .2): the pills, the question about the lines not sent, the name of a group (NeoResto lot 1, notes).
import MoveLinesDialog from "@/components/restaurant/MoveLinesDialog.vue";
import NoteNameDialog from "@/components/restaurant/NoteNameDialog.vue";
import TableNotePills from "@/components/restaurant/TableNotePills.vue";
import { useTableNotes } from "@/composables/useTableNotes";
import { putUnsentLinesBack, takeUnsentLines } from "@/utils/keepUnsentLines";
//// Neoffice — what the waiter changed of the lines already sent, and those the saved order has (24.12.2026)
import { extrasOf } from "@/utils/changedSentLines";
import { linesOfTheSavedOrder } from "@/utils/removedSentLines";
import { call } from "@/utils/apiWrapper";
//// Neoffice — reads the cash rounding step again once a shift is open (see utils/cashRounding.js).
import { ensureCashRounding } from "@/utils/cashRounding";
//// Neoffice — amounts in the site's number format (formatCurrency / formatCleaningPrice below).
import { formatCurrency as formatSiteCurrency, formatCurrencyNumber } from "@/utils/currency";
//// Neoffice — what became of an online surplus, said after the sale (voie 4, 19.11.2026)
import { surplusOutcomeMessage } from "@/utils/onlineSurplus";
//// Neoffice — the change of a sale, each money named when there are two (2026-12-24)
import { sayChangeGiven, totalsInCurrency } from "@/utils/currencyTender";
//// Neoffice — nextTick added to the vue import: several of our flows have to wait for
//// the cart to render before reaching into it — auto-opening the price numpad on a
//// zero-price item (5dddc528, 2026-01-14) and the modifiers dialog on a dish just added
//// (4df0caf1, 2026-03-21).
import { computed, nextTick, onMounted, onUnmounted, provide, ref, watch } from "vue";
import { useToast } from "@/composables/useToast";
//// Neoffice — a dish has a colour, an article has a barcode: the card and the cart show
//// a colour tile when there is no photo, and this decides black or white text on it
//// (6a4ff7b3, 2026-03-25 "apply color/name display to restaurant card view").
import { isLightColor } from "@/utils/itemColors";

import { useCustomerSearchStore } from "@/stores/customerSearch";
import { useItemSearchStore } from "@/stores/itemSearch";
import { useSerialNumberStore } from "@/stores/serialNumber";
import { useStockStore } from "@/stores/stock";
import { whatATapDoes } from "@/utils/portions";
import { menusInLines } from "@/utils/menuPortions"; //// Neoffice — the menus of a name the cart holds, for the menus per service (21.12.2026)
import { usePortionsStore } from "@/stores/portions"; //// Neoffice — the portions the kitchen made (NeoResto lot 1, Daniel, 02.11.2026)
//// Neoffice — used to decide from the CARD data whether a line is a stock item, instead
//// of inferring it from the stock store being populated (1a0abef1, 2026-03-31; import
//// blamed to 02f74451, 2026-03-31).
import { useStock } from "@/composables/useStock";
// Pinia Stores
import { usePOSCartStore } from "@/stores/posCart";
import { usePOSDraftsStore } from "@/stores/posDrafts";
import { usePOSOffersStore } from "@/stores/posOffers";
import { useReconnectRecovery } from "@/composables/useReconnectRecovery";
import { useCacheWriteWarning } from "@/composables/useCacheWriteWarning";
import { usePOSSettingsStore } from "@/stores/posSettings";
import { usePOSShiftStore } from "@/stores/posShift";
import { usePOSSyncStore } from "@/stores/posSync";
//// Neoffice — the restaurant store: tables, areas, cards, menus, modifiers, preparation
//// stations. The whole table-service model upstream does not have (87f168fe, 2026-03-20).
import { useRestaurantStore } from "@/stores/restaurant";
import { usePOSUIStore } from "@/stores/posUI";
import { useBootstrapStore } from "@/stores/bootstrap";
import { logger } from "@/utils/logger";
//// Neoffice — what keeps a shift open. Upstream imports canCloseShiftWithPendingExpenses (utils/shiftGuards.js) and asks it at each way to close: ours is asked in one place, which calls it (25.12.2026)
import { useClosingRule } from "@/composables/useClosingRule";
import { shouldValidateItemStock } from "@/utils/stockValidator";
//// Neoffice — « Offert » (NeoResto lot 1, task 24): the offered rows of a ticket, their approval before the payment, the
//// draft loaders keeping them offered, and the kitchen taking them with their dish.
import { useOfferedItemsStore } from "@/stores/offeredItems";
import { kitchenFollowers, offeredSourceFields } from "@/utils/offeredRows";
//// Neoffice — paying a part of the ticket (asked on 2026-12-20): the selection's own store, see stores/posSelection.js
import { restLeftOnTheDevice, usePOSSelectionStore } from "@/stores/posSelection";
//// Neoffice — paying a part of a table's ticket: the lines ticked move to a group of their own, on the server, and that group is paid
import { useTableSelection } from "@/composables/useTableSelection";

// Initialize stores
const cartStore = usePOSCartStore();
const shiftStore = usePOSShiftStore();
const uiStore = usePOSUIStore();
//// Neoffice — paying a part of the ticket: what is ticked is paid as a sale of its own, the rest waits in this store and comes back after
const selectionStore = usePOSSelectionStore();
//// Neoffice — what became of what the customer had paid online beyond her sale, for the dialog of the sale just booked ({ type, text } or null; voie 4, 19.11.2026)
const lastOnlineSurplusSaid = ref(null);
//// Neoffice — what the window after a payment says: an invoice, or a sale kept here (utils/afterThePayment.js)
const paidWindow = computed(() => afterThePayment(uiStore.lastInvoiceName));
//// Neoffice — and what the guests of that bill had already paid from their phone, as long as it is to be given back (utils/offline/moneyToGiveBack.js, 25.12.2026)
const paidTwiceSaid = computed(() => {
	const twice = toGiveBack.value.find(({ invoice }) => invoice === uiStore.lastInvoiceName);
	return twice ? saidToGiveBack(twice.place, twice.amount) : "";
});
//// Neoffice — the change of the last sale, each money as it was handed back: « 6.10 », « 6.55 € » (2026-12-24)
const lastChangeSaid = computed(() =>
	sayChangeGiven(uiStore.lastChangeAmount, uiStore.lastChangeInCurrency, shiftStore.profileCurrency, formatCurrency)
);
const offlineStore = usePOSSyncStore();
const draftsStore = usePOSDraftsStore();
const offersStore = usePOSOffersStore();
const posSettingsStore = usePOSSettingsStore();
const itemStore = useItemSearchStore();
const stockStore = useStockStore();
//// Neoffice — stock status per line, used by the restaurant card view which has no
//// stock column of its own (02f74451, 2026-03-31).
const { getStockStatus } = useStock();
const customerSearchStore = useCustomerSearchStore();
//// Neoffice — restaurant store instance for this page (87f168fe, 2026-03-20).
const restaurantStore = useRestaurantStore();
//// Neoffice — the floor alerts (NeoResto lot 1, Daniel, 01.11): the notices of a guest's order or payment, and « View table ». A paid table goes where tapping a paid table goes (the payment summary).
const floorNotices = useFloorNoticesStore();
const stationWatch = useStationWatchStore();
const { see: seeFloorNotice } = useSeeFloorNotice({
	onPaid: handleCleaningTableClicked,
	onOpened: handleTableSelected,
});
//// Neoffice — the guest alerts must reach the till wherever the waiter is: a table open, the page reloaded on it. The listeners were only started by the floor plan, which is not on the screen then.
watch(
	() => restaurantStore.isEnabled,
	(enabled) => {
		if (enabled) restaurantStore.startStatusPolling();
		//// Neoffice — opened in a cut, the preload that reads the rooms, the cards and the options does not run: they are given by the device (utils/keptAnswers.js, 24.12.2026)
		if (enabled && offlineStore.isOffline) restaurantStore.fetchFromNetwork();
	},
	{ immediate: true }
);
const bootstrapStore = useBootstrapStore();

// Back online after an offline start: reload tax rules, offers and items (D-R4-02)
//// Neoffice — useReadAgainAfterACut (below) reads the session, the settings, the articles and the taxes again after every cut; this one adds the offers and a worker given up
useReconnectRecovery({
	isOffline: () => offlineStore.isOffline,
	isReady: () => Boolean(_initializedKey),
	cart: cartStore,
	offers: offersStore,
	items: itemStore,
	profileName: () => shiftStore.profileName,
	settings: () => posSettingsStore.settings,
	worker: offlineWorker,
});
//// Neoffice — the ticket's offered rows (« Offert », task 24).
const offeredItems = useOfferedItemsStore();
// Note: settingsStore is an alias to posSettingsStore (same Pinia store singleton)
const settingsStore = posSettingsStore;

// Real-time stock updates
const { onStockUpdate } = useRealtimeStock();

//// Neoffice — the second screen is driven from here: enable/disable the mirror for the
//// open shift, tell it a sale completed, and be told when the CUSTOMER created their own
//// account on it. Upstream POSNext has one screen (185c3c50 2026-02-03; 912ef092
//// 2026-02-04 "improve UX for customer creation flow").
// Customer display sync
const {
	enableSync: enableDisplaySync,
	disableSync: disableDisplaySync,
	notifySaleComplete,
	onCustomerCreated,
} = useCustomerDisplaySync();

// Session lock (inactivity + tab-refocus)
//// Neoffice — `lock: lockSession` was removed with the "Lock Screen" button that called it (TillLockMenuItems locks now).
const {
	isLocked,
	configure: configureSessionLock,
	startActivityTracking,
	stopActivityTracking,
} = useSessionLock();

// POS Events system
const {
	onWarehouseChanged,
	onPricingChanged,
	onStockPolicyChanged,
	onSettingsChanged,
	onSalesOperationsChanged,
} = usePOSEvents();

//// Neoffice — the till's settings screen changed what it sells (its price list, item groups, brands, the unavailable
//// items, the variants, the pricing rules, its warehouse: NeoResto lot 1, task 13): its items are fetched from the
//// server, as its refresh button does (handleRefresh; see useCatalogueRefresh). Upstream changed none of these from
//// the till.
useCatalogueRefresh();

// Initialize toast
const { showSuccess, showError, showWarning, showInfo } = useToast(); //// Neoffice — showInfo: the way to install the app by hand (kitchen test, 01.11)
// An offline cache write lost because the worker is down is said, once in a while
useCacheWriteWarning(showWarning);

// Initialize logger
const log = logger.create("POSSale");

// User data composable
const { userName, userImage } = useUserData();

// Locale composable for RTL support
const { isRTL } = useLocale();

// Component refs
const itemsSelectorRef = ref(null);
const invoiceCartRef = ref(null);
const couponDialogRef = ref(null); //// Neoffice — the code an appointment was booked with goes through the coupon window (payAsChosenOnline).
//// Neoffice — the quantity typed in a field of the cart that is still focused is not in the cart yet (it is applied when the field is left):
//// everything that pays, sends or prints from the cart commits it first. F9 and Ctrl/Cmd+Enter run from that field, and a tap on a
//// phone does not always leave it (NeoResto lot 1, task 22, fix round 3).
function commitTypedQuantity() {
	invoiceCartRef.value?.commitTypedQuantity?.();
}
const offersDialogRef = ref(null);
//// Neoffice — handles the page needs on children that upstream does not have: the
//// send-to-kitchen dialog (c7f6932c), the modifiers dialog (4df0caf1), the price numpad
//// (1ff2fba2) and the menu course selector (9f4e85df). The cart handle (invoiceCartRef, ours
//// since 5dddc528 to open a zero-price line) is declared by upstream develop above, for F8.
const kitchenDialogRef = ref(null);
const itemModifiersRef = ref(null);
const priceEntryRef = ref(null);
const menuSelectionRef = ref(null);
const containerRef = ref(null);
// The item/cart split follows the container's own width (sidebar, banner, window)
const containerObserver =
	typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => updateLayoutBounds()) : null;
watch(containerRef, (el, oldEl) => {
	if (oldEl) containerObserver?.unobserve(oldEl);
	if (el) {
		containerObserver?.observe(el);
		updateLayoutBounds();
	}
});
const dividerRef = ref(null);
const pendingPaymentAfterCustomer = ref(false);
//// Neoffice — upstream settles an unanswered payment before these; not taken: ours asks the server for the sale by its request key (#2296)
const logoutAfterClose = ref(false);
const editCustomer = ref(null); // Customer being edited (null for create mode)
//// Neoffice — the cart pencil now opens the full meta-driven editor, kept separate from
//// the quick-create form above it (82fbfd9e, 2026-07-10 "full meta-driven customer edit
//// dialog (stays in the POS)").
const showEditCustomerDialog = ref(false); // Full meta-driven edit dialog
const showClearCacheDialog = ref(false);
const clearCacheOverlayRef = ref(null);
//// Neoffice — ▼▼▼ ~145 lines of restaurant state with no upstream counterpart: the
//// selected carte and category and their search / grid-list filtering (f2392119
//// 2026-03-22 "restaurant card system", c56eed4f + e172bdba + 8357bf87 2026-03-22), the
//// live QR tokens per table (c5208ba7 + f3affeaa, 2026-03-28), and the click paths that
//// turn a card entry into a cart line — colour and image carried over (6a4ff7b3,
//// 983130d3, f1e01ff1), price asked when it is 0 (c7696bb1, 2026-03-27), modifiers
//// opened by themselves and resolved with findLast so the dialog edits the line just
//// added rather than the first one with the same code (7e1376a3, 2026-03-31; b98cca7e,
//// eabe35e7, 5982e48e 2026-03-25), and menus routed to the course dialog (9f4e85df).
//// Neoffice — the tab of the menus (22.12.2026): whether their list is asked for, and whether it shows (several to sell now: a single one opens straight from the tab)
const menusOpen = ref(false);
const menusShown = computed(() => menusOpen.value && restaurantStore.servedMenus.length > 1);

// Restaurant card selection
const selectedCard = ref(null);
const selectedCardCategory = ref(null);
//// Neoffice — a card opens on the group its manager chose in the card editor, else on every group (asked on 18.12.2026: « un groupe
//// par défaut d'entrée »): choosing a card shows that group, and so does arriving on a table.
function selectCard(name) {
	menusOpen.value = false;
	selectedCard.value = name;
	selectedCardCategory.value = openingCategory(restaurantStore.shownCards.find((card) => card.name === name));
}
watch(
	() => cartStore.restaurantTable?.name || (cartStore.isTakeaway ? "takeaway" : null),
	(arrived) => {
		if (!arrived) return;
		//// Neoffice — another table opens on its card, not on the list of the menus left open (22.12.2026)
		menusOpen.value = false;
		const opening = openingCategory(restaurantStore.shownCards.find((card) => card.name === selectedCard.value));
		if (opening) selectedCardCategory.value = opening;
	}
);

// QR Self-Ordering state
//// Neoffice — the QR button of a table shows the table's code at once (NeoResto lot 1): the dialog that shows it and the
//// click path come from useTableQR, which asks the server at every press; the till keeps no copy of the codes it showed
//// (it kept one per table, which a table freed from another device left stale). The confirmation dialog that used to
//// come first, and its state, are gone.
const { showQRDialog, currentQR, handleQRButtonClick } = useTableQR({
	table: () => cartStore.restaurantTable,
	posProfile: () => settingsStore.settings.pos_profile || settingsStore.posProfile,
});
const cardSearchQuery = ref("");
const cardViewMode = ref("grid");
//// Neoffice — a card has two levels (NeoResto lot 1, product owner, 03.11.2026): its categories, and under each its sub-categories (utils/cardGroups.js); the chips choose a category,
//// then one of its sub-categories
//// Neoffice — the chips of the categories, with the colour each heading was given (asked on 20.12.2026)
const cardCategoryChips = computed(() => categoryChipsOf(selectedCardItems.value));
//// Neoffice — what a guest may have instead of a dish of a menu: the dishes of the cards of the till, with their prices (layer 3b, 14.12.2026)
const menuCardDishes = computed(() => dishesOfCards(restaurantStore.shownCards));
const selectedCardSub = ref(null);
const cardSubcategories = computed(() => subcategoriesOf(cardItemGroups.value, selectedCardCategory.value));
watch(selectedCardCategory, () => {
	selectedCardSub.value = null;
});
//// Neoffice — rows shown for the current category/sub-category selection and search (7830619 "feat(restaurant): a card has sub-categories, the editor's rows say what they hold, and the item panel gives its family's colour back").
const filteredCardGroups = computed(() =>
	visibleGroups(cardItemGroups.value, {
		category: selectedCardCategory.value,
		subcategory: selectedCardSub.value,
		query: cardSearchQuery.value,
	})
);
//// Neoffice — the groups of the card open: dishes only, the menus are on no card (22.12.2026)
const cardItemGroups = computed(() => groupsOfCard(selectedCardItems.value));
//// Neoffice — shownCards, not activeCards: a card opened by hand is a card of the row (NeoResto lot 1, task 25).
const selectedCardItems = computed(() => {
	if (!selectedCard.value) return [];
	const card = restaurantStore.shownCards.find((c) => c.name === selectedCard.value);
	return card?.items || [];
});

watch(
	//// Neoffice — shownCards, not activeCards (NeoResto lot 1, task 25)
	() => restaurantStore.shownCards,
	(cards) => {
		//// Neoffice — a selected card that left the list (its time slot ended, it was deactivated) kept the grid
		//// empty until the cashier clicked another tab; move to the first card instead (maintenance#1754).
		if (cards.length > 0 && !cards.some((card) => card.name === selectedCard.value)) {
			selectCard(cards[0].name);
		}
	},
	{ immediate: true }
);

//// Neoffice — the cards a cashier opened by hand from the « ⋯ » belong to the shift: the store drops them when it closes
//// (NeoResto lot 1, task 25). It is told the shift here, where the till knows it.
watch(
	() => shiftStore.currentShift?.name || null,
	(name) => restaurantStore.setTillShift(name),
	{ immediate: true }
);

//// Neoffice — a card opened by hand, from the « ⋯ » of the row or of the floor plan, is the one the cashier wants next:
//// it is selected, so that the next table opened shows it (NeoResto lot 1, task 25).
watch(
	() => restaurantStore.lastOpenedCard,
	(opened) => {
		if (!opened) return;
		//// Neoffice — a card opened by hand is chosen through selectCard, which shows the group its manager chose (asked on 18.12.2026)
		selectCard(opened.name);
	}
);

// Card item stock helpers
function getCardItemStock(cardItem) {
	if (!cardItem.item || cardItem.item_type !== "Item") return null;
	//// Neoffice — a product the kitchen counts by portions (NeoResto lot 1, Daniel, 02.11.2026) shows what is left of them, the cart's quantity taken off;
	//// a product whose stock is managed keeps the stock's count, and the server never counts the two together.
	const portionsLeft = portionsStore.leftOf(cardItem.item, cartQuantityOf(cardItem.item));
	if (portionsLeft !== null) return portionsLeft;
	if (!cardItem.is_stock_item) return null;
	return stockStore.getDisplayStock(cardItem.item);
}
function isCardItemOutOfStock(cardItem) {
	const stock = getCardItemStock(cardItem);
	if (stock === null) return false; // non-stock items are always available
	return stock <= 0;
}

//// Neoffice — the portions the kitchen made (NeoResto lot 1, Daniel, 02.11.2026). The store holds what the server says is left, the order on the
//// screen left out (its lines are in the cart); the tills are told when a portion is taken or added, and the page asks again when the card, the
//// order on screen or the list of products changes.
const portionsStore = usePortionsStore();
const greyOutSoldOut = computed(() => restaurantStore.restaurantSettings.grey_out_sold_out !== false);
// //// Neoffice — the two looks of the card's tiles (POS Settings: till_card_pictures, tile_colors), on unless the till switched them off; a till not migrated yet sends none: on
const settingIsOn = (value) => value === undefined || value === null || Boolean(Number(value));
function isCountedByPortions(cardItem) {
	return !!cardItem.item && cardItem.item_type === "Item" && portionsStore.isCounted(cardItem.item);
}
//// Neoffice — what the order on screen holds of a product, in its stock unit: the lines of the cart (the stock store's reservation does not follow a restaurant order; NeoResto lot 1, 02.11.2026)
function cartQuantityOf(code) {
	return cartStore.invoiceItems
		.filter((line) => line.item_code === code)
		.reduce((sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.conversion_factor) || 1), 0);
}
const portionsToAdd = ref(null);
function openAddPortions(cardItem) {
	portionsToAdd.value = {
		code: cardItem.item,
		name: cardItem.item_name || cardItem.label || cardItem.item,
		left: getCardItemStock(cardItem) ?? 0,
	};
}
const countableCodes = computed(() => {
	const codes = new Set();
	for (const card of restaurantStore.shownCards) {
		for (const entry of card.items || []) {
			if (entry.item_type === "Item" && entry.item && !entry.is_stock_item) codes.add(entry.item);
		}
	}
	// The dishes a menu offers for its courses are counted like the others
	for (const menu of restaurantStore.activeMenus) {
		for (const course of menu.courses || []) {
			for (const dish of course.items || []) if (dish.item) codes.add(dish.item);
		}
	}
	return [...codes];
});
function readPortions() {
	portionsStore.refresh(countableCodes.value, cartStore.currentDraftId || null);
}
//// Neoffice — the key, not the list: the list is a new array at every change of the cards, and the page asked for the same products ten times while it loaded (NeoResto lot 1, 02.11.2026)
watch(() => `${countableCodes.value.join(",")}|${cartStore.currentDraftId || ""}`, readPortions, { immediate: true });
let portionsDebounce = null;
function onPortionsUpdated() {
	clearTimeout(portionsDebounce);
	portionsDebounce = setTimeout(readPortions, 300);
}
onMounted(() => window.frappe?.realtime?.on("pos_portions_updated", onPortionsUpdated));
onUnmounted(() => {
	clearTimeout(portionsDebounce);
	window.frappe?.realtime?.off("pos_portions_updated", onPortionsUpdated);
});

//// Neoffice — ours from here: the cards of the menu, in the place of upstream's list of refs, which are above (logoutAfterClose)
// Card item display helpers (image / color / name fallback)
function getCardItemBgStyle(item) {
	if (item.image) return {};
	if (item.custom_color) return { backgroundColor: item.custom_color };
	return { backgroundColor: "#F3F4F6" };
}
//// Neoffice — the name of a dish over its well is drawn by RestaurantCardGrid.vue since NeoResto lot 1, task 13
//// (the helper that classed it here, getCardItemTextClasses, went with the grid).

function handleCardItemClick(cardItem) {
	//// Neoffice — what a sold-out dish does is the restaurant's choice (NeoResto lot 1, Daniel, 02.11.2026: « c'est le patron qui décide si on grise ou pas »):
	//// greyed out, it is refused, and a counted one opens the dialog that adds portions (the kitchen can make more); not greyed out, the order is
	//// taken and the till only says that none is left.
	const tap = whatATapDoes({
		soldOut: isCardItemOutOfStock(cardItem),
		greyOut: greyOutSoldOut.value,
		counted: isCountedByPortions(cardItem),
	});
	if (tap === "add-portions") return openAddPortions(cardItem);
	if (tap === "refuse") return;
	if (tap === "warn-and-order") {
		showWarning(__("{0}: none left", [cardItem.item_name || cardItem.label || cardItem.item]));
	}
	//// Neoffice — was an inline object that carried no unit at all: see cardItemToCartItem (NeoResto lot 1, task 22).
	const item = cardItemToCartItem(cardItem);
	const stationInfo = restaurantStore.getStationForItem(item.item_code, item.item_group, orderPlace(cartStore));
	if (stationInfo) {
		item.preparation_station = stationInfo.station;
	}

	// Check for zero-price items
	const itemRate = item.rate || 0;
	if (itemRate === 0) {
		// Restaurant mode with modifiers: show options first, price entry after if still 0
		//// Neoffice — only a group that is asked for opens the options here; one kept for later waits on the line (asked on 23.12.2026)
		if (asksItsOptions(item)) {
			//// Neoffice — a dish whose options dialog opens next is a line of its own (asked on 18.12.2026)
			cartStore.addItem(item, 1, false, null, { asksOptions: true });
			openTheOptionsOf(item);
			return;
		}
		// No modifiers: show price entry dialog
		if (priceEntryRef.value) {
			priceEntryRef.value.open(item);
		}
		return;
	}

	//// Neoffice — a dish that gets its options dialog is a line of its own (asked on 18.12.2026)
	const asks = asksItsOptions(item);
	cartStore.addItem(item, 1, false, null, { asksOptions: asks });
	if (asks) openTheOptionsOf(item);
}

//// Neoffice — only a menu the till sells now opens, whichever screen asked for it (gastro menus, layer 2, 13.12.2026)
function openMenu(asked) {
	const menu = restaurantStore.servedMenus.find((one) => one.name === (asked.menu || asked.name));
	if (menu) menuSelectionRef.value?.open(menu);
}

//// Neoffice — ▲▲▲ end of the restaurant carte / QR state region opened above.
// Debounce timer for offer reapplication
const offerReapplyTimer = ref(null);

// Performance: Cache previous cart state to avoid unnecessary reapplications
let previousCartHash = "";

//// Neoffice — upstream tracks here, in `editingOfflineContext`, the sale of the queue being corrected: it is on the cart (`cartStore.correctedSale`), and ends with it (24.12.2026)

// Helper function to compute cart hash
function computeCartHash() {
	return cartStore.invoiceItems
		.map(
			(i) =>
				`${i.item_code}-${i.quantity}-${i.rate}-${i.discount_percentage || 0}-${
					i.discount_amount || 0
				}-${i.uom || ""}-${i.warehouse || ""}`
		)
		.join("|");
}

// Promotion dialog
const showPromotionManagement = ref(false);

// Product Management dialog
const showProductManagement = ref(false);
const canAccessProductManagement = ref(false);
//// Neoffice — the button of an empty till opens the page of a new product at once (the card editor opens the same one); the menu keeps the list
const firstProduct = ref(null);
function addFirstProduct() {
	firstProduct.value = {};
	showProductManagement.value = true;
}
watch(showProductManagement, (open) => {
	if (!open) firstProduct.value = null;
});

// Settings dialog
const showPOSSettings = ref(false);
//// Neoffice — lets a caller open POS Settings directly on one tab, so "edit the
//// schedule" from the card editor lands on the schedule instead of the first tab
//// (6b38498b, 2026-03-27 "hide permanent card from schedule settings, add edit
//// schedule link").
const settingsInitialTab = ref("");

function openSettingsTab(tab) {
	settingsInitialTab.value = tab || "";
	showPOSSettings.value = true;
}

//// Neoffice — the card editor opened on one card by the till's settings (their « Edit », NeoResto lot 1, task 13);
//// opened from the rail, it opens on its first card as before.
const cardEditorCard = ref("");

function openCardEditor(card) {
	cardEditorCard.value = card || "";
	showCardEditor.value = true;
}

// Stock Lookup dialog (Products menu)
const showStockLookup = ref(false);

// Invoice Management dialog
const showInvoiceManagement = ref(false);

//// Neoffice — visibility flags for the sidebar tools upstream has no equivalent of:
//// cash in/out posted as a Journal Entry (6c598630, 2026-03-28), the carte / options /
//// workflow editors (f2392119, f23daabe, d59036f1), the tips panel (c4460c61 + d08c57e7)
//// and the reservation dialog (ebc3ecc5, 2026-03-29).
// Cash In/Out dialog
const showCashInOut = ref(false);

//// Neoffice — the till's CloudPRNT printer, followed while a session is open on this till: it says
//// whether the receipt prints on the server at validation (then the till prints nothing itself), the
//// printer's state for the header, and whether a cash drawer can be opened (maintenance#1935).
const cloudPrntStore = useCloudPrntStore();
const showCashDrawer = ref(false);
//// Neoffice — what the printer lacks is told when it happens, and after a sale whose receipt did not come out (asked on 2026-12-27)
const { saleBooked, saidAfterTheSale, noMoreDrawer } = usePrinterNotices(cloudPrntStore);
//// Neoffice — the drawers of the till's Star printer, by the money each one holds, when it has two (asked on 2026-12-22)
const cashDrawers = computed(() =>
	cloudPrntStore.secondDrawerMode
		? [
				{
					value: 1,
					label: shiftStore.currentProfile?.posa_cash_mode_of_payment || __("Cash"),
				},
				{ value: 2, label: cloudPrntStore.secondDrawerMode },
		  ]
		: []
);
//// Neoffice — stopped before the page is drawn again, never after (useWhileOnScreen, 25.12.2026)
useWhileOnScreen(
	() => (shiftStore.hasOpenShift ? shiftStore.profileName : null),
	(profile) => cloudPrntStore.follow(profile),
	//// Neoffice — when the page leaves the screen (was in an onUnmounted of its own)
	() => cloudPrntStore.stop(),
);

//// Neoffice — the tab of the till says which till it is once a shift is open, "Restaurant till · Neopos", so that the till,
//// the runner and the kitchen open side by side can be told apart (NeoResto lot 1). It is the same name the CloudPRNT watcher
//// above follows; utils/tabTitle.js is the one place that writes the title.
useTillTabTitle();

//// Neoffice — open state of the keyboard shortcuts help (user menu entry), see the import above.
const { isOpen: showShortcutsDialog } = useDialog("shortcuts");

//// Neoffice — « Contact support » in the user menu (19.12). The window is the theme's own (assist_client.js, loaded
//// by loadNeoAssist in main.js): the till only opens it. Nothing is shown until that client is there and says that
//// assistance is set up on this site.
function supportAvailable() {
	return Boolean(window.neo_assist && window.neo_assist.available && window.neo_assist.available());
}
function openSupport() {
	if (supportAvailable()) window.neo_assist.open_request();
}

// Restaurant editors
const showCardEditor = ref(false);
//// Neoffice — the window of the menus (22.12.2026)
const showMenuEditor = ref(false);
const showProductOptionsEditor = ref(false);
const showWorkflowEditor = ref(false);
const showTipsPanel = ref(false);
const showReservationDialog = ref(false);

//// Neoffice — the appointments of a salon (NeoSalon, step 2, lot G4): the rail's button swaps the middle column from the items to the day's
//// appointments; the list is read while the till is open, on a till whose tick is on (off by default, a shop till only).
const appointmentsStore = useAppointmentsStore();
const showAppointments = ref(false);
//// Neoffice — the entry is offered only where the site's booking answered for this till: a till ticked on a site that books nothing shows no agenda « unavailable » (13.11.2026)
const appointmentsOffered = computed(
	() => Boolean(settingsStore.appointmentsEnabled) && !appointmentsStore.unanswered,
);
//// Neoffice — the agenda is shown only while the entry is offered (it used to follow the tick alone)
const appointmentsShown = computed(() => showAppointments.value && appointmentsOffered.value);
//// Neoffice — emptied before the page is drawn again, never after: the agenda of the new page stayed empty (useWhileOnScreen, 25.12.2026)
useWhileOnScreen(
	() => Boolean(settingsStore.appointmentsEnabled) && shiftStore.hasOpenShift,
	(on) => {
		if (on) {
			appointmentsStore.start();
		} else {
			appointmentsStore.reset();
			showAppointments.value = false;
		}
	},
	//// Neoffice — when the page leaves the screen (was in an onUnmounted of its own)
	() => appointmentsStore.reset(),
);
//// Neoffice — the door of an appointment: `/pos?appointment=<booking>&date=<day>` opens the agenda on that day with the appointment's sheet open (voie 4, 19.11.2026)
//// Neoffice — and what the desk asked is remembered: once paid, the till goes back to the desk's agenda (23.12.2026)
let rememberTheDesk = null;
useAppointmentDoor({
	store: appointmentsStore,
	offered: appointmentsOffered,
	show: showAppointments,
	refused: computed(
		() => shiftStore.hasOpenShift && settingsStore.isLoaded && !settingsStore.appointmentsEnabled,
	),
	fromTheDesk: (row) => rememberTheDesk?.(row),
});
//// Neoffice — the desk's agenda this till is left for: the header's way out, and the way back of an appointment the desk asked to collect (23.12.2026)
const agendaUrl = computed(() =>
	agendaOfTheTill({
		url: bootstrapStore.data?.agenda_url,
		hasOpenShift: shiftStore.hasOpenShift,
		takesAppointments: Boolean(settingsStore.appointmentsEnabled),
	}),
);

// The sheet of the appointment open in the agenda, and the dialogs of the gestures that need one
const sheetShown = computed(() => appointmentsShown.value && Boolean(appointmentsStore.selected));
//// Neoffice — Jérémy, 16.11.2026: « masquer le panneau de droite, ça bouffe toute une partie de la partie rendez-vous » (utils/appointments.tillLayout)
const layout = computed(() =>
	tillLayout({
		isDesktop: uiStore.isDesktop,
		agenda: appointmentsShown.value,
		//// Neoffice — the appointment chosen in the agenda: its sheet takes the cart's place (tillLayout, NeoSalon B', 16.11.2026)
		selected: sheetShown.value,
		leftPanelWidth: uiStore.leftPanelWidth,
		mobileTab: uiStore.mobileActiveTab,
	}),
);
const gestureTarget = ref(null);
const showMoveAppointment = ref(false);
const showCancelAppointment = ref(false);
//// Neoffice — visibility flag for the repeat-booking dialog (c729537 "feat(appointments): « Repeat this appointment » at the till").
const showRepeatAppointment = ref(false);
const showNewAppointment = ref(false);
const newAppointmentStart = ref({ person: null, from: null });
const appointmentGestures = useAppointment();

//// Neoffice — an appointment taken on the phone by a name and a number has no customer: who they are is asked before it goes into the cart, so that the draft is made for them
//// (AppointmentCustomerDialog, 29.12.2026). « Walk-in Customer » goes on as before, with the walk-in customer; closed, nothing is collected.
const whoComes = ref(null);
const showWhoComes = ref(false);
async function onWhoComes(customer) {
	const appointment = whoComes.value;
	const { told, ...known } = customer || {};
	const taken = await collectAppointment(customer ? { ...appointment, ...known, noted: null } : appointment, true);
	// after what collecting says, which would take its place: this customer has no e-mail address. A refusal stays on the screen instead.
	if (taken && told) showWarning(told, 8000);
}

/** Collect an appointment: it goes into the cart (at today's prices) and the cashier is taken to it. */
//// Neoffice — `asked`: who comes has been asked already (onWhoComes, 29.12.2026)
async function collectAppointment(appointment, asked = false) {
	//// Neoffice — its ticket is on hold on this till: that ticket is opened, with what was added to it, never a second cart of the same appointment (28.12.2026). A cart that is not
	//// empty is refused by takeAppointment, as ever.
	const held = cartStore.isEmpty ? await draftsStore.heldTicketOf(appointment) : null;
	//// Neoffice — asked once, of a cart that can take it, and where the site can be asked (29.12.2026)
	if (!asked && !held && appointment.noted && cartStore.isEmpty && !offlineStore.isOffline) {
		whoComes.value = appointment;
		showWhoComes.value = true;
		return false;
	}
	const taken = held
		? await handleLoadDraft({
				...held,
				// The agenda knows the day it is on now
				appointment: { ...held.appointment, starts_at: appointment.starts_at, ends_at: appointment.ends_at },
		  })
		: await appointmentGestures.takeAppointment(appointment);
	//// Neoffice — says whether it was collected (onWhoComes)
	if (!taken) return false;
	appointmentsStore.select(null);
	showAppointments.value = false;
	appointmentsStore.refresh();
	handleTabSwitch("cart");
	//// Neoffice — the ticket on hold has it already
	if (!held) await payAsChosenOnline(cartStore.appointment?.pay_with);
	return true;
}

//// Neoffice — what a ticket put on hold keeps of the appointment in the cart, null for any other sale; `choice_waits`: what she chose to pay with still waits for the network (28.12.2026)
function appointmentToHold() {
	const { appointment } = cartStore;
	return appointment
		? { ...appointment, choice_waits: waitsForTheSite.value?.booking === appointment.booking }
		: null;
}

//// Neoffice — what the customer chose to pay with when she booked on the site (a code, a gift card, a session of her package; 24.12.2026) goes on the sale by itself, through the same
//// doors as the cashier's: the cashier has nothing to ask nor to type. What no longer counts (a code that ended, a package used since) is said, and the sale stays as it was.
async function payAsChosenOnline(choice) {
	waitsForTheSite.value = null;
	if (!choice) return;
	// The windows read the cart by their props: they get it at the next drawing
	await nextTick();
	//// Neoffice — cut off from the site: nothing can be checked, the choice waits (waitsForTheSite)
	const named = choice.title || choice.code || choice.package;
	const cut = offlineStore.isOffline;
	if (cut) {
		//// Neoffice — the appointment in the cart is named by `booking`; `name` does not exist on it, so the choice went on whatever cart was open when the network came back (28.12.2026)
		waitsForTheSite.value = { choice, booking: cartStore.appointment?.booking };
		showWarning(`${named}: ${__("The till is offline. This goes on the sale as soon as it is back.")}`);
		return;
	}
	const why =
		choice.kind === "Package of sessions"
			? await invoiceCartRef.value?.usePackage(choice.package)
			: await couponDialogRef.value?.applyCode(choice.code);
	//// Neoffice — the reason, said under the name of what she chose
	if (why) showWarning(`${named}: ${why}`);
}

//// Neoffice — the till cut off from the site for a moment (it restarts, the network drops) cannot check a code nor read a package: the choice waits, and goes on the same appointment, still in the
//// cart, once the till is back. It was said to be refused, and the cashier collected the full price of a session already paid (24.12.2026).
const waitsForTheSite = ref(null);
watch(
	() => offlineStore.isOffline,
	(offline) => {
		const waiting = waitsForTheSite.value;
		//// Neoffice — on the cart of that appointment only (see payAsChosenOnline)
		if (!offline && waiting && cartStore.appointment?.booking === waiting.booking) payAsChosenOnline(waiting.choice);
	},
);

function openMoveAppointment(appointment) {
	gestureTarget.value = appointment;
	moveProposal.value = null;
	showMoveAppointment.value = true;
}

//// Neoffice — a drop in the agenda: « Move » opens on the person and the hour dropped at, with the window's own check (NeoSalon B', 16.11.2026)
const moveProposal = ref(null);
function openMoveAppointmentTo({ appointment, person, day, time }) {
	gestureTarget.value = appointment;
	moveProposal.value = { person, day, time };
	showMoveAppointment.value = true;
}

function openCancelAppointment(appointment) {
	gestureTarget.value = appointment;
	showCancelAppointment.value = true;
}

//// Neoffice — opens the "Repeat this appointment" dialog, which asks the reservation for the recurring dates (c729537 "feat(appointments): « Repeat this appointment » at the till").
function openRepeatAppointment(appointment) {
	gestureTarget.value = appointment;
	showRepeatAppointment.value = true;
}

function openNewAppointment(start) {
	newAppointmentStart.value = start || { person: null, from: null };
	showNewAppointment.value = true;
}

// Invoice Detail dialog
const showInvoiceDetail = ref(false);
const selectedInvoiceForView = ref(null);

//// Neoffice — state for e-mailing the invoice (4239ea8d, 2026-03-24) and for handing
//// over the gift-card codes an invoice just created (703f2046, 2026-01-14).
// Email Invoice dialog
const showEmailInvoiceDialog = ref(false);
//// Neoffice — the customer of the sale just paid has no e-mail address: how the site asks for it, `{ invoice, words }` or null (29.12.2026). Read once the window is there, never waited for, and again
//// once the e-mail window closes: the invoice it sent may have left its address on the file.
const missingAddress = ref(null);
watch(
	() => (uiStore.showSuccessDialog && paidWindow.value.canBeMailed && !showEmailInvoiceDialog.value ? uiStore.lastInvoiceName : ""),
	async (invoice) => {
		//// Neoffice — see the block marker above: missing-address re-check guard
		if (!invoice && showEmailInvoiceDialog.value) return;
		if (missingAddress.value?.invoice !== invoice) missingAddress.value = null;
		if (!invoice || offlineStore.isOffline) return;
		try {
			const answer = await call("pos_next.api.email.get_missing_address", { invoice_name: invoice });
			const words = answer?.message ?? answer;
			//// Neoffice — see the block marker above: stale-answer guard before write
			if (uiStore.showSuccessDialog && uiStore.lastInvoiceName === invoice)
				missingAddress.value = words?.title ? { invoice, words } : null;
		} catch (error) {
			console.warn("The address of the customer could not be asked for:", error);
		}
	},
);

// Gift Card Created dialog
const showGiftCardCreatedDialog = ref(false);
const createdGiftCards = ref([]);

//// Neoffice — an appointment is paid: back to the agenda once the windows of the sale are closed (composables/useBackToTheAgenda, 23.12.2026)
const {
	waiting: backFromAnAppointment,
	leaving: leavingForTheAgenda,
	openedFromTheDesk,
	paid: appointmentPaid,
} = useBackToTheAgenda({
	busy: computed(
		() =>
			uiStore.showSuccessDialog ||
			showEmailInvoiceDialog.value ||
			showGiftCardCreatedDialog.value,
	),
	agendaUrl,
	cartIsEmpty: () => cartStore.isEmpty,
	offline: () => offlineStore.isOffline,
	showTheTillsAgenda: (day) => {
		if (!appointmentsOffered.value) return;
		showAppointments.value = true;
		handleTabSwitch("items");
		if (day && day !== appointmentsStore.date) appointmentsStore.setDay(day);
		else appointmentsStore.refresh();
	},
});
rememberTheDesk = openedFromTheDesk;

// Gift Card composable
const { getGiftCardsFromInvoice } = useGiftCard();

// Invoice history data (used by InvoiceManagement component)
const invoiceHistoryData = ref([]);

// Shift History dialog
const showShiftHistoryDialog = ref(false);

// Stock sync status
const isStockSyncActive = ref(false);

// Warehouses state and resource
const warehousesList = ref([]);

const warehousesResource = createResource({
	url: "pos_next.api.pos_profile.get_warehouses",
	makeParams() {
		return {
			pos_profile: shiftStore.profileName,
		};
	},
	auto: false,
	onSuccess(data) {
		const warehouses = data?.message || data || [];
		warehousesList.value = warehouses;
	},
	onError(error) {
		log.error("Error loading warehouses:", error);
		warehousesList.value = [];
	},
});

// Watch for profile changes to load warehouses
watch(
	() => shiftStore.profileName,
	(newProfile) => {
		if (newProfile) {
			warehousesResource.reload();
			loadProductManagementPermissions();
		}
	},
	{ immediate: true }
);

async function loadProductManagementPermissions() {
	try {
		const result = await call(
			"pos_next.api.product_management.get_product_management_permissions"
		);
		canAccessProductManagement.value = Boolean(result?.can_access);
	} catch (error) {
		log.error("Error loading product management permissions:", error);
		canAccessProductManagement.value = false;
	}
}

// Computed for warehouses - returns all warehouses for the company
const profileWarehouses = computed(() => {
	if (warehousesList.value.length > 0) {
		return warehousesList.value.map((w) => ({
			name: w.name,
			warehouse: w.warehouse_name || w.name,
		}));
	}
	// Fallback to profile warehouse if API hasn't loaded yet
	if (shiftStore.profileWarehouse) {
		return [
			{
				name: shiftStore.profileWarehouse,
				warehouse: shiftStore.profileWarehouse,
			},
		];
	}
	return [];
});

//// Neoffice — no canToggleRestaurant guard: nothing switches a till between retail and table
//// service on the device any more, the till's own POS Settings decide.

const canAccessShiftActions = computed(() => shiftStore.hasOpenShift);
const canRecordPosExpense = computed(
	() => canAccessShiftActions.value && shiftStore.allowPosExpense
);

/** Desk link only for users with the POSNext Manager role (from bootstrap API). */
const canSwitchToDesk = computed(() => Boolean(bootstrapStore.data?.can_switch_to_desk));

// Resize state
let resizeState = null;
let bodyStyleSnapshot = null;

//// Neoffice — no toggle handlers and no purge dialog: they cleared the cart and called
//// reset_all_tables (every table Empty) to flip the mode from the header, which is gone.

//// Neoffice — the phone's layout (below 768 px) and its order screen (NeoResto lot 1, task 27): on the order tab of
//// an open table or takeaway order of a restaurant till with cards, a phone shows PhoneOrderScreen where a tablet
//// shows the card grid; it steps aside while the table's QR code shows, which TableQRCode draws under it.
const phoneLayout = computed(() => uiStore.windowWidth < PHONE_MAX_WIDTH);
const phoneOrderShown = computed(() =>
	tillShowsPhoneOrder({
		width: uiStore.windowWidth,
		hasOpenShift: shiftStore.hasOpenShift,
		restaurant: Boolean(restaurantStore.isEnabled),
		//// Neoffice — shownCards, like the card row of a tablet (task 25 with task 27).
		cards: restaurantStore.shownCards.length,
		table: cartStore.restaurantTable,
		takeaway: cartStore.isTakeaway,
		tab: uiStore.mobileActiveTab,
		qrShown: showQRDialog.value,
	})
);

// Window resize listener (passive for better performance)
function handleWindowResize() {
	uiStore.setWindowWidth(window.innerWidth);
	updateLayoutBounds();
}

onMounted(async () => {
	window.addEventListener("resize", handleWindowResize, { passive: true });

	// Global keyboard shortcuts (F-keys also fire from the search input)
	// Skip if any dialog is open, the session is locked or the clear-cache overlay is
	// showing. isLocked/showClearCacheDialog aren't wired into uiStore.isAnyDialogOpen,
	// so they're checked explicitly here.
	useGlobalShortcuts(
		() => uiStore.isAnyDialogOpen || isLocked.value || showClearCacheDialog.value,
		{
			F4: () => itemsSelectorRef.value?.focusSearchInput(),
			F8: () => invoiceCartRef.value?.focusCustomerSearch(),
			F9: () => handleProceedToPayment(),
			//// Neoffice — the same three actions without a function key (see useKeyboardShortcuts):
			//// a Mac sends the F-keys to the system and some till keyboards have no fn key at all.
			"/": () => itemsSelectorRef.value?.focusSearchInput(),
			"Mod+k": () => invoiceCartRef.value?.focusCustomerSearch(),
			"Mod+Enter": () => handleProceedToPayment(),
		}
	);

	//// Neoffice — the orders of the guests were followed from here: see useOpenTableFollowsTheRoom, below (25.12.2026)

	// Set up real-time stock update listener
	const cleanup = onStockUpdate(async (stockUpdates) => {
		// Filter updates to only include items from our warehouse(s)
		const profileWarehouses = shiftStore.profileWarehouse
			? [shiftStore.profileWarehouse]
			: warehousesList.value.map((w) => w.warehouse_name || w.name);

		const relevantUpdates = stockUpdates.filter((update) =>
			profileWarehouses.includes(update.warehouse)
		);

		if (relevantUpdates.length > 0) {
			// Apply stock updates - Pinia auto-updates UI!
			stockStore.update(relevantUpdates);
			await offlineWorker.updateStockQuantities(relevantUpdates);
		}
	});

	// Set up POS events listeners
	// Listen to warehouse changes from settings
	onWarehouseChanged(async ({ newWarehouse, oldWarehouse }) => {
		log.info(`Event: Warehouse changed from ${oldWarehouse} to ${newWarehouse}`);
		await handleWarehouseChanged(newWarehouse);
	});

	// Listen to pricing changes from settings
	onPricingChanged(async ({ changes }) => {
		log.info("Event: Pricing settings changed", changes);

		// Update tax_inclusive setting if it changed
		if (changes.hasOwnProperty("tax_inclusive")) {
			const newTaxInclusive = changes.tax_inclusive.new;
			log.info(
				`Updating tax_inclusive from ${changes.tax_inclusive.old} to ${newTaxInclusive}`
			);

			// Update the cart store tax inclusive setting
			cartStore.setTaxInclusive(newTaxInclusive);

			// Reload tax rules to ensure they're applied with the new setting
			// This is critical because tax_inclusive affects how taxes are calculated
			try {
				log.info("Reloading tax rules with new tax_inclusive setting...");
				await cartStore.loadTaxRules(shiftStore.currentShift?.pos_profile, {
					tax_inclusive: newTaxInclusive,
				});
				log.info("Tax rules reloaded successfully");
			} catch (error) {
				log.error("Failed to reload tax rules:", error);
			}
		}

		// Recalculate cart items if there are any
		if (cartStore.invoiceItems.length > 0) {
			cartStore.invoiceItems.forEach((item) => {
				cartStore.recalculateItem(item);
			});
			cartStore.rebuildIncrementalCache();

			const message = changes.hasOwnProperty("tax_inclusive")
				? __("Tax mode updated. Cart recalculated with new tax settings.")
				: __("Discount settings changed. Cart recalculated.");

			showSuccess(message);
		} else if (changes.hasOwnProperty("tax_inclusive")) {
			// Show feedback even if cart is empty
			showSuccess(
				changes.tax_inclusive.new
					? __(
							"Prices are now tax-inclusive. This will apply to new items added to cart."
					  )
					: __(
							"Prices are now tax-exclusive. This will apply to new items added to cart."
					  )
			);
		}
	});

	// Listen to stock policy changes
	onStockPolicyChanged(({ changes, requiresReload }) => {
		log.info("Event: Stock policy changed", changes);

		if (changes.allow_negative_stock) {
			const isNowAllowed = changes.allow_negative_stock.new;

			const message = isNowAllowed
				? __("Negative stock sales are now allowed")
				: __("Negative stock sales are now restricted");

			showSuccess(message);
		}
	});

	// Listen to sales operations changes
	onSalesOperationsChanged(({ changes }) => {
		log.info("Event: Sales operations settings changed", changes);

		// Reload settings in the store to get fresh values
		posSettingsStore.reloadSettings();

		// Show notification for specific important changes
		const changeLabels = {
			allow_credit_sale: __("Credit Sale"),
			allow_return: __("Returns"),
			allow_write_off_change: __("Write Off Change"),
			allow_partial_payment: __("Partial Payment"),
			silent_print: __("Silent Print"),
		};

		const changedSettings = Object.keys(changes)
			.map((key) => changeLabels[key])
			.filter(Boolean)
			.join(", ");

		if (changedSettings) {
			showSuccess(__("{0} settings applied immediately", [changedSettings]));
		}
	});

	// Listen to general settings changes (catch-all for any setting change)
	onSettingsChanged(async ({ changes }) => {
		log.info("Event: Settings changed", changes);

		// Reload settings to ensure all computed properties are fresh
		await posSettingsStore.reloadSettings();

		// Reconfigure session lock in case security settings changed
		configureSessionLock({
			enabled: posSettingsStore.enableSessionLock,
			timeoutMinutes: posSettingsStore.sessionLockTimeout,
			//// Neoffice — lock at once on leaving the screen, or only after the delay (POS Settings.session_lock_on_leave).
			lockOnLeave: posSettingsStore.sessionLockOnLeave,
		});
	});

	// QZ Tray lifecycle — lazy connect when silent print is enabled
	watch(
		() => posSettingsStore.silentPrint,
		async (enabled) => {
			if (enabled) {
				await qzConnect();
			} else {
				await qzDisconnect();
			}
		},
		{ immediate: true }
	);

	// Store cleanup function for unmount
	onUnmounted(() => {
		cleanup();
		stopActivityTracking();
		qzDisconnect();
	});

	try {
		// Start timers for current time and shift duration
		shiftStore.startTimers();

		// Skip heavy initialization if already completed for this profile+shift
		// (e.g., remount from translationVersion change). Pinia stores are
		// singletons — their state survives component remounts.
		// We include the shift name in the key so that a different user's shift
		// (even on the same POS Profile) correctly triggers re-initialization.
		const currentInitKey = `${shiftStore.profileName}::${shiftStore.currentShift?.name}`;
		if (_initializedKey && _initializedKey === currentInitKey) {
			log.debug("Skipping init — already initialized (remount)");
			startActivityTracking();
			updateLayoutBounds();
			return;
		}

		// If another mount is already running init, wait for it instead of duplicating
		if (_posInitPromise) {
			log.debug("Init already in progress, waiting...");
			try {
				await _posInitPromise;
			} catch {
				// Original caller handles errors; this mount just waits
			}
			if (_initializedKey) startActivityTracking();
			updateLayoutBounds();
			return;
		}

		_posInitPromise = initPOS();
		await _posInitPromise;
		_posInitPromise = null;

		// Start session lock tracking only after POS is fully ready
		if (_initializedKey) startActivityTracking();

		updateLayoutBounds();
	} catch (error) {
		_posInitPromise = null;
		log.error("Error checking shift:", error);
	} finally {
		uiStore.setLoading(false);
	}

	async function initPOS() {
		const hasShift = await shiftStore.checkShift();

		if (!hasShift) {
			//// Neoffice — a page read again after the closing comes back to it (28.12.2026)
			if (!(await sessionEnd.restore())) uiStore.showOpenShiftDialog = true;
			return;
		}
		sessionEnd.forget(); //// Neoffice — a session is open: the last one is behind

		if (!shiftStore.currentProfile) return;
		//// Neoffice — the cash rounding step may still be unknown here (utils/cashRounding.js).
		ensureCashRounding();

		//// Neoffice — setters instead of `cartStore.posProfile = ...`. The production Vite build
		//// turns a direct write to a store-destructured binding into "Assignment to constant
		//// variable" at runtime — invisible in dev (b44f194b, 2026-03-21).
		cartStore.setPosProfile(shiftStore.profileName);
		cartStore.setPosOpeningShift(shiftStore.currentShift?.name);

		// Set warehouse context early (synchronous, no API call)
		if (shiftStore.profileWarehouse) {
			stockStore.setWarehouse(shiftStore.profileWarehouse);
		}

		// Fire independent operations in parallel while settings load.
		// Settings must complete before tax rules, but the rest are independent.
		const settingsPromise = posSettingsStore.loadSettings(shiftStore.profileName);

		const backgroundOps = Promise.allSettled([
			cartStore.setDefaultCustomer(),
			offlineStore.isOffline
				? offlineStore.checkOfflineCacheAvailability()
				: offlineStore.preloadDataForOffline(
						shiftStore.currentProfile,
						shiftStore.currentShift?.name
				  ),
			draftsStore.updateDraftsCount(),
			// Invoices queued in an earlier offline session: sync now, not on the next reconnect
			offlineStore.isOffline ? null : offlineStore.syncAllPending(),
		]);

		// Wait for settings (required for tax rules) + all background ops
		const [settingsResult] = await Promise.allSettled([settingsPromise, backgroundOps]);

		if (settingsResult.status === "rejected") {
			log.error("Failed to load POS settings:", settingsResult.reason);
			return;
		}

		log.info("POS Settings loaded:", {
			allowPartialPayment: posSettingsStore.allowPartialPayment,
		});

		// Configure session lock from settings
		configureSessionLock({
			enabled: posSettingsStore.enableSessionLock,
			timeoutMinutes: posSettingsStore.sessionLockTimeout,
			//// Neoffice — lock at once on leaving the screen, or only after the delay (POS Settings.session_lock_on_leave).
			lockOnLeave: posSettingsStore.sessionLockOnLeave,
		});

		// Load tax rules (depends on settings being loaded)
		await cartStore.loadTaxRules(shiftStore.profileName, posSettingsStore.settings);

		//// Neoffice — start mirroring to the second screen for this shift, and register the
		//// callback for a customer the CUSTOMER created on it: the new record is pushed into the
		//// cashier's search cache so it can be picked immediately instead of only after a
		//// refresh (185c3c50 2026-02-03; 912ef092 + f3cccb1b 2026-02-04).
		// Enable customer display sync
		if (shiftStore.currentShift?.name) {
			enableDisplaySync(
				shiftStore.currentShift.name,
				shiftStore.currentProfile?.currency || "EUR"
			);

			// Register callback for customer created from display
			onCustomerCreated(async (customerData) => {
				log.info("Customer created from display notification", customerData);
				// Add customer to search cache so they appear in search results
				await customerSearchStore.addCustomerToCache({
					name: customerData.name,
					customer_name: customerData.customer_name,
					mobile_no: customerData.mobile_no || "",
					email_id: customerData.email || "",
				});
				uiStore.showCustomerCreatedNotification(customerData);
			});
		}

		_initializedKey = `${shiftStore.profileName}::${shiftStore.currentShift?.name}`;

		//// Neoffice — paying a part of the ticket: a reload in the middle of a payment of a selection left the rest of the ticket on the device, it goes back on the cart
		const partBeingPaid = Number(restLeftOnTheDevice()?.part) || 0;
		selectionStore
			.recover(cartStore)
			.then((putBack) => {
				//// Neoffice — the part that was being paid is named, so nobody believes it was paid or sells it twice
				if (putBack)
					showWarning(
						__(
							"The page closed while a part of the ticket ({0}) was being paid. The rest is back in the cart: check in the tickets of the session that the part was paid.",
							[formatSiteCurrency(partBeingPaid, shiftStore.currency || "CHF")]
						)
					);
			})
			.catch((error) => log.warn("Could not put back the rest of a ticket:", error));

		//// Neoffice — paying a part of a restaurant table: a reload with the payment window open left the ticked lines on a group of their own that nobody pays (upstream has no
		//// such group, the cut is ours); they go back to the group they came from, and the waiter is told, or told to check the tickets when the payment had been sent.
		tableSelection
			.recoverTheCut()
			.then((left) => {
				if (!left) return;
				const group = Math.max(Number(left.note) - 1, 0);
				showWarning(
					left.paying
						? __(
								"The page closed while a part of a table was being paid. Check in the tickets of the session that group .{0} was paid: if it was not, it is still open on the table.",
								[group]
							)
						: __("The page closed while a part of a table was about to be paid: its lines are back on group .{0}.", [group])
				);
			})
			.catch((error) => log.warn("Could not give back the lines of a table:", error));
	}
});

watch(
	() => shiftStore.hasOpenShift,
	(value) => {
		if (value && typeof window !== "undefined") {
			updateLayoutBounds();
			return;
		}

		uiStore.showDraftDialog = false;
		uiStore.showHistoryDialog = false;
		uiStore.showReturnDialog = false;
	}
);

// Cart and customer offer synchronization is handled centrally in posCart.js via
// debouncedProcessOffers() inside offerQueue, so no duplicate reapplyOffer
// timers are needed here (running reapplyOffer outside offerQueue raced with
// processOffersInternal and skipped F&F re-evaluation).

// Watch for applied offers changes - handle when offers are added/removed
watch(
	() => cartStore.appliedOffers.length,
	() => {
		// When offers are added or removed, update the cart hash to reflect new state
		if (cartStore.invoiceItems.length > 0) {
			previousCartHash = computeCartHash();
		}
	}
);

// ============================================================================
// PERIODIC STOCK SYNC - Setup when items are loaded
// ============================================================================

// Track if periodic sync has been initialized
let periodicSyncConfigured = false;
let lastSyncWarehouse = null;
let lastSyncItemSignature = "";

// Watch for items to be loaded or changed, then configure periodic stock sync
watch(
	() => {
		const items = itemStore.allItems;
		const warehouse = shiftStore.profileWarehouse;
		const count = items.length;

		// Create signature from item codes to detect catalog changes even with same count
		const signature =
			count > 0
				? `${items[0]?.item_code || ""}-${items[Math.floor(count / 2)]?.item_code || ""}-${
						items[count - 1]?.item_code || ""
				  }`
				: "";

		return { count, warehouse, signature };
	},
	async ({ count, warehouse, signature }, oldValue) => {
		// Only proceed if we have a warehouse and items are loaded
		if (!warehouse || count === 0) return;

		const warehouseChanged = warehouse !== lastSyncWarehouse;
		const itemsChanged = signature !== lastSyncItemSignature;

		// Initial configuration when items first load
		if (!periodicSyncConfigured && count > 0) {
			log.info(`Items loaded (${count}), configuring periodic stock sync`);
			await setupPeriodicStockSync(warehouse);
			periodicSyncConfigured = true;
			lastSyncWarehouse = warehouse;
			lastSyncItemSignature = signature;
		}
		// Update configuration when warehouse changes or items change (including replacements)
		else if (periodicSyncConfigured && (warehouseChanged || itemsChanged)) {
			if (warehouseChanged) {
				log.info(
					`Warehouse changed (${lastSyncWarehouse} → ${warehouse}), updating periodic stock sync`
				);
			} else {
				log.info(
					`Items changed (catalog replacement or new items), updating periodic stock sync`
				);
			}
			await updatePeriodicStockSyncItems(warehouse);
			lastSyncWarehouse = warehouse;
			lastSyncItemSignature = signature;
		}
	}
);

onUnmounted(() => {
	window.removeEventListener("resize", handleWindowResize);
	containerObserver?.disconnect();
	stopResize();

	// Stop periodic stock sync on unmount
	offlineWorker.stopStockSync().catch(() => {});
});

// ============================================================================
// PERIODIC STOCK SYNC
// ============================================================================

/**
 * Setup and start periodic stock sync from worker (called when items first load)
 */
async function setupPeriodicStockSync(warehouse) {
	//// Neoffice — the listeners are attached whatever the refresh does (ruling 84: it is always on), so before it is started: a worker that falls while it is asked is followed by one that starts the refresh by itself
	//// (utils/offline/workerClient.js), and the quantities it brought were not listened to (27.12.2026).
	// Listen for stock sync completion events
	window.addEventListener("stockSyncComplete", handleStockSyncComplete);
	window.addEventListener("stockSyncError", handleStockSyncError);

	try {
		//// Neoffice — always on, every minute, with no switch and no interval (NeoResto lot 1, task 13, ruling 84).
		//// Upstream read `pos_stock_sync_settings` from the browser's storage and started the sync only when the
		//// till had switched it on, so the quantities on screen stayed as old as the till's last sale. The key an
		//// older till wrote is forgotten, not read (alwaysOnStockSync).
		// Get all currently loaded item codes from the item store
		const itemCodes = itemStore.allItems.map((item) => item.item_code);

		//// Neoffice — configured and started at the fixed interval, whatever the browser's storage says (see above).
		const { config, result } = await startAlwaysOnStockSync(offlineWorker, { warehouse, itemCodes });
		log.info("Periodic stock sync configured:", config);
		log.success("Periodic stock sync started:", result.status);
		isStockSyncActive.value = true;

		//// Neoffice — upstream attached its listeners here, after the start: they are attached above, before it.
		// Poll stock sync status every 10 seconds to update the indicator
		const statusPollInterval = setInterval(async () => {
			try {
				const status = await offlineWorker.getStockSyncStatus();
				isStockSyncActive.value = status.enabled;
			} catch (error) {
				// Ignore errors
			}
		}, 10000);

		// Cleanup on unmount
		onUnmounted(() => {
			clearInterval(statusPollInterval);
		});
	} catch (error) {
		log.error("Failed to setup periodic stock sync:", error);
	}
}

/**
 * Handle stock sync completion from worker
 */
async function handleStockSyncComplete(event) {
	const { updated, total, duration } = event.detail;

	log.success(`Background stock sync: ${updated}/${total} items updated in ${duration}ms`);

	// The worker has already updated IndexedDB
	// Now we need to refresh the Pinia stock store from IndexedDB or server
	if (updated > 0) {
		// Trigger a refresh of displayed stock
		// Note: refresh() now preserves reservations internally
		try {
			await stockStore.refresh(null, shiftStore.profileWarehouse);
		} catch (err) {
			log.error("Failed to refresh stock after background sync:", err);
		}

		// Refresh cache stats to update the "Last Sync" timestamp in the tooltip
		try {
			const stats = await offlineWorker.getCacheStats();
			itemStore.cacheStats = stats;
		} catch (error) {
			log.error("Failed to refresh cache stats:", error);
		}
	}
}

/**
 * Handle stock sync errors from worker
 */
function handleStockSyncError(event) {
	const { message } = event.detail;
	log.warn("Background stock sync error:", message);
}

/**
 * Update periodic stock sync with newly loaded items
 * Called when more items are loaded dynamically (pagination, background cache)
 */
async function updatePeriodicStockSyncItems(warehouse) {
	try {
		// Get all currently loaded item codes
		const itemCodes = itemStore.allItems.map((item) => item.item_code);

		// Reconfigure worker with updated item list
		await offlineWorker.configureStockSync({
			warehouse,
			itemCodes,
			// Keep existing interval setting
		});

		log.info(`Updated periodic stock sync with ${itemCodes.length} items`);
	} catch (error) {
		log.error("Failed to update periodic stock sync items:", error);
	}
}

/**
 * Offline invoices synced: replace local stock, batch and serial figures with server values
 */
async function handleOfflineInvoicesSynced() {
	useSerialNumberStore().clearCache();
	try {
		await Promise.all([
			stockStore.refresh(null, shiftStore.profileWarehouse),
			itemStore.refreshBatchSerialCache(),
		]);
	} catch (error) {
		log.error("Failed to refresh stock after offline sync:", error);
	}
}
window.addEventListener("offlineInvoicesSynced", handleOfflineInvoicesSynced);

//// Neoffice — the window « Sale kept on this device » is still open when its sale leaves: it says the invoice then, which is printed and mailed as any other (25.12.2026)
function theSaleOfTheWindowHasLeft({ detail }) {
	const booked = detail.find(({ sale }) => sale === uiStore.lastInvoiceName);
	if (!booked) return;
	uiStore.clearLastOfflinePrintDoc();
	uiStore.lastInvoiceName = booked.invoice;
}
window.addEventListener("offlineSalesBooked", theSaleOfTheWindowHasLeft);

// Cleanup event listeners on unmount
onUnmounted(() => {
	window.removeEventListener("stockSyncComplete", handleStockSyncComplete);
	window.removeEventListener("stockSyncError", handleStockSyncError);
	window.removeEventListener("offlineInvoicesSynced", handleOfflineInvoicesSynced);
	//// Neoffice — see above
	window.removeEventListener("offlineSalesBooked", theSaleOfTheWindowHasLeft);
});

// Handlers
async function handleShiftOpened() {
	uiStore.showOpenShiftDialog = false;
	sessionEnd.forget(); //// Neoffice — the last session is behind (28.12.2026)
	if (!shiftStore.currentProfile) return;

	//// Neoffice — setters again, same production-build hazard as above (b44f194b,
	//// 2026-03-21 "use setter functions for posProfile/posOpeningShift").
	cartStore.setPosProfile(shiftStore.profileName);
	cartStore.setPosOpeningShift(shiftStore.currentShift?.name);

	// Set warehouse context early (synchronous, no API call)
	if (shiftStore.profileWarehouse) {
		stockStore.setWarehouse(shiftStore.profileWarehouse);
	}

	// Mirror initPOS: fire independent operations in parallel while settings load
	const settingsPromise = posSettingsStore.loadSettings(shiftStore.profileName);

	const backgroundOps = Promise.allSettled([
		//// Neoffice — a cart already started (its session was closed from another screen, leaveAClosedSession) keeps its customer
		cartStore.isEmpty ? cartStore.setDefaultCustomer() : null,
		offlineStore.isOffline
			? offlineStore.checkOfflineCacheAvailability()
			: offlineStore.preloadDataForOffline(
					shiftStore.currentProfile,
					//// Neoffice — written as upstream v3.0.0 writes it: the merge dropped our Biome pass on this call
					shiftStore.currentShift?.name
			  ),
		draftsStore.updateDraftsCount(),
		// Invoices queued in an earlier offline session: sync now, not on the next reconnect
		offlineStore.isOffline ? null : offlineStore.syncAllPending(),
	]);

	// Wait for settings (required for tax rules) + all background ops
	const [settingsResult] = await Promise.allSettled([settingsPromise, backgroundOps]);

	if (settingsResult.status === "rejected") {
		log.error("Failed to load POS settings:", settingsResult.reason);
		return;
	}

	// Configure session lock from settings
	configureSessionLock({
		enabled: posSettingsStore.enableSessionLock,
		timeoutMinutes: posSettingsStore.sessionLockTimeout,
		//// Neoffice — lock at once on leaving the screen, or only after the delay (POS Settings.session_lock_on_leave).
		lockOnLeave: posSettingsStore.sessionLockOnLeave,
	});

	// Load tax rules (depends on settings being loaded)
	await cartStore.loadTaxRules(shiftStore.profileName, posSettingsStore.settings);

	//// Neoffice — the second screen must also come up when a shift is opened from here, not
	//// only on page init (185c3c50, 2026-02-03 "use dynamic customer group and territory
	//// lookup for customer display"); blame also names the merge 7604810e, which re-resolved
	//// this block.
	// Enable customer display sync when new shift opens
	if (shiftStore.currentShift?.name) {
		enableDisplaySync(
			shiftStore.currentShift.name,
			shiftStore.currentProfile?.currency || "EUR"
		);
	}

	_initializedKey = `${shiftStore.profileName}::${shiftStore.currentShift?.name}`;

	// Start session lock tracking now that a shift is open and POS is ready
	startActivityTracking();
	showSuccess(__("You can now start making sales"));
}

//// Neoffice — added function (no upstream equivalent). The session on screen may have been closed from another screen: it is
//// read again, and when it is no longer open the cashier is told and taken to a new one. The cart stays, to be paid there.
async function leaveAClosedSession() {
	const fate = await sessionFate(shiftStore.currentShift?.name, call);
	if (fate === "open") return false;
	uiStore.showPaymentDialog = false;
	const left = shiftStore.currentShift?.name; //// Neoffice — read before the till forgets it
	await shiftStore.checkShift();
	//// Neoffice — the warning is for a session replaced by another one; a closed one has its page (below)
	if (fate === "replaced") {
		showWarning(__("This session is closed. Open a new session to keep selling."));
		await handleShiftOpened();
	} else {
		disableDisplaySync();
		//// Neoffice — its end says who closed it, and the next session is one tap away (28.12.2026; the window of a new session opened here by itself, with a warning)
		sessionEnd.show(left);
	}
	return true;
}

//// Neoffice — added block (28.12.2026). A pad whose session is closed from the main till says it at once: the server tells the screens of its person, and a screen that slept asks when it
//// wakes. Nothing said it before the next payment. One's own closing is said by its own window.
const sessionEnd = useSessionEnd();
let askedAt = 0;
async function lookAtTheSession() {
	if (!shiftStore.currentShift?.name || offlineStore.isOffline || uiStore.showCloseShiftDialog) return;
	askedAt = Date.now();
	await leaveAClosedSession();
}
const onSessionClosed = (said) => said?.opening_shift === shiftStore.currentShift?.name && lookAtTheSession();
const onScreenAwake = () => {
	if (document.visibilityState === "visible" && Date.now() - askedAt > 30000) lookAtTheSession();
};
onMounted(() => {
	window.frappe?.realtime?.on?.(SESSION_CLOSED, onSessionClosed);
	document.addEventListener("visibilitychange", onScreenAwake);
});
onUnmounted(() => {
	window.frappe?.realtime?.off?.(SESSION_CLOSED, onSessionClosed);
	document.removeEventListener("visibilitychange", onScreenAwake);
});
//// Neoffice — what the opening window is told when it is opened from the end of a session
const afterTheEnd = ref({ profile: "", atOnce: false, reopen: "" });
function openAfterTheEnd(reopen = "") {
	const { pos_profile = "", without_float = false } = sessionEnd.end.value || {};
	afterTheEnd.value = { profile: pos_profile, atOnce: Boolean(without_float) && !reopen, reopen };
	sessionEnd.shown.value = false;
	uiStore.showOpenShiftDialog = true;
}
//// Neoffice — see afterTheEnd
watch(
	() => uiStore.showOpenShiftDialog,
	(open) => {
		if (!open) afterTheEnd.value = { profile: "", atOnce: false, reopen: "" };
	}
);
//// Neoffice — signing out erases the tickets held on this device: where there are some, or a sale that waits for the network, the window that says it asks first
function signOutFromTheEnd() {
	const waits = offlineStore.pendingInvoicesCount + ordersToSend.list.value.length + draftsStore.draftsCount;
	if (waits) uiStore.showLogoutDialog = true;
	else confirmLogout();
}

//// Neoffice — asked when the payment window opens, before any money moves (a card terminal charges from that window)
watch(
	() => uiStore.showPaymentDialog,
	(open) => {
		if (open && !offlineStore.isOffline) leaveAClosedSession();
	}
);

//// Neoffice — what the till lived on during a cut is read again once the server is back (24.12.2026)
useReadAgainAfterACut({
	bootstrap: bootstrapStore,
	settings: posSettingsStore,
	shift: shiftStore,
	offline: offlineStore,
	cart: cartStore,
	leaveAClosedSession,
});

//// Neoffice — see its import
useOrdersForACut();

async function handleShiftClosed(closed) {
	uiStore.showCloseShiftDialog = false;

	//// Neoffice — and it must stop when the shift closes: otherwise the customer display
	//// keeps showing the last cart of a closed shift (185c3c50, 2026-02-03).
	// Disable customer display sync when shift closes
	disableDisplaySync();

	//// Neoffice — the till stays on the closing: its Z, then sign out or open a session, whichever is tapped (validated on 28.12.2026). Upstream signs out at once when it was asked with the
	//// closing, before the Z came out, and else opens the window of the next session half a second later, the evening itself.
	logoutAfterClose.value = false;
	await sessionEnd.show(closed?.opening_shift);
}

//// Neoffice — ▼▼▼ ~280 lines of restaurant handlers, none of them upstream. Selecting,
//// releasing and cleaning a table (87f168fe 2026-03-20; 2aad6b2a 2026-03-30 makes Paid a
//// state distinct from Cleaning; 07d0d493 2026-03-29 expires the guest tokens with it),
//// the payment summary shown on a table guests paid themselves (34751a29 + 6bfa3117,
//// 2026-03-30), loading the SERVER draft when returning to an occupied table rather than
//// a local one (c8f9a36c + 8098e70a, 2026-03-21; c89fb981 2026-03-24 keeps local-draft
//// deletion out of restaurant mode), send-to-kitchen with a double-click guard
//// (b26150cc 2026-03-21; a1a74052 2026-03-22), modifiers priced into the grand total
//// (87b37ffd 2026-03-23) and free-text instructions kept apart from the modifier choices
//// (135bad1d 2026-03-23), takeaway tickets (80c90631 2026-03-26), the QR flow and the
//// receipt with VAT (c5208ba7 + f3affeaa 2026-03-28; 25ef6b34 2026-03-29). $patch is
//// used throughout because direct store writes break the production build (dd33c2f6,
//// 2026-03-21).
// Restaurant mode handlers
function handleTableSelected(table) {
	// Table selected, cart already configured by the floor plan (FloorPlanEditor)
}

const cleaningTable = ref(null);
const showCleaningDialog = ref(false);
const tablePaymentSummary = ref(null);
const loadingPaymentSummary = ref(false);

function formatCleaningPrice(amount) {
	//// Neoffice — the site's number format (System Settings, CHF 1'234.50 on a Swiss site) as everywhere on the till, see utils/currency.js (product owner, 2026-10-28), not the device's locale.
	return formatSiteCurrency(Number(amount) || 0, shiftStore.currency || "CHF");
}

async function handleCleaningTableClicked(table) {
	//// Neoffice — the waiter has the paid table in front of him: its « the guest paid » notice has said what it had to (it stayed after the table was opened, marked to clean, even freed; 08.11.2026)
	floorNotices.dismissPaymentsOf(table.name);
	//// Neoffice — a table paid while dishes are still to serve (Occupied, told paid by the floor) shows the dialog of a paid table, with what is left to serve (the product owner, 08.11.2026)
	cleaningTable.value = tableIsPaidAtService(table)
		? { ...table, status: "Paid", stillToServe: table.order_summary.item_count || 0 }
		: table;
	tablePaymentSummary.value = null;
	showCleaningDialog.value = true;
	// Load payment details
	loadingPaymentSummary.value = true;
	try {
		const result = await call("pos_next.api.restaurant.get_table_payment_summary", {
			table_name: table.name,
		});
		tablePaymentSummary.value = result;
	} catch {
		/* ignore */
	}
	loadingPaymentSummary.value = false;
}

async function confirmTableCleaning() {
	if (!cleaningTable.value) return;
	try {
		await call("pos_next.api.restaurant.update_table_status", {
			table_name: cleaningTable.value.name,
			status: "Cleaning",
		});
		//// Neoffice — no copy of the table's QR code is kept here to drop: useTableQR asks the server at every press.
		showCleaningDialog.value = false;
		showSuccess(__("Table marked for cleaning"));
		cleaningTable.value = null;
	} catch (e) {
		showError(e.message || __("Failed to update table status"));
	}
}

//// Neoffice — the dialog of a table paid while dishes are still to serve: it says how many are left, and the waiter orders again on the table or frees it (the product owner, 08.11.2026)
//// Neoffice — read from the summary the dialog has just fetched, not from the floor's last read: a dish delivered since would still be told as to serve (the product owner, 08.11.2026)
const dishesStillToServe = computed(() => {
	const fromTheFloor = cleaningTable.value?.stillToServe;
	if (fromTheFloor === undefined || fromTheFloor === null) return 0;
	return stillToServeCount(tablePaymentSummary.value?.items, fromTheFloor, restaurantStore.isPaperOnly);
});

async function orderAgainOnTheTable() {
	const table = cleaningTable.value;
	if (!table) return;
	showCleaningDialog.value = false;
	cleaningTable.value = null;
	await openTable(table);
}

//// Neoffice — the guests of a table to clean have not left: it stays in Cleaning and the « Guests left? » question starts its wait again (the product owner, 08.11.2026)
async function guestsNotLeftYet() {
	if (!cleaningTable.value) return;
	try {
		await call("pos_next.api.restaurant.keep_table_for_guests", {
			table_name: cleaningTable.value.name,
		});
		showCleaningDialog.value = false;
		cleaningTable.value = null;
		showSuccess(__("Noted: the question comes back later"));
	} catch (e) {
		showError(e.message || __("Failed to update table status"));
	}
}

async function markTableAvailable() {
	if (!cleaningTable.value) return;
	try {
		await call("pos_next.api.restaurant.mark_table_available", {
			table_name: cleaningTable.value.name,
		});
		//// Neoffice — no copy of the table's QR code is kept here to drop: useTableQR asks the server at every press.
		showCleaningDialog.value = false;
		cleaningTable.value = null;
	} catch (e) {
		showError(e.message || __("Failed to update table status"));
	}
}

//// Neoffice — the QR button of a table shows the table's code at once, with no question first: its click path
//// (handleQRButtonClick, and the second step that followed the confirmation dialog) lives in
//// composables/useTableQR.js, taken above, where a test can reach it (this page is too large to mount in one).

//// Neoffice — a table's QR code asked for from the floor (NeoResto lot 1, task 26): the list's QR button, a long press on
//// the plan. It goes through the order view's own entry, for the table pressed. The one line to reconnect at the merge
//// with useTableQR (Task 9d+9e): its click path takes the table it is handed, and this calls it with that table.
function handleShowTableQR(table) {
	return handleQRButtonClick(table);
}

async function handleStartTakeaway() {
	await cartStore.clearCart();
	try {
		const number = await call("pos_next.api.restaurant.get_next_takeaway_number");
		cartStore.$patch({
			isTakeaway: true,
			takeawayNumber: number,
		});
	} catch (err) {
		cartStore.$patch({
			isTakeaway: true,
			//// Neoffice — the server gives it when the order leaves (24.12.2026)
			takeawayNumber: NO_NUMBER_YET,
		});
	}
}

function handleLoadTableDraft(draft) {
	// Set the restaurant table so the UI switches from floor plan to items view
	const table = restaurantStore.tables.find((t) => t.name === draft.restaurant_table);
	if (table) {
		cartStore.setRestaurantTable(table);
	}

	// Restore cart items from the draft
	if (draft.items && draft.items.length > 0) {
		for (const item of draft.items) {
			cartStore.addItem(item, item.quantity || item.qty || 1);
		}
	}

	// Restore customer
	if (draft.customer) {
		cartStore.setCustomer(draft.customer);
	}

	// Restore draft ID for future updates
	if (draft.draft_id) {
		cartStore.$patch({ currentDraftId: draft.draft_id });
	}

	// Restore KDS status
	if (draft.kds_status) {
		cartStore.setKdsStatus(draft.kds_status);
	}

	// Mark as no unsent changes since we just loaded
	cartStore.markChangesSent();

	showSuccess(__("Draft invoice loaded successfully"));
}

function handleLoadServerDraft(order) {
	// Restore cart items from server draft
	if (order.items && order.items.length > 0) {
		for (const item of order.items) {
			// Calculate modifier price adjustment from saved JSON
			//// Neoffice — read by the one helper every path that loads a line uses (utils/modifiersPrice.js;
			//// NeoResto lot 1, task 27, fix round 1): same sum as the loop it replaces.
			const modifierPriceAdjustment = modifiersPriceAdjustment(item.posa_item_modifiers);
			cartStore.addItem(
				{
					item_code: item.item_code,
					item_name: item.item_name,
					rate: item.rate,
					uom: item.uom,
					preparation_station: item.preparation_station,
					posa_special_instructions: item.posa_special_instructions,
					posa_item_modifiers: item.posa_item_modifiers,
					_modifiers_applied: modifierPriceAdjustment || 0,
					//// Neoffice — an offered row of the draft comes back offered: its flag and list price (task 24).
					...offeredSourceFields(item),
				},
				item.qty || 1
			);
		}
	}

	// Restore customer
	if (order.customer) {
		cartStore.setCustomer(order.customer);
	}

	// Store the server draft ID for future updates
	cartStore.$patch({ currentDraftId: order.name });

	// Restore KDS status
	if (order.kds_status) {
		cartStore.setKdsStatus(order.kds_status);
	}

	// Mark as no unsent changes since we just loaded from server
	cartStore.markChangesSent();
}

//// Neoffice — the number of people at the table: the question, its dialog and the counter of portions per course (NeoResto lot 1, covers). A table opened empty asks by itself, through useOpenTable.
const covers = useCovers();
const moveTable = useMoveTable();
//// Neoffice — the table the covers' question and the group's name are about, as the header says it (a phone's dimmed header is hidden by the dialog's scrim; product owner, 05.11.2026).
const dialogTable = computed(() => (cartStore.restaurantTable ? notes.label.value || cartStore.restaurantTable.table_name || "" : ""));
//// Neoffice — the beeper handed to the guest (NeoResto, beepers layer 1): the question and its window; an order opened empty asks by itself, through useOpenTable, after « How many people? » when both are asked.
const beeper = useBeeper();
const beeperTable = computed(() => (cartStore.isTakeaway ? cartStore.takeawayNumber || "" : dialogTable.value));
watch(
	() => cartStore.coversAsk,
	(asked) => {
		if (asked === null) beeper.releaseAfterCovers();
	},
);
//// Neoffice — on a phone, an order left (sent, called, paid, put back) brings the waiter back to the tables, not onto the empty cart (product owner, 05.11.2026).
useReturnToTables({ cart: cartStore, ui: uiStore, isPhone: phoneLayout });
//// Neoffice — the groups of the table (.1, .2) in front of the waiter: the label of the table, the pills, and the gestures that switch, add and name a group (NeoResto lot 1, notes). Taken once, for the header, the phone and the dialogs.
const notes = useTableNotes();

//// Neoffice — « Back » from a table, on the tablet's header and on the phone's screen alike: with a dish taken off after it had left for the kitchen it asks first (see composables/useLeaveTable), else it clears the cart as it always did.
const { openTable } = useOpenTable();
//// Neoffice — the orders validated without the network: they wait on this device and leave once the server is back (24.12.2026)
const ordersToSend = useOrdersToSend();
const { sendNow, openOrder, giveUp } = useSendingByItself({
	paying: () => uiStore.showPaymentDialog || isProcessingPayment.value,
	openTable,
	sales: {
		waiting: async () => (await offlineWorker.getOfflineInvoices()).map((row) => ({ sale: row.offline_id, failed: Boolean(row.sync_failed) })),
		send: () => offlineStore.syncAllPending(),
	},
});
const showOrdersToSend = ref(false);
const sendingOrder = ref("");
async function openAWaitingOrder(order) {
	if (await openOrder(order)) showOrdersToSend.value = false;
}
async function sendAWaitingOrder(order) {
	sendingOrder.value = order.key;
	try {
		await sendNow(order);
	} finally {
		sendingOrder.value = "";
	}
}
async function dropAWaitingOrder(order) {
	//// Neoffice — one that was sent and never answered may be at the kitchen: the site says it (24.12.2026)
	const isGone = await giveUp(order);
	// It was in front of the waiter: what he looks at is no order any more
	if (isGone && cartStore.keptOrder?.key === order.key) await cartStore.clearCart();
}
//// Neoffice — paying a part of a table's ticket (asked on 2026-12-20): cutting the group before the payment window opens, and giving the lines back when it closes unpaid
const tableSelection = useTableSelection({ cartStore, selectionStore, openTable, showError, showWarning });
//// Neoffice — and nothing of this page takes the phone of a waiter out of the app: the Back stays on the page (the product owner, 08.11.2026)
const waiterLock = useWaiterLock();
//// Neoffice — nor does it take away an order: on a phone that has the till installed the Back closed it, and the dishes typed and not validated were lost (seen on 28.12.2026)
const isUnderWay = computed(
	() => isLocked.value || uiStore.isAnyDialogOpen || orderIsUnderWay(cartStore.restaurantTable, cartStore.invoiceItems)
);
useStayInTheApp(() => waiterLock.locked.value || isUnderWay.value);
const leaveTable = useLeaveTable({
	cartStore,
	send: sendCancellationToKitchen,
	//// Neoffice — wires the lines-kept restore below into the leave-table flow (5d45e4eb "putting an order back as it was keeps the lines added and not sent")
	putBack: putTheTableBack,
	leave: () => cartStore.clearCart(),
});

//// Neoffice — « Put the order back as it was »: the table is read again, as the kitchen has it, and the lines the waiter added and has not sent are put back on it, not lost (Daniel, 03.11).
//// `stillCorrects`: the sale made without the network that he corrects is still the one, unless its order was closed (24.12.2026).
async function putTheTableBack({ stillCorrects = true } = {}) {
	const kept = takeUnsentLines(cartStore.invoiceItems);
	//// Neoffice — the order put back is the one of the group in front of the waiter (NeoResto lot 1, notes), else the table would open on its lowest group; a table with one group is read exactly as before.
	if (await openTable(cartStore.restaurantTable, { ...noteToReadAgain(cartStore), stillCorrects })) putUnsentLinesBack(cartStore, kept);
}

//// Neoffice — the bill shown here was settled at another device before its payment left (24.12.2026): the waiter is back at the tables, as after a payment, and not asked how many new
//// guests there are. A dish he had just added is paid by nobody: it stays in front of him, on its table.
async function leaveTheOrderSettledElsewhere() {
	if (takeUnsentLines(cartStore.invoiceItems).length) return putTheTableBack({ stillCorrects: false });
	await cartStore.clearCart();
	backToTheTablesOnAPhone();
}

//// Neoffice — the order was paid or cancelled at another device while it was open here (24.12.2026): nothing was written. The table is read again, and the dishes this waiter had added
//// stay in front of him, not sent, for a new order.
async function keepTheDishesOfAClosedOrder() {
	cartStore.theOrderIsClosed();
	//// Neoffice — one that waited on this device is not the closed order's any more: its dishes are in front of the waiter
	if (cartStore.keptOrder) await ordersToSend.drop(cartStore.keptOrder.key);
	const hasDishes = takeUnsentLines(cartStore.invoiceItems).length > 0;
	await putTheTableBack({ stillCorrects: false });
	showWarning(
		hasDishes
			? __("The order of this table was paid or cancelled at another device. The dishes you added are still here: validate them to start a new order.")
			: __("The order of this table was paid or cancelled at another device. Nothing was sent.")
	);
}
//// Neoffice — one that waited on this device and is opened again after that: the waiter is shown what is left of it at once, not the whole of the closed order until he validates (25.12.2026)
watch(() => cartStore.keptOrder?.closed, (closed) => closed && !offlineStore.isOffline && keepTheDishesOfAClosedOrder());

//// Neoffice — the phone has asked about the lines not sent itself and says so, so that the question is not asked a second time (`unsentAsked`); the tablet's header emits no such news.
function closeTable(options) {
	return leaveTable.requestLeave({ unsentAsked: Boolean(options?.unsentAsked) });
}

//// Neoffice — the order saved without the dishes taken off, which is how the kitchen is told (a printer that had the dish cancels it on paper; the screen drops it). Only the lines the saved order has go with it: a line not sent yet
//// is not sent by a cancellation, and a course held back stays (the order is rebuilt from the lines it is handed). The order's own kitchen status is left as the cart has it.
//// Neoffice — a function, not a constant: `useLeaveTable`, above, is handed it as the page opens, and a constant does not exist yet there (the page then opens on nothing, 24.12.2026)
function sendCancellationToKitchen() {
	return saveTheSentLines(__("Cancellation sent to the kitchen"));
}
//// Neoffice — the same save for the lines changed since they were sent (an option given afterwards, 24.12.2026): the kitchen's screen shows the change and says it, its printer cancels the dish and prints it as it is now.
//// A dish that is already out of the kitchen is on no screen any more: the waiter is told to say it.
async function saveChangedLines() {
	const gone = cartStore.changedSentLines
		.filter((line) => ["Ready", "Delivered"].includes(line.kds_status) && extrasOf(line).length && !restaurantStore.isPaperOnly(line.preparation_station))
		.map((line) => line.item_name || line.item_code);
	if (!(await saveTheSentLines(__("Order validated"))) || !gone.length) return;
	showWarning(__("{0}: already out of the kitchen. Tell them about the change.", [[...new Set(gone)].join(", ")]));
}
//// Neoffice — answers whether the save went through: without the network it does not, and the kitchen is told nothing (24.12.2026). `stillCorrects`: the bill goes on to its payment, and the
//// sale made without the network that he corrects is still the one.
async function saveTheSentLines(said, { stillCorrects = false } = {}) {
	if (isSendingToKitchen.value) return false;
	isSendingToKitchen.value = true;
	try {
		//// Neoffice — with what this till had read of the order, so that the server joins the change to what the others did (utils/sharedOrder.js, 24.12.2026)
		const invoiceData = cartStore.buildOfferEvaluationPayload(shiftStore.currentProfile, { keepUndecided: true, sharedOrder: true });
		invoiceData.items = linesOfTheSavedOrder(invoiceData.items);
		// Nothing would remain: an order with no line cannot be saved, so the whole order is cancelled instead. Deleting its draft tells the kitchen's printers on its own, and frees the table (Daniel, 03.11)
		//// Neoffice — the order of a table is emptied by the server, which knows whether another device added a dish meanwhile: it is cancelled only when nothing is left (24.12.2026)
		if (invoiceData.items.length === 0 && !invoiceData.read_order) {
			//// Neoffice — an invoice with no line cannot be saved, so cancel the order as a whole instead: deleting the draft fires the void hook that tells the kitchen's printers, and frees the table (992985d3 "feat(restaurant): the last dish taken off an order that had left for the kitchen cancels the whole order")
			const cancel = (invoice) => call("pos_next.api.restaurant.cancel_table_order", { invoice });
			if (cartStore.currentDraftId) await cancel(cartStore.currentDraftId);
			//// Neoffice — a takeaway that waits on this device is given up: one that never left is only forgotten, one whose answer was lost may be an order of the site (24.12.2026)
			if (cartStore.keptOrder) {
				const { kept, why, name } = await ordersToSend.giveUp(cartStore.keptOrder.key);
				if (kept) {
					showWarning(whyItCannotGo(why));
					return false;
				}
				if (name && name !== cartStore.currentDraftId) await cancel(name);
			}
			showSuccess(__("Order cancelled"));
			cartStore.markChangesSent();
			cartStore.clearCart();
			restaurantStore.fetchTables(); //// Neoffice — the tables alone: the floor reads the rest itself, once it is old (27.12.2026)
			return true;
		}
		invoiceData.is_pos = 1;
		invoiceData.docstatus = 0;
		invoiceData.posa_pos_opening_shift = cartStore.posOpeningShift;
		if (cartStore.currentDraftId) invoiceData.name = cartStore.currentDraftId;
		//// Neoffice — the answer is read: the change, or the cancellation of an order whose last dish was taken off, and what another device had changed (24.12.2026)
		//// Neoffice — kept on this device when nobody answers (24.12.2026)
		const { answer: saved, kept } = await ordersToSend.send(invoiceData, { only: linesOfTheSavedOrder });
		if (kept) return theOrderStaysHere(kept);
		showSuccess(saved?.cancelled ? __("Order cancelled") : said);
		sayWhatOthersChanged(saved);
		cartStore.markChangesSent();
		cartStore.clearCart({ stillCorrects }); //// Neoffice — see above
		restaurantStore.fetchTables(); //// Neoffice — the tables alone: the floor reads the rest itself, once it is old (27.12.2026)
		return true;
	} catch (error) {
		console.error("Failed to send the cancellation to the kitchen:", error);
		//// Neoffice — the same for a cancellation sent from a closed session
		if (isClosedSessionError(error) && (await leaveAClosedSession())) return false;
		if (isOrderClosedError(error)) {
			await keepTheDishesOfAClosedOrder();
			return false;
		}
		showError(__("Failed to send order to kitchen"));
		return false;
	} finally {
		//// Neoffice — the send guard is released whatever the cancellation did; this block only shows in the diff because the cancellation sender above is ours
		isSendingToKitchen.value = false;
	}
}

//// Neoffice — the kitchen status of the order follows its items' own (set by SendToKitchenDialog) before the send
async function handleItemsSentToKitchen(putBack) {
	//// Neoffice — the order's own state as it was, put back with the lines' marks if the server refuses the send (a closed session)
	const orderStatus = cartStore.kdsStatus;
	// Items already have their kds_status updated by the SendToKitchenDialog
	// Derive order-level status from item statuses
	const activeStatuses = cartStore.invoiceItems
		.map((i) => i.kds_status)
		.filter((s) => s && s !== "Waiting");
	if (activeStatuses.length > 0) {
		cartStore.setKdsStatus(activeStatuses[0]);
	}
	//// Neoffice — the send is given what takes its marks back (a closed session)
	await handleSendToKitchen(() => {
		putBack?.();
		cartStore.setKdsStatus(orderStatus);
	});
}

async function handleSendSingleItem(item) {
	//// Neoffice — see commitTypedQuantity (fix round 3).
	commitTypedQuantity();
	// Quick-send a single Waiting item to the kitchen
	//// Neoffice — was a lookup by item_code + UOM, which addressed the FIRST line carrying
	//// them. The row arrives here straight out of the cart list (useCartSort.sortedItems only
	//// copies the ARRAY, the rows are the store's own objects), and in restaurant mode the
	//// same dish ordered twice is deliberately two lines, so the code lookup marked the wrong
	//// course as sent and left the one the waiter clicked Waiting. Address the row by
	//// identity, exactly as removeItem() has done since 7e1376a3. The code+UOM lookup stays
	//// as a fallback for a caller handing over a detached copy, and takes the LAST match
	//// there because that is the most recently added line.
	const cartItem = cartStore.invoiceItems.includes(item)
		? item
		: cartStore.invoiceItems.findLast(
				(ci) => ci.item_code === item.item_code && (ci.uom || "") === (item.uom || "")
		  );
	if (cartItem) {
		//// Neoffice — what the marks read before this send, put back if the server refuses it (a closed session)
		const putBack = holdUnsentMarks(cartStore.invoiceItems);
		const orderStatus = cartStore.kdsStatus;
		cartItem.kds_status = "Pending";
		//// Neoffice — the dish's offered rows not sent yet go in the same send: never a ticket of their own (task 24).
		for (const follower of kitchenFollowers(cartStore.invoiceItems, cartItem)) follower.kds_status = "Pending";
		const activeStatuses = cartStore.invoiceItems
			.map((i) => i.kds_status)
			.filter((s) => s && s !== "Waiting");
		if (activeStatuses.length > 0) {
			cartStore.setKdsStatus(activeStatuses[0]);
		}
		//// Neoffice — as handleItemsSentToKitchen does
		await handleSendToKitchen(() => {
			putBack();
			cartStore.setKdsStatus(orderStatus);
		});
	}
}

//// Neoffice — the dishes another device added to the order, or took off it, while it was open here: the order that was saved holds them, and the waiter is told (24.12.2026)
function sayWhatOthersChanged(saved) {
	const said = othersChanged(saved, __);
	if (said) showInfo(said);
}

//// Neoffice — nobody answered: the order is on this device and leaves by itself (composables/useOrdersToSend, 24.12.2026). The waiter goes on, and tells the kitchen meanwhile.
function theOrderStaysHere(order) {
	showWarning(itStaysHere(order));
	cartStore.clearCart();
	return true;
}

//// Neoffice — a ref: « Validate » says that it is at it (24.12.2026)
const isSendingToKitchen = ref(false);
const isProcessingPayment = ref(false);
//// Neoffice — answers whether the order went (a release of held courses holds them again when it did not), and sends a line the
//// waiter has not decided as it is, so that the server decides it by the rhythm of the meal (service families, NeoResto lot 1).
//// Neoffice — `putBack` takes back the "sent" marks the caller put on the lines, for a send the server refuses (a closed session).
async function handleSendToKitchen(putBack) {
	if (cartStore.invoiceItems.length === 0) return false;
	if (isSendingToKitchen.value) return false;
	//// Neoffice — not sent: the marks the caller put on the lines go back, as for a send the server refuses
	if (aDiscountIsBeyondTheLimit()) {
		putBack?.();
		return false;
	}
	isSendingToKitchen.value = true;

	try {
		// Build invoice data for server-side draft creation
		const currentProfile = shiftStore.currentProfile;
		//// Neoffice — a line the waiter has not decided goes as it is, for the server to decide (service families, NeoResto lot 1).
		//// Neoffice — and with what this till read of the order, so that the dishes another device added stay (utils/sharedOrder.js, 24.12.2026).
		const invoiceData = cartStore.buildOfferEvaluationPayload(currentProfile, { keepUndecided: true, sharedOrder: true });
		invoiceData.kds_status = "Pending";
		invoiceData.is_pos = 1;
		invoiceData.docstatus = 0;
		invoiceData.posa_pos_opening_shift = cartStore.posOpeningShift;

		// If we already have a server draft, include its name for update
		if (cartStore.currentDraftId) {
			invoiceData.name = cartStore.currentDraftId;
		}

		//// Neoffice — the send to the kitchen creates or updates the server draft through update_invoice (our restaurant flow, see handleSendToKitchen)
		//// Neoffice — kept on this device when nobody answers (24.12.2026)
		const { answer: result, kept } = await ordersToSend.send(invoiceData);
		if (kept) return theOrderStaysHere(kept);

		if (result?.name) {
			//// Neoffice — the draft's name is kept for the next send
			cartStore.$patch({ currentDraftId: result.name });
		}

		//// Neoffice — the lines just sent are marked as sent, so that the next send carries only the new ones
		cartStore.markChangesSent();
		cartStore.setKdsStatus("Pending");

		showSuccess(__("Order validated"));
		//// Neoffice — what another waiter, or a guest, had added or taken off meanwhile (24.12.2026)
		sayWhatOthersChanged(result);

		// Return to floor plan and refresh table data for badges
		cartStore.clearCart();
		restaurantStore.fetchTables(); //// Neoffice — the tables alone: the floor reads the rest itself, once it is old (27.12.2026)
		//// Neoffice — the order went (service families, NeoResto lot 1: see the note above the function).
		return true;
	} catch (error) {
		console.error("Failed to send to kitchen:", error);
		//// Neoffice — the session was closed from another screen: said as such, and a new one is opened (the order stays on screen)
		//// Neoffice — refused, nothing was saved: the lines are not at the kitchen, so they can be sent from the new session
		//// Neoffice — and the same for a send that did not go for any other reason (the connection dropped before it left, or after
		//// the server had it and before the answer came back): the lines are marked unsent again, so that the send button is alive and
		//// the waiter can send them again. It was only a closed session that took the marks back; a cut left the lines « sent » on
		//// screen, « Validate » greyed out, and no way to send them again (the cut tests of 15.12.2026). A second send of lines the
		//// kitchen already has is safe: the server finds the order's draft again, keeps each line's own time and send, and the
		//// kitchen printers print only what they have not printed (see `_save_draft` and `on_kitchen_send`).
		if (typeof putBack === "function") putBack();
		if (isClosedSessionError(error) && (await leaveAClosedSession())) return false;
		//// Neoffice — the table was paid or cancelled at another device meanwhile (24.12.2026)
		if (isOrderClosedError(error)) {
			await keepTheDishesOfAClosedOrder();
			return false;
		}
		//// Neoffice — was « Failed to send order to kitchen » alone, which said nothing of what to do
		showError(__("The send did not complete. Send it again: what the kitchen already has is not sent twice."));
		//// Neoffice — the order did not go.
		return false;
	} finally {
		isSendingToKitchen.value = false;
	}
}

//// Neoffice — where the kitchen prepares ahead, the course is already at the kitchen: the gesture CALLS it (the server stamps the call, the kitchen's popup and sound go off) and the order is not sent a second time, so the
//// page does what a send does at its end: it says so and goes back to the floor plan (NeoResto lot 1, the service rhythm, Daniel, 01.11).
async function afterCallingTheNextCourse() {
	showSuccess(__("Next course ordered"));
	cartStore.clearCart();
	restaurantStore.fetchTables(); //// Neoffice — the tables alone: the floor reads the rest itself, once it is old (27.12.2026)
}

//// Neoffice — « Commander la suite » (`next`) and « Tout commander » (`all`): the waiter releases the courses the table holds
//// back. The server names the lines, by the rule that held them; each release is a send of its own (NeoResto lot 1, service families).
async function handleOrderHeldLines(which) {
	commitTypedQuantity();
	try {
		await orderHeldLines({
			which,
			cartStore,
			call,
			//// Neoffice — what the till goes by when nobody answers (24.12.2026)
			rhythm: restaurantStore.serviceRhythm,
			send: handleSendToKitchen,
			//// Neoffice — what the page does once a course sent ahead is called (the service rhythm, NeoResto lot 1)
			finish: afterCallingTheNextCourse,
			// A held line was given its station when it was added; one that has none yet gets it as the dialog gives it
			prepare: (row) => {
				if (row.preparation_station) return;
				//// Neoffice — the station of the flow this order takes (22.12.2026)
				const stationInfo = restaurantStore.getStationForItem(row.item_code, row.item_group, orderPlace(cartStore));
				if (stationInfo) row.preparation_station = stationInfo.station;
			},
		});
	} catch (error) {
		console.error("Failed to order the held courses:", error);
		showError(__("Failed to send order to kitchen"));
	}
}

//// Neoffice — ▲▲▲ end of the restaurant handlers region opened above.
function handleItemSelected(item, autoAdd = false) {
	// Auto-add mode
	if (autoAdd) {
		try {
			//// Neoffice — a dish has to reach a preparation station (bar, kitchen) or it never
			//// appears on any KDS screen. The station is resolved from the Preparation Station child
			//// table by item, then by item group, at the moment the line enters the cart — we
			//// deliberately do NOT store it as a custom field on Item (831857f2, 2026-03-21 "move
			//// station-item relation into Preparation Station child table"; 34ee11a8, 2026-03-25).
			// Assign preparation station from restaurant store map
			if (restaurantStore.isEnabled && !item.preparation_station) {
				//// Neoffice — the station of the flow this order takes (22.12.2026)
				const stationInfo = restaurantStore.getStationForItem(
					item.item_code,
					item.item_group,
					//// Neoffice — the room of its table, on site or takeaway: what chooses the flow (22.12.2026)
					orderPlace(cartStore),
				);
				if (stationInfo) {
					item.preparation_station = stationInfo.station;
				}
			}

			// Check if item has resolved barcode data (weighted/priced)
			if (item.resolved_qty && item.resolved_barcode_type) {
				// Get the unit price for the resolved UOM from uom_prices, or fall back to item rate
				const resolvedUom = item.resolved_uom || item.uom;
				const unitRate = item.uom_prices?.[resolvedUom] || item.rate;

				const resolvedItem = {
					...item,
					uom: resolvedUom,
					rate: unitRate,
					price_list_rate: unitRate,
					is_resolved_barcode: true, // Mark as readonly
				};
				cartStore.addItem(
					resolvedItem,
					item.resolved_qty,
					true,
					shiftStore.currentProfile
				);
			} else {
				cartStore.addItem(item, 1, true, shiftStore.currentProfile);
			}
		} catch (error) {
			uiStore.showError(
				__("Insufficient Stock"),
				error.message,
				__("Item: {0}", [item.item_code])
			);
		}
		return;
	}

	// Early out-of-stock guard — prevent opening dialogs for zero-stock items
	// Full qty validation happens in cartStore.addItem()
	if (
		!item.has_variants &&
		settingsStore.shouldEnforceStockValidation() &&
		shouldValidateItemStock(item)
	) {
		const actualQty = item.actual_qty ?? item.stock_qty ?? 0;
		if (actualQty <= 0) {
			uiStore.showError(
				__("Insufficient Stock"),
				__('"{0}" is out of stock in warehouse "{1}".', [
					item.item_name,
					item.warehouse || shiftStore.profileWarehouse,
				]),
				__("Item: {0}", [item.item_code])
			);
			return;
		}
	}

	//// Neoffice — same station assignment on the manual (non auto-add) path; both entries
	//// into the cart must set it or half the order is invisible to the kitchen (831857f2,
	//// 2026-03-21; 34ee11a8, 2026-03-25).
	// Assign preparation station from restaurant store map
	if (restaurantStore.isEnabled && !item.preparation_station) {
		const stationInfo = restaurantStore.getStationForItem(item.item_code, item.item_group, orderPlace(cartStore));
		if (stationInfo) {
			item.preparation_station = stationInfo.station;
		}
	}

	// Check for variants
	if (item.has_variants) {
		cartStore.setPendingItem(item, 1, "variant");
		uiStore.showItemSelectionDialog = true;
		return;
	}

	// Check for UOMs (picker only when there is a real choice, or to keep a scanned weight)
	if (getDistinctUoms(item).length > 1 || (item.resolved_qty && item.item_uoms?.length > 0)) {
		cartStore.setPendingItem(item, 1, "uom");
		uiStore.showItemSelectionDialog = true;
		return;
	}

	// Check for batch/serial
	if (item.has_batch_no || item.has_serial_no) {
		cartStore.setPendingItem(item, 1);
		uiStore.showBatchSerialDialog = true;
		return;
	}

	//// Neoffice — upstream refuses a zero rate. We sell items whose price is decided at the
	//// till (gift cards, open-price dishes), so a zero rate opens a numpad instead of an
	//// error — and in restaurant mode the modifiers come FIRST, because choosing them may
	//// set the price and make the numpad unnecessary (5dddc528 2026-01-14 "auto-open edit
	//// dialog for zero-price items"; 1ff2fba2 2026-03-27 the dedicated numpad; f23daabe).
	// Check for zero-price items (e.g., gift cards that need custom value)
	const itemRate = item.price_list_rate || item.rate || 0;
	if (itemRate === 0) {
		// Restaurant mode with modifiers: show options first, price entry after if still 0
		//// Neoffice — only a group that is asked for opens the options here; one kept for later waits on the line (asked on 23.12.2026)
		if (asksItsOptions(item)) {
			// Add item at price 0, then open modifiers dialog
			try {
				//// Neoffice — a dish whose options dialog opens next is a line of its own (asked on 18.12.2026)
				cartStore.addItem(item, 1, false, shiftStore.currentProfile, { asksOptions: true });
			} catch (error) {
				uiStore.showError(
					__("Insufficient Stock"),
					error.message,
					__("Item: {0}", [item.item_code])
				);
				return;
			}
			//// Neoffice — the options asked for, through the one function that opens them (asked on 23.12.2026)
			openTheOptionsOf(item);
			return;
		}
		// No modifiers or not restaurant: show price entry dialog directly
		if (priceEntryRef.value) {
			priceEntryRef.value.open(item);
		}
		return;
	}

	// Add to cart
	try {
		//// Neoffice — a dish that gets its options dialog is a line of its own (asked on 18.12.2026)
		cartStore.addItem(item, 1, false, shiftStore.currentProfile, { asksOptions: asksItsOptions(item) });
	} catch (error) {
		uiStore.showError(
			__("Insufficient Stock"),
			error.message,
			__("Item: {0}", [item.item_code])
		);
	}

	//// Neoffice — a dish with modifier groups must be configured before it means anything on
	//// a kitchen ticket, so the dialog opens by itself. It opens for ANY group, not only a
	//// required one: an optional cooking temperature was being skipped silently (4df0caf1
	//// 2026-03-21; eabe35e7 + 5982e48e, 2026-03-25 "auto-open modifiers dialog for any
	//// modifier group, not just required"). Any group but one its manager leaves to the pencil of the line (23.12.2026, groupsToAsk).
	if (asksItsOptions(item)) openTheOptionsOf(item);
}

//// Neoffice — the cart hands over the row it edited: the update is applied to THAT line (NeoResto lot 1, task 22, fix round 1).
async function handleEditItem(updatedItem, row = null) {
	await cartStore.updateItemDetails(updatedItem.item_code, updatedItem, null, row);
}

//// Neoffice — the numpad's answer. Two paths on purpose: in restaurant mode the line is
//// already in the cart (modifiers were shown first), so its rate is updated in place;
//// otherwise the item is added with the entered price. is_rate_manually_edited stops a
//// pricing rule from overwriting what the cashier typed (1ff2fba2 + f23daabe,
//// 2026-03-27).
function handlePriceConfirmed({ item, price }) {
	// Check if item is already in cart (restaurant flow: modifiers were shown first)
	//// Neoffice — findLast, not find (7e1376a3). In the restaurant flow the line waiting for its price is
	//// the one just appended at rate 0; find() wrote the amount the cashier typed onto the
	//// FIRST line with that item_code instead — a second gift card at 100 rewrote the first
	//// one, which was already priced at 30, and the till was short.
	//// Neoffice — and not findLast either (NeoResto lot 1, task 22, fix round 2): the line to price is the item itself when the
	//// dialog was opened on a line of the cart (modifiers first). A dish tapped again with an earlier line of it in the cart
	//// (maybe one already sent) had THAT line's rate rewritten and got no unit. A fresh item is added with the price, and
	//// addItem merges it only into a line that waits at that very price.
	const existingCartItem = cartLineOf(cartStore.invoiceItems, item);
	if (existingCartItem) {
		// Update existing cart item's rate
		existingCartItem.rate = price;
		existingCartItem.price_list_rate = price;
		existingCartItem.is_rate_manually_edited = 1;
		cartStore.recalculateItem(existingCartItem);
		cartStore.rebuildIncrementalCache();
		return;
	}

	// New item: add to cart with entered price
	const pricedItem = {
		...item,
		rate: price,
		price_list_rate: price,
		is_rate_manually_edited: 1,
		original_rate: 0,
	};
	try {
		cartStore.addItem(pricedItem, 1, false, shiftStore.currentProfile);
	} catch (error) {
		uiStore.showError(
			__("Insufficient Stock"),
			error.message,
			__("Item: {0}", [item.item_code])
		);
	}
}

//// Neoffice — the option groups the till asks as soon as the dish is ordered: all of them, but those their manager leaves to the pencil of the line (a grenadine in a beer, asked on 23.12.2026)
function groupsToAsk(item) {
	return restaurantStore.isEnabled
		? groupsAskedWhenOrdering(restaurantStore.getModifiersForItem(item.item_code, item.item_group))
		: [];
}

//// Neoffice — whether the till opens the options dialog on a dish it adds: the line is then its own (asked on 18.12.2026)
function asksItsOptions(item) {
	return groupsToAsk(item).length > 0;
}

//// Neoffice — the options dialog on the line addItem() has just appended. findLast, not find: with find() it opened on the FIRST line of that dish, so a second identical dish got its
//// options written onto the first one (7e1376a3). One function for the six paths that add a dish, each of which carried its own copy (23.12.2026).
function openTheOptionsOf(item) {
	nextTick(() => {
		const cartItem = cartStore.invoiceItems.findLast((i) => i.item_code === item.item_code);
		if (cartItem && itemModifiersRef.value) {
			itemModifiersRef.value.open(cartItem, { atOrder: true });
		}
	});
}

//// Neoffice — `how` says the phone's options sheet added this dish by a long press (NeoResto lot 1, task 27, fix
//// round 1): a price cancelled for it takes the dish back, as a touch on an open-price dish never leaves one at 0.00.
function handleModifiersSaved(cartItem, how) {
	// After modifiers are saved, if the item's rate is still 0, open price entry
	if (cartItem && (cartItem.rate || 0) === 0 && priceEntryRef.value) {
		nextTick(() => {
			//// Neoffice — the line the sheet added goes when its price is cancelled (see above).
			priceEntryRef.value.open(
				cartItem,
				how?.added ? { onCancel: () => cartStore.removeItem(cartItem) } : undefined
			);
		});
	}
}

function handleAdditionalDiscountUpdate(discountAmount) {
	// Update the additional discount value in the cart store
	//// Neoffice — $patch instead of a direct store write: the production build turns the
	//// direct form into "Assignment to constant variable" (dd33c2f6, 2026-03-21).
	cartStore.$patch({ additionalDiscount: discountAmount });

	// Rebuild the cache to recalculate totals
	cartStore.rebuildIncrementalCache();
}

//// Neoffice — open the modifiers dialog on demand from the cart (4df0caf1, 2026-03-21),
//// and turn a chosen menu into one cart line per course, tagged with the menu and course
//// name so the kitchen ticket reads correctly (9f4e85df, 2026-03-21 "Phase 4B -
//// restaurant menus with course selection dialog").
function handleOpenModifiers(item) {
	if (itemModifiersRef.value) {
		itemModifiersRef.value.open(item);
	}
}

function handleMenuConfirmed(menuItems) {
	for (const menuItem of menuItems) {
		//// Neoffice — the line of a course item is made in cartLineUnits, with the item's units (get_active_menus), so the
		//// invoice and the edit dialog agree on its unit (NeoResto lot 1, task 22).
		cartStore.addItem(menuItemToCartItem(menuItem), 1);
	}
}

function handleCustomerSelected(selectedCustomer) {
	if (selectedCustomer) {
		//// Neoffice — not taken: upstream's price check before the payment window reads the draft its server priced again; ours opens on the draft's own totals
		cartStore.setCustomer(selectedCustomer);
		uiStore.showCustomerDialog = false;

		if (pendingPaymentAfterCustomer.value) {
			pendingPaymentAfterCustomer.value = false;
			//// Neoffice — resuming a payment that was parked to pick a customer re-enters
			//// handleProceedToPayment instead of opening the payment dialog directly, so the Sales Order
			//// guard runs again: picking the default / walk-in customer a second time must re-prompt
			//// rather than slip through (f9e41abf, 2026-05-29 "require a specific customer for POS
			//// orders").
			//// re-run guards (incl. Sales Order customer check) before opening payment
			handleProceedToPayment();
		}
	} else {
		cartStore.setCustomer(null);
	}
}

function handleCreateCustomer(searchValue) {
	editCustomer.value = null; // Clear edit mode
	uiStore.setInitialCustomerName(searchValue || "");
	uiStore.showCreateCustomerDialog = true;
}

//// pencil opens the full meta-driven Customer edit dialog (not the small form)
function handleEditCustomer(customer) {
	editCustomer.value = customer; // Set customer for edit mode
	//// Neoffice — the pencil now opens the meta-driven EditCustomerDialog instead of reopening
	//// the quick-create form in edit mode; that small form has no tabs and shows no custom fields
	//// (82fbfd9e, 2026-07-10 "full meta-driven customer edit dialog (stays in the POS)").
	showEditCustomerDialog.value = true;
}

//// Neoffice — added function (no upstream equivalent). Whether a discount typed on a line is beyond the limit of the till, which is then said: the server would refuse the sale once it is paid
//// (utils/lineBeyondTheLimit.js, 27.12.2026).
function aDiscountIsBeyondTheLimit() {
	const refused = lineBeyondTheLimit(cartStore.invoiceItems, settingsStore.maxDiscountAllowed);
	if (refused) showError(refused);
	return Boolean(refused);
}

function handleProceedToPayment() {
	//// Neoffice — the cart as the cashier sees it, see commitTypedQuantity (fix round 3). F9 and Ctrl/Cmd+Enter come here.
	commitTypedQuantity();
	if (cartStore.isEmpty) {
		showWarning(__("Please add items to cart before proceeding to payment"));
		return;
	}
	if (aDiscountIsBeyondTheLimit()) return; //// Neoffice

	//// Neoffice — the Sales Order guard added just below: an order is fulfilled later, for a
	//// named customer, so creating one under the POS Profile's default / walk-in customer
	//// (Passage) is meaningless — and upstream lets it through. The cashier is warned, the
	//// default customer cleared and the search dialog opened; the resume path above re-enters
	//// this function so re-picking the default re-prompts (f9e41abf, 2026-05-29 "require a
	//// specific customer for POS orders").
	const customerValue = cartStore.customer?.name || cartStore.customer;

	//// block Sales Order for the POS default/walk-in customer (e.g. Passage)
	// A Sales Order is fulfilled later for a named customer, so creating one for
	// the POS Profile's default customer makes no sense. Force the cashier to pick
	// a real customer: clear the default and open the customer search dialog.
	if (cartStore.targetDoctype === "Sales Order") {
		const defaultCustomer = shiftStore.profileCustomer;
		const isDefaultCustomer = !customerValue || customerValue === defaultCustomer;
		if (isDefaultCustomer) {
			showWarning(__("Please select a specific customer for the order"));
			cartStore.setCustomer(null);
			uiStore.showCustomerDialog = true;
			pendingPaymentAfterCustomer.value = true;
			return;
		}
	}

	if (!customerValue && !shiftStore.profileCustomer) {
		showWarning(__("Please select a customer before proceeding"));
		uiStore.showCustomerDialog = true;
		pendingPaymentAfterCustomer.value = true;
		return;
	}

	//// Neoffice — the offered rows go through their checks first (« Offert », task 24): sold on an invoice, by a till that
	//// lets its cashiers change a discount, and approved by a manager where a rule asks for it.
	if (offeredItems.needsCheckBeforePayment()) {
		offeredItems.checkBeforePayment().then((go) => {
			if (go) openThePaymentWindow();
		});
		return;
	}

	openThePaymentWindow();
}

//// Neoffice — see openThePaymentWindow (composables/useBillCheck.js, 24.12.2026)
const { checkTheBill } = useBillCheck({
	cartStore,
	openTable,
	saveChanges: () => saveTheSentLines(__("Order validated"), { stillCorrects: true }), //// Neoffice — see there
	orderGone: keepTheDishesOfAClosedOrder,
	say: showWarning,
});
let openingThePayment = false;
const saleToCollect = useSaleToCollect(); //// Neoffice — see openThePaymentWindow

//// Neoffice — the table in front of the waiter follows what the guests and the other tills do of its order, what was said while this till's connection was down included
//// (composables/useOpenTableFollowsTheRoom.js; was written in onMounted, and a page that left went on listening, 25.12.2026)
useOpenTableFollowsTheRoom({
	cartStore,
	saving: () => openingThePayment || isSendingToKitchen.value || isProcessingPayment.value || cartStore.isSubmitting,
	// A window open over the bill, a part of it being chosen, a discount given on the whole that nothing has saved yet, a sale being corrected
	leaveAlone: () =>
		Boolean(
			uiStore.isAnyDialogOpen ||
				document.querySelector('[role="dialog"]') ||
				selectionStore.active ||
				selectionStore.hasAPart ||
				cartStore.additionalDiscount ||
				cartStore.appliedCoupon ||
				cartStore.correctedSale
		),
	say: showWarning,
});

//// Neoffice — added function (no upstream equivalent). Paying a part of the ticket: with the circles on and something ticked, the ticket is
//// cut here, just before the payment window opens (every check above has passed): the cart keeps the ticked part, which the ordinary payment
//// path then pays as a sale of its own, and the rest waits in the selection store. Nothing ticked, or the circles off: the whole ticket, as always.
async function openThePaymentWindow() {
	//// Neoffice — the bill of a table is read again before any money moves (composables/useBillCheck, 24.12.2026): the table may have been open here for ten minutes
	if (openingThePayment) return;
	openingThePayment = true;
	try {
		//// Neoffice — said before a card is asked for, and again when the payment comes back (processPayment, 26.12.2026)
		const notHers = await inPlaceOfTheCorrectedSale().then(() => "", (error) => error.message);
		if (notHers) return showError(notHers);
		const bill = offlineStore.isOffline ? "same" : await checkTheBill();
		if (bill === "gone") return;
		// The ticks were on the lines as they were: a part is chosen again on the lines as they are
		if (bill === "changed" && selectionStore.active) return;
		//// Neoffice — nor is money asked for an appointment, or a phone's cart, that another till has collected since (composables/useSaleToCollect, 28.12.2026)
		const { why, paidSince, gone } = await saleToCollect.check();
		if (why) {
			const said = alreadyCollected(cartStore, why, gone);
			return uiStore.showError(said.title, said.message);
		}
		if (paidSince) return showWarning(__("The customer has just paid on the phone. Check the cart, then collect what is left."));
		if (await theCouponIsTaken()) return; //// Neoffice — 29.12.2026
	} finally {
		openingThePayment = false;
	}
	if (selectionStore.active && !restaurantStore.isEnabled) {
		if (selectionStore.begin(cartStore)) {
			previousCartHash = computeCartHash();
		} else {
			selectionStore.exit();
		}
	} else if (selectionStore.active) {
		//// Neoffice — a table's ticket: the lines ticked move to a group of their own (on the server, the kitchen's state with them), and the window opens on that group
		if (!(await tableSelection.cutTheTicket())) return;
		previousCartHash = computeCartHash();
	}
	cartStore.settleThePrice(); //// Neoffice — a cart whose price was asked for and never came (24.12.2026)
	uiStore.showPaymentDialog = true;
}

//// Neoffice — added function (no upstream equivalent). What the sales kept on this device leave of a coupon; the one this cart corrects gives it its place (utils/offline/couponsWaiting.js, 29.12.2026).
function leftOfTheCoupon(coupon, code) {
	return whatIsLeftOf(coupon, code, { except: cartStore.correctedSale?.offlineId });
}

//// Neoffice — added function (no upstream equivalent). The coupon of this cart was entered before a sale kept on this device took it (a ticket on hold, a second cart): it leaves the cart before
//// any money moves, and the cashier sees the new total.
async function theCouponIsTaken() {
	const applied = cartStore.appliedCoupon;
	if (!applied?.coupon) return false;
	const left = await leftOfTheCoupon(applied.coupon, applied.code);
	//// Neoffice — what the card pays, once an offer on the whole ticket has its own part (neoffice-maintenance#4340)
	if (left && !(applied.isGiftCard && balanceOf(left) < cartStore.takenByTheCoupon - 0.001)) return false;
	cartStore.dropRefusedCoupon();
	showWarning(__("Coupon {0} removed: {1}", [applied.code, __("This code is on a sale kept on this device, which the site does not have yet.")]), 10000);
	return true;
}

//// Neoffice — added function (no upstream equivalent). The sale of the queue this cart corrects gives its place to the one that is paid: what marks it so, or null when the cart corrects none.
//// Throws, in words, when it is not for the person signed in to change: a colleague signed in on the device after it was taken in hand (26.12.2026).
async function inPlaceOfTheCorrectedSale() {
	const sale = cartStore.correctedSale;
	return sale ? await toReplaceOfflineInvoice(sale.queueId, { takenBy: sale.takenBy }) : null;
}

//// Neoffice — added function (no upstream equivalent). The sale of a selection is booked (or given up): the rest of the ticket goes back on the cart,
//// once the cart has been emptied, and the cashier is told what was paid. With no rest set aside it does nothing, so an ordinary sale is untouched.
async function putTheRestOfTheTicketBack(cartCleared, paid) {
	//// Neoffice — a table's group made for the selection: paid, nothing is left to do; not paid, its lines go back to the group they came from
	if (selectionStore.tableSplit) {
		await cartCleared;
		if (paid) selectionStore.finishTableSplit();
		else await tableSelection.giveTheLinesBack();
		previousCartHash = computeCartHash();
		return;
	}
	if (!selectionStore.hasStash) return;
	await cartCleared;
	await selectionStore.putBack(cartStore, paid);
	previousCartHash = computeCartHash();
}

//// Neoffice — the payment window closed with no payment started (cancelled, or the customer was missing): the ticked lines and the rest are one ticket again
watch(
	() => uiStore.showPaymentDialog,
	async (open) => {
		//// Neoffice — a table's group made for the selection waits for its payment too (hasAPart: the rest aside, or that group)
		if (open || !selectionStore.hasAPart || selectionStore.settling) return;
		await putTheRestOfTheTicketBack(null, null);
		showWarning(__("Payment cancelled. The ticket is whole again."));
	}
);

async function handleDeleteFailedInvoice() {
	if (!uiStore.errorRetryActionData?.failedInvoiceId) return;

	const invoiceId = uiStore.errorRetryActionData.failedInvoiceId;
	uiStore.clearError();

	try {
		//// Neoffice — with the order it paid (deleteAKeptSale, below)
		await deleteAKeptSale(invoiceId);
	} catch (error) {
		// Error is handled in the store
	}
}

async function handleDeleteFailedExpense() {
	if (!uiStore.errorRetryActionData?.failedExpenseId) return;

	const expenseId = uiStore.errorRetryActionData.failedExpenseId;
	uiStore.clearError();

	try {
		await offlineStore.deleteOfflineExpense(expenseId);
	} catch (error) {
		// Error is handled in the store
	}
}

async function handleErrorRetry() {
	// clearError resets the retry action: read it first.
	const action = uiStore.errorRetryAction;
	uiStore.clearError();
	if (action === "payment") {
		setTimeout(() => {
			//// Neoffice — not taken: upstream's price check before the payment window reads the draft its server priced again; ours opens on the draft's own totals
			uiStore.showPaymentDialog = true;
		}, 300);
	} else if (action === "sync") {
		await offlineStore.loadPendingInvoices();
		setTimeout(() => {
			handleSyncClick();
		}, 300);
	}
}

/**
 * One checkout at a time per cashier, shift and profile across browser tabs (see
 * checkoutTabGuard.js). A second tab is told to wait; a double press in this tab is ignored,
 * as the submit gate always did.
 */
async function handlePaymentCompleted(paymentData) {
	//// Neoffice — paying a part of the ticket: the payment window closes the instant it hands the payment over, while the checkout slot below is
	//// still awaited. From here the closing is no cancel: without this, the rest of the ticket went back on the cart under the payment (the
	//// whole ticket was booked while the window had asked for the ticked part only).
	//// Neoffice — only the hand-over that starts the sale may give it up again: a second one (a double click on « Collect ») while the first is
	//// on its way must change nothing, or it put the rest of the ticket back under the payment and the whole ticket was booked.
	const startedTheSale = selectionStore.startSale();
	const slot = await checkoutTabGuard.acquire(
		checkoutGuardName({
			posProfile: cartStore.posProfile,
			user: currentUserId(),
			shift: cartStore.posOpeningShift,
		})
	);
	if (!slot.ok) {
		//// Neoffice — paying a part of the ticket: no payment starts, so the closing of the window is a cancel again (the ticket is whole again if it closed)
		if (startedTheSale) {
			selectionStore.giveUpSale();
			if (!uiStore.showPaymentDialog) await putTheRestOfTheTicketBack(null, null);
		}
		if (slot.reason === "other_tab") {
			showWarning(
				__(
					"Another POS tab is completing a sale. Wait for it to finish, or close it, then press pay again."
				)
			);
		}
		return;
	}
	try {
		await processPayment(paymentData);
	} finally {
		slot.release();
	}
}

//// Neoffice — `replaceTheCorrectedSale`: upstream has none. Given when a payment the network cut goes on without it: its right was asked before the money was taken (26.12.2026)
async function processPayment(paymentData, replaceTheCorrectedSale) {
	try {
		//// Neoffice — first: refused, nothing is kept nor booked (26.12.2026)
		if (replaceTheCorrectedSale === undefined) replaceTheCorrectedSale = await inPlaceOfTheCorrectedSale();
		const customerValue = cartStore.customer?.name || cartStore.customer;
		if (!customerValue && !shiftStore.profileCustomer) {
			showWarning(__("Please select a customer before proceeding"));
			//// Neoffice — paying a part of the ticket: no payment starts, the window that closes is a cancel (the ticket is whole again)
			selectionStore.giveUpSale();
			uiStore.showPaymentDialog = false;
			uiStore.showCustomerDialog = true;
			return;
		}
		//// Neoffice — the payment of a selection starts: the window that closes from here on is not a cancel (see the watcher above)
		if (selectionStore.hasAPart) selectionStore.settling = true;

		//// Neoffice — $patch, same production-build hazard as above (dd33c2f6, 2026-03-21).
		cartStore.$patch({ payments: [] });
		if (paymentData.payments && Array.isArray(paymentData.payments)) {
			paymentData.payments.forEach((p) => {
				cartStore.payments.push({
					...p,
					mode_of_payment: p.mode_of_payment,
					amount: p.amount,
					type: p.type,
				});
			});
		}

		// Store sales team data if provided
		if (paymentData.sales_team && Array.isArray(paymentData.sales_team)) {
			//// Neoffice — $patch on both branches, same production-build hazard (dd33c2f6,
			//// 2026-03-21 "replace all direct cartStore property assignments with $patch").
			cartStore.$patch({ salesTeam: paymentData.sales_team });
		} else {
			//// Neoffice — $patch on the else branch too: a direct `cartStore.salesTeam = []` becomes an
			//// assignment to a const binding once the bundle is minified, so it threw at the till while
			//// dev mode worked (dd33c2f6, 2026-03-21 "replace all direct cartStore property assignments
			//// with $patch").
			cartStore.$patch({ salesTeam: [] });
		}

		// Set delivery date for Sales Orders
		if (paymentData.delivery_date) {
			cartStore.setDeliveryDate(paymentData.delivery_date);
		}

		// Set write-off amount if provided
		if (paymentData.write_off_amount && paymentData.write_off_amount > 0) {
			cartStore.setWriteOffAmount(paymentData.write_off_amount);
		}

		//// Neoffice — the tip has to travel the whole payment chain (PaymentDialog -> here ->
		//// posCart -> useInvoice -> submit_invoice) or it is collected and never posted; it
		//// lands on an Income Account, not on sales (e9d1622a + d08c57e7, 2026-03-23). Loyalty
		//// redemption is likewise handed to the cart (104959e6, 2026-03-19).
		// Set tip amount if provided
		if (paymentData.tip_amount && paymentData.tip_amount > 0) {
			cartStore.$patch({ tipAmount: paymentData.tip_amount });
		} else {
			cartStore.$patch({ tipAmount: 0 });
		}

		// Set loyalty redemption data if provided
		//// Neoffice — or taken off again: the points of a payment that had failed, or of a sale kept offline, stayed on the cart and went with the next one (24.12.2026)
		cartStore.setLoyaltyData(paymentData.loyalty || null);

		// Capture restaurant table before clearCart resets it
		const restaurantTableName = cartStore.restaurantTable?.name || null;
		//// Neoffice — the table itself too: a table of direct service (a bar, a counter) is opened again once the ticket is paid (the product owner, 08.11.2026)
		const paidTable = cartStore.restaurantTable || null;
		//// Neoffice — and the appointment this sale collects: the till goes back to the agenda once it is paid (23.12.2026)
		const paidAppointment = cartStore.appointment ? { ...cartStore.appointment } : null;
		//// Neoffice — was console.log, which prints in production too and dumped the whole
		//// restaurant table object into the console of a shop-floor till on every payment.
		//// log.* is the app's own namespaced logger and is silent outside dev.
		log.debug("Payment: restaurant table", restaurantTableName, cartStore.restaurantTable);
		// Delete draft if it exists (since we're submitting/saving invoice)
		const draftIdToDelete = cartStore.currentDraftId;

		if (offlineStore.isOffline) {
			// Use the same item transformation as online flow for consistency
			// This ensures rate, discount_percentage, discount_amount, and pricing_rules
			// are all correctly formatted for ERPNext
			//// Neoffice — in a restaurant the sale says which order it pays and what this till had read of it (utils/offline/saleOfAnOrder.js, 24.12.2026): upstream's queue keeps a cart that
			//// belongs to nobody, and the order of the table stayed open on the site, to be paid again. The paper keeps the lines as they were sold.
			const order = restaurantStore.isEnabled
				? ordersToSend.toPay(cartStore.buildOfferEvaluationPayload(shiftStore.currentProfile, { sharedOrder: true }))
				: null;
			const preparedItems = cartStore.formatItemsForSubmission(cartStore.invoiceItems, { named: Boolean(order) });
			//// Neoffice — a payment the network left in the middle goes on under the key it had begun with: the site may have booked it, and books it once (useInvoice.js, 24.12.2026)
			const begun = cartStore.begunCheckout();

			const invoiceData = {
				//// Neoffice — the key of the payment begun, see above
				...begun,
				pos_profile: cartStore.posProfile,
				posa_pos_opening_shift: cartStore.posOpeningShift,
				//// Neoffice — and that this device had it open: a colleague who signs in here afterwards sends the sale into it (pos_next/api/shifts.py, 24.12.2026)
				shift_proof: shiftStore.offlineProof || null,
				company: shiftStore.profileCompany,
				customer: customerValue || shiftStore.profileCustomer,
				items: preparedItems,
				payments: JSON.parse(JSON.stringify(cartStore.payments)),
				sales_team: JSON.parse(JSON.stringify(cartStore.salesTeam || [])),
				//// Neoffice — a takeaway sale made offline carries its flag and number, so that once synced its invoice
				//// takes the takeaway tax category its cart and receipt were taxed with (NeoResto lot 1, task 11).
				...cartStore.takeawaySaleFields(),
				//// Neoffice — the order it pays (see `order` above): its lines are the ones the server knows, the dishes the kitchen never had held back
				...(order ? saleOf(order, preparedItems) : {}),
				//// Neoffice — and the manager's approval of its offered rows, where a rule asks for one (task 24).
				...offeredItems.authorizationFields(cartStore.invoiceItems),
				//// Neoffice — the offline invoice is built with the CHF-rounded total and carries the
				//// rounding adjustment, so an invoice synced later matches the receipt the customer
				//// already has in hand (4fdb5df4, 2026-04-04 "rounding total, tips visibility, cash
				//// quick amounts").
				grand_total: cartStore.roundedGrandTotal,
				rounding_adjustment: cartStore.roundingAdjustment,
				total_tax: cartStore.totalTax,
				total_discount: cartStore.totalDiscount,
				write_off_amount: paymentData.write_off_amount || 0,
				//// Neoffice — the offline invoice carries the EFFECTIVE header discount (transaction-rule
				//// amount and a gift card, else coupon/manual) in ERPNext's discount_amount with apply_discount_on set,
				//// while posa_gift_card_amount_used keeps the card's part alone so a rule discount never
				//// inflates the gift-card balance consumed; posa_coupon_code is upper-cased to match the
				//// native Coupon Code we migrated to (b657e65f, 2026-01-30; 56877dce, 2026-01-14; 44ea4e9a,
				//// 2026-07-09 "apply transaction-level rule discount in the cart").
				//// use the effective header discount (rule/coupon/manual) — feature b
				// Document-level discount: transaction-rule discount AND gift card, OR coupon/manual
				// (effectiveHeaderDiscount merges them).
				discount_amount: cartStore.effectiveHeaderDiscount || 0,
				//// Neoffice — the basis the till computed the totals on (the POS Profile's, else ERPNext's default), not
				//// « Grand Total » whatever the profile says: the synced invoice then holds what the receipt printed.
				apply_discount_on: cartStore.effectiveHeaderDiscount > 0 ? cartStore.applyDiscountOn : null,
				//// Neoffice — the cart did not tell its code: the queue kept the lower price and no coupon, which served again (couponOfTheSale, stores/posCart.js, 29.12.2026). With what it took off
				...cartStore.couponOfTheSale(),
				is_pos: 1,
				update_stock: 1,
				change_amount: paymentData.change_amount || 0,
				is_credit_sale: paymentData.is_credit_sale ? 1 : 0,
				receivable_account: paymentData.receivable_account || null,
				//// Neoffice — the cashier keeps what was paid online beyond the sale as the customer's credit when she asks; it goes back on her card otherwise (voie 4, 19.11.2026)
				keep_online_surplus_as_credit: paymentData.keep_online_surplus_as_credit ? 1 : 0,
				//// Neoffice — the points the payment window took off: without them the queue booked the whole price, the points stayed and the invoice was « Partly Paid » by
				//// what the customer had been told she did not owe (24.12.2026). The site checks the balance when it books; submit_invoice reads them on the invoice.
				loyalty: paymentData.loyalty || null,
				//// Neoffice — and the tip: without it the site booked as change given back the money the customer had left, and nobody was to be given it
				//// (neoffice-maintenance#4252, 24.12.2026). submit_invoice reads it on the invoice too.
				tip_amount: paymentData.tip_amount || 0,
				//// Neoffice — its total, tip included, in the other currencies the till takes: what its ticket says before the site knows the sale (asked on 2026-12-25).
				//// Kept with it in the queue, for a ticket printed again once the page was loaded anew; the site says its own (pos_next.total_in_currency).
				in_currencies: totalsInCurrency(cartStore.roundedGrandTotal + (paymentData.tip_amount || 0), paymentData.other_currencies),
				edited_from: cartStore.correctedSale?.offlineId || null, //// Neoffice — see correctedSale (stores/posCart.js)
				//// Neoffice — the appointment of a salon this sale collects: when the queue replays it, the server tells the reservation, which replaces the appointment's draft (NeoSalon, lot G4)
				appointment: cartStore.appointment?.booking || null,
				appointment_date: cartStore.appointment?.starts_at?.slice(0, 10) || null,
				//// Neoffice — the cart of a customer's phone it sells: the site books that sale, with what she paid on her phone. Unnamed, a second invoice was made, short of her money, and her own
				//// cart stayed open, paid, to be sold again (28.12.2026)
				...(cartStore.shopCart ? { pays_order: cartStore.shopCartInvoice } : {}),
			};

			// Save to the offline queue first so we can use the worker's
			// canonical pos_offline_<uuid> id as the cache key — keeping
			// IndexedDB and sessionStorage aligned on a single identifier.
			const saveResult = await offlineStore.saveInvoiceOffline(invoiceData);
			const offlineReceiptName =
				saveResult?.offline_id || invoiceData.offline_id || `pos_offline_${Date.now()}`;
			//// Neoffice — the sale is on the device: its order leaves with it, and its table is for the next guests (24.12.2026)
			if (order) await ordersToSend.isPaid(order, offlineReceiptName);
			//// Neoffice — and nobody is asked any more what became of that payment
			if (begun) checkoutAttempts.settle(begun.offline_id);

			// If this checkout was an edit of a previously-queued invoice, mark
			// the original row as superseded (keeps audit trail, excludes from sync).
			//// Neoffice — see correctedSale (stores/posCart.js)
			if (replaceTheCorrectedSale) {
				try {
					await replaceTheCorrectedSale(offlineReceiptName); //// Neoffice — upstream has the worker do it, whoever is signed in (26.12.2026)
				} catch (err) {
					log.error("Failed to supersede original offline invoice:", err);
				}
				cartStore.corrects(null); //// Neoffice — as above
				//// Neoffice — the header counted the sale it replaces too (« 2 » for one sale kept, 24.12.2026): what waits is counted again
				await offlineStore.updatePendingCount();
			}

			//// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back
			const paidAmount = paymentData.paid_amount ?? cartStore.grandTotal ?? 0;
			const grandTotal = cartStore.grandTotal || 0;
			//// Neoffice — what the payment leaves to pay, the points taken off counted: the paper of a sale paid with points said « Unpaid »
			const stillDue = Math.max(0, grandTotal - paidAmount - (paymentData.loyalty?.loyalty_amount || 0));
			const customerLabel =
				cartStore.customer?.customer_name ||
				cartStore.customer?.name ||
				customerValue ||
				shiftStore.profileCustomer;

			//// Neoffice — the sale as rung up; its paper (offlinePrintDoc, below) adds the tip to it
			const offlineSale = {
				name: offlineReceiptName,
				doctype: "Sales Invoice",
				is_offline: true,
				pos_profile: cartStore.posProfile,
				posting_date: new Date().toISOString().slice(0, 10),
				company: shiftStore.profileCompany || undefined,
				//// Neoffice — the ticket of a sale paid in another currency names both (utils/currencyTender.js, onTheTicket)
				currency: shiftStore.profileCurrency || undefined,
				customer_name: customerLabel,
				items: preparedItems.map((item) => ({
					...item,
					quantity: item.qty ?? item.quantity,
				})),
				grand_total: grandTotal,
				total_taxes_and_charges: cartStore.totalTax,
				//// Neoffice — what the house took off the whole sale and what a gift card paid: the paper given in a cut said neither, and its lines did not add up to its total (neoffice-maintenance#4340)
				discount_amount: cartStore.effectiveHeaderDiscount || 0,
				paid_by_gift_card: cartStore.paidByTheCard || 0,
				payments: invoiceData.payments,
				in_currencies: invoiceData.in_currencies, //// Neoffice — see invoiceData, above
				paid_amount: paidAmount,
				change_amount: paymentData.change_amount || 0,
				//// Neoffice — see stillDue above: the points count as paid
				outstanding_amount: stillDue,
				status: stillDue < 0.01 ? "Paid" : "Unpaid",
				docstatus: 0,
			};
			//// Neoffice — the paper says the tip on its line, as the booked invoice will (neoffice-maintenance#4252)
			const offlinePrintDoc = paperWithTheTip(offlineSale, paymentData.tip_amount, __("Tip"));
			uiStore.setLastOfflinePrintDoc(offlinePrintDoc);
			cacheOfflineReceiptPayload(offlineReceiptName, offlinePrintDoc);

			// Deduct sold stock locally; the server refresh after sync replaces it
			const soldQty = new Map();
			//// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back
			for (const item of preparedItems) {
				const qty = (item.qty || 0) * (item.conversion_factor || 1);
				soldQty.set(item.item_code, (soldQty.get(item.item_code) || 0) + qty);
				if (item.batch_no) {
					deductCachedBatchQty(item.item_code, item.batch_no, qty).catch(() => {});
				}
			}
			const stockUpdates = [...soldQty]
				.filter(([itemCode]) => stockStore.server.has(itemCode))
				.map(([itemCode, qty]) => ({
					item_code: itemCode,
					actual_qty: stockStore.getStockInfo(itemCode).server - qty,
					warehouse: shiftStore.profileWarehouse,
				}));
			stockStore.update(stockUpdates);
			offlineWorker.updateStockQuantities(stockUpdates).catch(() => {});

			uiStore.showPaymentDialog = false;

			//// Neoffice — the second screen must be told the sale completed even offline, otherwise
			//// it keeps showing the cart of a sale that is already done (185c3c50, 2026-02-03;
			//// rounded total from 4fdb5df4, 2026-04-04).
			// Notify customer display that sale is complete (even offline)
			notifySaleComplete(cartStore.roundedGrandTotal, `OFFLINE-${Date.now()}`);

			//// Neoffice — the clearing is kept to be awaited before the rest of a selection's ticket goes back on the cart (paying a part of the ticket)
			const cartClearedOffline = cartStore.clearCart({ returnSerials: false });
			// Reset cart hash after successful payment
			previousCartHash = "";
			//// Neoffice — the sale is booked offline: a restaurant's phone goes back to the tables (kitchen test, 01.11)
			if (!(await backToTheDirectTable(paidTable))) backToTheTablesOnAPhone();
			//// Neoffice — paying a part of the ticket: the rest comes back on the empty cart
			await putTheRestOfTheTicketBack(cartClearedOffline, { paid: paymentData.paid_amount ?? grandTotal, invoice: offlineReceiptName });

			// Delete draft after successful save
			//// Neoffice — never in a restaurant, whose drafts are the server's (see the online payment below)
			if (draftIdToDelete && !restaurantStore.isEnabled) {
				draftsStore.deleteDraft(draftIdToDelete);
			}

			if (shiftStore.autoPrintEnabled || posSettingsStore.silentPrint) {
				try {
					await handlePrintInvoice({ name: offlineReceiptName });
					//// Neoffice — without the key of the device, which upstream says to the waiter (utils/afterThePayment.js)
					showSuccess(__("Sale kept on this device, receipt sent to the printer"));
				} catch (error) {
					log.error("Offline auto-print error:", error);
					//// Neoffice — the change handed back: "Paid" is what the customer left, not the note tendered (neoffice-maintenance#2163)
					uiStore.showSuccess(
						offlineReceiptName,
						grandTotal,
						paymentData.paid_amount,
						0,
						paymentData.change_amount,
						//// Neoffice — and what went back in another currency (2026-12-24)
						paymentData.change_in_currency
					);
					//// Neoffice — same thing: the window above says where the sale is
					showWarning(__("The receipt was not printed: print it from this window"));
				}
			} else {
				//// Neoffice — the change handed back (neoffice-maintenance#2163)
				uiStore.showSuccess(
					offlineReceiptName,
					grandTotal,
					paymentData.paid_amount,
					0,
					paymentData.change_amount,
					//// Neoffice — and what went back in another currency (2026-12-24)
					paymentData.change_in_currency
				);
				//// Neoffice — upstream's toast « saved offline, will sync when online » is gone: the window says it (utils/afterThePayment.js)
			}
		} else {
			// Get item codes from cart before clearing
			const soldItemCodes = cartStore.invoiceItems.map((item) => item.item_code);
			const soldBatches = cartStore.invoiceItems.filter((item) => item.batch_no);

			//// Neoffice — the overlay goes up and the payment dialog comes down BEFORE submitting,
			//// so a second tap cannot start a second submit (2584aa58, 2026-03-24). Then, in
			//// restaurant mode, anything still unsent is fired to the kitchen first: paying is also
			//// validating, and an item paid for but never sent is an item never cooked (f295bbeb,
			//// 2026-03-26 "payment = auto-validate + partial payment confirmation dialog").
			// Show processing overlay
			isProcessingPayment.value = true;
			uiStore.showPaymentDialog = false;

			console.time("[Payment] Total");

			// Auto-send unsent items to kitchen before payment (Payer = Valider)
			if (restaurantStore.isEnabled) {
				const unsentItems = cartStore.invoiceItems.filter(
					(i) => !i.kds_status || i.kds_status === "Waiting"
				);
				//// Neoffice — and a line changed since it was sent: the kitchen hears of the option before the bill is paid (24.12.2026)
				//// Neoffice — and an order that waited on this device goes with its payment
				if (unsentItems.length > 0 || cartStore.changedSentLines.length > 0 || cartStore.keptOrder) {
					//// Neoffice — see handleSendToKitchen: a refused send takes its marks back
					const putBack = holdUnsentMarks(cartStore.invoiceItems);
					const orderStatus = cartStore.kdsStatus;
					try {
						// Mark unsent items as Pending
						for (const item of unsentItems) {
							item.kds_status = "Pending";
						}
						//// Neoffice — nothing new for the kitchen, only a line changed: the order keeps the state it has (24.12.2026)
						if (unsentItems.length > 0) cartStore.setKdsStatus("Pending");

						const invoiceData = cartStore.buildOfferEvaluationPayload(
							shiftStore.currentProfile,
							//// Neoffice — see handleSendToKitchen: the dishes another device added stay (24.12.2026)
							{ sharedOrder: true }
						);
						//// Neoffice — idem
						if (unsentItems.length > 0) invoiceData.kds_status = "Pending";
						invoiceData.is_pos = 1;
						invoiceData.docstatus = 0;
						invoiceData.posa_pos_opening_shift = cartStore.posOpeningShift;
						if (cartStore.currentDraftId) {
							invoiceData.name = cartStore.currentDraftId;
						}
						//// Neoffice — the draft the kitchen was told about is kept, as the "Validate" button keeps it: the payment settles THAT draft.
						//// A takeaway ticket has no table to find it by, and the answer was thrown away, so the payment saved a second draft and left
						//// this one as a ghost ticket in the kitchen and on the takeaway counter (neoffice-maintenance#1972).
						const { answer: sent, kept } = await ordersToSend.send(invoiceData);
						//// Neoffice — the network died here (24.12.2026): the money is taken without it, and the dishes leave with the sale
						if (kept && offlineStore.isOffline) {
							isProcessingPayment.value = false;
							return await processPayment(paymentData, replaceTheCorrectedSale);
						}
						//// Neoffice — a proxy found nobody behind it: the payment that follows asks for the dishes itself, they are not to leave from here too
						if (kept) {
							await ordersToSend.drop(kept.key);
							throw new Error("Nobody answered the send");
						}
						//// Neoffice — what the lines say now is what the kitchen has (24.12.2026)
						cartStore.markChangesSent();
						//// Neoffice — and the payment that follows is measured against the order as it was just written, under the name the site gave it (neoffice-maintenance#1972)
						cartStore.theKeptOrderHasLeft(invoiceData, sent);
						//// Neoffice — was console.log; the app's logger is silent outside dev.
						log.debug("Payment: auto-sent unsent items to kitchen");
					} catch (err) {
						//// Neoffice — refused on a closed session: the lines are not at the kitchen (the payment below is refused too). Or on an order settled at another device (24.12.2026)
						if (isClosedSessionError(err) || isOrderClosedError(err) || isCheckoutCompletedError(err)) {
							putBack();
							cartStore.setKdsStatus(orderStatus);
							//// Neoffice — paid already, by a payment whose answer was lost: a second one would be booked beside it (24.12.2026)
							if (isCheckoutCompletedError(err)) throw err;
						} else {
							//// Neoffice — a send that did not go (the connection dropped): the payment goes on, as it always did, but the waiter is told that the
							//// kitchen may not have these lines, instead of nothing (a line paid and never cooked is the cost of the silence)
							showWarning(__("The kitchen may not have all the items of this order. Check with the kitchen."));
						}
						// Non-blocking: payment continues even if kitchen send fails
						console.error("[Payment] Failed to auto-send to kitchen:", err);
					}
				}
			}

			console.time("[Payment] submitInvoice");
			const result = await cartStore.submitInvoice({
				isCreditSale: Boolean(paymentData.is_credit_sale),
				receivableAccount: paymentData.receivable_account || null,
				//// Neoffice — see the offline payload above: the online surplus goes back on her card unless she asked to keep it
				keepOnlineSurplusAsCredit: Boolean(paymentData.keep_online_surplus_as_credit),
				//// Neoffice — « On the room » (hotel restaurant): the stay chosen in the payment window; a sale made offline never carries one (the link is not drawn offline)
				roomCharge: paymentData.room_charge || null,
			});
			//// Neoffice — submit timing probe kept from the payment-latency work (2584aa58,
			//// 2026-03-24 "performance timing logs").
			console.timeEnd("[Payment] submitInvoice");

			if (result) {
				uiStore.clearLastOfflinePrintDoc();

				// If this online checkout originated from editing a still-queued
				// offline invoice, mark the original row as superseded so the
				// background sync doesn't push it as a duplicate. We pass the
				// server invoice name as replaced_by for audit trail.
				//// Neoffice — see correctedSale (stores/posCart.js)
				if (replaceTheCorrectedSale) {
					const serverName = result.name || result.message?.name || null;
					try {
						await replaceTheCorrectedSale(serverName); //// Neoffice — idem
					} catch (err) {
						log.error(
							"Failed to supersede edited offline invoice after online submit:",
							err
						);
					}
					cartStore.corrects(null); //// Neoffice — see above
					// Refresh pending count so the OfflineInvoicesDialog badge updates.
					await offlineStore.updatePendingCount();
				}

				const invoiceName = result.name || result.message?.name || __("Unknown");
				const invoiceTotal = result.grand_total || result.total || 0;
				//// Neoffice — `??`, not `||`: a sale put on the customer's account pays 0, and `||` turned
				//// that 0 into the invoice total, so the success dialog read "Paid: 14.90" for nothing paid.
				const paidAmount = paymentData.paid_amount ?? invoiceTotal;
				//// Neoffice — what is still owed, from the server (0 for a paid sale, rounding included).
				const dueAmount =
					Number(result.outstanding_amount ?? result.message?.outstanding_amount) || 0;
				//// Neoffice — what became of what the customer had paid online beyond the sale (back on her card, kept as her credit, or to give back by hand), said once the sale is booked (voie 4, 19.11.2026)
				lastOnlineSurplusSaid.value = surplusOutcomeMessage(
					result.online_surplus ?? result.message?.online_surplus,
					(amount) => formatSiteCurrency(Number(amount) || 0, shiftStore.currency || "CHF")
				);
				//// Neoffice — a refusal of the card is a warning the cashier must not miss: it is also said at once (the dialog of the sale shows it too)
				if (lastOnlineSurplusSaid.value?.type === "warning") showWarning(lastOnlineSurplusSaid.value.text);
				//// Neoffice — another waiter ordered on the table after the card was charged: it is still to be paid (24.12.2026)
				const orderedAfterThePayment = othersChangedAfterThePayment(result, __);
				if (orderedAfterThePayment) showWarning(orderedAfterThePayment);
				//// Neoffice — guests paid from their phone while the payment window was open: what the site counts as change and nobody gave stays to be given back (25.12.2026)
				const place = ordersToSend.placeInFront() || customerValue || shiftStore.profileCustomer;
				const paidTwice = await keepWhatWasPaidTwice({ sale: invoiceName, invoice: invoiceName, place, paid: paymentData }, result.message ?? result);
				if (paidTwice) showWarning(saidToGiveBack(place, paidTwice));

				//// Neoffice — upstream closed the payment dialog HERE, after submission returned. It is
				//// now closed before the call, together with raising the processing overlay, so the
				//// cashier never faces a live dialog over a request already in flight (2584aa58,
				//// 2026-03-24 "processing overlay with spinner").
				//// Neoffice — paying a part of the ticket: the notice says what the invoice took from the customer (paid minus change, as the server booked it),
				//// so the 5-centime rounding reads 28.15 and not the raw total 28.16.
				const paidOnTheInvoice = Number(result.paid_amount ?? result.message?.paid_amount);
				const changeGiven = Number(result.change_amount ?? result.message?.change_amount) || 0;
				const paidForTheNotice = Number.isFinite(paidOnTheInvoice) ? Math.max(0, paidOnTheInvoice - changeGiven) : invoiceTotal;
				const cartClearedOnline = cartStore.clearCart({ returnSerials: false });
				// Reset cart hash after successful payment
				previousCartHash = "";
				//// Neoffice — paying a part of the ticket: the rest comes back on the empty cart, with what was paid said once
				await putTheRestOfTheTicketBack(cartClearedOnline, { paid: paidForTheNotice, invoice: invoiceName });

				//// Neoffice — restaurant drafts are server-side Sales Invoices, not local drafts, so
				//// deleting a local draft here raised "Draft not found" on every table sale (c89fb981,
				//// 2026-03-24 "skip local draft deletion in restaurant mode").
				// Delete local draft after successful submission (not for restaurant — those are server-side)
				if (draftIdToDelete && !restaurantStore.isEnabled) {
					draftsStore.deleteDraft(draftIdToDelete);
				}

				//// Neoffice — the floor plan is read again from the server as soon as the bill is paid, so
				//// that the next guests find the table's new state (130a6130, 2026-03-24 "release restaurant
				//// table to Empty after successful payment"). The till no longer sets the table to Empty
				//// itself: since 2026-03-29 (df6270eb) the SERVER sends a paid table to Cleaning when it
				//// submits the invoice (invoices.py, and on_invoice_update in restaurant.py), the lifecycle
				//// the Cleaning dialog and « Free the tables being cleaned » rely on, and the till must not
				//// override it. That call used to fail silently (the offline copy threw before the server
				//// was told); once the copy was written it would have skipped Cleaning for every table paid
				//// at the till (NeoResto lot 1, Ruling 75).
				if (restaurantTableName) {
					restaurantStore.fetchTables();
				}
				//// Neoffice — nor does this device keep its order open: a cut may come before the floor is read again, and the table would open on a bill that was paid (24.12.2026)
				if (restaurantStore.isEnabled) orderIsClosed(invoiceName);

				//// Neoffice — the second screen is told the sale completed (185c3c50, 2026-02-03).
				// Notify customer display that sale is complete
				notifySaleComplete(invoiceTotal, invoiceName);

				// Keep the offline batch cache in step; the stock refresh covers stock only
				for (const item of soldBatches) {
					const qty = (item.quantity || item.qty || 0) * (item.conversion_factor || 1);
					deductCachedBatchQty(item.item_code, item.batch_no, qty).catch(() => {});
				}

				// Refresh invoice history cache in background (non-blocking)
				loadInvoiceHistoryData().catch((err) =>
					log.debug("Background invoice cache refresh failed:", err)
				);

				// Stock refresh is not needed to show the receipt: start it now, never wait for it
				// (it has its own 10 s limit and handles its own errors).
				stockStore.refresh(soldItemCodes, shiftStore.profileWarehouse);

				//// Neoffice — a gift card sold here has to be handed over with its code, so the codes
				//// the invoice created are read back and shown once. Failure is logged, never fatal: the
				//// sale is already booked (703f2046, 2026-01-14).
				// Check if gift cards were created from this invoice
				try {
					const giftCards = await getGiftCardsFromInvoice(invoiceName);
					if (giftCards && giftCards.length > 0) {
						createdGiftCards.value = giftCards;
						showGiftCardCreatedDialog.value = true;
					}
				} catch (err) {
					log.warn("Failed to check for created gift cards:", err);
				}

				//// Neoffice — a till whose CloudPRNT printer prints receipts by itself has the server print
				//// this one at submission: the till prints nothing more (maintenance#1935).
				//// Neoffice — unless the printer lacks something: the till said « receipt on … » while nothing came out and the drawer stayed shut (asked on 2026-12-27)
				const nothingCameOut = saleBooked(paymentData);
				if (cloudPrntStore.printsOnSubmit && nothingCameOut) {
					showWarning(`${__("Invoice {0} created", [invoiceName])}. ${nothingCameOut}`, TIME_TO_ACT_MS);
				} else if (cloudPrntStore.printsOnSubmit) {
					showSuccess(
						__("Invoice {0} created, receipt on {1}", [
							invoiceName,
							cloudPrntStore.receiptPrinter.label,
						])
					);
				} else if (shiftStore.autoPrintEnabled || posSettingsStore.silentPrint) {
					try {
						await handlePrintInvoice(
							{ name: invoiceName },
							{
								printFormat: shiftStore.currentProfile?.print_format || null,
								letterhead: shiftStore.currentProfile?.letter_head || null,
							}
						);
						showSuccess(__("Invoice {0} created and sent to printer", [invoiceName]));
					} catch (error) {
						log.error("Auto-print error:", error);
						showWarning(__("Invoice {0} created but print failed", [invoiceName]));
					}
				} else {
					//// Neoffice — dueAmount passed for the "Remaining" line of the success dialog, and the change
					//// handed back for its "Change given" line: "Paid" is the tendered amount minus it (neoffice-maintenance#2163).
					uiStore.showSuccess(
						invoiceName,
						invoiceTotal,
						paidAmount,
						dueAmount,
						paymentData.change_amount,
						//// Neoffice — and what went back in another currency (2026-12-24)
						paymentData.change_in_currency
					);
					showSuccess(__("Invoice {0} created successfully", [invoiceName]));
				}

				//// Neoffice — end of the payment timing probe (2584aa58, 2026-03-24).
				console.timeEnd("[Payment] Total");
			}
			//// Neoffice — paying a part of the ticket: a payment that gave no result leaves the ticked lines and the rest as one ticket again
			if (selectionStore.hasAPart) await putTheRestOfTheTicketBack(null, null);
			//// Neoffice — drop the processing overlay on the success path (2584aa58, 2026-03-24).
			isProcessingPayment.value = false;
			if (!(await backToTheDirectTable(paidTable))) backToTheTablesOnAPhone();
		}
		//// Neoffice — the appointment is paid (its cart was emptied): back to the agenda (23.12.2026)
		if (paidAppointment && !cartStore.appointment) appointmentPaid(paidAppointment);
	} catch (error) {
		//// Neoffice — and on the failure path too: without this the till stays frozen behind the
		//// spinner after a failed submit (2584aa58, 2026-03-24).
		isProcessingPayment.value = false;
		//// Neoffice — the network died with the payment on its way (24.12.2026): the sale goes on on the device, under the same key. A hotel room and a customer's credit are the site's to
		//// check, and the device keeps invoices only: the waiter is told then, and pays once the network is back.
		const needsTheSite = paymentData.room_charge || paymentData.payments?.some((row) => row.is_customer_credit) || cartStore.targetDoctype !== "Sales Invoice";
		if (error.outcomeUnknown && offlineStore.isOffline && !needsTheSite) return await processPayment(paymentData, replaceTheCorrectedSale);
		log.error("Error submitting invoice:", error);
		uiStore.showPaymentDialog = false;
		//// Neoffice — paying a part of the ticket: the sale failed, so the ticked lines and the rest are one ticket again
		if (selectionStore.hasAPart) await putTheRestOfTheTicketBack(null, null);

		//// Neoffice — upstream forgets here which sale of the queue is being corrected, and the cart paid again was booked beside it: the cart keeps it until it is emptied (24.12.2026)

		//// Neoffice — refused because the session was closed meanwhile: a new one is opened and the same cart is paid there
		if (isClosedSessionError(error) && (await leaveAClosedSession())) return;

		const errorContext = parseError(error);
		//// Neoffice — the order was changed, or closed, at another device while its bill was shown here (24.12.2026): the table is read again, so that the guest pays the right bill, and
		//// the server's own words say what changed
		if (isOrderChangedError(error) || isOrderClosedError(error)) {
			errorContext.title = __("Order changed at another device");
			errorContext.technicalDetails = null;
			errorContext.retryable = false;
			await (isOrderClosedError(error) ? leaveTheOrderSettledElsewhere() : putTheTableBack());
		}
		//// Neoffice — collected at another till while its payment was open here (28.12.2026)
		if (isAlreadyCollectedError(error)) {
			Object.assign(errorContext, alreadyCollected(cartStore, errorContext.message), { technicalDetails: null, retryable: false });
		}
		//// Neoffice — the shop priced the sale otherwise than the till showed: the till prices the cart again (it would keep the old discount) and the dialog says so plainly
		if (error?.exc_type === "ShopDiscountsChanged") {
			errorContext.title = __("Discounts changed");
			errorContext.technicalDetails = null;
			errorContext.retryable = false;
			cartStore.forceRefreshOffers();
		}
		if (errorContext.couponRefused) {
			// The coupon was used up before this sale was submitted (D-R3-08): the cart
			// drops it and is re-priced; the cashier pays again at the new total.
			cartStore.dropRefusedCoupon();
			uiStore.showError(errorContext.title, errorContext.message);
			return;
		}
		//// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back
		uiStore.showError(
			errorContext.title || __("Error"),
			errorContext.message || __("An unexpected error occurred"),
			errorContext.technicalDetails || null,
			errorContext.retryable ? "payment" : null
		);

		if (errorContext.type === "error") {
			showError(errorContext.message);
		} else if (errorContext.type === "warning") {
			showWarning(errorContext.message);
		} else {
			showWarning(errorContext.message);
		}
	}
}

function handleClearCart() {
	if (cartStore.isEmpty) return;
	uiStore.showClearCartDialog = true;
}

function confirmClearCart() {
	//// Neoffice — the cashier has been told what they are giving up (see the
	//// dialog body); from here the collected money is no longer dangling for
	//// the till. The server-side reconciler still reports it within the hour,
	//// so it can never be lost quietly.
	if (cartStore.collectedUnbookedTotal > 0) {
		log.warn(
			"[POSSale] Cart cleared while a terminal payment was already collected:",
			cartStore.collectedUnbooked
		);
		cartStore.clearCollected();
	}
	cartStore.clearCart();
	// Reset cart hash when cart is cleared
	previousCartHash = "";
	//// Neoffice — upstream forgets here the sale of the queue being corrected: the cart does it itself (stores/posCart.js, 24.12.2026)
	uiStore.showClearCartDialog = false;
	showSuccess(__("All items removed from cart"));
}

//// Neoffice — the customer created by the CUSTOMER on the second screen can be adopted
//// by the cart in one click, instead of the cashier retyping a record that already exists
//// (912ef092, 2026-02-04 "improve UX for customer creation flow").
/**
 * Select customer created from customer display
 */
function selectCustomerFromDisplay() {
	const customerData = uiStore.customerCreatedData;
	if (customerData) {
		cartStore.setCustomer({
			name: customerData.name,
			customer_name: customerData.customer_name,
		});
		showSuccess(__("Customer {0} selected", [customerData.customer_name]));
	}
	uiStore.clearCustomerCreatedNotification();
}

async function handleOptionSelected(option) {
	if (!cartStore.pendingItem) return;

	try {
		if (option.type === "variant") {
			const variant = option.data;

			//// Neoffice — not taken here: the window that offers the variants says which has no price (ItemSelectionDialog)
			// Early out-of-stock guard for variants
			// Full qty validation happens in cartStore.addItem()
			if (settingsStore.shouldEnforceStockValidation() && shouldValidateItemStock(variant)) {
				const actualQty = variant.actual_qty ?? 0;
				if (actualQty <= 0) {
					uiStore.showError(
						__("Insufficient Stock"),
						__('"{0}" is out of stock in warehouse "{1}".', [
							variant.item_name,
							variant.warehouse || shiftStore.profileWarehouse,
						]),
						__("Item: {0}", [variant.item_code])
					);
					return;
				}
			}

			if (getDistinctUoms(variant).length > 1) {
				cartStore.setPendingItem(variant, cartStore.pendingItemQty, "uom");
				return;
			}

			if (variant.has_batch_no || variant.has_serial_no) {
				cartStore.setPendingItem(variant, cartStore.pendingItemQty);
				uiStore.showItemSelectionDialog = false;
				uiStore.showBatchSerialDialog = true;
			} else {
				try {
					cartStore.addItem(
						variant,
						cartStore.pendingItemQty,
						false,
						//// Neoffice — a variant whose options dialog opens is a line of its own (asked on 18.12.2026)
						shiftStore.currentProfile,
						{ asksOptions: asksItsOptions(variant) }
					);
					uiStore.showItemSelectionDialog = false;
					cartStore.clearPendingItem();
					//// Neoffice — same auto-open of the modifiers dialog on the VARIANT path: a variant is
					//// still a dish and still needs its options (4df0caf1 2026-03-21; eabe35e7 + 5982e48e,
					//// 2026-03-25).
					if (asksItsOptions(variant)) openTheOptionsOf(variant);
				} catch (error) {
					showError(error.message);
				}
			}
		} else if (option.type === "uom") {
			const qty = option.quantity || cartStore.pendingItemQty;
			const pricing = await cartStore.resolveUomPricing(
				cartStore.pendingItem,
				option.uom,
				option.conversion_factor,
				qty
			);

			const itemToAdd = {
				...cartStore.pendingItem,
				uom: option.uom,
				conversion_factor: option.conversion_factor,
				rate: pricing.rate,
				price_list_rate: pricing.price_list_rate,
			};

			if (itemToAdd.has_batch_no || itemToAdd.has_serial_no) {
				cartStore.setPendingItem(itemToAdd, qty);
				uiStore.showItemSelectionDialog = false;
				uiStore.showBatchSerialDialog = true;
			} else {
				try {
					//// Neoffice — an item whose options dialog opens is a line of its own (asked on 18.12.2026)
					cartStore.addItem(itemToAdd, qty, false, shiftStore.currentProfile, {
						asksOptions: asksItsOptions(itemToAdd),
					});
					uiStore.showItemSelectionDialog = false;
					cartStore.clearPendingItem();
					//// Neoffice — and on the UOM path, for the same reason (4df0caf1 2026-03-21; eabe35e7 +
					//// 5982e48e, 2026-03-25).
					if (asksItsOptions(itemToAdd)) openTheOptionsOf(itemToAdd);
				} catch (error) {
					showError(error.message);
				}
			}
		}
	} catch (error) {
		log.error("Error handling option selection:", error);
		showError(__("Failed to process selection. Please try again."));
	}
}

//// Neoffice — what keeps a session open is asked in one place, for every way to close one (composables/useClosingRule.js, 25.12.2026). Upstream looks at the pending expenses here, and again in
//// logoutWithCloseShift.
const { readyToClose } = useClosingRule();
const theSessionMayClose = () => readyToClose(shiftStore.currentShift?.name || cartStore.posOpeningShift);

//// Neoffice — ours: what is not sent yet is asked by useClosingRule, for every way out of a session
async function handleCloseShift() {
	if (!canAccessShiftActions.value) {
		return;
	}

	//// Neoffice — see above
	if (await theSessionMayClose()) uiStore.showCloseShiftDialog = true;
}

function navigateToShiftHistory() {
	showShiftHistoryDialog.value = true;
}

function openDraftDialog() {
	if (!canAccessShiftActions.value) {
		return;
	}

	uiStore.showDraftDialog = true;
}

function openHistoryDialog() {
	if (!canAccessShiftActions.value) {
		return;
	}

	uiStore.showHistoryDialog = true;
}

function openReturnDialog() {
	//// Neoffice — a till that does not allow returns opens no return (bvisible/neoffice-maintenance#3063, decision of 01.12.2026)
	if (!canAccessShiftActions.value || !settingsStore.allowReturn) {
		return;
	}

	uiStore.showReturnDialog = true;
}

function openExpenseDialog() {
	if (!canRecordPosExpense.value) {
		return;
	}

	uiStore.showExpenseDialog = true;
}

function switchToDesk() {
	if (!canAccessShiftActions.value || !canSwitchToDesk.value || typeof window === "undefined") {
		return;
	}

	window.location.assign("/app");
}

function formatCurrency(amount) {
	//// Neoffice — the site's number format (System Settings, CHF 1'234.50 on a Swiss site) as everywhere on the till, see utils/currency.js (product owner, 2026-10-28); upstream returned toFixed(2) without group separators.
	return formatCurrencyNumber(Number.parseFloat(amount || 0) || 0);
}

async function confirmLogout() {
	logoutAfterClose.value = false;
	sessionEnd.forget(); //// Neoffice — the end of a session is its person's (28.12.2026)
	_initializedKey = null;
	await cleanupUserSession();
	session.logout.submit();
}

async function logoutWithCloseShift() {
	//// Neoffice — see theSessionMayClose. The question of the sign-out goes first: the answer may take a moment
	uiStore.showLogoutDialog = false;
	if (!(await theSessionMayClose())) return;

	// Open close shift dialog and remember to logout after closing
	logoutAfterClose.value = true;
	//// Neoffice — the question of the sign-out is already gone, see above
	uiStore.showCloseShiftDialog = true;
}

//// Neoffice — see useShopCart: a phone's cart taken over again opens its held ticket (28.12.2026)
provide(OPEN_HELD_TICKET, (ticket) => handleLoadDraft(ticket));
const shopCartGestures = useShopCart();

async function handleSaveDraft() {
	const savedDraft = await draftsStore.saveDraftInvoice(
		cartStore.invoiceItems,
		cartStore.customer,
		cartStore.posProfile,
		cartStore.appliedOffers,
		cartStore.currentDraftId,
		cartStore.appliedCoupon,
		//// Neoffice — our draft may name a table and where the kitchen is with it, before the total (stores/posDrafts.js)
		null,
		null,
		cartStore.resumableGrandTotal(),
		appointmentToHold(), //// Neoffice — and the appointment it collects
		phoneCartToHold(cartStore) //// Neoffice — or the cart of a customer's phone it sells
	);
	if (savedDraft) {
		// The draft now holds the serials
		cartStore.clearCart({ returnSerials: false });
		// Reset cart hash when cart is saved as draft and cleared
		previousCartHash = "";
	}
}

//// Neoffice — answers whether the ticket is in the cart: « Resume » in the agenda opens a held ticket too (collectAppointment)
async function handleLoadDraft(draft) {
	try {
		//// Neoffice — the list of the invoices lets the ticket already in the cart be pressed: it stays as it is
		if (draft.draft_id === cartStore.currentDraftId && !cartStore.isEmpty) {
			uiStore.showDraftDialog = false;
			return true;
		}
		//// Neoffice — the appointment of a held ticket is asked of the site before anything moves: refused (collected or cancelled meanwhile), the ticket stays on hold and the cart as it is
		//// Neoffice — so is the cart of a customer's phone: she may have paid it since, or another till sold it
		let sale = null;
		if (draft.appointment) sale = await appointmentGestures.takeBack(draft.appointment);
		else if (draft.phone_cart) sale = await shopCartGestures.takeBack(draft.phone_cart);
		if ((draft.appointment || draft.phone_cart) && !sale) return false;

		// If current cart has items, save it as draft before loading new one
		if (!cartStore.isEmpty) {
			const saved = await draftsStore.saveDraftInvoice(
				cartStore.invoiceItems,
				cartStore.customer,
				cartStore.posProfile,
				cartStore.appliedOffers,
				cartStore.currentDraftId,
				cartStore.appliedCoupon,
				null, //// Neoffice — see handleSaveDraft
				null,
				cartStore.resumableGrandTotal(),
				appointmentToHold(), //// Neoffice — see handleSaveDraft
				phoneCartToHold(cartStore)
			);

			if (!saved) {
				showError(
					__(
						"Failed to save current cart. Draft loading cancelled to prevent data loss."
					)
				);
				return false; //// Neoffice — see above
			}
		}

		const draftData = await draftsStore.loadDraft(draft);
		//// Neoffice — upstream replaces the lines of the cart; ours are added one by one (below), so the cart just held is emptied first: its lines stayed under those of the ticket opened,
		//// sold twice, with its appointment (28.12.2026). Its serials are on its draft.
		await cartStore.clearCart({ returnSerials: false });
		//// Neoffice — items are restored through addItem instead of assigning invoiceItems: the
		//// direct assignment is what the production build rejects with "Assignment to constant
		//// variable" (cdef7347, 2026-03-21).
		// Restore items via addItem to ensure proper reactivity
		if (draftData.items && draftData.items.length > 0) {
			for (const item of draftData.items) {
				//// Neoffice — a line read back from a held cart keeps its person, « nobody » included (neoffice-maintenance#3202): addItem is the way of a NEW line, which is
				//// given the person of « Who did the work? » unless it keeps its own, so a service chosen as « Personne » came back as the cashier's.
				//// Neoffice — and the price and the discount the cashier gave it (heldLineTerms): a line held at 54.05 came back at 108.10 (27.12.2026).
				cartStore.addItem({ ...item, ...heldLineTerms(item), keeps_its_person: true }, item.quantity || item.qty || 1);
			}
		}
		cartStore.setCustomer(draftData.customer);
		//// Neoffice — $patch, same production-build hazard (dd33c2f6, 2026-03-21).
		//// Neoffice — and the appointment it collects, whose own sale the payment submits (see takeBack)
		cartStore.$patch({ currentDraftId: draft.draft_id, ...sale }); // Set current draft ID
		cartStore.restoreLineCoupon(draftData.applied_coupon);

		// Rebuild incremental cache to recalculate totals
		cartStore.rebuildIncrementalCache();

		// Restore applied offers if they were saved
		if (draftData.applied_offers && draftData.applied_offers.length > 0) {
			//// Neoffice — $patch, same production-build hazard (dd33c2f6, 2026-03-21).
			cartStore.$patch({ appliedOffers: draftData.applied_offers });
		}
		// Re-price the loaded cart with a full, forced offer pass: it drops saved offers
		// the cart no longer meets, applies new ones and re-checks Friends & Family.
		// reapplyOffer() only re-checked the saved offers, and now that it runs in the
		// offer queue it could replace a pending pass and return before running.
		cartStore.forceRefreshOffers();

		// Initialize cart hash for the loaded cart so watchers work correctly
		previousCartHash = computeCartHash();

		uiStore.showDraftDialog = false;
		//// Neoffice — what she chose to pay with online still waited for the network when the ticket was held
		if (draft.appointment?.choice_waits) await payAsChosenOnline(draft.appointment.pay_with);
		return true;
	} catch (error) {
		log.error("Error loading draft:", error);
		return false; //// Neoffice — see above
	}
}

function handleReturnCreated(returnInvoice) {
	// Success message is already shown by ReturnInvoiceDialog
	log.debug("Return invoice created:", returnInvoice.name);
}

function handleExpenseCreated(expense) {
	// ExpenseDialog reloads its own list/limits; toast is shown there too
	log.debug("POS expense recorded:", expense?.journal_entry || expense?.name);
}

function handleExpenseCancelled(expense) {
	// ExpenseDialog reloads its own list/limits; toast is shown there too
	log.debug("POS expense cancelled:", expense?.journal_entry || expense?.name);
}

function handleDiscountApplied(discount) {
	cartStore.applyDiscountToCart(discount);
	uiStore.showCouponDialog = false;
}

function handleDiscountRemoved() {
	cartStore.removeDiscountFromCart();
}

//// Neoffice — the shop's codes on the sale, each with what the server said of it (none yet: the code is being priced)
const shopCodeRows = computed(() =>
	cartStore.shopCodes.map((code) => ({
		code,
		...(cartStore.shopStatus.codes.find((row) => row.code === code) || {}),
	}))
);

async function handleApplyOffer(offer) {
	const success = await cartStore.applyOffer(
		offer,
		shiftStore.currentProfile,
		offersDialogRef.value
	);
	if (success) {
		uiStore.showOffersDialog = false;
	}
}

function handleBatchSerialSelected(batchSerial) {
	if (cartStore.pendingItem) {
		// Use quantity from batchSerial if provided (for multiple serial numbers), otherwise use pendingItemQty
		const qty = batchSerial.quantity || cartStore.pendingItemQty;
		const itemToAdd = {
			...cartStore.pendingItem,
			quantity: qty,
			...batchSerial,
		};
		try {
			cartStore.addItem(itemToAdd, qty, false, shiftStore.currentProfile);
			cartStore.clearPendingItem();
		} catch (error) {
			showError(error.message);
		}
	}
}

async function handleCustomerCreated(newCustomer) {
	cartStore.setCustomer(newCustomer);
	uiStore.showCreateCustomerDialog = false;
	editCustomer.value = null; // Clear edit mode

	// Add new customer to IndexedDB cache for instant search availability
	await customerSearchStore.addCustomerToCache(newCustomer);

	//// Neoffice — the customer form can hand back a customer who already existed, taken for the sale in place of a
	//// second one (neo_existing, CustomerFormDialog.vue, maintenance#1109): it was not created, so say it was selected.
	showSuccess(
		newCustomer.neo_existing
			? __("Customer {0} selected", [newCustomer.customer_name])
			: __("{0} created and selected", [newCustomer.customer_name]),
	);
}

// Email verified in the dialog: refresh stale edit/cart customer objects (dialog stays open)
function handleCustomerVerified({ name, patch }) {
	editCustomer.value = applyVerificationPatch(editCustomer.value, name, patch);
	if (cartStore.customer?.name === name) {
		cartStore.customer = applyVerificationPatch(cartStore.customer, name, patch);
		// F&F Approved Domains may require a verified email: re-check and re-price.
		cartStore.recheckFriendsAndFamily?.();
	}
}

async function handleCustomerUpdated(updatedCustomer) {
	cartStore.setCustomer(updatedCustomer);
	uiStore.showCreateCustomerDialog = false;
	editCustomer.value = null; // Clear edit mode

	// Update customer in IndexedDB cache for instant search availability
	await customerSearchStore.addCustomerToCache(updatedCustomer);

	showSuccess(__("{0} updated", [updatedCustomer.customer_name]));
}

async function handleRefresh() {
	try {
		log.info("Manual refresh initiated (items, customers, stock, offers)");

		// The refresh rewrites the offline cache: start the worker again if it gave up
		await offlineWorker.revive().catch(() => false);

		// Refresh items, customers, and stock in parallel
		await Promise.all([
			// Refresh items from server (force server fetch)
			itemStore.loadAllItems(shiftStore.profileName, true),
			// Refresh customers from server (force reload)
			customerSearchStore.loadAllCustomers(shiftStore.profileName, true),
			// Refresh stock from server (preserves reservations internally)
			stockStore.refresh(null, shiftStore.profileWarehouse),
			//// Neoffice — not taken: what upstream's « Friends & Family » keeps under a coupon needs the answers of its recomputed prices
			// Offers too (D-R4-01): a new or ended offer, and the offline cache rewritten.
			offersStore
				.refreshOffers(shiftStore.profileName)
				.then((fetched) => fetched && cartStore.forceRefreshOffers())
				.catch(() => {}),
		]);

		// Refresh cache stats to update "Last Updated" timestamp
		const stats = await offlineWorker.getCacheStats();
		itemStore.cacheStats = stats;

		log.success("Manual refresh completed (items, customers, stock, offers)");
	} catch (error) {
		log.error("Manual refresh failed:", error);
	}
}

function handleClearCache() {
	showClearCacheDialog.value = true;
}

async function confirmClearCache() {
	try {
		// Keep overlay open to show clearing animation
		log.info("Clearing cached data...");

		// Import the clear functions from db.js
		const { clearCachedData, clearBrowserCache } = await import("@/utils/offline/db.js");

		// Clear IndexedDB cache (preserves invoices, drafts, and settings by default)
		const dbResult = await clearCachedData({
			preserveInvoices: true,
			preserveDrafts: true,
			preserveSettings: true,
		});

		// Clear browser localStorage and sessionStorage
		const browserResult = clearBrowserCache();

		if (dbResult.success && browserResult.success) {
			log.success("Cache cleared successfully", {
				db: dbResult.cleared,
				browser: browserResult.cleared,
			});

			// Invalidate item store cache
			itemStore.invalidateCache();

			// Reload items to fetch fresh data
			if (itemsSelectorRef.value) {
				await itemsSelectorRef.value.loadItems();
			}

			// Refresh stock
			await stockStore.refresh(null, shiftStore.profileWarehouse);

			// Update cache stats
			const stats = await offlineWorker.getCacheStats();
			itemStore.cacheStats = stats;

			// Close overlay and reset state
			showClearCacheDialog.value = false;
			if (clearCacheOverlayRef.value) {
				clearCacheOverlayRef.value.reset();
			}

			showSuccess(__("All cached data has been cleared successfully"));
		} else {
			throw new Error("Failed to clear cache completely");
		}
	} catch (error) {
		log.error("Error clearing cache:", error);

		// Close overlay on error
		showClearCacheDialog.value = false;
		if (clearCacheOverlayRef.value) {
			clearCacheOverlayRef.value.reset();
		}

		showError(__("Failed to clear cache. Please try again."));
	}
}

async function handleEditOfflineInvoice(invoice) {
	let letGo = null; //// Neoffice — see below
	try {
		if (offlineStore.isSyncing) {
			showWarning(__("Cannot edit while syncing — please wait for sync to finish."));
			return;
		}

		//// Neoffice — a colleague's is not hers to change, no more than to delete: said before anything moves, her cart, the order of the table and the hand on the sale (26.12.2026)
		const notHers = restaurantStore.can?.manage_till_settings ? "" : whyNotHerSale(invoice);
		if (notHers) return showError(notHers);
		if (await mayBeBooked(invoice)) return; //// Neoffice — 24.12.2026

		if (invoice.data?.was_printed) {
			uiStore.showError(
				__("Cannot edit printed invoice"),
				__(
					"A receipt for this invoice was already printed — the customer may have a physical copy. Use Return Invoice to issue a credit note instead."
				)
			);
			return;
		}

		//// Neoffice — tapped again, the sale he already corrects is loaded as it was: his hand lets go of it first
		if (cartStore.correctedSale?.queueId === invoice.id) await cartStore.clearCart();
		//// Neoffice — it does not leave while he has it in hand; one that is leaving, or has left since the window was drawn, is no longer his to change (utils/offline/saleInHand.js, 24.12.2026)
		letGo = await takeInHand(invoice.offline_id);
		if (!letGo || !(await offlineWorker.getOfflineInvoices()).some(({ id }) => id === invoice.id)) {
			letGo?.();
			showWarning(__("Cannot edit while syncing — please wait for sync to finish."));
			return;
		}

		await cartStore.clearCart(); //// Neoffice — awaited, as everywhere (stores/posCart.js)

		const invoiceData = invoice.data;

		//// Neoffice — the sale that paid an order is corrected on that order: its table, its people, the lines the server knows (24.12.2026). The order stays paid, by this sale until the next one
		//// takes its place.
		const order = ordersToSend.paid.value.find(({ sale }) => sale === invoice.offline_id);
		if (order) {
			await cartStore.giveTheOrderBack(
				{ ...order, key: keyOf(order) },
				order.table ? restaurantStore.tables.find((table) => table.name === order.table) || { name: order.table, table_name: order.label } : null
			);
		} else if (invoiceData.customer) {
			cartStore.setCustomer(invoiceData.customer);
		}

		//// Neoffice — not twice: an order given back above has its lines already
		if (!order && invoiceData.items && invoiceData.items.length > 0) {
			//// Neoffice — a queued invoice's rows are in the invoice's format: the unit of the line and its factor, not the
			//// item's other units. Each row is given the units the till keeps of its item, so the line can still be changed
			//// to another unit (task 22).
			const known = await withKnownUnits(invoiceData.items, getItemWithPrice);
			//// Neoffice — and stands at its price without the coupon, which is put back below (29.12.2026)
			const rows = invoiceData.applied_coupon ? known.map(storedRowWithoutItsCoupon) : known;
			for (const item of rows) {
				// Use autoAdd=true to skip stock validation when loading saved invoices
				// Check both quantity and qty fields since items are stored with 'quantity'
				//// Neoffice — the rate of a queued row is net of its discount: put back with the percentage too, a rate set by hand
				//// was discounted a second time (NeoResto lot 1, task 15, money review of 01.11).
				cartStore.addItem(
					storedRowTerms(item),
					item.quantity || item.qty || 1,
					true,
					shiftStore.currentProfile
				);
			}
			//// Neoffice — with its coupon, which was taken once the sale is kept: without it a gift card or a discount on the whole sale was lost, and the others left uncounted (29.12.2026)
			if (invoiceData.applied_coupon) cartStore.restoreLineCoupon(invoiceData.applied_coupon);
		}

		// Initialize cart hash for the loaded cart so watchers work correctly
		previousCartHash = computeCartHash();

		// Record the edit source so the next checkout can supersede the
		// original queue row (preserving audit trail instead of deleting it).
		//// Neoffice — on the cart, see correctedSale (stores/posCart.js)
		cartStore.corrects({ queueId: invoice.id, offlineId: invoice.offline_id, letGo, takenBy: sessionUserId() });

		showSuccess(__("Invoice loaded to cart for editing"));
	} catch (error) {
		letGo?.(); //// Neoffice — see above
		log.error("Error editing offline invoice:", error);
	}
}

async function handleDeleteOfflineInvoice(invoiceId) {
	try {
		if (offlineStore.isSyncing) {
			showWarning(__("Cannot delete while syncing — please wait for sync to finish."));
			return;
		}
		//// Neoffice — with the order it paid (deleteAKeptSale, below)
		await deleteAKeptSale(invoiceId);
	} catch (error) {
		log.error("Error deleting offline invoice:", error);
	}
}

//// Neoffice — added function (no upstream equivalent). A sale made without the network is given up: the order it paid waits again to be sent, its guests have not paid (24.12.2026). First the
//// order, then the sale: the other way round, a page closed in between would lose dishes nobody else knows of. One the server refused for good, and whose dishes the kitchen has all, takes its
//// order along: a colleague closed it, or it stands on the site as it was. Sent again, it would be refused under the waiter's eyes.
async function deleteAKeptSale(queueId) {
	const kept = (await offlineWorker.getOfflineInvoices()).find(({ id }) => id === queueId);
	//// Neoffice — a colleague's is not hers to give up, nor is its order: the queue asks the same, once the order is touched (26.12.2026)
	const notHers = !kept || restaurantStore.can?.manage_till_settings ? "" : whyNotHerSale(kept);
	if (notHers) return showError(notHers);
	if (await mayBeBooked(kept)) return;
	const order = ordersToSend.paid.value.find(({ sale }) => sale === kept?.offline_id);
	if (order && !(kept.sync_failed && !toTellTheCook(order).length)) await ordersToSend.isNotPaid(kept.offline_id);
	await offlineStore.deleteOfflineInvoice(queueId);
}

//// Neoffice — added function (no upstream equivalent). A payment the network left in the middle may be booked already (24.12.2026): given up here, it would stay on the site and be paid twice
//// once made again. So may one that left this device and whose answer was lost (`tried`, utils/offline/sync.js). Only the site can say, when it is back.
async function mayBeBooked(sale) {
	if (!sale?.tried && !begunOnline(sale?.offline_id)) return false;
	let booked = null;
	//// Neoffice — the site does not tell this account about it, and says so in its own words: the network is not to blame (26.12.2026)
	let refused = "";
	if (!offlineStore.isOffline)
		booked = await call("pos_next.api.invoices.check_offline_invoice_synced", { offline_id: sale.offline_id }).catch((error) => {
			if (error?.exc_type === "PermissionError") refused = reasonOf(error);
			return null;
		});
	if (booked && !booked.synced) return false;
	showWarning(
		booked
			? __("This sale is already booked: invoice {0}. Correct it from the invoices, with a return.", [booked.sales_invoice])
			: refused || //// Neoffice — see above
				__("This sale may already be booked: it can be changed or deleted once the network is back.")
	);
	// The queue asks the site the same, and takes it off what waits
	if (booked) offlineStore.syncAllPending().catch(() => {});
	return true;
}

//// Neoffice — the orders of the tables first: the kitchen does not know them (24.12.2026). The sales that wait are one tap further.
async function handleSyncClick() {
	if (ordersToSend.list.value.length || ordersToSend.paid.value.some((order) => toTellTheCook(order).length)) {
		showOrdersToSend.value = true;
		return;
	}
	await showTheSalesThatWait();
}

async function showTheSalesThatWait() {
	showOrdersToSend.value = false;
	if (offlineStore.hasPendingInvoices) {
		await offlineStore.loadPendingInvoices();
		uiStore.showOfflineInvoicesDialog = true;
		return;
	}

	//// Neoffice — the drawer movements' queue is sent the same way (NeoResto lot 1, task 15).
	if (offlineStore.hasPendingExpenses || offlineStore.hasPendingCashMovements) {
		await handleSyncAll();
		return;
	}

	showSuccess(__("No pending documents to sync"));
}

async function handleSyncAll() {
	if (offlineStore.isOffline) {
		showWarning(__("Cannot sync while offline"));
		return;
	}

	try {
		const result = await offlineStore.syncAllPending({ askedByAPerson: true }); //// Neoffice — see syncPending (stores/posSync.js)

		// Refresh stock after successful sync (when online)
		if (result.success > 0 && itemsSelectorRef.value) {
			await itemsSelectorRef.value.loadItems();
		}

		if (result.failed > 0 && result.errors && result.errors.length > 0) {
			const firstError = result.errors[0];
			const errorContext = parseError(firstError.error);
			const label =
				firstError.customer ||
				firstError.offlineId ||
				firstError.expenseId ||
				firstError.invoiceId ||
				__("document");

			//// Neoffice — an expense of a colleague is not another cashier's to delete: what it says and offers is in utils/syncFailure.js (26.12.2026)
			const failure = syncFailure(firstError, label, errorContext.message);
			uiStore.showError(
				errorContext.title,
				failure.message, //// Neoffice — see above
				errorContext.technicalDetails ||
					__("Queue ID: {0}", [firstError.invoiceId || firstError.expenseId || ""]),
				"sync",
				failure.data //// Neoffice — see above
			);
		} else if (result.failed > 0) {
			showWarning(__("{0} document(s) failed to sync", [result.failed]));
		}
	} catch (error) {
		log.error("Sync error:", error);
		const errorContext = parseError(error);
		uiStore.showError(
			errorContext.title,
			errorContext.message,
			errorContext.technicalDetails,
			"sync"
		);
	}
}

// Resizable layout helpers
function updateLayoutBounds() {
	if (!containerRef.value) return;
	const containerWidth = containerRef.value.offsetWidth;
	uiStore.updateLayoutBounds(containerWidth);
}

function startResize(event) {
	if (!containerRef.value || !dividerRef.value) {
		return;
	}
	if (event.isPrimary === false) {
		return;
	}
	if (event.button !== undefined && event.button !== 0 && event.pointerType !== "touch") {
		return;
	}

	updateLayoutBounds();

	resizeState = {
		pointerId: event.pointerId,
		startX: event.clientX,
		startWidth: uiStore.leftPanelWidth,
		containerWidth: containerRef.value?.offsetWidth ?? 1120,
	};

	uiStore.setResizing(true);

	bodyStyleSnapshot = {
		cursor: document.body.style.cursor,
		userSelect: document.body.style.userSelect,
	};

	// Add document-level event listeners for dragging
	document.addEventListener("pointermove", handleResize);
	document.addEventListener("pointerup", stopResize);
	document.addEventListener("pointercancel", stopResize);

	dividerRef.value.setPointerCapture?.(event.pointerId);
	document.body.style.cursor = "col-resize";
	document.body.style.userSelect = "none";
	event.preventDefault();
}

function handleResize(event) {
	if (
		!uiStore.isResizing ||
		!resizeState ||
		(event.pointerId ?? resizeState.pointerId) !== resizeState.pointerId
	) {
		return;
	}

	event.preventDefault();

	const containerWidth = containerRef.value?.offsetWidth ?? resizeState.containerWidth;
	resizeState.containerWidth = containerWidth;

	const deltaX = event.clientX - resizeState.startX;
	// In RTL, dragging right should decrease width, so invert deltaX
	const adjustedDelta = isRTL.value ? -deltaX : deltaX;
	const rawWidth = resizeState.startWidth + adjustedDelta;

	uiStore.setLeftPanelWidth(rawWidth, containerWidth);
}

function stopResize(event) {
	if (!uiStore.isResizing || !resizeState) {
		return;
	}

	if (event?.pointerId !== undefined && event.pointerId !== resizeState.pointerId) {
		return;
	}

	if (event?.preventDefault) {
		event.preventDefault();
	}

	// Remove document-level event listeners
	document.removeEventListener("pointermove", handleResize);
	document.removeEventListener("pointerup", stopResize);
	document.removeEventListener("pointercancel", stopResize);

	if (dividerRef.value?.hasPointerCapture?.(resizeState.pointerId)) {
		dividerRef.value.releasePointerCapture(resizeState.pointerId);
	}

	uiStore.setResizing(false);
	resizeState = null;
	restoreBodyStyles();
	updateLayoutBounds();
}

function restoreBodyStyles() {
	if (!bodyStyleSnapshot) {
		return;
	}

	document.body.style.cursor = bodyStyleSnapshot.cursor || "";
	document.body.style.userSelect = bodyStyleSnapshot.userSelect || "";
	bodyStyleSnapshot = null;
}

// Management and Promotion handlers
function handleManagementMenuClick(menuItem) {
	if (menuItem === "promotions") {
		showPromotionManagement.value = true;
	} else if (menuItem === "product-management") {
		showProductManagement.value = true;
	} else if (menuItem === "settings") {
		showPOSSettings.value = true;
	} else if (menuItem === "invoices") {
		// Load invoice history data before showing
		loadInvoiceHistoryData();
		// Load drafts data
		draftsStore.loadDrafts();
		showInvoiceManagement.value = true;
	} else if (menuItem === "products") {
		// Open Stock Lookup dialog in search mode
		showStockLookup.value = true;
		//// Neoffice — the sidebar entries that only exist in our fork: carte, product options,
		//// preparation workflows, cash in/out, tips and reservations (f2392119 2026-03-22;
		//// f23daabe + d59036f1 2026-03-23/27; 6c598630 2026-03-28; c4460c61 + d08c57e7
		//// 2026-03-23/29; ebc3ecc5 2026-03-29).
	} else if (menuItem === "cards") {
		//// Neoffice — from the rail: no card asked for (see openCardEditor).
		openCardEditor("");
	} else if (menuItem === "menus") {
		showMenuEditor.value = true;
	} else if (menuItem === "options") {
		showProductOptionsEditor.value = true;
	} else if (menuItem === "workflows") {
		showWorkflowEditor.value = true;
	} else if (menuItem === "cash-entry") {
		showCashInOut.value = true;
	} else if (menuItem === "tips") {
		showTipsPanel.value = true;
	} else if (menuItem === "reservations") {
		showReservationDialog.value = true;
		//// Neoffice — the day's appointments of a salon: the rail's button swaps the middle column and back (NeoSalon, lot G4).
	} else if (menuItem === "appointments") {
		showAppointments.value = !showAppointments.value;
		if (showAppointments.value) handleTabSwitch("items");
		else appointmentsStore.select(null);
	}
}

// Load invoice history data
async function loadInvoiceHistoryData() {
	log.info("Loading invoice history data for profile:", shiftStore.profileName);

	// Also reload drafts
	await draftsStore.loadDrafts();

	// Check if offline - use cached data
	if (offlineStore.isOffline) {
		log.info("Offline mode - loading invoice history from cache");
		try {
			const cachedInvoices = await getCachedInvoiceHistory(shiftStore.profileName, {
				limit: 100,
			});
			invoiceHistoryData.value = cachedInvoices || [];
			log.info("Loaded", invoiceHistoryData.value.length, "invoices from offline cache");
		} catch (error) {
			log.error("Error loading cached invoice history:", error);
			invoiceHistoryData.value = [];
		}
		return;
	}

	try {
		// Use custom API from pos_next.api.invoices
		const result = await call("pos_next.api.invoices.get_invoices", {
			pos_profile: shiftStore.profileName,
			limit: 100,
		});

		invoiceHistoryData.value = result || [];
		log.info("Loaded invoice history:", invoiceHistoryData.value.length, "invoices");

		// Cache invoices for offline use
		if (result && result.length > 0) {
			cacheInvoiceHistory(result, shiftStore.profileName);
		}
	} catch (error) {
		log.error("Error loading invoice history:", error);

		// Fallback to cached data on error
		try {
			const cachedInvoices = await getCachedInvoiceHistory(shiftStore.profileName, {
				limit: 100,
			});
			if (cachedInvoices && cachedInvoices.length > 0) {
				invoiceHistoryData.value = cachedInvoices;
				log.info("Loaded", cachedInvoices.length, "invoices from cache (fallback)");
				return;
			}
		} catch (cacheError) {
			log.error("Error loading fallback cache:", cacheError);
		}

		invoiceHistoryData.value = [];
	}
}

// Handle invoice actions from InvoiceManagement
function handleViewInvoice(invoice) {
	selectedInvoiceForView.value = invoice.name || invoice;
	showInvoiceDetail.value = true;
}

//// Neoffice — « Install the app » of the user's menu (kitchen test, 01.11): the browser's window when it sent its invitation, else ours, with the way to do it by hand
const { canInstall: canInstallTheApp, install: askToInstall } = useInstallEntry();
async function installTheApp() {
	const answer = await askToInstall();
	//// Neoffice — the window with the gestures or the words of the menu, where a passing message was
	if (answer?.manual) openInstallOffer();
}

//// Neoffice — an order, a table or a payment is under way here: what can wait does (the offer to install the till, utils/atWork.js, 28.12.2026)
useWork(() => uiStore.isLoading || isUnderWay.value);

//// Neoffice — once a sale is paid a restaurant's phone goes back to the tables: it stayed on the empty cart tab, and the waiter was stuck on the right-hand
//// screen of the till (kitchen test, 01.11). The items tab shows the floor plan while no table is open (utils/afterPayment).
//// Neoffice — a table of direct service (a bar, a counter): once the ticket is paid the till comes back to the same table with an empty ticket, to type the next one; on a phone it shows
//// the menu of that table instead of the list of tables (the product owner, 08.11.2026). Whether it did.
async function backToTheDirectTable(table) {
	//// Neoffice — a till set to open on a table of direct service (« Default table » of its settings) comes back to THAT table, whichever table the ticket was paid at: the bar's till
	//// is set so, a waiter's pad is not (the product owner, 08.11.2026).
	const opened = await reopenDirectTable(
		table,
		restaurantStore.tables,
		openTable,
		posSettingsStore.defaultRestaurantTable,
	);
	if (opened) backToTheTablesOnAPhone();
	return opened;
}

//// Neoffice — a till set to open on a table of direct service lands on it once the floor is known, instead of on the floor plan: the next ticket is typed at once. Once, when the
//// page opens: the waiter who goes back to the floor on purpose stays there. A cart already in progress is never replaced.
let openedTheDefaultTable = false;
watch(
	() => restaurantStore.tables,
	async (tables) => {
		if (openedTheDefaultTable || !restaurantStore.isEnabled || !tables?.length) return;
		const table = defaultTableOf(tables, posSettingsStore.defaultRestaurantTable);
		if (!table) return;
		openedTheDefaultTable = true;
		if (cartStore.restaurantTable || cartStore.invoiceItems.length) return;
		if (await openTable(table)) backToTheTablesOnAPhone();
	},
	{ immediate: true },
);

function backToTheTablesOnAPhone() {
	const tab = tabAfterPayment({
		restaurant: restaurantStore.isEnabled,
		desktop: uiStore.isDesktop,
	});
	if (tab) uiStore.setMobileTab(tab);
}

//// Neoffice — Print in the receipt window of a restaurant closes the window a few seconds later (kitchen test, 01.11): the waiter printed, nothing more to do there.
//// A retail till keeps it open so that the same receipt can also be e-mailed.
let successCloseTimer = null;
async function printFromTheSuccessDialog() {
	await handlePrintInvoice({ name: uiStore.lastInvoiceName });
	const wait = closeAfterPrintMs({ restaurant: restaurantStore.isEnabled });
	if (!wait) return;
	clearTimeout(successCloseTimer);
	successCloseTimer = setTimeout(() => {
		uiStore.showSuccessDialog = false;
	}, wait);
}
watch(
	() => uiStore.showSuccessDialog,
	(open) => {
		// A new receipt window must not be closed by the timer of the one before
		if (open) clearTimeout(successCloseTimer);
	}
);

// Centralized print handler - uses printInvoice.js utilities
/**
 * @param {object} invoiceData
 * @param {{printFormat?: string|null, letterhead?: string|null}|null} [profilePrint]
 *   The print settings of the POS Profile that made this sale, when known: the receipt then opens
 *   without loading the invoice or the profile first.
 */
async function handlePrintInvoice(invoiceData, profilePrint = null) {
	try {
		invoiceData = await hydrateLocalOnlyInvoice(invoiceData || {});
		const offlineSnapshot = uiStore.lastOfflinePrintDoc;
		if (
			invoiceData?.name &&
			offlineSnapshot?.name === invoiceData.name &&
			offlineSnapshot.items?.length > 0
		) {
			invoiceData = offlineSnapshot;
		}

		//// Neoffice — a till with a CloudPRNT printer prints a booked invoice's receipt there, through the
		//// server (never the drawer again: a sale opens it once). A sale still offline (pos_offline_…)
		//// and a failure fall back to QZ Tray or the browser below (maintenance#1935).
		const invoiceName = String(invoiceData?.name || "");
		if (
			cloudPrntStore.receiptPrinter &&
			invoiceName &&
			//// Neoffice — every name the device gives a sale the server does not know yet, not only « pos_offline_… » (24.12.2026)
			!isLocalOnlyInvoiceName(invoiceName)
		) {
			try {
				const answer = await cloudPrntStore.printReceipt(invoiceName);
				showSuccess(
					answer?.message ||
						__("Receipt sent to {0}", [cloudPrntStore.receiptPrinter.label])
				);
				return;
			} catch (error) {
				log.warn("CloudPRNT receipt failed, printing here instead:", error);
			}
		}

		// Silent print path — send directly to thermal printer via QZ Tray
		if (posSettingsStore.silentPrint) {
			const result = await printWithSilentFallback(invoiceData);
			if (result.method === "browser") {
				log.info("Used browser print fallback");
			}
			return;
		}

		// Standard browser print path
		if (invoiceData.items && Array.isArray(invoiceData.items)) {
			await printInvoice(invoiceData);
		} else {
			// If it's just an invoice object with name, fetch and print
			// printInvoiceByName will automatically fetch the print format from the invoice's POS Profile
			await printInvoiceByName(
				invoiceData.name,
				profilePrint?.printFormat || null,
				profilePrint?.letterhead || null
			);
		}
	} catch (error) {
		log.error("Error printing invoice:", error);
		window.frappe?.msgprint({
			title: "Error",
			message: "Failed to print invoice",
			indicator: "red",
		});
	}
}

//// Neoffice — the provisional ticket: a restaurant hands the table a priced summary
//// before cashing in, printed with "THIS IS NOT A RECEIPT". Upstream prints only the
//// final invoice (71050faf, 2026-03-25 "add provisional ticket print button in
//// restaurant table view"); total is the CHF-rounded one (4fdb5df4, 2026-04-04).
//// Neoffice — it prints where the till's receipts print: a till with a CloudPRNT printer has the server
//// print the order as shown, without saving it; the browser only without a printer or when the server
//// cannot be reached (utils/provisionalTicket.js, NeoResto lot 1 task 28a; it always opened the browser).
function handlePrintProvisionalTicket() {
	//// Neoffice — the ticket shows the quantity typed in a field still focused, see commitTypedQuantity (fix round 3).
	commitTypedQuantity();
	return printProvisionalTicketFromTill({
		cartStore,
		cloudPrntStore,
		shiftStore,
		printInBrowser: printProvisionalTicket,
	});
}

//// Neoffice — the kitchen ticket of the table's order, printed again from the till (NeoResto lot 1, Daniel, 02.11.2026: a kitchen with tickets
//// only « peut imprimer un ticket s'il en a besoin »): the button is drawn where a station that has lines at the kitchen has a printer, and the server
//// prints a COPY on the printer of each such station (utils/tillKitchenTicket.js).
const kitchenPrinterStations = ref([]);
async function refreshKitchenPrinterStations() {
	if (!restaurantStore.isEnabled) return;
	kitchenPrinterStations.value = await stationsWithAPrinter(restaurantStore.tillRestaurant);
}
const kitchenTicket = computed(() =>
	kitchenTicketButton({
		invoice: cartStore.currentDraftId || "",
		items: cartStore.invoiceItems,
		printerStations: kitchenPrinterStations.value,
	}),
);
// A printer is plugged in or out while the till is open: asked again whenever a table is opened
watch(() => cartStore.restaurantTable?.name, refreshKitchenPrinterStations, { immediate: true });
function handlePrintKitchenTicket() {
	commitTypedQuantity();
	return printKitchenTicketFromTill(cartStore.currentDraftId);
}

// Note: handleLoadDraft already exists above, will delegate to it
function handleLoadDraftFromManagement(draft) {
	handleLoadDraft(draft);
	showInvoiceManagement.value = false;
}

function handleDeleteDraft(draftId) {
	draftsStore.deleteDraft(draftId, { returnSerials: draftId !== cartStore.currentDraftId });
}

async function handleWarehouseChanged(newWarehouse) {
	log.info("Warehouse changed to:", newWarehouse);

	try {
		// Update the shift store with new warehouse
		if (shiftStore.currentProfile) {
			shiftStore.currentProfile.warehouse = newWarehouse;
		}

		// Clear item search cache to force reload from new warehouse
		itemStore.invalidateCache();

		// Reload items with new warehouse stock quantities
		if (itemsSelectorRef.value) {
			await itemsSelectorRef.value.loadItems();
		}

		showSuccess(__("Switched to {0}. Stock quantities refreshed.", [newWarehouse]));
	} catch (error) {
		log.error("Error handling warehouse change:", error);
		showWarning(__("Warehouse updated but failed to reload stock. Please refresh manually."));
	}
}

function handlePromotionSaved(data) {
	showSuccess(data.message || __("Promotion saved successfully"));
}

// Optimized tab switching for mobile with RAF for smooth transitions
function handleTabSwitch(tab) {
	// Use requestAnimationFrame to ensure smooth transitions
	requestAnimationFrame(() => {
		uiStore.setMobileTab(tab);
	});
}
</script>

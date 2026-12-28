<!--
  BVISIBLE-FORK divergence markers vs upstream BrainWise-DEV/POSNext.
  Each line corresponds to a logical block of fork-specific change in this file.
  Grep the sha7 to find the originating commit via `git log`.
  //// Neoffice — upstream closes a retail till: count each Mode of Payment, submit, done.
  //// Ours also settles a Swiss cash drawer, so this dialog gained the shift's cash in/out
  //// movements and a withdrawal amount that books a Journal Entry from the configured
  //// template, leaving the rest as the next shift's float (6c598630 + 5783eb27,
  //// 2026-03-28). It was then rebuilt for a 10-inch tablet: compact metric cards, capped
  //// scrolling ticket list, one row per payment method, a blind-count entry mode, a live
  //// per-keystroke variance snapped to the cent, and __() around the labels upstream left
  //// hardcoded in English (7d2771d4, ede9beb4, 4ce4bed2, 82ccf62b, 2026-07-09).
  //// cash in/out from POS using Journal Entry Templates — 6c59863 + 34ee11a (+1 more)
  //// cash withdrawal at shift closing with suggested opening balance — 5783eb2
  //// remove BrainWise branding, add restaurant mode, and code formatting — 458d81a + 5783eb2
-->
<template>
	<!-- //// Neoffice — the closing of every session is a MODE of this window (20.12.2026): the title changes, the body and the buttons are those of the main till; « ← Back » returns to one's own closing, as it was. It was a second pop-up over this one. -->
	<!-- //// Neoffice — the closing is the till's wide drawer (NeoDrawer, 20.12.2026), after the large drawer of the desk's window model: it was a centered pop-up (size 4xl) whose footer left the screen on a busy shift. Step A is the count, step B lists the tickets of the session(s) in the same drawer (they opened a second window over this one); the card at the right says what will be closed and holds the foot: the ink action first, the way out under it. -->
	<NeoDrawer
		v-model="open"
		:title="step === 'check' ? __('Check before closing') : allShiftsMode ? __('Close all sessions') : __('Close POS Shift')"
		:eyebrow="closingEyebrow"
		:steps="closingSteps"
		:step="step"
		:can-go-back="step !== 'count'"
		@back="step = 'count'"
	>
		<!-- //// Neoffice — the tickets step: the search and the filters stay in place above the list (20.12.2026). -->
		<template v-if="step === 'tickets'" #tools>
			<ShiftTicketsTools :model="ticketsModel" />
		</template>
		<ShiftTicketsList v-if="step === 'tickets'" :model="ticketsModel" />
		<!-- //// Neoffice — what is closed and what is taken out, before anything is closed (26.12.2026, ClosingCheck.vue). -->
		<ClosingCheck v-else-if="step === 'check'" v-bind="checkFigures" />
		<template v-else>
			<!-- //// Neoffice — the closing of every session, shown in this window when its mode is on (20.12.2026): it replaces the stacked pop-up that opened over this one. -->
			<AllShiftsClosingBody
				v-if="allShiftsMode"
				:model="allShifts"
				:pos-profile="closingData?.pos_profile || ''"
				:own-shift="openingShift"
			/>
			<!-- //// Neoffice — upstream sizes this dialog for a desktop till. Our clients close the -->
			<!-- //// shift on a 10-inch tablet, so the whole dialog was made mobile-first: every gap -->
			<!-- //// and padding shrinks behind md: breakpoints, so the summary, the ticket list and -->
			<!-- //// the reconciliation fit on one screen (7d2771d4 + ede9beb4, 2026-07-09 "compact -->
			<!-- //// shift-closing dialog" / "live amount input, collapsed invoices"). -->
			<!-- //// Neoffice — hidden, not removed, in the all-sessions mode (20.12.2026): what the person typed stays where it is. -->
			<div v-show="!allShiftsMode" class="flex flex-col gap-2 md:gap-4">
				<!-- //// Neoffice — the other sessions open on the till, named at the top of the closing (18.12.2026): the closing of every session was a button of the footer, found only after the counting. Its button turns this window into the all-sessions mode (20.12.2026). -->
				<OtherOpenSessionsNotice
					v-if="closingData && !showSuccessReport"
					:pos-profile="closingData.pos_profile || ''"
					:opening-shift="openingShift"
					:can-close-all="canCloseAll"
					@close-all="startAllShifts"
					@found="askAboutTheOthers"
				/>
				<div v-if="closingDataResource.loading" class="text-center py-8 md:py-12">
					<div
						class="inline-block animate-spin rounded-full h-12 w-12 md:h-16 md:w-16 border-b-4 border-blue-600"
					></div>
					<p class="mt-3 md:mt-4 text-base md:text-lg font-medium text-gray-600">
						{{ __("Loading shift data...") }}
					</p>
					<p class="text-xs md:text-sm text-gray-500">
						{{ __("Calculating totals and reconciliation...") }}
					</p>
				</div>

				<!-- //// Neoffice — same compaction: gap-3 md:gap-6 becomes gap-2 md:gap-4 (7d2771d4). -->
				<div v-else-if="closingData" class="flex flex-col gap-2 md:gap-4">
					<!-- Idle Warning -->
					<div
						v-if="showIdleWarning"
						class="rounded-lg bg-amber-50 border border-amber-300 p-3 flex items-center gap-2"
					>
						<FeatherIcon
							name="alert-triangle"
							class="w-5 h-5 text-amber-600 flex-shrink-0"
						/>
						<p class="text-xs md:text-sm text-amber-800 font-medium">
							{{
								__(
									"This dialog has been open for over a minute. Please close the shift or close this dialog to resume the shift timer."
								)
							}}
						</p>
					</div>

					<!-- //// Neoffice — the session's cash drawer openings (all, without a sale, not opened), so -->
					<!-- //// that an opening without a sale is seen at the closing; nothing without any (maintenance#1935). -->
					<CashDrawerSummary :opening-shift="openingShift" />

					<!-- //// Neoffice — the compact closing (20.12.2026): the orders still open first, then the recap table of the session (the same table as the main till's, with the opening float), then the count at the left and the session details, folded, at the right. -->
					<!-- //// Neoffice — « Still open » (NeoResto lot 1, 08.11.2026): the orders still open on tables and the tickets held on this -->
					<!-- //// device, which this closing does not count or which signing out erases. Informs, blocks nothing. The cash hint is -->
					<!-- //// given only where the difference is shown (not in the blind count). -->
					<ClosingStillOpen
						v-if="!showSuccessReport"
						:active="open"
						:cash-is-over="shouldShowSummary && countGaps.some((gap) => gap.difference > 0)"
						@settled="loadClosingData"
					/>

					<ClosingRecapTable v-if="compactView" :table="shiftTable" :show-total="false" />

					<!-- //// Neoffice — two columns when the width allows (20.12.2026): what happened at the left (the summary, the sales, the open orders), what is done at the right (the count, the taxes, the cash withdrawal). One column on a phone and on a narrow drawer: the grid wraps by itself under 2 × 26 rem, the left column first as before. A column with nothing in it is not drawn (a till that counts blind has no summary). -->
					<div
						class="grid grid-cols-[repeat(auto-fit,minmax(min(26rem,100%),1fr))] items-start gap-2 md:gap-4"
						data-closing-columns
					>
					<!-- //// Neoffice — written before the count and shown after it: the browser held this column still when the question of the gap came in, and the note one was about to touch slid away (24.12.2026). -->
					<div class="order-2 flex min-w-0 flex-col gap-2 [overflow-anchor:none] md:gap-4" data-closing-facts>
					<!-- //// Neoffice — the sales, the taxes and the cash in and out are always shown (20.12.2026): they sat behind a chevron for one day, and the person closing did not find them there. They fill the column at the side of the count, which had nothing else in it. -->
					<div
						class="flex min-w-0 flex-col gap-2 md:gap-4 [&:not(:has(>*))]:hidden"
						data-closing-details
					>
					<!-- Shift Summary Header (hidden in entry mode when hideExpectedAmount is enabled) -->
					<!-- //// Neoffice — summary header tightened (p-3 md:p-6 to md:p-4, mb-3 md:mb-6 to mb-2 -->
					<!-- //// md:mb-3), same tablet compaction (7d2771d4, 2026-07-09). -->
					<div
						v-if="shouldShowSummary"
						class="bg-white border border-gray-200 rounded-lg p-3 md:p-4 shadow-sm"
					>
						<!-- //// Neoffice — feat(pos): compact closing dialog, live amount input, collapsed invoices (ede9beb4, 2026-07-09). -->
						<div
							class="flex flex-col sm:flex-row justify-start items-start gap-3 mb-2 md:mb-3"
						>
							<div class="flex-1">
								<h3
									class="text-start text-sm md:text-base font-medium text-gray-900"
								>
									{{ closingData.pos_profile }}
								</h3>
								<p class="text-start text-xs md:text-sm text-gray-500 mt-1">
									{{ formatDateTime(closingData.period_start_date) }}
								</p>
							</div>
							<div class="text-start sm:text-end">
								<div class="text-start text-xs text-gray-500 uppercase">
									{{ __("Duration") }}
								</div>
								<div class="text-base md:text-lg font-semibold text-gray-900">
									{{ shiftDuration }}
								</div>
							</div>
						</div>

						<!-- Key Metrics Grid -->
						<div class="grid grid-cols-2 md:grid-cols-4 gap-2 md:gap-4">
							<!-- Gross Sales (before returns) -->
							<!-- //// Neoffice — the four metric cards were shrunk (padding md:p-4 to md:p-3, figure -->
							<!-- //// text-lg md:text-2xl to text-base md:text-xl) so they stay on one row and do not -->
							<!-- //// push the reconciliation below the fold (7d2771d4, 2026-07-09). -->
							<div
								class="text-start bg-blue-50 border border-blue-200 rounded-lg p-2.5 md:p-3"
							>
								<div class="text-blue-600 text-xs uppercase font-medium mb-1">
									{{ __("Gross Sales") }}
								</div>
								<!-- //// Neoffice — the Gross Sales figure: text-lg md:text-2xl down to text-base md:text-xl -->
								<!-- //// plus truncate, per the card compaction noted above (7d2771d4, 2026-07-09). -->
								<div
									class="text-base md:text-xl font-bold text-blue-900 mb-0.5 md:mb-1 truncate"
								>
									{{ formatCurrency(grossSales) }}
								</div>
								<!-- //// Neoffice — one sale is said in the singular (maintenance#1354) -->
								<div class="text-blue-600 text-xs" data-sales-count>
									{{ invoicesSaid(closingData.sales_count || salesInvoiceCount) }}
								</div>
							</div>

							<!-- Returns -->
							<!-- //// Neoffice — same card compaction as Gross Sales above (7d2771d4). -->
							<div
								v-if="hasReturns"
								class="text-start bg-red-50 border border-red-200 rounded-lg p-2.5 md:p-3"
							>
								<div class="text-red-600 text-xs uppercase font-medium mb-1">
									{{ __("Returns") }}
								</div>
								<!-- //// Neoffice — feat(pos): compact closing dialog, live amount input, collapsed invoices (ede9beb4, 2026-07-09). -->
								<div
									class="text-base md:text-xl font-bold text-red-700 mb-0.5 md:mb-1 truncate"
								>
									-{{ formatCurrency(closingData.returns_total) }}
								</div>
								<div class="text-red-600 text-xs">
									{{ __("{0} returns", [closingData.returns_count]) }}
								</div>
							</div>

							<!-- POS Expenses -->
							<div
								v-if="hasExpenses"
								class="text-start bg-amber-50 border border-amber-200 rounded-lg p-3 md:p-4"
							>
								<div class="text-amber-700 text-xs uppercase font-medium mb-1">
									{{ __("POS Expenses") }}
								</div>
								<div
									class="text-lg md:text-2xl font-bold text-amber-900 mb-0.5 md:mb-1 truncate"
								>
									-{{ formatCurrency(closingData.expenses_total) }}
								</div>
								<div class="text-amber-700 text-xs">
									{{ __("{0} expenses", [closingData.expenses_count]) }}
								</div>
							</div>

							<!-- Net Sales (after returns) -->
							<!-- //// Neoffice — same card compaction as Gross Sales above (7d2771d4). -->
							<div
								class="text-start bg-green-50 border border-green-200 rounded-lg p-2.5 md:p-3"
							>
								<div class="text-green-600 text-xs uppercase font-medium mb-1">
									{{ __("Net Sales") }}
								</div>
								<!-- //// Neoffice — feat(pos): compact closing dialog, live amount input, collapsed invoices (ede9beb4, 2026-07-09). -->
								<div
									class="text-base md:text-xl font-bold text-green-900 mb-0.5 md:mb-1 truncate"
								>
									{{ formatCurrency(closingData.grand_total) }}
								</div>
								<div class="text-green-600 text-xs">{{ __("After returns") }}</div>
							</div>

							<!-- Collected (money actually taken this shift) -->
							<div
								class="text-start bg-emerald-50 border border-emerald-200 rounded-lg p-3 md:p-4"
							>
								<div class="text-emerald-600 text-xs uppercase font-medium mb-1">
									{{ __("Collected") }}
								</div>
								<div
									class="text-lg md:text-2xl font-bold text-emerald-900 mb-0.5 md:mb-1 truncate"
								>
									{{ formatCurrency(collectedAmount) }}
								</div>
								<div class="text-emerald-600 text-xs">
									{{ __("Money taken") }}
								</div>
							</div>

							<!-- On Account (invoiced but not collected) -->
							<div
								v-if="outstandingTotal > 0"
								class="text-start bg-amber-50 border border-amber-200 rounded-lg p-3 md:p-4"
							>
								<div class="text-amber-600 text-xs uppercase font-medium mb-1">
									{{ __("On Account") }}
								</div>
								<div
									class="text-lg md:text-2xl font-bold text-amber-900 mb-0.5 md:mb-1 truncate"
								>
									{{ formatCurrency(outstandingTotal) }}
								</div>
								<div class="text-amber-600 text-xs">
									{{ __("Not collected") }}
								</div>
							</div>

							<!-- Net Cash Impact -->
							<div
								v-if="hasExpenses"
								class="text-start bg-purple-50 border border-purple-200 rounded-lg p-3 md:p-4"
							>
								<div class="text-purple-700 text-xs uppercase font-medium mb-1">
									{{ __("Net Cash Impact") }}
								</div>
								<div
									class="text-lg md:text-2xl font-bold text-purple-900 mb-0.5 md:mb-1 truncate"
								>
									{{ formatCurrency(netCashImpact) }}
								</div>
								<div class="text-purple-700 text-xs">
									{{ __("Sales - Returns - Expenses") }}
								</div>
							</div>

							<!-- Tax Collected -->
							<!-- //// Neoffice — same card compaction as Gross Sales above (7d2771d4). -->
							<div
								class="text-start bg-gray-50 border border-gray-200 rounded-lg p-2.5 md:p-3"
							>
								<div class="text-gray-600 text-xs uppercase font-medium mb-1">
									{{ __("Tax Collected") }}
								</div>
								<!-- //// Neoffice — feat(pos): compact closing dialog, live amount input, collapsed invoices (ede9beb4, 2026-07-09). -->
								<div
									class="text-base md:text-xl font-bold text-gray-900 mb-0.5 md:mb-1 truncate"
								>
									{{ formatCurrency(totalTax) }}
								</div>
								<div class="text-gray-600 text-xs">{{ __("Net tax") }}</div>
							</div>
						</div>
						<!-- //// Neoffice — « Offert » (NeoResto lot 1, task 24): the units offered during the shift and their value at -->
						<!-- //// list price, one line, « Offerts : n articles, valeur CHF x » (closing data: offered_count, offered_value). -->
						<p
							v-if="offeredLine"
							data-test="closing-offered"
							class="mt-2 md:mt-3 text-start text-sm font-medium text-[#A15A2E]"
						>
							{{ offeredLine }}
						</p>
						<!-- //// Neoffice — the average ticket (takings without the tips, over the sales) and the tips the shift holds in its total, -->
						<!-- //// to hand out (closing data: average_ticket, tickets, tips_total; pos_next.closing_figures, 13.12.2026). -->
						<p
							v-for="line in figuresLines"
							:key="line"
							data-test="closing-figures"
							class="mt-1 md:mt-2 text-start text-sm font-medium text-gray-700"
						>
							{{ line }}
						</p>
					</div>

					<!-- No Sales Warning (hidden in entry mode when hideExpectedAmount is enabled) -->
					<!-- //// Neoffice — `external_payments`: money taken on an order or an invoice made elsewhere is in the drawer, so the closing -->
					<!-- //// amounts do not match the opening ones; upstream asked for them whenever there was no ticket (24.12.2026). -->
					<div
						v-if="shouldShowSummary && invoiceCount === 0 && !closingData.external_payments?.length"
						class="bg-yellow-50 border border-yellow-200 rounded-lg p-3 md:p-4"
					>
						<div class="flex items-start gap-2 md:gap-3">
							<div class="flex-shrink-0">
								<svg
									class="h-4 w-4 md:h-5 md:w-5 text-yellow-600"
									fill="currentColor"
									viewBox="0 0 20 20"
								>
									<path
										fill-rule="evenodd"
										d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
										clip-rule="evenodd"
									/>
								</svg>
							</div>
							<div>
								<h3 class="text-xs md:text-sm font-medium text-yellow-900">
									{{ __("No Sales During This Shift") }}
								</h3>
								<p class="text-xs md:text-sm text-yellow-700 mt-1 md:mt-2">
									{{
										__(
											"No invoices were created. Closing amounts should match opening amounts."
										)
									}}
								</p>
							</div>
						</div>
					</div>

					<!-- Invoice Details (Collapsible) (hidden in entry mode when hideExpectedAmount is enabled) -->
					<!-- //// Neoffice — two changes in the toggle below. (1) The aria-label was a JS template -->
					<!-- //// literal, which the PO extractor cannot see, so a French till spoke English to the -->
					<!-- //// screen reader; it is now two plain __() strings. (2) Header padding compacted for -->
					<!-- //// the tablet (7d2771d4, 2026-07-09 "compact shift-closing dialog, auto-fill zero -->
					<!-- //// methods, i18n"). -->
					<div
						v-if="shouldShowSummary && invoiceCount > 0"
						class="bg-white border border-gray-200 rounded-lg overflow-hidden shadow-sm"
					>
						<!-- //// Neoffice — feat(pos): compact shift-closing dialog, auto-fill zero methods, i18n (7d2771d4, 2026-07-09). -->
						<button
							@click="showInvoiceDetails = !showInvoiceDetails"
							:aria-label="
								showInvoiceDetails
									? __('Hide invoice details')
									: __('Show invoice details')
							"
							:aria-expanded="showInvoiceDetails"
							class="w-full px-3 py-2.5 md:px-5 md:py-3 flex items-center justify-between hover:bg-gray-50 transition-colors"
						>
							<div class="text-start">
								<h3 class="text-sm md:text-lg font-medium text-gray-900">
									{{ __("Invoice Details") }}
								</h3>
								<p class="text-xs md:text-sm text-gray-500">
									{{
										__("{0} transactions • {1}", [
											invoiceCount,
											formatCurrency(closingData.grand_total),
										])
									}}
								</p>
							</div>
							<svg
								:class="[
									'h-4 w-4 md:h-5 md:w-5 text-gray-400 transition-transform',
									showInvoiceDetails ? 'transform rotate-180' : '',
								]"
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

						<div v-show="showInvoiceDetails" class="border-t border-gray-200">
							<!-- //// Neoffice ▼▼▼ — the ticket list below is upstream's markup, re-sized for a 10-inch -->
							<!-- //// till: mobile cards and desktop table each get a capped height with their own -->
							<!-- //// scrollbar (a busy shift used to stretch the dialog until the Close button left the -->
							<!-- //// screen), the table head and the net-total row are sticky, and every cell padding -->
							<!-- //// px-6 py-3/py-4 becomes px-4 py-2.5. Layout only, no data change (7d2771d4, -->
							<!-- //// 2026-07-09 "compact shift-closing dialog, auto-fill zero methods, i18n"). -->
							<!-- Mobile Card View -->
							<!-- //// Neoffice — the mobile ticket list gets its own capped height and scrollbar so a busy -->
							<!-- //// shift cannot stretch the dialog past the Close button (7d2771d4, 2026-07-09). -->
							<div
								class="md:hidden divide-y divide-gray-200 max-h-56 overflow-y-auto"
							>
								<div
									v-for="(invoice, idx) in closingData.pos_transactions"
									:key="idx"
									:class="[
										'p-3',
										invoice.is_return
											? 'bg-red-50 hover:bg-red-100'
											: 'hover:bg-gray-50',
									]"
								>
									<div class="flex justify-between items-start mb-2">
										<div class="flex items-center gap-2">
											<span
												:class="[
													'text-xs font-medium',
													invoice.is_return
														? 'text-red-700'
														: 'text-gray-900',
												]"
											>
												{{
													invoice.pos_invoice ||
													invoice.sales_invoice ||
													__("N/A")
												}}
											</span>
											<span
												v-if="invoice.is_return"
												class="px-1.5 py-0.5 text-xs font-medium bg-red-200 text-red-800 rounded"
											>
												{{ __("Return") }}
											</span>
											<span
												v-else-if="invoice.outstanding_amount > 0"
												class="px-1.5 py-0.5 text-xs font-medium bg-amber-100 text-amber-800 rounded"
											>
												{{
													Number(invoice.collected_amount) > 0
														? __("Partially Paid")
														: __("On Account")
												}}
											</span>
										</div>
										<span
											:class="[
												'text-sm font-semibold',
												invoice.is_return
													? 'text-red-700'
													: 'text-gray-900',
											]"
										>
											{{ formatCurrency(invoice.grand_total) }}
										</span>
									</div>
									<div
										v-if="invoice.outstanding_amount > 0"
										class="text-xs text-amber-700 mb-1"
									>
										{{
											__("Unpaid: {0}", [
												formatCurrency(invoice.outstanding_amount),
											])
										}}
									</div>
									<div
										class="flex justify-between items-center text-xs text-gray-600"
									>
										<span>{{ invoice.customer }}</span>
										<span class="text-gray-500">{{
											formatTime(invoice.posting_time || invoice.creation)
										}}</span>
									</div>
								</div>
								<div class="bg-gray-50 p-3">
									<div class="flex justify-between items-center">
										<span class="text-xs font-semibold text-gray-700">{{
											__("Net Total:")
										}}</span>
										<span class="text-sm font-bold text-gray-900">
											{{ formatCurrency(closingData.grand_total) }}
										</span>
									</div>
								</div>
							</div>

							<!-- Desktop Table View -->
							<!-- //// Neoffice — capped height with its own scrollbar, see the note above (7d2771d4). -->
							<div class="hidden md:block overflow-auto max-h-72">
								<table class="min-w-full divide-y divide-gray-200">
									<!-- //// Neoffice — sticky head so the column titles survive scrolling (7d2771d4). -->
									<thead class="bg-gray-50 sticky top-0 z-10">
										<tr>
											<!-- //// Neoffice — header cells px-6 py-3 become px-4 py-2.5 (7d2771d4). -->
											<th
												class="px-4 py-2.5 text-start text-xs font-medium text-gray-500 uppercase"
											>
												{{ __("Invoice") }}
											</th>
											<!-- //// Neoffice — feat(pos): compact shift-closing dialog, auto-fill zero methods, i18n (7d2771d4, 2026-07-09). -->
											<th
												class="px-4 py-2.5 text-start text-xs font-medium text-gray-500 uppercase"
											>
												{{ __("Type") }}
											</th>
											<!-- //// Neoffice — feat(pos): compact shift-closing dialog, auto-fill zero methods, i18n (7d2771d4, 2026-07-09). -->
											<th
												class="px-4 py-2.5 text-start text-xs font-medium text-gray-500 uppercase"
											>
												{{ __("Customer") }}
											</th>
											<!-- //// Neoffice — feat(pos): compact shift-closing dialog, auto-fill zero methods, i18n (7d2771d4, 2026-07-09). -->
											<th
												class="px-4 py-2.5 text-start text-xs font-medium text-gray-500 uppercase"
											>
												{{ __("Time") }}
											</th>
											<!-- //// Neoffice — feat(pos): compact shift-closing dialog, auto-fill zero methods, i18n (7d2771d4, 2026-07-09). -->
											<th
												class="px-4 py-2.5 text-start text-xs font-medium text-gray-500 uppercase"
											>
												{{ __("Amount") }}
											</th>
										</tr>
									</thead>
									<tbody class="bg-white divide-y divide-gray-200">
										<tr
											v-for="(invoice, idx) in closingData.pos_transactions"
											:key="idx"
											:class="
												invoice.is_return
													? 'bg-red-50 hover:bg-red-100'
													: 'hover:bg-gray-50'
											"
										>
											<!-- //// Neoffice — cell padding px-6 py-4 becomes px-4 py-2.5, tablet compaction (7d2771d4). -->
											<td class="text-start px-4 py-2.5 whitespace-nowrap">
												<span
													:class="[
														'text-sm font-medium',
														invoice.is_return
															? 'text-red-700'
															: 'text-gray-900',
													]"
												>
													{{
														invoice.pos_invoice ||
														invoice.sales_invoice ||
														__("N/A")
													}}
												</span>
											</td>
											<!-- //// Neoffice — cell padding px-6 py-4 becomes px-4 py-2.5, tablet compaction (7d2771d4). -->
											<td class="text-start px-4 py-2.5 whitespace-nowrap">
												<span
													v-if="invoice.is_return"
													class="px-2 py-1 text-xs font-medium bg-red-200 text-red-800 rounded"
												>
													{{ __("Return") }}
												</span>
												<span
													v-else-if="invoice.outstanding_amount > 0"
													class="px-2 py-1 text-xs font-medium bg-amber-100 text-amber-800 rounded"
												>
													{{
														Number(invoice.collected_amount) > 0
															? __("Partially Paid")
															: __("On Account")
													}}
												</span>
												<span
													v-else
													class="px-2 py-1 text-xs font-medium bg-green-100 text-green-800 rounded"
												>
													{{ __("Sale") }}
												</span>
											</td>
											<!-- //// Neoffice — cell padding px-6 py-4 becomes px-4 py-2.5, tablet compaction (7d2771d4). -->
											<td
												class="text-start px-4 py-2.5 whitespace-nowrap text-sm text-gray-600"
											>
												{{ invoice.customer }}
											</td>
											<!-- //// Neoffice — cell padding px-6 py-4 becomes px-4 py-2.5, tablet compaction (7d2771d4). -->
											<td
												class="text-start px-4 py-2.5 whitespace-nowrap text-sm text-gray-500"
											>
												{{ formatTime(invoice.posting_time || invoice.creation) }}
											</td>
											<!-- //// Neoffice — cell padding px-6 py-4 becomes px-4 py-2.5, tablet compaction (7d2771d4). -->
											<td class="text-start px-4 py-2.5 whitespace-nowrap">
												<span
													:class="[
														'text-sm font-semibold',
														invoice.is_return
															? 'text-red-700'
															: 'text-gray-900',
													]"
												>
													{{ formatCurrency(invoice.grand_total) }}
												</span>
												<div
													v-if="invoice.outstanding_amount > 0"
													class="text-xs text-amber-700"
												>
													{{
														__("Unpaid: {0}", [
															formatCurrency(
																invoice.outstanding_amount
															),
														])
													}}
												</div>
											</td>
										</tr>
									</tbody>
									<!-- //// Neoffice — sticky foot so the net total stays visible while scrolling (7d2771d4). -->
									<tfoot class="bg-gray-50 sticky bottom-0 z-10">
										<tr>
											<!-- //// Neoffice — cell padding px-6 py-4 becomes px-4 py-2.5, tablet compaction (7d2771d4). -->
											<td
												colspan="4"
												class="px-4 py-2.5 text-start text-sm font-semibold text-gray-700"
											>
												{{ __("Net Total:") }}
											</td>
											<!-- //// Neoffice — cell padding px-6 py-4 becomes px-4 py-2.5, tablet compaction (7d2771d4). -->
											<td class="px-4 py-2.5 whitespace-nowrap text-start">
												<span class="text-base font-bold text-gray-900">
													{{ formatCurrency(closingData.grand_total) }}
												</span>
											</td>
										</tr>
									</tfoot>
								</table>
							</div>
							<!-- //// ▲▲▲ Neoffice — end of the re-sized ticket list. -->
						</div>
					</div>

					<!-- //// Neoffice ▼▼▼ — sections with no upstream equivalent (the first three; the last two follow below). -->
					<!-- //// · Sales by Payment Method — the cashier needs the split per method before counting -->
					<!-- ////   the drawer; upstream shows only a grand total. -->
					<!-- //// · External Payments — money taken at this till on an invoice created in the back -->
					<!-- ////   office. It never becomes a POS Invoice, so without this it was cash in the drawer -->
					<!-- ////   that the reconciliation could not explain (34ee11a8, 2026-03-25). -->
					<!-- //// · Cash In/Out — float top-ups and pay-outs, posted as Journal Entries from a -->
					<!-- ////   Journal Entry Template (erpnextswiss structure) and listed here because they move -->
					<!-- ////   the expected cash (6c598630, 2026-03-28 "cash in/out from POS using Journal Entry -->
					<!-- ////   Templates"). -->
					<!-- Sales by Payment Method -->
					<div
						v-if="
							shouldShowSummary &&
							closingData.sales_by_payment &&
							closingData.sales_by_payment.length > 0
						"
						class="bg-white border border-gray-200 rounded-lg overflow-hidden shadow-sm"
					>
						<div
							class="px-3 py-2.5 md:px-5 md:py-3 bg-gray-50 border-b border-gray-200"
						>
							<h3 class="text-sm md:text-lg font-medium text-gray-900">
								{{ __("Sales by Payment Method") }}
							</h3>
						</div>
						<div class="p-3 md:p-4">
							<div class="flex flex-col gap-2 md:gap-3">
								<div
									v-for="(sp, idx) in closingData.sales_by_payment"
									:key="idx"
									class="flex items-center justify-between py-2 border-b border-gray-100 last:border-0"
								>
									<div class="flex items-center gap-2 md:gap-3">
										<div
											:class="[
												'rounded-lg p-1.5 md:p-2',
												getPaymentIcon(sp.mode_of_payment).color,
											]"
										>
											<span class="text-base md:text-lg">{{
												getPaymentIcon(sp.mode_of_payment).icon
											}}</span>
										</div>
										<p class="text-sm md:text-base font-medium text-gray-900">
											{{ sp.mode_of_payment }}
										</p>
									</div>
									<p class="text-sm md:text-base font-semibold text-gray-900">
										{{ formatCurrency(sp.amount) }}
									</p>
								</div>
							</div>
							<div class="mt-3 md:mt-4 pt-3 md:pt-4 border-t border-gray-200">
								<div class="flex items-center justify-between">
									<span class="text-xs md:text-sm font-medium text-gray-700">{{
										__("Total Sales")
									}}</span>
									<span class="text-base md:text-lg font-bold text-gray-900">
										{{
											formatCurrency(
												closingData.sales_by_payment.reduce(
													(s, p) => s + p.amount,
													0
												)
											)
										}}
									</span>
								</div>
							</div>
						</div>
					</div>

					<!-- //// Neoffice — the sales a guest paid on his phone (a table from its QR code, a web takeaway order, a phone's cart in the -->
					<!-- //// shop) are in the shift now, and their payments on a line of their own: no money of the drawer nor of the card terminal, -->
					<!-- //// so never in the amounts the cashier counts below (maintenance#2485). -->
					<div
						v-if="closingData.paid_online_count > 0"
						data-test="closing-paid-online"
						class="bg-white border border-gray-200 rounded-lg overflow-hidden shadow-sm"
					>
						<div class="px-3 py-2.5 md:px-5 md:py-3 flex items-center justify-between gap-3">
							<div>
								<h3 class="text-sm md:text-base font-semibold text-gray-900">
									{{ __("Paid online") }}
								</h3>
								<p class="text-xs text-gray-500 mt-0.5">
									{{
										__("{0} sales paid on the phone, not counted in the drawer", [
											closingData.paid_online_count,
										])
									}}
								</p>
							</div>
							<div class="text-base md:text-lg font-bold text-gray-900">
								{{ formatCurrency(closingData.paid_online_total) }}
							</div>
						</div>
					</div>

					<!-- External Payments (invoices paid via POS but created outside) -->
					<div
						v-if="
							closingData.external_payments &&
							closingData.external_payments.length > 0
						"
						class="bg-white border border-blue-200 rounded-lg overflow-hidden shadow-sm"
					>
						<div
							class="px-3 py-2.5 md:px-5 md:py-3 border-b border-blue-100 bg-gradient-to-r from-blue-50 to-indigo-50"
						>
							<div class="flex items-center justify-between">
								<div>
									<h3 class="text-sm md:text-base font-semibold text-blue-800">
										{{ __("External Payments") }}
									</h3>
									<p class="text-xs text-blue-600 mt-0.5">
										{{
											__("{0} payments", [
												closingData.external_payments.length,
											])
										}}
									</p>
								</div>
								<div class="text-lg font-bold text-blue-800">
									{{
										formatCurrency(
											closingData.external_payments.reduce(
												(s, p) => s + p.amount,
												0
											)
										)
									}}
								</div>
							</div>
						</div>
						<div class="overflow-x-auto">
							<table class="min-w-full divide-y divide-gray-200">
								<thead class="bg-gray-50">
									<tr>
										<th
											class="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase"
										>
											{{ __("Invoice") }}
										</th>
										<th
											class="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase"
										>
											{{ __("Customer") }}
										</th>
										<th
											class="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase"
										>
											{{ __("Payment") }}
										</th>
										<th
											class="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase"
										>
											{{ __("Amount") }}
										</th>
									</tr>
								</thead>
								<tbody class="divide-y divide-gray-100">
									<tr
										v-for="(ep, idx) in closingData.external_payments"
										:key="idx"
									>
										<td class="px-4 py-2 text-sm text-gray-800">
											{{ ep.invoice }}
										</td>
										<td class="px-4 py-2 text-sm text-gray-600">
											{{ ep.customer }}
										</td>
										<td class="px-4 py-2 text-sm text-gray-500">
											{{ ep.mode_of_payment }}
										</td>
										<td
											class="px-4 py-2 text-sm font-semibold text-right text-blue-700"
										>
											{{ formatCurrency(ep.amount) }}
										</td>
									</tr>
								</tbody>
							</table>
						</div>
					</div>

					<!-- Cash In/Out Entries -->
					<div
						v-if="closingData.cash_entries && closingData.cash_entries.length > 0"
						class="bg-white border border-orange-200 rounded-lg overflow-hidden shadow-sm"
					>
						<div
							class="px-3 py-2.5 md:px-5 md:py-3 border-b border-orange-100 bg-gradient-to-r from-orange-50 to-amber-50"
						>
							<div class="flex items-center justify-between">
								<div>
									<h3 class="text-sm md:text-base font-semibold text-orange-800">
										{{ __("Cash In/Out") }}
									</h3>
									<p class="text-xs text-orange-600 mt-0.5">
										{{ __("{0} entries", [closingData.cash_entries.length]) }}
									</p>
								</div>
								<div class="flex gap-4 items-center">
									<div
										v-if="closingData.cash_in_total"
										class="text-sm font-semibold text-green-700"
									>
										+{{ formatCurrency(closingData.cash_in_total) }}
									</div>
									<div
										v-if="closingData.cash_out_total"
										class="text-sm font-semibold text-red-700"
									>
										-{{ formatCurrency(closingData.cash_out_total) }}
									</div>
								</div>
							</div>
						</div>
						<div class="overflow-x-auto">
							<table class="min-w-full divide-y divide-gray-200">
								<thead class="bg-gray-50">
									<tr>
										<th
											class="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase"
										>
											{{ __("Template") }}
										</th>
										<th
											class="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase"
										>
											{{ __("Direction") }}
										</th>
										<th
											class="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase"
										>
											{{ __("Note") }}
										</th>
										<th
											class="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase"
										>
											{{ __("Amount") }}
										</th>
									</tr>
								</thead>
								<tbody class="divide-y divide-gray-100">
									<tr v-for="(ce, idx) in closingData.cash_entries" :key="idx">
										<td class="px-4 py-2 text-sm text-gray-800">
											{{ ce.template }}
										</td>
										<td class="px-4 py-2 text-sm">
											<span
												v-if="ce.direction === 'in'"
												class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800"
											>
												{{ __("Cash In") }}
											</span>
											<span
												v-else
												class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-800"
											>
												{{ __("Cash Out") }}
											</span>
										</td>
										<td class="px-4 py-2 text-sm text-gray-500">
											{{ ce.note || "—" }}
										</td>
										<td
											class="px-4 py-2 text-sm font-semibold text-right"
											:class="
												ce.direction === 'out'
													? 'text-red-700'
													: 'text-green-700'
											"
										>
											{{ ce.direction === "out" ? "-" : "+"
											}}{{ formatCurrency(ce.amount) }}
										</td>
									</tr>
								</tbody>
							</table>
						</div>
					</div>

					<!-- //// Neoffice — the drawer movements the server refused on this device (offline queue, task 15): -->
					<!-- //// the money moved but no ledger has them; listed here until discarded with a reason. -->
					<div
						v-if="refusedCashMovements.length && !showSuccessReport"
						class="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 md:px-5 md:py-3"
					>
						<h3 class="text-sm md:text-base font-semibold text-red-800">
							{{ __("Cash movements refused by the server: not in the books") }}
						</h3>
						<p class="text-xs text-red-700 mt-0.5">
							{{ __("Kept on this device for the manager. Discard each one with a reason from Cash In/Out.") }}
						</p>
						<ul class="mt-2 space-y-1">
							<li
								v-for="row in refusedCashMovements"
								:key="row.id"
								class="flex items-center justify-between gap-3 text-sm"
							>
								<span class="min-w-0 truncate text-gray-800">
									{{ row.data.template_title }} · {{ row.error }}
								</span>
								<span
									class="flex-shrink-0 font-semibold"
									:class="row.data.direction === 'out' ? 'text-red-700' : 'text-green-700'"
								>
									{{ row.data.direction === "out" ? "-" : "+" }}{{ formatCurrency(row.data.amount) }}
								</span>
							</li>
						</ul>
					</div>

					<!-- //// Neoffice — the « Still open » notice moved above the columns (20.12.2026), see there. -->
					<!-- //// ▲▲▲ Neoffice — end of the sections added to the closing report. -->
					<!-- POS Expenses Summary -->
					<div
						v-if="hasExpenses"
						class="bg-white border border-gray-200 rounded-lg overflow-hidden shadow-sm"
					>
						<div
							class="px-3 py-3 md:px-6 md:py-4 border-b border-gray-200 bg-amber-50"
						>
							<h3 class="text-sm md:text-lg font-semibold text-gray-900 text-start">
								{{ __("POS Expenses") }}
							</h3>
							<p class="text-xs md:text-sm text-gray-600 text-start">
								{{
									__("{0} expenses totaling {1}", [
										closingData.expenses_count,
										formatCurrency(closingData.expenses_total),
									])
								}}
							</p>
						</div>
						<div class="overflow-x-auto">
							<table class="min-w-full divide-y divide-gray-200">
								<thead class="bg-gray-50">
									<tr>
										<th
											class="px-4 py-3 text-start text-xs font-medium text-gray-500 uppercase"
										>
											{{ __("Journal Entry") }}
										</th>
										<th
											class="px-4 py-3 text-start text-xs font-medium text-gray-500 uppercase"
										>
											{{ __("Expense Account") }}
										</th>
										<th
											class="px-4 py-3 text-start text-xs font-medium text-gray-500 uppercase"
										>
											{{ __("Amount") }}
										</th>
										<th
											class="px-4 py-3 text-start text-xs font-medium text-gray-500 uppercase"
										>
											{{ __("Cashier") }}
										</th>
										<th
											class="px-4 py-3 text-start text-xs font-medium text-gray-500 uppercase"
										>
											{{ __("Remarks") }}
										</th>
									</tr>
								</thead>
								<tbody class="divide-y divide-gray-200">
									<tr
										v-for="(expense, idx) in closingData.pos_expenses"
										:key="expense.journal_entry || idx"
									>
										<td class="px-4 py-3 text-sm text-gray-900 text-start">
											{{ expense.journal_entry || __("N/A") }}
										</td>
										<td class="px-4 py-3 text-sm text-gray-900 text-start">
											{{ expense.expense_account }}
										</td>
										<td
											class="px-4 py-3 text-sm font-semibold text-amber-800 text-start"
										>
											{{ formatCurrency(expense.amount) }}
										</td>
										<td class="px-4 py-3 text-sm text-gray-600 text-start">
											{{ expense.cashier || __("N/A") }}
										</td>
										<td class="px-4 py-3 text-sm text-gray-600 text-start">
											{{ expense.remarks || __("N/A") }}
										</td>
									</tr>
								</tbody>
							</table>
						</div>
					</div>

<!-- //// Neoffice — the tax summary, moved here from below the count (20.12.2026): it belongs to the details of the session. -->
					<!-- Tax Summary (hidden in entry mode when hideExpectedAmount is enabled) -->
					<div
						v-if="
							shouldShowSummary && closingData.taxes && closingData.taxes.length > 0
						"
						class="bg-white border border-gray-200 rounded-lg overflow-hidden shadow-sm"
					>
						<!-- //// Neoffice — tax summary header padding md:px-6 md:py-4 becomes md:px-5 md:py-3 -->
						<!-- //// (7d2771d4, 2026-07-09). -->
						<div
							class="px-3 py-2.5 md:px-5 md:py-3 bg-gray-50 border-b border-gray-200"
						>
							<h3 class="text-sm md:text-lg font-medium text-gray-900">
								{{ __("Tax Summary") }}
							</h3>
						</div>
						<!-- //// Neoffice — tax summary body padding md:p-6 becomes md:p-4, same compaction (7d2771d4). -->
						<div class="p-3 md:p-4">
							<div class="flex flex-col gap-2 md:gap-3">
								<div
									v-for="(tax, idx) in closingData.taxes"
									:key="idx"
									class="flex items-center justify-between py-2 border-b border-gray-100 last:border-0"
								>
									<div>
										<!-- //// Neoffice — the name of the account, not its key with its number and its company (maintenance#1354) -->
										<p
											class="text-xs md:text-sm font-medium text-gray-900"
											data-tax-name
										>
											{{ tax.account_name || tax.account_head }}
										</p>
										<!-- //// Neoffice — rate shown only when the tax row has one. With item tax templates -->
										<!-- //// (Swiss VAT at 8.1 / 2.6 / 3.8 %), the row's own rate is 0 and the dialog read -->
										<!-- //// "0%" under every VAT account. Same rule as the end-of-day print format. -->
										<p v-if="Number(tax.rate)" class="text-xs text-gray-500">
											{{ formatQuantity(tax.rate) }}%
										</p>
									</div>
									<div class="text-end">
										<p
											class="text-sm md:text-base font-semibold text-gray-900"
										>
											{{ formatCurrency(tax.amount) }}
										</p>
									</div>
								</div>
							</div>
							<div class="mt-3 md:mt-4 pt-3 md:pt-4 border-t border-gray-200">
								<div class="flex items-center justify-between">
									<span class="text-xs md:text-sm font-medium text-gray-700">{{
										__("Total Tax Collected")
									}}</span>
									<span class="text-base md:text-lg font-bold text-gray-900">{{
										formatCurrency(totalTax)
									}}</span>
								</div>
							</div>
						</div>
					</div>

					</div>
					</div>
					<div class="order-1 flex min-w-0 flex-col gap-2 md:gap-4" data-closing-count>
					<!-- //// Neoffice — a day closed by mistake and opened again (asked on 23.12.2026, pos_next/reopening.py): this closing replaces the first one. -->
					<p
						v-if="closingData.reopened && !showSuccessReport"
						class="rounded-lg bg-amber-50 px-3 py-2 text-start text-sm text-amber-900"
						data-reopened
					>
						{{
							__("Reopened on {0} by {1} ({2}). This closing replaces the one of {3}.", [
								formatDateTime(closingData.reopened.reopened_on),
								closingData.reopened.by,
								closingData.reopened.why,
								formatDateTime(closingData.reopened.closed_on),
							])
						}}
					</p>
					<!-- Payment Reconciliation -->
					<div
						class="bg-white border border-gray-200 rounded-lg overflow-hidden shadow-sm"
					>
						<!-- //// Neoffice — reconciliation header padding md:px-6 md:py-4 becomes md:px-5 md:py-3, -->
						<!-- //// tablet compaction (7d2771d4, 2026-07-09). -->
						<div
							:class="[
								'px-3 py-2.5 md:px-5 md:py-3 border-b border-gray-200',
								hideExpectedAmount && showSuccessReport
									? 'bg-green-50 border-green-200'
									: 'bg-gray-50',
							]"
						>
							<div
								class="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2"
							>
								<div>
									<div class="text-start flex items-center gap-2">
										<h3 class="text-sm md:text-lg font-semibold text-gray-900">
											{{ __("Payment Reconciliation") }}
										</h3>
										<span
											v-if="hideExpectedAmount && showSuccessReport"
											class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800"
										>
											{{ __("✓ Shift Closed") }}
										</span>
									</div>
									<p class="text-xs md:text-sm text-gray-600">
										{{ reconciliationMessage }}
									</p>
								</div>
								<!-- //// Neoffice — one variance per currency, each with its sign and never their sum (a drawer in euros beside the one in francs, 22.12.2026); upstream wrote one total and no minus. -->
								<!-- //// Neoffice — only once everything is counted: before, what is not typed yet read as missing, in red (22.12.2026). -->
								<!-- //// Neoffice — on a phone, not while counting: this line came with the first coin and moved the tray under the finger; the row and the foot say the gap (24.12.2026). -->
								<div
									v-if="shouldShowSummary && countGaps.length && !(missingAmounts && !showSuccessReport)"
									class="text-start sm:text-end"
									:class="showSuccessReport ? '' : 'hidden sm:block'"
									data-test="closing-variance"
								>
									<div class="text-xs mb-1 text-gray-500 uppercase">
										{{ __("Total Variance") }}
									</div>
									<!-- //// Neoffice — one line per currency, with its sign (see above); over is a variance as short is: red, the colour of the closing button (22.12.2026). -->
									<div
										v-for="gap in countGaps"
										:key="gap.currency"
										class="text-lg md:text-xl font-bold text-red-600"
									>
										<!-- //// Neoffice — the minus too: upstream wrote the amount alone. -->
										{{ sayGap(gap.difference, gap.symbol, formatCurrency) }}
									</div>
								</div>
							</div>
						</div>

						<!-- //// Neoffice ▼▼▼ — the payment reconciliation below is ours, not upstream's. Upstream drew one tall card per method -->
						<!-- //// (icon, name, a three-box grid, a difference alert): five methods pushed the Close button off a tablet. It became one -->
						<!-- //// compact row per method (ede9beb4 + 7d2771d4, 2026-07-09), and since 22.12.2026 that row is CountRow, the same for the -->
						<!-- //// closing of one session and of every session: the field asks for the amount in words (« To enter »), orange until it is -->
						<!-- //// filled, then green or red, and the cash says that the opening float is inside the expected amount. `@count` follows -->
						<!-- //// every keystroke (upstream waited for a blur) and the field selects its content on focus (2afb9f4c + 3cc8535f). -->
						<!-- //// A till that hides the expected amounts counts blind (`blind`): every method is listed and no figure is said. -->
						<div class="p-2 md:p-3">
							<!-- //// Neoffice — a total, or the notes and coins (asked on 23.12.2026): one choice for every drawer, kept by the till; upstream has the total only. -->
							<div v-if="hasPieces && !showSuccessReport" class="mb-2 flex justify-end">
								<CountWaySwitch
									:way="countWay"
									:imposed="imposedWay"
									:disabled="submitResource.loading"
									@choose="chooseCountWay"
								/>
							</div>
							<div class="flex flex-col gap-1.5" data-count-list="session">
								<!-- //// Neoffice — a row that holds cash is counted note by note too, and gives back the pieces (24.12.2026). -->
								<CountRow
									v-for="payment in shownPayments"
									:key="payment.mode_of_payment"
									:payment="payment"
									:is-cash="payment.mode_of_payment === closingData.cash_mode_of_payment"
									:value="countOf(payment) ?? ''"
									:difference="gapOf(payment) || 0"
									:state="paymentState(payment)"
									:tips="closingData.tips_by_mode?.[payment.mode_of_payment] || 0"
									:symbol-place="drawerCurrencies.length > 0"
									:home="closingData.company_currency"
									:blind="isInEntryMode"
									:disabled="showSuccessReport || submitResource.loading"
									:kinds="showSuccessReport ? null : kindsOf(payment)"
									:pieces="payment.counted_pieces"
									@count="(value) => updateClosingAmount(payment, value)"
									@pieces="(pieces) => countPieces(payment, pieces)"
								/>
							</div>
							<!-- //// Neoffice — a method that expects nothing asks for nothing (22.12.2026): it is named on one line, and opened when money was found for it. -->
							<p
								v-if="quietPayments.length"
								data-quiet-modes
								class="mt-2 px-1 text-start text-xs text-gray-500"
							>
								{{ __("Nothing to count for: {0}", [quietNames]) }}
								<!-- //// Neoffice — the height of a finger on a tablet and a phone (28.12.2026) -->
								<button
									v-if="!showSuccessReport"
									type="button"
									class="ms-1 font-medium text-gray-700 underline hover:text-gray-900 max-xl:min-h-[2.5rem]"
									@click="showQuietPayments = true"
								>
									{{ __("Enter an amount anyway") }}
								</button>
							</p>
							<!-- //// Neoffice — the tall cards of upstream, one per method, end here: a method is a CountRow above (22.12.2026). -->
						</div>

						<!-- //// Neoffice — the rate of the session, to read only: a day is counted at the rate it was sold at (asked on 21.12.2026). -->
						<p
							v-for="line in sessionRates"
							:key="line"
							class="text-start px-3 pb-3 md:px-4 text-xs md:text-sm text-gray-600"
							data-test="closing-rate"
						>
							{{ line }}
						</p>

						<!-- //// ▲▲▲ Neoffice — end of the reworked payment reconciliation. -->
						<!-- Reconciliation Summary (hidden in entry mode when hideExpectedAmount is enabled) -->
						<!-- //// Neoffice — summary strip padding md:px-6 md:py-4 becomes md:px-5 md:py-3 (7d2771d4). -->
						<div
							v-if="shouldShowSummary"
							class="text-start bg-gray-50 px-3 py-2.5 md:px-5 md:py-3 border-t border-gray-200"
						>
							<div class="grid grid-cols-3 gap-2 md:gap-4">
								<div>
									<p class="text-xs md:text-sm text-gray-600">
										{{ __("Total Expected") }}
									</p>
									<!-- //// Neoffice — a line per currency: francs and euros are never added (22.12.2026). -->
									<p
										v-for="total in countTotals"
										:key="total.currency"
										class="text-base md:text-xl font-semibold text-gray-900"
										data-test="total-expected"
									>
										{{ sayMoney(total.expected, total.symbol, formatCurrency) }}
									</p>
								</div>
								<div>
									<p class="text-xs md:text-sm text-gray-600">
										{{ __("Total Actual") }}
									</p>
									<!-- //// Neoffice — the same, for what was counted. -->
									<p
										v-for="total in countTotals"
										:key="total.currency"
										class="text-base md:text-xl font-semibold text-gray-900"
										data-test="total-actual"
									>
										{{ sayMoney(total.actual, total.symbol, formatCurrency) }}
									</p>
								</div>
								<div>
									<p class="text-xs md:text-sm text-gray-600">
										{{ __("Net Variance") }}
									</p>
									<!-- //// Neoffice — the same, for the variance, with its sign (upstream wrote no minus), red over as well as short, grey until everything is counted. -->
									<p
										v-for="total in countTotals"
										:key="total.currency"
										:class="[
											'text-base md:text-xl font-bold',
											missingAmounts && !showSuccessReport
												? 'text-gray-400'
												: total.difference === 0
												? 'text-green-600'
												: 'text-red-600',
										]"
										data-test="total-variance"
									>
										<!-- //// Neoffice — one total per currency (22.12.2026). -->
										{{ total.difference === 0 ? "✓ " : ""
										}}{{ sayGap(total.difference, total.symbol, formatCurrency) }}
									</p>
								</div>
							</div>
						</div>
					</div>

					<!-- //// Neoffice — the cash is not what was expected: where the gap comes from, and its account (asked on 23.12.2026, pos_next/cash_gap.py). -->
					<!-- //// Asked before the closing; a till that counts blind learns its gap after it, and says it then. -->
					<!-- //// Neoffice — where the gap comes from; « over » (24.12.2026): too much cash is not an expense nobody wrote down. -->
					<CashGapReason
						v-if="cashGaps.length && !gapSaid"
						:gap="cashGapText"
						:over="cashGaps.every((gap) => gap.difference > 0)"
						:reason="gapReason"
						:note="gapNote"
						:booking="closingData.gap_booking"
						:pos-profile="closingData.pos_profile"
						:disabled="submitResource.loading || savingTheReason"
						@reason="(reason) => (gapReason = reason)"
						@note="(note) => (gapNote = note)"
						@booking="(booking) => (closingData.gap_booking = booking)"
					>
						<template v-if="showSuccessReport" #action>
							<button
								type="button"
								class="min-h-[2.75rem] self-start rounded-lg bg-gray-900 px-4 text-sm font-semibold text-white hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-60"
								:disabled="!gapReason || savingTheReason"
								data-gap-save
								@click="sayTheReason"
							>
								{{ __("Save the reason") }}
							</button>
						</template>
					</CashGapReason>
					<p v-if="gapSaid" class="text-start text-sm font-medium text-green-700" data-gap-said>
						{{ __("✓ The reason of the gap is written on the closing") }}
					</p>
					<!-- //// Neoffice — the tax summary moved into the session details (20.12.2026), see there. -->
					<!-- //// Neoffice — the tips handed out before the Z (22.12.2026), above the withdrawal: they leave the drawer first. A till that -->
					<!-- //// counts blind does not show them: their amounts would tell a part of what the drawer should hold. -->
					<TipsPayoutCard
						v-if="tipsOffered && !showSuccessReport"
						:payout="tipsPaid"
						:asked="tipsAsked"
						:left="
							closingData.closing_withdrawal_template || !cashIsCounted
								? null
								: cashRemainingBalance
						"
						:disabled="submitResource.loading"
						@toggle="toggleTips"
					/>
					<!-- //// Neoffice — and, once closed, what was handed out. -->
					<div
						v-if="showSuccessReport && tipsPaid.total > 0"
						data-tips-paid
						class="flex items-center justify-between rounded-lg border border-gray-200 bg-white p-3 md:p-4"
					>
						<!-- //// Neoffice — ours: our closing window (tips, gap of the cash with its reason, printing asked) -->
						<div>
							<p class="text-sm font-medium text-gray-900">{{ __("Tips handed out") }}</p>
							<p class="mt-1 text-xs text-gray-600">
								{{
									__("Remaining balance for next shift: {0}", [
										formatCurrency(cashRemainingBalance),
									])
								}}
							</p>
						</div>
						<p class="text-lg font-bold tabular-nums text-gray-900 md:text-xl">
							{{ formatCurrency(tipsPaid.total) }}
						</p>
					</div>
					<!-- //// Neoffice ▼▼▼ — cash withdrawal at closing; no upstream equivalent. A Swiss shop -->
					<!-- //// takes the day's takings out of the drawer and leaves a float behind. The cashier -->
					<!-- //// types what they remove and sees what stays; on submit the server posts a Journal -->
					<!-- //// Entry from POS Settings.closing_withdrawal_template (cash to transit account) and -->
					<!-- //// stores the remainder on POS Closing Shift, which the next opening dialog offers as -->
					<!-- //// opening balance. Only rendered when that template is configured (5783eb27, -->
					<!-- //// 2026-03-28 "cash withdrawal at shift closing with suggested opening balance"). -->
					<!-- //// Neoffice — a template the till cannot book is not offered: the server says why (NeoResto lot 1, task 15). -->
					<div
						v-if="closingData.closing_withdrawal_problem && !showSuccessReport"
						class="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800"
					>
						{{ __("No cash withdrawal at this closing: {0}", [closingData.closing_withdrawal_problem]) }}
					</div>
					<!-- //// Neoffice — one card for both closings, with a row per drawer, each in its currency (23.12.2026). -->
					<CashWithdrawalCard
						v-if="closingData.closing_withdrawal_template && !showSuccessReport"
						:rows="withdrawals"
						:disabled="submitResource.loading"
						@take="takeOut"
					/>
					<!-- //// Neoffice — and, once closed, what left the drawers and what stays in them. -->
					<CashWithdrawnCard
						v-if="showSuccessReport && withdrawals.some((row) => row.amount > 0)"
						:drawers="withdrawnRows(withdrawals)"
					/>

					<!-- //// ▲▲▲ Neoffice — end of the cash-withdrawal block. -->
					</div>
					</div>
					<!-- D-R2-18: drafts still open on the shift, before it is closed -->
					<div
						v-if="openDrafts && !showSuccessReport"
						class="rounded-lg bg-amber-50 border border-amber-200 p-3 md:p-4"
						role="alert"
						data-testid="shift-open-drafts"
					>
						<h4 class="text-xs md:text-sm font-medium text-amber-800">
							{{ openDrafts.title }}
						</h4>
						<p class="text-xs md:text-sm text-amber-700 mt-1">{{ openDrafts.detail }}</p>
						<ul class="mt-2 space-y-0.5 text-xs md:text-sm text-amber-900">
							<li
								v-for="draft in openDrafts.drafts"
								:key="draft.name"
								class="flex justify-between gap-2"
							>
								<span class="truncate"
									>{{ draft.name }} · {{ draft.customer_name || draft.customer }}</span
								>
								<span class="font-medium" dir="ltr">{{
									formatCurrency(draft.rounded_total || draft.grand_total)
								}}</span>
							</li>
						</ul>
					</div>

					<!-- Error Display -->
					<!-- //// Neoffice — `ref` and `role`: it is brought under the cashier's eyes, see the watch of `errorMessage` (26.12.2026) -->
					<div
						v-if="submitResource.error || (errorMessage && !closingDataResource.error)"
						ref="whyItStopped"
						role="alert"
						class="rounded-lg bg-red-50 border border-red-200 p-3 md:p-4"
					>
						<div class="flex gap-2 md:gap-3">
							<svg
								class="h-4 w-4 md:h-5 md:w-5 text-red-600 flex-shrink-0"
								fill="currentColor"
								viewBox="0 0 20 20"
							>
								<path
									fill-rule="evenodd"
									d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
									clip-rule="evenodd"
								/>
							</svg>
							<div class="flex-1">
								<h4 class="text-xs md:text-sm font-medium text-red-800">
									{{ __("Error Closing Shift") }}
								</h4>
								<p class="text-xs md:text-sm text-red-700 mt-1">
									{{ errorMessage || submitResource.error }}
								</p>
								<button
									v-if="errorMessage"
									@click="errorMessage = ''"
									class="mt-2 text-xs text-red-600 hover:text-red-800 underline"
								>
									{{ __("Dismiss") }}
								</button>
							</div>
						</div>
					</div>
				</div>

				<!-- Error State -->
				<div
					v-else-if="closingDataResource.error || errorMessage"
					class="rounded-lg bg-red-50 border border-red-200 p-3 md:p-4"
				>
					<div class="flex gap-2 md:gap-3">
						<svg
							class="h-4 w-4 md:h-5 md:w-5 text-red-600 flex-shrink-0"
							fill="currentColor"
							viewBox="0 0 20 20"
						>
							<path
								fill-rule="evenodd"
								d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
								clip-rule="evenodd"
							/>
						</svg>
						<div>
							<h3 class="text-xs md:text-sm font-medium text-red-800">
								{{ __("Failed to Load Shift Data") }}
							</h3>
							<p class="text-xs md:text-sm text-red-700 mt-1">
								{{ errorMessage || closingDataResource.error }}
							</p>
						</div>
					</div>
				</div>
			</div>
		</template>

		<!-- //// Neoffice — the card of the drawer (20.12.2026): what the window is about. Step A: what will be closed, with the three figures of the reconciliation that stay in sight while the count scrolls; step B: what the list of tickets adds up to. -->
		<template #card>
			<ShiftTicketsCard v-if="step === 'tickets'" :model="ticketsModel" />
			<div v-else class="flex flex-col gap-1">
				<p class="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
					{{ showSuccessReport ? __("✓ Shift closed successfully") : __("What will be closed") }}
				</p>
				<p v-if="closingData?.pos_profile" class="mt-1 text-xl font-semibold text-gray-900">
					{{ closingData.pos_profile }}
				</p>
				<!-- //// Neoffice — the card's figures (20.12.2026): the net variance large, the total expected and the total counted. -->
				<ClosingCardFigures v-if="cardFigures" v-bind="cardFigures" />
			</div>
		</template>

		<!-- //// Neoffice — the foot of the drawer (20.12.2026): the buttons that were the dialog's actions. In the card the ink action comes first, in the bar under the work the way out comes first (neo-foot, NeoDrawer.vue). -->
		<template #foot>
			<!-- //// Neoffice — step B has one way: back to the count (Esc does the same). -->
			<button
				v-if="step === 'tickets'"
				type="button"
				class="neo-foot-primary inline-flex items-center justify-center gap-2 rounded-lg bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-gray-900 focus:ring-offset-2"
				@click="step = 'count'"
			>
				{{ __("Back to the count") }}
				<kbd class="rounded bg-white/20 px-1.5 py-0.5 text-xs font-medium">Esc</kbd>
			</button>
			<!-- //// Neoffice — the check before closing (26.12.2026): back to the count, or confirm. -->
			<ClosingFoot
				v-else-if="step === 'check'"
				:primary-label="allShiftsMode ? (allShifts.recap.value?.shifts.length === 1 ? __('Close {0} session', [1]) : __('Close {0} sessions', [allShifts.recap.value?.shifts.length])) : __('Confirm the closing')"
				:tone="checkTone"
				:primary-loading="isClosing"
				:way-out-label="__('Change the amounts')"
				:busy="isClosing"
				@way-out="step = 'count'"
				@primary="confirmClosing"
			/>
			<template v-else>
			<!-- //// Neoffice — the buttons of the closing (20.12.2026): real buttons, the closing one big and in the colour of the count, then the X ticket, the tickets and the way out; the closing of every session and the closing of one session share them (ClosingFoot). The closing's own buttons stay in place, hidden in the all-sessions mode. -->
			<AllShiftsClosingActions
				v-if="allShiftsMode"
				:model="allShifts"
				@back="backToOwnClosing"
				@finish="finishAllShifts"
				@tickets="step = 'tickets'"
				@check="openCheck"
			/>
			<!-- //// Neoffice — the closing's own buttons, as the shared ClosingFoot (20.12.2026). -->
			<ClosingFoot
				v-show="!allShiftsMode"
				:primary-label="
					showSuccessReport
						? __('Print the Z')
						: submitResource.loading
						? __('Closing Shift...')
						: closeLabel
				"
				:tone="showSuccessReport ? 'ink' : closeTone"
				:primary-disabled="showSuccessReport ? false : !canSubmit || isClosing"
				:primary-loading="!showSuccessReport && (submitResource.loading || isClosing)"
				:show-primary="showSuccessReport ? Boolean(closedShiftName) : true"
				:hint="closeHint.text"
				:hint-tone="closeHint.tone"
				:way-out-label="showSuccessReport ? __('Close') : __('Cancel')"
				:show-tickets="canAskForX"
				:tickets-title="__('Searchable list of the tickets of this session')"
				:recap-label="canAskForX ? __('X ticket') : ''"
				:recap-title="__('Prints the shift so far, without closing it')"
				:busy="submitResource.loading || isClosing"
				@way-out="closeDialog"
				@tickets="step = 'tickets'"
				@recap="showXPrint = true"
				@missing="goToMissing"
				@primary="showSuccessReport ? (showEodPrint = true) : openCheck()"
			/>
			<!-- //// Neoffice — end of the foot's step A (20.12.2026): the closing's own buttons, then the drawer. -->
			</template>
		</template>
	</NeoDrawer>
	<!-- //// Neoffice — the question of the other sessions, over the drawer (26.12.2026, CloseAllQuestion.vue). -->
	<CloseAllQuestion
		v-if="asked.length"
		:pos-profile="closingData?.pos_profile || ''"
		:others="asked"
		@all="closeThemAll"
		@own="asked = []"
	/>
	<!-- //// Neoffice — NeoDrawer replaces the frappe-ui Dialog above (20.12.2026). -->
	<!-- //// Neoffice — blocking loader while the shift closes (neoffice-maintenance#1235). -->
	<Teleport to="body">
		<div
			v-if="isClosing"
			class="fixed inset-0 z-[1000] flex items-center justify-center bg-black/40"
			role="status"
			aria-live="polite"
		>
			<div class="flex flex-col items-center gap-3 rounded-xl bg-white px-8 py-6 shadow-xl">
				<div class="h-12 w-12 animate-spin rounded-full border-b-4 border-blue-600"></div>
				<p class="text-base font-medium text-gray-700">{{ __("Closing the shift...") }}</p>
				<p class="text-xs text-gray-500">{{ __("Please do not close this window.") }}</p>
			</div>
		</div>
	</Teleport>
	<!-- //// Neoffice — the till of the closed shift is passed on: the sale page no longer follows its printer once the session is closed (20.12.2026). -->
	<EodPrintDialog
		v-model="showEodPrint"
		:closing-shift-name="closedShiftName"
		:pos-profile="closedProfile"
		@done="onEodPrinted"
		@later="onEodLater"
	/>
	<!-- //// Neoffice — the X ticket of the open shift (14.12.2026): the same dialog with no closing, so it prints the shift so far. -->
	<EodPrintDialog
		v-model="showXPrint"
		:opening-shift="openingShift"
		:counted="countedSoFar"
		:pos-profile="closingData?.pos_profile || ''"
		@done="showSuccess(__('X ticket printed'))"
	/>
	<!-- //// Neoffice — the tickets of the session(s), to search and to filter (14.12.2026), are step B of the drawer above since 20.12.2026; a ticket corrected there moves the expected amounts (ticketsModel). -->
	<!-- //// Neoffice — the stacked closing-of-every-session pop-up that stood here is gone (20.12.2026): it is a mode of this window now, above. -->
</template>

<script setup>
//// Neoffice — `Dialog` is no longer imported: the closing is a NeoDrawer (20.12.2026). Nor `Input`: the amounts to take out have their own
//// card (CashWithdrawalCard, 23.12.2026).
import { Button, FeatherIcon } from "frappe-ui";
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from "vue";
import { storeToRefs } from "pinia";
import { useShift, shiftState } from "../composables/useShift";
import { useFormatters } from "../composables/useFormatters";
import { useToast } from "../composables/useToast";
import { usePOSSettingsStore } from "../stores/posSettings";
//// Neoffice — the rights the server tells the till of: who may have the X ticket on a till that hides the expected amounts.
import { useRestaurantStore } from "../stores/restaurant";
//// Neoffice — the TranslatedHTML import that stood here is gone. Its only user was the
//// per-method "Expected:" hint, whose msgid was HTML-entity-encoded and never resolved,
//// so the label stayed English on a French till; it is a plain __('Expected') label now
//// (82ccf62b, 2026-07-09 "translate the 'Expected:' label in closing reconciliation").
//// Neoffice — the import deleted here is the TranslatedHTML named just above; the hint it
//// rendered is a plain __('Expected') label now (82ccf62b, 2026-07-09).
import { usePOSShiftStore } from "../stores/posShift";
//// Neoffice — the end-of-day report is printed through EodPrintDialog (printer choice, or later).
import EodPrintDialog from "./EodPrintDialog.vue";
//// Neoffice — the main till: a till manager closes every session open on the till (14.12.2026), in this same window since 20.12.2026.
import AllShiftsClosingBody from "./AllShiftsClosingBody.vue";
import AllShiftsClosingActions from "./AllShiftsClosingActions.vue";
//// Neoffice — the check before closing (26.12.2026).
import ClosingCheck from "./ClosingCheck.vue";
//// Neoffice — the question of the other sessions (26.12.2026).
import CloseAllQuestion from "./pos/CloseAllQuestion.vue";
import { useAllShiftsClosing } from "../composables/useAllShiftsClosing";
//// Neoffice — an expense that waits on the device keeps every session of the till from closing at once (26.12.2026).
import { useClosingRule } from "../composables/useClosingRule";
//// Neoffice — the other sessions open on the till, at the top of the closing (18.12.2026).
import OtherOpenSessionsNotice from "./pos/OtherOpenSessionsNotice.vue";
//// Neoffice — the tickets of a session, to search and to filter (14.12.2026).
import NeoDrawer from "./NeoDrawer.vue";
import ShiftTicketsCard from "./ShiftTicketsCard.vue";
import ShiftTicketsList from "./ShiftTicketsList.vue";
import ShiftTicketsTools from "./ShiftTicketsTools.vue";
//// Neoffice — the buttons and the figures of the closing drawer's card (20.12.2026), the same for one session and for every session.
import ClosingFoot from "./ClosingFoot.vue";
import ClosingCardFigures from "./ClosingCardFigures.vue";
import ClosingRecapTable from "./ClosingRecapTable.vue";
//// Neoffice — one amount to count, the same row as the closing of every session, and the way to the next one (22.12.2026).
import CountRow from "./CountRow.vue";
//// Neoffice — the cash counted in notes and coins, and where its gap comes from (asked on 23.12.2026).
import CashGapReason from "./CashGapReason.vue";
import CountWaySwitch from "./CountWaySwitch.vue";
import { useCountWay } from "../composables/useCountWay";
import { call } from "../utils/apiWrapper";
import { piecesFor, worthOfPieces } from "../utils/cashPieces";
import { failureSentence } from "../utils/ticketCorrection";
//// Neoffice — the tips handed out before the Z (22.12.2026)
import CashWithdrawalCard from "./CashWithdrawalCard.vue";
import CashWithdrawnCard from "./CashWithdrawnCard.vue";
import TipsPayoutCard from "./TipsPayoutCard.vue";
import { focusNextToEnter } from "../utils/countFields";
//// Neoffice — a double click on the button of the check confirms nothing (26.12.2026).
import { useSecondPress } from "../utils/secondPress";
import { useShiftRecapTable } from "../composables/useShiftRecapTable";
//// Neoffice — `varianceTone`: the colour of a row of the count (22.12.2026).
import { closingHint, closingTone, varianceTone } from "../utils/closingTone";
import { tipsPayout } from "../utils/tipsPayout";
import { getPaymentIcon } from "../utils/paymentIcon";
import { computeShiftDurationMs } from "../utils/shiftDuration";
import { closingShiftPayload, openDraftsNotice } from "../utils/shiftGuards";
//// Neoffice — each drawer in its currency (asked on 21.12.2026): which field a person reads and types, and the totals per currency.
import {
	amountField,
	drawerAmount,
	drawerGap,
	gapsOf,
	hasAmount,
	//// Neoffice — which row is a drawer: the one counted in notes and coins (24.12.2026)
	holdsCash,
	reckonWorth,
	sayGap,
	sayGaps,
	sayMoney,
	saySessionRates,
	totalsByCurrency,
} from "../utils/cashDrawers";
//// Neoffice — what leaves each drawer at the closing, in its currency (23.12.2026).
import { withdrawalRefused, withdrawalRows, withdrawnRows } from "../utils/cashWithdrawal";
import { useShiftTickets } from "../composables/useShiftTickets";
//// Neoffice — the closing's line of what was offered (« Offert », task 24).
import { offeredClosingLine } from "@/utils/offeredRows";
import { closingFiguresLines } from "@/utils/closingFigures";
//// Neoffice — the session's cash drawer openings (maintenance#1935).
import CashDrawerSummary from "./pos/CashDrawerSummary.vue";
//// Neoffice — the orders and held tickets still open when the shift closes (NeoResto lot 1, 08.11.2026).
import ClosingStillOpen from "./pos/ClosingStillOpen.vue";
//// Neoffice — the drawer movements the server refused on this device (NeoResto lot 1, task 15).
import { getRefusedCashMovements, sessionUserId } from "../utils/offline/cashMovements";

const props = defineProps({
	modelValue: {
		type: Boolean,
		required: true,
	},
	openingShift: {
		type: String,
		required: true,
		validator: (value) => value && value.length > 0,
	},
	//// Neoffice — the page that opens this window goes on with the end of the session (SessionEndDrawer.vue, 28.12.2026); without it, the window asks about the Z itself, as before
	staysOnTheEnd: Boolean,
});

const emit = defineEmits(["update:modelValue", "shift-closed"]);

const open = computed({
	get: () => props.modelValue,
	set: (value) => emit("update:modelValue", value),
});

const { getClosingShiftData, submitClosingShift } = useShift();
//// Neoffice — Biome formatter pass only, no behaviour change (458d81a9, 2026-03-20
//// "remove BrainWise branding, add restaurant mode, and code formatting").
const { formatCurrency, formatQuantity, formatDateTime, formatTime } = useFormatters();
//// Neoffice — `showError`: the reason of a gap that could not be saved (23.12.2026).
const { showSuccess, showWarning, showError } = useToast();
const posSettingsStore = usePOSSettingsStore();
const { hideExpectedAmount } = storeToRefs(posSettingsStore);

const shiftStore = usePOSShiftStore();

const closingData = ref(null);
const closingDataResource = getClosingShiftData;
//// Neoffice — « Offerts : n articles, valeur CHF x », from the closing data (task 24).
const offeredLine = computed(() => offeredClosingLine(closingData.value, formatCurrency));
const figuresLines = computed(() => closingFiguresLines(closingData.value, formatCurrency));
const submitResource = submitClosingShift;
const showInvoiceDetails = ref(false);
const showSuccessReport = ref(false); // Track if shift is closed and showing report
//// Neoffice — Biome turned '' into "" here (458d81a9); the ref two lines below is ours:
//// how much cash the cashier takes out of the drawer at closing (5783eb27, 2026-03-28).
const errorMessage = ref(""); // User-friendly error message
//// Neoffice — why the closing stopped stands under everything else in this window, past the bottom of most screens: the cashier pressed « Close the session », went on reading « everything is counted »
//// and saw nothing happen (seen on osiris on 26.12.2026, with an expense recorded meanwhile). It is brought under her eyes each time.
const whyItStopped = ref(null);
watch(
	errorMessage,
	(said) => {
		if (said) whyItStopped.value?.scrollIntoView?.({ block: "center" });
	},
	{ flush: "post" },
);
//// Neoffice — closing takes seconds (server submit, journal entry, report); without a loader the
//// cashier thought nothing was happening. isClosing covers the whole submit, and the closed
//// shift's name is kept so the end-of-day report can be printed now, or again from the report
//// view (neoffice-maintenance#1235).
const isClosing = ref(false);
const closedShiftName = ref("");
//// Neoffice — the till of the shift just closed, kept with its name: the closing data is gone when the report window opens (20.12.2026).
const closedProfile = ref("");
const showEodPrint = ref(false);
//// Neoffice — the X ticket (14.12.2026): offered while the shift is open and its figures are shown, or to a till manager where the
//// expected amounts are hidden from the cashier (the server refuses anyone else, see eod_report._the_shift_so_far).
const showXPrint = ref(false);
//// Neoffice — the tickets of this session (14.12.2026): offered where the X ticket is, the list adds up to the same expected amounts.
const restaurantStore = useRestaurantStore();
const canAskForX = computed(
	() =>
		!showSuccessReport.value &&
		Boolean(closingData.value) &&
		(!hideExpectedAmount.value || Boolean(restaurantStore.can?.manage_till_settings)),
);
//// Neoffice — the main till (14.12.2026): a till manager counts and closes every session open on this till, this one included.
//// When this device's own session was among them, the till leaves it as it does after its own closing.
//// Neoffice — 20.12.2026: it is a mode of THIS window, not a second pop-up over it. The state of the sessions lives in a composable.
const allShiftsMode = ref(false);
//// Neoffice — the session this window is on (28.12.2026). The till forgets it as soon as the server has closed it, before the window ends: asked then, it was nobody's, and the page of
//// the end never came.
const sessionInHand = ref("");
watch(
	() => props.openingShift,
	(name) => {
		if (name) sessionInHand.value = name;
	},
	{ immediate: true }
);
const allShifts = useAllShiftsClosing(() => closingData.value?.pos_profile || "");
//// Neoffice — added block (26.12.2026): a till manager is asked once, each time the closing is opened, about the sessions he would leave open.
const asked = ref([]);
let hasAsked = false;
function askAboutTheOthers(others) {
	if (hasAsked || allShiftsMode.value || showSuccessReport.value) return;
	hasAsked = true;
	asked.value = others;
}
function closeThemAll() {
	asked.value = [];
	startAllShifts();
}
//// Neoffice — asked again here (26.12.2026): another cashier's expense no longer keeps one's own session from closing, and it would be closed out with hers
const { everySessionMayClose } = useClosingRule();
async function startAllShifts() {
	if (!(await everySessionMayClose())) return;
	allShiftsMode.value = true;
	allShifts.load();
}
//// Neoffice — every session is closed, this device's own with them: the page of the end says each person's figures (28.12.2026). One that stayed open is said here first.
watch(
	() => allShifts.result.value,
	(result) => {
		const own = result?.closed?.some((row) => row.opening_shift === props.openingShift);
		if (props.staysOnTheEnd && own && !result.failed?.length) finishAllShifts();
	}
);
// « ← Back »: one's own closing again, as it was left (what was counted stays where it was typed)
function backToOwnClosing() {
	allShiftsMode.value = false;
	allShifts.reset();
}
// « Close » once the sessions are closed: the till is told of what was closed; one's own closing goes on only if its session is still open
function finishAllShifts() {
	//// Neoffice — `outcome`, not `result` (26.12.2026): the sessions closed at an earlier press count too, when one of them had to wait for a second press.
	const outcome = allShifts.outcome.value;
	allShiftsMode.value = false;
	allShifts.reset();
	if (outcome) onAllShiftsClosed(outcome);
}
const canCloseAll = computed(
	() =>
		!showSuccessReport.value &&
		Boolean(closingData.value?.pos_profile) &&
		Boolean(restaurantStore.can?.manage_till_settings),
);
//// Neoffice — the drawer's two steps (20.12.2026): A counts, B lists the tickets of the session(s) in the same drawer. The tickets are read when step B opens; a
//// ticket corrected there moves the expected amounts, so the closing data (or the sessions' recap) is read again and what was counted stays.
const step = ref("count");
const closingEyebrow = computed(() =>
	closingData.value?.pos_profile
		? `${__("Closing")} · ${closingData.value.pos_profile}`
		: __("Closing")
);
const canSeeTickets = computed(() =>
	allShiftsMode.value ? allShifts.ticketShifts.value.length > 0 : canAskForX.value
);
const closingSteps = computed(() =>
	//// Neoffice — the check is its own step, after the count (26.12.2026).
	step.value === "check"
		? [
				{ key: "count", label: __("Counting") },
				{ key: "check", label: __("Check") },
		  ]
		: canSeeTickets.value
		? [
				{ key: "count", label: __("Counting") },
				{ key: "tickets", label: __("Tickets") },
		  ]
		: []
);
//// Neoffice — « 1 invoice », never « 1 invoices » (maintenance#1354).
const invoicesSaid = (count) =>
	Number(count) === 1 ? __("{0} invoice", [1]) : __("{0} invoices", [count]);
//// Neoffice — the figures at the top of the card (20.12.2026): of this session, or added over every session; none while the till counts blind.
const cardFigures = computed(() => {
	if (allShiftsMode.value) {
		const recap = allShifts.recap.value;
		if (allShifts.result.value || !recap?.shifts.length) return null;
		return {
			...allShifts.totals.value,
			//// Neoffice — the count of invoices has its singular (maintenance#1354)
			sub: `${__("{0} open sessions", [recap.totals.sessions])} · ${invoicesSaid(
				recap.totals.invoices
			)}`,
		};
	}
	if (!closingData.value || !shouldShowSummary.value) return null;
	//// Neoffice — the company's money large, a drawer in another currency under it (22.12.2026).
	const [home, ...others] = countTotals.value;
	return {
		expected: home.expected,
		actual: home.actual,
		difference: home.difference,
		others,
		//// Neoffice — everything is counted, and only the reason of a gap is missing: the totals are read already (24.12.2026)
		ready: showSuccessReport.value || canSubmit.value || reasonMissing.value,
		sub: "",
	};
});
//// Neoffice — the colour of the closing button (20.12.2026): grey until everything is counted, then green when the count balances and
//// red when it does not; ink for a till that counts blind, whose button must not tell what the figures hide.
const closeTone = computed(() =>
	closingTone({
		ready: canSubmit.value,
		//// Neoffice — balanced only when every currency is (22.12.2026): 5 € short and 5 francs over is no balance.
		difference: countGaps.value[0]?.difference || 0,
		blind: isInEntryMode.value,
	})
);
//// Neoffice — the recap table of this session (20.12.2026), the same table as the main till's with the opening float: asked of the server
//// when the figures are shown, read again each time they are (a corrected ticket, a still-open order settled). With it, the closing shows
//// the compact view: the table sits above the count; without it (a till that counts blind) nothing changes.
const { table: shiftTable, load: loadShiftTable } = useShiftRecapTable(
	() => props.openingShift,
	() => shouldShowSummary.value && !showSuccessReport.value
);
const compactView = computed(() => Boolean(shiftTable.value) && !showSuccessReport.value);
watch(closingData, loadShiftTable);
//// Neoffice — the sentence under the closing button (20.12.2026): how many amounts are left, that all is right, the variance, or why the
//// button has no colour. A withdrawal larger than the counted cash is told apart: the button is grey for that reason, not for a missing count.
//// Neoffice — entered in the currency of its drawer (22.12.2026).
const isEntered = (payment) => Boolean(payment._touched) && hasCount(payment);
const missingPayments = computed(() =>
	(closingData.value?.payment_reconciliation || []).filter((payment) => !isEntered(payment))
);
const missingAmounts = computed(() => missingPayments.value.length);
//// Neoffice — the methods the count shows (22.12.2026): those that hold or should hold money. One that expects nothing is counted as zero by the
//// closing already; it is only named, and shown when the cashier found money for it. A blind till keeps the whole list it always had.
const showQuietPayments = ref(false);
const isQuiet = (payment) =>
	!["expected", "opening", "counted"].some((what) => Number(drawerAmount(payment, what)));
const quietPayments = computed(() =>
	isInEntryMode.value || showQuietPayments.value
		? []
		: (closingData.value?.payment_reconciliation || []).filter(isQuiet)
);
const quietNames = computed(() => quietPayments.value.map((payment) => payment.mode_of_payment).join(", "));
const shownPayments = computed(() =>
	(closingData.value?.payment_reconciliation || []).filter(
		(payment) => !quietPayments.value.includes(payment)
	)
);
//// Neoffice — what is typed so far, for an X printed during the count (22.12.2026): it says these amounts as provisional.
const countedSoFar = computed(() =>
	Object.fromEntries(
		(closingData.value?.payment_reconciliation || [])
			.filter((payment) => isEntered(payment) && !isQuiet(payment))
			.map((payment) => [payment.mode_of_payment, Number(countOf(payment))])
	)
);
//// Neoffice — what a row says (CountRow): to enter (the next one, or a later one), then balanced, over or short; nothing but « entered » on a blind till.
function paymentState(payment) {
	if (!isEntered(payment)) return missingPayments.value[0] === payment ? "next" : "todo";
	return isInEntryMode.value ? "typed" : varianceTone(gapOf(payment));
}
//// Neoffice — the grey closing button goes to the first amount still to enter (22.12.2026).
function goToMissing() {
	if (focusNextToEnter(document.querySelector('[data-count-list="session"]'))) return;
	//// Neoffice — everything is counted: what holds the button is the reason of the gap (23.12.2026).
	document.querySelector("[data-gap-reason-missing] [data-reason]")?.focus();
}
//// Neoffice — the button says what it waits for, or that a gap is closed with (23.12.2026); upstream says « Close Shift » whatever the count.
const closeLabel = computed(() => {
	if (reasonMissing.value) return __("Say where the gap comes from");
	//// Neoffice — the button of the count opens the check; the closing is confirmed there (26.12.2026).
	return canSubmit.value && cashGaps.value.length && !isInEntryMode.value
		? __("Check with this gap")
		: __("Check the closing");
});
const closeHint = computed(() => {
	if (showSuccessReport.value) return { text: __("✓ Shift closed successfully"), tone: "ok" };
	if (!closingData.value) return { text: "", tone: "muted" };
	//// Neoffice — an amount below zero as well (24.12.2026, utils/cashWithdrawal.js).
	if (!missingAmounts.value && refusedWithdrawal.value) {
		return { text: refusedWithdrawal.value, tone: "bad" };
	}
	//// Neoffice — the button is grey for the reason of the gap, not for a missing count (23.12.2026).
	if (reasonMissing.value) {
		return { text: __("Cash gap: {0}", [cashGapText.value]), tone: "bad" };
	}
	return closingHint({
		tone: closeTone.value,
		missing: missingAmounts.value,
		//// Neoffice — the variance of each currency in the same sentence (22.12.2026).
		format: () => sayGaps(countTotals.value, formatCurrency),
	});
});
const ticketsModel = reactive(
	useShiftTickets(
		() => ({
			posProfile: closingData.value?.pos_profile || "",
			openingShifts: allShiftsMode.value ? allShifts.ticketShifts.value : [],
		}),
		{
			onCorrected: () =>
				allShiftsMode.value ? allShifts.refresh() : reloadClosingDataKeepingCounts(),
		}
	)
);
watch(step, (value) => {
	if (value === "tickets") ticketsModel.load();
});
// A drawer opened again, or the other closing mode, starts at the count
watch([open, allShiftsMode], () => {
	step.value = "count";
});
//// Neoffice — the window can be left by its cross or a click beside it as well: the till is told of what was closed whichever way (20.12.2026).
watch(open, (isOpen) => {
	if (isOpen || !allShiftsMode.value) return;
	const outcome = allShifts.outcome.value;
	allShiftsMode.value = false;
	allShifts.reset();
	if (outcome) onAllShiftsClosed(outcome);
});
function onAllShiftsClosed(outcome) {
	if (!outcome?.closed?.some((row) => row.opening_shift === props.openingShift)) return;
	shiftState.value = {
		pos_opening_shift: null,
		pos_profile: null,
		company: null,
		isOpen: false,
		_initialElapsedMs: 0,
		_receivedAt: 0,
	};
	localStorage.removeItem("pos_shift_data");
	showSuccessReport.value = true;
	closeDialog();
}
const showIdleWarning = ref(false);
//// Neoffice — how much cash the cashier takes out of the drawer at closing. Upstream has no
//// withdrawal at all: the count is the count. Ours books a Journal Entry from the template
//// set in POS Settings and records what stays in the till for the next opening (5783eb27,
//// 2026-03-28 "cash withdrawal at shift closing with suggested opening balance").
//// Neoffice — empty, not 0 (22.12.2026): the field shows no figure nobody typed.
//// Neoffice — one amount per drawer, by mode of payment, each in its currency (23.12.2026).
const takenOut = ref({});
//// Neoffice — the cashier's refused drawer movements and those kept for the manager, listed at the closing.
const refusedCashMovements = ref([]);
let _idleWarningTimer = null;

// Watch dialog open state
watch(open, async (isOpen) => {
	if (isOpen && props.openingShift) {
		// Pause the shift duration counter in the header
		shiftStore.shiftTimerPaused = true;
		showIdleWarning.value = false;

		// Warn user if dialog stays open for more than 1 minute
		_idleWarningTimer = setTimeout(() => {
			showIdleWarning.value = true;
		}, 60_000);

		// Clear any stale closing data from a previous shift before reloading
		closingData.value = null;
		showInvoiceDetails.value = false;
		showSuccessReport.value = false;
		errorMessage.value = "";

		// Refresh POS settings to get latest hideExpectedAmount value
		await posSettingsStore.reloadSettings();
		loadClosingData();
		//// Neoffice — the refused drawer movements of this device (see refusedCashMovements).
		refusedCashMovements.value = await getRefusedCashMovements({
			user: sessionUserId(),
			withKeptForManager: true,
		});
	} else {
		// Resume the shift duration counter
		shiftStore.shiftTimerPaused = false;
		showIdleWarning.value = false;
		if (_idleWarningTimer) {
			clearTimeout(_idleWarningTimer);
			_idleWarningTimer = null;
		}
		closingData.value = null;
		showInvoiceDetails.value = false;
		showSuccessReport.value = false;
		errorMessage.value = "";
		//// Neoffice — reset the on-demand EOD print dialog along with the rest of the dialog
		//// state (replaces the old eodPrintFailed reset) (5024c1cd, maintenance#1235).
		showEodPrint.value = false;
		//// Neoffice — left by Esc, the window forgot the count and kept the rest: the withdrawal, the tips ticked and the rows opened
		//// at 0 came back beside an empty count (seen on 22.12.2026). They leave together.
		takenOut.value = {};
		tipsAsked.value = [];
		forgetTheReason();
		showQuietPayments.value = false;
	}
});

onBeforeUnmount(() => {
	shiftStore.shiftTimerPaused = false;
	window.removeEventListener("offlineInvoicesSynced", aKeptSaleHasLeft); //// Neoffice — see there
	window.removeEventListener("offlineCashMovementsSynced", aKeptMovementHasLeft); //// Neoffice — see there
	window.removeEventListener("offlineExpensesSynced", aKeptMovementHasLeft); //// Neoffice — see there
	if (_idleWarningTimer) {
		clearTimeout(_idleWarningTimer);
		_idleWarningTimer = null;
	}
});

async function loadClosingData() {
	try {
		//// Neoffice — Biome pass: single to double quotes (458d81a9, 2026-03-20).
		errorMessage.value = ""; // Clear any previous errors

		const data = await closingDataResource.submit({
			opening_shift: props.openingShift,
		});

		// Make payment_reconciliation reactive
		if (data.payment_reconciliation) {
			//// Neoffice — how the currency of a drawer is written (« € »); nothing for the company's own money (22.12.2026).
			const symbols = Object.fromEntries(
				(data.drawer_currencies || []).map((drawer) => [drawer.currency, drawer.symbol])
			);
			data.payment_reconciliation = data.payment_reconciliation.map((payment) => {
				//// zero-activity methods (nothing expected) need no manual count:
				// pre-fill 0 and mark touched so they never block the close. Methods
				// that DO expect money start empty (the backend's default 0 is treated
				// as "not counted yet") so the cashier gets a blank field, not a
				// premature deficit.
				//// Neoffice — both read in the currency of the drawer (22.12.2026).
				const expected = Number.parseFloat(drawerAmount(payment, "expected")) || 0;
				const autoZero = expected === 0;
				const savedAmount = Number.parseFloat(drawerAmount(payment, "counted")) || null;
				//// Neoffice — closing_amount and _touched below carry the autoZero rule explained just
				//// above (7d2771d4 + c91af424, 2026-07-09).
				//// Neoffice — savedAmount is deliberately null and not 0: a 0 would read as a counted zero
				//// and paint a deficit before the cashier has typed anything (c91af424, 2026-07-09 "start
				//// counted payment methods with an empty amount field"). The closing_amount and
				//// _touched fields below carry that Neoffice rule, not upstream's passthrough.
				return reactive({
					...payment,
					symbol: payment.currency ? symbols[payment.currency] || payment.currency : "",
					[amountField(payment, "counted")]: autoZero ? 0 : savedAmount,
					difference: 0,
					//// Neoffice — the _touched half of the autoZero rule; see the marker above (c91af424).
					_touched: autoZero,
					//// Neoffice — the notes and coins of this drawer, by value in cents (23.12.2026).
					counted_pieces: {},
				});
			});

			// Calculate initial differences
			data.payment_reconciliation.forEach((payment) => {
				calculateDifference(payment);
			});
		}

		closingData.value = data;

		//// Neoffice — upstream opens the closing dialog with the ticket list expanded, which on a
		//// busy shift pushes the reconciliation and the Close button off a tablet screen. It starts
		//// collapsed and the chevron opens it (ede9beb4, 2026-07-09).
		//// keep the invoice list collapsed by default (less scrolling)
		// The cashier can expand it via the chevron when they need the detail.
		showInvoiceDetails.value = false;
	} catch (error) {
		console.error("Error loading closing data:", error);
		//// Neoffice — upstream left this message a bare English literal, so a load failure spoke
		//// English on a French till. Wrapped in __() and translated in fr.po (7d2771d4,
		//// 2026-07-09 "compact shift-closing dialog, auto-fill zero methods, i18n").
		errorMessage.value = __(
			"Unable to load shift data. Please check your connection and try again."
		);
	}
}

//// Neoffice — upstream subtracts the two floats directly, so 86.05 - 86.05 came out at
//// -1.4e-14 and the row showed a red "Short 0.00" that no recount could clear. roundCents
//// snaps the difference to the cent and kills the negative zero (4ce4bed2, 2026-07-09
//// "snap closing reconciliation difference to the cent").
//// Neoffice — it lives in utils/cashDrawers.js since 22.12.2026 (roundCents, drawerGap), with the closing of every session.
//// Neoffice — a drawer kept in another currency is counted in it, its difference is said there, and the company's money follows at the
//// rate of the session (reckonWorth; the server writes the same, currency_drawers.reconcile).
function calculateDifference(payment) {
	payment[amountField(payment, "difference")] = drawerGap(payment, countOf(payment));
	reckonWorth(payment);
}

//// Neoffice — what was typed for a line in the currency of its drawer, whether something was, and its difference (22.12.2026).
function countOf(payment) {
	return drawerAmount(payment, "counted");
}
function hasCount(payment) {
	return hasAmount(countOf(payment));
}
function gapOf(payment) {
	return drawerAmount(payment, "difference");
}
//// Neoffice — how an amount of a drawer and the worth of its gap are written is CountRow's (22.12.2026).

// New function to handle closing amount updates with proper reactivity
function updateClosingAmount(payment, value) {
	//// Neoffice — on the field of the drawer's currency (22.12.2026).
	payment[amountField(payment, "counted")] = value;
	payment._touched = true;
	//// Neoffice — a total typed by hand is no longer what the notes and coins made (23.12.2026).
	payment.counted_pieces = {};
	calculateDifference(payment);
}
//// Neoffice — the drawer counted in notes and coins (23.12.2026): their worth is the amount counted, kept with them.
function countPieces(payment, pieces) {
	updateClosingAmount(payment, worthOfPieces(pieces));
	payment.counted_pieces = pieces;
}
//// Neoffice — the selection of an amount on focus is CountRow's (selectAmount), no longer a function of this file (22.12.2026).

const canSubmit = computed(() => {
	if (!closingData.value || !closingData.value.payment_reconciliation) return false;

	// Check if all closing amounts have been manually entered
	//// Neoffice — the "every method counted" test moved into allFilled so the withdrawal
	//// guard below can veto the close as well (5783eb27, 2026-03-28).
	const allFilled = closingData.value.payment_reconciliation.every(
		(payment) => payment._touched && hasCount(payment)
	);

	//// Neoffice — a cashier cannot take out more cash than was counted in the drawer, nor less than nothing;
	//// refusing here keeps the withdrawal Journal Entry from ever going negative (5783eb27).
	// Block if withdrawal exceeds cash
	if (refusedWithdrawal.value) return false;
	//// Neoffice — a gap of the cash is closed with its reason (23.12.2026).
	if (reasonMissing.value) return false;

	return allFilled;
});

//// Neoffice — added block (26.12.2026): the closing is checked, then confirmed. What is shown is what the count holds, read again if it moves.
function openCheck() {
	if (!allShiftsMode.value && !canSubmit.value) return;
	errorMessage.value = "";
	step.value = "check";
	nextTick(() => {
		//// Neoffice — from here the button says « Confirm the closing »
		checkButton.changed();
		document.querySelector("[data-primary]")?.focus();
	});
}
//// Neoffice — the confirmation comes where « Check the closing » was, with the focus: the second press of a double click closed the session unread (26.12.2026).
const checkButton = useSecondPress();
function confirmClosing(press) {
	if (checkButton.isTooSoon(press)) return;
	const everyone = allShiftsMode.value;
	// Back on the count before anything is sent: what the server answers is said there
	step.value = "count";
	return everyone ? allShifts.closeAll() : submitClosing();
}
const openedWith = (payments, mode) =>
	payments
		.filter((payment) => payment.mode_of_payment === mode)
		.reduce((sum, payment) => sum + Number(drawerAmount(payment, "opening") || 0), 0);
const checkFigures = computed(() => {
	if (step.value !== "check") return {};
	if (allShiftsMode.value) return allShifts.checkFigures.value;
	const payments = shownPayments.value.filter(isEntered);
	const invoices = (closingData.value?.pos_transactions || []).length;
	return {
		rows: payments.map((payment) => ({
			key: payment.mode_of_payment,
			label: payment.mode_of_payment,
			symbol: payment.currency ? payment.symbol || payment.currency : "",
			expected: Number(drawerAmount(payment, "expected") || 0),
			counted: Number(countOf(payment)),
			gap: isInEntryMode.value ? 0 : gapOf(payment),
		})),
		drawers: withdrawals.value
			.filter((drawer) => drawer.counted !== null)
			.map((drawer) => ({
				...drawer,
				opened: openedWith(closingData.value?.payment_reconciliation || [], drawer.mode),
			})),
		offersWithdrawal: Boolean(closingData.value?.closing_withdrawal_template),
		blind: isInEntryMode.value,
		sales: isInEntryMode.value ? null : { total: closingData.value?.sales_total ?? closingData.value?.grand_total ?? 0, invoices },
	};
});
//// Neoffice — ours: our closing window (tips, gap of the cash with its reason, printing asked)
const checkTone = computed(() =>
	closingTone({
		ready: true,
		difference: (checkFigures.value.rows || []).find((row) => row.gap)?.gap || 0,
	}),
);

async function submitClosing() {
	//// Neoffice — bail out while a close is already in flight (isClosing), so the loader can't
	//// be re-triggered by a double submit (5024c1cd, maintenance#1235).
	if (!closingData.value || isClosing.value) return;

	isClosing.value = true;
	try {
		//// Neoffice — Biome pass: single to double quotes (458d81a9, 2026-03-20).
		errorMessage.value = ""; // Clear any previous errors

		// Ensure all differences are calculated
		if (closingData.value.payment_reconciliation) {
			closingData.value.payment_reconciliation.forEach((payment) => {
				calculateDifference(payment);
			});
		}

		//// Neoffice — the withdrawal rides on the closing payload; the server creates the
		//// Journal Entry and stores the remaining balance for the next shift (5783eb27).
		// Inject cash withdrawal data
		//// Neoffice — each drawer kept in another currency says its own on its line (23.12.2026).
		const [home, ...others] = withdrawals.value;
		closingData.value.cash_withdrawal_amount = home.amount;
		closingData.value.cash_remaining_balance = home.left;
		for (const payment of closingData.value.payment_reconciliation) {
			const row = others.find((other) => other.mode === payment.mode_of_payment);
			if (row) payment.withdrawn_in_currency = row.amount;
			//// Neoffice — the pieces that make the amount, as the closing keeps them (23.12.2026).
			payment.pieces = JSON.stringify(piecesFor(payment.counted_pieces, countOf(payment)));
		}
		//// Neoffice — where the gap of the cash comes from; a till that counts blind says it after the closing (sayTheReason).
		closingData.value.gap_reason = gapReason.value;
		closingData.value.gap_note = gapNote.value;
		//// Neoffice — the tips to hand out before the Z: the ways only, the server reads the tips and their amounts (22.12.2026).
		closingData.value.tips_out = tipsPaid.value.ways.own || [];

		// Submit to server
		const result = await submitResource.submit({ closing_shift: closingShiftPayload(closingData.value) });
		const closingShiftName = result?.name ?? submitResource.data?.name;
		//// Neoffice — keep the closed shift's name so EodPrintDialog can print it now or again
		//// from the success report (5024c1cd, maintenance#1235).
		closedShiftName.value = closingShiftName || "";
		closedProfile.value = closingData.value?.pos_profile || "";
		if (closingShiftName) {
			//// Neoffice — ours: our closing window (tips, gap of the cash with its reason, printing asked)
			//// Neoffice — the till stays on a page of its own once the session is closed, with its Z as many times as it takes (SessionEndDrawer.vue, 28.12.2026)
			if (props.staysOnTheEnd) return finishClosing();
			// The shift is closed; the cashier decides where (or whether) to print the report.
			showEodPrint.value = true;
			return;
		}
		//// Neoffice — no closing shift name (shouldn't happen): skip straight to the post-print
		//// steps instead of leaving the dialog stuck (5024c1cd, maintenance#1235).
		finishClosing();
	} catch (error) {
		console.error("Error submitting closing shift:", error);
		//// Neoffice — a drawer movement was recorded or cancelled since this dialog opened: the server refused
		//// the closing (its expected cash missed it). The figures are read again, the amounts counted so far kept,
		//// and the server's reason shown (NeoResto lot 1, task 15).
		if (error?.exc_type === "CashMovementsChanged") {
			await reloadClosingDataKeepingCounts();
			errorMessage.value = error.messages?.[0] || "";
			return;
		}
		//// Neoffice — bare English literal upstream; wrapped in __() for the French till
		//// (7d2771d4, 2026-07-09).
		errorMessage.value = __("Failed to close shift. Please verify all amounts and try again.");
	} finally {
		isClosing.value = false;
	}
}

//// Neoffice — added (NeoResto lot 1, task 15): the closing data read again after the server refused the
//// closing because a drawer movement changed meanwhile; what the cashier counted per payment method stays.
async function reloadClosingDataKeepingCounts() {
	const counted = new Map(
		(closingData.value?.payment_reconciliation || [])
			// Typed by the cashier: a method that expected nothing was pre-filled with 0, not counted.
			//// Neoffice — both amounts in the currency of the drawer (22.12.2026).
			.filter((payment) => payment._touched && (Number.parseFloat(drawerAmount(payment, "expected")) || 0) !== 0)
			//// Neoffice — with its notes and coins, when it was counted so (23.12.2026).
			.map((payment) => [payment.mode_of_payment, [countOf(payment), payment.counted_pieces]]),
	);
	await loadClosingData();
	for (const payment of closingData.value?.payment_reconciliation || []) {
		if (!counted.has(payment.mode_of_payment)) continue;
		//// Neoffice — put back in the field it was typed in (22.12.2026).
		const [amount, pieces] = counted.get(payment.mode_of_payment);
		payment[amountField(payment, "counted")] = amount;
		payment.counted_pieces = pieces;
		payment._touched = true;
		calculateDifference(payment);
	}
}

//// Neoffice — added function (no upstream equivalent). A sale made without the network and still on this device can leave while this window is open: the till sends it again by itself
//// (stores/posSync.js, 25.12.2026). Its money is in the drawer the cashier counts, and the window said that the figures miss it: they are read again with it, and what was counted stays.
function aKeptSaleHasLeft() {
	if (!open.value || !closingData.value || isClosing.value || closedShiftName.value) return;
	if (allShiftsMode.value) {
		if (allShifts.closing.value || allShifts.result.value) return;
		//// Neoffice — a colleague's movement the manager sends from here (26.12.2026): the sessions are read again by who sent it
		if (!allShifts.sendingWaiting.value) allShifts.refresh();
	}
	reloadClosingDataKeepingCounts();
}
window.addEventListener("offlineInvoicesSynced", aKeptSaleHasLeft);
//// Neoffice — a cash movement or an expense leaves the same way, and its event says a failed pass too. The till does not open this window while one waits; the window that opens a shift (ShiftOpeningDialog) does.
const aKeptMovementHasLeft = ({ detail }) => detail?.success > 0 && aKeptSaleHasLeft();
window.addEventListener("offlineCashMovementsSynced", aKeptMovementHasLeft);
window.addEventListener("offlineExpensesSynced", aKeptMovementHasLeft);

//// Neoffice — what used to follow the automatic print, now run once the cashier has printed
//// or put it off (neoffice-maintenance#1235).
function finishClosing() {
	showEodPrint.value = false;
	// If hideExpectedAmount is enabled, show success report before closing
	if (hideExpectedAmount.value) {
		showSuccessReport.value = true;
		// Invoice list stays collapsed in the report too — expand on demand.
	} else {
		// Normal mode: close immediately
		emit("shift-closed", { opening_shift: sessionInHand.value }); //// Neoffice — which session it was: the till stays on its end (28.12.2026)
		//// Neoffice — removed here: the old retryEodPrint's catch/finally ("EOD report did not
		//// print. Please check QZ Tray and retry.") — printing is no longer automatic, so there
		//// is nothing left to retry (5024c1cd, maintenance#1235).
		closeDialog();
	}
}

//// Neoffice — onEodPrinted/onEodLater replace retryEodPrint: they are EodPrintDialog's
//// @done/@later callbacks now that printing is a cashier choice, not an automatic retry
//// (5024c1cd, maintenance#1235).
function onEodPrinted() {
	showSuccess(__("EOD report printed successfully"));
	endTheClosing();
}

function onEodLater() {
	endTheClosing();
}

//// Neoffice — once for each closing (27.12.2026): the print window can be left while the printer still works, and its paper comes out when the closing has ended.
function endTheClosing() {
	if (closedShiftName.value && !showSuccessReport.value) finishClosing();
}

function closeDialog() {
	// Emit shift-closed event if we're closing from success report
	if (showSuccessReport.value) {
		emit("shift-closed", { opening_shift: sessionInHand.value }); //// Neoffice — which session it was: the till stays on its end (28.12.2026)
	}

	open.value = false;
	closingData.value = null;
	showInvoiceDetails.value = false;
	showSuccessReport.value = false; // Reset report view
	//// Neoffice — a window opened again starts on the count, and asks about the others again (26.12.2026).
	step.value = "count";
	asked.value = [];
	hasAsked = false;
	//// Neoffice — reset the closed shift's name too, so a re-opened dialog never offers to
	//// print the previous shift's report (5024c1cd, maintenance#1235).
	closedShiftName.value = "";
	closedProfile.value = "";
	//// Neoffice — Biome quote pass (458d81a9); the reset below clears the withdrawal field
	//// so a re-opened dialog never carries the previous amount (5783eb27, 2026-03-28).
	errorMessage.value = ""; // Clear error messages
	takenOut.value = {};
	tipsAsked.value = [];
	//// Neoffice — the reason said for a gap belongs to that closing alone (24.12.2026)
	forgetTheReason();
	showQuietPayments.value = false;
	showEodPrint.value = false;
}

// UI State Computed Properties
//// Neoffice — Biome reflow of the arrow body, no behaviour change (458d81a9).
const openDrafts = computed(() => openDraftsNotice(closingData.value));

const shouldShowSummary = computed(() => !hideExpectedAmount.value || showSuccessReport.value);

//// Neoffice — Biome reflow of the arrow body, no behaviour change (458d81a9).
const isInEntryMode = computed(() => hideExpectedAmount.value && !showSuccessReport.value);

//// Neoffice — the three hints below were bare English literals, so the French till gave
//// English guidance while counting. Wrapped in __() and translated in fr.po (7d2771d4,
//// 2026-07-09 "compact shift-closing dialog, auto-fill zero methods, i18n").
const reconciliationMessage = computed(() => {
	if (isInEntryMode.value) {
		//// Neoffice — the entry-mode hint, __() wrapped like the two below (7d2771d4, 2026-07-09).
		return __("Enter the actual counted amounts for each payment method");
	}
	if (showSuccessReport.value && hideExpectedAmount.value) {
		//// Neoffice — same __() wrap as above (7d2771d4, 2026-07-09).
		return __("Shift closed successfully - Review the final reconciliation below");
	}
	return __("Count your cash and enter actual amounts below");
});

// Computed properties for real-time recalculation
const invoiceCount = computed(() => {
	if (!closingData.value) return 0;
	const transactions = closingData.value.pos_transactions || [];
	return transactions.length;
});

// Check if there are any return invoices
const hasReturns = computed(() => {
	if (!closingData.value) return false;
	return (closingData.value.returns_count || 0) > 0;
});

const hasExpenses = computed(() => {
	if (!closingData.value) return false;
	return (closingData.value.expenses_count || 0) > 0;
});

const netCashImpact = computed(() => {
	if (!closingData.value) return 0;
	// ?? keeps sales_total=0; || would fall back to grand_total and double-count returns
	const sales = Number.parseFloat(
		closingData.value.sales_total ?? closingData.value.grand_total ?? 0
	);
	const returns = Number.parseFloat(closingData.value.returns_total || 0);
	const expenses = Number.parseFloat(closingData.value.expenses_total || 0);
	return sales - returns - expenses;
});

// Count of sales invoices (non-returns)
const salesInvoiceCount = computed(() => {
	if (!closingData.value) return 0;
	const transactions = closingData.value.pos_transactions || [];
	//// Neoffice — Biome added the arrow parens; no behaviour change (458d81a9).
	return transactions.filter((t) => !t.is_return).length;
});

const totalTax = computed(() => {
	if (!closingData.value || !closingData.value.taxes) return 0;
	return closingData.value.taxes.reduce(
		(sum, tax) => sum + Number.parseFloat(tax.amount || 0),
		0
	);
});

const grossSales = computed(() => {
	if (!closingData.value) return 0;
	return closingData.value.sales_total ?? closingData.value.grand_total ?? 0;
});

// Sum a cash-basis field off the invoice rows.  The header fields are dropped
// from as_dict() until `bench migrate` adds them to the doctype, so between
// deploy and migrate the rows are the only source — and they always carry it.
function sumTransactions(field) {
	const rows = closingData.value?.pos_transactions;
	if (!Array.isArray(rows)) return 0;
	return rows.reduce((sum, r) => sum + Number(r[field] || 0), 0);
}

// Money actually taken during the shift (invoice payments + standalone shift Payment Entries).
const collectedAmount = computed(() => {
	if (!closingData.value) return 0;
	if (closingData.value.collected_amount !== undefined && closingData.value.collected_amount !== null) {
		return Number(closingData.value.collected_amount);
	}
	const paymentEntriesTotal = Array.isArray(closingData.value.pos_payments)
		? closingData.value.pos_payments.reduce(
				(sum, p) => sum + Number(p.paid_amount || 0),
				0
			)
		: 0;
	return sumTransactions("collected_amount") + paymentEntriesTotal;
});

// Invoiced value still owed by customers (credit and partially-paid sales).
const outstandingTotal = computed(() => {
	if (!closingData.value) return 0;
	return Number(closingData.value.outstanding_total ?? sumTransactions("outstanding_amount"));
});
//// Neoffice — what is expected, counted and missing, one total per currency, the company's first (22.12.2026): upstream added every line
//// into one number, which says nothing once a drawer holds euros. Snapped to the cent like each row: a float residue used to show as a
//// permanent red Net Variance that no count could clear (4ce4bed2, 2026-07-09).
const drawerCurrencies = computed(() => closingData.value?.drawer_currencies || []);
const countTotals = computed(() => totalsByCurrency(closingData.value?.payment_reconciliation));
const countGaps = computed(() => gapsOf(countTotals.value));
//// Neoffice — « Rate of the session: 1 € = 0.93 CHF », for each currency (22.12.2026).
const sessionRates = computed(() =>
	drawerCurrencies.value.map((drawer) =>
		saySessionRates(drawer, closingData.value.company_currency, formatTime)
	)
);

//// Neoffice — how the cash is counted, a total or its notes and coins (asked on 23.12.2026).
const {
	way: countWay,
	imposed: imposedWay,
	hasPieces,
	kindsOf,
	choose: chooseCountWay,
} = useCountWay(
	() => closingData.value,
	() => shownPayments.value
);
//// Neoffice — the cash that misses or is too much (23.12.2026): it is closed with its reason, said here before the closing. A till that
//// counts blind says nothing of a gap until it is closed, and is asked then (sayTheReason). A card's gap is the bank's to explain.
const gapReason = ref("");
const gapNote = ref("");
const gapSaid = ref(false);
const savingTheReason = ref(false);
const cashGaps = computed(() => {
	if (isInEntryMode.value || missingAmounts.value) return [];
	const cashMode = closingData.value?.cash_mode_of_payment;
	return gapsOf(
		totalsByCurrency(
			(closingData.value?.payment_reconciliation || []).filter((payment) =>
				holdsCash(payment, payment.mode_of_payment === cashMode)
			)
		)
	);
});
//// Neoffice — ours: our closing window (tips, gap of the cash with its reason, printing asked)
const cashGapText = computed(() => sayGaps(cashGaps.value, formatCurrency));
const reasonMissing = computed(
	() => !showSuccessReport.value && cashGaps.value.length > 0 && !gapReason.value
);
function forgetTheReason() {
	gapReason.value = "";
	gapNote.value = "";
	gapSaid.value = false;
}
async function sayTheReason() {
	savingTheReason.value = true;
	try {
		await call("pos_next.cash_gap.say_where_the_gap_comes_from", {
			closing_shift: closedShiftName.value,
			reason: gapReason.value,
			note: gapNote.value,
		});
		gapSaid.value = true;
	} catch (error) {
		showError(failureSentence(error, __("The reason could not be saved.")));
	} finally {
		savingTheReason.value = false;
	}
}

//// Neoffice ▼▼▼ — everything down to takeOut serves the cash withdrawal:
//// what was actually counted (the reconciliation row of the profile's cash Mode of
//// Payment), what is left after the withdrawal — the amount proposed as the next shift's
//// opening balance — and the guard that refuses to take out more than was counted
//// (5783eb27, 2026-03-28 "cash withdrawal at shift closing with suggested opening
//// balance").
// Cash withdrawal computed properties
const cashClosingAmount = computed(() => {
	if (!closingData.value || !closingData.value.payment_reconciliation) return 0;
	//// Neoffice — ours: our closing window (tips, gap of the cash with its reason, printing asked)
	const cashMode = closingData.value.cash_mode_of_payment;
	if (!cashMode) return 0;
	const cashPayment = closingData.value.payment_reconciliation.find(
		(p) => p.mode_of_payment === cashMode
	);
	//// Neoffice — ours: our closing window (tips, gap of the cash with its reason, printing asked)
	return Number.parseFloat(cashPayment?.closing_amount || 0);
});

//// Neoffice — before the cash is counted there is nothing to say of what stays in the drawer (22.12.2026).
const cashIsCounted = computed(() =>
	(closingData.value?.payment_reconciliation || []).some(
		(payment) =>
			payment.mode_of_payment === closingData.value.cash_mode_of_payment && isEntered(payment)
	)
);

//// Neoffice — the tips handed out before the Z (22.12.2026): what is ticked, and what this drawer can pay of it (utils/tipsPayout.js).
const tipsAsked = ref([]);
const tipsPaid = computed(() => {
	const cash = (closingData.value?.payment_reconciliation || []).find(
		(payment) => payment.mode_of_payment === closingData.value.cash_mode_of_payment
	);
	return tipsPayout(
		[
			{
				key: "own",
				name: "",
				cash: cashIsCounted.value ? cashClosingAmount.value : cash?.expected_amount || 0,
				tips: closingData.value?.tips_to_pay,
			},
		],
		tipsAsked.value
	);
});
const tipsOffered = computed(
	() => !isInEntryMode.value && tipsPaid.value.offered.cash + tipsPaid.value.offered.other > 0
);
function toggleTips(way) {
	tipsAsked.value = tipsAsked.value.includes(way)
		? tipsAsked.value.filter((asked) => asked !== way)
		: [...tipsAsked.value, way];
}

//// Neoffice — a row per drawer (23.12.2026): the company's money less the tips, which leave first (22.12.2026), then each drawer kept in
//// another currency that holds or should hold something. What is typed never exceeds what was counted (utils/cashWithdrawal.js).
const withdrawals = computed(() =>
	withdrawalRows(
		[
			{
				mode: closingData.value?.cash_mode_of_payment || "",
				counted: cashIsCounted.value ? cashClosingAmount.value : null,
				tips: tipsPaid.value.total,
			},
			...(closingData.value?.payment_reconciliation || [])
				// A blind till is told of every drawer: one left out would say that nothing is expected in it
				.filter((payment) => payment.currency && (isInEntryMode.value || !isQuiet(payment)))
				.map((payment) => ({
					mode: payment.mode_of_payment,
					symbol: payment.symbol || payment.currency,
					//// Neoffice — some of it stays for the next day's change (2026-12-24)
					givesChange: (closingData.value.change_in_currency || []).includes(payment.mode_of_payment),
					counted: isEntered(payment) ? Number(countOf(payment)) : null,
				})),
		],
		takenOut.value
	)
);
const cashRemainingBalance = computed(() => withdrawals.value[0].left);
//// Neoffice — why the till cannot be closed with what was typed: more than was counted, or less than nothing (24.12.2026).
const refusedWithdrawal = computed(() => withdrawalRefused(withdrawals.value));
function takeOut(mode, value) {
	takenOut.value = { ...takenOut.value, [mode]: value };
}

//// ▲▲▲ Neoffice — end of the cash-withdrawal helpers.
function getSalesForPayment(payment) {
	return (
		Number.parseFloat(payment.expected_amount || 0) -
		Number.parseFloat(payment.opening_amount || 0)
	);
}

//// Neoffice — Biome reflow only, no behaviour change (458d81a9, 2026-03-20).
const shiftDuration = computed(() => {
	const diff = computeShiftDurationMs(closingData.value, shiftState.value);
	if (diff === null || diff < 0) return __("N/A");

	const days = Math.floor(diff / (1000 * 60 * 60 * 24));
	const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
	const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));

	if (days > 0) {
		//// Neoffice — Biome reflow only, no behaviour change (458d81a9, 2026-03-20).
		const dayLabel = days === 1 ? __("Day") : __("Days");
		return __("{0} {1} {2}h {3}m", [days, dayLabel, hours, minutes]);
	}
	if (hours > 0) {
		//// Neoffice — Biome reflow only, no behaviour change (458d81a9, 2026-03-20).
		return __("{0}h {1}m", [hours, minutes]);
	}
	return __("{0}m", [minutes]);
});

//// Neoffice — getPaymentIcon moved to utils/paymentIcon.js, shared with the closing of every session (20.12.2026).
</script>

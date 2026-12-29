<!--
  BVISIBLE-FORK divergence markers vs upstream BrainWise-DEV/POSNext.
  Each line corresponds to a logical block of fork-specific change in this file.
  Grep the sha7 to find the originating commit via `git log`.
  //// align POS design with Neoffice theme and improve customer display — 87f168f + c87d0e9 (+1 more)
  //// display loyalty points in payment dialog next to customer name — c057c53
  //// add tip/pourboire management for restaurant module — a750c5e + 2a539d5
  //// move split payment below Payment Method title with proper heading and… — c9b94ce + 104959e (+3 more)
  //// UX improvements - Complete Payment full-width, Pay on Account as disc… — 2584aa5 + 87f168f
  //// defer terminal payment start until cashier picks amount + device — 958a226 + bd9e2f3 (+5 more)
  //// payment = auto-validate + partial payment confirmation dialog — f295bbe + f80046b (+3 more)
  //// rounding total, tips visibility, cash quick amounts — 4fdb5df
  //// rename terminal dialogs to PSP-agnostic names + debug instrumentation — 9acebda + bd9e2f3
  //// add split payment bar in restaurant PaymentDialog — 2a539d5 + 287b501 (+6 more)
  //// show remaining to collect in cart + payment dialog accounts for guest… — 214125e
  //// replace Wallee terminal integration with unified Stripe Terminal driv… — bd9e2f3 + 958a226 (+12 more)
  //// native loyalty points redemption in POS payment dialog — 104959e + 64604ed (+1 more)
  //// linter formatting — 3e25c3b + 6c7e388 (+1 more)
  //// allow completing payment when loyalty points cover entire amount — b9039de + d151bfd
  //// Add Wallee terminal payment integration — ce24e1a + bd9e2f3
  //// set discount type to amount when coupon is already applied — 3eb0177 + 87f168f
-->
<template>
	<Dialog
		v-model="show"
		:options="{
			title: isSalesOrder ? __('Complete Sales Order') : __('Complete Payment'),
			size: dynamicDialogSize,
		}"
	>
		<template #body-content>
			<!-- Two Column Layout - auto-sized on mobile, constrained on desktop -->
			<div
				:class="[
					'grid grid-cols-1 lg:grid-cols-5 items-stretch',
					dynamicGap,
					isMobileView ? '' : 'overflow-hidden',
				]"
				:style="{
					// Whole dialog within 100dvh - 32px (6rem for title and padding)
					//// Neoffice — on a desktop, the height the dialog keeps within the window (paymentBodyMaxHeight, maintenance#1976)
					maxHeight: isMobileView
						? 'calc(100dvh - 32px - 6rem)'
						: paymentBodyMaxHeight,
					overflowY: isMobileView ? 'auto' : undefined,
					//// Neoffice — on a desktop layout the body keeps 640 px whatever the ticket, within what the window allows (asked on 2026-12-21: with one article the cash block was crammed); a long ticket scrolls in the left column
					minHeight: isMobileView ? undefined : `min(640px, ${paymentBodyMaxHeight})`,
				}"
			>
				<!-- Left Column (2/5): Sales Person + Invoice Summary -->
				<div
					:class="[
						'lg:col-span-2 flex flex-col min-h-0',
						isSmallMobile ? 'gap-1' : 'gap-1.5',
						isMobileView ? 'overflow-visible' : 'overflow-hidden',
					]"
					:style="{ maxHeight: isMobileView ? 'none' : dynamicLeftColumnHeight }"
				>
					<!-- Delivery Date for Sales Orders -->
					<div
						v-if="isSalesOrder"
						class="bg-orange-50 border border-orange-200 rounded-lg p-2"
					>
						<div class="flex items-center gap-2">
							<svg
								class="w-4 h-4 text-orange-600 flex-shrink-0"
								fill="none"
								stroke="currentColor"
								viewBox="0 0 24 24"
							>
								<path
									stroke-linecap="round"
									stroke-linejoin="round"
									stroke-width="2"
									d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
								/>
							</svg>
							<label class="text-xs font-medium text-orange-700 flex-shrink-0">{{
								__("Delivery Date")
							}}</label>
							<input
								type="date"
								v-model="deliveryDate"
								:min="today"
								class="flex-1 h-8 border border-orange-300 rounded-lg px-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-transparent bg-white"
							/>
						</div>
					</div>

					<!-- Sales Person Selection (Compact) -->
					<div
						v-if="settingsStore.enableSalesPersons"
						:class="[
							'rounded-lg p-2',
							!isSalesPersonValid
								? 'bg-red-50 border-2 border-red-300'
								: 'bg-purple-50 border border-purple-200',
						]"
					>
						<!-- //// Neoffice — nobody to choose, so nobody is asked (neoffice-maintenance#3109) -->
						<p
							v-if="nobodyToChoose && linesThatAskForAPerson.length > 0 && !everyLineKeepsItsPerson"
							data-test="no-sales-person-to-choose"
							class="text-xs text-purple-700 mb-1.5"
						>
							{{ __("No sales person to choose: this sale does not ask for one.") }}
						</p>
						<!-- //// Neoffice — the lines that name their person keep it; the choice of the whole sale only reaches the others (neoffice-maintenance#3184) -->
						<p
							v-if="someLinesKeepTheirPerson"
							data-test="lines-keep-their-person-note"
							class="text-xs text-purple-700 mb-1.5"
						>
							<!-- //// Neoffice — what the lines keep, then what the choice of the sale reaches (neoffice-maintenance#3184) -->
							{{ keptPersonLabel }}
							{{ __("This choice applies to the lines without a sales person.") }}
						</p>
						<!-- //// Neoffice — every line names its person: there is nothing to choose, so the people are shown and no picker is offered (neoffice-maintenance#3184) -->
						<div v-if="everyLineKeepsItsPerson" data-test="lines-keep-their-person">
							<p class="text-xs text-purple-700 mb-1.5">{{ keptPersonLabel }}</p>
							<div class="flex flex-wrap gap-1">
								<span
									v-for="person in personsOfTheLinesList"
									:key="person.sales_person"
									data-test="line-person"
									class="inline-flex items-center px-2 py-1 bg-purple-100 border border-purple-300 rounded text-xs font-medium text-gray-900 truncate max-w-[160px]"
								>
									{{ person.sales_person_name }}
								</span>
							</div>
						</div>
						<!-- Single Mode: Show selected person or dropdown -->
						<!-- //// Neoffice — v-else-if: the picker is offered only where some line has no person (neoffice-maintenance#3184) -->
						<template v-else-if="settingsStore.isSingleSalesPerson">
							<!-- Show selected person as a nice display -->
							<div
								v-if="selectedSalesPersons.length > 0"
								class="flex items-center justify-between"
							>
								<div class="flex items-center gap-2">
									<svg
										class="w-4 h-4 text-purple-600"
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
									<span class="text-sm font-medium text-gray-900">
										{{
											selectedSalesPersons[0].sales_person_name ||
											selectedSalesPersons[0].sales_person
										}}
									</span>
								</div>
								<button
									@click="clearSalesPersons"
									class="text-purple-500 hover:text-purple-700 p-1 rounded hover:bg-purple-100"
									:title="__('Change sales person')"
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
											d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4"
										/>
									</svg>
								</button>
							</div>
							<!-- Show dropdown when no selection -->
							<div v-else ref="salesPersonDropdownRef">
								<label
									class="text-xs font-medium text-purple-700 flex items-center gap-1 mb-1"
								>
									<svg
										class="w-3.5 h-3.5"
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
									<!-- //// Neoffice — the question in the words of what was done (NeoSalon, lot G1) -->
									{{ salesPersonLabel }}
									<span v-if="salesPersonRequired" class="text-red-500">*</span>
									<!-- Refresh: re-fetch sales persons from server -->
									<button
										@click.prevent="refreshSalesPersons"
										class="ms-auto p-0.5 text-purple-500 hover:text-purple-700 rounded hover:bg-purple-100 transition-colors"
										:class="{ 'animate-spin': loadingSalesPersons }"
										:title="__('Refresh sales persons')"
										:disabled="loadingSalesPersons"
									>
										<svg
											class="w-3.5 h-3.5"
											fill="none"
											stroke="currentColor"
											viewBox="0 0 24 24"
										>
											<path
												stroke-linecap="round"
												stroke-linejoin="round"
												stroke-width="2"
												d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
											/>
										</svg>
									</button>
								</label>
								<div class="relative">
									<input
										v-model="salesPersonSearch"
										type="text"
										:placeholder="
											loadingSalesPersons
												? __('Loading...')
												: __('Select sales person...')
										"
										@focus="onSalesPersonFocus"
										@blur="handleSalesPersonBlur"
										class="w-full px-3 py-2 ps-3 pe-8 text-xs border rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent bg-white"
										:class="
											!isSalesPersonValid
												? 'border-red-300'
												: 'border-purple-300'
										"
									/>
									<svg
										class="w-4 h-4 text-purple-500 absolute end-2 top-1/2 -translate-y-1/2 pointer-events-none transition-transform"
										:class="{ 'rotate-180': salesPersonDropdownOpen }"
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
									<!-- Dropdown -->
									<div
										v-if="
											salesPersonDropdownOpen &&
											availableSalesPersons.length > 0
										"
										class="absolute z-50 mt-1 w-full max-h-40 overflow-y-auto border border-purple-200 rounded-lg bg-white shadow-lg"
									>
										<div
											v-for="person in availableSalesPersons"
											:key="person.name"
											@mousedown.prevent="addSalesPerson(person)"
											class="flex items-center justify-between p-2 hover:bg-purple-50 cursor-pointer border-b border-purple-100 last:border-b-0 text-xs"
										>
											<span class="font-medium text-gray-900">{{
												person.sales_person_name || person.name
											}}</span>
											<span
												v-if="person.commission_rate"
												class="text-purple-500 text-[10px]"
											>
												{{ person.commission_rate }}% {{ __("comm.") }}
											</span>
										</div>
									</div>
									<!-- No Results -->
									<div
										v-if="
											salesPersonDropdownOpen &&
											availableSalesPersons.length === 0 &&
											!loadingSalesPersons
										"
										class="absolute z-50 mt-1 w-full border border-purple-200 rounded-lg bg-white shadow-lg"
									>
										<div class="text-center py-3 text-xs text-gray-500">
											{{ __("No sales persons available") }}
										</div>
									</div>
								</div>
								<!-- Validation message -->
								<div
									v-if="!isSalesPersonValid"
									class="mt-1 text-xs text-red-600 flex items-center gap-1"
								>
									<svg class="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
										<path
											fill-rule="evenodd"
											d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z"
											clip-rule="evenodd"
										/>
									</svg>
									{{ __("Sales person is required") }}
								</div>
							</div>
						</template>

						<!-- Multiple Mode: Show label, dropdown, and chips -->
						<template v-else>
							<!-- Label with required indicator -->
							<div class="flex items-center justify-between mb-1.5">
								<label
									class="text-xs font-medium text-purple-700 flex items-center gap-1"
								>
									<svg
										class="w-3.5 h-3.5"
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
									{{ __("Sales Persons") }}
									<!-- //// Neoffice — starred only where the sale asks for a person (neoffice-maintenance#3109) -->
									<span v-if="salesPersonRequired" class="text-red-500">*</span>
									<!-- Refresh: re-fetch sales persons from server -->
									<button
										@click.prevent="refreshSalesPersons"
										class="ms-1 p-0.5 text-purple-500 hover:text-purple-700 rounded hover:bg-purple-100 transition-colors"
										:class="{ 'animate-spin': loadingSalesPersons }"
										:title="__('Refresh sales persons')"
										:disabled="loadingSalesPersons"
									>
										<svg
											class="w-3.5 h-3.5"
											fill="none"
											stroke="currentColor"
											viewBox="0 0 24 24"
										>
											<path
												stroke-linecap="round"
												stroke-linejoin="round"
												stroke-width="2"
												d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
											/>
										</svg>
									</button>
								</label>
								<span
									v-if="selectedSalesPersons.length > 0"
									class="text-[10px] text-purple-600"
								>
									{{ __("Total: {0}%", [Math.round(totalSalesAllocation)]) }}
								</span>
							</div>

							<!-- Search Input with dropdown -->
							<div class="relative" ref="salesPersonDropdownRef">
								<input
									v-model="salesPersonSearch"
									type="text"
									:placeholder="
										loadingSalesPersons
											? __('Loading...')
											: selectedSalesPersons.length > 0
											? __('Add another...')
											: __('Select sales person...')
									"
									@focus="onSalesPersonFocus"
									@blur="handleSalesPersonBlur"
									class="w-full px-3 py-2 ps-3 pe-8 text-xs border rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent bg-white"
									:class="
										!isSalesPersonValid
											? 'border-red-300'
											: 'border-purple-300'
									"
								/>
								<svg
									class="w-4 h-4 text-purple-500 absolute end-2 top-1/2 -translate-y-1/2 pointer-events-none transition-transform"
									:class="{ 'rotate-180': salesPersonDropdownOpen }"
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

								<!-- Dropdown Results -->
								<div
									v-if="
										salesPersonDropdownOpen && availableSalesPersons.length > 0
									"
									class="absolute z-50 mt-1 w-full max-h-40 overflow-y-auto border border-purple-200 rounded-lg bg-white shadow-lg"
								>
									<div
										v-for="person in availableSalesPersons"
										:key="person.name"
										@mousedown.prevent="addSalesPerson(person)"
										class="flex items-center justify-between p-2 hover:bg-purple-50 cursor-pointer border-b border-purple-100 last:border-b-0 text-xs"
									>
										<span class="font-medium text-gray-900">{{
											person.sales_person_name || person.name
										}}</span>
										<span
											v-if="person.commission_rate"
											class="text-purple-500 text-[10px]"
										>
											{{ person.commission_rate }}% {{ __("comm.") }}
										</span>
									</div>
								</div>

								<!-- No Results -->
								<div
									v-if="
										salesPersonDropdownOpen &&
										availableSalesPersons.length === 0 &&
										!loadingSalesPersons
									"
									class="absolute z-50 mt-1 w-full border border-purple-200 rounded-lg bg-white shadow-lg"
								>
									<div class="text-center py-3 text-xs text-gray-500">
										{{
											salesPersons.length === 0
												? __("No sales persons available")
												: __("All sales persons selected")
										}}
									</div>
								</div>
							</div>

							<!-- Validation message -->
							<div
								v-if="!isSalesPersonValid"
								class="mt-1 text-xs text-red-600 flex items-center gap-1"
							>
								<svg class="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
									<path
										fill-rule="evenodd"
										d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z"
										clip-rule="evenodd"
									/>
								</svg>
								{{ __("Sales person is required") }}
							</div>

							<!-- Selected Sales Persons (chips) -->
							<div
								v-if="selectedSalesPersons.length > 0"
								class="mt-2 flex flex-wrap gap-1"
							>
								<div
									v-for="person in selectedSalesPersons"
									:key="person.sales_person"
									class="inline-flex items-center gap-1 px-2 py-1 bg-purple-100 border border-purple-300 rounded text-xs"
								>
									<span class="font-medium text-gray-900 truncate max-w-[120px]">
										{{ person.sales_person_name || person.sales_person }}
									</span>
									<span class="text-purple-600 font-semibold">
										{{ Math.round(person.allocated_percentage) }}%
									</span>
									<button
										@click="removeSalesPerson(person.sales_person)"
										class="text-purple-500 hover:text-purple-700"
									>
										<svg
											class="w-3 h-3"
											fill="currentColor"
											viewBox="0 0 20 20"
										>
											<path
												fill-rule="evenodd"
												d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
												clip-rule="evenodd"
											/>
										</svg>
									</button>
								</div>
								<!-- Clear all button -->
								<button
									v-if="selectedSalesPersons.length > 1"
									@click="clearSalesPersons"
									class="inline-flex items-center gap-1 px-2 py-1 text-xs text-red-600 hover:text-red-700"
								>
									<svg class="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
										<path
											fill-rule="evenodd"
											d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
											clip-rule="evenodd"
										/>
									</svg>
									{{ __("Clear all") }}
								</button>
							</div>
						</template>
					</div>

					<!-- Outstanding Balance Row (full width, two columns) -->
					<div
						v-if="customerCreditEnabled && totalAvailableCredit !== 0"
						:class="[
							'rounded-lg border p-2 flex items-center justify-between',
							totalAvailableCredit < 0
								? 'bg-red-50 border-red-200'
								: 'bg-emerald-50 border-emerald-200',
						]"
					>
						<span
							:class="[
								'text-xs font-semibold',
								totalAvailableCredit < 0 ? 'text-red-700' : 'text-emerald-700',
							]"
						>
							{{
								totalAvailableCredit < 0
									? __("Outstanding Balance")
									: __("Credit Balance")
							}}
						</span>
						<!-- Show remaining credit (after used amount is deducted) for positive balance -->
						<span
							:class="[
								'text-base font-bold',
								totalAvailableCredit < 0 ? 'text-red-600' : 'text-emerald-600',
							]"
						>
							{{
								totalAvailableCredit < 0
									? formatCurrency(Math.abs(totalAvailableCredit))
									: formatCurrency(remainingAvailableCredit)
							}}
						</span>
					</div>

					<!-- Invoice Summary -->
					<!-- //// Neoffice — upstream ships Tailwind's rounded-lg everywhere. The Neoffice -->
					<!-- //// design system has its own radius scale (rounded-neo-sm/md/lg = 8/14/18px), -->
					<!-- //// so the POS sits in the same visual language as the rest of the ERP -->
					<!-- //// (87f168fe, 2026-03-20 "align POS design with Neoffice theme and improve -->
					<!-- //// customer display"). Repeated wherever a radius appears below. -->
					<div
						class="bg-white rounded-neo-md border border-gray-200 overflow-hidden flex flex-col flex-1 min-h-0"
					>
						<!-- Header -->
						<div
							:class="[
								'px-3 border-b border-gray-200 bg-gray-50',
								isCompactMode ? 'py-1.5' : 'py-2',
							]"
						>
							<div class="flex items-center justify-between">
								<h3
									:class="[
										'text-gray-900 font-semibold text-start',
										dynamicTextSize.header,
									]"
								>
									{{ __("Invoice Summary") }}
								</h3>
								<span class="text-gray-500 text-xs text-end">{{
									items.length === 1
										? __("1 item")
										: __("{0} items", [items.length])
								}}</span>
							</div>
							<!-- //// Neoffice — the customer's loyalty balance is shown next to their name. The -->
							<!-- //// cashier decides whether to offer redemption while the bill is on screen, and -->
							<!-- //// upstream gave no reason to open the customer record to find out (c057c534, -->
							<!-- //// 2026-03-19 "display loyalty points in payment dialog next to customer name"). -->
							<div
								v-if="customer"
								class="text-gray-600 text-xs mt-0.5 text-start flex items-center gap-2"
							>
								<span>{{
									customer?.customer_name || customer?.name || customer
								}}</span>
								<span
									v-if="walletInfo.loyalty_points > 0"
									class="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 font-semibold text-[10px]"
								>
									⭐ {{ walletInfo.loyalty_points.toLocaleString() }}
									{{ __("pts") }}
								</span>
							</div>
							<div
								v-else-if="requiresCustomerForPayment"
								class="text-amber-700 text-xs mt-0.5 text-start font-medium"
							>
								{{ __("Customer required for this payment method") }}
							</div>
						</div>

						<!-- Promotional offers & coupons (same entry points as cart — usable while paying) -->
						<div class="px-3 py-2 border-b border-gray-100 bg-gray-50/80 shrink-0">
							<div class="flex gap-2">
								<button
									type="button"
									@click="emit('show-offers')"
									class="relative flex-1 flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg bg-gradient-to-r from-green-50 to-emerald-50 border border-green-200 hover:border-green-400 hover:from-green-100 hover:to-emerald-100 hover:shadow-sm transition-all min-w-0 touch-manipulation active:scale-[0.98]"
									:aria-label="__('View all available offers')"
								>
									<svg
										class="w-3.5 h-3.5 text-green-600 flex-shrink-0"
										fill="none"
										stroke="currentColor"
										viewBox="0 0 24 24"
										stroke-width="2"
									>
										<path
											stroke-linecap="round"
											stroke-linejoin="round"
											d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z"
										/>
									</svg>
									<span class="text-[11px] font-bold text-green-700">{{
										__("Offers")
									}}</span>
									<span
										v-if="appliedOfferCount > 0"
										class="bg-green-600 text-white text-[9px] font-bold rounded-full px-1.5 py-0.5 flex-shrink-0 min-w-[16px] text-center"
									>
										{{ appliedOfferCount }}
									</span>
								</button>
								<button
									type="button"
									@click="emit('show-coupon')"
									class="relative flex-1 flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg bg-gradient-to-r from-purple-50 to-violet-50 border border-purple-200 hover:border-purple-400 hover:from-purple-100 hover:to-violet-100 hover:shadow-sm transition-all min-w-0 touch-manipulation active:scale-[0.98]"
									:aria-label="__('Apply coupon or gift card')"
								>
									<svg
										class="w-3.5 h-3.5 text-purple-600 flex-shrink-0"
										fill="currentColor"
										viewBox="0 0 20 20"
									>
										<path
											fill-rule="evenodd"
											d="M4 2a2 2 0 00-2 2v11a3 3 0 106 0V4a2 2 0 00-2-2H4zm1 14a1 1 0 100-2 1 1 0 000 2zm5-1.757l4.9-4.9a2 2 0 000-2.828L13.485 5.1a2 2 0 00-2.828 0L10 5.757v8.486zM16 18H9.071l6-6H16a2 2 0 012 2v2a2 2 0 01-2 2z"
											clip-rule="evenodd"
										/>
									</svg>
									<span class="text-[11px] font-bold text-purple-700">{{
										__("Coupon")
									}}</span>
								</button>
							</div>
						</div>

						<!-- Items List (scrollable, takes available space) -->
						<div
							v-if="items.length > 0"
							class="flex-1 overflow-y-auto divide-y divide-gray-100 min-h-0"
						>
							<div
								v-for="(item, index) in items"
								:key="index"
								:class="[
									'px-3 py-2 flex flex-col gap-1',
									item.is_free_item ? 'bg-green-50' : 'hover:bg-gray-50',
								]"
							>
								<!-- Main Item -->
								<div class="flex items-start justify-between gap-2">
									<div class="flex-1 min-w-0 text-start">
										<div
											:class="[
												'font-medium text-sm truncate',
												item.is_free_item
													? 'text-green-700'
													: 'text-gray-900',
											]"
										>
											{{ item.item_name || item.item_code
											}}<span
												v-if="item.is_free_item || isFullyDiscountedLine(item)"
												class="text-xs font-bold"
											>
												({{ __("Free") }})</span
											>
										</div>
										<div class="text-xs text-gray-500 mt-0.5">
											{{ formatCurrency(item.rate || item.price_list_rate) }}
											× {{ item.qty || item.quantity }}
										</div>
										<!-- //// Neoffice — the words of the package that settles the line (G11, the audit of 18.11) -->
										<div v-if="item.customer_package" class="text-xs font-semibold text-emerald-700" data-test="payment-line-package">
											{{ item.package_label || __("Settled by the package") }}
										</div>
									</div>
									<!-- //// Neoffice — its own amount, 0.00 included: the old `or` fallback read that zero as missing and showed the full price of a line a package pays (the audit of 18.11) -->
									<div class="text-sm font-semibold text-gray-900 text-end">
										{{ formatCurrency(lineAmountOf(item)) }}
									</div>
								</div>

								<!-- Free Item (same-item case: free qty attached to a paid item) -->
								<div
									v-if="!item.is_free_item && item?.free_qty > 0"
									class="flex justify-between items-center gap-2 bg-green-50 px-2 py-1 rounded border border-green-100"
								>
									<div class="flex-1 min-w-0 text-start">
										<div
											class="font-medium text-xs text-green-700 truncate flex items-center gap-1"
										>
											<svg
												class="w-3 h-3 flex-shrink-0"
												fill="currentColor"
												viewBox="0 0 20 20"
											>
												<path
													fill-rule="evenodd"
													d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
													clip-rule="evenodd"
												/>
											</svg>
											{{ item.item_name || item.item_code }} ({{
												__("Free")
											}})
										</div>
										<div
											class="text-[10px] text-green-600 mt-0.5 opacity-80 ps-4"
										>
											{{ item.free_qty }} {{ item.uom || item.stock_uom }}
										</div>
									</div>
									<div class="text-xs font-bold text-green-700 text-end">
										{{ formatCurrency(0) }}
									</div>
								</div>
							</div>
						</div>
						<!-- //// Neoffice — gray 600, was gray 400 at 1.6:1 (neoffice-maintenance#3222) -->
						<div
							v-else
							class="flex-1 px-3 py-4 text-center text-gray-600 text-sm flex items-center justify-center"
						>
							{{ __("No items") }}
						</div>

						<!-- Amounts Breakdown -->
						<div class="border-t border-gray-200 bg-gray-50 px-3 py-2 space-y-1">
							<!-- Additional Discount Row -->
							<div
								v-if="settingsStore.allowAdditionalDiscount"
								class="pb-1.5 mb-1 border-b border-dashed border-orange-200"
							>
								<!-- //// Neoffice — the banner and checkbox below let the cashier override a transaction -->
								<!-- //// pricing rule for one ticket. The rule drives a header discount that the next offer -->
								<!-- //// recompute would clobber, so a manual amount could not survive; checking the box -->
								<!-- //// bypasses the rule, unchecking re-applies it at once (4d61216b, 2026-07-09). -->
								<!-- //// per-ticket override of an automatic transaction-rule discount — feature b -->
								<div
									v-if="
										cartStore.ruleHeaderDiscount > 0 ||
										cartStore.bypassRuleDiscount
									"
									class="flex items-center justify-between gap-2 mb-2 p-1.5 rounded-lg bg-amber-50 border border-amber-200"
								>
									<span
										class="text-[11px] font-medium text-amber-800 min-w-0 truncate"
									>
										<!-- //// Neoffice — the two msgids below were written in French (RULE: source files -->
										<!-- //// are English, the French lives in locale/fr.po). Displayed text unchanged. -->
										<template v-if="cartStore.bypassRuleDiscount">{{
											__("Pricing rule bypassed (manual discount)")
										}}</template>
										<template v-else>{{
											__("Rule discount: -{0}", [
												formatCurrency(cartStore.ruleHeaderDiscount),
											])
										}}</template>
									</span>
									<label
										class="flex items-center gap-1 text-[11px] font-semibold text-amber-800 cursor-pointer flex-shrink-0"
									>
										<input
											type="checkbox"
											:checked="cartStore.bypassRuleDiscount"
											@change="onToggleBypassRule($event.target.checked)"
											class="w-3.5 h-3.5 accent-orange-500"
										/>
										<!-- //// Neoffice — msgid was the French "Modifier", a word that is also English and -->
										<!-- //// already means something else in this app (an item modifier). Displayed text -->
										<!-- //// unchanged: "Override" is translated "Modifier" in fr.po. -->
										{{ __("Override") }}
									</label>
								</div>
								<!-- Label with calculated amount -->
								<div class="flex items-center justify-between gap-2 mb-1.5">
									<div class="flex items-center gap-1.5 min-w-0">
										<svg
											class="w-3.5 h-3.5 text-orange-600 flex-shrink-0"
											fill="none"
											stroke="currentColor"
											viewBox="0 0 24 24"
										>
											<path
												stroke-linecap="round"
												stroke-linejoin="round"
												stroke-width="2"
												d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z"
											/>
										</svg>
										<!-- //// Neoffice — with a gift card on the ticket the field is what the card pays, and says so (neoffice-maintenance#4340) -->
										<span class="text-xs font-medium text-orange-700" data-testid="payment-discount-label">{{
											cartStore.couponIsACard ? __("Gift Card") : __("Additional Discount")
										}}</span>
									</div>
									<span
										v-if="localAdditionalDiscount > 0"
										class="text-xs font-bold text-[#0f7a4a]"
									>
										-{{ formatCurrency(calculatedAdditionalDiscount) }}
									</span>
								</div>
								<!-- Grid: 1/2 Counter Input, 1/4 Percentage, 1/4 Amount -->
								<div class="grid grid-cols-4 gap-1.5">
									<!-- Counter Input (2/4 = 1/2) -->
									<div
										class="col-span-2 flex items-center border border-orange-300 rounded-lg bg-white overflow-hidden"
									>
										<!-- Decrement Button -->
										<button
											@click="decrementDiscount"
											:disabled="localAdditionalDiscount <= 0"
											class="h-9 w-9 flex items-center justify-center text-orange-600 hover:bg-orange-50 disabled:text-gray-300 disabled:hover:bg-transparent transition-colors flex-shrink-0"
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
													d="M20 12H4"
												/>
											</svg>
										</button>
										<!-- Input -->
										<input
											type="number"
											v-model.number="localAdditionalDiscount"
											@input="handleAdditionalDiscountChange"
											:placeholder="
												additionalDiscountType === 'percentage'
													? '0'
													: '0.00'
											"
											min="0"
											:max="
												additionalDiscountType === 'percentage'
													? 100
													: invoiceDiscountBase
											"
											step="1"
											class="flex-1 h-9 px-1 text-sm font-semibold text-center bg-transparent border-none focus:outline-none focus:ring-0 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
										/>
										<!-- Increment Button -->
										<button
											@click="incrementDiscount"
											class="h-9 w-9 flex items-center justify-center text-orange-600 hover:bg-orange-50 transition-colors flex-shrink-0"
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
									<!-- Percentage Button (1/4) -->
									<!-- //// Neoffice — not for a gift card: it pays an amount -->
									<button
										v-if="!cartStore.couponIsACard"
										@click="
											additionalDiscountType = 'percentage';
											handleAdditionalDiscountTypeChange();
										"
										:class="[
											'h-9 rounded-lg text-sm font-bold transition-colors',
											additionalDiscountType === 'percentage'
												? 'bg-orange-700 text-white' /* //// Neoffice — white on orange 700, was 500 at 3.2:1 (neoffice-maintenance#3222) */
												: 'bg-white text-orange-600 border border-orange-300 hover:bg-orange-50',
										]"
									>
										%
									</button>
									<!-- Amount Button (1/4) -->
									<button
										@click="
											additionalDiscountType = 'amount';
											handleAdditionalDiscountTypeChange();
										"
										:class="[
											'h-9 rounded-lg text-sm font-bold transition-colors',
											additionalDiscountType === 'amount'
												? 'bg-orange-700 text-white' /* //// Neoffice — white on orange 700, was 500 at 3.2:1 (neoffice-maintenance#3222) */
												: 'bg-white text-orange-600 border border-orange-300 hover:bg-orange-50',
										]"
									>
										{{ currencySymbol }}
									</button>
								</div>
								<!-- D-R2-14: an invoice discount is never combined with F&F; say so as it is entered -->
								<p
									v-if="fnfDiscountConflict"
									class="mt-1.5 text-[11px] leading-snug text-amber-700"
									role="status"
									aria-live="polite"
									data-testid="fnf-invoice-discount-conflict"
								>
									{{ fnfDiscountConflict }}
								</p>
							</div>
							<!-- Subtotal -->
							<div class="flex items-center justify-between text-sm">
								<span class="text-gray-600 text-start">{{ __("Subtotal") }}</span>
								<span class="font-medium text-gray-900 text-end">{{
									formatCurrency(subtotal)
								}}</span>
							</div>
							<!-- Tax -->
							<div
								v-if="taxAmount > 0"
								class="flex items-center justify-between text-sm"
							>
								<span class="text-gray-600 text-start">{{ __("Tax") }}</span>
								<span class="font-medium text-gray-900 text-end">{{
									formatCurrency(taxAmount)
								}}</span>
							</div>
							<!-- Discount (shows the calculated additional discount amount) -->
							<!-- //// Neoffice — without what a gift card pays, on its own line below: it adds up with an offer on the whole ticket (neoffice-maintenance#4340, 29.12.2026) -->
							<div v-if="takenByTheHouse(ofTheCard, discountAmount) > 0" class="flex items-center justify-between text-sm">
								<span class="text-gray-600 text-start">{{ __("Discount") }}</span>
								<span class="font-medium text-[#0f7a4a] text-end">-{{ formatCurrency(takenByTheHouse(ofTheCard, discountAmount)) }}</span>
							</div>
							<div v-if="paidByCard(ofTheCard)" class="flex items-center justify-between text-sm" data-testid="payment-gift-card">
								<span class="text-gray-600 text-start">{{ __("Gift Card") }}</span>
								<span class="font-medium text-gray-900 text-end">-{{ formatCurrency(paidByCard(ofTheCard)) }}</span>
							</div>
							<!-- Rounding (POS Profile rounds the total, D-5) -->
							<div
								v-if="hasRounding"
								class="flex items-center justify-between text-sm"
								data-testid="payment-rounding-adjustment"
							>
								<span class="text-gray-600 text-start">{{ __("Rounding Adjustment") }}</span>
								<span class="font-medium text-gray-900 text-end" dir="ltr">{{
									formatCurrency(roundingAdjustment)
								}}</span>
							</div>
							<!-- Grand Total -->
							<div
								class="flex items-center justify-between pt-2 mt-1 border-t border-gray-300"
							>
								<span
									:class="[
										'font-bold text-gray-900 text-start',
										isCompactMode ? 'text-sm' : 'text-base',
									]"
									>{{ hasRounding ? __("Rounded Total") : __("Grand Total") }}</span
								>
								<span
									:class="[
										'font-bold text-gray-900 text-end',
										dynamicTextSize.grandTotal,
									]"
									>{{ formatCurrency(grandTotal) }}</span
								>
							</div>
						</div>

						<!-- //// Neoffice — the payments typed so far, one slim row each: a cash one can be taken back before the ticket is closed (the amount is then to pay again, in cash or with a card or TWINT), one a terminal captured is locked (NeoResto lot 1, product owner, 05.11.2026) -->
						<PaymentEntries :entries="paymentEntries" :format="formatCurrency" @remove="takeBackPayment" />

						<!-- Payment Status - Two Equal Halves -->
						<div class="border-t border-gray-200">
							<div class="grid grid-cols-2 divide-x divide-gray-200">
								<!-- Paid (Left Half) -->
								<div
									:class="[
										'bg-blue-50 text-center',
										isCompactMode ? 'p-2' : 'p-3',
									]"
								>
									<div
										class="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1"
									>
										{{ __("Paid") }}
									</div>
									<div
										:class="[
											'font-bold text-blue-600',
											dynamicTextSize.amount,
										]"
									>
										{{ formatCurrency(totalPaid) }}
									</div>
								</div>
								<!-- Remaining / Change (Right Half) -->
								<div
									v-if="remainingAmount > 0 && !applyWriteOff"
									:class="[
										'bg-orange-50 text-center',
										isCompactMode ? 'p-2' : 'p-3',
									]"
								>
									<div
										class="text-xs font-medium text-orange-600 uppercase tracking-wide mb-1"
									>
										{{ __("Remaining") }}
									</div>
									<div
										:class="[
											'font-bold text-orange-600',
											dynamicTextSize.amount,
										]"
									>
										{{ formatCurrency(remainingAmount) }}
									</div>
								</div>
								<!-- Write-off Applied -->
								<div
									v-else-if="applyWriteOff && canWriteOff"
									:class="[
										'bg-purple-50 text-center',
										isCompactMode ? 'p-2' : 'p-3',
									]"
								>
									<div
										class="text-xs font-medium text-purple-600 uppercase tracking-wide mb-1"
									>
										{{ __("Write Off") }}
									</div>
									<div
										:class="[
											'font-bold text-purple-600',
											dynamicTextSize.amount,
										]"
									>
										{{ formatCurrency(writeOffAmount) }}
									</div>
								</div>
								<!-- //// Neoffice — what the customer paid online beyond the sale: said as it is, never offered as change; it stays on her account as a credit of hers (the salon's choice, 19.11.2026). -->
								<div
									v-else-if="onlineSurplus > 0"
									data-test="payment-online-surplus"
									:class="[
										'bg-blue-50 text-center',
										isCompactMode ? 'p-2' : 'p-3',
									]"
								>
									<!-- //// Neoffice — blue: an information, not a refusal; the surplus is kept as her credit. -->
									<div
										class="text-xs font-medium text-blue-600 uppercase tracking-wide mb-1"
									>
										{{ __("Overpaid online") }}
									</div>
									<!-- //// Neoffice — the amount, in the same tone. -->
									<div
										:class="['font-bold text-blue-600', dynamicTextSize.amount]"
									>
										{{ formatCurrency(onlineSurplus) }}
									</div>
									<!-- //// Neoffice — what becomes of it (the salon's choice, 19.11.2026): it goes back on the card that paid; the cashier keeps it as her credit only when she asks; never cash change. -->
									<div class="mt-1 text-[11px] text-blue-700" data-test="payment-online-surplus-text">
										{{ keepOnlineSurplusAsCredit
											? __("She paid more online than the sale is worth: at her request, the difference stays on her account as a credit.")
											: __("She paid more online than the sale is worth: the difference goes back to her on the card that paid. It is not change to hand back in cash.") }}
									</div>
									<!-- //// Neoffice — the choice: back on her card (by default), or kept as a credit when she asks. -->
									<label class="mt-1.5 flex items-center justify-center gap-2 text-[11px] text-blue-800">
										<input
											type="checkbox"
											data-test="payment-online-surplus-keep"
											v-model="keepOnlineSurplusAsCredit"
											class="rounded border-blue-400"
										/>
										{{ __("She asks to keep it as a credit") }}
									</label>
								</div>
								<!-- //// Neoffice — restaurant tips. Upstream POSNext is a retail POS: any overpayment -->
								<!-- //// is change to hand back. In a restaurant the overpayment is usually a tip, so -->
								<!-- //// when tips are enabled we show it as a tip (with a way to decline) instead of -->
								<!-- //// silently opening the drawer for change. Swiss accounting: the tip is booked on -->
								<!-- //// a transit account, not revenue (a750c5e3, 2026-03-23 "add tip/pourboire -->
								<!-- //// management for restaurant module"). -->
								<!-- Tip detection: show tip instead of change when restaurant tips enabled -->
								<div
									v-else-if="
										changeAmount > 0 && allowsOverpayment && showTipDetection
									"
									:class="[
										'bg-amber-50 text-center',
										isCompactMode ? 'p-2' : 'p-3',
									]"
								>
									<div
										class="text-xs font-medium text-amber-600 uppercase tracking-wide mb-1"
									>
										{{ __("Tip") }}
									</div>
									<div
										:class="[
											'font-bold text-amber-600',
											dynamicTextSize.amount,
										]"
									>
										{{ formatCurrency(tipAmount) }}
									</div>
									<div class="flex justify-center gap-2 mt-1">
										<button
											@click="tipAmount = 0"
											class="text-[10px] text-gray-500 hover:text-gray-700 underline"
										>
											{{ __("No tip") }}
										</button>
									</div>
								</div>
								<!-- Regular change (no tip or tip declined) -->
								<div
									v-else-if="changeAmount > 0 && allowsOverpayment"
									:class="[
										'bg-green-50 text-center',
										isCompactMode ? 'p-2' : 'p-3',
									]"
								>
									<div
										class="text-xs font-medium text-green-600 uppercase tracking-wide mb-1"
									>
										{{ __("Change Due") }}
									</div>
									<!-- //// Neoffice — the change shown must exclude what the customer left as a tip, and -->
									<!-- //// change can be converted to a tip in one tap when the customer says 'keep it' -->
									<!-- //// (a750c5e3, 2026-03-23 "add tip/pourboire management for restaurant module"). -->
									<div
										:class="[
											'font-bold text-green-600',
											dynamicTextSize.amount,
										]"
									>
										<!-- //// Neoffice — feat: add tip/pourboire management for restaurant module (a750c5e3, 2026-03-23). -->
										{{ formatCurrency(changeAmount - tipAmount) }}
									</div>
									<!-- //// Neoffice — the button is offered wherever the till takes tips, a shop till as well (see tipsAvailable) -->
									<div v-if="tipsAvailable" class="mt-1">
										<button
											@click="tipAmount = changeAmount"
											class="text-[10px] text-amber-600 hover:text-amber-800 underline"
										>
											{{ __("Convert to tip") }}
										</button>
									</div>
								</div>
								<!-- Exact Amount Warning (when overpayment not allowed) -->
								<div
									v-else-if="changeAmount > 0 && !allowsOverpayment"
									:class="[
										'bg-red-50 text-center',
										isCompactMode ? 'p-2' : 'p-3',
									]"
								>
									<div
										class="text-xs font-medium text-red-600 uppercase tracking-wide mb-1"
									>
										{{ __("Overpayment") }}
									</div>
									<div
										:class="['font-bold text-red-600', dynamicTextSize.amount]"
									>
										{{ formatCurrency(changeAmount) }}
									</div>
								</div>
								<div
									v-else
									:class="[
										'bg-green-50 flex flex-col items-center justify-center',
										isCompactMode ? 'p-2' : 'p-3',
									]"
								>
									<svg
										class="w-5 h-5 text-green-600 mb-1"
										fill="currentColor"
										viewBox="0 0 20 20"
									>
										<path
											fill-rule="evenodd"
											d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
											clip-rule="evenodd"
										/>
									</svg>
									<span
										:class="['font-bold text-green-600', dynamicTextSize.body]"
										>{{ __("Fully Paid") }}</span
									>
								</div>
							</div>
						</div>

						<!-- Write-Off Toggle -->
						<div
							v-if="canWriteOff"
							class="border-t border-gray-200 px-4 py-3 bg-white"
						>
							<div class="flex items-center justify-between mb-1.5">
								<span
									class="text-xs font-medium text-gray-500 uppercase tracking-wider"
									>{{ __("Write Off") }}</span
								>
								<!-- //// Neoffice — gray 600 (the design system's secondary text), not gray 400 at 1.6:1, on the informative texts of the window (neoffice-maintenance#3222) -->
								<span class="text-xs text-gray-600"
									>{{ __("Max") }}: {{ formatCurrency(writeOffLimit) }}</span
								>
							</div>
							<!-- //// Neoffice — same Neoffice radius token swap, rounded-lg → rounded-neo-* (87f168fe). -->
							<div
								class="relative h-12 rounded-neo-md overflow-hidden select-none cursor-pointer border"
								:class="
									applyWriteOff
										? 'bg-teal-500 border-teal-500'
										: 'bg-gray-100 border-gray-200'
								"
								@click="applyWriteOff = !applyWriteOff"
								style="transition: all 0.25s ease"
							>
								<!-- Center Text -->
								<div
									class="absolute inset-0 flex items-center justify-center z-10"
								>
									<span
										class="text-base font-semibold tracking-wide"
										:class="applyWriteOff ? 'text-white' : 'text-gray-700'"
									>
										{{ formatCurrency(remainingAmount) }}
									</span>
								</div>

								<!-- Toggle Handle -->
								<div
									class="absolute top-1.5 bottom-1.5 w-11 rounded-md flex items-center justify-center z-20 bg-white border border-gray-200"
									:style="{
										left: applyWriteOff ? 'calc(100% - 3rem)' : '0.375rem',
										transition: 'left 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
										boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
									}"
								>
									<svg
										v-if="applyWriteOff"
										class="w-5 h-5 text-teal-500"
										fill="currentColor"
										viewBox="0 0 20 20"
									>
										<path
											fill-rule="evenodd"
											d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
											clip-rule="evenodd"
										/>
									</svg>
									<svg
										v-else
										class="w-5 h-5 text-gray-400"
										fill="none"
										stroke="currentColor"
										viewBox="0 0 24 24"
									>
										<path
											stroke-linecap="round"
											stroke-linejoin="round"
											stroke-width="2"
											d="M9 5l7 7-7 7"
										/>
									</svg>
								</div>
							</div>
						</div>
					</div>
				</div>
				<!-- End Left Column -->

				<!-- Right Column (3/5): Payment Methods + Quick Amounts + Numpad -->
				<!-- //// Neoffice — same Neoffice radius token swap, rounded-lg → rounded-neo-* (87f168fe). -->
				<!-- //// Neoffice — on a desktop the right column keeps within the dialog's height and scrolls inside, its main button pinned under the scroll (maintenance#1976): at 1366 × 768 « Exact cash » lay under the bottom of the window. Its measured height (rightColumnMinHeight) holds within that height. -->
				<div
					ref="rightColumnRef"
					:class="[
						'lg:col-span-3 bg-gray-50 rounded-neo-md border border-gray-200 flex flex-col lg:min-h-0',
						isSmallMobile ? 'p-1.5' : 'p-2 lg:p-3',
					]"
					:style="isMobileView ? {} : rightColumnBounds"
				>
					<!-- //// Neoffice — the scrolling part of the right column (maintenance#1976): everything above its action buttons -->
					<div :class="isMobileView ? 'contents' : 'flex-1 min-h-0 overflow-y-auto'" data-test="payment-right-scroll">
					<!-- //// Neoffice — the customer HAS been charged but the sale is not
					     booked yet. This must stay on screen the whole time: the money
					     used to be invisible the moment the terminal dialog closed. -->
					<div
						v-if="cartStore.collectedUnbookedTotal > 0 && remainingAmount > 0"
						class="mb-2 flex items-start gap-2 rounded-lg border-2 border-amber-300 bg-amber-50 px-3 py-2"
					>
						<span class="text-base leading-none mt-0.5">⚠️</span>
						<div class="text-xs text-amber-900 leading-snug">
							<div class="font-bold">
								{{
									__("{0} already charged to the customer", [
										formatCurrency(cartStore.collectedUnbookedTotal),
									])
								}}
							</div>
							<div>
								{{
									__(
										"The sale is not recorded yet — {0} left to collect. Do not close without finishing.",
										[formatCurrency(remainingAmount)]
									)
								}}
							</div>
						</div>
					</div>

					<!-- Payment Methods -->
					<div :class="isSmallMobile ? 'mb-1' : 'mb-1.5 lg:mb-3'">
						<!-- //// Neoffice — on a desktop the « Payment Method » title is gone (the buttons say what they are) and the row is not drawn when it holds nothing: the clear-all button when a payment was added, the « Split » button for a method that has no « To collect » line (asked on 2026-12-21, board explorations/cash-window-one-line, idea B). -->
						<div
							:class="[
								'flex items-center justify-between',
								isSmallMobile ? 'mb-0.5' : 'mb-1 lg:mb-2',
								paymentHeadIsEmptyOnDesktop && 'lg:hidden',
							]"
						>
							<!-- //// Neoffice — the title is for a phone and a tablet only (see the note above the row). -->
							<div
								:class="[
									'text-start font-semibold text-gray-500 uppercase tracking-wide lg:hidden',
									isSmallMobile ? 'text-[10px]' : 'text-xs',
								]"
							>
								{{ __("Payment Method") }}
							</div>
							<!-- //// Neoffice — the split choices wait behind this one button, closed by default, on a row that is there anyway (maintenance#2663): in a restaurant, with a customer who holds loyalty points, the split block's title, subtitle and ÷2 ÷3 ÷4 N row pushed the numpad under the right column's scroll at 1366 × 768. A running split is not behind it (see the split block below), and it gives way to that split. -->
							<!-- //// Neoffice — while the cash block is drawn, « Split » stands on its « To collect » line (CashPartChoice.vue): never both. -->
							<button
								v-if="restaurantStore?.isEnabled && !splitMode && !showCashBlock"
								type="button"
								data-test="split-toggle"
								@click="splitChoicesOpen = !splitChoicesOpen"
								:aria-expanded="splitChoicesOpen"
								:title="__('Split the bill between multiple people')"
								:class="[
									'ms-auto me-1 font-medium rounded-lg border transition-colors',
									isSmallMobile ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-xs',
									splitChoicesOpen
										? 'border-blue-400 bg-blue-50 text-blue-700'
										: 'border-gray-200 bg-white text-gray-600 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700',
								]"
							>
								<!-- //// Neoffice — under its own context: the bare « Split » is another catalogue's « Scindé » (maintenance#2663) -->
								{{ __("Split", null, "Split the bill") }}
							</button>
							<!-- Clear All Payments Button -->
							<button
								v-if="paymentEntries.length > 0"
								@click="clearAll"
								:class="[
									'text-red-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors',
									isSmallMobile ? 'p-1' : 'p-1.5',
								]"
								:title="__('Clear all payments')"
							>
								<svg
									:class="isSmallMobile ? 'w-4 h-4' : 'w-5 h-5'"
									fill="none"
									stroke="currentColor"
									viewBox="0 0 24 24"
								>
									<path
										stroke-linecap="round"
										stroke-linejoin="round"
										stroke-width="2"
										d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
									/>
								</svg>
							</button>
						</div>
						<div v-if="loadingPaymentMethods" class="flex items-center gap-2">
							<div
								:class="[
									'animate-spin rounded-full border-b-2 border-blue-500',
									isSmallMobile ? 'h-4 w-4' : 'h-5 w-5',
								]"
							></div>
							<span
								:class="['text-gray-500', isSmallMobile ? 'text-xs' : 'text-sm']"
								>{{ __("Loading...") }}</span
							>
						</div>
						<div
							v-else-if="filteredPaymentMethods.length > 0"
							:class="[
								'flex flex-wrap',
								isSmallMobile ? 'gap-1' : 'gap-1.5 lg:gap-2',
							]"
						>
							<!-- //// Neoffice — same Neoffice radius token swap, rounded-lg → rounded-neo-* (87f168fe). -->
							<button
								v-for="method in filteredPaymentMethods"
								:key="method.mode_of_payment"
								@pointerdown="onPaymentMethodDown(method, $event)"
								@pointerup="onPaymentMethodUp(method)"
								@pointerleave="onPaymentMethodCancel"
								@pointercancel="onPaymentMethodCancel"
								:disabled="
									isWalletPaymentMethod(method.mode_of_payment) &&
									availableWalletBalance <= 0 &&
									getMethodTotal(method.mode_of_payment) === 0
								"
								:class="[
									'inline-flex items-center rounded-neo-md border-2 transition-all font-medium select-none touch-none',
									isSmallMobile
										? 'gap-0.5 px-1.5 h-7 text-[10px]'
										: 'gap-1 lg:gap-2 px-2.5 lg:px-4 h-8 text-xs lg:h-11 lg:text-sm',
									lastSelectedMethod?.mode_of_payment === method.mode_of_payment
										? isWalletPaymentMethod(method.mode_of_payment)
											? 'border-amber-500 bg-amber-50 text-amber-700'
											: 'border-blue-500 bg-blue-50 text-blue-700'
										: isWalletPaymentMethod(method.mode_of_payment)
										? availableWalletBalance > 0
											? 'border-amber-300 bg-amber-50 hover:border-amber-500 hover:bg-amber-100 text-amber-700'
											: 'border-gray-200 bg-gray-100 text-gray-400 cursor-not-allowed opacity-60'
										: 'border-gray-200 bg-white hover:border-blue-400 hover:bg-blue-50 text-gray-700',
								]"
							>
								<FeatherIcon
									:name="
										isWalletPaymentMethod(method.mode_of_payment)
											? 'gift'
											: paymentFeatherIcon(method)
									"
									:class="isSmallMobile ? 'w-3 h-3' : 'w-4 h-4 lg:w-5 lg:h-5'"
								/>
								<!-- //// Neoffice — the name of a method in another currency is written whole on a phone: cut, it no longer says which one (asked on 2026-12-21) -->
								<span class="truncate" :class="method.currency ? '' : 'max-w-[80px] lg:max-w-none'">{{
									__(method.mode_of_payment)
								}}</span>
								<!-- Wallet Balance Badge -->
								<span
									v-if="
										isWalletPaymentMethod(method.mode_of_payment) &&
										walletInfo.wallet_enabled
									"
									:class="[
										'font-bold rounded',
										isSmallMobile
											? 'text-[8px] px-1 py-0.5'
											: 'text-[10px] px-1.5 py-0.5',
										availableWalletBalance > 0
											? 'text-amber-700 bg-amber-100'
											: 'text-gray-500 bg-gray-200',
									]"
								>
									{{ formatCurrency(availableWalletBalance) }}
									<span v-if="walletInfo.balance_points" class="ms-0.5">
										({{ walletInfo.balance_points }} {{ __("pts") }})
									</span>
								</span>
								<!-- //// Neoffice — offline, a card/TWINT method can only be
								     recorded, never charged. Say it on the button itself: a
								     toast is gone in three seconds, this stays visible. -->
								<span
									v-if="isManualOnlyOffline(method.mode_of_payment)"
									:class="[
										'font-bold rounded bg-amber-100 text-amber-700',
										isSmallMobile
											? 'text-[8px] px-1 py-0.5'
											: 'text-[10px] px-1.5 py-0.5',
									]"
								>
									{{ __("manual") }}
								</span>
								<!-- Payment Amount Badge -->
								<span
									v-if="getMethodTotal(method.mode_of_payment) > 0"
									:class="[
										'font-bold rounded',
										isSmallMobile
											? 'text-[8px] px-0.5 py-0.5'
											: 'text-xs px-1 py-0.5',
										isWalletPaymentMethod(method.mode_of_payment)
											? 'text-amber-600 bg-amber-200'
											: 'text-blue-600 bg-blue-100',
									]"
								>
									{{ formatCurrency(getMethodTotal(method.mode_of_payment)) }}
								</span>
							</button>
							<!-- Credit Balance as Payment Method -->
							<!-- //// Neoffice — same Neoffice radius token swap, rounded-lg → rounded-neo-* (87f168fe). -->
							<button
								v-if="
									customerCreditEnabled &&
									(remainingAvailableCredit > 0 ||
										getMethodTotal('Customer Credit') > 0)
								"
								@click="applyCustomerCredit"
								:disabled="remainingAmount === 0 || remainingAvailableCredit === 0"
								:class="[
									'inline-flex items-center rounded-neo-md border-2 transition-all font-medium',
									isSmallMobile
										? 'gap-0.5 px-1.5 h-7 text-[10px]'
										: 'gap-1 lg:gap-2 px-2.5 lg:px-4 h-8 text-xs lg:h-11 lg:text-sm',
									remainingAmount === 0 || remainingAvailableCredit === 0
										? 'opacity-50 cursor-not-allowed'
										: 'cursor-pointer',
									getMethodTotal('Customer Credit') > 0
										? 'border-emerald-500 bg-emerald-50 text-emerald-700'
										: 'border-emerald-300 bg-emerald-50 hover:border-emerald-500 hover:bg-emerald-100 text-emerald-700',
								]"
							>
								<FeatherIcon
									name="credit-card"
									:class="isSmallMobile ? 'w-3 h-3' : 'w-4 h-4 lg:w-5 lg:h-5'"
								/>
								<span class="truncate">{{ __("Credit Balance") }}</span>
								<span
									v-if="getMethodTotal('Customer Credit') > 0"
									:class="[
										'font-bold text-emerald-600 bg-emerald-100 rounded',
										isSmallMobile
											? 'text-[8px] px-0.5 py-0.5'
											: 'text-xs px-1 py-0.5',
									]"
								>
									{{ formatCurrency(getMethodTotal("Customer Credit")) }}
								</span>
							</button>

							<!-- Receivable Accounts: pick the account that holds the unpaid balance
							     (the invoice's debit_to). Tender cash for the paid part; the rest
							     stays outstanding on this account. -->
							<template v-if="receivableAccounts.length > 0">
								<!-- Divider: a full-width line forces a wrap, then the AR accounts -->
								<div class="w-full border-t border-gray-200 my-0.5"></div>
								<button
									v-for="acc in receivableAccounts"
									:key="acc.name"
									@click="toggleReceivableAccount(acc)"
									:class="[
										'inline-flex items-center rounded-lg border-2 transition-all font-medium select-none',
										isSmallMobile
											? 'gap-0.5 px-1.5 h-7 text-[10px]'
											: 'gap-1 lg:gap-2 px-2.5 lg:px-4 h-8 text-xs lg:h-11 lg:text-sm',
										selectedReceivableAccount === acc.name
											? 'border-blue-500 bg-blue-50 text-blue-700'
											: 'border-gray-200 bg-white hover:border-blue-400 hover:bg-blue-50 text-gray-700',
									]"
								>
									<FeatherIcon
										name="file-text"
										:class="
											isSmallMobile ? 'w-3 h-3' : 'w-4 h-4 lg:w-5 lg:h-5'
										"
									/>
									<span class="truncate max-w-[80px] lg:max-w-none">{{
										__(acc.account_name || acc.name)
									}}</span>
									<!-- Amount that will stay outstanding on this account -->
									<span
										v-if="selectedReceivableAccount === acc.name"
										:class="[
											'font-bold text-blue-600 bg-blue-100 rounded',
											isSmallMobile
												? 'text-[8px] px-0.5 py-0.5'
												: 'text-xs px-1 py-0.5',
										]"
									>
										{{ formatCurrency(remainingAmount) }}
									</span>
								</button>
							</template>
						</div>
						<div
							v-else
							:class="['text-gray-500', isSmallMobile ? 'text-xs' : 'text-sm']"
						>
							{{ __("No payment methods available") }}
						</div>

						<!-- Exact Amount Mode Info Banner -->
						<div
							v-if="
								isExactAmountModeActive &&
								paymentEntries.length > 0 &&
								hasNonCashPayment
							"
							:class="[
								'mt-2 p-2 rounded-lg border',
								!isExactAmountValid
									? 'bg-red-50 border-red-200'
									: 'bg-green-50 border-green-200',
							]"
						>
							<div class="flex items-center gap-2">
								<svg
									v-if="!isExactAmountValid"
									class="w-4 h-4 flex-shrink-0 text-red-500"
									fill="currentColor"
									viewBox="0 0 20 20"
								>
									<path
										fill-rule="evenodd"
										d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z"
										clip-rule="evenodd"
									/>
								</svg>
								<svg
									v-else
									class="w-4 h-4 flex-shrink-0 text-green-500"
									fill="currentColor"
									viewBox="0 0 20 20"
								>
									<path
										fill-rule="evenodd"
										d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
										clip-rule="evenodd"
									/>
								</svg>
								<span
									:class="[
										'text-xs font-medium',
										!isExactAmountValid ? 'text-red-700' : 'text-green-700',
									]"
								>
									{{
										!isExactAmountValid
											? __("Total must equal invoice amount")
											: __("Payment amount is correct")
									}}
								</span>
							</div>
						</div>
					</div>

					<!-- //// Neoffice — two blocks upstream has no equivalent for. -->
					<!-- //// (1) Split payment (restaurant only): a table pays in several hands, so the -->
					<!-- //// bill is divided ÷2/÷3/÷4/N, the per-person share is computed on what is LEFT -->
					<!-- //// (not on the original total), is adjustable by ±1 CHF or typed, is rounded to -->
					<!-- //// the Swiss 5-centime step, and the last person pays the exact remainder — so -->
					<!-- //// the sum can never drift off the bill (2a539d5a + 9f7b70f0 + 287b501d + -->
					<!-- //// c9b94ce9, 2026-03-24 "split payment bar", "adjustable split amount", -->
					<!-- //// "editable split amount, Swiss 5-centime rounding"). -->
					<!-- //// (2) Loyalty redemption: ERPNext holds the loyalty programme, but upstream's -->
					<!-- //// POS could not spend the points at the till — the customer had to be credited -->
					<!-- //// afterwards by hand (104959e6 + 64604eda, 2026-03-19 "native loyalty points -->
					<!-- //// redemption in POS payment dialog", "custom amount input"). -->
					<!-- Split Payment (restaurant mode) -->
					<!-- //// Neoffice — the block takes no height until the « Split » button of the Payment Method row is opened or a split runs (maintenance#2663): its title and subtitle (now that button's label and tooltip) and the ÷2 ÷3 ÷4 N row, always drawn, pushed the numpad under the right column's scroll at 1366 × 768 for a customer with loyalty points. The running split below is drawn as it was. -->
					<!-- //// Neoffice — the cash block carries its own split on its « To collect » line (idea B of 2026-12-21): this block is for the other methods. -->
					<div
						v-if="restaurantStore?.isEnabled && !showCashBlock && (splitMode || splitChoicesOpen)"
						:class="isCompactMode ? 'mb-2' : 'mb-3'"
					>
						<!-- //// Neoffice — the « Split Payment » title is gone: the « Split » button of the Payment Method row says it (maintenance#2663) -->
						<!-- Split inactive: show split buttons -->
						<div v-if="!splitMode">
							<!-- //// Neoffice — the subtitle is gone too: it is the « Split » button's tooltip (maintenance#2663) -->
							<div class="flex items-center gap-1.5">
								<button
									v-for="n in [2, 3, 4]"
									:key="n"
									@click="activateSplit(n)"
									class="px-3 py-1.5 text-sm font-medium rounded-lg border border-gray-200 bg-white hover:border-blue-400 hover:bg-blue-50 text-gray-600 hover:text-blue-700 transition-colors"
								>
									÷{{ n }}
								</button>
								<input
									type="number"
									min="2"
									max="20"
									:placeholder="__('N')"
									@change="
										$event.target.value >= 2 &&
											activateSplit(+$event.target.value);
										$event.target.value = '';
									"
									class="w-12 px-2 py-1.5 text-sm text-center border border-gray-200 rounded-lg focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
								/>
							</div>
						</div>
						<!-- Split active: show current person info with adjustable amount -->
						<div v-else class="bg-blue-50 rounded-lg border border-blue-200 p-2.5">
							<div class="flex justify-between items-center mb-1.5">
								<div class="flex items-center gap-3">
									<span class="text-lg font-bold text-blue-700"
										>{{ splitPaymentIndex + 1 }}/{{ splitCount }}</span
									>
									<!-- Adjustable split amount: - amount + (click amount to edit) -->
									<div class="flex items-center gap-1">
										<button
											@click="adjustSplitAmount(-1)"
											class="w-7 h-7 flex items-center justify-center rounded-md border border-blue-300 text-blue-600 hover:bg-blue-100 text-sm font-bold"
										>
											−
										</button>
										<input
											v-if="editingSplitAmount"
											type="number"
											step="0.05"
											min="0.05"
											:value="splitAmount"
											@blur="onSplitAmountEdit($event)"
											@keyup.enter="onSplitAmountEdit($event)"
											class="w-20 text-sm font-bold text-blue-700 text-center border border-blue-400 rounded-md px-1 py-0.5 focus:ring-1 focus:ring-blue-500"
											autofocus
										/>
										<button
											v-else
											@click="editingSplitAmount = true"
											class="text-sm font-bold text-blue-700 min-w-[70px] text-center hover:bg-blue-100 rounded-md px-1 py-0.5 cursor-text transition-colors"
										>
											{{ formatCurrency(splitAmount) }}
										</button>
										<button
											@click="adjustSplitAmount(1)"
											class="w-7 h-7 flex items-center justify-center rounded-md border border-blue-300 text-blue-600 hover:bg-blue-100 text-sm font-bold"
										>
											+
										</button>
									</div>
									<span class="text-[10px] text-blue-400"
										>/ {{ __("person") }}</span
									>
								</div>
								<!-- //// Neoffice — gray 600, was gray 400 at 1.6:1 (neoffice-maintenance#3222) -->
								<button
									@click="deactivateSplit"
									class="text-xs text-gray-600 hover:text-red-500 transition-colors"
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
											d="M6 18L18 6M6 6l12 12"
										/>
									</svg>
								</button>
							</div>
							<div class="h-1.5 bg-blue-200 rounded-full">
								<div
									class="h-1.5 bg-blue-600 rounded-full transition-all duration-300"
									:style="{
										width: (splitPaymentIndex / splitCount) * 100 + '%',
									}"
								></div>
							</div>
						</div>
					</div>

					<!-- Loyalty Points Redemption -->
					<!-- //// Neoffice — the card stays in sight, behind no split state (the test of maintenance#2663 reads it by its data-test). In the -->
					<!-- //// compact layout its balance and its amount stand on one row instead of two, 29px given back to the numpad at 1366 × 768. -->
					<div
						v-if="loyaltyDetails.has_loyalty && loyaltyDetails.loyalty_points > 0"
						data-test="payment-loyalty-card"
						:class="[
							'border border-amber-200 bg-amber-50 rounded-lg',
							isCompactMode ? 'p-2 mb-2 flex items-center gap-3' : 'p-3 mb-3',
						]"
					>
						<!-- //// Neoffice — the balance and its maximum, beside the amount in the compact layout (maintenance#2663) -->
						<div
							:class="
								isCompactMode
									? 'flex items-center gap-2 shrink-0'
									: 'flex items-center justify-between mb-2'
							"
						>
							<div class="flex items-center gap-1.5">
								<span class="text-sm">⭐</span>
								<span class="text-xs font-semibold text-amber-800">{{
									__("Loyalty Points")
								}}</span>
								<span
									class="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-200 text-amber-700 font-bold"
								>
									{{ loyaltyDetails.loyalty_points.toLocaleString() }}
									{{ __("pts") }}
								</span>
							</div>
							<span class="text-[10px] text-amber-600"
								>{{ __("max") }}
								{{ formatCurrency(loyaltyDetails.max_redeemable_amount) }}</span
							>
						</div>
						<!-- //// Neoffice — the amount takes the rest of the row in the compact layout (maintenance#2663) -->
						<div :class="['flex items-center gap-2', isCompactMode && 'flex-1 min-w-0']">
							<div class="flex-1 relative">
								<input
									type="number"
									:value="loyaltyRedeemInput"
									@input="onLoyaltyInputChange($event.target.value)"
									:max="
										Math.min(
											loyaltyDetails.max_redeemable_amount,
											effectiveGrandTotal
										)
									"
									min="0"
									step="0.05"
									:placeholder="formatCurrency(0)"
									class="w-full bg-white rounded border border-amber-300 px-2 py-1.5 text-sm font-semibold text-amber-800 text-center focus:outline-none focus:ring-2 focus:ring-amber-400 focus:border-amber-400"
								/>
								<span
									v-if="loyaltyRedeemAmount > 0"
									class="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-amber-500"
								>
									{{
										Math.ceil(
											loyaltyRedeemAmount / loyaltyDetails.conversion_factor
										).toLocaleString()
									}}
									pts
								</span>
							</div>
							<button
								v-if="loyaltyRedeemAmount > 0"
								@click="
									clearLoyaltyRedeem();
									loyaltyRedeemInput = '';
								"
								class="text-xs px-2 py-1.5 rounded bg-amber-200 hover:bg-amber-300 text-amber-800 transition-colors"
							>
								{{ __("Clear") }}
							</button>
							<button
								v-else
								@click="applyMaxLoyalty"
								:disabled="remainingAmount === 0 && loyaltyRedeemAmount === 0"
								:class="[
									'text-xs font-semibold px-3 py-1.5 rounded transition-colors whitespace-nowrap',
									remainingAmount === 0 && loyaltyRedeemAmount === 0
										? 'bg-gray-200 text-gray-400 cursor-not-allowed'
										: 'bg-amber-500 hover:bg-amber-600 text-white',
								]"
							>
								{{ __("Max") }}
							</button>
						</div>
					</div>

					<!-- Quick Amounts Area (Desktop) - Consistent layout for all payment methods -->
					<!-- //// Neoffice — the cash-received block (design system readme §6.27): while cash is the method and something is left, it
					     replaces the quick amounts and the numpad of the desktop layout. The field opens on what is collected, the change is
					     read before the payment is added, a part of the ticket can be collected on its own (the rest stays owed). The mobile
					     layout keeps its quick amounts and its amount field. -->
					<!-- //// Neoffice — the block itself, and the quick amounts below it turned into its v-else-if. -->
					<div
						v-if="showCashBlock"
						class="hidden lg:block"
						:class="isCompactMode ? 'mb-2' : 'mb-3'"
						data-test="cash-block"
					>
						<!-- //// Neoffice — « To collect » is ONE line made of words and the amount collected at its right, a component of its own (CashPartChoice.vue): the currency is written there, once; « Split » opens ÷2 ÷3 ÷4 N on that line and a running split replaces it (idea B of 2026-12-21). -->
						<CashPartChoice
							ref="cashPartChoice"
							v-model="cashPartText"
							:class="isCompactMode ? 'mb-2' : 'mb-3'"
							:remaining="cashRemainingCents"
							:due="cashDueCents"
							:restaurant="!!restaurantStore?.isEnabled"
							:currency="currencySymbol"
							:compact="isCompactMode"
							:splitting="splitMode"
							:split-open="splitChoicesOpen"
							:split-index="splitPaymentIndex"
							:split-count="splitCount"
							:split-amount="splitAmount"
							:foreign="foreignCash"
							@split-open="splitChoicesOpen = $event"
							@split="activateSplit"
							@stop-split="deactivateSplit"
							@adjust-split="adjustSplitAmount"
							@set-split-amount="onSplitAmountEdit"
						/>
						<!-- //// Neoffice — a till that takes tips lets the cashier keep part of the change as the tip, in the block (asked on 2026-12-21) -->
						<!-- //// Neoffice — with « Cash in euros » the same block counts the euro notes (asked on 2026-12-21); its key starts it again when the cashier goes from one cash to the other -->
						<CashTender
							ref="cashBlock"
							:key="foreignCash?.currency || 'home'"
							:foreign="foreignCash"
							:tips="cashBlockTakesTips"
							:due="cashDueCents"
							:compact="isCompactMode"
							:disabled="isSubmitting"
							@add="cashTenderAdd"
							@enter="cashTenderEnter"
						/>
					</div>
					<!-- //// Neoffice — ours: our payment window (cash received block, change on a part, partial payment confirmed) -->
					<div
						v-else-if="lastSelectedMethod && remainingAmount > 0"
						class="hidden lg:block"
						:class="isCompactMode ? 'mb-2' : 'mb-3'"
					>
						<div class="text-start text-xs font-medium text-gray-600 mb-1.5">
							{{
								isExactAmountModeActive && !isCashPaymentMethod(lastSelectedMethod)
									? __("Exact amount only")
									: __("Quick amounts for {0}", [
											__(lastSelectedMethod.mode_of_payment),
									  ])
							}}
						</div>
						<div class="grid grid-cols-4 gap-1.5">
							<button
								v-for="amount in quickAmounts"
								:key="amount"
								@click="addCustomPayment(lastSelectedMethod, amount)"
								:disabled="isQuickAmountDisabled(amount)"
								:class="[
									'font-semibold rounded-lg border-2 transition-all',
									isCompactMode ? 'px-2 py-2 text-sm' : 'px-2 py-2 text-sm',
									isQuickAmountDisabled(amount)
										? 'bg-gray-50 border-gray-100 text-gray-300 cursor-not-allowed'
										: 'bg-white border-gray-200 hover:border-blue-400 hover:bg-blue-50 text-gray-700 hover:text-blue-600',
								]"
							>
								{{ formatCurrency(amount) }}
							</button>
						</div>
					</div>
					<div
						v-else-if="
							!lastSelectedMethod &&
							remainingAmount > 0 &&
							!selectedReceivableAccount
						"
						class="hidden lg:block"
						:class="[
							'bg-blue-50 rounded-lg text-center',
							isCompactMode ? 'mb-2 p-2' : 'mb-3 p-3 lg:p-2',
						]"
					>
						<p class="text-xs text-blue-600">
							{{ __("Select a payment method to start") }}
						</p>
					</div>

					<!-- Mobile Payment Section - Dynamic & Responsive -->
					<div
						class="lg:hidden flex flex-col"
						:class="isSmallMobile ? 'gap-1' : 'gap-1.5'"
					>
						<!-- //// Neoffice — the notes of another currency on a phone: what is asked in it, then the block of the desktop in the place of the quick amounts, which are francs (asked on 2026-12-21) -->
						<div v-if="showNotesOnAPhone" class="mb-1.5 flex-shrink-0" data-test="cash-notes-on-a-phone">
							<div class="mb-2 flex items-baseline justify-between gap-2">
								<span class="text-sm font-medium text-gray-600">{{ __("To collect", null, "Cash") }}</span>
								<span v-if="foreignCash.rate" class="text-end">
									<b class="text-lg font-semibold tabular-nums text-gray-900">{{ foreignAsked }}</b>
									<small class="block text-xs tabular-nums text-gray-600">{{ foreignWorth }}</small>
								</span>
							</div>
							<CashTender
								ref="cashBlock"
								:key="foreignCash.currency"
								:foreign="foreignCash"
								:tips="cashBlockTakesTips"
								:due="cashDueCents"
								:compact="true"
								:disabled="isSubmitting"
								@add="cashTenderAdd"
								@enter="cashTenderEnter"
							/>
						</div>
						<!-- Mobile Quick Amounts + Custom Input (consistent layout for all payment methods) -->
						<!-- //// Neoffice — v-else-if: not with the notes of another currency (above) -->
						<div
							v-else-if="lastSelectedMethod && remainingAmount > 0"
							:class="['space-y-1 flex-shrink-0', isSmallMobile ? 'mb-1' : 'mb-1.5']"
						>
							<!-- Quick Amounts Row (4 columns, responsive sizing) -->
							<div
								class="grid grid-cols-4"
								:class="isSmallMobile ? 'gap-0.5' : 'gap-1'"
							>
								<button
									v-for="amount in quickAmounts"
									:key="amount"
									@click="addCustomPayment(lastSelectedMethod, amount)"
									:disabled="isQuickAmountDisabled(amount)"
									:class="[
										'font-semibold rounded border transition-colors',
										isSmallMobile ? 'py-1 text-[10px]' : 'py-1.5 text-xs',
										isQuickAmountDisabled(amount)
											? 'bg-gray-50 border-gray-100 text-gray-300 cursor-not-allowed'
											: 'bg-white border-gray-200 text-gray-700 active:bg-blue-50 active:border-blue-400',
									]"
								>
									{{ formatCurrency(amount) }}
								</button>
							</div>

							<!-- Custom Amount Row (disabled for non-cash when exact amount mode is active) -->
							<div :class="['flex', isSmallMobile ? 'gap-0.5' : 'gap-1']">
								<div class="relative flex-1">
									<span
										:class="[
											'absolute start-2 top-1/2 -translate-y-1/2',
											isSmallMobile ? 'text-[10px]' : 'text-xs',
											isExactAmountModeActive &&
											!isCashPaymentMethod(lastSelectedMethod)
												? 'text-gray-300'
												: 'text-gray-600' /* //// Neoffice — the currency of the custom amount reads: gray 600, was 400 at 1.6:1 (neoffice-maintenance#3222) */,
										]"
										>{{ currencySymbol }}</span
									>
									<input
										v-model="mobileCustomAmount"
										type="number"
										inputmode="decimal"
										:placeholder="
											isExactAmountModeActive &&
											!isCashPaymentMethod(lastSelectedMethod)
												? __('Exact amount only')
												: __('Custom')
										"
										min="0"
										step="0.01"
										:disabled="
											isExactAmountModeActive &&
											!isCashPaymentMethod(lastSelectedMethod)
										"
										:class="[
											'w-full border rounded focus:outline-none font-semibold',
											/* //// Neoffice — the room of the currency in front of the amount: « CHF » is about 25px at text-xs, the field left 20 and 24 (« CHPersonnalisé », neoffice-maintenance#3222) */
											isSmallMobile
												? 'h-7 ps-8 pe-1.5 text-xs'
												: 'h-8 ps-9 pe-2 text-sm',
											isExactAmountModeActive &&
											!isCashPaymentMethod(lastSelectedMethod)
												? 'bg-gray-50 border-gray-100 text-gray-300 cursor-not-allowed'
												: 'bg-white border-gray-200 focus:ring-1 focus:ring-blue-500',
										]"
									/>
								</div>
								<button
									@click="addMobileCustomPayment"
									:disabled="
										(isExactAmountModeActive &&
											!isCashPaymentMethod(lastSelectedMethod)) ||
										!mobileCustomAmount ||
										mobileCustomAmount <= 0
									"
									:class="[
										'font-semibold rounded transition-all flex-shrink-0',
										isSmallMobile
											? 'h-7 px-2 text-[10px]'
											: 'h-8 px-3 text-xs',
										(isExactAmountModeActive &&
											!isCashPaymentMethod(lastSelectedMethod)) ||
										!mobileCustomAmount ||
										mobileCustomAmount <= 0
											? 'bg-gray-100 text-gray-400'
											: 'bg-blue-500 text-white active:bg-blue-600',
									]"
								>
									{{ __("Add") }}
								</button>
							</div>
						</div>

						<!-- Mobile: Select payment method prompt -->
						<div
							v-else-if="
								!lastSelectedMethod &&
								remainingAmount > 0 &&
								!selectedReceivableAccount
							"
							:class="[
								'bg-blue-50 rounded text-center',
								isSmallMobile ? 'p-1.5 mb-1' : 'p-2 mb-1.5',
							]"
						>
							<p
								:class="isSmallMobile ? 'text-[10px]' : 'text-xs'"
								class="text-blue-600"
							>
								{{ __("Select a payment method") }}
							</p>
						</div>

						<!-- Mobile Action Buttons - Always visible at bottom -->
						<div
							:class="['flex-shrink-0', isSmallMobile ? 'space-y-1' : 'space-y-1.5']"
						>
							<!-- Two buttons side by side when both needed -->
							<div
								v-if="
									lastSelectedMethod &&
									remainingAmount > 0 &&
									allowCreditSale &&
									paymentEntries.length === 0
								"
								class="grid grid-cols-2"
								:class="isSmallMobile ? 'gap-1' : 'gap-1.5'"
							>
								<!-- Pay Full Amount Button -->
								<!-- //// Neoffice — same Neoffice radius token swap, rounded-lg → rounded-neo-* (87f168fe). -->
								<!-- //// Neoffice — the notes of another currency are collected by their block, never as « the rest in francs » (asked on 2026-12-21) -->
								<button
									@click="payTheRestOnAPhone"
									:disabled="showNotesOnAPhone && !cashBlock?.enough()"
									:class="[
										/* //// Neoffice — white on green 700, was 500 at 2.6:1 (neoffice-maintenance#3222) */
										'font-bold rounded-neo-md bg-green-700 text-white active:bg-green-800 flex items-center justify-center',
										mobileButtonSize.height,
										mobileButtonSize.text,
										mobileButtonSize.gap,
									]"
								>
									<svg
										:class="mobileButtonSize.icon"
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
									<!-- //// Neoffice — « 20.00 € » with the notes of another currency (see above) -->
									<span class="truncate">{{
										showNotesOnAPhone ? cashBlock?.said() || __("Collect", null, "Cash") : formatCurrency(remainingAmount)
									}}</span>
								</button>
								<!-- Pay on Account Button -->
								<!-- //// Neoffice — same Neoffice radius token swap, rounded-lg → rounded-neo-* (87f168fe). -->
								<button
									@click="confirmCreditSale"
									:disabled="isSubmitting || !isSalesPersonValid"
									:class="[
										'font-semibold rounded-neo-md flex items-center justify-center border-2',
										isSubmitting || !isSalesPersonValid
											? 'border-gray-200 text-gray-400 cursor-not-allowed'
											: creditConfirming
											? 'border-amber-700 bg-amber-700 text-white'
											: 'border-amber-600 bg-white text-amber-800 active:bg-amber-50',
										mobileButtonSize.height,
										mobileButtonSize.text,
										mobileButtonSize.gap,
									]"
								>
									<svg
										v-if="isSubmitting"
										:class="mobileButtonSize.icon"
										class="animate-spin"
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
									<svg
										v-else
										:class="mobileButtonSize.icon"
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
									<span class="truncate">{{
										isSubmitting
											? __("Processing...")
											: creditConfirming
											? __("Tap again to confirm")
											: __("On Account")
									}}</span>
								</button>
							</div>

							<!-- Single Pay button (when no credit sale option) -->
							<!-- //// Neoffice — same Neoffice radius token swap, rounded-lg → rounded-neo-* (87f168fe). -->
							<!-- //// Neoffice — the notes of another currency are collected by their block (asked on 2026-12-21) -->
							<button
								v-else-if="lastSelectedMethod && remainingAmount > 0"
								@click="payTheRestOnAPhone"
								:disabled="isSubmitting || (showNotesOnAPhone && !cashBlock?.enough())"
								:class="[
									'w-full font-bold rounded-neo-md flex items-center justify-center',
									isSubmitting || (showNotesOnAPhone && !cashBlock?.enough())
										? 'bg-green-300 text-white cursor-not-allowed'
										: 'bg-green-700 text-white active:bg-green-800' /* //// Neoffice — white on green 700, was 500 at 2.6:1 (neoffice-maintenance#3222) */,
									mobileButtonSize.height,
									mobileButtonSize.text,
									mobileButtonSize.gap,
								]"
							>
								<svg
									:class="mobileButtonSize.icon"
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
								<!-- //// Neoffice — « Collect 20.00 € » with the notes of another currency (see above) -->
								<span v-if="showNotesOnAPhone">{{ collectLabel }}</span>
								<span v-else>{{ __("Pay") }} {{ formatCurrency(remainingAmount) }}</span>
							</button>

							<!-- Complete Payment Button -->
							<!-- //// Neoffice — same Neoffice radius token swap, rounded-lg → rounded-neo-* (87f168fe). -->
							<button
								v-if="
									(remainingAmount === 0 || (applyWriteOff && canWriteOff)) &&
									totalPaid > 0
								"
								@click="completePayment"
								:disabled="isSubmitting || !canComplete"
								:class="[
									'w-full font-bold rounded-neo-md flex items-center justify-center',
									isSubmitting
										? 'bg-blue-300 text-white cursor-not-allowed'
										: 'bg-blue-500 text-white active:bg-blue-600',
									mobileButtonSize.height,
									mobileButtonSize.text,
									mobileButtonSize.gap,
								]"
							>
								<svg
									v-if="isSubmitting"
									:class="mobileButtonSize.icon"
									class="animate-spin"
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
								<svg
									v-else
									:class="mobileButtonSize.icon"
									fill="currentColor"
									viewBox="0 0 20 20"
								>
									<path
										fill-rule="evenodd"
										d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
										clip-rule="evenodd"
									/>
								</svg>
								<span>{{
									isSubmitting ? __("Processing...") : __("Complete Payment")
								}}</span>
							</button>
						</div>
					</div>
					<!-- End Mobile Payment Section -->

					<!-- //// Neoffice — BLOCK ▼▼▼ in the numpad below, the ONLY divergence from upstream is -->
					<!-- //// the radius token: every rounded-lg became rounded-neo-md / rounded-neo-lg so -->
					<!-- //// the keypad matches the Neoffice design system's 8/14/18px scale. The keys, the -->
					<!-- //// grid and the handlers are upstream's, untouched (87f168fe, 2026-03-20 "align -->
					<!-- //// POS design with Neoffice theme"). 11 hunks are covered by this block. ▼▼▼ -->
					<!-- Numeric Keypad (Desktop only) -->
					<!-- //// Neoffice — not while the cash block is shown (it has its own field and tray). -->
					<div
						v-if="!showCashBlock"
						:class="[
							'hidden lg:block bg-white rounded-neo-md border border-gray-200',
							isCompactMode ? 'p-2' : 'p-3',
						]"
					>
						<!-- Amount Display -->
						<!-- //// Neoffice — radius token only; see the numpad block header above (87f168fe). -->
						<div
							:class="[
								'bg-gray-100 rounded-neo-md',
								isCompactMode ? 'p-2 mb-2' : 'p-3 mb-3',
							]"
						>
							<div
								dir="ltr"
								:class="[
									'font-bold text-gray-900 text-center flex items-center justify-center gap-2',
									isCompactMode ? 'text-xl' : 'text-2xl',
								]"
							>
								<span>{{ currencySymbol }}</span>
								<span class="font-mono tracking-wider">{{
									numpadDisplay || "0.00"
								}}</span>
							</div>
						</div>

						<!-- Keypad Grid (4 columns) -->
						<div
							dir="ltr"
							:class="['grid grid-cols-4', isCompactMode ? 'gap-1' : 'gap-1.5']"
						>
							<!-- Row 1: 7, 8, 9, Backspace -->
							<!-- //// Neoffice — feat: align POS design with Neoffice theme and improve customer display (87f168fe, 2026-03-20). -->
							<button
								v-for="num in ['7', '8', '9']"
								:key="num"
								@click="numpadInput(num)"
								:class="[
									dynamicNumpadSize.key,
									'text-xl font-semibold rounded-neo-md bg-gray-50 border-2 border-gray-200 hover:border-blue-400 hover:bg-blue-50 text-gray-800 transition-all active:scale-95',
								]"
							>
								{{ num }}
							</button>
							<!-- //// Neoffice — feat: align POS design with Neoffice theme and improve customer display (87f168fe, 2026-03-20). -->
							<button
								@click="numpadBackspace"
								:class="[
									dynamicNumpadSize.key,
									'text-lg font-semibold rounded-neo-md bg-red-50 border-2 border-red-200 hover:border-red-400 hover:bg-red-100 text-red-600 transition-all active:scale-95 flex items-center justify-center',
								]"
							>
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
										d="M12 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2M3 12l6.414 6.414a2 2 0 001.414.586H19a2 2 0 002-2V7a2 2 0 00-2-2h-8.172a2 2 0 00-1.414.586L3 12z"
									/>
								</svg>
							</button>

							<!-- Row 2: 4, 5, 6, Clear -->
							<!-- //// Neoffice — feat: align POS design with Neoffice theme and improve customer display (87f168fe, 2026-03-20). -->
							<button
								v-for="num in ['4', '5', '6']"
								:key="num"
								@click="numpadInput(num)"
								:class="[
									dynamicNumpadSize.key,
									'text-xl font-semibold rounded-neo-md bg-gray-50 border-2 border-gray-200 hover:border-blue-400 hover:bg-blue-50 text-gray-800 transition-all active:scale-95',
								]"
							>
								{{ num }}
							</button>
							<!-- //// Neoffice — feat: align POS design with Neoffice theme and improve customer display (87f168fe, 2026-03-20). -->
							<button
								@click="numpadClear"
								:class="[
									dynamicNumpadSize.key,
									'text-lg font-semibold rounded-neo-md bg-orange-50 border-2 border-orange-200 hover:border-orange-400 hover:bg-orange-100 text-orange-600 transition-all active:scale-95',
								]"
							>
								C
							</button>

							<!-- Row 3: 1, 2, 3, Add (spans 2 rows) -->
							<!-- //// Neoffice — feat: align POS design with Neoffice theme and improve customer display (87f168fe, 2026-03-20). -->
							<button
								v-for="num in ['1', '2', '3']"
								:key="num"
								@click="numpadInput(num)"
								:class="[
									dynamicNumpadSize.key,
									'text-xl font-semibold rounded-neo-md bg-gray-50 border-2 border-gray-200 hover:border-blue-400 hover:bg-blue-50 text-gray-800 transition-all active:scale-95',
								]"
							>
								{{ num }}
							</button>
							<!-- //// Neoffice — feat: align POS design with Neoffice theme and improve customer display (87f168fe, 2026-03-20). -->
							<button
								@click="numpadAddPayment"
								:disabled="!numpadValue || numpadValue <= 0 || !lastSelectedMethod"
								:class="[
									dynamicNumpadSize.addBtn,
									'row-span-2 text-xl font-bold rounded-neo-lg transition-all active:scale-95',
									!numpadValue || numpadValue <= 0 || !lastSelectedMethod
										? 'bg-gray-100 border-2 border-gray-200 text-gray-400 cursor-not-allowed'
										: 'bg-blue-600 border-2 border-blue-600 hover:bg-blue-700 text-white',
								]"
							>
								{{ __("Add") }}
							</button>

							<!-- Row 4: 00, 0, . -->
							<!-- //// Neoffice — feat: align POS design with Neoffice theme and improve customer display (87f168fe, 2026-03-20). -->
							<button
								@click="numpadInput('00')"
								:class="[
									isCompactMode ? 'h-12' : 'h-16',
									'text-2xl font-semibold rounded-neo-lg bg-gray-50 border-2 border-gray-200 hover:border-blue-400 hover:bg-blue-50 text-gray-800 transition-all active:scale-95',
								]"
							>
								00
							</button>
							<!-- //// Neoffice — feat: align POS design with Neoffice theme and improve customer display (87f168fe, 2026-03-20). -->
							<button
								@click="numpadInput('0')"
								:class="[
									isCompactMode ? 'h-12' : 'h-16',
									'text-2xl font-semibold rounded-neo-lg bg-gray-50 border-2 border-gray-200 hover:border-blue-400 hover:bg-blue-50 text-gray-800 transition-all active:scale-95',
								]"
							>
								0
							</button>
							<!-- //// Neoffice — feat: align POS design with Neoffice theme and improve customer display (87f168fe, 2026-03-20). -->
							<button
								@click="numpadInput('.')"
								:disabled="numpadDisplay.includes('.')"
								:class="[
									isCompactMode ? 'h-12' : 'h-16',
									'text-2xl font-semibold rounded-neo-lg transition-all active:scale-95',
									numpadDisplay.includes('.')
										? 'bg-gray-100 border-2 border-gray-200 text-gray-400 cursor-not-allowed'
										: 'bg-gray-50 border-2 border-gray-200 hover:border-blue-400 hover:bg-blue-50 text-gray-800',
								]"
							>
								.
							</button>
						</div>
					</div>

					<!-- //// Neoffice — end of the radius-only numpad region ▲▲▲ -->
					</div>
					<!-- //// Neoffice — end of the scrolling part (maintenance#1976): the action buttons stay below it, in sight -->
					<!-- Action Buttons - Below Keypad (Desktop only) -->
					<!-- //// Neoffice — the desktop action area was stacked instead of a two-button row: -->
					<!-- //// Complete Payment takes the full width and 'Pay on Account' is demoted to the -->
					<!-- //// discrete link below it. Side by side, cashiers were putting sales on account -->
					<!-- //// by mistake (2584aa58, 2026-03-24 "UX improvements - Complete Payment -->
					<!-- //// full-width, Pay on Account as discrete link"). -->
					<div
						:class="['hidden lg:flex flex-col gap-1 flex-none', isCompactMode ? 'mt-2' : 'mt-4']"
					>
						<!-- //// Neoffice — with the cash block shown, ONE button says what it does (« Collect » pays what the block holds and completes the sale; « Collect this part » adds a part and stays open for the rest) and the other action of the window stands on the same line, so the window keeps its height (asked on 2026-12-20: the two buttons « Add » and « Exact cash » were the same thing to the eye). `contents` leaves the stacked layout as it was. -->
						<div :class="showCashBlock ? 'flex gap-2' : 'contents'">
						<button
							v-if="showCashBlock"
							type="button"
							data-test="cash-collect"
							@click="cashBlock?.enter()"
							:disabled="!cashBlock?.enough() || isSubmitting || cashDueCents <= 0"
							:class="[
								'flex-1 min-w-0 inline-flex items-center justify-center gap-2 transition-colors focus:outline-none',
								dynamicButtonHeight,
								'text-sm font-semibold px-4 rounded-neo-md',
								!cashBlock?.enough() || isSubmitting || cashDueCents <= 0
									? 'bg-blue-300 text-white cursor-not-allowed'
									: 'bg-blue-700 text-white hover:bg-blue-800 focus-visible:ring-2 focus-visible:ring-blue-400',
							]"
						>
							<!-- //// Neoffice — what the button says: the whole, or a part. -->
							<FeatherIcon name="check" class="w-4 h-4" />
							<!-- //// Neoffice — and what it takes in the notes of another currency, « Collect 20.00 € » (asked on 2026-12-21). -->
							<span dir="auto" class="truncate">{{ collectLabel }}</span>
							<kbd class="text-[11px] font-mono bg-blue-600 rounded px-1.5 py-0.5">Enter</kbd>
						</button>
						<!-- //// Neoffice — upstream develop's "Exact cash" button (Enter) is taken and comes first -->
						<!-- //// while nothing is entered, full width like Complete Payment in our stacked layout. -->
						<!-- //// Its outlined "Pay on Account" button is not: ours stays the discrete link below -->
						<!-- //// (2584aa58), with upstream's second-click confirmation and sales-person check. -->
						<!-- Exact cash (Enter): the primary action while nothing is entered -->
						<button
							v-if="exactCashMethod && !showCashBlock"
							@click="payExactCash"
							:disabled="isSubmitting"
							:class="[
								'w-full inline-flex items-center justify-center gap-2 transition-colors focus:outline-none',
								dynamicButtonHeight,
								'text-sm font-semibold px-5 rounded-neo-md bg-blue-700 text-white hover:bg-blue-800 focus-visible:ring-2 focus-visible:ring-blue-400',
							]"
						>
							<!-- //// Neoffice — the button names the method it pays with: « Exact cash » for cash only, « Pay with -->
							<!-- //// <method> · <amount> » for the method the cashier picked (utils/exactPayment.js). Upstream: the -->
							<!-- //// dollar-sign icon and « Exact cash {0} » whatever was picked. -->
							<FeatherIcon :name="isCashPaymentMethod(exactCashMethod) ? 'dollar-sign' : 'credit-card'" class="w-4 h-4" />
							<span dir="auto">{{
								isCashPaymentMethod(exactCashMethod) ? __("Exact cash {0}", [formatCurrency(remainingAmount)])
								: `${__("Pay with {0}", [exactCashMethod.mode_of_payment])} · ${formatCurrency(remainingAmount)}`
							}}</span>
							<kbd class="text-[11px] font-mono bg-blue-600 rounded px-1.5 py-0.5"
								>Enter</kbd
							>
						</button>
						<!-- Complete/Partial Payment Button — Full Width -->
						<!-- //// Neoffice — the button below is the full-width Complete Payment of 2584aa58, -->
						<!-- //// with the Neoffice radius token (rounded-neo-md) instead of upstream's -->
						<!-- //// rounded-lg (87f168fe). Marked above the opening tag because the changed line -->
						<!-- //// is inside the :class array — a comment between attributes would break the tag. -->
						<button
							v-else-if="!showCashBlock"
							@click="completePayment"
							:disabled="!canComplete || isSubmitting"
							:class="[
								'w-full inline-flex items-center justify-center gap-2 transition-colors focus:outline-none',
								dynamicButtonHeight,
								'text-sm font-semibold px-5 rounded-neo-md',
								!canComplete || isSubmitting
									? 'bg-blue-300 text-white cursor-not-allowed'
									: 'bg-blue-600 text-white hover:bg-blue-700 active:bg-blue-800 focus-visible:ring-2 focus-visible:ring-blue-400',
							]"
						>
							<svg
								v-if="isSubmitting"
								class="w-4 h-4 animate-spin"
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
							<svg v-else class="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
								<path
									fill-rule="evenodd"
									d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
									clip-rule="evenodd"
								/>
							</svg>
							<span>{{
								isSubmitting ? __("Processing...") : paymentButtonText
							}}</span>
						</button>
						<!-- //// Neoffice — the window's other action, on the line of « Collect »: with something already paid, « Partial payment » (close the sale with what was paid, the rest stays owed). -->
						<button
							v-if="showCashBlock && allowPartialPayment && totalPaid > 0"
							type="button"
							data-test="cash-partial-payment"
							@click="completePayment"
							:disabled="!canComplete || isSubmitting"
							:title="partsMustBePaid ? __('Change was given on a part of this ticket: the rest must be paid now.') : null"
							:class="[
								'flex-none whitespace-nowrap inline-flex items-center justify-center transition-colors focus:outline-none',
								dynamicButtonHeight,
								'text-sm font-semibold px-4 rounded-neo-md border-2 border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed',
							]"
						>
							<!-- //// Neoffice — the same words as the upstream button that closes a sale with something still owed. -->
							{{ __("Partial Payment") }}
						</button>
						<!-- //// Neoffice — « On the room » (hotel restaurant) is a real button on the line of the main one, no longer a small link under it (asked on 2026-12-20): shown only where a hotel app says it is on, locked with its reason while the hotel's accounts are off, never while offline (a room must be looked up). -->
						<button
							v-if="roomCharge.offered && paymentEntries.length === 0 && !isOffline"
							type="button"
							data-test="room-charge-link"
							:disabled="isSubmitting || !isSalesPersonValid || !roomCharge.available"
							:title="roomCharge.available ? '' : roomCharge.reason || ''"
							:class="[
								'inline-flex items-center justify-center transition-colors focus:outline-none',
								dynamicButtonHeight,
								'text-sm font-semibold px-4 rounded-neo-md border-2 border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-60 disabled:cursor-not-allowed',
								showCashBlock ? 'flex-none whitespace-nowrap' : 'w-full',
							]"
							@click="openRoomCharge"
						>
							{{ __("On the room") }}
						</button>
						</div>
						<!-- //// Neoffice — 'Pay on Account' as a discrete link rather than a second solid -->
						<!-- //// button: it is a credit sale, an exception, and it must not be one careless tap -->
						<!-- //// away from the normal path (2584aa58, 2026-03-24 "UX improvements"). -->
						<!-- Pay on Account — Discrete link (if credit sales enabled) -->
						<button
							v-if="allowCreditSale && paymentEntries.length === 0"
							@click="confirmCreditSale"
							:disabled="isSubmitting || !isSalesPersonValid"
							class="text-xs text-gray-600 hover:text-gray-800 transition-colors py-1 text-center"
						>
							{{ creditConfirming ? __("Click again to confirm") : __("Pay on Account") }}
						</button>
						<p v-if="roomCharge.offered && !roomCharge.available && roomCharge.reason && paymentEntries.length === 0 && !isOffline" class="text-xs text-gray-500 text-center leading-snug" data-test="room-charge-reason">{{ roomCharge.reason }}</p>
					</div>
				</div>
				<!-- End Right Column -->
			</div>
			<!-- End Two Column Layout -->

			<!-- //// Neoffice — the unified terminal payment overlay. It replaces the 192-line -->
			<!-- //// Wallee overlay this fork first carried (ce24e1a0 + 9aa446a9, 2026-01-14): a POS -->
			<!-- //// tied to one PSP could not be sold to Swiss merchants who already have their -->
			<!-- //// own acquirer. The dialog is now picked by the mapping's CHANNEL, not the PSP — -->
			<!-- //// CardPresentDialog for any card terminal, QRPaymentDialog for TWINT — so the -->
			<!-- //// provider is a POS Payment Driver Mapping row, never code (bd9e2f30, 2026-05-14 -->
			<!-- //// "replace Wallee terminal integration with unified Stripe Terminal driver"; -->
			<!-- //// renamed PSP-agnostic by 9acebda9). It opens in idle state so the cashier can -->
			<!-- //// pick the amount and the device before anything is charged — clicking used to -->
			<!-- //// fire pos_start_payment straight away, with no partial amount and a second of -->
			<!-- //// dead air (958a2264, 2026-05-15 "defer terminal payment start until cashier -->
			<!-- //// picks amount + device"; test-mode simulator added by b5e4b383). -->
			<!-- Unified Terminal Payment Dialog Overlay -->
			<!-- Replaces the legacy Wallee overlay. The dialog opens INSTANTLY -->
			<!-- in idle state (numpad + optional terminal selector); the actual -->
			<!-- pos_start_payment call is deferred to the cashier's "Démarrer". -->
			<!-- The dialog kind is decided by the mapping's channel — not the -->
			<!-- intent — so the dialog can render before the intent exists. -->
			<CardPresentDialog
				v-if="showTerminalDialog && currentDialogKind === 'card_present'"
				:posProfile="props.posProfile"
				:modeOfPayment="terminalCurrentMethod?.mode_of_payment || ''"
				:defaultAmount="terminalDialogAmount"
				:currency="props.currency || 'CHF'"
				:provider="terminalCurrentMapping?.provider || ''"
				:channel="terminalCurrentMapping?.channel || ''"
				:defaultDevice="terminalCurrentMapping?.default_device || null"
				:intent="terminalIntent"
				:inFlight="terminalInFlight"
				@start="onTerminalStart"
				@close="closeTerminalDialog"
				@cancel="onTerminalCancel"
				@succeeded="onTerminalSucceeded"
				@failed="onTerminalFailed"
			/>
			<QRPaymentDialog
				v-else-if="showTerminalDialog && currentDialogKind === 'qr'"
				:posProfile="props.posProfile"
				:modeOfPayment="terminalCurrentMethod?.mode_of_payment || ''"
				:defaultAmount="terminalDialogAmount"
				:currency="props.currency || 'CHF'"
				:provider="terminalCurrentMapping?.provider || ''"
				:channel="terminalCurrentMapping?.channel || ''"
				:isTestMode="terminalCurrentMapping?.provider_mode === 'test'"
				:intent="terminalIntent"
				:inFlight="terminalInFlight"
				@start="onTerminalStart"
				@close="closeTerminalDialog"
				@cancel="onTerminalCancel"
				@succeeded="onTerminalSucceeded"
				@failed="onTerminalFailed"
			/>
			<!-- End Unified Terminal Payment Dialog Overlay -->
		</template>
	</Dialog>

	<!-- //// Neoffice — « On the room »: which stay, then the whole sale is submitted as a credit sale to it (see roomCharge in the script). -->
	<RoomChargeDialog v-model="roomChargeOpen" :total="grandTotal" @chosen="putOnTheRoom" />

	<!-- Nested Radix Dialog for overpayment confirmation -->
	<Dialog v-model="overpayConfirmVisible" :options="{ size: 'xs' }">
		<template #body>
			<div class="p-5">
				<div class="flex items-start gap-3 mb-4">
					<div
						class="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 bg-amber-50 border border-amber-200"
					>
						<svg
							class="w-5 h-5 text-amber-500"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z"
							/>
						</svg>
					</div>
					<div class="min-w-0">
						<h3 class="text-sm font-semibold text-gray-900">
							{{ overpayConfirmTitle }}
						</h3>
						<p class="text-sm text-gray-500 mt-1 leading-relaxed">
							{{ overpayConfirmMessage }}
						</p>
					</div>
				</div>
				<div class="flex gap-2.5 justify-end">
					<button
						@click="resolveOverpayConfirm(false)"
						class="px-4 py-1.5 rounded-lg border border-gray-300 text-sm font-medium text-gray-700 bg-white hover:bg-gray-50 active:bg-gray-100 transition-colors"
					>
						{{ __("Cancel") }}
					</button>
					<button
						@click="resolveOverpayConfirm(true)"
						class="px-4 py-1.5 rounded-lg text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 active:bg-blue-800 transition-colors"
					>
						{{ __("Continue") }}
					</button>
				</div>
			</div>
		</template>
	</Dialog>

	<!-- //// Neoffice — partial payments must be confirmed, not assumed. Upstream submitted -->
	<!-- //// whatever was collected; a till that books a bill as paid when it is short by -->
	<!-- //// CHF 40 loses the money silently. The dialog states total / paid / remaining and -->
	<!-- //// makes the cashier own the decision (f295bbeb, 2026-03-26 "payment = -->
	<!-- //// auto-validate + partial payment confirmation dialog"). -->
	<!-- Partial Payment Confirmation Dialog -->
	<Dialog
		v-model="showPartialPaymentConfirm"
		:options="{ title: __('Partial Payment'), size: 'sm' }"
	>
		<template #body-content>
			<div class="flex flex-col gap-4 text-center">
				<div
					class="mx-auto w-12 h-12 bg-amber-100 rounded-full flex items-center justify-center"
				>
					<svg
						class="w-6 h-6 text-amber-600"
						fill="none"
						stroke="currentColor"
						viewBox="0 0 24 24"
					>
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-width="2"
							d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z"
						/>
					</svg>
				</div>
				<div>
					<div class="grid grid-cols-2 gap-2 text-sm mb-3">
						<div class="text-left text-gray-500">{{ __("Total") }}</div>
						<div class="text-right font-semibold">
							{{ formatCurrency(grandTotal) }}
						</div>
						<div class="text-left text-gray-500">{{ __("Paid") }}</div>
						<div class="text-right font-semibold text-green-600">
							{{ formatCurrency(totalPaid) }}
						</div>
						<div class="text-left text-gray-500">{{ __("Remaining") }}</div>
						<div class="text-right font-bold text-amber-600">
							{{ formatCurrency(remainingAmount) }}
						</div>
					</div>
					<p class="text-sm text-gray-600">
						{{
							__(
								"The invoice will be partially paid. The remaining amount will need to be collected later."
							)
						}}
					</p>
				</div>
			</div>
		</template>
		<template #actions>
			<div class="flex gap-2 w-full">
				<Button class="flex-1" variant="subtle" @click="cancelPartialPayment">
					{{ __("Cancel") }}
				</Button>
				<Button class="flex-1" variant="solid" theme="blue" @click="confirmPartialPayment">
					{{ __("Confirm Partial Payment") }}
				</Button>
			</div>
		</template>
	</Dialog>
</template>

<script setup>
import { usePOSSettingsStore } from "@/stores/posSettings";
//// Neoffice — the cart store is imported here for that per-ticket rule override
//// (ruleHeaderDiscount / bypassRuleDiscount); upstream's payment dialog never reads the cart
//// store (4d61216b, 2026-07-09 "per-ticket checkbox to override the transaction-rule
//// discount").
//// per-ticket override of an automatic transaction-rule discount — feature b
import { usePOSCartStore } from "@/stores/posCart";
import { useRestaurantStore } from "@/stores/restaurant";
//// Neoffice — what the customer paid online beyond the sale is not change (voie 4, 19.11.2026; utils/onlineSurplus.js).
import { cashChangeOf, coversTheSale, onlineSurplusOf } from "@/utils/onlineSurplus";
import {
	DEFAULT_CURRENCY,
	formatCurrency as formatCurrencyUtil,
	getCurrencySymbol,
	roundCurrency,
	//// Neoffice — roundToFraction/getPrecision imported for Swiss cash: CHF has a 0.05
	//// smallest fraction, so the total the till asks for is rounded to that step, not to
	//// two decimals like upstream (4fdb5df4, 2026-04-04 "rounding total, tips visibility,
	//// cash quick amounts").
	roundToFraction,
	getPrecision,
	//// Neoffice — formatCurrencyNumber: the max-discount warning's amount in the site's format.
	formatCurrencyNumber,
} from "@/utils/currency";
//// Neoffice — the keypad / completion guard for terminal payments (see the file's header).
import {
	isPaymentKeypadEnabled,
	isTerminalDialogOnScreen,
	isTerminalPaymentActive,
	terminalDialogKind,
} from "@/utils/terminalPaymentGuard";
//// Neoffice — the sales person a sale starts with (09.11.2026).
import { mySalesPerson } from "@/utils/mySalesPerson";
//// Neoffice — which lines ask for a person, and in which words; the person who serves (NeoSalon, lot G1, product owner, 09.11.2026).
import { useWhoServesStore } from "@/stores/whoServes";
import { loadItemKinds } from "@/utils/itemKinds";
import {
	kindOfLines,
	lineAsksForAPerson,
	nobodyCanBeChosen,
	salesPersonIsRequired,
	whoLabel,
} from "@/utils/salesPersonLines";
//// Neoffice — the lines that name their person keep it, and the choice of the whole sale reaches the others only (neoffice-maintenance#3184)
import {
	everyLineKeepsItsPerson as everyLineNamesItsPerson,
	personsOfTheLines,
	salesTeamOfTheSale,
	someLinesKeepTheirPerson as someLinesNameTheirPerson,
	whoKeepsLabel,
} from "@/utils/salesPersonLines";
//// Neoffice — which tip settings the dialog follows, a restaurant till's or a shop till's (tips at a shop till, 09.11.2026)
import { tipOfTheChange, tipRules } from "@/utils/tillTips";
//// Neoffice — the method of the « exact » button (see the file's header).
import { PAYMENT_METHODS_CHANGED, exactPaymentMethod, methodToOpenOn } from "@/utils/exactPayment";
import { cachePaymentMethodsFromServer } from "@/utils/offline/cache";
import { usePOSEvents } from "@/composables/usePOSEvents";
//// Neoffice — the payments typed so far, with the cash ones taken back before the ticket is closed (NeoResto lot 1, product owner, 05.11.2026; utils/paymentEntries.js)
import PaymentEntries from "@/components/sale/PaymentEntries.vue";
//// Neoffice — the cash-received block of the payment window (design system readme §6.27) and its rules (utils/cashTender.js)
import CashTender from "@/components/sale/CashTender.vue";
import CashPartChoice from "@/components/sale/CashPartChoice.vue";
import { cashEntryOf, parseCashAmount } from "@/utils/cashTender";
//// Neoffice — a payment in the notes of another currency (asked on 2026-12-21)
import { changeOfTheParts, dueInCurrency, notesPayment, sayChangeInCurrency } from "@/utils/currencyTender";
import { sayExchange } from "@/utils/cashDrawers";
//// Neoffice — entryToAddTo added to this import: only cash is added to the line of its mode (see _upsertPaymentEntry)
import { entryToAddTo, lockedEntries, withoutEntry } from "@/utils/paymentEntries";
import { offlineWorker } from "@/utils/offline/workerClient";
import { logger } from "@/utils/logger";
import { capInvoiceDiscount } from "@/utils/manualDiscount";
import { asMuchAsTheCardCan, paidByCard, takenByTheHouse } from "@/utils/paidByCard"; //// Neoffice — see ofTheCard
//// Neoffice — ours: our payment window (cash received block, change on a part, partial payment confirmed)
import { isZeroTotal } from "@/utils/paymentCompletion";
import { isFullyDiscountedLine } from "@/utils/cartLineLabels";
import { invoiceDiscountFnfConflict } from "@/utils/friendsAndFamily";
//// Neoffice — Button pulled in for the partial-payment confirmation dialog added
//// below (f295bbeb, 2026-03-26 "payment = auto-validate + partial payment
//// confirmation dialog"). Upstream imports Dialog/FeatherIcon/createResource/call.
import { Dialog, Button, FeatherIcon, createResource, call } from "frappe-ui";
//// Neoffice — onMounted / onUnmounted: the cash block's keyboard capture (see cashKeyboard)
import { computed, ref, watch, nextTick, onMounted, onUnmounted } from "vue";
import { useToast } from "@/composables/useToast";
import { useLongPress } from "@/composables/useLongPress";
import { usePaymentNumpad } from "@/composables/usePaymentNumpad";
import { useResponsivePayment } from "@/composables/useResponsivePayment";
import { useQuickAmounts } from "@/composables/useQuickAmounts";
//// Neoffice — the payment-driver composable and the customer-display QR helpers.
//// usePaymentDriver replaces the fork's own Wallee client (bd9e2f30, 2026-05-14
//// "replace Wallee terminal integration with unified Stripe Terminal driver"; the
//// dialogs were renamed by channel rather than PSP in 9acebda9). pushPaymentQR /
//// clearPaymentQR are imported as bare functions, NOT through the composable: calling
//// the composable here would register an onUnmounted that tears down the main POS
//// cart sync (14a49016, 2026-06-01 "mirror TWINT QR onto the customer display").
// Unified payments — replaces the legacy Wallee terminal integration.
// Routes a Mode of Payment to a Payment Provider × Channel via the
// `POS Payment Driver Mapping` DocType (see payments app, ADR-001).
// The dialog components are named by interaction TYPE (Channel), not by PSP:
// CardPresentDialog works for any card terminal (Stripe, Payrexx, Worldline…),
// QRPaymentDialog for any QR-based provider (TWINT…). The PSP is chosen via the
// mapping's `provider` — the dialogs never know which PSP is behind them.
import { usePaymentDriver } from "@/composables/usePaymentDriver";
//// Neoffice — see onTerminalStart
import { alreadyCollected, useSaleToCollect } from "@/composables/useSaleToCollect";
import { pushPaymentQR, clearPaymentQR } from "@/composables/useCustomerDisplaySync";
import CardPresentDialog from "@/components/payments/CardPresentDialog.vue";
import QRPaymentDialog from "@/components/payments/QRPaymentDialog.vue";
//// Neoffice — « On the room » (hotel restaurant): the stay chosen here, the sale put on its bill by the server.
import RoomChargeDialog from "@/components/sale/RoomChargeDialog.vue";
//// Neoffice — a line a package pays is worth 0.00 in the summary, and says by what it is settled (G11, the audit of 18.11).
import { lineAmountOf } from "@/utils/packageRows";

const log = logger.create("PaymentDialog");
const settingsStore = usePOSSettingsStore();
const cartStore = usePOSCartStore();
const restaurantStore = useRestaurantStore();

//// Neoffice — onToggleBypassRule has no upstream equivalent: it is the handler of that
//// per-ticket override, and setBypassRuleDiscount re-triggers offer processing when the rule
//// is put back so the header discount reappears immediately (4d61216b, 2026-07-09).
//// per-ticket toggle: let the cashier override an automatic transaction-rule
// header discount. When enabled the rule stops driving the header discount and
// the manual/coupon additional discount takes over; disabling re-applies it.
function onToggleBypassRule(enabled) {
	cartStore.setBypassRuleDiscount(enabled);
}

// Split payment state
const splitMode = ref(false);
const splitCount = ref(0);
const splitPaymentIndex = ref(0);

// Round to nearest currency fraction (e.g. 0.05 for CHF)
function roundTo5Centimes(amount) {
	const fraction = getPrecision().smallest_currency_fraction;
	return roundToFraction(amount, fraction || 0.05);
}

const splitAmountOverride = ref(0);
const editingSplitAmount = ref(false);

const splitAmount = computed(() => {
	if (!splitCount.value || splitCount.value < 2) return 0;
	if (splitAmountOverride.value > 0) return splitAmountOverride.value;
	const remaining = remainingAmount.value;
	const peopleLeft = splitCount.value - splitPaymentIndex.value;
	if (peopleLeft <= 1) return roundTo5Centimes(remaining);
	return roundTo5Centimes(Math.ceil((remaining / peopleLeft) * 20) / 20);
});

function activateSplit(count) {
	if (count < 2) return;
	splitMode.value = true;
	splitCount.value = count;
	splitPaymentIndex.value = 0;
	splitAmountOverride.value = 0;
	editingSplitAmount.value = false;
	nextTick(() => {
		setNumpadValue(splitAmount.value);
	});
}

function deactivateSplit() {
	splitMode.value = false;
	splitCount.value = 0;
	splitPaymentIndex.value = 0;
	splitAmountOverride.value = 0;
	editingSplitAmount.value = false;
}

//// Neoffice — whether the ÷2 ÷3 ÷4 N choices are shown under the « Split » button (maintenance#2663): closed by default so that
//// they take no height in the right column. A split that starts or stops closes them, so stopping a split goes back to the
//// compact button; the dialog's open resets them too (see the watch on show).
const splitChoicesOpen = ref(false);
watch(splitMode, () => {
	splitChoicesOpen.value = false;
});

function adjustSplitAmount(direction) {
	const current = splitAmount.value;
	const newAmount = roundTo5Centimes(current + direction);
	if (newAmount > 0 && newAmount <= remainingAmount.value) {
		splitAmountOverride.value = newAmount;
		nextTick(() => setNumpadValue(newAmount));
	}
}

function onSplitAmountEdit(event) {
	const val = Number.parseFloat(event.target.value);
	if (val > 0 && val <= remainingAmount.value) {
		splitAmountOverride.value = roundTo5Centimes(val);
		nextTick(() => setNumpadValue(splitAmountOverride.value));
	}
	editingSplitAmount.value = false;
}

// Tip state
const tipAmount = ref(0);
//// Neoffice — what the cash block said about the surplus of the payment it added (asked on 2026-12-21): the tip the cashier kept, 0 when the whole
//// change goes back. `null` = the block said nothing (an overpayment typed on the numpad): the till's own detection applies, as it always did.
const cashStatedTip = ref(null);
//// Neoffice — tips at a shop till (NeoCoiffeur study, product owner, 09.11.2026: « les pourboires, comme dans le restaurant »).
//// A restaurant till keeps its restaurant's tip settings; a shop till reads its own (POS Settings). The server reads the same
//// two places for the same till (pos_next.api.invoices._tip_settings_of), so the screen never offers a tip the server would drop.
const tipRulesOfTheTill = computed(() =>
	tipRules({
		restaurantMode: restaurantStore.isEnabled,
		restaurantTips: restaurantStore.tipsEnabled,
		restaurantAutoDetect: restaurantStore.autoDetectTip,
		tillTips: settingsStore.tillTipsEnabled,
		tillAutoDetect: settingsStore.tillTipsAutoDetect,
	})
);
const tipsAvailable = computed(() => tipRulesOfTheTill.value.available);
const tipsAutoDetect = computed(() => tipRulesOfTheTill.value.autoDetect);
const showTipDetection = computed(() => {
	//// Neoffice — the tip settings the till follows, a restaurant's or a shop till's (see tipsAvailable above). The tip is shown
	//// as soon as there is one, taken by itself OR turned from the change by the button: with the detection off (a shop till's
	//// default) the cashier otherwise saw a change of 0.00 and nothing that said the tip was kept, nor a way to take it back.
	return tipsAvailable.value && tipAmount.value > 0;
});

const { showWarning, showError, showSuccess, showInfo } = useToast();

const props = defineProps({
	modelValue: Boolean,
	grandTotal: {
		type: Number,
		default: 0,
	},
	// grandTotal is the rounded total when the POS Profile rounds; this is rounded − grand (D-5)
	roundingAdjustment: {
		type: Number,
		default: 0,
	},
	subtotal: {
		type: Number,
		default: 0,
	},
	posProfile: String,
	currency: {
		type: String,
		default: DEFAULT_CURRENCY,
	},
	//// Neoffice — guestPaidAmount: with QR self-ordering at the table, part of the bill
	//// may already have been paid by the guests on their own phones. Upstream has no guest
	//// ordering, so its dialog only ever knew about what this till collected — and would
	//// ask the table to pay twice (214125e5, 2026-03-30 "show remaining to collect in
	//// cart + payment dialog accounts for guest payments").
	guestPaidAmount: {
		type: Number,
		default: 0,
	},
	isOffline: {
		type: Boolean,
		default: false,
	},
	//// Neoffice — the window pays what is left of a sale already booked (see offered())
	paysAnOlderSale: {
		type: Boolean,
		default: false,
	},
	allowPartialPayment: {
		type: Boolean,
		default: false,
	},
	allowCreditSale: {
		type: Boolean,
		default: false,
	},
	allowCustomerCreditPayment: {
		type: Boolean,
		default: false,
	},
	customer: {
		type: [String, Object],
		default: null,
	},
	items: {
		type: Array,
		default: () => [],
	},
	taxAmount: {
		type: Number,
		default: 0,
	},
	discountAmount: {
		type: Number,
		default: 0,
	},
	company: {
		type: String,
		default: "",
	},
	additionalDiscount: {
		type: Number,
		default: 0,
	},
	targetDoctype: {
		type: String,
		default: "Sales Invoice",
	},
	isSubmitting: {
		type: Boolean,
		default: false,
	},
	writeOffLimit: {
		type: Number,
		default: 0,
	},
	allowWriteOff: {
		type: Boolean,
		default: false,
	},
	/** Count of pricing rules / offers currently applied (for badge). */
	appliedOfferCount: {
		type: Number,
		default: 0,
	},
});

const emit = defineEmits([
	"update:modelValue",
	"payment-completed",
	"update-additional-discount",
	"show-offers",
	"show-coupon",
]);

const show = computed({
	get: () => props.modelValue,
	set: (val) => emit("update:modelValue", val),
});

const paymentMethods = ref([]);
const loadingPaymentMethods = ref(false);
const lastSelectedMethod = ref(null);
// "Pay on Receivable Account": AR accounts offered as payment options. Selecting one makes
// it the single active payment way (like Cash); the amount allocated to it becomes the
// invoice outstanding on that account (its debit_to).
const receivableAccounts = ref([]);
const selectedReceivableAccount = ref("");
const customAmount = ref("");
const paymentEntries = ref([]);

//// Neoffice — terminal state, driver-agnostic. driverMappings caches this profile's
//// POS Payment Driver Mapping rows so a Mode of Payment can be routed to a provider +
//// channel; lockedTerminalPayments holds what a terminal already captured, which the
//// cashier must not be able to edit away. Replaces the fork's 12 wallee* refs and its
//// localStorage cache — Payment Intents are server-side now (bd9e2f30, 2026-05-14).
// Unified terminal payments — replaces the legacy Wallee integration.
// `driverMappings` caches the POS Payment Driver Mapping records for this POS
// Profile, keyed by mode_of_payment. `lockedTerminalPayments` holds payment
// entries captured via a terminal driver (Stripe Terminal / TWINT) — locked.
const driverMappings = ref({});
const lockedTerminalPayments = ref([]);
const customerCredit = ref([]);
const customerBalance = ref({
	total_outstanding: 0,
	total_credit: 0,
	net_balance: 0,
});
const loadingCredit = ref(false);

// Wallet state
const walletInfo = ref({
	wallet_enabled: false,
	wallet_exists: false,
	wallet_balance: 0,
	wallet_name: null,
	balance_points: 0,
	magento_loyalty: false,
});
const loadingWallet = ref(false);
const walletPaymentMethods = ref(new Set()); // Set of mode_of_payment names that are wallet payments

//// Neoffice — three blocks with no upstream equivalent, from here to the end of this
//// declaration run:
//// (1) loyalty redemption state — ERPNext owns the loyalty programme but upstream's
////     POS could not spend the points at the till (104959e6 + 64604eda, 2026-03-19);
//// (2) unified terminal state — dialog visibility, the resolved mapping and the
////     usePaymentDriver handles; the dialog kind is derived from the mapping's channel
////     so it can render in idle state BEFORE any intent exists (bd9e2f30 + 958a2264);
//// (3) the TWINT QR mirror — a QR shown only on the cashier's screen makes the buyer
////     lean over the counter, so while a qr_bridge intent awaits the scan we push the
////     pairing token to the customer-facing display and retire it on every close path
////     (14a49016, 2026-06-01 "mirror TWINT QR onto the customer display").
// Loyalty points redemption state
const loyaltyDetails = ref({
	has_loyalty: false,
	loyalty_program: null,
	loyalty_points: 0,
	conversion_factor: 0,
	max_redeemable_amount: 0,
	loyalty_redemption_account: null,
	loyalty_redemption_cost_center: null,
});
const loyaltyRedeemAmount = ref(0); // Amount in currency to redeem
const loyaltyRedeemInput = ref(""); // Input field value (string for controlled input)

// Unified terminal payment state (Stripe Terminal / TWINT QR via usePaymentDriver).
// The driver-agnostic composable handles the Payment Intent lifecycle + SocketIO
// updates; this component only owns the dialog visibility + the method context.
const showTerminalDialog = ref(false);
const terminalCurrentMethod = ref(null); // the Mode of Payment record being collected
const terminalCurrentMapping = ref(null); // resolved POS Payment Driver Mapping (provider/channel/default_device)
const terminalDialogAmount = ref(0); // amount (major units) — pre-filled in the idle dialog, updated on start
const {
	intent: terminalIntent,
	isInFlight: terminalInFlight,
	nextActionType: terminalNextActionType,
	start: startTerminalIntent,
	cancel: cancelTerminalIntent,
	reset: resetTerminalDriver,
} = usePaymentDriver();
//// Neoffice — see onTerminalStart
const saleToCollect = useSaleToCollect();
let askingTheSite = false;

// The dialog is chosen by the mapping's channel:
//   terminal  → CardPresentDialog (Stripe Terminal, Worldline, Saferpay…)
//   qr_bridge → QRPaymentDialog (TWINT via PHP bridge)
// Knowing the kind upfront lets us render the dialog in idle state BEFORE
// any intent exists — and react instantly to the cashier's click.
//// Neoffice — same rule as openTerminalDialog's refusal, in one place (terminalDialogKind).
const currentDialogKind = computed(() => terminalDialogKind(terminalCurrentMapping.value?.channel));

//// Neoffice — "a terminal dialog is actually on screen": the flag alone stayed true with nothing
//// drawn for a channel that has no dialog, which locked the keypad and "Complete" with nothing to
//// close. This, not showTerminalDialog, is what the terminal guards read.
const terminalDialogOnScreen = computed(() =>
	isTerminalDialogOnScreen({
		open: showTerminalDialog.value,
		channel: terminalCurrentMapping.value?.channel,
	})
);

//// Neoffice — PaymentDialog stays mounted between sales, so a terminal dialog left open with no
//// payment started must not outlive the payment dialog. An intent that exists is left alone: its
//// own success / failure / cancel path closes it, and reopening the dialog shows where it stands.
watch(
	() => props.modelValue,
	(open) => {
		if (open || !showTerminalDialog.value || terminalInFlight.value || terminalIntent.value) return;
		showTerminalDialog.value = false;
		terminalCurrentMethod.value = null;
		terminalCurrentMapping.value = null;
		resetTerminalDriver();
	}
);

// ---------------------------------------------------------------------------
// Mirror the QR-bridge (TWINT) QR onto the customer-facing display so the
// buyer can scan it on the screen turned towards them — not just on the
// cashier's screen. While a qr_bridge intent is awaiting the scan we push the
// pairing token to the display; once it reaches a terminal state (or the
// dialog closes / the intent resets) we retire it. A single watcher covers
// every close path (succeeded / failed / cancel / close).
// ---------------------------------------------------------------------------
function _extractPairingToken(intent) {
	const payload = intent?.next_action_payload;
	if (!payload) return null;
	if (typeof payload === "string") {
		try {
			return JSON.parse(payload).pairing_token ?? null;
		} catch {
			return null;
		}
	}
	return payload.pairing_token ?? null;
}

let _qrPushedForToken = null;

watch(
	() => {
		const it = terminalIntent.value;
		return {
			kind: currentDialogKind.value,
			status: it?.status ?? null,
			token: _extractPairingToken(it),
		};
	},
	({ kind, status, token }) => {
		const awaitingScan =
			kind === "qr" && !!token && (status === "requires_action" || status === "processing");

		if (awaitingScan) {
			if (_qrPushedForToken !== token) {
				_qrPushedForToken = token;
				const it = terminalIntent.value;
				const amountMajor = (it?.amount || 0) / 100 || terminalDialogAmount.value || 0;
				pushPaymentQR({
					pairing_token: token,
					amount: amountMajor,
					currency: props.currency || "CHF",
					mode_of_payment: terminalCurrentMethod.value?.mode_of_payment || null,
					provider: terminalCurrentMapping.value?.provider || null,
				});
			}
		} else if (_qrPushedForToken) {
			_qrPushedForToken = null;
			clearPaymentQR();
		}
	},
	{ deep: false }
);

// Delivery date for Sales Orders
const deliveryDate = ref("");
const today = new Date().toISOString().split("T")[0];
const isSalesOrder = computed(() => props.targetDoctype === "Sales Order");

// Column refs for height matching
const rightColumnRef = ref(null);
const rightColumnMinHeight = ref("auto");

// Use responsive payment composable for viewport tracking and dynamic sizing
const {
	dynamicDialogSize,
	isMobileView,
	dialogContentMaxHeight,
	//// Neoffice — see the right column (maintenance#1976)
	paymentBodyMaxHeight,
	dynamicLeftColumnHeight,
	isCompactMode,
	isSmallMobile,
	dynamicGap,
	dynamicTextSize,
	dynamicButtonHeight,
	mobileButtonSize,
	dynamicNumpadSize,
} = useResponsivePayment();

//// Neoffice — the right column on a desktop: within the dialog's height, and its measured height no more than that (maintenance#1976)
const rightColumnBounds = computed(() => ({
	maxHeight: paymentBodyMaxHeight.value,
	minHeight:
		rightColumnMinHeight.value === "auto"
			? undefined
			: `min(${rightColumnMinHeight.value}, ${paymentBodyMaxHeight.value})`,
}));

// Calculate and sync column heights when dialog opens
function syncColumnHeights() {
	nextTick(() => {
		if (rightColumnRef.value) {
			const rightHeight = rightColumnRef.value.offsetHeight;
			// Preserve initial height to prevent shrinking when Quick Amounts is hidden
			rightColumnMinHeight.value = `${rightHeight}px`;
		}
	});
}

// Watch for dialog open to sync heights
watch(
	() => props.modelValue,
	(isOpen) => {
		if (isOpen) {
			// Reset min height when dialog opens so we can measure fresh
			rightColumnMinHeight.value = "auto";
			// Small delay to ensure DOM is rendered
			setTimeout(syncColumnHeights, 100);
		}
	}
);

// Handle Enter key from numpad keyboard input
function handleNumpadEnter(value) {
	//// Neoffice — the cash block answers Enter itself: what it shows is what is added (or paid, when it shows the exact amount)
	if (showCashBlock.value && cashBlock.value) {
		cashBlock.value.enter();
		return;
	}
	if (value > 0 && lastSelectedMethod.value) {
		numpadAddPayment();
	} else if (!value && exactCashMethod.value) {
		payExactCash();
	} else if (remainingAmount.value === 0 && totalPaid.value > 0 && canComplete.value) {
		// If fully paid and can complete, trigger complete payment
		completePayment();
	}
}

// Use numpad composable for keypad input handling with keyboard support
const { numpadDisplay, numpadValue, numpadInput, numpadBackspace, numpadClear, setNumpadValue } =
	usePaymentNumpad({
		//// Neoffice — off while a card / TWINT terminal dialog is on screen or its payment is in
		//// flight: upstream's window-level Enter would otherwise book "Exact cash" for the remainder
		//// and complete the sale under our CardPresentDialog / QRPaymentDialog, and the digits typed
		//// into that dialog's own numpad would land in this one too (see terminalPaymentGuard.js).
		isEnabled: computed(() =>
			isPaymentKeypadEnabled({
				dialogOpen: props.modelValue,
				terminalDialogShown: terminalDialogOnScreen.value,
				terminalInFlight: terminalInFlight.value,
			})
		),
		onEnter: handleNumpadEnter,
	});

// Mobile custom amount state
const mobileCustomAmount = ref("");

function addMobileCustomPayment() {
	const amount = Number.parseFloat(mobileCustomAmount.value);
	if (amount > 0 && lastSelectedMethod.value) {
		addCustomPayment(lastSelectedMethod.value, amount);
		mobileCustomAmount.value = "";
	}
}

function numpadAddPayment() {
	if (numpadValue.value > 0 && lastSelectedMethod.value) {
		addCustomPayment(lastSelectedMethod.value, numpadValue.value);
		numpadClear();
	}
}

// Additional discount state
const localAdditionalDiscount = ref(0);
// Initialize discount type from settings (default to percentage if enabled, otherwise amount)
const additionalDiscountType = ref(settingsStore.usePercentageDiscount ? "percentage" : "amount");

//// Neoffice — the method the window opens on. Upstream always picks the till's default one, else the first; a till that asks the
//// method at each sale (setting `ask_payment_method`, asked on 2026-12-22) picks none, and a list read again leaves the cashier's pick alone.
function openOnAMethod() {
	if (settingsStore.askPaymentMethod) return;
	lastSelectedMethod.value = methodToOpenOn(paymentMethods.value);
}

//// Neoffice — the rest of an older sale is paid by a Payment Entry, which does not say how many notes were handed over: the server refuses them there,
//// so the window does not offer them (asked on 2026-12-21)
const offered = (methods) => (props.paysAnOlderSale ? methods.filter((method) => !method.currency) : methods);

const paymentMethodsResource = createResource({
	url: "pos_next.api.pos_profile.get_payment_methods",
	makeParams() {
		return {
			pos_profile: props.posProfile,
		};
	},
	auto: false,
	onSuccess(data) {
		//// Neoffice — see offered(): the rest of an older sale is not paid with the notes of another currency
		paymentMethods.value = offered(data?.message || data || []);
		// Set first method as last selected for quick amounts
		if (paymentMethods.value.length > 0) {
			//// Neoffice — none at a till that asks the method at each sale (see openOnAMethod)
			openOnAMethod();
		}
		// Identify wallet payment methods
		identifyWalletPaymentMethods();
	},
});

// Receivable accounts for "Pay on Receivable Account" (empty unless credit sales enabled)
const receivableAccountsResource = createResource({
	url: "pos_next.api.pos_profile.get_receivable_accounts",
	makeParams() {
		return {
			pos_profile: props.posProfile,
		};
	},
	auto: false,
	onSuccess(data) {
		receivableAccounts.value = data?.message || data || [];
	},
});

const customerCreditResource = createResource({
	url: "pos_next.api.credit_sales.get_available_credit",
	makeParams() {
		const customerName = props.customer?.name || props.customer;
		log.debug("[PaymentDialog] Fetching credit for customer:", customerName);
		return {
			customer: customerName,
			company: props.company,
			pos_profile: props.posProfile,
		};
	},
	auto: false,
	onSuccess(data) {
		log.debug("[PaymentDialog] Customer credit loaded:", data);
		customerCredit.value = data || [];
		// Note: loadingCredit is managed by customerBalanceResource since it provides the net_balance for UI
		log.debug("[PaymentDialog] Total available credit:", totalAvailableCredit.value);
	},
	onError(error) {
		log.error("[PaymentDialog] Error loading customer credit:", error);
		customerCredit.value = [];
		// Note: loadingCredit is managed by customerBalanceResource since it provides the net_balance for UI
	},
});

//// Neoffice — a customer whose advance the site offers the till as her credit (what she asked to keep of a down payment paid online beyond her sale, NeoSalon voie 4,
//// 19.11.2026) is offered it even where the till's credit setting is off: the balance says `offered_credit`, and her credit sources are read before the block shows.
const customerBalanceResource = createResource({
	url: "pos_next.api.credit_sales.get_customer_balance",
	makeParams() {
		const customerName = props.customer?.name || props.customer;
		log.debug("[PaymentDialog] Fetching balance for customer:", customerName);
		return {
			customer: customerName,
			company: props.company,
		};
	},
	auto: false,
	onSuccess(data) {
		log.debug("[PaymentDialog] Customer balance loaded:", data);
		//// Neoffice — settled once the credit sources are listed, when the site offers this customer some (see above)
		const settle = () => {
			customerBalance.value = data || {
				total_outstanding: 0,
				total_credit: 0,
				net_balance: 0,
			};
			log.debug("[PaymentDialog] Net balance:", customerBalance.value.net_balance);
			loadingCredit.value = false;
		};
		//// Neoffice — see above: the credit offered by the site is listed before the block appears, never an empty list behind a button
		if (Number(data?.offered_credit) > 0 && !(props.allowCreditSale || props.allowCustomerCreditPayment)) {
			customerCreditResource.fetch().then(settle, settle);
		} else {
			settle();
		}
	},
	onError(error) {
		log.error("[PaymentDialog] Error loading customer balance:", error);
		customerBalance.value = {
			total_outstanding: 0,
			total_credit: 0,
			net_balance: 0,
		};
		loadingCredit.value = false;
	},
});

// Wallet resource
const walletInfoResource = createResource({
	url: "pos_next.api.wallet.get_wallet_info",
	makeParams() {
		const customerName = props.customer?.name || props.customer;
		log.debug("[PaymentDialog] Fetching wallet info for customer:", customerName);
		return {
			customer: customerName,
			company: props.company,
			pos_profile: props.posProfile,
		};
	},
	auto: false,
	onSuccess(data) {
		log.debug("[PaymentDialog] Wallet info loaded:", data);
		walletInfo.value = data || {
			wallet_enabled: false,
			wallet_exists: false,
			wallet_balance: 0,
			wallet_name: null,
			balance_points: 0,
			magento_loyalty: false,
		};
		loadingWallet.value = false;
	},
	onError(error) {
		log.error("[PaymentDialog] Error loading wallet info:", error);
		walletInfo.value = {
			wallet_enabled: false,
			wallet_exists: false,
			wallet_balance: 0,
			wallet_name: null,
		};
		loadingWallet.value = false;
	},
});

// Identify which payment methods are wallet payments (batch query)
async function identifyWalletPaymentMethods() {
	walletPaymentMethods.value = new Set();

	if (paymentMethods.value.length === 0) return;

	try {
		// Single batch API call instead of N individual calls
		const methodNames = paymentMethods.value.map((m) => m.mode_of_payment);
		const result = await call("pos_next.api.pos_profile.get_wallet_payment_flags", {
			methods: methodNames,
		});

		if (result) {
			for (const [methodName, isWallet] of Object.entries(result)) {
				if (isWallet) {
					walletPaymentMethods.value.add(methodName);
					log.debug("[PaymentDialog] Wallet payment method identified:", methodName);
				}
			}
		}
	} catch (error) {
		log.error("[PaymentDialog] Error checking wallet payment methods:", error);
	}
}

// Check if a payment method is a wallet payment
//// Neoffice — loyalty redemption helpers (fetch, apply, max, controlled input).
//// Upstream's POS shows nothing of the ERPNext loyalty programme, so points could only
//// be spent by editing the invoice afterwards. The redemption is capped by both the
//// programme's max_redeemable_amount and what is left to pay (104959e6 + 64604eda,
//// 2026-03-19 "native loyalty points redemption in POS payment dialog").
// Fetch loyalty details for the selected customer
async function fetchLoyaltyDetails() {
	try {
		const customerName = props.customer?.name || props.customer;
		const result = await call("pos_next.api.wallet.get_loyalty_details", {
			customer: customerName,
			company: props.company,
		});
		if (result) {
			loyaltyDetails.value = result;
			log.debug("[PaymentDialog] Loyalty details loaded:", result);
		}
	} catch (error) {
		log.warn("[PaymentDialog] Failed to load loyalty details:", error);
		loyaltyDetails.value = {
			has_loyalty: false,
			loyalty_points: 0,
			conversion_factor: 0,
			max_redeemable_amount: 0,
		};
	}
}

// Apply loyalty points as redemption (reduces remaining amount)
function applyLoyaltyRedeem(amount) {
	const maxAmount = Math.min(
		loyaltyDetails.value.max_redeemable_amount,
		roundCurrency(props.grandTotal) - totalPaid.value
	);
	loyaltyRedeemAmount.value = roundCurrency(Math.min(amount, maxAmount));
	log.debug("[PaymentDialog] Loyalty redeem applied:", {
		amount: loyaltyRedeemAmount.value,
		points: Math.ceil(loyaltyRedeemAmount.value / loyaltyDetails.value.conversion_factor),
	});
}

// Handle loyalty input change with validation
function onLoyaltyInputChange(value) {
	loyaltyRedeemInput.value = value;
	const amount = Number.parseFloat(value) || 0;
	if (amount <= 0) {
		loyaltyRedeemAmount.value = 0;
		return;
	}
	applyLoyaltyRedeem(amount);
}

// Apply max loyalty (fill remaining or max available)
function applyMaxLoyalty() {
	const maxAmount = Math.min(
		loyaltyDetails.value.max_redeemable_amount,
		roundCurrency(props.grandTotal)
	);
	loyaltyRedeemInput.value = maxAmount.toString();
	applyLoyaltyRedeem(maxAmount);
}

// Clear loyalty redemption
function clearLoyaltyRedeem() {
	loyaltyRedeemAmount.value = 0;
	loyaltyRedeemInput.value = "";
}

function isWalletPaymentMethod(methodName) {
	return walletPaymentMethods.value.has(methodName);
}

// Check if a payment method is a cash payment (allows overpayment/change)
function isCashPaymentMethod(method) {
	if (!method) return false;
	// Check by account_type first (most reliable - from linked Account)
	const accountType = (method.account_type || "").toLowerCase();
	if (accountType === "cash") return true;
	// Fallback to Mode of Payment type
	const type = (method.type || "").toLowerCase();
	if (type === "cash") return true;
	// Check by mode_of_payment name as fallback
	const name = (method.mode_of_payment || "").toLowerCase();
	return name.includes("cash") || name.includes("نقد") || name.includes("نقدي");
}

// Check if a payment method posts to a Receivable account (requires customer)
function isReceivablePaymentMethod(method) {
	if (!method) return false;
	return (method.account_type || "").toLowerCase() === "receivable";
}

function getCustomerName() {
	if (!props.customer) return "";
	if (typeof props.customer === "string") return props.customer;
	return props.customer?.name || props.customer?.customer_name || "";
}

const requiresCustomerForPayment = computed(() => {
	if (selectedReceivableAccount.value) return true;
	return paymentEntries.value.some((entry) => {
		const method = paymentMethods.value.find(
			(m) => m.mode_of_payment === entry.mode_of_payment
		);
		return isReceivablePaymentMethod(method);
	});
});

const hasCustomerForPayment = computed(() => !!getCustomerName());

// Get available wallet balance for payment (considering already added wallet payments)
const availableWalletBalance = computed(() => {
	const totalWalletPayments = paymentEntries.value
		.filter((p) => isWalletPaymentMethod(p.mode_of_payment))
		.reduce((sum, p) => sum + (p.amount || 0), 0);
	return Math.max(0, walletInfo.value.wallet_balance - totalWalletPayments);
});

// Filter payment methods - hide wallet methods when loyalty is not enabled
const filteredPaymentMethods = computed(() => {
	return paymentMethods.value.filter((method) => {
		// If it's a wallet payment method, only show when loyalty/wallet is enabled
		if (isWalletPaymentMethod(method.mode_of_payment)) {
			return walletInfo.value.wallet_enabled;
		}
		return true;
	});
});

// Sales Persons state
const salesPersons = ref([]);
const selectedSalesPersons = ref([]);
const salesPersonSearch = ref("");
const loadingSalesPersons = ref(false);
//// Neoffice — whether the list of the till was read (answered by the server, online): an empty list that was read says nobody can be chosen, an empty list that was not says nothing (neoffice-maintenance#3109)
const salesPersonsRead = ref(false);
const salesPersonDropdownOpen = ref(false);
const salesPersonDropdownRef = ref(null);

const salesPersonsResource = createResource({
	url: "pos_next.api.pos_profile.get_sales_persons",
	makeParams() {
		return {
			pos_profile: props.posProfile,
		};
	},
	auto: false,
	onSuccess(data) {
		log.debug("[PaymentDialog] Sales persons loaded:", data);
		const persons = data?.message || data || [];
		salesPersons.value = persons;
		salesPersonsRead.value = true; //// Neoffice — the list was read, whatever it holds (neoffice-maintenance#3109)
		loadingSalesPersons.value = false;
		// Cache for offline use
		if (persons.length > 0 && props.posProfile) {
			//// Neoffice — `is_mine` says who the cashier is: it belongs to the user who loaded the list, and the cache is read by
			//// whoever opens this till next, so it is not kept (NeoCoiffeur study, 09.11.2026).
			const personsWithProfile = persons.map(({ is_mine: _mine, ...p }) => ({
				...p,
				pos_profile: props.posProfile,
			}));
			offlineWorker.cacheSalesPersons(personsWithProfile).catch(() => {});
		}
		//// Neoffice — the list has arrived: choose the cashier's own sales person if the dialog is already open on none
		selectMySalesPerson();
	},
	onError(error) {
		log.error("[PaymentDialog] Error loading sales persons:", error);
		salesPersons.value = [];
		salesPersonsRead.value = false; //// Neoffice — a failed read says nothing of who can be chosen (neoffice-maintenance#3109)
		loadingSalesPersons.value = false;
	},
});

// Computed: Available sales persons (exclude already selected, filter by search)
const availableSalesPersons = computed(() => {
	const selectedIds = selectedSalesPersons.value.map((p) => p.sales_person);
	const searchLower = (salesPersonSearch.value || "").toLowerCase();

	return salesPersons.value
		.filter((person) => {
			// Exclude already selected
			if (selectedIds.includes(person.name)) {
				return false;
			}
			// Filter by search term if provided
			if (searchLower) {
				const name = (person.sales_person_name || person.name || "").toLowerCase();
				return name.includes(searchLower);
			}
			return true;
		})
		.slice(0, 10); // Limit to 10 results for performance
});

// Computed: Total allocation percentage
const totalSalesAllocation = computed(() => {
	return selectedSalesPersons.value.reduce((sum, p) => sum + (p.allocated_percentage || 0), 0);
});

// Computed: Validation - sales person is required when enabled and online,
// unless every cart line already has an item-level sales person.
//// Neoffice — only the lines that ask for a person count, as the server counts them: a free line and a line worth nothing ask for none, a service always asks, a product only when
//// the till follows the sales of products by person too (NeoSalon, lot G1, product owner, 09.11.2026). Upstream counted every line that is not a gift, so a till could block
//// a sale the server would have let through.
const linesThatAskForAPerson = computed(() =>
	(props.items || []).filter((item) =>
		lineAsksForAPerson(item, { productsTracked: settingsStore.trackProductSalesByPerson })
	)
);
//// Neoffice — every billable line names its person: the choice of the whole sale has nothing to reach, so the window shows the people and sends no team of its own (neoffice-maintenance#3184)
const everyLineKeepsItsPerson = computed(() => everyLineNamesItsPerson(props.items));
const someLinesKeepTheirPerson = computed(() => someLinesNameTheirPerson(props.items));
const personsOfTheLinesList = computed(() => personsOfTheLines(props.items));
const keptPersonLabel = computed(() =>
	whoKeepsLabel(kindOfLines(props.items), everyLineKeepsItsPerson.value)
);
//// Neoffice — what the sale sends as its own team (none where every line names its person: the lines carry the people)
const salesTeamOfTheInvoice = computed(() =>
	salesTeamOfTheSale({ lines: props.items, selected: selectedSalesPersons.value })
);
//// Neoffice — the question in the words of what was done (« Who did the work? » of a service, « Who sold it? » of a product) where the site tells the kinds.
const salesPersonLabel = computed(() => whoLabel(kindOfLines(props.items)));

//// Neoffice — nobody can be chosen: the list was read and holds nobody (a company with no sales person yet, one whose people all rent their chair). The server asks for nobody there either, so the field is neither starred nor blocking (neoffice-maintenance#3109)
const nobodyToChoose = computed(() =>
	nobodyCanBeChosen({ listRead: salesPersonsRead.value, offered: salesPersons.value.length })
);
//// Neoffice — whether the sale asks for a person at all: the rule is in utils/salesPersonLines.js (offline, no line that asks, every line covered, nobody to choose: no)
const salesPersonRequired = computed(() =>
	salesPersonIsRequired({
		enabled: settingsStore.enableSalesPersons,
		offline: props.isOffline,
		lines: props.items,
		productsTracked: settingsStore.trackProductSalesByPerson,
		listRead: salesPersonsRead.value,
		offered: salesPersons.value.length,
	})
);

const isSalesPersonValid = computed(() => {
	//// Neoffice — not asked for (feature disabled, offline, no line asks, every line covered, nobody to choose): always valid
	if (!salesPersonRequired.value) {
		return true;
	}
	// At least one sales person must be selected at invoice level
	return selectedSalesPersons.value.length > 0;
});

// Helper functions for sales persons
function addSalesPerson(person) {
	// For Single mode, replace the existing selection with 100%
	if (settingsStore.isSingleSalesPerson) {
		selectedSalesPersons.value = [
			{
				sales_person: person.name,
				sales_person_name: person.sales_person_name || person.name,
				allocated_percentage: 100,
				commission_rate: person.commission_rate,
			},
		];
		// Close dropdown after single selection
		salesPersonSearch.value = "";
		salesPersonDropdownOpen.value = false;
	} else {
		// For Multiple mode, add to the list and redistribute evenly
		selectedSalesPersons.value.push({
			sales_person: person.name,
			sales_person_name: person.sales_person_name || person.name,
			allocated_percentage: 0, // Will be recalculated
			commission_rate: person.commission_rate,
		});
		// Redistribute commission evenly among all selected
		redistributeCommission();
		// Keep dropdown open for multiple selection, just clear search
		salesPersonSearch.value = "";
		// Keep dropdown open so user can continue selecting
	}
}

function removeSalesPerson(personName) {
	const index = selectedSalesPersons.value.findIndex((p) => p.sales_person === personName);
	if (index > -1) {
		selectedSalesPersons.value.splice(index, 1);
		// Redistribute commission among remaining
		if (selectedSalesPersons.value.length > 0) {
			redistributeCommission();
		}
	}
}

function clearSalesPersons() {
	selectedSalesPersons.value = [];
	salesPersonSearch.value = "";
}

//// Neoffice — the sales person of the sale is the cashier's own when he has one (« if I open the till with an employee account,
//// the person is already chosen: Luc is Luc, but I can put Sonia », product owner, 09.11.2026). The server marks the row whose
//// Employee is the signed-in user (`is_mine`); the rule is in utils/mySalesPerson.js. The cross on the chosen person still clears it.
function selectMySalesPerson() {
	const mine = mySalesPerson({
		enabled: settingsStore.enableSalesPersons,
		selected: selectedSalesPersons.value,
		persons: salesPersons.value,
		//// Neoffice — the person chosen in « Who did the work? » above the cart comes first (NeoSalon, lot G1): Luc's till serving Sonia's customer starts the payment with Sonia
		preferred: useWhoServesStore().person?.sales_person,
	});
	if (mine) addSalesPerson(mine);
}

//// Neoffice — what the lines of the sale are, asked once per item (the cart asked for the ones it added; a sale read back from a draft has not asked yet).
watch(
	() => [props.posProfile, settingsStore.enableSalesPersons, (props.items || []).map((item) => item.item_code).join(",")],
	() => {
		if (settingsStore.enableSalesPersons && props.posProfile) {
			loadItemKinds(
				props.posProfile,
				(props.items || []).map((item) => item.item_code)
			);
		}
	},
	{ immediate: true }
);

// Force re-fetch sales persons — from server when online, from cache when offline
async function refreshSalesPersons() {
	if (loadingSalesPersons.value) return;
	loadingSalesPersons.value = true;
	if (props.isOffline) {
		try {
			const cached = await offlineWorker.getCachedSalesPersons(props.posProfile);
			salesPersons.value = cached || [];
		} catch {
			salesPersons.value = [];
		}
		loadingSalesPersons.value = false;
	} else {
		salesPersonsResource.fetch();
	}
}

// Auto-retry fetch when dropdown opens and list is empty
function onSalesPersonFocus() {
	salesPersonDropdownOpen.value = true;
	// If list is empty and not loading, re-fetch as a safety net
	if (salesPersons.value.length === 0 && !loadingSalesPersons.value && props.posProfile) {
		refreshSalesPersons();
	}
}

// Redistribute commission evenly among all selected sales persons
function redistributeCommission() {
	const count = selectedSalesPersons.value.length;
	if (count === 0) return;

	const evenShare = 100 / count;
	selectedSalesPersons.value.forEach((person) => {
		person.allocated_percentage = evenShare;
	});
}

// Handle blur event for dropdown
function handleSalesPersonBlur() {
	// Delay closing to allow click events on dropdown items
	setTimeout(() => {
		salesPersonDropdownOpen.value = false;
	}, 150);
}

// Load payment methods - from cache if offline, from server if online
async function loadPaymentMethods() {
	// Guard: Don't load if posProfile is not set or already loading
	if (!props.posProfile) {
		log.warn("PaymentDialog: Cannot load payment methods - posProfile is not set");
		return;
	}

	// Skip if already loading or already loaded for this profile
	if (loadingPaymentMethods.value) {
		return;
	}

	loadingPaymentMethods.value = true;

	// Load from cache using worker
	const loadCachedPaymentMethods = async () => {
		const cached = await offlineWorker.getCachedPaymentMethods(props.posProfile);
		if (cached && cached.length > 0) {
			//// Neoffice — see offered()
			paymentMethods.value = offered(cached);
			//// Neoffice — none at a till that asks the method at each sale (see openOnAMethod)
			openOnAMethod();
		}
	};

	try {
		if (props.isOffline) {
			await loadCachedPaymentMethods();
		} else {
			// Load from server when online; a failed request (offline not detected yet,
			// e.g. right after an offline start) falls back to the cache
			await paymentMethodsResource.fetch().catch(loadCachedPaymentMethods);
			// Receivable accounts for "Pay on Receivable Account" (online only)
			receivableAccountsResource.fetch();
		}
	} catch (error) {
		log.error("Error loading payment methods:", error);
	} finally {
		loadingPaymentMethods.value = false;
	}
}

//// Neoffice — the rate of the notes of another currency is the session's, and a till manager may change it during the day: read again when the window
//// opens and when a session opens (the list itself is read once, when the till starts), with the copy the till sells from offline (asked on 2026-12-21).
async function refreshCurrencyRates() {
	if (props.isOffline || !props.posProfile || !paymentMethods.value.some((method) => method.currency)) return;
	const read = await cachePaymentMethodsFromServer(props.posProfile).catch(() => null);
	for (const method of paymentMethods.value) {
		const now = method.currency && read?.payment_methods?.find((one) => one.mode_of_payment === method.mode_of_payment);
		//// Neoffice — and how the change is given, which the till manager may turn during the day (2026-12-24)
		if (now) Object.assign(method, { rate: now.rate, change_in_currency: now.change_in_currency });
	}
}
watch(() => cartStore.posOpeningShift, refreshCurrencyRates);

// Currency symbol for display
const currencySymbol = computed(() => getCurrencySymbol(props.currency));

//// Neoffice — what already went back for the parts paid in the notes of another currency; the rest of such a ticket cannot stay owed: ERPNext counts
//// the whole worth of the notes as paid as long as the ticket is not covered, and the change would be nowhere (asked on 2026-12-21).
const changeGivenOnParts = computed(() => changeOfTheParts(paymentEntries.value));
const partsMustBePaid = computed(() => changeGivenOnParts.value > 0 && remainingAmount.value > 0);

const totalPaid = computed(() => {
	//// Neoffice — less what went back at once for a part paid in the notes of another currency: 30 € taken for 25.00 are worth 27.90, 2.90 went back (asked on 2026-12-21).
	const sum = paymentEntries.value.reduce((sum, entry) => sum + (entry.amount || 0), 0) - changeGivenOnParts.value;
	//// Neoffice — what the guests already paid from their phones counts as paid. Without
	//// it the dialog would ask the table for the whole bill again (214125e5, 2026-03-30
	//// "show remaining to collect in cart + payment dialog accounts for guest payments").
	// Include guest payments already collected via QR/Wallee
	return roundCurrency(sum + (props.guestPaidAmount || 0));
});

// Customer credit payment is enabled if either:
// - allowCreditSale is enabled (allows going into debt AND using credit)
// - allowCustomerCreditPayment is enabled (only allows using positive credit)
const customerCreditEnabled = computed(() => {
	//// Neoffice — or the site offers this customer an advance of hers (see customerBalanceResource above)
	return props.allowCreditSale || props.allowCustomerCreditPayment || Number(customerBalance.value.offered_credit) > 0;
});

const totalAvailableCredit = computed(() => {
	// Use net_balance: negative means customer has credit, positive means they owe
	// Return negative of net_balance so positive = credit available, negative = outstanding
	return roundCurrency(-customerBalance.value.net_balance);
});

// Remaining credit after deducting what's already been applied as payment
const remainingAvailableCredit = computed(() => {
	const usedCredit = getMethodTotal("Customer Credit");
	const remaining = totalAvailableCredit.value - usedCredit;
	return remaining > 0 ? roundCurrency(remaining) : 0;
});

//// Neoffice — upstream's own computation (develop 74d22c81), taken as it is on 28.12.2026: ours counted before the line discounts, 10.00 for « 10 % » where an invoice of the desk takes 8.00
// The total the invoice discount applies to: the subtotal after line discounts
// (the server measures the manual invoice discount on it).
const invoiceDiscountBase = computed(() => {
	const lineDiscounts = props.items.reduce(
		(sum, item) => sum + (Number.parseFloat(item.discount_amount) || 0),
		0
	);
	return Math.max(props.subtotal - lineDiscounts, 0);
});

// Calculate the actual discount amount based on type (percentage or fixed amount)
const calculatedAdditionalDiscount = computed(() => {
	if (additionalDiscountType.value === "percentage") {
		return roundCurrency((invoiceDiscountBase.value * localAdditionalDiscount.value) / 100);
	}
	return roundCurrency(localAdditionalDiscount.value);
});

//// Neoffice — the amount to collect is the grand total MINUS the loyalty points being
//// redeemed. Upstream had no redemption, so it compared everything against grandTotal
//// directly; keeping that would have asked the customer for money the points already
//// covered (104959e6, 2026-03-19 "native loyalty points redemption in POS payment
//// dialog").
// Effective grand total after loyalty points redemption
const effectiveGrandTotal = computed(() => {
	return roundCurrency(props.grandTotal) - roundCurrency(loyaltyRedeemAmount.value || 0);
});

// D-R2-14: why an invoice discount on an F&F cart may not apply
const fnfDiscountConflict = computed(() =>
	localAdditionalDiscount.value > 0
		? invoiceDiscountFnfConflict({
				items: props.items,
				invoiceDiscount: calculatedAdditionalDiscount.value,
				formatAmount: formatCurrency,
		  })
		: ""
);

const remainingAmount = computed(() => {
	//// Neoffice — remaining is measured against effectiveGrandTotal, not grandTotal, so
	//// redeemed points actually reduce what is still due (104959e6, 2026-03-19).
	const remaining = effectiveGrandTotal.value - totalPaid.value;
	return remaining > 0 ? roundCurrency(remaining) : 0;
});

//// Neoffice — an appointment paid ahead online whose sale then shrank: the online money beyond the sale (`guestPaidAmount`) is not in the drawer, so it is
//// NOT change (it was handed back in cash on paper while the card kept the money). The till says it and books the sale: the difference stays on the customer's
//// account as a credit of hers (the salon's choice, 19.11.2026; the invoice takes no more of the down payment than it is worth, theme booking/deposit.py).
//// A restaurant gives it back from its drawer: the tip a guest leaves on a phone is counted apart (voie 4, 19.11.2026; tipOfTheChange below, 25.12.2026).
const onlineSurplus = computed(() =>
	restaurantStore?.isEnabled ? 0 : onlineSurplusOf(props.guestPaidAmount, effectiveGrandTotal.value)
);

//// Neoffice — an appointment whose money came ahead, online, in full (a down payment as big as the sale, or a sale that shrank under it) has nothing left to
//// collect: it is booked with no payment line of the till, the money being on the invoice already (voie 4, 19.11.2026).
//// Neoffice — the cashier's choice for what was paid online beyond the sale: back on the card that paid (by default), or kept as the customer's credit when she asks.
const keepOnlineSurplusAsCredit = ref(false);
watch(onlineSurplus, (surplus) => {
	if (surplus <= 0) keepOnlineSurplusAsCredit.value = false;
});

//// Neoffice — the bill of a table too (25.12.2026): its Pay button was greyed, and the order stayed open for good (InvoiceCart.vue)
const paidAheadInFull = computed(() => coversTheSale(props.guestPaidAmount, effectiveGrandTotal.value));

const changeAmount = computed(() => {
	//// Neoffice — change is measured against effectiveGrandTotal too: otherwise redeemed
	//// points would be handed back to the customer as cash (104959e6, 2026-03-19).
	//// And what was paid online beyond the sale is apart: it is no cash change (onlineSurplus above).
	return cashChangeOf(totalPaid.value, effectiveGrandTotal.value, onlineSurplus.value);
});

//// Neoffice — in a restaurant an overpayment is a tip far more often than change, so
//// when auto-detection is on the surplus is proposed as a tip instead of opening the
//// drawer. Retail keeps upstream's behaviour (a750c5e3, 2026-03-23 "add tip/pourboire
//// management for restaurant module"); moved below its declaration by 6c7e3884 the
//// next day because the production build hit a temporal-dead-zone error.
// Auto-set tip when change amount changes (if tips enabled)
watch(
	() => changeAmount.value,
	(newChange) => {
		//// Neoffice — the tip settings the till follows, a restaurant's or a shop till's (see tipsAvailable). The change that the cash block said
		//// to give back is change, not a tip taken by itself: only what the cashier kept (cashStatedTip) is a tip then (asked on 2026-12-21).
		tipAmount.value = tipOfTheChange({
			change: newChange,
			available: tipsAvailable.value,
			autoDetect: tipsAutoDetect.value,
			statedTip: cashStatedTip.value,
			//// And what the guests had paid from a phone beyond a bill that shrank since is given back to them (25.12.2026)
			paidAhead: onlineSurplusOf(props.guestPaidAmount, effectiveGrandTotal.value),
		});
		if (!(newChange > 0)) cashStatedTip.value = null;
	}
);

// ===========================================
// Write-Off Logic
// When enabled, allows small remaining amounts to be written off
// ===========================================

// Check if write-off is possible for the current remaining amount
const canWriteOff = computed(() => {
	// Write-off is only possible if:
	// 1. Write-off is allowed (setting enabled and limit > 0)
	// 2. There is a remaining amount to write off
	// 3. Remaining amount is within the write-off limit
	// 4. There is at least one payment entry
	return (
		props.allowWriteOff &&
		props.writeOffLimit > 0 &&
		remainingAmount.value > 0 &&
		remainingAmount.value <= props.writeOffLimit &&
		paymentEntries.value.length > 0
	);
});

// State to track if user wants to write off
const applyWriteOff = ref(false);

// Slide track ref for write-off slider
const slideTrack = ref(null);

// Slide position (0-100%)
const slidePosition = ref(0);
const isDragging = ref(false);

// Watch applyWriteOff to sync with slidePosition
watch(applyWriteOff, (newVal) => {
	if (!isDragging.value) {
		slidePosition.value = newVal ? 100 : 0;
	}
});

// Smooth slide to activate write-off
const startSlide = (e) => {
	e.preventDefault();
	const track = slideTrack.value;
	if (!track) return;

	isDragging.value = true;
	const rect = track.getBoundingClientRect();
	const trackWidth = rect.width;
	const handleWidth = 48; // w-12 = 3rem = 48px

	const getX = (event) => {
		if (event.touches && event.touches.length > 0) {
			return event.touches[0].clientX - rect.left;
		}
		return event.clientX - rect.left;
	};

	const startX = getX(e);
	const startPosition = slidePosition.value;

	const onMove = (event) => {
		event.preventDefault();
		const currentX = event.touches
			? event.touches[0].clientX - rect.left
			: event.clientX - rect.left;
		const deltaX = currentX - startX;
		const deltaPercent = (deltaX / (trackWidth - handleWidth)) * 100;

		let newPosition = startPosition + deltaPercent;
		newPosition = Math.max(0, Math.min(100, newPosition));
		slidePosition.value = newPosition;
	};

	const onEnd = () => {
		isDragging.value = false;

		// Snap to activated or deactivated based on threshold
		if (slidePosition.value > 40) {
			slidePosition.value = 100;
			applyWriteOff.value = true;
		} else {
			slidePosition.value = 0;
			applyWriteOff.value = false;
		}

		document.removeEventListener("mousemove", onMove);
		document.removeEventListener("mouseup", onEnd);
		document.removeEventListener("touchmove", onMove);
		document.removeEventListener("touchend", onEnd);
	};

	document.addEventListener("mousemove", onMove);
	document.addEventListener("mouseup", onEnd);
	document.addEventListener("touchmove", onMove, { passive: false });
	document.addEventListener("touchend", onEnd);
};

// The amount to be written off (0 if not applying write-off)
const writeOffAmount = computed(() => {
	if (canWriteOff.value && applyWriteOff.value) {
		return remainingAmount.value;
	}
	return 0;
});

// Effective remaining amount after write-off
const effectiveRemainingAmount = computed(() => {
	if (applyWriteOff.value && canWriteOff.value) {
		return 0;
	}
	return remainingAmount.value;
});

// ===========================================
// Exact Amount Validation Logic
// When useExactAmount is enabled:
// - Cash only: allows overpayment (change)
// - Non-cash only: must be exact amount
// - Mixed (cash + non-cash): must be exact total
// ===========================================

// Check if exact amount mode is active
// Note: Backend validation in POS Settings already prevents enabling use_exact_amount
// together with allow_credit_sale or allow_partial_payment
const isExactAmountModeActive = computed(() => {
	return settingsStore.useExactAmount;
});

// Check if payment entries contain any cash payments
const hasCashPayment = computed(() => {
	return paymentEntries.value.some((entry) => {
		const method = paymentMethods.value.find(
			(m) => m.mode_of_payment === entry.mode_of_payment
		);
		return isCashPaymentMethod(method);
	});
});

// Check if payment entries contain any non-cash payments
const hasNonCashPayment = computed(() => {
	return paymentEntries.value.some((entry) => {
		const method = paymentMethods.value.find(
			(m) => m.mode_of_payment === entry.mode_of_payment
		);
		return method && !isCashPaymentMethod(method) && !entry.is_customer_credit;
	});
});

// Check if current payment scenario allows overpayment (change)
const allowsOverpayment = computed(() => {
	// If exact amount mode is not active, allow overpayment
	if (!isExactAmountModeActive.value) return true;

	// If no payments yet, default to allowing overpayment
	if (paymentEntries.value.length === 0) return true;

	// Cash only: allows overpayment
	if (hasCashPayment.value && !hasNonCashPayment.value) return true;

	// Non-cash or mixed: no overpayment allowed
	return false;
});

// Check if current payment is valid according to exact amount rules
const isExactAmountValid = computed(() => {
	if (!isExactAmountModeActive.value) return true;

	// If no payments, it's valid (nothing to validate yet)
	if (paymentEntries.value.length === 0) return true;

	// Cash only: always valid (allows overpayment)
	if (hasCashPayment.value && !hasNonCashPayment.value) return true;

	// Non-cash or mixed: total paid must not exceed grand total
	return totalPaid.value <= roundCurrency(props.grandTotal);
});

const hasRounding = computed(() => !isZeroTotal(Number(props.roundingAdjustment) || 0));

//// Neoffice — our own conditions, not upstream's canCompletePayment (utils/paymentCompletion.js, develop 74d22c81): a gift card, points, a payment made online or the parts of a table can leave nothing to collect.
const canComplete = computed(() => {
	//// Neoffice — what was paid online beyond the sale no longer refuses it: it stays the customer's credit (paidAheadInFull below, voie 4, 19.11.2026).
	// Check sales person validation first (mandatory when enabled)
	if (!isSalesPersonValid.value) {
		return false;
	}

	// Receivable payment modes require a customer on the invoice
	if (requiresCustomerForPayment.value && !hasCustomerForPayment.value) {
		return false;
	}

	//// Neoffice — see partsMustBePaid
	if (partsMustBePaid.value) return false;

	// Check exact amount validation
	if (!isExactAmountValid.value) {
		return false;
	}

	//// Neoffice — upstream required at least one payment entry to finish. Two Neoffice
	//// features can leave nothing to collect: a gift card covering the whole bill (grand
	//// total 0) and loyalty points covering the remainder. Without these the cashier was
	//// stuck on a fully-settled sale (d151bfd5, 2026-01-12 "allow payment completion when
	//// discount covers total"; b9039dec, 2026-03-19, for the loyalty case).
	// If grand total is 0 (fully covered by discount/gift card), can complete without payment entries
	if (props.grandTotal === 0) {
		return true;
	}

	// If loyalty points cover the entire amount, can complete without payment entries
	if (loyaltyRedeemAmount.value > 0 && remainingAmount.value === 0) {
		return true;
	}

	//// Neoffice — what was paid ahead online covers the sale: nothing is collected (paidAheadInFull above).
	if (paidAheadInFull.value && paymentEntries.value.length === 0) {
		return true;
	}

	// "Pay on Receivable Account": the chosen account holds the unpaid balance
	if (selectedReceivableAccount.value && props.allowCreditSale) {
		return totalPaid.value <= roundCurrency(props.grandTotal) + 0.01;
	}

	// If partial payment is allowed, can complete with any amount > 0
	if (props.allowPartialPayment) {
		return totalPaid.value > 0 && paymentEntries.value.length > 0;
	}

	// If write-off is applied and covers the remaining amount, can complete
	if (applyWriteOff.value && canWriteOff.value) {
		return paymentEntries.value.length > 0;
	}

	// Otherwise require full payment
	return remainingAmount.value === 0 && paymentEntries.value.length > 0;
});

const paymentButtonText = computed(() => {
	// Show "Complete Payment" if fully paid or write-off covers remaining
	if (remainingAmount.value === 0 || (applyWriteOff.value && canWriteOff.value)) {
		return __("Complete Payment");
	}
	if (props.allowPartialPayment && totalPaid.value > 0) {
		return __("Partial Payment");
	}
	return __("Complete Payment");
});

// Use quick amounts composable for smart amount suggestions
// Cash methods show rounded/ceil amounts (physical denominations),
// non-cash methods show the exact fractional amount
const isLastMethodCash = computed(() => {
	return !lastSelectedMethod.value || isCashPaymentMethod(lastSelectedMethod.value);
});
//// Neoffice — in split mode the cash quick amounts must follow the PER-PERSON share,
//// not the whole remaining bill: offering CHF 200 to someone paying their CHF 38 share
//// is useless (e3875f46, 2026-03-24 "adapt quick amounts to split per-person amount").
// In split mode, base quick amounts on the per-person split amount
const quickAmountBase = computed(() =>
	splitMode.value && splitAmount.value > 0 ? splitAmount.value : remainingAmount.value
);
const { quickAmounts } = useQuickAmounts(quickAmountBase, isLastMethodCash);

// Whether a quick amount button should be disabled in exact-amount mode
// Non-cash methods can only pay the exact remaining — no rounding allowed
function isQuickAmountDisabled(amount) {
	return (
		isExactAmountModeActive.value &&
		!isCashPaymentMethod(lastSelectedMethod.value) &&
		amount !== roundCurrency(remainingAmount.value)
	);
}

//// Neoffice — the cash-received block (design system readme §6.27, rules in utils/cashTender.js). Amounts are in CENTIMES here.
const cashBlock = ref(null);
// What the cashier typed in « To collect »; "" means the whole of what is left
const cashPartText = ref("");
//// Neoffice — the choice of « To collect » (All, 1/2, 1/3, 1/4, Other amount) is held by CashPartChoice.vue; the dialog keeps the amount.
const cashPartChoice = ref(null);
const cashRemainingCents = computed(() => Math.max(0, Math.round(remainingAmount.value * 100)));
// Desktop layout, cash picked, something left to collect
//// Neoffice — what the head row of the methods holds on a desktop: the « Split » button of a method that has no « To collect » line, and the clear-all button once a payment was added.
const paymentHeadIsEmptyOnDesktop = computed(
	() =>
		paymentEntries.value.length === 0 &&
		!(restaurantStore?.isEnabled && !splitMode.value && !showCashBlock.value)
);
const showCashBlock = computed(
	() =>
		!!lastSelectedMethod.value &&
		isCashPaymentMethod(lastSelectedMethod.value) &&
		cashRemainingCents.value > 0 &&
		!isMobileView.value
);
// What is collected now: a split share, a part typed or picked, or the whole of what is left
const cashDueCents = computed(() => {
	const left = cashRemainingCents.value;
	if (splitMode.value && splitAmount.value > 0) return Math.min(left, Math.round(splitAmount.value * 100));
	const part = parseCashAmount(cashPartText.value);
	return part > 0 ? Math.min(left, part) : left;
});
const cashPartIsAPart = computed(() => cashDueCents.value < cashRemainingCents.value);

//// Neoffice — a sale paid with the notes of another currency (asked on 2026-12-21; the server says the currency, its sign and the rate of the
//// session with each method, pos_next/currency_payments.py). Null for the company's own money.
const homeCurrency = computed(() => props.currency || "CHF");
const foreignCash = computed(() => {
	const method = lastSelectedMethod.value;
	if (!method?.currency) return null;
	return {
		currency: method.currency,
		symbol: method.symbol || method.currency,
		rate: Number(method.rate) || 0,
		home: homeCurrency.value,
		//// Neoffice — the change in that currency, its coins taken then too (asked on 2026-12-22 and 2026-12-24)
		givesChange: Boolean(method.change_in_currency),
	};
});
const showNotesOnAPhone = computed(() => Boolean(foreignCash.value) && cashRemainingCents.value > 0 && isMobileView.value);
const foreignAsked = computed(
	() => `${(dueInCurrency(cashDueCents.value, foreignCash.value?.rate) / 100).toFixed(2)}\u00a0${foreignCash.value?.symbol}`
);
const foreignWorth = computed(
	() => `${(cashDueCents.value / 100).toFixed(2)}\u00a0${homeCurrency.value} · ${sayExchange(foreignCash.value)}`
);
// With a card already in the sale, exact-amount mode books no surplus
const booksNoSurplus = computed(() => isExactAmountModeActive.value && hasNonCashPayment.value);
// The change of a part goes back at once and whole: a tip is kept from the change of the ticket only
const cashBlockTakesTips = computed(
	() => tipsAvailable.value && !(foreignCash.value && (cashPartIsAPart.value || booksNoSurplus.value))
);
const collectLabel = computed(() => {
	const notes = foreignCash.value && cashBlock.value?.said();
	if (notes) return __("Collect {0}", [notes]);
	return cashPartIsAPart.value ? __("Collect this part", null, "Cash") : __("Collect", null, "Cash");
});
// The button of a phone that pays the rest
function payTheRestOnAPhone() {
	if (showNotesOnAPhone.value) cashBlock.value?.enter();
	else addCustomPayment(lastSelectedMethod.value, remainingAmount.value);
}
// The notes received go in as one payment, worth all of them; for a part of the ticket the change is said on it
//// Neoffice — with the change in the same currency (`back`, in its cents, 2026-12-24) the payment is what is owed: nothing goes back in the
//// company's money
async function takeNotes(method, handed, tipCents, back = null) {
	const apart = cashPartIsAPart.value || booksNoSurplus.value;
	const payment = notesPayment({
		handed,
		due: cashDueCents.value,
		remaining: cashRemainingCents.value,
		foreign: foreignCash.value,
		keepsNoSurplus: booksNoSurplus.value,
		back, //// Neoffice — see above
	});
	if (!payment) return;
	resetCashPart();
	const paidBefore = totalPaid.value;
	if (!apart) cashStatedTip.value = tipsAvailable.value ? tipCents / 100 : 0;
	await addCustomPayment(method, payment.amount - payment.change, payment);
	//// Neoffice — the block starts again for the next money, or keeps what a refused payment counted
	settleCashBlock(paidBefore);
}

//// Neoffice — « To collect » starts again on the whole of what is left (the choice shown by CashPartChoice.vue goes with it).
function resetCashPart() {
	cashPartText.value = "";
	cashPartChoice.value?.reset();
}

// What was handed over is added as the payment: the part when it is smaller than what is left (the rest stays owed),
// else what was received (the till's overpayment path: the change follows in the window).
//// Neoffice — it also takes the tip the cashier kept in the block (tipCents), so the change that goes back is never a tip by itself (asked on 2026-12-21).
//// Neoffice — `back`: what goes back in the other currency, in its cents (2026-12-24)
async function cashTenderAdd(receivedCents, tipCents = 0, back = null) {
	const method = lastSelectedMethod.value;
	//// Neoffice — the notes of another currency, on every screen (asked on 2026-12-21)
	if (method && foreignCash.value && (showCashBlock.value || showNotesOnAPhone.value)) return takeNotes(method, receivedCents, tipCents, back);
	if (!method || !showCashBlock.value) return;
	const entry = cashEntryOf(receivedCents, cashDueCents.value, cashRemainingCents.value);
	if (!entry) return;
	// With a card or TWINT already in the sale, exact-amount mode keeps cash to what is owed: the change is given back, never booked
	const netOnly = isExactAmountModeActive.value && hasNonCashPayment.value;
	const cents = netOnly ? Math.min(entry.amount, cashDueCents.value) : entry.amount;
	//// Neoffice — the part starts again on the whole, and the promise goes back to « Collect », which completes the sale once the payment is in.
	resetCashPart();
	//// Neoffice — what the block said of the surplus (asked on 2026-12-21): it read the change to give back, less the tip the cashier kept. Said
	//// before the payment goes in, so the window never takes that change for a tip by itself; taken back if the payment did not go in.
	const paidBefore = totalPaid.value;
	if (entry.received === null && !netOnly) cashStatedTip.value = tipsAvailable.value ? tipCents / 100 : 0;
	await addCustomPayment(method, cents / 100);
	//// Neoffice — the block starts again for the next money, or keeps what a refused payment counted
	settleCashBlock(paidBefore);
}

//// Neoffice — once the payment is in, the block counts the next money from the start: the notes of one half never stand for the other half, nor the note of
//// one person for the next one of a shared bill. A payment that did not go in leaves what was counted, and takes back what was said of the tip.
function settleCashBlock(paidBefore) {
	if (totalPaid.value > paidBefore) cashBlock.value?.restart();
	else cashStatedTip.value = null;
}

//// Neoffice — « Collect » (the button, and Enter): what the block holds is added; when it covers all that is left, the sale is completed in the
//// same gesture, as « Exact cash » did for the exact amount (the cashier has read the change in the block). Two cases keep the window open:
//// a part (the rest is still to collect) and a tip proposed on an overpayment nobody commented (the cashier answers « No tip » or not first): when
//// the block said what goes back and what stays as a tip, the cashier has answered already.
//// Neoffice — `back`: see cashTenderAdd
async function cashTenderEnter(receivedCents, tipCents = 0, back = null) {
	if (
		isTerminalPaymentActive({
			terminalDialogShown: terminalDialogOnScreen.value,
			terminalInFlight: terminalInFlight.value,
		})
	) {
		//// Neoffice — nothing is collected while a card or TWINT terminal owns the sale (the guard of payExactCash).
		return;
	}
	//// Neoffice — what the block holds is added; the sale completes at once only when it covers all that is left.
	//// Neoffice — the notes of another currency are not in francs: what they covered is read once they are in (asked on 2026-12-21).
	const coversTheRest = !cashPartIsAPart.value && (foreignCash.value || receivedCents >= cashDueCents.value);
	const paidBefore = totalPaid.value;
	await cashTenderAdd(receivedCents, tipCents, back);
	if (!coversTheRest || totalPaid.value <= paidBefore) return;
	await nextTick();
	//// Neoffice — a tip is proposed (the window waits for the answer) only when nobody said anything of the surplus: the block did (cashStatedTip).
	const tipProposed =
		changeAmount.value > 0 && allowsOverpayment.value && showTipDetection.value && cashStatedTip.value === null;
	if (remainingAmount.value === 0 && canComplete.value && !tipProposed) completePayment();
}

// The digits typed with nothing focused go into the block's field, not into the hidden numpad
function cashKeyboard(event) {
	if (!showCashBlock.value || !props.modelValue || !cashBlock.value) return;
	if (event.ctrlKey || event.metaKey || event.altKey) return;
	if (!/^[0-9.,]$/.test(event.key)) return;
	const active = document.activeElement;
	if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable)) return;
	if (terminalDialogOnScreen.value || terminalInFlight.value) return;
	event.preventDefault();
	event.stopImmediatePropagation();
	cashBlock.value.typeIn(event.key === "," ? "." : event.key);
}
onMounted(() => window.addEventListener("keydown", cashKeyboard, true));
onUnmounted(() => window.removeEventListener("keydown", cashKeyboard, true));
// Another method, or a new sale: the part starts again on the whole
watch([() => lastSelectedMethod.value?.mode_of_payment, () => props.modelValue], () => {
	//// Neoffice — the choice of « To collect » goes back to « All » with the amount.
	resetCashPart();
});

//// Neoffice — another till's list says nothing of this one's: the list of the new profile is not read yet (neoffice-maintenance#3109)
watch(
	() => props.posProfile,
	() => {
		salesPersonsRead.value = false;
	}
);

// Preload payment methods and sales persons when posProfile is set.
// Watches both posProfile AND enableSalesPersons to fix a race condition:
// posProfile is available immediately (from shiftStore), but POS settings
// load asynchronously (from bootstrap/API). When settings load after the
// posProfile watcher fires, enableSalesPersons is still "Disabled" (default)
// and the sales persons fetch gets skipped entirely. By watching both
// dependencies, the fetch triggers as soon as both conditions are met,
// regardless of which resolves first.
watch(
	() => [props.posProfile, settingsStore.enableSalesPersons],
	([newProfile, salesPersonsEnabled]) => {
		if (!newProfile) return;

		// Payment methods have their own internal loading guard
		loadPaymentMethods();

		// Fetch sales persons only when: feature is enabled, not already loaded, and not in-flight
		if (salesPersonsEnabled && salesPersons.value.length === 0 && !loadingSalesPersons.value) {
			refreshSalesPersons();
		}
	},
	{ immediate: true }
);

//// Neoffice — a till manager chose other payment methods in the till's settings: the window takes them at once, and the copy the till sells from
//// offline too; upstream reads them when the till starts and never again (asked on 2026-12-22).
usePOSEvents().on(PAYMENT_METHODS_CHANGED, async () => {
	await loadPaymentMethods();
	await cachePaymentMethodsFromServer(props.posProfile).catch(() => {});
});

// Pre-fetch customer balance when customer changes (before dialog opens)
// This ensures data is available immediately when dialog opens
watch(
	() => [props.customer, props.company, props.allowCreditSale, props.allowCustomerCreditPayment],
	([customer, company, allowCreditSale, allowCustomerCreditPayment]) => {
		const creditEnabled = allowCreditSale || allowCustomerCreditPayment;
		//// Neoffice — the balance is read for every customer: the site may offer her an advance of hers (see customerBalanceResource); her credit sources only where the till takes credit
		//// Neoffice — never another customer's credit while hers is read (the balance of the one before would offer her an advance that is not hers)
		customerBalance.value = { total_outstanding: 0, total_credit: 0, net_balance: 0 };
		customerCredit.value = [];
		if (customer && company) {
			log.debug("[PaymentDialog] Pre-fetching customer balance for:", customer);
			customerBalanceResource.fetch();
			//// Neoffice — her credit sources only where the till takes credit (see the balance above)
			if (creditEnabled) customerCreditResource.fetch();
		}
	},
	{ immediate: true }
);

//// Neoffice — the open handler became async when terminal payments arrived: opening
//// the dialog now has to await server state (driver mappings, terminal context) before
//// the cashier can choose a method (ce24e1a0, 2026-01-14 "Add Wallee terminal payment
//// integration"). The Wallee client behind it was later replaced by the unified driver
//// (bd9e2f30), but the awaited open stayed.
watch(show, async (newVal) => {
	if (newVal) {
		//// Neoffice — see refreshCurrencyRates
		refreshCurrencyRates();
		// None loaded at start (an offline start, or the server was down): load them now,
		// from the server or the offline cache (D-R4-02)
		if (paymentMethods.value.length === 0) loadPaymentMethods();
		// Reset state when dialog opens (but NOT customerBalance - it's pre-fetched)
		paymentEntries.value = [];
		customAmount.value = "";
		//// Neoffice — reset the tip and leave split mode on every open. A tip or a half-done
		//// ÷4 split leaking into the next table's bill is money charged to the wrong customer
		//// (a750c5e3, 2026-03-23 tips; 2a539d5a, 2026-03-24 split payment bar).
		tipAmount.value = 0;
		cashStatedTip.value = null;
		deactivateSplit();
		//// Neoffice — the split choices start closed at every opening of the dialog (maintenance#2663)
		splitChoicesOpen.value = false;
		numpadClear();
		mobileCustomAmount.value = "";
		lastSelectedMethod.value = null;
		selectedReceivableAccount.value = "";
		customerCredit.value = [];
		// Refetch credit sources every time the dialog opens. The pre-fetch
		// watcher only fires when customer/company changes, so reopening the
		// dialog for the same customer would otherwise leave credit_details
		// empty and break "Apply Customer Credit" with an allocation error.
		// customerBalance is also refetched so the displayed balance reflects
		// any redemptions made by other cashiers since the last open.
		const creditEnabled = props.allowCreditSale || props.allowCustomerCreditPayment;
		//// Neoffice — see the pre-fetch above: the balance is read for every customer, her credit sources where the till takes credit (or the site offers her some)
		if (props.customer && props.company) {
			customerBalanceResource.fetch();
			if (creditEnabled) customerCreditResource.fetch();
		}
		selectedSalesPersons.value = [];
		salesPersonSearch.value = "";
		//// Neoffice — every sale starts on the cashier's own sales person, not on an empty field
		selectMySalesPerson();
		//// Neoffice — drop the terminal-captured payments from the previous sale: a locked
		//// entry the cashier cannot edit must never be inherited by the next one (bd9e2f30,
		//// 2026-05-14 "replace Wallee terminal integration with unified Stripe Terminal driver").
		lockedTerminalPayments.value = [];
		//// Neoffice — the choice for an online surplus is the sale's, never the next one's (voie 4, 19.11.2026).
		keepOnlineSurplusAsCredit.value = false;
		applyWriteOff.value = false; // Reset write-off state
		//// Neoffice — reset the loyalty redemption on open, so points offered to one customer
		//// are not silently applied to the next (104959e6 + 64604eda, 2026-03-19).
		loyaltyRedeemAmount.value = 0;
		loyaltyRedeemInput.value = "";
		// Set default delivery date to today for Sales Orders
		deliveryDate.value = isSalesOrder.value ? today : "";

		// Debug logging
		log.debug("[PaymentDialog] Dialog opened with props:", {
			allowCreditSale: props.allowCreditSale,
			allowCustomerCreditPayment: props.allowCustomerCreditPayment,
			allowWriteOff: props.allowWriteOff,
			writeOffLimit: props.writeOffLimit,
			customer: props.customer,
			company: props.company,
			posProfile: props.posProfile,
		});

		// Driver mappings (POS Payment Driver Mapping) are loaded by the
		// posProfile watcher below. Terminal payments are tracked server-side as
		// Payment Intents — no localStorage restore is needed: the Payment Intent
		// on the server is the source of truth and Phase 6 reconciliation links
		// it to the invoice.

		// Set default payment method if already loaded
		if (paymentMethods.value.length > 0 && !lastSelectedMethod.value) {
			//// Neoffice — none at a till that asks the method at each sale (see openOnAMethod)
			openOnAMethod();
		}

		if (creditEnabled) {
			log.debug(
				"[PaymentDialog] Customer credit/balance refetch triggered, current balance:",
				customerBalance.value
			);
		}

		// Load wallet info if customer is selected
		if (props.customer && props.company) {
			log.debug("[PaymentDialog] Loading wallet info...");
			loadingWallet.value = true;
			walletInfoResource.fetch();
		} else {
			// Reset wallet info only if no customer
			walletInfo.value = {
				wallet_enabled: false,
				wallet_exists: false,
				wallet_balance: 0,
				wallet_name: null,
			};
		}

		//// Neoffice — load the loyalty balance for whoever is being billed, and clear it when
		//// there is no customer, so the redemption block only appears when it can be used
		//// (104959e6, 2026-03-19 "native loyalty points redemption in POS payment dialog").
		// Load loyalty details for the customer
		loyaltyRedeemAmount.value = 0;
		if (props.customer && props.company) {
			fetchLoyaltyDetails();
		} else {
			loyaltyDetails.value = {
				has_loyalty: false,
				loyalty_points: 0,
				conversion_factor: 0,
				max_redeemable_amount: 0,
			};
		}
	}
});

// ===========================================
// Payment Method Press Handler (Long Press Support)
// Uses composable for clean, reusable press handling
// ===========================================

// Select payment method (tap action)
function selectPaymentMethod(method) {
	//// Neoffice — a Mode of Payment mapped to a driver is collected by the terminal, not
	//// typed in. Without this branch the cashier could record 'Carte' by hand while no card
	//// was ever charged. The routing tests the POS Payment Driver Mapping, so it works for
	//// any provider (bd9e2f30, 2026-05-14; the branch itself dates from the Wallee-era
	//// dialog, 9aa446a9, 2026-01-14).
	// If this Mode of Payment is mapped to a terminal driver (Stripe Terminal /
	// TWINT QR via POS Payment Driver Mapping), open the unified terminal dialog
	// instead of recording the payment manually.
	if (getMappedDriver(method.mode_of_payment)) {
		log.debug("[PaymentDialog] Mapped terminal payment method clicked, opening dialog");
		openTerminalDialog(method);
		return;
	}

	lastSelectedMethod.value = method;
	log.debug("[PaymentDialog] Selected payment method:", method.mode_of_payment);
}

// ===========================================
// Unified Terminal Payment Integration (Stripe Terminal / TWINT QR)
// Replaces the legacy Wallee integration. Routes a Mode of Payment to a
// Payment Provider × Channel via the POS Payment Driver Mapping DocType,
// then drives the Payment Intent through the usePaymentDriver composable.
// ===========================================

/**
 * Load the POS Payment Driver Mapping records for the current POS Profile.
 * Caches them in `driverMappings`, keyed by mode_of_payment (lowercased).
 */
async function loadDriverMappings() {
	if (!props.posProfile) {
		return;
	}

	try {
		//// Neoffice — the till's own read (maintenance#2244): its mappings and the mode of their provider in one call. The two
		//// frappe.client.get_list it replaces asked Payment Provider, which a cashier may not read: four 403 at each opening of
		//// the till, and a provider in test mode never showed its simulator panel to a cashier.
		const rows = await call("pos_next.api.payments.pos_get_mappings", {
			pos_profile: props.posProfile,
		});
		const list = Array.isArray(rows) ? rows : rows?.message || [];

		//// Neoffice — removed the separate uniqueProviders/providerModes lookup, which called
		//// frappe.client.get_list on Payment Provider (System Manager only) and 403'd for a
		//// cashier (b683e7c5 "fix(payments): the till reads its payment mappings with its own
		//// rights, no 403 for a cashier (#2244)"): pos_get_mappings now returns provider_mode directly.
		const map = {};
		for (const row of list) {
			if (row.mode_of_payment) {
				//// Neoffice — see the block marker above: provider_mode comes straight from pos_get_mappings
				row.provider_mode = row.provider_mode || null;
				map[row.mode_of_payment.toLowerCase()] = row;
			}
		}
		driverMappings.value = map;
		//// Neoffice — remember which Modes of Payment are PSP-driven, so we
		//// still know it when the network is gone (see the catch below).
		try {
			localStorage.setItem(
				`neopos_driver_mappings_${props.posProfile}`,
				JSON.stringify(map)
			);
		} catch (e) {
			log.warn("[PaymentDialog] Could not cache driver mappings:", e);
		}
		log.debug("[PaymentDialog] Driver mappings loaded:", Object.keys(map));
	} catch (e) {
		//// Neoffice — offline, this list cannot be fetched. Falling back to an
		//// EMPTY map was dangerous: an unmapped method is treated as a manual
		//// one, so "Carte de crédit" would quietly record a payment nobody
		//// collected — a sale booked against money that never moved, the exact
		//// mirror of the 17.08 loss. Restore the cached map instead; the
		//// offline guard in openTerminalDialog then refuses the method outright.
		log.error("[PaymentDialog] Failed to load driver mappings:", e);
		try {
			const cached = localStorage.getItem(`neopos_driver_mappings_${props.posProfile}`);
			if (cached) {
				driverMappings.value = JSON.parse(cached);
				log.info(
					"[PaymentDialog] Driver mappings restored from cache:",
					Object.keys(driverMappings.value)
				);
			}
		} catch (err) {
			log.error("[PaymentDialog] Could not restore cached mappings:", err);
		}
	}
}

/**
 //// Neoffice — true when this Mode of Payment is normally driven by a PSP but
 //// cannot be right now, so the till can only write the payment down. Drives
 //// the "manual" badge; relies on the cached mappings, which is exactly why
 //// loadDriverMappings() persists them.
 */
function isManualOnlyOffline(methodName) {
	return Boolean(props.isOffline && getMappedDriver(methodName));
}

/**
 * Return the driver mapping for a Mode of Payment, or null if it is not
 * mapped to a terminal driver (i.e. it should be recorded manually).
 */
function getMappedDriver(methodName) {
	if (!methodName) return null;
	return driverMappings.value[methodName.toLowerCase()] || null;
}

// NOTE: The legacy Wallee API helpers (getWalleeTerminals, initiateWalleePayment,
// checkWalleePaymentStatus, cancelWalleePaymentAPI) and the Till WebSocket SDK
// (loadWalleeTillSDK, getWalleeTillCredentials, createWalleeTillConnection) have
// been removed. The unified `usePaymentDriver` composable now owns the Payment
// Intent lifecycle: create_intent, status via SocketIO, cancel — for every
// provider (Stripe Terminal, TWINT QR, …).

/**
 * Check if a payment entry is locked (captured via a terminal driver).
 */
function isLockedPayment(entry) {
	return entry.is_locked === true;
}

/**
 * Open the unified terminal payment dialog for a mapped Mode of Payment.
 * Resolves the driver mapping, creates a Payment Intent via usePaymentDriver,
 * and shows the StripeTerminalDialog / TwintQRDialog overlay.
 */
function openTerminalDialog(method) {
	if (terminalInFlight.value) {
		showWarning(__("A payment is already in progress"));
		return;
	}
	//// Neoffice — offline the PSP is unreachable, so the till cannot drive the
	//// terminal. We deliberately do NOT block: the shop may well collect by
	//// other means — a standalone terminal, the TWINT QR sitting on the counter,
	//// or Tap to Pay on a phone over 4G —
	//// and the sale still has to be recorded. But the cashier must know that
	//// from here on the till only WRITES the payment down, it does not TAKE it
	//// — silently switching to the manual path would book a sale against money
	//// that never moved. Warn, then fall through to manual entry.
	if (props.isOffline) {
		showWarning(
			__(
				"No internet access — {0} must be collected manually. Take the payment another way (terminal, TWINT QR on the counter, Tap to Pay), then enter the amount: the till records it, it does not charge it."
			).replace("{0}", method.mode_of_payment)
		);
		lastSelectedMethod.value = method;
		return;
	}
	const mapping = getMappedDriver(method.mode_of_payment);
	if (!mapping) {
		showWarning(__("No terminal driver mapped for this payment method"));
		return;
	}
	//// Neoffice — only a terminal or a QR bridge has a dialog at the till; a web channel
	//// (twint_web, wallee_web, payrexx_web…) used to set the dialog flag with nothing drawn, which
	//// locked the keypad and "Complete" until a page reload. Say so and stop instead.
	if (!terminalDialogKind(mapping.channel)) {
		showWarning(
			__(
				"{0} cannot be collected at the till: its payment channel ({1}) is not a payment terminal or a QR code. Choose another payment method."
			)
				.replace("{0}", method.mode_of_payment)
				.replace("{1}", mapping.channel || "-")
		);
		return;
	}

	// Pre-fill with the split amount (split mode) or the remaining amount.
	// The cashier can override via the numpad in the dialog — needed for
	// partial-amount terminal payments (e.g. 100 CHF bill, 50 CHF on card).
	const amountMajor =
		splitMode.value && splitAmount.value > 0 ? splitAmount.value : remainingAmount.value;
	if (amountMajor <= 0) {
		showWarning(__("Invalid amount"));
		return;
	}

	// Open the dialog INSTANTLY in idle state. No API call here — the
	// pos_start_payment request is deferred to onTerminalStart (when the
	// cashier clicks "Démarrer"). This eliminates the perceived lag at click
	// and matches the legacy Wallee UX (numpad + Start button).
	terminalCurrentMethod.value = method;
	terminalCurrentMapping.value = mapping;
	terminalDialogAmount.value = amountMajor;
	showTerminalDialog.value = true;

	log.debug("[PaymentDialog] Opening terminal dialog (idle):", {
		method: method.mode_of_payment,
		provider: mapping.provider,
		channel: mapping.channel,
		defaultDevice: mapping.default_device,
		amountMajor,
	});
}

//// Neoffice — added. Build the Payrexx `shopItems` payload from the cart.
////
//// The NexGo prints its own receipt and we cannot replace it: the ECR API
//// exposes no printing endpoint (every plausible path — print, printer,
//// printReceipt, printText, document, printJob — answers 500, probed
//// 2026-08-21). What the payment request *does* accept is a list of items,
//// which the terminal prints as the body of that receipt. Sending them turns
//// an anonymous card slip into the actual detail of the sale.
////
//// Only sent when the lines reconcile exactly with what we are charging. On a
//// split payment the terminal takes a fraction of the basket, and a receipt
//// itemising the whole basket under a smaller total is worse than no itemising
//// at all — it is a wrong document in the customer's hand. Payrexx does NOT
//// validate the sum (verified against a live N86), so this guard is ours.
function buildTerminalShopItems(amountMinor) {
	const lines = [];
	for (const item of props.items || []) {
		const qty = Number(item.qty ?? item.quantity ?? 0);
		const name = item.item_name || item.item_code || "";
		if (!name || qty <= 0) continue;
		// Effective line amount, not the list price: the printed lines must add
		// up to the figure the customer is asked to approve.
		const lineTotal = Number(
			item.amount ?? qty * Number(item.rate ?? item.price_list_rate ?? 0)
		);
		lines.push({
			name,
			price: Math.round((lineTotal * 100) / qty),
			quantity: qty,
			unit: "pc",
			vat: null,
			discount: 0,
		});
	}
	if (!lines.length) return null;

	const linesTotal = lines.reduce((sum, l) => sum + l.price * l.quantity, 0);
	if (linesTotal !== amountMinor) {
		log.debug("[PaymentDialog] Skipping shopItems — lines do not match amount:", {
			linesTotal,
			amountMinor,
		});
		return null;
	}
	return lines;
}

/**
 * Cashier clicked "Démarrer" / "Generate QR" in the terminal dialog.
 * Now we know the chosen amount + device — create the Payment Intent.
 */
async function onTerminalStart({ amount, device }) {
	const method = terminalCurrentMethod.value;
	if (!method) return;
	if (!(amount > 0)) {
		showWarning(__("Invalid amount"));
		return;
	}

	//// Neoffice — a sale another till has collected since this window opened is not charged (composables/useSaleToCollect, 28.12.2026)
	if (askingTheSite) return; // pressed twice while the site is asked: one charge
	askingTheSite = true;
	const { why, paidSince } = await saleToCollect.check().finally(() => {
		askingTheSite = false;
	});
	if (why || paidSince) {
		showWarning(why ? alreadyCollected(cartStore, why).message : __("The customer has just paid on the phone. Check the cart, then collect what is left."));
		await closeTerminalDialog();
		return;
	}

	// Reflect the picked amount in the local state so the dialog header /
	// processing screen show it (instead of the original pre-filled value).
	terminalDialogAmount.value = amount;
	const amountMinor = Math.round(amount * 100);

	log.debug("[PaymentDialog] Starting terminal payment:", {
		method: method.mode_of_payment,
		amount,
		device,
		amountMinor,
	});

	try {
		// The POS invoice does not exist yet at payment-collection time — the
		// parent creates it on finalize. The Payment Intent is therefore created
		// WITHOUT a reference document; onTerminalSucceeded stamps `intent_name`
		// on the payment entry so the parent can link them when the invoice is
		// created (and Phase 6 reconciliation finalizes the link).
		await startTerminalIntent({
			referenceDoctype: null,
			referenceName: null,
			posProfile: props.posProfile,
			modeOfPayment: method.mode_of_payment,
			amount: amountMinor,
			currency: props.currency || "CHF",
			device: device || null,
			metadata: {
				pos_profile: props.posProfile,
				mode_of_payment: method.mode_of_payment,
				target_doctype: props.targetDoctype || "Sales Invoice",
				//// Neoffice — the sale detail, sent as metadata on the payment.
				////
				//// NOT an instruction to print: verified on a NexGo N86 on
				//// 2026-08-22 that the terminal accepts shopItems, returns them
				//// intact, and prints none of them — its receipt is the acquirer's
				//// card slip and nothing else. They are still worth sending: they
				//// stay attached to the transaction on the Payrexx side, which is
				//// what makes a terminal payment identifiable during
				//// reconciliation.
				////
				//// `print_slip` is deliberately NOT set here. Left alone, the
				//// mapping's options_json decides, and its absence means the
				//// device's own setting applies — which is `printReceipt: false`,
				//// i.e. the terminal prints nothing. That is what we want: its
				//// receipt carries the acceptance platform's branding (NAKA), and
				//// the customer's document is the one Neopos prints itself, which
				//// is ours and carries the actual sale. A merchant with no receipt
				//// printer of their own can turn the terminal's back on by putting
				//// `{"print_slip": true}` in the POS Payment Driver Mapping.
				shop_items: buildTerminalShopItems(amountMinor),
			},
		});
	} catch (e) {
		log.error("[PaymentDialog] Failed to start terminal payment:", e);
		showWarning(e?.message || __("Failed to start terminal payment"));
		// Keep the dialog open in idle state so the cashier can retry — only
		// reset the driver state, not the dialog visibility / mapping context.
		resetTerminalDriver();
	}
}

/**
 * Close the unified terminal dialog. Cancels the in-flight intent first.
 */
async function closeTerminalDialog() {
	if (terminalInFlight.value) {
		try {
			await cancelTerminalIntent();
		} catch (e) {
			log.warn("[PaymentDialog] Failed to cancel terminal payment on close:", e);
		}
	}
	showTerminalDialog.value = false;
	terminalCurrentMethod.value = null;
	terminalCurrentMapping.value = null;
	resetTerminalDriver();
}

/**
 * Terminal payment succeeded — record a locked payment entry, then close.
 */
function onTerminalSucceeded() {
	const method = terminalCurrentMethod.value;
	const intent = terminalIntent.value;
	if (!method || !intent) {
		showTerminalDialog.value = false;
		return;
	}
	// intent.amount is in the smallest currency unit; convert back to major units.
	const amountMajor = (intent.amount || 0) / 100;
	const lockedEntry = {
		mode_of_payment: method.mode_of_payment,
		amount: amountMajor,
		type: "Card",
		is_locked: true,
		intent_name: intent.intent_name,
		provider_intent_id: intent.provider_intent_id || null,
		//// Neoffice — same value as intent_name, under the name the Sales Invoice
		//// Payment row actually has a field for. `intent_name` is ours and the
		//// server drops it; `card_payment_intent` is the custom field, and it is
		//// what lets payments.api.card_receipt fill in the masked PAN, scheme, AID
		//// and authorisation. Without it the till prints a sales receipt where a
		//// card receipt is required — which matters now that the terminal prints
		//// nothing of its own.
		card_payment_intent: intent.intent_name,
	};
	paymentEntries.value.push(lockedEntry);
	lockedTerminalPayments.value.push(lockedEntry);
	//// Neoffice — the customer has been charged. Record it in the cart store so
	//// that closing this dialog, or clearing the cart, cannot make it vanish
	//// without the cashier being told.
	cartStore.noteCollected({
		amount: amountMajor,
		mode_of_payment: method.mode_of_payment,
		intent_name: intent.intent_name,
	});

	// Auto-finalize when this payment fully settles the bill — no need to make
	// the cashier click "Finaliser le paiement" after the terminal already
	// confirmed. We do this on the next tick so `remainingAmount` (computed)
	// has had a chance to recalculate from the just-pushed entry.
	const shouldAutoFinalize = () => {
		const remaining = remainingAmount.value;
		// Tolerate sub-cent floating-point noise.
		return Math.abs(remaining) < 0.005 && paymentEntries.value.length > 0;
	};

	setTimeout(() => {
		showTerminalDialog.value = false;
		terminalCurrentMethod.value = null;
		terminalCurrentMapping.value = null;
		resetTerminalDriver();
		if (shouldAutoFinalize()) {
			log.debug("[PaymentDialog] Bill settled by terminal — auto-finalizing");
			try {
				finalizePayment(false);
			} catch (e) {
				log.error("[PaymentDialog] Auto-finalize failed:", e);
				// Fall back to manual: cashier will see the standard finalize button.
			}
		}
	}, 1200);
}

/**
 * Cashier cancelled the terminal payment — cancel the intent and close.
 */
async function onTerminalCancel() {
	try {
		// cancelTerminalIntent is a no-op when there's no active intent
		// (idle state) — safe to call unconditionally.
		await cancelTerminalIntent();
	} catch (e) {
		log.warn("[PaymentDialog] Failed to cancel terminal payment:", e);
	}
	showTerminalDialog.value = false;
	terminalCurrentMethod.value = null;
	terminalCurrentMapping.value = null;
	resetTerminalDriver();
}

/**
 * Terminal payment failed — surface the error. The dialog stays open showing
 * the failure state so the cashier can read it before closing.
 */
function onTerminalFailed() {
	const intent = terminalIntent.value;
	if (intent?.error_message) {
		showWarning(intent.error_message);
	}
}

// NOTE: startWalleePayment / pollWalleePaymentStatus / cancelWalleeTerminalPayment
// / cleanupWalleeTillConnection / retryWalleePayment and the custom numpad
// handlers (walleeNumpadInput/Backspace/Clear, handleWalleeKeydown) have been
// removed. The Payment Intent lifecycle — create, status (SocketIO), cancel — is
// now owned by the usePaymentDriver composable; the StripeTerminalDialog /
// TwintQRDialog components render the state and emit succeeded/failed/cancel/close.

// Load the POS Payment Driver Mappings when the POS profile changes.
watch(
	() => props.posProfile,
	(newProfile) => {
		if (newProfile) {
			loadDriverMappings();
		}
	},
	{ immediate: true }
);

// "Pay on Receivable Account": choose the account that holds the unpaid balance (the
// invoice's debit_to). It's a destination, not a tendered amount — the outstanding is
// grand_total minus the cash tendered. Tapping again clears it (back to default Debtors).
function toggleReceivableAccount(acc) {
	if (!hasCustomerForPayment.value) {
		showWarning(__("Please select a customer before paying on account"));
		return;
	}
	selectedReceivableAccount.value = selectedReceivableAccount.value === acc.name ? "" : acc.name;
	// Drop the active payment-method highlight so only one option looks active at a time.
	if (selectedReceivableAccount.value) {
		lastSelectedMethod.value = null;
	}
}

// Helper to get default non-wallet payment method
function getDefaultNonWalletMethod() {
	// First try to find the default method that's not a wallet payment
	const defaultMethod = paymentMethods.value.find(
		(m) => m.default && !isWalletPaymentMethod(m.mode_of_payment)
	);
	if (defaultMethod) return defaultMethod;

	// Otherwise, find any non-wallet method (preferably Cash)
	const cashMethod = paymentMethods.value.find(
		(m) =>
			//// Neoffice — the company's own cash, never the notes of another currency (asked on 2026-12-21)
			!m.currency &&
			!isWalletPaymentMethod(m.mode_of_payment) &&
			(m.mode_of_payment.toLowerCase().includes("cash") || m.type?.toLowerCase() === "cash")
	);
	if (cashMethod) return cashMethod;

	// Fall back to first non-wallet method
	return paymentMethods.value.find((m) => !isWalletPaymentMethod(m.mode_of_payment));
}

// Helper to switch to next payment method after partial wallet payment
function switchToNextPaymentMethod(partialAmount) {
	//// Neoffice — a till that asks the method at each sale asks it for the rest too (setting `ask_payment_method`, 2026-12-22).
	if (settingsStore.askPaymentMethod) {
		lastSelectedMethod.value = null;
		showInfo(
			__("Points applied: {0}. Choose how to pay the remaining {1}.", [
				formatCurrency(partialAmount),
				formatCurrency(roundCurrency(remainingAmount.value)),
			])
		);
		return;
	}
	const nextMethod = getDefaultNonWalletMethod();
	if (nextMethod) {
		lastSelectedMethod.value = nextMethod;
		// Pre-fill numpad with remaining amount for convenience
		const newRemaining = roundCurrency(remainingAmount.value);
		if (newRemaining > 0) {
			setNumpadValue(newRemaining);
			// Also set mobile custom amount
			mobileCustomAmount.value = newRemaining.toFixed(2);
		}
		showInfo(
			__("Points applied: {0}. Please pay remaining {1} with {2}", [
				formatCurrency(partialAmount),
				formatCurrency(newRemaining),
				__(nextMethod.mode_of_payment),
			])
		);
	}
}

// Consolidate payment entries: if a row with the same mode already exists,
// add to it instead of creating a duplicate row (cash only here, see below).
//// Neoffice — `notes`: what was handed over in another currency (utils/currencyTender.js); each taking of notes is a line of its own, and a method
//// of another currency takes nothing without them (asked on 2026-12-21).
function _upsertPaymentEntry(method, amt, notes = null) {
	if (method.currency) {
		if (notes) paymentEntries.value.push({ ...notes, mode_of_payment: method.mode_of_payment, type: method.type || "Cash" });
		return;
	}
	if (isReceivablePaymentMethod(method) && !hasCustomerForPayment.value) {
		showWarning(
			__("Please select a customer before paying with {0}", [method.mode_of_payment])
		);
		return;
	}

	//// Neoffice — a pass of the card stays a line of its own (utils/paymentEntries.js, entryToAddTo; product owner, 20.12.2026). Upstream adds the amount to the line of
	//// the same mode: three passes of the card for one ticket became one amount, and the slips of the card terminal could not be found against the ticket.
	//// Upstream: paymentEntries.value.find((e) => e.mode_of_payment === method.mode_of_payment && !e.is_customer_credit). Cash keeps being added to its line.
	const existing = entryToAddTo(paymentEntries.value, method.mode_of_payment, isCashPaymentMethod(method));
	if (existing) {
		existing.amount = roundCurrency((existing.amount || 0) + amt);
	} else {
		paymentEntries.value.push({
			mode_of_payment: method.mode_of_payment,
			amount: roundCurrency(amt),
			type: method.type || __("Cash"),
			is_wallet_payment: isWalletPaymentMethod(method.mode_of_payment),
		});
	}
}

// Quick add payment (long press action)
function quickAddPayment(method) {
	if (remainingAmount.value <= 0) return;

	//// Neoffice — same terminal routing on the long-press shortcut: every path that would
	//// record a driver-backed method by hand has to open the terminal dialog instead
	//// (bd9e2f30, 2026-05-14; long-press path from 9aa446a9, 2026-01-14).
	// If mapped to a terminal driver, open the unified terminal dialog instead
	if (getMappedDriver(method.mode_of_payment)) {
		log.debug("[PaymentDialog] Mapped terminal payment method long press, opening dialog");
		openTerminalDialog(method);
		return;
	}

	lastSelectedMethod.value = method;

	let amt = remainingAmount.value;
	let isPartialWalletPayment = false;

	// Wallet payment validation: limit to available balance
	if (isWalletPaymentMethod(method.mode_of_payment)) {
		const walletAvailable = availableWalletBalance.value;
		if (walletAvailable <= 0) {
			showWarning(__("No redeemable points available"));
			return;
		}
		if (amt > walletAvailable) {
			// Limit payment to available redeemable points
			amt = walletAvailable;
			isPartialWalletPayment = true;
		}
	}

	// Exact amount validation for non-cash payments
	if (isExactAmountModeActive.value && !isCashPaymentMethod(method)) {
		const currentNonCashTotal = paymentEntries.value
			.filter((entry) => {
				const m = paymentMethods.value.find(
					(pm) => pm.mode_of_payment === entry.mode_of_payment
				);
				return m && !isCashPaymentMethod(m) && !entry.is_customer_credit;
			})
			.reduce((sum, entry) => sum + (entry.amount || 0), 0);

		const maxAllowed = roundCurrency(props.grandTotal) - currentNonCashTotal;

		if (maxAllowed <= 0) {
			showWarning(__("Cannot add more non-cash payments. Use cash for overpayment."));
			return;
		}

		// For quick add (long press), always use exact remaining amount
		amt = maxAllowed;
	}

	// For mixed payments in exact amount mode, validate total doesn't exceed grand total
	if (isExactAmountModeActive.value && hasNonCashPayment.value && isCashPaymentMethod(method)) {
		const maxAllowed = roundCurrency(props.grandTotal) - totalPaid.value;
		if (maxAllowed <= 0) {
			showInfo(__("Invoice fully paid. No additional payment needed."));
			return;
		}
		// For quick add (long press), use exact remaining to complete payment
		amt = maxAllowed;
	}

	_upsertPaymentEntry(method, roundCurrency(amt));
	log.debug("[PaymentDialog] Long press payment added:", method.mode_of_payment);

	// If this was a partial wallet payment, switch to another payment method
	if (isPartialWalletPayment) {
		nextTick(() => {
			switchToNextPaymentMethod(amt);
		});
	}
}

// Initialize long press composable with callbacks
const {
	onPointerDown: handlePointerDown,
	onPointerUp: handlePointerUp,
	onPointerCancel: handlePointerCancel,
} = useLongPress({
	duration: 500,
	onTap: selectPaymentMethod,
	onLongPress: quickAddPayment,
});

// Wrapper handlers to pass method to composable
function onPaymentMethodDown(method, event) {
	//// Neoffice — same terminal routing on pointerdown, and the event is stopped so the
	//// long-press gesture does not also fire underneath (bd9e2f30, 2026-05-14; ce24e1a0,
	//// 2026-01-14 for the original interception).
	// If mapped to a terminal driver, open the unified terminal dialog
	if (getMappedDriver(method.mode_of_payment)) {
		event.preventDefault();
		event.stopPropagation();
		openTerminalDialog(method);
		return;
	}

	handlePointerDown(event, method);
}

function onPaymentMethodUp(method) {
	handlePointerUp(method);
}

function onPaymentMethodCancel() {
	handlePointerCancel();
}

// Overpayment confirmation via nested Radix Dialog (no Teleport / pointer-events hacks)
const overpayConfirmVisible = ref(false);
const overpayConfirmTitle = ref("");
const overpayConfirmMessage = ref("");
let overpayConfirmResolve = null;

function showOverpayConfirm({ title, message }) {
	return new Promise((resolve) => {
		overpayConfirmTitle.value = title;
		overpayConfirmMessage.value = message;
		overpayConfirmResolve = resolve;
		overpayConfirmVisible.value = true;
	});
}

function resolveOverpayConfirm(result) {
	const resolve = overpayConfirmResolve;
	overpayConfirmResolve = null;
	overpayConfirmVisible.value = false;
	resolve?.(result);
}

// Handle Radix closing the confirm dialog (escape key / outside click)
watch(overpayConfirmVisible, (visible) => {
	if (!visible && overpayConfirmResolve) {
		const resolve = overpayConfirmResolve;
		overpayConfirmResolve = null;
		resolve(false);
	}
});

// Add custom amount for a method
//// Neoffice — `notes`: see _upsertPaymentEntry
async function addCustomPayment(method, amount, notes = null) {
	log.debug("[PaymentDialog] Add custom payment:", {
		method: method.mode_of_payment,
		amount: amount,
		currentEntries: paymentEntries.value.length,
	});

	let amt = Number.parseFloat(amount);
	if (!amt || amt <= 0) return;

	let isPartialWalletPayment = false;

	// Wallet payment validation: limit to available balance
	if (isWalletPaymentMethod(method.mode_of_payment)) {
		const walletAvailable = availableWalletBalance.value;
		if (walletAvailable <= 0) {
			showWarning(__("No redeemable points available"));
			return;
		}
		if (amt > walletAvailable) {
			// Limit payment to available redeemable points
			amt = walletAvailable;
			isPartialWalletPayment = true;
		}
	}

	// Exact amount validation for non-cash payments
	if (isExactAmountModeActive.value && !isCashPaymentMethod(method)) {
		// Calculate the remaining amount after ALL existing payments (cash + non-cash)
		// Non-cash payments in exact amount mode must equal the remaining balance exactly
		const maxAllowed = roundCurrency(props.grandTotal - totalPaid.value);

		if (maxAllowed <= 0) {
			showWarning(__("Cannot add more non-cash payments. Use cash for overpayment."));
			return;
		}

		// Warn and reject if amount doesn't match exact remaining (use rounded comparison to avoid floating-point issues)
		if (roundCurrency(amt) !== maxAllowed) {
			showWarning(
				__("Non-cash payment must equal {0} exactly", [formatCurrency(maxAllowed)])
			);
			return;
		}

		// Use the maxAllowed value to ensure exact match
		amt = maxAllowed;
	}

	// For mixed payments in exact amount mode, validate total doesn't exceed grand total
	if (isExactAmountModeActive.value && hasNonCashPayment.value && isCashPaymentMethod(method)) {
		const newTotal = totalPaid.value + amt;
		if (newTotal > roundCurrency(props.grandTotal)) {
			showWarning(
				__("Mixed payment cannot exceed invoice total. Limit: {0}", [
					formatCurrency(roundCurrency(props.grandTotal) - totalPaid.value),
				])
			);
			return;
		}
	}

	// Block the action when adding this payment would cause a large overpayment.
	// This catches accidental double-adds (e.g., quick amount tap then numpad add)
	// that would result in giving back excessive change.
	if (allowsOverpayment.value && isCashPaymentMethod(method)) {
		const grandTotal = roundCurrency(props.grandTotal);
		const newTotal = roundCurrency(totalPaid.value + amt);
		//// Neoffice — the change a customer would be given back in cash: what was paid online beyond the sale is no change (voie 4, 19.11.2026; the tester saw « change CHF 26 » for 16 online + 10 cash)
		const overpay = cashChangeOf(newTotal, grandTotal, onlineSurplus.value);
		//// Neoffice — and what goes back in the notes' own currency, which the payment does not count (2026-12-24)
		const backInCurrency = (notes?.drawer_change || 0) * (notes?.drawer_rate || 0);
		if (grandTotal > 0 && overpay + backInCurrency > grandTotal) {
			const confirmed = await showOverpayConfirm({
				title: __("Large Overpayment"),
				//// Neoffice — said in the money it goes back in
				message: __("Change due would be {0}. Continue?", [
					backInCurrency > 0 ? sayChangeInCurrency([notes]) : formatCurrency(overpay),
				]),
			});
			if (!confirmed) return;
		}
	}

	//// Neoffice — `notes`: see _upsertPaymentEntry
	_upsertPaymentEntry(method, amt, notes);

	log.debug("[PaymentDialog] Payment added, new entries:", paymentEntries.value);
	customAmount.value = "";

	//// Neoffice — after each hand pays, move to the next person and pre-fill the numpad
	//// with their share. Upstream knows nothing of splitting, so without this the cashier
	//// retypes every share and the ÷N progress never advances (2a539d5a + 9f7b70f0 +
	//// 287b501d, 2026-03-24; 9a505a51 the same day switched the pre-fill to setNumpadValue
	//// because writing customAmount did not reach the numpad).
	// Advance split mode and pre-fill next amount
	if (splitMode.value) {
		splitPaymentIndex.value++;
		splitAmountOverride.value = 0; // Reset override for next person
		editingSplitAmount.value = false;
		if (splitPaymentIndex.value < splitCount.value && remainingAmount.value > 0) {
			nextTick(() => {
				setNumpadValue(splitAmount.value);
			});
		}
	}

	// If this was a partial wallet payment, switch to another payment method
	if (isPartialWalletPayment) {
		nextTick(() => {
			switchToNextPaymentMethod(amt);
		});
	}
}

// Apply existing customer credit to payment
function applyCustomerCredit() {
	log.debug("[PaymentDialog] Apply customer credit:", {
		totalCredit: totalAvailableCredit.value,
		remainingAmount: remainingAmount.value,
		currentEntries: paymentEntries.value.length,
	});

	if (remainingAmount.value === 0 || totalAvailableCredit.value === 0) return;

	// Calculate how much credit to apply (min of remaining amount and available credit)
	const creditToApply = Math.min(remainingAmount.value, totalAvailableCredit.value);

	// Add credit as a payment entry
	paymentEntries.value.push({
		mode_of_payment: "Customer Credit",
		amount: roundCurrency(creditToApply),
		type: "Credit",
		is_customer_credit: true,
		credit_details: customerCredit.value.map((credit) => ({
			...credit,
			credit_to_redeem: 0, // Will be calculated on backend
		})),
	});

	log.debug("[PaymentDialog] Existing credit applied, new entries:", paymentEntries.value);
}

// Add "Pay on Account" - Credit Sale (invoice with outstanding amount)
// Cash method for "Exact cash", offered while nothing has been entered yet
//// Neoffice — the method of the « exact » button follows the cashier's pick (utils/exactPayment.js): with « Carte de
//// crédit » picked, upstream's button still read « Espèces exactes » and booked the sale in cash (osiris, 2026-11-04).
//// Upstream: entries empty, something left and no write-off ? filteredPaymentMethods.value.find((m) =>
//// isCashPaymentMethod(m)) : null. The name stays upstream's, so a merge finds it.
const exactCashMethod = computed(() =>
	exactPaymentMethod({
		methods: filteredPaymentMethods.value,
		picked: lastSelectedMethod.value,
		isCash: isCashPaymentMethod,
		canPayExact: (m) => !isWalletPaymentMethod(m.mode_of_payment) && !isReceivablePaymentMethod(m),
		//// Neoffice — the notes of another currency never make the exact amount (asked on 2026-12-21)
		isCounted: (m) => Boolean(m.currency),
		entered: paymentEntries.value.length > 0,
		remaining: remainingAmount.value,
		writingOff: Boolean(applyWriteOff.value && canWriteOff.value),
		//// Neoffice — with none picked, « Exact cash » and Enter would book cash nobody chose (setting `ask_payment_method`, 2026-12-22)
		mustPick: settingsStore.askPaymentMethod,
	})
);

// Pay the remainder in cash, then complete (Enter)
async function payExactCash() {
	//// Neoffice — no cash row for the remainder while a card / TWINT terminal owns the sale: the
	//// keypad is already off then, this covers any other caller (see terminalPaymentGuard.js).
	if (
		isTerminalPaymentActive({
			terminalDialogShown: terminalDialogOnScreen.value,
			terminalInFlight: terminalInFlight.value,
		})
	) {
		return;
	}
	//// Neoffice — a picked method whose terminal takes the payment (card, TWINT) opens that terminal for the rest instead
	//// of a row typed in; any other method gets its row, as cash does (utils/exactPayment.js).
	const method = exactCashMethod.value;
	if (!isCashPaymentMethod(method) && !props.isOffline && getMappedDriver(method.mode_of_payment)) {
		openTerminalDialog(method);
		return;
	}
	await addCustomPayment(method, remainingAmount.value);
	await nextTick();
	if (remainingAmount.value === 0 && canComplete.value) completePayment();
}

// Pay on account (credit sale) needs a second click within 4 seconds
const creditConfirming = ref(false);
let creditConfirmTimer = null;

function confirmCreditSale() {
	//// Neoffice — no credit sale while a card / TWINT terminal owns the sale: Enter or Space on the
	//// focused "Pay on Account" link would book the sale on account and close the dialog while the
	//// card payment may still be in flight (same guard as completePayment).
	if (
		isTerminalPaymentActive({
			terminalDialogShown: terminalDialogOnScreen.value,
			terminalInFlight: terminalInFlight.value,
		})
	) {
		showWarning(__("A payment is already in progress"));
		return;
	}
	if (!creditConfirming.value) {
		creditConfirming.value = true;
		creditConfirmTimer = setTimeout(() => {
			creditConfirming.value = false;
		}, 4000);
		return;
	}
	clearTimeout(creditConfirmTimer);
	creditConfirming.value = false;
	addCreditAccountPayment();
}

/** Feather icon for a payment method, by account or Mode of Payment type */
function paymentFeatherIcon(method) {
	if (isCashPaymentMethod(method)) return "dollar-sign";
	const type = (method?.type || "").toLowerCase();
	return type === "bank"
		? "home"
		: type === "phone" || type.includes("mobile")
		? "smartphone"
		: "credit-card";
}

//// Neoffice — « On the room » (hotel restaurant). Whether the till offers it is the hotel app's word (pos_next.api.room_charge.status): nothing is drawn
//// where no hotel is on; where one is, the link shows, locked with its reason while the hotel's accounts are off. Asked each time the window opens.
const roomCharge = ref({ offered: false, available: false, reason: null });
const roomChargeOpen = ref(false);
watch(
	() => props.modelValue,
	async (open) => {
		if (!open) return;
		try {
			const answer = await call("pos_next.api.room_charge.status");
			roomCharge.value = answer?.message ?? answer ?? roomCharge.value;
		} catch (error) {
			// no hotel, or not reachable: the link stays hidden, the sale goes on as it always did
			roomCharge.value = { offered: false, available: false, reason: null };
		}
	},
	{ immediate: true }
);

function openRoomCharge() {
	if (isTerminalPaymentActive({ terminalDialogShown: terminalDialogOnScreen.value, terminalInFlight: terminalInFlight.value })) {
		showWarning(__("A payment is already in progress"));
		return;
	}
	if (!isSalesPersonValid.value || !roomCharge.value.available) return;
	roomChargeOpen.value = true;
}

// The whole sale goes on the stay: a credit sale with no payment row (the very one of « Pay on Account », with the same checks), whose customer the server sets from the stay.
function putOnTheRoom(stay) {
	addCreditAccountPayment({ reservation: stay.reservation, room_number: stay.room_number, guest_name: stay.guest_name });
}

function addCreditAccountPayment(room = null) {
	//// Neoffice — same terminal guard as confirmCreditSale, for any other caller.
	if (
		isTerminalPaymentActive({
			terminalDialogShown: terminalDialogOnScreen.value,
			terminalInFlight: terminalInFlight.value,
		})
	) {
		log.warn("[PaymentDialog] Not paying on account - a terminal payment is in progress");
		return;
	}
	log.debug("[PaymentDialog] Add credit account payment (Pay Later):", {
		grandTotal: props.grandTotal,
		currentPaid: totalPaid.value,
		remainingAmount: remainingAmount.value,
		salesPersons: selectedSalesPersons.value,
		isSalesPersonValid: isSalesPersonValid.value,
	});

	// Same sales-person gate as Complete Payment — credit sales still need
	// coverage when the feature is enabled (backend validates too).
	if (!isSalesPersonValid.value) {
		log.warn("[PaymentDialog] Cannot pay on account - sales person required");
		return;
	}

	// Close dialog and complete as credit sale (0 payment)
	// The backend will create an invoice with outstanding amount
	const paymentData = {
		payments: [], // No payments - full amount on credit
		change_amount: 0,
		is_partial_payment: false,
		is_credit_sale: true, // Mark as credit sale
		paid_amount: 0,
		outstanding_amount: props.grandTotal,
		//// Neoffice — the team the sale sends as its own: none where every line names its person (neoffice-maintenance#3184)
		sales_team: salesTeamOfTheInvoice.value.length > 0 ? salesTeamOfTheInvoice.value : null,
		delivery_date: isSalesOrder.value ? deliveryDate.value : null,
		//// Neoffice — « On the room » (hotel restaurant): the stay the whole sale goes on; absent for a sale on account
		...(room ? { room_charge: room } : {}),
	};

	log.debug("[PaymentDialog] Emitting credit sale payment-completed:", paymentData);
	emit("payment-completed", paymentData);
	show.value = false;
}

function clearAll() {
	//// Neoffice — what a card or TWINT terminal captured stays: the customer has paid it, and the dialog must not forget it (NeoResto lot 1, 05.11.2026). Upstream emptied the whole list.
	paymentEntries.value = lockedEntries(paymentEntries.value);
	customAmount.value = "";
}

//// Neoffice — takes back ONE payment typed before the ticket is closed, a cash one (a terminal's is locked): the customer has not enough cash on them, the amount is paid again with another method (NeoResto lot 1, product owner, 05.11.2026)
function takeBackPayment(index) {
	paymentEntries.value = withoutEntry(paymentEntries.value, index);
	customAmount.value = "";
}

function completePayment() {
	log.debug("[PaymentDialog] Complete payment called:", {
		canComplete: canComplete.value,
		totalPaid: totalPaid.value,
		grandTotal: props.grandTotal,
		allowPartialPayment: props.allowPartialPayment,
		paymentEntries: paymentEntries.value,
		salesPersons: selectedSalesPersons.value,
		writeOff: {
			canWriteOff: canWriteOff.value,
			applyWriteOff: applyWriteOff.value,
			writeOffAmount: writeOffAmount.value,
		},
	});

	if (!canComplete.value) {
		log.warn("[PaymentDialog] Cannot complete - validation failed");
		return;
	}

	//// Neoffice — never complete the sale while a payment terminal owns it (dialog on screen or
	//// intent in flight): whatever path calls this, the money being taken by card or TWINT is not
	//// in paymentEntries yet. The terminal's own success path finalizes once the dialog is closed.
	if (
		isTerminalPaymentActive({
			terminalDialogShown: terminalDialogOnScreen.value,
			terminalInFlight: terminalInFlight.value,
		})
	) {
		log.warn("[PaymentDialog] Cannot complete - a terminal payment is in progress");
		showWarning(__("A payment is already in progress"));
		return;
	}

	//// Neoffice — partial detection had to learn two things upstream ignores: redeemed
	//// loyalty points count as paid, and Swiss 5-centime rounding leaves a residue. A bare
	//// `effectivePaid < grandTotal` raised the partial-payment dialog on a 0.01 CHF
	//// difference, so the comparison carries a 0.02 tolerance (f80046be, 2026-04-06 "add
	//// rounding tolerance to partial payment detection"; loyalty from 104959e6).
	// Calculate if this is a partial payment (considering write-off and loyalty)
	// Use a small tolerance to account for rounding differences (e.g. 0.01 CHF)
	const effectivePaid =
		totalPaid.value + writeOffAmount.value + (loyaltyRedeemAmount.value || 0);
	const isPartial = props.grandTotal - effectivePaid > 0.02;

	//// Neoffice — completePayment now stops on a short bill and asks. finalizePayment holds
	//// what upstream did unconditionally, so the same submit path serves both the confirmed
	//// partial and the full payment. Booking a bill as settled while it is short loses the
	//// difference with nobody noticing (f295bbeb, 2026-03-26 "payment = auto-validate +
	//// partial payment confirmation dialog").
	//// A bill put on a receivable account (upstream v2.0.0 "Pay on Receivable Account") is short
	//// on purpose — the cashier chose where the balance goes — so it is not asked about again.
	// If partial payment, show confirmation dialog first
	if (isPartial && !selectedReceivableAccount.value) {
		pendingPartialPaymentData.value = { effectivePaid, isPartial };
		showPartialPaymentConfirm.value = true;
		return;
	}

	//// Neoffice — the rest of the same split: finalizePayment() is upstream's submit path,
	//// lifted out so the full payment and the confirmed partial both go through it, plus
	//// the confirm/cancel handlers the dialog binds to (f295bbeb, 2026-03-26 "payment =
	//// auto-validate + partial payment confirmation dialog"). It is handed isPartial: a short bill
	//// reaches this line only when it was put on a receivable account (see above).
	finalizePayment(isPartial);
}

const showPartialPaymentConfirm = ref(false);
const pendingPartialPaymentData = ref(null);

function confirmPartialPayment() {
	showPartialPaymentConfirm.value = false;
	finalizePayment(true);
}

//// Neoffice — ours: our payment window (cash received block, change on a part, partial payment confirmed)
function cancelPartialPayment() {
	showPartialPaymentConfirm.value = false;
	pendingPartialPaymentData.value = null;
}

function finalizePayment(isPartial) {
	//// Neoffice — same guard as completePayment, for every other caller (partial-payment
	//// confirmation). onTerminalSucceeded hides the dialog and resets the driver before it
	//// auto-finalizes, so its own call passes.
	if (
		isTerminalPaymentActive({
			terminalDialogShown: terminalDialogOnScreen.value,
			terminalInFlight: terminalInFlight.value,
		})
	) {
		log.warn("[PaymentDialog] Not finalizing - a terminal payment is in progress");
		return;
	}

	//// Neoffice — completePayment is split in two here (see above), so the two values upstream
	//// v2.0.0 computes in completePayment for this payload are computed in finalizePayment: the
	//// receivable account picked for "Pay on Receivable Account" and the outstanding balance.
	//// The outstanding stays ours: remainingAmount counts redeemed loyalty points as paid.
	const receivableAccount = selectedReceivableAccount.value || null;
	const outstanding = isPartial
		? roundCurrency(remainingAmount.value - writeOffAmount.value)
		: 0;
	const paymentData = {
		payments: paymentEntries.value,
		//// Neoffice — what the customer left as a tip is not change owed back to them, so the
		//// drawer amount is the change minus the tip (a750c5e3, 2026-03-23 "add tip/pourboire
		//// management for restaurant module").
		//// Neoffice — and what went back at once for the parts paid in the notes of another currency, which are paid for all their worth, as ERPNext
		//// counts them (asked on 2026-12-21).
		change_amount: roundCurrency(Math.max(0, changeAmount.value - (tipAmount.value || 0)) + changeGivenOnParts.value),
		//// Neoffice — what went back in another currency, as the cashier reads it once the sale is made: « 6.55 € » (2026-12-24)
		change_in_currency: sayChangeInCurrency(paymentEntries.value),
		//// Neoffice — the other currencies this till takes and their rate now: the ticket of a sale made with no network says its total in them (2026-12-25)
		other_currencies: paymentMethods.value
			.filter((method) => method.currency)
			.map((method) => ({ currency: method.currency, symbol: method.symbol || method.currency, rate: Number(method.rate) || 0 })),
		is_partial_payment: isPartial,
		//// Neoffice — ours: our payment window (cash received block, change on a part, partial payment confirmed)
		paid_amount: roundCurrency(totalPaid.value + changeGivenOnParts.value),
		outstanding_amount: outstanding,
		//// Neoffice — the team the sale sends as its own: none where every line names its person (neoffice-maintenance#3184)
		sales_team: salesTeamOfTheInvoice.value.length > 0 ? salesTeamOfTheInvoice.value : null,
		delivery_date: isSalesOrder.value ? deliveryDate.value : null,
		//// Neoffice — the tip travels with the payment so the server can add the TIP line and
		//// the Restaurant Tip record. Swiss accounting: it lands on a transit account, not
		//// revenue (a750c5e3, 2026-03-23).
		// Tip data
		tip_amount: tipAmount.value > 0 ? tipAmount.value : 0,
		// Write-off data
		write_off_amount: writeOffAmount.value,
		is_write_off: writeOffAmount.value > 0,
		//// Neoffice — the redemption is sent as points + amount + the programme's redemption
		//// account and cost centre, because ERPNext books a redemption as a journal entry on
		//// those accounts; the POS cannot just shrink the total (104959e6, 2026-03-19 "native
		//// loyalty points redemption in POS payment dialog").
		// Loyalty points redemption
		loyalty:
			loyaltyRedeemAmount.value > 0
				? {
						loyalty_amount: loyaltyRedeemAmount.value,
						loyalty_points: Math.ceil(
							loyaltyRedeemAmount.value / loyaltyDetails.value.conversion_factor
						),
						loyalty_program: loyaltyDetails.value.loyalty_program,
						loyalty_redemption_account:
							loyaltyDetails.value.loyalty_redemption_account,
						loyalty_redemption_cost_center:
							loyaltyDetails.value.loyalty_redemption_cost_center,
				  }
				: null,
		// Chosen receivable account → invoice debit_to. With no tendered payment it's a
		// full credit sale, so flag it to allow the no-payment submit (backend re-checks
		// the allow_credit_sale gate).
		receivable_account: receivableAccount,
		is_credit_sale: !!receivableAccount && paymentEntries.value.length === 0,
		//// Neoffice — the cashier keeps the online surplus as the customer's credit because she asked; otherwise it goes back on her card (voie 4, 19.11.2026).
		keep_online_surplus_as_credit: onlineSurplus.value > 0 && keepOnlineSurplusAsCredit.value ? 1 : 0,
	};

	log.debug("[PaymentDialog] Emitting payment-completed:", paymentData);

	// Terminal payments are tracked server-side as Payment Intents — no
	// localStorage cleanup needed (the legacy Wallee localStorage cache is gone).

	emit("payment-completed", paymentData);
	//// Neoffice — booked: the collected money is no longer dangling.
	cartStore.clearCollected();
	pendingPartialPaymentData.value = null;

	show.value = false;
}

function formatCurrency(amount) {
	return formatCurrencyUtil(Number.parseFloat(amount || 0), props.currency);
}

// Get total amount for a specific payment method
function getMethodTotal(methodName) {
	return paymentEntries.value
		.filter((entry) => entry.mode_of_payment === methodName)
		//// Neoffice — less what went back at once: the notes of another currency are worth more than what the mode paid, and the line of the
		//// payment under the totals already says it so (entryRows, utils/paymentEntries.js; seen on 2026-12-23: 9.50 beside 6.25)
		.reduce((sum, entry) => sum + (entry.amount || 0) - (entry.change || 0), 0);
}

//// Neoffice — what the gift card of the ticket pays, for the two lines of the totals
const ofTheCard = computed(() => ({ paid_by_gift_card: cartStore.paidByTheCard || 0 }));

//// Neoffice — added function (no upstream equivalent). With a gift card on the ticket the field is what the card pays: all it holds and all that is due, never more. The till's « Max Discount
//// Percentage Allowed » is for what the cashier grants; it cut the card of the customer (neoffice-maintenance#4340, 29.12.2026).
function handleWhatTheCardPays() {
	additionalDiscountType.value = "amount";
	const amount = asMuchAsTheCardCan(localAdditionalDiscount.value, {
		balance: cartStore.appliedCoupon?.availableBalance,
		due: cartStore.amountDueBeforeAdditionalDiscount,
	});
	if (amount !== (Number(localAdditionalDiscount.value) || 0)) localAdditionalDiscount.value = amount;
	emit("update-additional-discount", amount);
}

// Additional discount handlers
function handleAdditionalDiscountChange() {
	if (cartStore.couponIsACard) return handleWhatTheCardPays(); //// Neoffice — see above
	const isPercentage = additionalDiscountType.value === "percentage";
	const { amount, value, limited } = capInvoiceDiscount({
		value: localAdditionalDiscount.value,
		isPercentage,
		base: invoiceDiscountBase.value,
		maxDiscount: settingsStore.maxDiscountAllowed,
	});
	if (value !== (Number(localAdditionalDiscount.value) || 0)) {
		localAdditionalDiscount.value = value;
	}
	if (limited) {
		showWarning(
			isPercentage
				? __("Maximum allowed discount is {0}%", [settingsStore.maxDiscountAllowed])
				: __("Maximum allowed discount is {0}% ({1} {2})", [
						settingsStore.maxDiscountAllowed,
						props.currency,
						//// Neoffice — the site's number format (CHF 1'234.50), not toFixed(2); same msgid.
						formatCurrencyNumber(value),
					])
		);
	}
	emit("update-additional-discount", amount);
}

function handleAdditionalDiscountTypeChange() {
	// Don't reset - preserve last value when toggling type
	// Just recalculate to ensure it's within limits
	handleAdditionalDiscountChange();
}

function incrementDiscount() {
	const step = additionalDiscountType.value === "percentage" ? 1 : 5;
	localAdditionalDiscount.value = (localAdditionalDiscount.value || 0) + step;
	handleAdditionalDiscountChange();
}

function decrementDiscount() {
	const step = additionalDiscountType.value === "percentage" ? 1 : 5;
	const newValue = (localAdditionalDiscount.value || 0) - step;
	localAdditionalDiscount.value = newValue < 0 ? 0 : newValue;
	handleAdditionalDiscountChange();
}

//// Neoffice — and again when the cart changes it while the window is open: a coupon removed or replaced inside the
//// window left the old figure in the field and above the total (maintenance#4040). What the cashier types comes back
//// equal to what the field already says, and is left as she typed it.
watch(
	() => props.additionalDiscount,
	(amount) => {
		if (!props.modelValue) return;
		const next = amount || 0;
		if (Math.abs(next - calculatedAdditionalDiscount.value) < 0.01) return;
		localAdditionalDiscount.value = next;
		if (next > 0) additionalDiscountType.value = "amount";
	}
);

// Watch for dialog open to sync additional discount from parent
watch(
	() => props.modelValue,
	(isOpen) => {
		if (isOpen) {
			// Only sync when dialog opens, not continuously
			localAdditionalDiscount.value = props.additionalDiscount || 0;

			//// Neoffice — a gift card or coupon discount is always an amount, never a percentage.
			//// Reopening the dialog with a discount already applied left the selector on
			//// 'percentage', so the same figure was reinterpreted as a percentage and the discount
			//// exploded (3eb01779, 2026-01-13 "set discount type to amount when coupon is already
			//// applied").
			// If there's already a discount applied (e.g., from gift card/coupon),
			// set the mode to 'amount' since coupon discounts are always amounts
			if (props.additionalDiscount > 0) {
				additionalDiscountType.value = "amount";
			}
		}
	}
);
</script>

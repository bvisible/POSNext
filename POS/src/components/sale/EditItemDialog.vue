<!--
  BVISIBLE-FORK divergence markers vs upstream BrainWise-DEV/POSNext.
  Each line corresponds to a logical block of fork-specific change in this file.
  Grep the sha7 to find the originating commit via `git log`.
  //// Neoffice — a gift card is sold as an Item priced at zero whose value the cashier types
  //// in, so rate editing has to stay open on a zero-price line even when the POS profile
  //// forbids editing rates and even under a pricing rule (85f05bb9, 2026-01-14 "allow rate
  //// editing for zero-price items (gift cards)").
  //// remove BrainWise branding, add restaurant mode, and code formatting — 458d81a
  //// allow rate editing for zero-price items (gift cards) — 85f05bb + 458d81a
-->
<template>
	<!-- //// Neoffice — divergence map for this file. The marker below carries a tag. -->
	<!-- //// [GC] gift cards: Neoffice sells gift cards as Items priced at zero whose -->
	<!-- ////     value the cashier types in at the till. Upstream locks the Rate field -->
	<!-- ////     whenever POS Settings forbids rate editing, which made such an Item -->
	<!-- ////     unsellable, so a zero price_list_rate now always unlocks the rate -->
	<!-- ////     (85f05bb9, 2026-01-14 "allow rate editing for zero-price items"). -->
	<!-- Custom Modal matching frappe-ui Dialog styling -->
	<!-- Uses @click.self pattern to properly handle teleported SelectInput dropdowns -->
	<Teleport to="body">
		<Transition name="dialog">
			<div
				v-if="show"
				class="fixed inset-0 bg-black/20 dark:bg-black/70 overflow-y-auto dialog-overlay outline-none z-dialog-overlay"
				@click.self="cancel"
			>
				<div
					class="flex min-h-screen flex-col items-center justify-center px-4 py-4 text-center"
				>
					<Transition name="dialog-content">
						<div
							v-if="show"
							role="dialog"
							aria-modal="true"
							aria-labelledby="edit-item-dialog-title"
							class="my-8 inline-block w-full max-w-md transform overflow-hidden rounded-xl bg-white text-left align-middle shadow-xl dialog-content z-dialog-content"
						>
							<!-- Header - matching frappe-ui Dialog style -->
							<div class="bg-white px-4 pb-6 pt-5 sm:px-6">
								<div class="flex">
									<div class="w-full flex-1">
										<div class="mb-6 flex items-center justify-between">
											<div class="flex items-center space-x-2">
												<h3
													id="edit-item-dialog-title"
													class="text-2xl font-semibold leading-6 text-gray-900"
												>
													{{ __("Edit Item Details") }}
												</h3>
											</div>
											<button
												type="button"
												:aria-label="__('Close')"
												@click="cancel"
												class="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600 transition-colors"
											>
												<FeatherIcon name="x" class="h-4 w-4" />
											</button>
										</div>

										<!-- Body Content -->
										<div v-if="localItem" class="flex flex-col gap-4">
											<!-- Item Header -->
											<div
												class="flex items-center gap-3 pb-4 border-b border-gray-200"
											>
												<!-- Item Image -->
												<div
													class="w-16 h-16 bg-gray-100 rounded-lg flex-shrink-0 flex items-center justify-center overflow-hidden"
												>
													<img
														v-if="localItem.image"
														:src="localItem.image"
														:alt="localItem.item_name"
														class="w-full h-full object-cover"
													/>
													<svg
														v-else
														class="h-8 w-8 text-gray-400"
														fill="none"
														stroke="currentColor"
														viewBox="0 0 24 24"
													>
														<path
															stroke-linecap="round"
															stroke-linejoin="round"
															stroke-width="2"
															d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
														/>
													</svg>
												</div>
												<!-- Item Info -->
												<div class="flex-1 min-w-0">
													<h3
														class="text-base font-semibold text-gray-900 truncate"
													>
														{{ localItem.item_name }}
													</h3>
													<p class="text-sm text-gray-500 truncate">
														{{
															formatCurrency(
																localItem.price_list_rate ||
																	localItem.rate
															)
														}}
														<!-- //// Neoffice — the price is per the unit the line is in, and the header says nothing when the line has none: upstream wrote « Nos » for a line without a stock unit, an item that has another one (NeoResto lot 1, task 22). -->
														<template v-if="lineUom"> / {{ lineUom }}</template>
													</p>
												</div>
											</div>

											<!-- Two Column Layout for Quantity, UOM, Rate, Warehouse -->
											<div class="grid grid-cols-2 gap-4">
												<!-- Left Column: Quantity and Rate -->
												<div class="flex flex-col gap-4">
													<!-- Quantity Control -->
													<div>
														<label
															class="block text-sm font-medium text-gray-700 mb-2 text-start"
														>
															{{ __("Quantity") }}
															<span
																v-if="
																	localItem?.is_resolved_barcode ||
																	isLockedFreeItem
																"
																class="ms-1 text-xs text-amber-600"
																>({{ __("Locked") }})</span
															>
														</label>
														<!-- For serial items, quantity is read-only (controlled by serial list) -->
														<div
															v-if="
																localItem?.has_serial_no &&
																localSerials.length > 0
															"
															class="w-full h-7 border border-gray-300 rounded-lg bg-gray-50 flex items-center justify-center"
														>
															<span
																class="text-sm font-semibold text-gray-600"
																>{{ localSerials.length }}</span
															>
														</div>
														<!-- For resolved barcode / free promo items, quantity is read-only -->
														<div
															v-else-if="
																localItem?.is_resolved_barcode ||
																isLockedFreeItem ||
																/* //// Neoffice — a dish of a menu keeps its quantity: one more is taken from the card (14.12.2026) */
																isMenuLine(localItem)
															"
															class="w-full h-10 border border-amber-300 rounded-lg bg-amber-50 flex items-center justify-center"
														>
															<span
																class="text-sm font-semibold text-amber-700"
																>{{ localQuantity }}</span
															>
														</div>
														<!-- For non-serial items, show quantity controls -->
														<div
															v-else
															class="w-full h-7 border border-gray-300 rounded-lg bg-white flex items-center overflow-hidden"
														>
															<button
																type="button"
																@click="decrementQuantity"
																class="w-7 h-7 min-w-7 bg-gray-100 hover:bg-gray-200 active:bg-gray-300 text-gray-700 font-bold text-base transition-colors flex items-center justify-center border-e border-gray-300"
															>
																−
															</button>
															<div
																class="flex-1 h-full flex items-center justify-center px-2"
															>
																<input
																	v-model.number="localQuantity"
																	type="number"
																	min="0.0001"
																	step="any"
																	inputmode="decimal"
																	class="w-full text-center border-0 text-sm font-semibold focus:outline-none focus:ring-0 bg-transparent"
																	@input="handleQuantityInput"
																	@blur="handleQuantityBlur"
																	@keydown.enter="
																		$event.target.blur()
																	"
																/>
															</div>
															<button
																type="button"
																@click="incrementQuantity"
																class="w-7 h-7 min-w-7 bg-gray-100 hover:bg-gray-200 active:bg-gray-300 text-gray-700 font-bold text-base transition-colors flex items-center justify-center border-s border-gray-300"
															>
																+
															</button>
														</div>
													</div>

													<!-- Rate -->
													<div>
														<label
															class="block text-sm font-medium text-gray-700 mb-2 text-start"
															>{{ __("Rate") }}</label
														>
														<div class="relative h-7">
															<span
																class="absolute inset-y-0 start-0 ps-3 flex items-center text-gray-500 text-sm font-medium"
															>
																{{ currencySymbol }}
															</span>
															<input
																v-model.number="localRate"
																type="number"
																min="0"
																step="0.01"
																:readonly="!canEditRate"
																:class="
																	canEditRate
																		? 'bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent'
																		: 'bg-gray-50 cursor-not-allowed'
																"
																class="w-full h-7 border border-gray-300 rounded-lg ps-12 pe-3 text-sm font-semibold"
																:title="rateEditDisabledReason"
																@input="calculateTotals"
															/>
														</div>
														<!-- Compact warning when rate editing disabled due to pricing rules -->
														<!-- //// Neoffice — says it is the package that locks a line it pays, not a promotion (NeoSalon lots G11, the audit of 18.11). -->
														<p
															v-if="
																hasPricingRules &&
																settingsStore.allowUserToEditRate
															"
															class="mt-1 text-xs text-amber-600 flex items-center gap-1"
														>
															<FeatherIcon
																name="lock"
																class="w-3 h-3"
															/>
															<!-- //// Neoffice — the package's words, not a promotion's, on a line a package pays (G11, the audit of 18.11). -->
															{{ isPaidByPackage ? __("Locked (paid by a package)") : __("Locked (promotional offer)") }}
														</p>
													</div>
												</div>

												<!-- Right Column: UOM and Warehouse -->
												<div class="flex flex-col gap-4">
													<!-- UOM Selector -->
													<div>
														<label
															class="block text-sm font-medium text-gray-700 mb-2 text-start"
														>
															{{ __("UOM") }}
															<span
																v-if="
																	localItem?.is_resolved_barcode ||
																	isLockedFreeItem
																"
																class="ms-1 text-xs text-amber-600"
																>({{ __("Locked") }})</span
															>
														</label>
														<!-- For resolved barcode / free promo items, UOM is read-only -->
														<div
															v-if="
																localItem?.is_resolved_barcode ||
																isLockedFreeItem
															"
															class="w-full h-10 border border-amber-300 rounded-lg bg-amber-50 flex items-center justify-center"
														>
															<span
																class="text-sm font-semibold text-amber-700"
																>{{ localUom }}</span
															>
														</div>
														<!-- //// Neoffice — a line that knows no unit has nothing to choose from: the select is disabled instead of opening on « No results found » (NeoResto lot 1, task 22, fix round 1). -->
														<SelectInput
															v-else
															v-model="localUom"
															:options="uomOptions"
															:disabled="!uomOptions.length"
														/>
													</div>

													<!-- Warehouse Selector -->
													<div>
														<label
															class="block text-sm font-medium text-gray-700 mb-2 text-start"
														>
															{{ __("Warehouse") }}
															<span
																v-if="isLockedFreeItem"
																class="ms-1 text-xs text-amber-600"
																>({{ __("Locked") }})</span
															>
														</label>
														<div
															v-if="isLockedFreeItem"
															class="w-full h-10 border border-amber-300 rounded-lg bg-amber-50 flex items-center justify-center"
														>
															<span
																class="text-sm font-semibold text-amber-700"
																>{{ localWarehouse }}</span
															>
														</div>
														<SelectInput
															v-else
															v-model="localWarehouse"
															:options="warehouseOptions"
															@change="handleWarehouseChange"
														/>
													</div>
												</div>
											</div>

											<!-- Sales Person (item-level, optional) -->
											<div
												v-if="settingsStore.enableSalesPersons"
												class="border-t border-gray-200 pt-4"
											>
												<label
													class="block text-sm font-medium text-gray-700 mb-2 text-start"
												>
													<!-- //// Neoffice — the question in the words of what the line is (NeoSalon, lot G1) -->
													{{ whoLabel(kindOfLine(item)) }}
													<span
														class="ms-1 text-xs text-gray-400 font-normal"
														>({{ __("Optional") }})</span
													>
												</label>
												<SelectInput
													v-model="localSalesPerson"
													:options="salesPersonOptions"
												/>
											</div>

											<!-- //// Neoffice — the « Service » choice (service families, NeoResto lot 1): the course the line belongs to, which -->
											<!-- //// decides when the kitchen is sent it. A starter served with the mains is simply Plat chosen for it. Only a table's order -->
											<!-- //// of a restaurant that has set a family; a line the kitchen has keeps the course it was sent under. -->
											<div
												v-if="showServiceChoice"
												data-service-choice
												class="border-t border-gray-200 pt-4"
											>
												<label
													class="block text-sm font-medium text-gray-700 mb-2 text-start"
												>
													{{ serviceLabel() }}
												</label>
												<ServiceFamilyChoice
													v-model="localServiceFamily"
													:disabled="!canChangeServiceFamily"
													:hint="canChangeServiceFamily"
												/>
											</div>

											<!-- Serial Numbers Section (only for serial items) -->
											<div
												v-if="
													localItem?.has_serial_no &&
													localSerials.length > 0
												"
												class="border-t border-gray-200 pt-4"
											>
												<div
													class="flex items-center justify-between mb-3"
												>
													<label
														class="block text-sm font-medium text-gray-700 text-start"
													>
														{{ __("Serial Numbers") }}
														<span
															class="ms-2 inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800"
														>
															{{ localSerials.length }}
														</span>
													</label>
												</div>
												<div
													class="flex flex-col gap-2 max-h-40 overflow-y-auto"
												>
													<div
														v-for="(serial, index) in localSerials"
														:key="serial"
														class="flex items-center justify-between gap-2 p-2 bg-gray-50 rounded-lg"
													>
														<div class="flex items-center gap-2">
															<span
																class="inline-flex items-center justify-center w-5 h-5 rounded-full bg-blue-600 text-white text-xs font-medium"
															>
																{{ index + 1 }}
															</span>
															<span
																class="text-sm font-medium text-gray-900"
																>{{ serial }}</span
															>
														</div>
														<button
															type="button"
															@click="removeSerial(serial)"
															:disabled="localSerials.length <= 1"
															class="p-1 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
															:title="
																localSerials.length <= 1
																	? __(
																			'Cannot remove last serial'
																	  )
																	: __('Remove serial')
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
																	d="M6 18L18 6M6 6l12 12"
																/>
															</svg>
														</button>
													</div>
												</div>
											</div>

											<!-- PN-130: Friends & Family line — read-only breakdown -->
											<div
												v-if="isFnfItem"
												class="border-t border-gray-200 pt-4"
												data-testid="fnf-item-info"
											>
												<div
													class="rounded-lg border border-pink-200 bg-pink-50 p-3 text-xs"
												>
													<div
														class="flex items-center gap-1 font-semibold text-pink-800"
													>
														<FeatherIcon name="lock" class="w-3 h-3" />
														{{
															__(
																"Friends & Family discount — set by the program, cannot be changed"
															)
														}}
													</div>
													<div
														class="mt-2 grid grid-cols-3 gap-2 text-center"
													>
														<div>
															<div class="text-gray-500">
																{{ __("Original price") }}
															</div>
															<div
																class="font-semibold text-gray-900"
															>
																{{
																	formatCurrency(
																		fnfBreakdown.original
																	)
																}}
															</div>
														</div>
														<div>
															<div class="text-gray-500">
																{{ __("F&F discount") }}
															</div>
															<div
																class="font-semibold text-pink-700"
															>
																-{{
																	formatCurrency(
																		fnfBreakdown.discount
																	)
																}}
															</div>
														</div>
														<div>
															<div class="text-gray-500">
																{{ __("Final price") }}
															</div>
															<div
																class="font-semibold text-gray-900"
															>
																{{
																	formatCurrency(
																		fnfBreakdown.final
																	)
																}}
															</div>
														</div>
													</div>
													<p
														v-if="localItem && localItem.fnf_capped"
														class="mt-2 text-amber-700"
													>
														{{
															__(
																"Friends & Family reduced by the discount limit"
															)
														}}
													</p>
												</div>
											</div>

											<!-- Item Discount Section (only if allowed by POS Profile) -->
											<div
												v-if="canEditItemDiscount"
												class="border-t border-gray-200 pt-4"
											>
												<label
													class="block text-sm font-medium text-gray-700 mb-3 text-start"
													>{{ __("Item Discount") }}</label
												>
												<div class="grid grid-cols-2 gap-3">
													<!-- Discount Type -->
													<div>
														<label
															class="block text-xs text-gray-600 mb-1 text-start"
															>{{ __("Discount Type") }}</label
														>
														<SelectInput
															v-model="discountType"
															:options="discountTypeOptions"
															:disabled="!canEditDiscount"
															@change="handleDiscountTypeChange"
														/>
													</div>
													<!-- Discount Value -->
													<div>
														<label
															class="block text-xs text-gray-600 mb-1 text-start"
															>{{
																discountType === "percentage"
																	? __("Percentage")
																	: __("Amount")
															}}</label
														>
														<div class="relative">
															<input
																v-model.number="discountValue"
																type="number"
																min="0"
																:max="
																	discountType === 'percentage'
																		? 100
																		: undefined
																"
																step="0.01"
																:readonly="!canEditDiscount"
																:disabled="!canEditDiscount"
																:title="discountEditDisabledReason"
																:class="
																	canEditDiscount
																		? 'bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent'
																		: 'bg-gray-50 cursor-not-allowed'
																"
																class="w-full h-7 border border-gray-300 rounded-lg px-3 pe-8 text-sm"
																@input="calculateDiscount"
															/>
															<span
																class="absolute inset-y-0 end-0 pe-3 flex items-center text-gray-500 text-sm"
															>
																{{
																	discountType === "percentage"
																		? "%"
																		: ""
																}}
															</span>
														</div>
														<!-- A fixed amount is applied as whole cents a unit (G8) -->
														<p
															v-if="appliedDiscountHint"
															class="mt-1 text-xs text-gray-500 text-start"
														>
															{{ appliedDiscountHint }}
														</p>
													</div>
												</div>
												<!-- Compact warning when discount editing disabled due to pricing rules -->
												<!-- //// Neoffice — the same, under the discount (NeoSalon lots G11, the audit of 18.11). -->
												<p
													v-if="hasPricingRules"
													class="mt-2 text-xs text-amber-600 flex items-center gap-1"
												>
													<FeatherIcon name="lock" class="w-3 h-3" />
													<!-- //// Neoffice — the package's words, not a promotion's, on a line a package pays (G11, the audit of 18.11). -->
													{{ isPaidByPackage ? __("Locked (paid by a package)") : __("Locked (promotional offer)") }}
												</p>
											</div>

											<div
												v-else-if="isItemLevelPromotion"
												class="border-t border-gray-200 pt-4 text-xs text-amber-700"
											>
												{{
													__(
														"SKU promotion applied — discount is locked"
													)
												}}
											</div>

											<!-- //// Neoffice — a package of sessions (NeoSalon lots G11, voie 1): pay the line with a session of a package of its customer (the cart opens the -->
											<!-- //// window of the packages), or, for a line a package already pays, give the session back. Shown where the cart allows it (canUsePackage, paidByPackage). -->
											<div v-if="(canUsePackage || paidByPackage) && localItem" class="border-t border-gray-200 pt-4">
												<button
													v-if="canUsePackage"
													type="button"
													data-test="package-start"
													class="w-full h-11 flex items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white text-sm font-semibold text-gray-800 hover:bg-gray-50 transition-colors"
													@click="emit('use-package')"
												>
													<FeatherIcon name="layers" class="w-4 h-4" />
													{{ __("Use a package") }}
												</button>
												<button
													v-else
													type="button"
													data-test="package-release"
													class="w-full h-11 flex items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white text-sm font-semibold text-gray-800 hover:bg-gray-50 transition-colors"
													@click="emit('release-package')"
												>
													<FeatherIcon name="rotate-ccw" class="w-4 h-4" />
													<!-- //// Neoffice — two words for the same way out, see freeWithTheProgramme below -->
													{{ freeWithTheProgramme ? __("Keep for later") : __("Give the session back") }}
												</button>
											</div>

											<!-- //// Neoffice — « Offert » (NeoResto lot 1, task 24): offer some or all of the line, at zero. The -->
											<!-- //// quantity offered goes from 1 to the line's, « Tout » offers the whole line; Confirm is then the -->
											<!-- //// footer's one primary action (ink, Neoffice design system). Shown where the cart allows it (canOffer). -->
											<div
												v-if="canOffer && localItem"
												class="border-t border-gray-200 pt-4"
											>
												<button
													v-if="!offering"
													type="button"
													data-test="offer-start"
													class="w-full h-11 flex items-center justify-center gap-2 rounded-lg border border-[#E9C5A4] bg-white text-sm font-semibold text-[#A15A2E] hover:bg-[#FAEFE6] transition-colors"
													@click="startOffer"
												>
													<FeatherIcon name="gift" class="w-4 h-4" />
													{{ __("Offer", null, OFFER_CONTEXT) }}
												</button>
												<div v-else data-test="offer-panel" class="flex flex-col gap-3">
													<label
														for="offer-quantity"
														class="block text-sm font-medium text-gray-700 text-start"
														>{{ __("Quantity offered") }}</label
													>
													<div class="flex items-center gap-2">
														<div
															class="flex items-center border border-gray-300 rounded-lg overflow-hidden bg-white"
														>
															<button
																type="button"
																data-test="offer-minus"
																class="w-11 h-11 flex items-center justify-center text-gray-700 text-lg font-bold hover:bg-gray-100 disabled:text-gray-300"
																:disabled="offerQuantity <= offerLimits.min"
																:aria-label="__('Decrease quantity')"
																@click="stepOffer(-1)"
															>
																−
															</button>
															<input
																id="offer-quantity"
																v-model.number="offerQuantity"
																data-test="offer-qty"
																type="number"
																step="any"
																inputmode="decimal"
																:min="offerLimits.min"
																:max="offerLimits.max"
																class="w-16 h-11 text-center border-x border-gray-300 text-sm font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[#D68A59]"
																@blur="settleOfferQuantity"
																@keydown.enter="$event.target.blur()"
															/>
															<button
																type="button"
																data-test="offer-plus"
																class="w-11 h-11 flex items-center justify-center text-gray-700 text-lg font-bold hover:bg-gray-100 disabled:text-gray-300"
																:disabled="offerQuantity >= offerLimits.max"
																:aria-label="__('Increase quantity')"
																@click="stepOffer(1)"
															>
																+
															</button>
														</div>
														<button
															type="button"
															data-test="offer-all"
															:class="[
																'h-11 px-4 rounded-lg border text-sm font-semibold transition-colors',
																isWholeOffer
																	? 'border-[#D68A59] bg-[#FAEFE6] text-[#A15A2E]'
																	: 'border-gray-300 bg-white text-gray-700 hover:border-[#DDA479]',
															]"
															:aria-pressed="isWholeOffer"
															@click="offerAll"
														>
															{{ __("All") }}
														</button>
													</div>
													<div
														data-test="offer-value"
														class="flex items-center justify-between rounded-lg bg-[#FAEFE6] px-3 py-2 text-sm text-[#A15A2E]"
													>
														<span>{{ __("Value offered") }}</span>
														<span class="font-semibold tabular-nums">{{
															formatCurrency(offerValue)
														}}</span>
													</div>
												</div>
											</div>

											<!-- Totals -->
											<div
												class="bg-gray-50 rounded-lg p-4 flex flex-col gap-2"
											>
												<div
													class="flex items-center justify-between text-sm"
												>
													<span class="text-gray-600">{{
														__("Subtotal:")
													}}</span>
													<span class="font-semibold text-gray-900">{{
														formatCurrency(calculatedSubtotal)
													}}</span>
												</div>
												<div
													v-if="calculatedDiscount > 0"
													class="flex items-center justify-between text-sm text-red-600"
												>
													<span>{{ __("Discount:") }}</span>
													<span class="font-semibold"
														>-{{
															formatCurrency(calculatedDiscount)
														}}</span
													>
												</div>
												<div
													class="flex items-center justify-between pt-2 border-t border-gray-200"
												>
													<span
														class="text-base font-bold text-gray-900"
														>{{ __("Total:") }}</span
													>
													<span
														class="text-lg font-bold text-blue-600"
														>{{
															formatCurrency(calculatedTotal)
														}}</span
													>
												</div>
											</div>
										</div>
									</div>
								</div>
							</div>

							<!-- Actions - matching frappe-ui Dialog style -->
							<div class="px-4 pb-7 pt-4 sm:px-6">
								<!-- //// Neoffice — while « Offert » is open (task 24) its Cancel and Confirm replace the two buttons below. -->
								<div v-if="offering" class="flex items-center justify-end gap-2">
									<Button variant="subtle" data-test="offer-cancel" @click="stopOffer">{{
										__("Cancel")
									}}</Button>
									<Button variant="solid" data-test="offer-confirm" @click="confirmOffer">{{
										__("Confirm")
									}}</Button>
								</div>
								<!-- //// Neoffice — v-else: upstream's two buttons, unchanged, while « Offert » is closed (task 24). -->
								<div v-else class="flex items-center justify-end gap-2">
									<Button variant="subtle" @click="cancel">{{
										__("Cancel")
									}}</Button>
									<!-- //// Neoffice — one confirmation per opening: a double tap sent the change twice (NeoResto lot 1, task 22, fix round 3) -->
									<Button
										variant="solid"
										@click="updateItem"
										:disabled="
											isLockedFreeItem || !hasStock || isCheckingStock || alreadyConfirmed
										"
									>
										<span v-if="isLockedFreeItem">{{
											__("Free Item Locked")
										}}</span>
										<span v-else-if="isCheckingStock">{{
											__("Checking Stock...")
										}}</span>
										<span v-else-if="!hasStock">{{
											__("No Stock Available")
										}}</span>
										<span v-else>{{ __("Update Item") }}</span>
									</Button>
								</div>
							</div>
						</div>
					</Transition>
				</div>
			</div>
		</Transition>
	</Teleport>
</template>

<script setup>
//// Neoffice — isPromotionsAppInstalled guards checkItemPromotion below.
import { isPromotionsAppInstalled, promoApi } from "@/utils/promoApi";
import { useToast } from "@/composables/useToast";
import { usePOSSettingsStore } from "@/stores/posSettings";
import { usePOSOffersStore } from "@/stores/posOffers";
import { usePOSShiftStore } from "@/stores/posShift";
import { useSerialNumberStore } from "@/stores/serialNumber";
import { getItemStock } from "@/utils/stockValidator";
//// Neoffice — the unit select lists the units of the line, built where every cart line's units are (NeoResto lot 1, task 22).
import { unitsOf, uomChoices } from "@/utils/cartLineUnits";
import {
	formatCurrency as formatCurrencyUtil,
	getCurrencySymbol,
	roundCurrency,
	unitRateLineDiscount, //// Neoffice — without unitRoundedAmountDiscount: our cart rounds the rate of a unit to the nearest cent (see calculateDiscount)
} from "@/utils/currency";
import { call } from "@/utils/apiWrapper";
import { loadSalesPersonsForProfile } from "@/utils/salesPersonsList";
import { isFnfLine, lineBreakdown } from "@/utils/friendsAndFamily";
import { isHeldAtTheAnnouncedPrice } from "@/utils/announcedPrice"; //// Neoffice — see discountAsOpened
//// Neoffice — upstream's own line again: its limit of a discount typed on a line is taken since 27.12.2026 (updateItem, below)
import { manualDiscountError, requestedDiscountAmount } from "@/utils/manualDiscount";
import {
	scaleRateForUomChange,
	shouldPreserveRateOnUomChange,
} from "@/utils/uomPricingLock";
import { Button, FeatherIcon, createResource } from "frappe-ui";
import { computed, ref, watch } from "vue";
import SelectInput from "@/components/common/SelectInput.vue";
//// Neoffice — the « Service » choice of the line (service families, NeoResto lot 1).
import { usePOSCartStore } from "@/stores/posCart";
import { isMenuLine } from "@/utils/menuGroups"; //// Neoffice — a dish of a menu keeps its quantity (14.12.2026)
import { canChangeFamily, hasServiceFamilies, serviceLabel } from "@/utils/serviceFamilies";
import ServiceFamilyChoice from "./ServiceFamilyChoice.vue";
//// Neoffice — the question about the person in the words of what the line is (NeoSalon, lot G1, product owner, 09.11.2026).
import { kindOfLine, whoLabel } from "@/utils/salesPersonLines";
//// Neoffice — « Offert » (NeoResto lot 1, task 24): the bounds of the quantity offered and its value.
import { OFFER_CONTEXT, clampOfferQuantity, listPrice, offerBounds } from "@/utils/offeredRows";

const { showSuccess, showError, showWarning } = useToast();
const settingsStore = usePOSSettingsStore();
const offersStore = usePOSOffersStore();
const shiftStore = usePOSShiftStore();
const serialStore = useSerialNumberStore();

/**
 * True if this item currently qualifies for an active offer based on qty
 * (min_qty / max_qty). Outside that range, manual discount stays allowed.
 */
function isItemCoveredByOffer(item, offers, qty) {
	if (!item?.item_code || !Array.isArray(offers) || offers.length === 0) {
		return false;
	}

	const q = Number(qty);
	if (!Number.isFinite(q) || q <= 0) return false;

	for (const offer of offers) {
		if (!offer || offer.coupon_based) continue;

		const minQty = Number(offer.min_qty) || 0;
		const maxQty = Number(offer.max_qty) || 0;
		if (minQty > 0 && q < minQty) continue;
		if (maxQty > 0 && q > maxQty) continue;

		if (offer.apply_on === "Item Code") {
			const eligibleItems = offer.eligible_items || [];
			if (eligibleItems.includes(item.item_code)) return true;
		} else if (offer.apply_on === "Item Group") {
			const eligibleGroups = offer.eligible_item_groups || [];
			if (
				eligibleGroups.includes("All Item Groups") ||
				(item.item_group && eligibleGroups.includes(item.item_group))
			) {
				return true;
			}
		} else if (offer.apply_on === "Brand") {
			const eligibleBrands = offer.eligible_brands || [];
			if (item.brand && eligibleBrands.includes(item.brand)) return true;
		}
		// Transaction-level offers intentionally skipped
	}

	return false;
}

const props = defineProps({
	modelValue: Boolean,
	item: Object,
	warehouses: {
		type: Array,
		default: () => [],
	},
	currency: {
		type: String,
		default: "EGP",
	},
	//// Neoffice — whether the line may be offered (« Offert », task 24): the cart decides (the till's discount right, a
	//// sold line of an invoice).
	canOffer: {
		type: Boolean,
		default: false,
	},
	//// Neoffice — a package of sessions (NeoSalon lots G11, voie 1): whether the cart may offer to pay the line with a session of a package of its customer, and whether
	//// a package already pays it (then the session can be given back).
	canUsePackage: {
		type: Boolean,
		default: false,
	},
	//// Neoffice — the package is what the loyalty programme gives (« the 10th cut is free »): it is kept for later, not given back (24.12.2026)
	freeWithTheProgramme: { type: Boolean, default: false },
	paidByPackage: {
		type: Boolean,
		default: false,
	},
});

//// Neoffice — offer-item ({ quantity }): « Offert » confirmed (task 24).
//// Neoffice — use-package, release-package (no payload): the package of sessions pays the line, or gives its session back (NeoSalon lots G11, voie 1).
const emit = defineEmits(["update:modelValue", "update-item", "offer-item", "use-package", "release-package"]);

// Local state
const localItem = ref(null);
const localQuantity = ref(1);
const localUom = ref("");
const localRate = ref(0);
const localWarehouse = ref("");
const localSalesPerson = ref("");
//// Neoffice — the course of the line while the dialog is open (service families, NeoResto lot 1).
const cartStore = usePOSCartStore();
const localServiceFamily = ref("");
const showServiceChoice = computed(
	() =>
		Boolean(cartStore.restaurantTable) &&
		!cartStore.isTakeaway &&
		hasServiceFamilies.value &&
		Boolean(localItem.value) &&
		!localItem.value.is_free_item
);
// A line the kitchen has keeps the course it was sent under
const canChangeServiceFamily = computed(() => canChangeFamily(localItem.value));
const discountType = ref("percentage");
const discountValue = ref(0);
const calculatedSubtotal = ref(0);
const calculatedDiscount = ref(0);
const calculatedTotal = ref(0);
const hasStock = ref(true);
const isCheckingStock = ref(false);
const isInitializingItem = ref(false);
const uomRateRequestId = ref(0);
const localSerials = ref([]); // List of serial numbers for this item
const removedSerials = ref([]); // Track serials removed during this edit session
const salesPersons = ref([]); // Cached sales persons for item-level picker
const originalSerials = ref([]); // Original serials when dialog opened
const originalPriceListRate = ref(0); // Original price_list_rate when dialog opened (for rate edit validation)
// True when server confirms current qty qualifies for an active promotion
const itemHasActivePromotion = ref(false);
let promotionCheckRequestId = 0;

async function checkItemPromotion(itemCode, qty) {
	const requestId = ++promotionCheckRequestId;
	itemHasActivePromotion.value = false;
	if (!itemCode) return;

	const quantity = Number(qty);
	if (!Number.isFinite(quantity) || quantity <= 0) return;
	//// Neoffice — only the optional posnext_promotions app answers this: the core fallback path of
	//// promoApi (pos_next.api.offers.item_has_active_promotion) exists nowhere, so without the app
	//// every opening of the line editor made a failing request. Not installed = no promotion here.
	if (!isPromotionsAppInstalled()) return;

	try {
		const company = shiftStore.currentProfile?.company || shiftStore.profileCompany;
		const resp = await call(promoApi.itemHasActivePromotion(), {
			item_code: itemCode,
			company: company || undefined,
			qty: quantity,
			// a promotion limited to another warehouse must not lock this line's discount
			warehouse: localWarehouse.value || undefined,
		});
		if (requestId !== promotionCheckRequestId) return;
		const result = resp?.message ?? resp;
		itemHasActivePromotion.value = Boolean(result?.has_promotion);
	} catch (error) {
		if (requestId !== promotionCheckRequestId) return;
		console.error("Failed to check item promotion:", error);
		itemHasActivePromotion.value = false;
	}
}

const getItemDetailsResource = createResource({
	url: "pos_next.api.items.get_item_details",
	auto: false,
});

const show = computed({
	get: () => props.modelValue,
	set: (val) => emit("update:modelValue", val),
});

//// Neoffice — the unit the line is in, named in the header (replaces availableUoms, which fed the unit select only:
//// uomOptions below now reads the same list as the cart does).
const lineUom = computed(() => localItem.value?.uom || localItem.value?.stock_uom || "");

const currencySymbol = computed(() => getCurrencySymbol(props.currency));

// Lock rate/discount only when the current qty qualifies for a promo
// (e.g. qty 2–5 for Buy 2–5 Get 1). Qty 1 or 6+ stays editable.
const isLockedFreeItem = computed(() => Boolean(localItem.value?.is_free_item));

//// Neoffice — a line a package of sessions pays is worth 0.00 at the package's 100 %: its price and its discount are locked, like a line a promotion prices, and the one way out is « Give the session back »
//// (NeoSalon lots G11, the audit of 18.11, voie 4: a price rule's 10 % and a cashier's 50 % had left such a line at CHF 63.00 under « Settled by the package »).
const isPaidByPackage = computed(() => Boolean(props.paidByPackage || localItem.value?.customer_package));

const hasPricingRules = computed(() => {
	if (!localItem.value) return false;
	//// Neoffice — a line a package pays is locked like a promoted one (G11, the audit of 18.11).
	if (isPaidByPackage.value) return true;
	if (localItem.value.is_free_item) return true;
	if (itemHasActivePromotion.value) return true;
	return isItemCoveredByOffer(localItem.value, offersStore.availableOffers, localQuantity.value);
});

const isItemLevelPromotion = computed(() => {
	return localItem.value?.discount_source === "item_level_promotion";
});

// PN-130: Friends & Family lines are priced by the program (Settings %), never
// by the cashier — rate and discount stay read-only.
const isFnfItem = computed(() => isFnfLine(localItem.value));
const fnfBreakdown = computed(() => lineBreakdown(props.item || {}));

const canEditItemDiscount = computed(() => {
	return settingsStore.allowItemDiscount && !isItemLevelPromotion.value;
});

//// Neoffice — [GC] added: a gift card is an Item with price_list_rate 0 and the
//// cashier types the value in. Upstream has no such notion, so the flag below is
//// what lets canEditRate() bypass the POS Settings lock (85f05bb9, 2026-01-14
//// "allow rate editing for zero-price items (gift cards)").
// Zero-price items (e.g., gift cards) always allow rate editing
const isZeroPriceItem = computed(() => {
	if (!localItem.value) return false;
	const originalRate = localItem.value.price_list_rate || localItem.value.rate || 0;
	return originalRate === 0;
});

// Rate editing is allowed if:
// 1. Item has zero price (gift cards with custom value), OR
// 2. POS Settings allows rate editing AND item has no pricing rules applied
const canEditRate = computed(() => {
	//// Neoffice — [GC] zero-price wins over the setting: without this line a gift card
	//// could not be sold at all on a profile where rate editing is off (85f05bb9).
	if (isZeroPriceItem.value) return true;
	return settingsStore.allowUserToEditRate && !hasPricingRules.value && !isFnfItem.value;
});

// Item discount editing is allowed only if no promotional offer covers this item
// A fixed amount that does not split into whole cents a unit: what the line takes (m-1).
const appliedDiscountHint = computed(() => {
	if (discountType.value !== "amount" || !canEditDiscount.value) return "";
	//// Neoffice — from the line our cart makes (see calculateDiscount); upstream's appliedAmountHint rounds the unit down.
	const units = Number(localQuantity.value) || 0;
	const applied = calculatedDiscount.value;
	if (units <= 0 || Math.abs(applied - roundCurrency(discountValue.value || 0)) < 1e-9) return "";
	return __("Applied {0} ({1} per unit)", [formatCurrency(applied), formatCurrency(applied / units)]);
});

const canEditDiscount = computed(() => {
	return settingsStore.allowItemDiscount && !hasPricingRules.value && !isFnfItem.value;
});

// Tooltip message for why rate editing is disabled
const rateEditDisabledReason = computed(() => {
	if (!settingsStore.allowUserToEditRate) {
		return __("Rate editing is disabled");
	}
	if (isFnfItem.value) {
		return __("Locked (Friends & Family)");
	}
	//// Neoffice — the reason under the rate of a line a package pays (G11, the audit of 18.11).
	if (isPaidByPackage.value) {
		return __("Locked (paid by a package)");
	}
	if (hasPricingRules.value) {
		return __("Locked (promotional offer)");
	}
	return "";
});

const discountEditDisabledReason = computed(() => {
	if (isFnfItem.value) {
		return __("Friends & Family discount — set by the program, cannot be changed");
	}
	//// Neoffice — the reason under the discount of a line a package pays (G11, the audit of 18.11).
	if (isPaidByPackage.value) {
		return __("Locked (paid by a package)");
	}
	if (hasPricingRules.value) {
		return __("Cannot add item discount while a promotional offer applies to this item");
	}
	return "";
});

// Options for SelectInput components
const uomOptions = computed(() => {
	if (!localItem.value) return [];
	//// Neoffice — upstream started the list with the item's stock unit whether the line had one or not: a line
	//// without a stock unit (a dish added from a restaurant card) listed one option with an empty value, and the
	//// select showed nothing. The unit the line is in is now always a choice, and no choice is empty
	//// (NeoResto lot 1, task 22).
	return uomChoices(localItem.value).map((uom) => ({ value: uom, label: uom }));
});

const warehouseOptions = computed(() => {
	if (props.warehouses.length > 0) {
		return props.warehouses.map((w) => ({
			value: w.name,
			label: w.warehouse || w.name,
		}));
	}
	return [{ value: localWarehouse.value, label: localWarehouse.value || __("Default") }];
});

const discountTypeOptions = computed(() => [
	{ value: "percentage", label: __("Percentage (%)") },
	{ value: "amount", label: __("Amount") },
]);

const salesPersonOptions = computed(() => {
	const options = [{ value: "", label: __("— None —") }];
	for (const person of salesPersons.value) {
		options.push({
			value: person.name,
			label: person.sales_person_name || person.name,
		});
	}
	return options;
});

async function loadSalesPersons() {
	if (!settingsStore.enableSalesPersons) {
		salesPersons.value = [];
		return;
	}
	// Session-cached per POS Profile; IndexedDB copy when offline (see util)
	salesPersons.value = await loadSalesPersonsForProfile(settingsStore.settings?.pos_profile);
}

//// Neoffice — the change of this opening has been sent (NeoResto lot 1, task 22, fix round 3). The dialog fades out after the first tap
//// and its button stays for a moment: a second tap sent the same change again, as a new object, and a raise of a sent line added its
//// units twice. Set when the change is emitted, cleared when the dialog is given a line.
const alreadyConfirmed = ref(false);
let discountAsOpened = {}; //// Neoffice — the discount the line had when this window opened, see isTyped; `held`: nobody gave it, it brings the line to the price announced at booking

// Initialize local state when item changes
watch(
	() => props.item,
	(newItem) => {
		if (newItem) {
			alreadyConfirmed.value = false; //// Neoffice — a line is given: one confirmation again (fix round 3).
			isInitializingItem.value = true;
			//// Neoffice — whatever added the line, it is read with the units it can be derived to have, and the select
			//// starts on the unit the line is in: upstream fell back to « Nos », a unit the item may not have, and
			//// « Update Item » then wrote it onto the line (NeoResto lot 1, task 22).
			localItem.value = { ...newItem, ...unitsOf(newItem) };
			localQuantity.value = newItem.quantity || 1;
			localUom.value = localItem.value.uom || "";
			localRate.value = newItem.rate || 0;
			// Store original price_list_rate for rate edit validation
			originalPriceListRate.value = newItem.price_list_rate || newItem.rate || 0;
			localWarehouse.value = newItem.warehouse || props.warehouses[0]?.name || "";
			localSalesPerson.value = newItem.sales_person || "";
			//// Neoffice — the course of the line given (service families, NeoResto lot 1).
			localServiceFamily.value = newItem.service_family || "";

			// Initialize serial numbers
			if (newItem.has_serial_no && newItem.serial_no) {
				const serials = newItem.serial_no.split("\n").filter((s) => s.trim());
				localSerials.value = [...serials];
				originalSerials.value = [...serials]; // Keep original for cancel
				removedSerials.value = []; // Reset removed serials tracker
				// For serial items, quantity must match serial count
				localQuantity.value = serials.length;
			} else {
				localSerials.value = [];
				originalSerials.value = [];
				removedSerials.value = [];
			}

			// Initialize discount
			const usesExactPromoDiscount =
				(newItem.discount_source === "free_item" || newItem.discount_source === "gwp") &&
				Number(newItem.discount_amount) > 0;
			if (usesExactPromoDiscount || isFnfLine(newItem)) {
				// Exact server amount — an F&F capped line has an unrounded %.
				discountType.value = "amount";
				discountValue.value = newItem.discount_amount;
			} else if (newItem.discount_mode === "amount" && Number(newItem.discount_amount) > 0) {
				// The amount the cashier asked for, not the line's whole-cents rounding of it (G8).
				discountType.value = "amount";
				discountValue.value = requestedDiscountAmount(newItem);
			} else if (newItem.discount_percentage && newItem.discount_percentage > 0) {
				discountType.value = "percentage";
				discountValue.value = newItem.discount_percentage;
			} else if (newItem.discount_amount && newItem.discount_amount > 0) {
				discountType.value = "amount";
				discountValue.value = newItem.discount_amount;
			} else {
				discountType.value = "percentage";
				discountValue.value = 0;
			}
			discountAsOpened = { type: discountType.value, value: discountValue.value, held: isHeldAtTheAnnouncedPrice(newItem) }; //// Neoffice — see isTyped

			// Lock discount only when current qty qualifies for the promo
			checkItemPromotion(newItem.item_code, localQuantity.value);

			// Reset stock check state
			hasStock.value = true;
			isCheckingStock.value = false;

			calculateTotals();
			isInitializingItem.value = false;
		} else {
			localItem.value = null;
			itemHasActivePromotion.value = false;
		}
	},
	{ immediate: true }
);

watch(
	() => props.modelValue,
	(isOpen) => {
		if (isOpen && settingsStore.enableSalesPersons) {
			loadSalesPersons();
		}
	}
);

watch(localUom, (newUom, oldUom) => {
	if (!newUom || newUom === oldUom || isInitializingItem.value) return;
	handleUomChange(newUom);
});

// Re-evaluate promo lock when qty changes (e.g. 1 → editable, 2–5 → locked)
watch(localQuantity, (newQty) => {
	if (isInitializingItem.value || !localItem.value?.item_code) return;
	checkItemPromotion(localItem.value.item_code, newQty);
});

/**
 * Intelligently determine the step size based on current quantity
 * - Whole numbers (1, 2, 3): step by 1
 * - Multiples of 0.5 (1.5, 2.5): step by 0.5
 * - Multiples of 0.25 (0.25, 0.75): step by 0.25
 * - Multiples of 0.1 (0.1, 0.3): step by 0.1
 * - Other decimals: step by 0.01
 */
function getSmartStep(quantity) {
	// Check if it's a whole number
	if (quantity === Math.floor(quantity)) {
		return 1;
	}

	// Round to 4 decimal places to avoid floating point errors
	const rounded = Math.round(quantity * 10000) / 10000;

	// Check if it's a multiple of 0.5
	if (Math.abs(rounded % 0.5) < 0.0001) {
		return 0.5;
	}

	// Check if it's a multiple of 0.25
	if (Math.abs(rounded % 0.25) < 0.0001) {
		return 0.25;
	}

	// Check if it's a multiple of 0.1
	if (Math.abs(rounded % 0.1) < 0.0001) {
		return 0.1;
	}

	// For other decimals, use 0.01 for fine control
	return 0.01;
}

function incrementQuantity() {
	const step = getSmartStep(localQuantity.value);
	localQuantity.value = Math.round((localQuantity.value + step) * 10000) / 10000;
	calculateTotals();
}

function decrementQuantity() {
	const step = getSmartStep(localQuantity.value);
	const newQty = Math.round((localQuantity.value - step) * 10000) / 10000;

	if (newQty > 0) {
		localQuantity.value = newQty;
		calculateTotals();
	}
}

function handleQuantityInput() {
	// Allow any value during typing, just recalculate totals
	// Don't validate or reset - let user type freely
	if (localQuantity.value > 0 && !isNaN(localQuantity.value)) {
		calculateTotals();
	}
}

function handleQuantityBlur() {
	// Validate and fix the quantity when user is done editing (leaves the field)
	if (!localQuantity.value || localQuantity.value <= 0 || isNaN(localQuantity.value)) {
		// If invalid, reset to 1
		localQuantity.value = 1;
	} else {
		// Round to 4 decimal places for consistency
		localQuantity.value = Math.round(localQuantity.value * 10000) / 10000;
	}
	calculateTotals();
}

function getConversionFactorForUom(uom) {
	if (!localItem.value) return 1;
	if (uom === localItem.value.stock_uom) return 1;
	const uomData = localItem.value.item_uoms?.find((itemUom) => itemUom.uom === uom);
	return uomData?.conversion_factor || 1;
}

async function getRateForUom(uom) {
	if (!localItem.value) return 0;

	// Primary source: fetch exact price_list_rate for selected UOM from backend.
	const posProfile = settingsStore.settings?.pos_profile || localItem.value.pos_profile;
	if (localItem.value.item_code && posProfile) {
		try {
			const itemDetails = await getItemDetailsResource.submit({
				item_code: localItem.value.item_code,
				pos_profile: posProfile,
				qty: localQuantity.value || 1,
				uom,
			});
			const serverRate = Number(itemDetails?.price_list_rate ?? itemDetails?.rate);
			if (!isNaN(serverRate) && serverRate > 0) {
				return serverRate;
			}
		} catch (error) {
			console.error("Error fetching UOM item price rate:", error);
		}
	}

	// Secondary source: preloaded UOM prices on item payload.
	if (localItem.value.uom_prices?.[uom] !== undefined) {
		return Number(localItem.value.uom_prices[uom]) || 0;
	}

	//// Neoffice — nobody priced this unit (a dish priced by its card, not by the price list): that is an answer of its own,
	//// null, not the rate of the first unit. Upstream kept the rate of the first unit here while the factor, and the stock taken,
	//// grew with the new one; handleUomChange scales it instead (NeoResto lot 1, task 22, fix round 1).
	return null;
}

async function handleUomChange(newUom) {
	const selectedUom = newUom || localUom.value;
	if (!localItem.value || !selectedUom) {
		calculateTotals();
		return;
	}

	// Free / GWP rows: UOM is locked — refuse any price-list refresh.
	if (isLockedFreeItem.value) {
		localUom.value = localItem.value.uom || localItem.value.stock_uom;
		return;
	}

	const oldConversion = Number(localItem.value.conversion_factor) || 1;
	const newConversionFactor = getConversionFactorForUom(selectedUom);

	// Promo / manual-rate lock: scale current rates — never fetch price list.
	if (hasPricingRules.value || shouldPreserveRateOnUomChange(localItem.value)) {
		const scaledRate = roundCurrency(
			scaleRateForUomChange(localRate.value, oldConversion, newConversionFactor)
		);
		const scaledListRate = roundCurrency(
			scaleRateForUomChange(originalPriceListRate.value, oldConversion, newConversionFactor)
		);

		localRate.value = scaledRate;
		originalPriceListRate.value = scaledListRate;
		localItem.value.uom = selectedUom;
		localItem.value.conversion_factor = newConversionFactor;
		localItem.value.rate = scaledRate;
		localItem.value.price_list_rate = scaledListRate;
		calculateTotals();
		return;
	}

	const requestId = ++uomRateRequestId.value;
	const fetchedRate = await getRateForUom(selectedUom);
	// Ignore stale responses if user changes UOM repeatedly.
	if (requestId !== uomRateRequestId.value) return;

	//// Neoffice — no price for this unit anywhere: the rate of the line and the price it started from are scaled by the factors
	//// of the two units, as the locked branch above does for a rate that must be kept (NeoResto lot 1, task 22, fix round 1).
	const priced = fetchedRate !== null;
	const newRate = priced
		? roundCurrency(fetchedRate)
		: roundCurrency(scaleRateForUomChange(localRate.value, oldConversion, newConversionFactor));
	const newListRate = priced
		? newRate
		: roundCurrency(
			scaleRateForUomChange(originalPriceListRate.value, oldConversion, newConversionFactor)
		);

	// Keep local state consistent so update payload has correct UOM pricing metadata.
	localRate.value = newRate;
	//// Neoffice — the price the line started from is the new list price: the one the server gave, else the old one scaled (fix round 1).
	originalPriceListRate.value = newListRate;
	localItem.value.uom = selectedUom;
	localItem.value.conversion_factor = newConversionFactor;
	localItem.value.rate = newRate;
	//// Neoffice — same list price as above (fix round 1).
	localItem.value.price_list_rate = newListRate;

	calculateTotals();
}

async function handleWarehouseChange() {
	if (!localItem.value || !localWarehouse.value) return;

	// the rules that apply depend on the warehouse the line is sold from
	checkItemPromotion(localItem.value.item_code, localQuantity.value);

	isCheckingStock.value = true;
	try {
		// Check stock availability in the new warehouse
		const availableStock = await getItemStock(localItem.value.item_code, localWarehouse.value);

		if (availableStock === 0) {
			hasStock.value = false;
			showError(
				__('"{0}" is not available in warehouse "{1}". Please select another warehouse.', [
					localItem.value.item_name,
					localWarehouse.value,
				])
			);
		} else if (availableStock < localQuantity.value) {
			hasStock.value = false;
			showWarning(
				__('Only {0} units of "{1}" available in "{2}". Current quantity: {3}', [
					availableStock,
					localItem.value.item_name,
					localWarehouse.value,
					localQuantity.value,
				])
			);
		} else {
			hasStock.value = true;
			showSuccess(
				__('{0} units available in "{1}"', [availableStock, localWarehouse.value])
			);
		}
	} catch (error) {
		console.error("Error checking warehouse stock:", error);
		hasStock.value = true; // Allow update if stock check fails
	} finally {
		isCheckingStock.value = false;
	}
}

function handleDiscountTypeChange() {
	// Reset discount value when type changes
	discountValue.value = 0;
	calculateTotals();
}

//// Neoffice — see isTyped
function isDiscountTyped() {
	return (
		discountType.value !== discountAsOpened.type ||
		roundCurrency(discountValue.value || 0) !== roundCurrency(discountAsOpened.value || 0)
	);
}

function calculateDiscount() {
	// Round to currency precision to prevent floating point precision issues (e.g., 10.000000000000002)
	if (
		discountValue.value !== null &&
		discountValue.value !== undefined &&
		!isNaN(discountValue.value)
	) {
		discountValue.value = roundCurrency(discountValue.value);
	}

	if (discountType.value === "percentage") {
		// Ensure percentage doesn't exceed 100
		if (discountValue.value > 100) {
			discountValue.value = 100;
		}
		// Priced as the cart prices it, per unit (G8).
		calculatedDiscount.value = unitRateLineDiscount(
			localRate.value,
			localQuantity.value,
			discountValue.value
		);
	} else {
		// Ensure amount doesn't exceed subtotal
		if (discountValue.value > calculatedSubtotal.value) {
			discountValue.value = roundCurrency(calculatedSubtotal.value);
		}
		//// Neoffice — as our cart and ERPNext make the line: the unit rate at the nearest cent (useInvoice.invoiceUnitRate, Ruling 70). Upstream rounds the unit down
		//// (unitRoundedAmountDiscount), as its own cart does.
		const units = Number(localQuantity.value) || 0;
		const unitRate = units > 0 ? roundCurrency(localRate.value - (Number(discountValue.value) || 0) / units) : 0;
		calculatedDiscount.value = roundCurrency(roundCurrency(calculatedSubtotal.value) - roundCurrency(unitRate * units));
	}
	calculatedTotal.value = roundCurrency(calculatedSubtotal.value - calculatedDiscount.value);
}

function calculateTotals() {
	//// Neoffice — a price typed takes the place of the one announced at booking, and the discount that made it leaves: 90.00 typed on a service told 80.00 instead of 100.00 would be rung 72.00
	if (discountAsOpened.held && localRate.value !== originalPriceListRate.value && !isDiscountTyped()) discountValue.value = 0;
	calculatedSubtotal.value = localRate.value * localQuantity.value;
	calculateDiscount();
}

function removeSerial(serialNo) {
	// Remove from local list
	const index = localSerials.value.indexOf(serialNo);
	if (index > -1) {
		localSerials.value.splice(index, 1);
		// Track removed serial (will be returned to cache on confirm)
		removedSerials.value.push(serialNo);
		// Update quantity to match serial count
		localQuantity.value = localSerials.value.length;
		calculateTotals();
	}
}

function formatCurrency(amount) {
	return formatCurrencyUtil(Number.parseFloat(amount || 0), props.currency);
}

function updateItem() {
	//// Neoffice — one confirmation per opening, see alreadyConfirmed (NeoResto lot 1, task 22, fix round 3).
	if (alreadyConfirmed.value) return;
	if (isLockedFreeItem.value) {
		showError(__("Free promotional items cannot be edited"));
		return;
	}

	// Check if rate was manually edited
	const isRateManuallyEdited = localRate.value !== originalPriceListRate.value;

	//// Neoffice — [GC] added. A zero-price item (a gift card, an open-price dish) is exactly
	//// the case canEditRate() lets through even when the profile forbids rate editing, yet the
	//// "greater than zero" check below is gated on that same setting AND on the rate having
	//// changed — and such an item starts at 0, so confirming the dialog without typing an
	//// amount is not a change. Both paths saved a gift card worth 0, or negative if one was
	//// typed: a voucher with no value, sold, printed and impossible to redeem. The check
	//// belongs to the item, not to the setting.
	if (isZeroPriceItem.value && !(localRate.value > 0)) {
		showError(__("Rate must be greater than zero"));
		return;
	}

	// ========================================================================
	// RATE EDIT VALIDATION
	// ========================================================================
	if (settingsStore.allowUserToEditRate && isRateManuallyEdited) {
		// Validate rate is positive
		if (localRate.value <= 0) {
			showError(__("Rate must be greater than zero"));
			return;
		}

		// Validate against max discount if rate was reduced
		const maxDiscount = settingsStore.maxDiscountAllowed;
		if (maxDiscount > 0 && localRate.value < originalPriceListRate.value) {
			const discountPercent =
				((originalPriceListRate.value - localRate.value) / originalPriceListRate.value) *
				100;
			const roundedDiscount = Math.round(discountPercent * 100) / 100;

			if (roundedDiscount > maxDiscount) {
				showError(
					__("Rate reduction of {0}% exceeds maximum allowed discount of {1}%", [
						roundedDiscount.toFixed(2),
						maxDiscount,
					])
				);
				return;
			}
		}
	}

	// ========================================================================
	// ITEM DISCOUNT VALIDATION — block manual discount when offer is applied
	// ========================================================================
	let discountPercentage = discountType.value === "percentage" ? discountValue.value : 0;
	let discountAmount = discountType.value === "amount" ? discountValue.value : 0;
	//// Neoffice — whether the cashier gave this discount, here or before. One the line came with (an order of a table opened again, an offer) keeps its source and is not held to the limit
	//// because the quantity or the warehouse is changed; upstream says « manual » of every discount as soon as this window is confirmed (27.12.2026)
	const isTyped =
		localItem.value.discount_source === "manual_discount" ||
		isDiscountTyped() ||
		isRateManuallyEdited !== (props.item?.is_rate_manually_edited === 1);

	//// Neoffice — the percentage that brings a line to the price announced at booking has more decimals than this window shows (utils/announcedPrice.js)
	if (isFnfItem.value || (discountAsOpened.held && !isTyped)) {
		// Friends & Family: keep the program's discount; the server re-decides it.
		discountPercentage = Number(localItem.value.discount_percentage) || 0;
		discountAmount = Number(localItem.value.discount_amount) || 0;
	} else if (hasPricingRules.value) {
		// Keep promotional discount values; do not allow manual override
		discountPercentage = Number(localItem.value.discount_percentage) || 0;
		discountAmount = Number(localItem.value.discount_amount) || 0;

		const attemptedPct =
			discountType.value === "percentage" ? Number(discountValue.value) || 0 : 0;
		const attemptedAmt =
			discountType.value === "amount" ? Number(discountValue.value) || 0 : 0;
		const initPct =
			discountType.value === "percentage"
				? Number(localItem.value.discount_percentage) || 0
				: 0;
		const initAmt =
			discountType.value === "amount" ? Number(localItem.value.discount_amount) || 0 : 0;

		if (attemptedPct !== initPct || attemptedAmt !== initAmt) {
			showError(
				__("Cannot add item discount while a promotional offer applies to this item")
			);
			return;
		}
	} else if (isTyped) { //// Neoffice — the limit holds what is typed now, not the discount an offer or the order gave before
		const discountError = manualDiscountError({
			//// Neoffice — an article with no price of its own is measured from the price typed for it, as the server does
			listPrice: originalPriceListRate.value || localRate.value,
			rate: localRate.value,
			qty: localQuantity.value,
			discountPercentage,
			discountAmount,
			maxDiscount: settingsStore.maxDiscountAllowed,
		});
		if (discountError) {
			showError(discountError);
			return;
		}
	}

	const selectedSp = localSalesPerson.value || null;
	const selectedSpMeta = salesPersons.value.find((p) => p.name === selectedSp);

	const updatedItem = {
		...localItem.value,
		quantity: localQuantity.value,
		uom: localUom.value,
		rate: localRate.value,
		// Preserve price_list_rate for reference (original price before any manual edits)
		price_list_rate: originalPriceListRate.value,
		warehouse: localWarehouse.value,
		discount_percentage: discountPercentage,
		discount_amount: discountAmount,
		discount_source:
			(discountPercentage > 0 || discountAmount > 0) &&
			!isItemLevelPromotion.value &&
			!isFnfItem.value &&
			isTyped //// Neoffice
				? "manual_discount"
				: localItem.value.discount_source || "",
		is_already_discounted:
			(discountPercentage > 0 || discountAmount > 0) && !isItemLevelPromotion.value
				? 1
				: localItem.value.is_already_discounted || 0,
		// Track manual rate edits for audit logging
		is_rate_manually_edited: isRateManuallyEdited ? 1 : 0,
		original_rate: isRateManuallyEdited ? originalPriceListRate.value : null,
		sales_person: selectedSp,
		sales_person_name: selectedSp ? selectedSpMeta?.sales_person_name || selectedSp : null,
		//// Neoffice — the course chosen, when the line can still change it (service families, NeoResto lot 1).
		service_family: canChangeServiceFamily.value
			? localServiceFamily.value
			: localItem.value.service_family || "",
	};

	// Update serial numbers if item has serials
	if (localItem.value.has_serial_no) {
		updatedItem.serial_no = localSerials.value.join("\n");
		updatedItem.quantity = localSerials.value.length;

		// Return removed serials to cache now that update is confirmed
		if (removedSerials.value.length > 0) {
			serialStore.returnSerials(localItem.value.item_code, removedSerials.value);
		}
	}

	//// Neoffice — the change of this opening is sent now, see alreadyConfirmed (fix round 3).
	alreadyConfirmed.value = true;
	emit("update-item", updatedItem);
	show.value = false;
}

function cancel() {
	show.value = false;
}

//// Neoffice — « Offert » (NeoResto lot 1, task 24): the quantity offered of the line as the cart holds it (its edits in
//// this dialog are not part of the offer), within its bounds, and its value at list price. Confirm hands the quantity to
//// the cart (offer-item), which splits the line; Cancel goes back to the line's editing.
const offering = ref(false);
const offerQuantity = ref(1);
const offerLimits = computed(() => offerBounds(props.item));
const isWholeOffer = computed(() => offerQuantity.value >= offerLimits.value.max);
const offerValue = computed(() => roundCurrency(offerQuantity.value * listPrice(props.item)));

watch(
	() => props.item,
	() => {
		offering.value = false;
	}
);

function startOffer() {
	offerQuantity.value = offerLimits.value.min;
	offering.value = true;
}

function stopOffer() {
	offering.value = false;
}

function stepOffer(direction) {
	offerQuantity.value = clampOfferQuantity(props.item, (Number(offerQuantity.value) || 0) + direction);
}

function offerAll() {
	offerQuantity.value = offerLimits.value.max;
}

function settleOfferQuantity() {
	offerQuantity.value = clampOfferQuantity(props.item, offerQuantity.value);
}

function confirmOffer() {
	const quantity = clampOfferQuantity(props.item, offerQuantity.value);
	offering.value = false;
	emit("offer-item", { quantity });
	show.value = false;
}
</script>

<style scoped>
/* Hide number input spinners */
input[type="number"]::-webkit-inner-spin-button,
input[type="number"]::-webkit-outer-spin-button {
	appearance: none;
	-webkit-appearance: none;
	margin: 0;
}

input[type="number"] {
	appearance: textfield;
	-moz-appearance: textfield;
}

/* Use CSS custom properties from index.css for consistent z-index layering */
.z-dialog-overlay {
	z-index: var(--z-dialog-overlay, 400);
}

.z-dialog-content {
	z-index: var(--z-dialog-content, 500);
}
</style>

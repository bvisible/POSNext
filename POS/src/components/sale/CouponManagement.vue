<!--
  BVISIBLE-FORK divergence markers vs upstream BrainWise-DEV/POSNext.
  Each line corresponds to a logical block of fork-specific change in this file.
  Grep the sha7 to find the originating commit via `git log`.
  //// Neoffice — upstream shipped its own POS Coupon doctype; we migrated gift cards to
  //// ERPNext's native Coupon Code so the POS and the ERP agree on one record. Ours carry
  //// coupon_type 'Promotional' plus the custom flag pos_next_gift_card, so both the badge and
  //// the type filter have to test the two, or every card we issue reads as an ordinary coupon
  //// (ab6e77e6, 2026-01-15 "include POS Next gift cards in gift card filter"). The product
  //// name shown to the user is Neopos (771950bd). The rest is the Biome pass of 458d81a9.
  //// include POS Next gift cards in gift card filter — ab6e77e + 771950b
  //// remove BrainWise branding, add restaurant mode, and code formatting — 458d81a
  //// rebrand: rename POS Next to Neopos — 771950b
-->
<template>
	<!-- Split Layout matching PromotionManagement -->
	<div class="flex-1 flex overflow-hidden">
		<!-- LEFT SIDE: Coupon List & Navigation -->
		<div class="w-80 flex-shrink-0 border-e bg-gray-50 flex flex-col">
			<!-- Search & Filter -->
			<div class="p-4 bg-white border-b flex flex-col gap-3">
				<FormControl
					type="text"
					v-model="searchQuery"
					:placeholder="__('Search coupons...')"
				>
					<template #prefix>
						<FeatherIcon name="search" class="w-4 h-4 text-gray-500" />
					</template>
				</FormControl>

				<div class="grid grid-cols-2 gap-2">
					<SelectInput
						v-model="filterStatus"
						:options="statusFilterOptions"
						:min-dropdown-width="180"
					/>
					<SelectInput
						v-model="filterType"
						:options="typeFilterOptions"
						:min-dropdown-width="180"
					/>
				</div>
			</div>

			<!-- Create New Button -->
			<div class="p-4 bg-white border-b flex flex-col gap-2">
				<Button
					v-if="permissions.create"
					@click="handleCreateNew"
					variant="solid"
					class="pos-btn pos-btn-primary w-full"
				>
					<template #prefix>
						<FeatherIcon name="plus-circle" class="w-4 h-4" />
					</template>
					{{ __("Create New Coupon") }}
				</Button>
				<Button @click="loadCoupons" variant="outline" class="w-full" :loading="loading">
					<template #prefix>
						<FeatherIcon name="refresh-cw" class="w-4 h-4" />
					</template>
					{{ __("Refresh") }}
				</Button>
			</div>

			<!-- Coupons List -->
			<div class="flex-1 overflow-y-auto">
				<!-- Loading State -->
				<div
					v-if="loading && coupons.length === 0"
					class="flex items-center justify-center py-12"
				>
					<div class="text-center">
						<LoadingIndicator class="w-6 h-6 mx-auto mb-2" />
						<p class="text-sm text-gray-600">{{ __("Loading...") }}</p>
					</div>
				</div>

				<!-- Empty State -->
				<div v-else-if="filteredCoupons.length === 0" class="text-center py-12 px-4">
					<div class="text-gray-400 mb-3">
						<FeatherIcon name="gift" class="w-12 h-12 mx-auto" />
					</div>
					<p class="text-sm text-gray-600">{{ __("No coupons found") }}</p>
				</div>

				<!-- Coupon Items -->
				<div v-else class="p-2 flex flex-col gap-1">
					<button
						v-for="coupon in filteredCoupons"
						:key="coupon.name"
						@click="handleSelectCoupon(coupon)"
						:class="[
							'w-full text-start p-3 rounded-md transition-all',
							selectedCoupon?.name === coupon.name
								? 'bg-blue-50 ring-2 ring-blue-500 ring-inset'
								: 'hover:bg-gray-100',
						]"
					>
						<div class="flex items-start justify-between mb-2">
							<div class="flex-1 min-w-0">
								<div class="flex items-center gap-2">
									<p
										:class="[
											'text-sm font-medium truncate',
											selectedCoupon?.name === coupon.name
												? 'text-blue-900'
												: 'text-gray-900',
										]"
									>
										{{ coupon.coupon_code }}
									</p>
									<!-- //// Neoffice — upstream tagged a gift card on coupon_type alone, because its -->
									<!-- //// gift cards were its own POS Coupon doctype. We migrated those to ERPNext's -->
									<!-- //// native Coupon Code, where our cards are coupon_type 'Promotional' plus the -->
									<!-- //// custom flag pos_next_gift_card=1 — so the badge must test both or every card -->
									<!-- //// we issue reads as an ordinary coupon (ab6e77e6, 2026-01-15 "include POS Next -->
									<!-- //// gift cards in gift card filter"). -->
									<!-- //// Neoffice — the v-if below also tests pos_next_gift_card; the marker sits above the -->
									<!-- //// opening tag because the changed line is one of its attributes (ab6e77e6, 2026-01-15). -->
									<Badge
										v-if="
											coupon.coupon_type === 'Gift Card' ||
											coupon.pos_next_gift_card
										"
										variant="subtle"
										theme="purple"
										size="sm"
									>
										{{ __("Gift") }}
									</Badge>
								</div>
								<p class="text-xs text-gray-500 mt-0.5 truncate">
									{{ coupon.coupon_name }}
								</p>
							</div>
							<Badge
								variant="subtle"
								:theme="getStatusTheme(coupon.status)"
								size="sm"
							>
								{{ __(coupon.status || "Active") }}
							</Badge>
						</div>
						<div class="flex items-center justify-between text-xs">
							<span class="text-gray-500">
								{{
									coupon.maximum_use
										? __("Used: {0}/{1}", [coupon.used, coupon.maximum_use])
										: __("Used: {0}", [coupon.used])
								}}
							</span>
							<span class="text-gray-500">
								{{
									coupon.valid_upto
										? formatDate(coupon.valid_upto)
										: __("No expiry")
								}}
							</span>
						</div>
					</button>
				</div>
			</div>
		</div>

		<!-- RIGHT SIDE: Work Area -->
		<div class="flex-1 overflow-y-auto bg-white">
			<!-- Empty State: No Selection -->
			<div
				v-if="!selectedCoupon && !isCreating"
				class="flex items-center justify-center h-full"
			>
				<div class="text-center px-8 max-w-md">
					<div class="text-gray-300 mb-4">
						<FeatherIcon name="gift" class="w-16 h-16 mx-auto" />
					</div>
					<h3 class="text-xl font-semibold text-gray-900 mb-2">
						{{ __("Select a Coupon") }}
					</h3>
					<p class="text-sm text-gray-600 mb-6">
						{{
							__(
								"Choose a coupon from the list to view and edit, or create a new one to get started"
							)
						}}
					</p>
					<Button
						v-if="permissions.create"
						@click="handleCreateNew"
						variant="solid"
						class="pos-btn pos-btn-primary"
					>
						<template #prefix>
							<FeatherIcon name="plus" class="w-4 h-4" />
						</template>
						{{ __("Create New Coupon") }}
					</Button>
					<p v-else class="text-sm text-amber-600">
						{{ __("You don't have permission to create coupons") }}
					</p>
				</div>
			</div>

			<!-- Create/Edit Form -->
			<div v-else class="p-6">
				<div class="max-w-5xl mx-auto">
					<!-- Form Header -->
					<div class="flex items-center justify-between mb-6 pb-4 border-b">
						<div>
							<div class="flex items-center gap-3">
								<h3 class="text-xl font-semibold text-gray-900">
									{{
										isCreating ? __("Create New Coupon") : __("Coupon Details")
									}}
								</h3>
								<Badge
									v-if="!isCreating && selectedCoupon?.coupon_type"
									variant="subtle"
									:theme="
										selectedCoupon.coupon_type === 'Gift Card'
											? 'purple'
											: 'blue'
									"
									size="md"
								>
									{{ selectedCoupon.coupon_type }}
								</Badge>
							</div>
							<p class="text-sm text-gray-600 mt-1">
								{{
									isCreating
										? __("Fill in the details to create a new coupon")
										: __("View and update coupon information")
								}}
							</p>
						</div>
						<div class="flex items-center gap-2">
							<Button
								v-if="!isCreating && permissions.write"
								@click="handleToggle"
								variant="outline"
								:theme="couponDetails.disabled ? 'green' : 'orange'"
							>
								<template #prefix>
									<FeatherIcon
										:name="
											couponDetails.disabled ? 'check-circle' : 'x-circle'
										"
										class="w-4 h-4"
									/>
								</template>
								{{ couponDetails.disabled ? __("Enable") : __("Disable") }}
							</Button>
							<Button
								v-if="
									!isCreating && permissions.delete && selectedCoupon.used === 0
								"
								@click="handleDelete"
								variant="ghost"
								theme="red"
							>
								<template #prefix>
									<FeatherIcon name="trash-2" class="w-4 h-4" />
								</template>
								{{ __("Delete") }}
							</Button>
							<div
								v-if="!isCreating && (permissions.write || permissions.delete)"
								class="w-px h-6 bg-gray-200"
							></div>
							<Button @click="handleCancel" variant="ghost">
								{{ __("Cancel") }}
							</Button>
							<Button
								v-if="isCreating ? permissions.create : permissions.write"
								@click="handleSubmit"
								:loading="loading"
								variant="solid"
								class="pos-btn pos-btn-primary"
							>
								<template #prefix>
									<FeatherIcon
										:name="isCreating ? 'plus' : 'save'"
										class="w-4 h-4"
									/>
								</template>
								{{ isCreating ? __("Create") : __("Update") }}
							</Button>
						</div>
					</div>

					<!-- Form Content -->
					<div class="flex flex-col gap-6">
						<!-- Basic Information Card -->
						<Card>
							<div class="p-5">
								<div class="flex items-center gap-2 mb-4">
									<FeatherIcon name="info" class="w-4 h-4 text-blue-600" />
									<h4 class="text-sm font-semibold text-gray-900">
										{{ __("Basic Information") }}
									</h4>
								</div>
								<div class="grid grid-cols-2 gap-4">
									<div class="col-span-2">
										<FormControl
											type="text"
											:label="__('Coupon Name')"
											v-model="form.coupon_name"
											:disabled="!isCreating"
											:placeholder="__('e.g., Summer Sale Coupon 2025')"
											required
										/>
									</div>

									<div>
										<label
											class="block text-sm font-medium text-gray-700 mb-2 text-start"
										>
											{{ __("Coupon Type") }}
											<span class="text-red-500">*</span>
										</label>
										<SelectInput
											v-model="form.coupon_type"
											:disabled="!isCreating"
											:options="couponTypeOptions"
											:placeholder="__('Select coupon type')"
										/>
									</div>

									<FormControl
										type="text"
										:label="__('Coupon Code')"
										v-model="form.coupon_code"
										:disabled="!isCreating"
										:placeholder="__('Auto-generated if empty')"
									>
										<template #suffix v-if="isCreating">
											<Button
												size="sm"
												variant="ghost"
												@click="generateCouponCode"
											>
												{{ __("Generate") }}
											</Button>
										</template>
									</FormControl>

									<!-- Customer field for Gift Cards -->
									<div
										v-if="form.coupon_type === 'Gift Card'"
										class="col-span-2"
									>
										<div v-if="isCreating">
											<label
												class="block text-xs font-medium text-gray-500 mb-1.5"
												>{{ __("Customer") }}
												<span class="text-red-500">*</span></label
											>
											<AutocompleteSelect
												v-model="form.customer"
												:options="customerOptions"
												:loading="customerLoading"
												:placeholder="
													__('Search customer by name or mobile...')
												"
												@search="handleCustomerSearch"
												required
											/>
										</div>
										<div v-else>
											<label
												class="block text-sm font-medium text-gray-700 mb-2 text-start"
												>{{ __("Customer") }}</label
											>
											<div class="px-3 py-2 bg-gray-50 rounded-lg">
												<p class="text-sm font-medium text-gray-900">
													{{
														couponDetails.customer_name ||
														couponDetails.customer
													}}
												</p>
												<p class="text-xs text-gray-500">
													{{ couponDetails.customer }}
												</p>
											</div>
										</div>
									</div>

									<div v-if="campaigns.length > 0">
										<label
											class="block text-sm font-medium text-gray-700 mb-2 text-start"
										>
											{{ __("Campaign") }}
										</label>
										<SelectInput
											v-model="form.campaign"
											:disabled="!isCreating"
											:options="campaignOptions"
											:placeholder="__('Select campaign')"
										/>
									</div>

									<!-- Company field -->
									<div>
										<label
											class="block text-sm font-medium text-gray-700 mb-2 text-start"
											>{{ __("Company") }}</label
										>
										<div class="px-3 py-2 bg-gray-50 rounded-lg">
											<p class="text-sm text-gray-900">
												{{
													isCreating
														? props.company
														: couponDetails.company
												}}
											</p>
										</div>
									</div>

									<!-- Referral Code (view only when editing) -->
									<div v-if="!isCreating && couponDetails.referral_code">
										<label
											class="block text-sm font-medium text-gray-700 mb-2 text-start"
											>{{ __("Referral Code") }}</label
										>
										<div
											class="px-3 py-2 bg-blue-50 rounded-lg border border-blue-200"
										>
											<p class="text-sm font-medium text-blue-900">
												{{ couponDetails.referral_code }}
											</p>
										</div>
									</div>
								</div>
							</div>
						</Card>

						<!-- Discount Configuration Card -->
						<Card>
							<div class="p-5">
								<div class="flex items-center gap-2 mb-4">
									<FeatherIcon name="percent" class="w-4 h-4 text-purple-600" />
									<h4 class="text-sm font-semibold text-gray-900">
										{{ __("Discount Configuration") }}
									</h4>
								</div>
								<div class="grid grid-cols-2 gap-4">
									<div>
										<label
											class="block text-sm font-medium text-gray-700 mb-2 text-start"
										>
											{{ __("Discount Type") }}
											<span class="text-red-500">*</span>
										</label>
										<SelectInput
											v-model="form.discount_type"
											:options="discountTypeOptions"
											:placeholder="__('Select discount type')"
										/>
									</div>

									<div>
										<label
											class="block text-sm font-medium text-gray-700 mb-2 text-start"
										>
											{{ __("Apply Discount On") }}
											<span class="text-red-500">*</span>
										</label>
										<SelectInput
											v-model="form.apply_on"
											:options="applyOnOptions"
											:placeholder="__('Select option')"
										/>
									</div>

									<FormControl
										v-if="form.discount_type === 'Percentage'"
										type="number"
										:label="__('Discount Percentage (%)')"
										v-model="form.discount_percentage"
										:placeholder="__('e.g., 20')"
										:min="0"
										:max="100"
										required
									/>

									<FormControl
										v-if="form.discount_type === 'Amount'"
										type="number"
										:label="__('Discount Amount')"
										v-model="form.discount_amount"
										:placeholder="__('Amount in {0}', [currency])"
										:min="0"
										required
									/>

									<FormControl
										type="number"
										:label="__('Minimum Cart Amount')"
										v-model="form.min_amount"
										:placeholder="__('Optional minimum in {0}', [currency])"
										:min="0"
									/>

									<FormControl
										type="number"
										:label="__('Maximum Discount Amount')"
										v-model="form.max_amount"
										:placeholder="__('Optional cap in {0}', [currency])"
										:min="0"
									/>

									<!-- What the coupon does on a line that already has a discount -->
									<div v-if="scopeSupported" class="sm:col-span-2">
										<FormControl
											type="select"
											:label="__('When a Line Already Has a Discount')"
											v-model="form.promotion_conflict"
											:options="promotionConflictOptions"
										/>
										<p class="mt-1 text-xs text-gray-600">
											{{ promotionConflictHint(form.promotion_conflict) }}
										</p>
									</div>
								</div>
								<div
									v-if="!isCreating && couponDetails.discount_type"
									class="mt-4 p-3 bg-purple-50 rounded-lg"
								>
									<p class="text-sm text-gray-700">
										<strong>{{ __("Current Discount:") }}</strong>
										<span v-if="couponDetails.discount_type === 'Percentage'">
											{{
												__("{0}% off {1}", [
													Number(
														couponDetails.discount_percentage
													).toFixed(2),
													__(couponDetails.apply_on), //// Neoffice — the base in the till's language (maintenance#4038)
												])
											}}
										</span>
										<span v-else>
											{{
												__("{0} off {1}", [
													formatCurrency(couponDetails.discount_amount),
													__(couponDetails.apply_on), //// Neoffice — the base in the till's language (maintenance#4038)
												])
											}}
										</span>
										<span v-if="couponDetails.min_amount" class="ms-2">
											{{
												__("(Min: {0})", [
													formatCurrency(couponDetails.min_amount),
												])
											}}
										</span>
										<span v-if="couponDetails.max_amount" class="ms-2">
											{{
												__("(Max Discount: {0})", [
													formatCurrency(couponDetails.max_amount),
												])
											}}
										</span>
									</p>
								</div>
							</div>
						</Card>

						<!-- Scope Card -->
						<Card v-if="scopeSupported">
							<div class="p-5">
								<div class="flex items-center gap-2 mb-4">
									<FeatherIcon name="filter" class="w-4 h-4 text-blue-600" />
									<h4 class="text-sm font-semibold text-gray-900">
										{{ __("Applies To") }}
									</h4>
								</div>
								<div class="grid grid-cols-2 gap-4">
									<div>
										<label
											class="block text-sm font-medium text-gray-700 mb-2 text-start"
										>
											{{ __("Apply Scope") }}
										</label>
										<SelectInput
											v-model="form.apply_scope"
											:options="applyScopeOptions"
										/>
									</div>
									<div v-if="activeScope">
										<label
											class="block text-sm font-medium text-gray-700 mb-2 text-start"
										>
											{{ activeScope.addLabel() }}
										</label>
										<SelectInput
											v-model="scopeSelection"
											:options="scopeOptions"
											:placeholder="activeScope.addLabel()"
											:searchable="true"
											:searchPlaceholder="__('Search...')"
											:noResultsText="__('No results found')"
											:maxDisplayed="30"
											@change="addScopeRow"
										/>
									</div>
								</div>

								<div
									v-if="activeScope"
									class="mt-4 border border-gray-200 rounded-lg overflow-hidden"
								>
									<table class="w-full text-sm">
										<thead class="bg-gray-50 text-gray-600">
											<tr>
												<th class="px-3 py-2 w-12 text-start font-medium">
													{{ __("No.") }}
												</th>
												<th class="px-3 py-2 text-start font-medium">
													{{ activeScope.columnLabel() }}
												</th>
												<th
													v-if="form.apply_scope === 'Item Code'"
													class="px-3 py-2 text-start font-medium"
												>
													{{ __("Item Name") }}
												</th>
												<th class="px-3 py-2 w-12"></th>
											</tr>
										</thead>
										<tbody>
											<tr
												v-for="(row, index) in scopeRows"
												:key="row[activeScope.column]"
												class="border-t border-gray-100"
											>
												<td class="px-3 py-2 text-gray-500">
													{{ index + 1 }}
												</td>
												<td class="px-3 py-2 text-gray-900">
													{{ row[activeScope.column] }}
												</td>
												<td
													v-if="form.apply_scope === 'Item Code'"
													class="px-3 py-2 text-gray-600"
												>
													{{ row.item_name }}
												</td>
												<td class="px-3 py-2 text-end">
													<button
														type="button"
														class="text-red-600 hover:text-red-800"
														:aria-label="__('Remove')"
														@click="removeScopeRow(index)"
													>
														<FeatherIcon name="x" class="w-4 h-4" />
													</button>
												</td>
											</tr>
											<tr v-if="!scopeRows.length">
												<td
													colspan="4"
													class="px-3 py-4 text-center text-gray-500"
												>
													{{ __("No rows added yet") }}
												</td>
											</tr>
										</tbody>
									</table>
								</div>
							</div>
						</Card>

						<!-- Validity & Usage Card -->
						<Card>
							<div class="p-5">
								<div class="flex items-center gap-2 mb-4">
									<FeatherIcon name="calendar" class="w-4 h-4 text-green-600" />
									<h4 class="text-sm font-semibold text-gray-900">
										{{ __("Validity & Usage") }}
									</h4>
								</div>
								<div class="grid grid-cols-3 gap-4">
									<FormControl
										type="date"
										:label="__('Valid From')"
										v-model="form.valid_from"
									/>
									<FormControl
										type="date"
										:label="__('Valid Until')"
										v-model="form.valid_upto"
									/>
									<FormControl
										v-if="form.coupon_type === 'Promotional'"
										type="number"
										:label="__('Maximum Use')"
										v-model="form.maximum_use"
										:placeholder="__('Unlimited')"
									/>
									<div v-if="!isCreating">
										<label
											class="block text-sm font-medium text-gray-700 mb-2 text-start"
											>{{ __("Times Used") }}</label
										>
										<div class="px-3 py-2 bg-gray-50 rounded-lg">
											<p class="text-lg font-bold text-gray-900">
												{{ couponDetails.used || 0 }}
											</p>
										</div>
									</div>
								</div>
								<div class="mt-4">
									<label class="flex items-center gap-2">
										<input
											type="checkbox"
											v-model="form.one_use"
											class="rounded border-gray-300"
										/>
										<span class="text-sm text-gray-700">{{
											__("Only One Use Per Customer")
										}}</span>
									</label>
								</div>
							</div>
						</Card>

						<!-- Coupon Status & Info (View Only) -->
						<Card v-if="!isCreating">
							<div class="p-5">
								<div class="flex items-center gap-2 mb-4">
									<FeatherIcon name="activity" class="w-4 h-4 text-orange-600" />
									<h4 class="text-sm font-semibold text-gray-900">
										{{ __("Coupon Status & Info") }}
									</h4>
								</div>
								<div class="grid grid-cols-3 gap-4">
									<div>
										<label
											class="block text-xs font-medium text-gray-500 mb-1 text-start"
											>{{ __("Current Status") }}</label
										>
										<Badge
											:theme="getStatusTheme(selectedCoupon.status)"
											variant="subtle"
											size="md"
										>
											{{ selectedCoupon.status }}
										</Badge>
									</div>
									<div>
										<label
											class="block text-xs font-medium text-gray-500 mb-1 text-start"
											>{{ __("Created On") }}</label
										>
										<p class="text-sm text-gray-900">
											{{ formatDate(couponDetails.creation) }}
										</p>
									</div>
									<div>
										<label
											class="block text-xs font-medium text-gray-500 mb-1 text-start"
											>{{ __("Last Modified") }}</label
										>
										<p class="text-sm text-gray-900">
											{{ formatDate(couponDetails.modified) }}
										</p>
									</div>
									<div v-if="couponDetails.email_id">
										<label
											class="block text-xs font-medium text-gray-500 mb-1 text-start"
											>{{ __("Email") }}</label
										>
										<p class="text-sm text-gray-900">
											{{ couponDetails.email_id }}
										</p>
									</div>
									<div v-if="couponDetails.mobile_no">
										<label
											class="block text-xs font-medium text-gray-500 mb-1 text-start"
											>{{ __("Mobile") }}</label
										>
										<p class="text-sm text-gray-900">
											{{ couponDetails.mobile_no }}
										</p>
									</div>
								</div>
							</div>
						</Card>
					</div>
				</div>
			</div>
		</div>
	</div>

	<!-- Delete Confirmation Dialog -->
	<Transition name="fade">
		<div
			v-if="showDeleteConfirm"
			class="absolute inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[400]"
			@click.self="showDeleteConfirm = false"
		>
			<div class="bg-white rounded-lg shadow-2xl max-w-md w-full mx-4 p-6">
				<div class="flex items-start gap-4">
					<div class="flex-shrink-0">
						<div
							class="w-12 h-12 rounded-full bg-red-100 flex items-center justify-center"
						>
							<FeatherIcon name="alert-triangle" class="w-6 h-6 text-red-600" />
						</div>
					</div>
					<div class="flex-1">
						<h3 class="text-lg font-semibold text-gray-900 mb-2">
							{{ __("Delete Coupon") }}
						</h3>
						<TranslatedHTML
							:tag="'p'"
							class="text-sm text-gray-600 mb-1"
							:inner="
								__(
									'Are you sure you want to delete &lt;strong&gt;&quot;{0}&quot;&lt;strong&gt;?',
									[selectedCoupon?.coupon_code]
								)
							"
						/>
						<p class="text-sm text-gray-500">
							{{ __("This action cannot be undone.") }}
						</p>
					</div>
				</div>
				<div class="flex justify-end gap-3 mt-6">
					<Button @click="showDeleteConfirm = false" variant="ghost">
						{{ __("Cancel") }}
					</Button>
					<Button
						@click="confirmDelete"
						variant="solid"
						theme="red"
						class="pos-btn pos-btn-danger"
						:loading="loading"
					>
						<template #prefix>
							<FeatherIcon name="trash-2" class="w-4 h-4" />
						</template>
						{{ __("Delete Coupon") }}
					</Button>
				</div>
			</div>
		</div>
	</Transition>
</template>

<script setup>
import { isPromotionsAppInstalled, promoApi } from "@/utils/promoApi";
import AutocompleteSelect from "@/components/common/AutocompleteSelect.vue";
import SelectInput from "@/components/common/SelectInput.vue";
import { useToast } from "@/composables/useToast";
import { useCustomerSearchStore } from "@/stores/customerSearch";
import { useItemSearchStore } from "@/stores/itemSearch";
import { usePOSSettingsStore } from "@/stores/posSettings";
//// Neoffice — formatCurrency (aliased): coupon amounts in the site's number format, see formatCurrency below.
import { DEFAULT_CURRENCY, DEFAULT_LOCALE, formatCurrency as formatCurrencyUtil } from "@/utils/currency";
//// Neoffice — from here on the divergence is the Biome formatter pass (double quotes,
//// trailing commas, parenthesised arrow params, wrapped calls), EXCEPT the gift-card
//// filter marked further down. No behaviour change here (458d81a9, 2026-03-20
//// "remove BrainWise branding, add restaurant mode, and code formatting").
import { Badge, Button, Card, FormControl, LoadingIndicator, createResource } from "frappe-ui";
import { FeatherIcon } from "frappe-ui";
import { storeToRefs } from "pinia";
import { computed, onMounted, ref, watch } from "vue";
import TranslatedHTML from "../common/TranslatedHTML.vue";

const { showSuccess, showError, showWarning } = useToast();
const customerStore = useCustomerSearchStore();
//// Neoffice — same Biome pass, formatting only (458d81a9).
const { filteredCustomers, loading: customerLoading } = storeToRefs(customerStore);
const posSettingsStore = usePOSSettingsStore();
const itemSearchStore = useItemSearchStore();

const SCOPE_ALL = "All Eligible Items";
// Scope tables live in posnext_promotions; plain pos_next coupons always apply to the whole cart.
const scopeSupported = isPromotionsAppInstalled();

// The coupon engine (posnext_promotions) reads this per coupon; POS Settings holds the default for new ones
const PROMOTION_CONFLICT_SKIP = "Skip the line";
const promotionConflictOptions = [
	{ label: __("Skip the line"), value: PROMOTION_CONFLICT_SKIP },
	{ label: __("Add on top"), value: "Add on top" },
	{ label: __("Better of the two"), value: "Better of the two" },
];
const PROMOTION_CONFLICT_HINTS = {
	"Skip the line": () => __("The coupon leaves lines that already have a discount alone."),
	"Add on top": () => __("The coupon also applies to what is left after the existing discount."),
	"Better of the two": () => __("Each line gets whichever saves the customer more."),
};

function promotionConflictHint(mode) {
	return (PROMOTION_CONFLICT_HINTS[mode] || PROMOTION_CONFLICT_HINTS[PROMOTION_CONFLICT_SKIP])();
}

function defaultPromotionConflict() {
	return posSettingsStore.settings?.default_coupon_promotion_conflict || PROMOTION_CONFLICT_SKIP;
}

const SCOPE_CONFIG = {
	"Item Code": {
		field: "applicable_items",
		column: "item_code",
		label: () => __("Specific Items"),
		columnLabel: () => __("Item Code"),
		addLabel: () => __("Add Item"),
	},
	"Item Group": {
		field: "applicable_item_groups",
		column: "item_group",
		label: () => __("Item Groups"),
		columnLabel: () => __("Item Group"),
		addLabel: () => __("Add Item Group"),
	},
	Brand: {
		field: "applicable_brands",
		column: "brand",
		label: () => __("Brands"),
		columnLabel: () => __("Brand"),
		addLabel: () => __("Add Brand"),
	},
};

const props = defineProps({
	company: String,
	currency: {
		type: String,
		default: DEFAULT_CURRENCY,
	},
	permissions: {
		type: Object,
		default: () => ({
			create: true,
			write: true,
			delete: true,
		}),
	},
});

const emit = defineEmits(["coupon-saved", "refresh-requested"]);

const loading = ref(false);
const coupons = ref([]);
const selectedCoupon = ref(null);
const couponDetails = ref({});
const isCreating = ref(false);
const showDeleteConfirm = ref(false);

// Filters
const searchQuery = ref("");
const filterStatus = ref("all");
const filterType = ref("all");

// Data for dropdowns
const campaigns = ref([]);
const itemGroups = ref([]);
const brands = ref([]);
const scopeSelection = ref("");

// Form
const form = ref({
	coupon_name: "",
	coupon_type: "Promotional",
	coupon_code: "",
	discount_type: "Percentage",
	discount_percentage: null,
	discount_amount: null,
	min_amount: null,
	max_amount: null,
	apply_on: "Grand Total",
	customer: "",
	campaign: "",
	valid_from: "",
	valid_upto: "",
	maximum_use: null,
	one_use: 0,
	company: props.company,
	promotion_conflict: defaultPromotionConflict(),
	...emptyScope(),
});

// Computed
const filteredCoupons = computed(() => {
	let filtered = coupons.value;

	// Filter by search query
	if (searchQuery.value) {
		const term = searchQuery.value.toLowerCase();
		//// Neoffice — same Biome pass, formatting only (458d81a9).
		filtered = filtered.filter(
			(c) =>
				c.coupon_code?.toLowerCase().includes(term) ||
				c.coupon_name?.toLowerCase().includes(term) ||
				c.customer_name?.toLowerCase().includes(term)
		);
	}

	// Filter by status
	if (filterStatus.value !== "all") {
		filtered = filtered.filter((c) => {
			const status = (c.status || "").toLowerCase().replace(" ", "_");
			return status === filterStatus.value;
		});
	}

	// Filter by type
	// Note: Neopos gift cards have coupon_type='Promotional' but pos_next_gift_card=1
	if (filterType.value !== "all") {
		//// Neoffice — upstream filtered on coupon_type only. Our gift cards live on ERPNext's
		//// native Coupon Code (upstream's POS Coupon doctype is migrated away by
		//// pos_next/patches/v2_0_0/migrate_pos_coupons_to_erpnext.py) and carry coupon_type
		//// 'Promotional' + the custom flag pos_next_gift_card=1. So the 'Gift Card' tab has to
		//// accept the flag and the 'Promotional' tab has to exclude it, otherwise every card
		//// we issue shows up in the wrong tab (ab6e77e6, 2026-01-15 "include POS Next gift
		//// cards in gift card filter"; wording refreshed by 771950bd "rename POS Next to Neopos").
		filtered = filtered.filter((c) => {
			if (filterType.value === "Gift Card") {
				// Include both ERPNext gift cards (coupon_type) and Neopos gift cards (pos_next_gift_card)
				return c.coupon_type === "Gift Card" || c.pos_next_gift_card === 1;
			}
			if (filterType.value === "Promotional") {
				// Only show promotional coupons that are NOT gift cards
				return c.coupon_type === "Promotional" && !c.pos_next_gift_card;
			}
			return c.coupon_type === filterType.value;
		});
	}

	return filtered;
});

const statusFilterOptions = computed(() => [
	{ label: __("All Status"), value: "all" },
	{ label: __("Active Only"), value: "active" },
	{ label: __("Expired"), value: "expired" },
	{ label: __("Not Started"), value: "not_started" },
	{ label: __("Exhausted"), value: "exhausted" },
	{ label: __("Disabled"), value: "disabled" },
]);

const typeFilterOptions = computed(() => [
	{ label: __("All Types"), value: "all" },
	{ label: __("Promotional"), value: "Promotional" },
	{ label: __("Gift Card"), value: "Gift Card" },
]);

const couponTypeOptions = computed(() => [
	{ label: __("Promotional"), value: "Promotional" },
	{ label: __("Gift Card"), value: "Gift Card" },
]);

const discountTypeOptions = computed(() => [
	{ label: __("Percentage"), value: "Percentage" },
	{ label: __("Amount"), value: "Amount" },
]);

const applyOnOptions = computed(() => [
	{ label: __("Grand Total"), value: "Grand Total" },
	{ label: __("Net Total"), value: "Net Total" },
]);

const applyScopeOptions = computed(() => [
	{ label: __("Entire Cart"), value: SCOPE_ALL },
	...Object.entries(SCOPE_CONFIG).map(([value, config]) => ({ label: config.label(), value })),
]);

const activeScope = computed(() => SCOPE_CONFIG[form.value.apply_scope] || null);

const scopeRows = computed(() => (activeScope.value ? form.value[activeScope.value.field] : []));

const scopeOptions = computed(() => {
	if (!activeScope.value) return [];
	const taken = new Set(scopeRows.value.map((row) => row[activeScope.value.column]));
	let options = [];
	if (form.value.apply_scope === "Item Code") {
		options = (itemSearchStore.allItems || []).map((item) => ({
			label: item.item_name,
			value: item.item_code,
			subtitle: item.item_code,
		}));
	} else if (form.value.apply_scope === "Item Group") {
		options = itemGroups.value.map((group) => ({ label: group.name, value: group.name }));
	} else {
		options = brands.value.map((brand) => ({ label: brand.name, value: brand.name }));
	}
	return options.filter((option) => !taken.has(option.value));
});

const campaignOptions = computed(() => {
	return [
		{ label: __("-- No Campaign --"), value: "" },
		//// Neoffice — same Biome pass, formatting only (458d81a9).
		...campaigns.value.map((c) => ({ label: c.name, value: c.name })),
	];
});

const customerOptions = computed(() => {
	return filteredCustomers.value.map((c) => ({
		label: c.customer_name,
		value: c.name,
		subtitle: c.mobile_no || c.email_id,
	}));
});

// Resources
const couponsResource = createResource({
	url: promoApi.getCoupons(),
	makeParams() {
		return {
			company: props.company,
			include_disabled: true,
		};
	},
	auto: false,
	onSuccess(data) {
		coupons.value = data || [];
		loading.value = false;
	},
	onError(error) {
		loading.value = false;
		//// Neoffice — same Biome pass, formatting only (458d81a9).
		handleError(error, __("Failed to load coupons"));
	},
});

const couponDetailsResource = createResource({
	url: promoApi.getCouponDetails(),
	makeParams() {
		return { coupon_name: selectedCoupon.value?.name };
	},
	auto: false,
	onSuccess(data) {
		couponDetails.value = data || {};
		populateFormFromCoupon(data);
		loading.value = false;
	},
	onError(error) {
		loading.value = false;
		//// Neoffice — same Biome pass, formatting only (458d81a9).
		handleError(error, __("Failed to load coupon details"));
	},
});

//// Neoffice — the campaigns come from the till's own call, after the module's rule (neoffice-maintenance#3186). The screen read the doctype itself, filtered on a `disabled` field
//// that Campaign does not have: 417 for everybody, and an exception nobody caught. A failed read says why and leaves the field empty (a coupon needs no campaign).
const campaignsResource = createResource({
	url: promoApi.getCampaigns(),
	auto: false,
	onSuccess(data) {
		campaigns.value = data || [];
	},
	//// Neoffice — a failed read says why and leaves the field empty instead of an exception nobody catches (neoffice-maintenance#3186)
	onError(error) {
		campaigns.value = [];
		handleError(error, __("Failed to load campaigns"));
	},
});

const itemGroupsResource = createResource({
	url: promoApi.getItemGroups(),
	makeParams() {
		return { company: props.company };
	},
	auto: false,
	onSuccess(data) {
		itemGroups.value = data || [];
	},
	onError(error) {
		handleError(error, __("Failed to load item groups"));
	},
});

const brandsResource = createResource({
	url: promoApi.getBrands(),
	auto: false,
	onSuccess(data) {
		brands.value = data || [];
	},
	onError(error) {
		handleError(error, __("Failed to load brands"));
	},
});

const createCouponResource = createResource({
	url: promoApi.createCoupon(),
	makeParams() {
		return {
			data: JSON.stringify({
				...form.value,
				pos_profile: posSettingsStore.settings?.pos_profile,
				...scopePayload(),
			}),
		};
	},
	auto: false,
	onSuccess(data) {
		loading.value = false;
		const responseData = data?.message || data;
		showSuccess(responseData?.message || __("Coupon created successfully"));
		loadCoupons();
		handleCancel();
		emit("coupon-saved", responseData);
	},
	onError(error) {
		loading.value = false;
		handleError(error, __("Failed to create coupon"));
	},
});

const updateCouponResource = createResource({
	url: promoApi.updateCoupon(),
	makeParams() {
		return {
			coupon_name: selectedCoupon.value?.name,
			data: JSON.stringify({
				discount_type: form.value.discount_type,
				discount_percentage: form.value.discount_percentage,
				discount_amount: form.value.discount_amount,
				min_amount: form.value.min_amount,
				max_amount: form.value.max_amount,
				apply_on: form.value.apply_on,
				valid_from: form.value.valid_from,
				valid_upto: form.value.valid_upto,
				maximum_use: form.value.maximum_use,
				one_use: form.value.one_use,
				...(scopeSupported ? { promotion_conflict: form.value.promotion_conflict } : {}),
				...scopePayload(),
			}),
		};
	},
	auto: false,
	onSuccess(data) {
		loading.value = false;
		const responseData = data?.message || data;
		showSuccess(responseData?.message || __("Coupon updated successfully"));
		loadCoupons();
		// Reload details to show updated info
		couponDetailsResource.reload();
	},
	onError(error) {
		loading.value = false;
		handleError(error, __("Failed to update coupon"));
	},
});

const toggleCouponResource = createResource({
	url: promoApi.toggleCoupon(),
	makeParams() {
		return { coupon_name: selectedCoupon.value?.name };
	},
	auto: false,
	onSuccess(data) {
		loading.value = false;
		const responseData = data?.message || data;
		//// Neoffice — same Biome pass, formatting only (458d81a9).
		showSuccess(responseData?.message || __("Coupon status updated successfully"));
		loadCoupons();
		// Reload details to get updated disabled status
		if (selectedCoupon.value) {
			couponDetailsResource.reload();
		}
	},
	onError(error) {
		loading.value = false;
		handleError(error, __("Failed to toggle coupon status"));
	},
});

const deleteCouponResource = createResource({
	url: promoApi.deleteCoupon(),
	makeParams() {
		return { coupon_name: selectedCoupon.value?.name };
	},
	auto: false,
	onSuccess(data) {
		loading.value = false;
		showDeleteConfirm.value = false;
		const responseData = data?.message || data;
		showSuccess(responseData?.message || __("Coupon deleted successfully"));
		loadCoupons();
		handleCancel();
	},
	onError(error) {
		loading.value = false;
		showDeleteConfirm.value = false;
		handleError(error, __("Failed to delete coupon"));
	},
});

// Watchers
//// Neoffice — same Biome pass, formatting only (458d81a9).
watch(
	() => selectedCoupon.value,
	(val) => {
		if (val && !isCreating.value) {
			loading.value = true;
			couponDetailsResource.reload();
		}
	}
);

watch(
	() => form.value.apply_scope,
	(scope) => {
		scopeSelection.value = "";
		if (scope === "Item Group" && !itemGroups.value.length) itemGroupsResource.reload();
		if (scope === "Brand" && !brands.value.length) brandsResource.reload();
	}
);

onMounted(() => {
	loadCoupons();
	loadCampaigns();
	if (posSettingsStore.settings.pos_profile) {
		customerStore.loadAllCustomers(posSettingsStore.settings.pos_profile);
	}
});

// Methods
function handleCustomerSearch(query) {
	customerStore.setSearchTerm(query, posSettingsStore.settings.pos_profile);
}

function loadCoupons() {
	loading.value = true;
	couponsResource.reload();
}

function loadCampaigns() {
	campaignsResource.reload();
}

function handleCreateNew() {
	resetForm();
	isCreating.value = true;
	selectedCoupon.value = null;
}

function handleSelectCoupon(coupon) {
	if (isCreating.value) return;
	selectedCoupon.value = coupon;
}

function handleCancel() {
	isCreating.value = false;
	selectedCoupon.value = null;
	resetForm();
}

function handleSubmit() {
	// Validate
	if (!form.value.coupon_name) {
		showWarning(__("Please enter a coupon name"));
		return;
	}
	if (!form.value.discount_type) {
		showWarning(__("Please select a discount type"));
		return;
	}
	if (form.value.discount_type === "Percentage") {
		//// Neoffice — same Biome pass, formatting only (458d81a9).
		if (
			!form.value.discount_percentage ||
			form.value.discount_percentage <= 0 ||
			form.value.discount_percentage > 100
		) {
			showWarning(__("Please enter a valid discount percentage (1-100)"));
			return;
		}
	} else if (form.value.discount_type === "Amount") {
		if (!form.value.discount_amount || form.value.discount_amount <= 0) {
			showWarning(__("Please enter a valid discount amount"));
			return;
		}
	}
	if (form.value.coupon_type === "Gift Card" && !form.value.customer) {
		showWarning(__("Please select a customer for gift card"));
		return;
	}
	if (scopeSupported && activeScope.value && !scopeRows.value.length) {
		showWarning(__("Add at least one row to {0}", [activeScope.value.label()]));
		return;
	}

	loading.value = true;

	if (isCreating.value) {
		createCouponResource.reload();
	} else {
		updateCouponResource.reload();
	}
}

function handleToggle() {
	loading.value = true;
	toggleCouponResource.reload();
}

function handleDelete() {
	if (selectedCoupon.value.used > 0) {
		//// Neoffice — same Biome pass, formatting only (458d81a9).
		showWarning(
			__("Cannot delete coupon as it has been used {0} times", [selectedCoupon.value.used])
		);
		return;
	}
	showDeleteConfirm.value = true;
}

function confirmDelete() {
	loading.value = true;
	deleteCouponResource.reload();
}

function generateCouponCode() {
	const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
	let code = "";
	for (let i = 0; i < 8; i++) {
		code += chars.charAt(Math.floor(Math.random() * chars.length));
	}
	form.value.coupon_code = code;
}

function emptyScope() {
	return {
		apply_scope: SCOPE_ALL,
		applicable_items: [],
		applicable_item_groups: [],
		applicable_brands: [],
	};
}

function scopeFromCoupon(coupon) {
	const scope = emptyScope();
	scope.apply_scope = SCOPE_CONFIG[coupon.apply_scope] ? coupon.apply_scope : SCOPE_ALL;
	for (const config of Object.values(SCOPE_CONFIG)) {
		scope[config.field] = (coupon[config.field] || []).map((row) => ({
			[config.column]: row[config.column],
			...(config.column === "item_code" ? { item_name: row.item_name } : {}),
		}));
	}
	return scope;
}

// Only the active scope's table is sent; the others are cleared so stale rows don't persist.
function scopePayload() {
	if (!scopeSupported) return {};
	const payload = { apply_scope: form.value.apply_scope || SCOPE_ALL };
	for (const [scope, config] of Object.entries(SCOPE_CONFIG)) {
		payload[config.field] =
			scope === payload.apply_scope
				? form.value[config.field].map((row) => row[config.column])
				: [];
	}
	return payload;
}

function addScopeRow(value) {
	const config = activeScope.value;
	if (!config || !value) return;
	const rows = form.value[config.field];
	if (!rows.some((row) => row[config.column] === value)) {
		const row = { [config.column]: value };
		if (config.column === "item_code") {
			const item = (itemSearchStore.allItems || []).find((i) => i.item_code === value);
			row.item_name = item?.item_name || value;
		}
		rows.push(row);
	}
	scopeSelection.value = "";
}

function removeScopeRow(index) {
	const config = activeScope.value;
	if (!config) return;
	form.value[config.field].splice(index, 1);
}

function resetForm() {
	form.value = {
		coupon_name: "",
		coupon_type: "Promotional",
		coupon_code: "",
		discount_type: "Percentage",
		discount_percentage: null,
		discount_amount: null,
		min_amount: null,
		max_amount: null,
		apply_on: "Grand Total",
		customer: "",
		campaign: "",
		valid_from: "",
		valid_upto: "",
		maximum_use: null,
		one_use: 0,
		company: props.company,
		promotion_conflict: defaultPromotionConflict(),
		...emptyScope(),
	};
}

function populateFormFromCoupon(coupon) {
	form.value = {
		coupon_name: coupon.coupon_name || "",
		//// Neoffice — same Biome pass, formatting only (458d81a9).
		coupon_type: coupon.coupon_type || __("Promotional"),
		coupon_code: coupon.coupon_code || "",
		//// Neoffice — same Biome pass, formatting only (458d81a9).
		discount_type: coupon.discount_type || __("Percentage"),
		discount_percentage: coupon.discount_percentage || null,
		discount_amount: coupon.discount_amount || null,
		min_amount: coupon.min_amount || null,
		max_amount: coupon.max_amount || null,
		//// Neoffice — same Biome pass, formatting only (458d81a9).
		apply_on: coupon.apply_on || __("Grand Total"),
		customer: coupon.customer || "",
		campaign: coupon.campaign || "",
		valid_from: coupon.valid_from || "",
		valid_upto: coupon.valid_upto || "",
		maximum_use: coupon.maximum_use || null,
		one_use: coupon.one_use || 0,
		company: coupon.company || props.company,
		promotion_conflict: coupon.promotion_conflict || PROMOTION_CONFLICT_SKIP,
		...scopeFromCoupon(coupon),
	};
}

function formatDate(dateStr) {
	if (!dateStr) return "";
	const date = new Date(dateStr);
	return date.toLocaleDateString(DEFAULT_LOCALE, {
		month: "short",
		day: "numeric",
		year: "numeric",
	});
}

function formatCurrency(amount) {
	//// Neoffice — the site's number format (System Settings, CHF 1'234.50 on a Swiss site) as everywhere on the till, see utils/currency.js (product owner, 2026-10-28), not the user's language (upstream: Intl with DEFAULT_LOCALE).
	return formatCurrencyUtil(Number(amount) || 0, props.currency);
}

function getStatusTheme(status) {
	switch (status) {
		case "Active":
			return "green";
		case "Expired":
			return "red";
		case "Not Started":
			return "orange";
		case "Exhausted":
			return "gray";
		case "Disabled":
			return "red";
		default:
			return "gray";
	}
}

function parseErrorMessage(error) {
	try {
		//// Neoffice — the till's fetcher puts the server's words in `messages` (the last one says what failed and why):
		//// without them a refused coupon showed a URL and « ValidationError » (maintenance#4040).
		if (error.messages?.length) return String(error.messages.at(-1)).replace(/<[^>]*>/g, "");
		if (error._server_messages) {
			const messages = JSON.parse(error._server_messages);
			if (Array.isArray(messages) && messages.length > 0) {
				//// Neoffice — same Biome pass, formatting only (458d81a9).
				const firstMessage =
					typeof messages[0] === "string" ? JSON.parse(messages[0]) : messages[0];
				return firstMessage.message || error.message || __("An error occurred");
			}
		}
		return error.message || __("An error occurred");
	} catch (e) {
		return error.message || __("An error occurred");
	}
}

function handleError(error, defaultMessage = __("An error occurred")) {
	const errorMessage = parseErrorMessage(error);
	showError(errorMessage || defaultMessage);
}

// Expose methods for parent component
defineExpose({
	loadCoupons,
});
</script>

<style scoped>
.fade-enter-active,
.fade-leave-active {
	transition: opacity 0.3s ease;
}

.fade-enter-from,
.fade-leave-to {
	opacity: 0;
}
</style>

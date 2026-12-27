<template>
	<!-- Full Page Overlay -->
	<Transition name="fade">
		<div
			v-if="show"
			class="fixed inset-0 bg-black bg-opacity-50 z-[300]"
			@click.self="handleClose"
		>
			<!-- Main Container -->
			<!-- //// Neoffice — opened on one article, the page is the drawer of the sheet of a dish: same place, same width (design system §6.18, asked on 23.12.2026: two windows laid out differently, « on croit qu'on est ailleurs ») -->
			<div
				class="fixed inset-0 flex"
				:class="single ? 'justify-end' : 'items-center justify-center sm:p-4'"
				@click.self="leave"
			>
				<!-- //// Neoffice — opened on one article, the page is a drawer at the right, as every window of the design system wider than a question (asked on 23.12.2026) -->
				<div
					class="h-full bg-white shadow-2xl overflow-hidden flex flex-col"
					:class="single ? '' : 'w-full sm:max-w-[95vw] sm:max-h-[95vh] sm:rounded-lg'"
					:style="single ? { width: 'min(100vw, clamp(860px, 67vw, 960px))', borderRadius: '20px 0 0 20px' } : null"
					:role="single ? 'dialog' : undefined"
					:aria-modal="single ? 'true' : undefined"
					:aria-label="single ? title : undefined"
				>
					<!-- //// Neoffice — the head of that drawer: what one works on, its name, the way out -->
					<div v-if="single" data-test="drawer-head" class="flex flex-shrink-0 items-start justify-between gap-3 border-b border-gray-200 px-5 pb-3 pt-4">
						<div class="min-w-0">
							<p class="text-xs uppercase tracking-widest text-gray-500">{{ __("Item") }}</p>
							<h3 class="truncate text-2xl text-gray-900" style="font-family: Forum, Georgia, serif; font-weight: 400">{{ title }}</h3>
						</div>
						<button type="button" class="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100" :aria-label="__('Close')" @click="leave">
							<FeatherIcon name="x" class="h-5 w-5" />
						</button>
					</div>
					<!-- Header -->
					<!-- //// Neoffice — the drawer has a head of its own, above -->
					<div
						v-else
						class="flex items-center justify-between gap-3 border-b px-4 py-3 sm:px-6 sm:py-4"
					>
						<div class="flex items-center gap-3">
							<FeatherIcon name="box" class="w-5 h-5 text-gray-700" />
							<div>
								<h2 class="text-lg mb-1 font-semibold text-gray-900">
									{{ __("Product Management") }}
								</h2>
								<p class="text-sm text-gray-600">
									{{ __("Manage products for POS") }}
								</p>
							</div>
						</div>
						<div class="flex items-center gap-2">
							<Button variant="ghost" @click="handleClose" icon="x">
								<template #icon>
									<FeatherIcon name="x" class="w-4 h-4" />
								</template>
							</Button>
						</div>
					</div>

					<!-- Content: Split Layout -->
					<div class="flex-1 flex overflow-hidden">
						<!-- LEFT SIDE: Product List & Navigation -->
						<!--
							Below md the list and the form show one at a time (master-detail);
							320px of list plus a form does not fit on a phone.
						-->
						<!-- //// Neoffice — no list when the page was opened on one article by another screen (asked on 23.12.2026) -->
						<div
							v-if="!single"
							data-test="product-list"
							:class="[
								'w-full md:w-80 flex-shrink-0 border-e bg-gray-50 flex-col',
								isFormOpen ? 'hidden md:flex' : 'flex',
							]"
						>
							<!-- Search & Filter -->
							<div class="p-4 bg-white border-b flex flex-col gap-3">
								<FormControl
									type="text"
									v-model="searchQuery"
									:placeholder="__('Search products...')"
									@keydown.enter="refreshProducts"
								>
									<template #prefix>
										<FeatherIcon name="search" class="w-4 h-4 text-gray-500" />
									</template>
								</FormControl>

								<SelectInput
									v-model="filterGroup"
									:options="itemGroupOptions"
									:placeholder="__('All Groups')"
									:searchable="true"
									:search-placeholder="__('Search item groups...')"
								/>
							</div>

							<!-- Create New Button -->
							<div class="p-4 bg-white border-b flex flex-col gap-2">
								<Button @click="handleCreateNew" variant="solid" class="w-full">
									<template #prefix>
										<FeatherIcon name="plus-circle" class="w-4 h-4" />
									</template>
									{{ __("Add Product") }}
								</Button>
								<Button
									@click="refreshProducts"
									variant="outline"
									class="w-full"
									:loading="loading"
								>
									<template #prefix>
										<FeatherIcon name="refresh-cw" class="w-4 h-4" />
									</template>
									{{ __("Refresh") }}
								</Button>
							</div>

							<!-- Products List -->
							<div class="flex-1 overflow-y-auto">
								<div
									v-if="loading && products.length === 0"
									class="flex items-center justify-center py-12"
								>
									<div class="text-center">
										<LoadingIndicator class="w-6 h-6 mx-auto mb-2" />
										<p class="text-sm text-gray-600">{{ __("Loading...") }}</p>
									</div>
								</div>

								<div
									v-else-if="products.length === 0"
									class="text-center py-12 px-4"
								>
									<div class="text-gray-400 mb-3">
										<FeatherIcon name="inbox" class="w-12 h-12 mx-auto" />
									</div>
									<p class="text-sm font-medium text-gray-900">
										{{
											hasActiveProductFilters
												? __("No matching products found")
												: __("No products found")
										}}
									</p>
									<p
										v-if="hasActiveProductFilters"
										class="mt-1 text-xs text-gray-500"
									>
										{{ __("Adjust the search or item group filter.") }}
									</p>
								</div>

								<div v-else class="divide-y">
									<button
										v-for="product in products"
										:key="product.name"
										@click="selectProduct(product)"
										:class="[
											'w-full text-start p-4 hover:bg-white transition-colors relative flex items-center gap-3',
											selectedProduct?.name === product.name
												? 'bg-white border-s-4 border-blue-600'
												: 'border-s-4 border-transparent',
										]"
									>
										<div
											class="w-10 h-10 flex-shrink-0 bg-gray-100 rounded overflow-hidden"
										>
											<img
												v-if="product.image"
												:src="product.image"
												class="w-full h-full object-cover"
											/>
											<FeatherIcon
												v-else
												name="image"
												class="w-5 h-5 m-2.5 text-gray-400"
											/>
										</div>
										<div class="flex-1 min-w-0">
											<div class="flex items-center justify-between mb-1">
												<h3
													class="text-sm font-medium text-gray-900 truncate pe-2"
												>
													{{ product.item_name }}
												</h3>
												<Badge
													v-if="product.disabled"
													theme="gray"
													size="sm"
													>{{ __("Disabled") }}</Badge
												>
											</div>
											<div
												class="flex items-center gap-2 text-xs text-gray-500"
											>
												<span class="truncate">{{
													product.item_group
												}}</span>
												<span>•</span>
												<span>{{ formatCurrency(product.price) }}</span>
											</div>
										</div>
									</button>
								</div>

								<div v-if="products.length > 0" class="p-3 bg-white border-t">
									<Button
										v-if="hasMore"
										@click="loadMoreProducts"
										variant="outline"
										class="w-full"
										:loading="loadingMore"
									>
										{{ __("Load more") }}
									</Button>
									<p v-else class="text-xs text-center text-gray-500">
										{{ __("Showing all products") }}
									</p>
								</div>
							</div>
						</div>

						<!-- RIGHT SIDE: Details / Edit Form -->
						<div
							:class="[
								'flex-1 flex-col bg-white overflow-hidden relative',
								isFormOpen ? 'flex' : 'hidden md:flex',
							]"
						>
							<!-- //// Neoffice — opened on one article, the page waits for it: there is no list to choose in (asked on 23.12.2026) -->
							<div
								v-if="single && !selectedProduct && !isCreating"
								data-test="product-loading"
								class="absolute inset-0 flex items-center justify-center"
							>
								<LoadingIndicator class="h-8 w-8 text-gray-500" />
							</div>
							<!-- Empty State -->
							<!-- //// Neoffice — the empty state waits for the article to be read -->
							<div
								v-else-if="!selectedProduct && !isCreating"
								class="absolute inset-0 flex items-center justify-center bg-gray-50/50"
							>
								<div class="text-center">
									<div
										class="w-16 h-16 bg-blue-50 text-blue-500 rounded-full flex items-center justify-center mx-auto mb-4"
									>
										<FeatherIcon name="box" class="w-8 h-8" />
									</div>
									<h3 class="text-lg font-medium text-gray-900 mb-2">
										{{ __("Select a Product") }}
									</h3>
									<p class="text-sm text-gray-500 max-w-sm">
										{{
											__(
												"Choose a product from the list to view or edit its details, or create a new one."
											)
										}}
									</p>
								</div>
							</div>

							<!-- Form View -->
							<template v-else>
								<!-- Top Action Bar -->
								<!-- //// Neoffice — the drawer has its actions at its foot -->
								<div
									v-if="!single"
									class="flex flex-wrap items-center justify-between gap-3 border-b bg-white px-4 py-3 sm:px-6 sm:py-4 z-10"
								>
									<div class="flex min-w-0 items-center gap-2">
										<!-- The list is hidden behind the form below md, so
										     mobile needs an explicit way back to it. -->
										<button
											type="button"
											@click="returnToList"
											class="-ms-1 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-800 md:hidden"
											:aria-label="__('Back to products')"
										>
											<FeatherIcon
												name="arrow-left"
												class="h-5 w-5 rtl:rotate-180"
											/>
										</button>
										<h3
											class="truncate text-base font-semibold text-gray-900 sm:text-lg"
										>
											{{
												isCreating
													? __("New Product")
													: selectedProduct.item_name
											}}
										</h3>
									</div>
									<div class="flex items-center gap-2">
										<!-- //// Neoffice — the desk's item form opens in another window: not from the phone of a waiter (the product owner, 08.11.2026) -->
										<Button
											v-if="form.item_code && mayLeave"
											@click="viewOnDesk"
											variant="outline"
										>
											<template #prefix>
												<FeatherIcon
													name="external-link"
													class="w-4 h-4"
												/>
											</template>
											{{ __("View on Desk") }}
										</Button>
										<!-- //// Neoffice — leaving asks before it drops what was typed (asked on 23.12.2026) -->
										<Button
											@click="returnToList()"
											variant="subtle"
										>
											{{ __("Cancel") }}
										</Button>
										<Button
											@click="saveProduct"
											variant="solid"
											theme="blue"
											:loading="saveLoading"
										>
											{{ __("Save") }}
										</Button>
									</div>
								</div>

								<!-- Form Content -->
								<!-- //// Neoffice — the form holds on one screen (asked on 23.12.2026: « un prix qui prend la largeur de l'écran, on peut faire sur 2 colonnes […] qu'on n'ait pas à scroller »). -->
								<!-- //// Upstream gave each field the width of the window, one under the other, and a line to each explanation. The picture stands beside the name, short values go two by two, and an -->
								<!-- //// explanation is behind its bulb. The columns follow the width of the FORM (a container): the list of the products may stand beside it. The picture stays small (05.11.2026). -->
								<div class="product-form flex-1 overflow-y-auto">
									<div class="mx-auto w-full max-w-[1100px] space-y-5 p-4 sm:px-6 sm:py-5">
										<div class="product-form-head">
											<aside class="product-form-picture">
												<input
													type="file"
													:accept="imageAccept"
													@change="handleImageSelect"
													ref="fileInput"
													class="hidden"
												/>

												<!-- The image is the click target and the drop zone -->
												<!-- //// Neoffice — the picture is wide and not square, so the form holds on one screen (asked on 23.12.2026) -->
												<button
													type="button"
													@click="fileInput?.click()"
													@dragenter.prevent="isDraggingImage = true"
													@dragover.prevent="isDraggingImage = true"
													@dragleave.prevent="isDraggingImage = false"
													@drop.prevent="handleImageDrop"
													:class="[
														'group relative block w-full aspect-[3/2] overflow-hidden rounded-xl border-2 transition-colors',
														isDraggingImage
															? 'border-blue-500 border-solid bg-blue-50'
															: form.image
															? 'border-solid border-gray-200 bg-gray-50'
															: 'border-dashed border-gray-300 bg-gray-50 hover:border-blue-400 hover:bg-blue-50/40',
													]"
													:aria-label="
														form.image
															? __('Change product image')
															: __('Upload product image')
													"
												>
													<img
														v-if="form.image"
														:src="form.image"
														alt=""
														class="h-full w-full object-contain"
													/>
													<!-- //// Neoffice — the words of the empty picture take the room it has left -->
													<div
														v-else
														class="absolute inset-0 flex flex-col items-center justify-center gap-1.5 px-4 text-center"
													>
														<!-- //// Neoffice — the words of the empty picture take the room it has left -->
														<FeatherIcon
															name="image"
															class="h-7 w-7 text-gray-400 group-hover:text-blue-500"
														/>
														<p class="text-sm font-medium text-gray-700">
															{{ __("Add a product image") }}
														</p>
														<p class="text-xs text-gray-500">
															{{ __("Click to browse or drop a file here") }}
														</p>
													</div>

													<!-- Hover affordance once an image exists -->
													<div
														v-if="form.image"
														class="absolute inset-0 flex items-center justify-center bg-gray-900/0 opacity-0 transition group-hover:bg-gray-900/40 group-hover:opacity-100"
													>
														<span
															class="flex items-center gap-2 rounded-lg bg-white/95 px-3 py-2 text-sm font-medium text-gray-800 shadow"
														>
															<FeatherIcon
																name="refresh-cw"
																class="h-4 w-4"
															/>
															{{ __("Change") }}
														</span>
													</div>
												</button>

												<!-- //// Neoffice — beside the picture on a phone, under it on a wide screen (asked on 23.12.2026) -->
												<div class="product-form-gestures flex flex-wrap items-center gap-2" data-test="picture-help">
													<Button
														@click="fileInput?.click()"
														variant="outline"
													>
														<template #prefix>
															<FeatherIcon
																:name="
																	form.image
																		? 'refresh-cw'
																		: 'upload'
																"
																class="h-4 w-4"
															/>
														</template>
														{{ form.image ? __("Change") : __("Upload") }}
													</Button>
													<!-- //// Neoffice — a picture looked for by the name of the article, where the site can (the window that made a dish had it, asked on 23.12.2026) -->
													<Button
														v-if="defaults.image_search"
														data-test="search-picture"
														variant="outline"
														@click="showPictureSearch = true"
													>
														<template #prefix>
															<FeatherIcon name="search" class="h-4 w-4" />
														</template>
														{{ __("Search") }}
													</Button>
													<Button
														v-if="form.image"
														@click="clearImage"
														variant="subtle"
														theme="red"
													>
														<template #prefix>
															<FeatherIcon
																name="trash-2"
																class="h-4 w-4"
															/>
														</template>
														{{ __("Remove") }}
													</Button>
													<!-- //// Neoffice — what may be sent stands behind a bulb: upstream wrote it under the picture at all times (asked on 23.12.2026) -->
													<HelpBulb
														v-if="!imagesDisabledBySite"
														:text="pictureHelp"
														:open="help === 'picture'"
														@update:open="help = $event ? 'picture' : ''"
													/>
												</div>
												<!-- //// Neoffice — what may be sent stands behind a bulb: upstream wrote it under the picture at all times (asked on 23.12.2026) -->
												<p v-if="help === 'picture'" class="mt-1.5 text-xs text-gray-500">{{ pictureHelp }}</p>

												<p
													v-if="selectedFile"
													class="mt-2 flex items-center gap-2 text-sm text-blue-600"
												>
													<FeatherIcon
														name="file"
														class="h-4 w-4 flex-shrink-0"
													/>
													<span class="truncate"
														>{{ selectedFile.name }} ({{
															formatFileSize(selectedFile.size)
														}})</span
													>
												</p>
												<p
													v-if="validationErrors.image"
													class="mt-2 text-xs text-red-600"
												>
													{{ validationErrors.image }}
												</p>
												<p
													v-if="imagesDisabledBySite"
													class="mt-2 text-xs text-amber-700"
												>
													{{
														__(
															"No image file types are currently allowed. Add an image extension under Allowed File Extensions in System Settings."
														)
													}}
												</p>
											<!-- //// Neoffice — upstream's sentence on the allowed files is behind the bulb, above -->
											</aside>

											<div class="min-w-0 space-y-4">
												<!-- //// Neoffice — the description follows the name while it only repeats it (asked on 23.12.2026) -->
												<div data-test="product-name">
													<FormControl
														type="text"
														:label="__('Product Name')"
														:model-value="form.item_name"
														@update:model-value="nameTyped"
														:required="true"
													/>
													<p v-if="validationErrors.item_name" class="mt-1 text-xs text-red-600">
														{{ validationErrors.item_name }}
													</p>
													<!-- //// Neoffice — the reference, read and never typed (asked on 23.12.2026: « on a vraiment l'ID, référence courte, description ») -->
													<p
														v-if="form.item_code"
														data-test="product-reference"
														class="mt-1 text-xs text-gray-500"
													>
														<!-- //// Neoffice — the reference is read, never typed -->
														{{ __("Reference") }} : <span class="font-medium text-gray-700">{{ form.item_code }}</span>
													</p>
												</div>

												<!-- //// Neoffice — the description of the item: the same as the card editor's panel and the desk's item sheet (asked on 19.12.2026) -->
												<div data-test="product-description">
													<FormControl
														type="textarea"
														:label="__('Description')"
														:rows="4"
														v-model="form.description"
													/>
												</div>
											</div>
										</div>

										<!-- //// Neoffice — short values stand side by side: upstream gave each the width of the screen (asked on 23.12.2026) -->
										<div class="product-form-pair">
											<div>
												<label class="mb-1.5 block text-start text-xs text-gray-500">
													{{ __("Item Group") }}
													<span class="text-red-500">*</span>
												</label>
												<SelectInput
													v-model="form.item_group"
													:options="rawItemGroupOptions"
													:placeholder="__('Select Item Group')"
													:searchable="true"
													:search-placeholder="__('Search item groups...')"
												/>
												<p v-if="validationErrors.item_group" class="mt-1 text-xs text-red-600">
													{{ validationErrors.item_group }}
												</p>
											</div>
											<div>
												<label class="mb-1.5 block text-start text-xs text-gray-500">
													{{ __("UOM") }}
													<span class="text-red-500">*</span>
												</label>
												<SelectInput
													v-model="form.stock_uom"
													:options="uomOptions"
													:placeholder="__('Select UOM')"
													:searchable="true"
													:search-placeholder="__('Search UOMs...')"
												/>
												<p v-if="validationErrors.stock_uom" class="mt-1 text-xs text-red-600">
													{{ validationErrors.stock_uom }}
												</p>
											</div>
										</div>

										<!-- //// Neoffice — the two prices on one line, on a phone too -->
										<div data-test="product-prices" class="grid grid-cols-2 items-start gap-x-5 gap-y-1.5">
											<div data-test="product-price" class="product-form-price" @focusin="priceField.start" @focusout="priceField.stop">
												<FormControl
													type="number"
													step="any"
													:label="__('Price')"
													:model-value="priceField.text"
													@update:model-value="priceField.type"
													:required="true"
												>
													<template #prefix>
														<span class="text-sm text-gray-500">{{ currency }}</span>
													</template>
												</FormControl>
												<p v-if="validationErrors.price" class="mt-1 text-xs text-red-600">
													{{ validationErrors.price }}
												</p>
											</div>
											<!-- //// Neoffice — what the article is bought for, in the site's purchase price list (asked on 23.12.2026: the window that made a dish had it) -->
											<div
												v-if="defaults.buying_prices"
												data-test="product-buying-price"
												class="product-form-price"
												@focusin="buyingPriceField.start"
												@focusout="buyingPriceField.stop"
											>
												<FormControl
													type="number"
													step="any"
													:label="__('Buying Rate')"
													:model-value="buyingPriceField.text"
													@update:model-value="buyingPriceField.type"
												>
													<template #prefix>
														<span class="text-sm text-gray-500">{{ currency }}</span>
													</template>
												</FormControl>
											</div>
											<!-- //// Neoffice — the price moved by a percentage, from the one saved (asked on 23.12.2026); a second touch gives it back -->
											<div
												v-if="!isCreating && savedPrice > 0"
												data-test="price-steps"
												class="col-span-2 flex flex-wrap items-center gap-1"
											>
												<button
													v-for="step in PRICE_STEPS"
													:key="step"
													type="button"
													:aria-pressed="isStep(step)"
													class="rounded border px-2 py-1 text-xs font-medium tabular-nums transition-colors"
													:class="
														isStep(step)
															? 'border-gray-900 bg-gray-900 text-white'
															: 'border-gray-200 text-gray-600 hover:bg-gray-50'
													"
													@click="
														form.price = isStep(step)
															? savedPrice
															: priceWithStep(savedPrice, step, currency)
													"
												>
													{{ step > 0 ? "+" : "" }}{{ step }}%
												</button>
												<span
													v-if="Number(form.price) !== savedPrice"
													class="ms-1 text-xs tabular-nums text-gray-500"
													>{{ __("Was {0}", [savedPrice.toFixed(2)]) }}</span
												>
											</div>
										</div>

										<!-- //// Neoffice — stock and disabled on one line, their explanations behind a bulb (asked on 23.12.2026) -->
										<div class="flex flex-wrap items-center gap-x-8 gap-y-2 border-t border-gray-200 pt-4">
											<div class="flex items-center gap-1.5">
												<label class="flex cursor-pointer items-center gap-2 text-sm text-gray-800">
													<input
														type="checkbox"
														v-model="form.is_stock_item"
														class="product-form-tick border-gray-300 text-blue-600 focus:ring-blue-500"
													/>
													{{ __("Maintain Stock") }}
												</label>
												<HelpBulb
													:text="__('Track quantity on hand for this product.')"
													:open="help === 'stock'"
													@update:open="help = $event ? 'stock' : ''"
												/>
											</div>
											<!-- //// Neoffice — the explanation stands behind a bulb: upstream wrote it under each box (asked on 23.12.2026) -->
											<div class="flex items-center gap-1.5">
												<label class="flex cursor-pointer items-center gap-2 text-sm text-gray-800">
													<input
														type="checkbox"
														v-model="form.disabled"
														class="product-form-tick border-gray-300 text-blue-600 focus:ring-blue-500"
													/>
													{{ __("Disabled") }}
												</label>
												<HelpBulb
													:text="__('Hide this product from the POS.')"
													:open="help === 'disabled'"
													@update:open="help = $event ? 'disabled' : ''"
												/>
											</div>
											<p v-if="help === 'stock' || help === 'disabled'" class="basis-full text-xs text-gray-500">
												{{ help === "stock" ? __("Track quantity on hand for this product.") : __("Hide this product from the POS.") }}
											</p>
										</div>

										<!-- //// Neoffice — the other units, one line each, the base unit left out: it says 1 = 1 (asked on 23.12.2026) -->
										<!-- UOM Conversions -->
										<section class="border-t border-gray-200 pt-4">
											<div class="flex flex-wrap items-center justify-between gap-3">
												<div class="flex items-center gap-1.5">
													<h4 class="text-sm text-gray-800">{{ __("UOM Conversions") }}</h4>
													<HelpBulb
														:text="unitsHelp"
														:open="help === 'units'"
														@update:open="help = $event ? 'units' : ''"
													/>
												</div>
												<Button @click="addUomConversion" variant="outline">
													<template #prefix>
														<FeatherIcon name="plus" class="h-4 w-4" />
													</template>
													{{ __("Add UOM") }}
												</Button>
											</div>
											<p v-if="help === 'units'" class="mt-1.5 text-xs text-gray-500">{{ unitsHelp }}</p>

											<div v-if="otherUnits.length" class="mt-3 space-y-2">
												<div
													v-for="{ row, at } in otherUnits"
													:key="at"
													data-test="other-unit"
													class="grid grid-cols-[minmax(0,1fr)_7rem_auto] items-end gap-3"
												>
													<div class="min-w-0">
														<label class="mb-1.5 block text-start text-xs text-gray-600">{{ __("UOM") }}</label>
														<SelectInput
															v-model="row.uom"
															:options="uomOptions"
															:placeholder="__('Select UOM')"
															:searchable="true"
															:search-placeholder="__('Search UOMs...')"
														/>
													</div>
													<FormControl
														type="number"
														:label="__('Factor')"
														v-model="row.conversion_factor"
													/>
													<Button
														@click="removeUomConversion(at)"
														variant="subtle"
														theme="red"
														:aria-label="__('Remove')"
													>
														<FeatherIcon name="trash-2" class="h-4 w-4" />
													</Button>
												</div>
											</div>
											<p v-if="validationErrors.uom_conversions" class="mt-2 text-xs text-red-600">
												{{ validationErrors.uom_conversions }}
											</p>
										</section>
									</div>
								</div>

								<!-- //// Neoffice — the foot of the drawer: the way out at the left, the one ink action at the right, as in the sheet of a dish -->
								<div v-if="single" data-test="drawer-foot" class="flex flex-shrink-0 items-center justify-between gap-3 border-t border-gray-200 bg-white px-5 py-3">
									<div class="flex items-center gap-4">
										<button type="button" class="text-sm text-gray-600 hover:text-gray-900" @click="leave">
											{{ __("Cancel") }} <kbd class="ms-1 hidden rounded border border-gray-300 px-1.5 py-0.5 text-[11px] text-gray-500 sm:inline">Esc</kbd>
										</button>
										<!-- //// Neoffice — the desk's item form opens in another window: not from the phone of a waiter (the product owner, 08.11.2026) -->
										<button v-if="form.item_code && mayLeave" type="button" class="flex items-center gap-1.5 whitespace-nowrap text-sm text-gray-600 hover:text-gray-900" @click="viewOnDesk">
											<FeatherIcon name="external-link" class="h-4 w-4 max-sm:hidden" />
											{{ __("View on Desk") }}
										</button>
									</div>
									<!-- //// Neoffice — ours: the drawer keeps its save button at the foot -->
									<button
										type="button"
										data-test="drawer-save"
										:disabled="saveLoading"
										class="rounded-lg px-5 py-2 text-sm font-semibold text-white transition-colors"
										:style="{ backgroundColor: saveLoading ? '#9ca3af' : '#141414' }"
										@click="saveProduct"
									>
										{{ saveLoading ? "..." : isCreating ? __("Create") : __("Save") }}
									</button>
								</div>
							</template>
						</div>
					</div>
				</div>
			</div>
			<!-- //// Neoffice — see `showPictureSearch` -->
			<ImageSearchDialog
				v-if="showPictureSearch"
				v-model="showPictureSearch"
				:initial-query="form.item_name"
				@image-selected="takePicture"
			/>
			<!-- //// Neoffice — see `leave` -->
			<UnsavedQuestion
				v-if="asksToLeave"
				:text="__('This item has changes that are not saved yet.')"
				:saving="saveLoading"
				@save="saveBeforeLeaving"
				@drop="handleClose"
				@stay="asksToLeave = false"
			/>
		</div>
	</Transition>
</template>

<script setup>
import { Badge, Button, FormControl, LoadingIndicator, FeatherIcon } from "frappe-ui";
import SelectInput from "@/components/common/SelectInput.vue";
//// Neoffice — `onMounted` and `onBeforeUnmount` for Esc
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { formatCurrency as formatCurrencyUtil } from "@/utils/currency";
import { useToast } from "@/composables/useToast";
import { call } from "@/utils/apiWrapper";
import { useItemSearchStore } from "@/stores/itemSearch";
//// Neoffice — the description of an item is the item's: read from it, and sent when changed
import ImageSearchDialog from "@/components/restaurant/ImageSearchDialog.vue"; //// Neoffice — the picture search
import UnsavedQuestion from "@/components/common/UnsavedQuestion.vue"; //// Neoffice — see `leave`
import HelpBulb from "@/components/settings/HelpBulb.vue"; //// Neoffice — the explanations of the form
import { PRICE_STEPS, priceWithStep } from "@/utils/priceSteps"; //// Neoffice — the percentages
import { usePriceText } from "@/utils/priceText"; //// Neoffice — the prices read to the centime
import { changedTexts, textsOf, withoutTexts } from "@/utils/itemTexts";
//// Neoffice — an article is found in every way it is written (« roe » finds « Rœsti »), asked on 25.12.2026
import { lookingFor } from "@/utils/spellings";

const PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 300;

// Upload rules belong to the site, not to this screen — see
// get_product_image_settings(). This is only the fallback used before the
// first fetch resolves, or if it fails.
const DEFAULT_IMAGE_SETTINGS = {
	extensions: ["JPG", "JPEG", "PNG", "GIF", "WEBP"],
	mime_types: ["image/gif", "image/jpeg", "image/png", "image/webp"],
	max_file_size: 25 * 1024 * 1024,
	restricted_by_system_settings: false,
};

const props = defineProps({
	//// Neoffice — false on the phone of a waiter, which opens no document of the desk from here (the product owner, 08.11.2026)
	mayLeave: { type: Boolean, default: true },
	modelValue: Boolean,
	//// Neoffice — the page opened by another screen on one article, by its code, or on a new one started from what that screen knows (`item_name`, `item_group`, `is_stock_item`): the same page
	//// without its list, which says what it saved (`saved`) and closes (asked on 23.12.2026: « on a une page exprès pour la création de l'article, on reprend cette présentation »)
	article: { type: String, default: "" },
	draft: { type: Object, default: null },
	posProfile: {
		type: String,
		required: true,
	},
	company: String,
	currency: String,
});

//// Neoffice — `saved` tells the card editor which article to put on the card (23.12.2026)
const emit = defineEmits(["update:modelValue", "saved"]);
const { showSuccess, showError, handleError } = useToast();
const itemStore = useItemSearchStore();

// State
const show = ref(props.modelValue);
const loading = ref(false);
const loadingMore = ref(false);
const saveLoading = ref(false);
const products = ref([]);
const hasMore = ref(false);
const productOffset = ref(0);
const itemGroups = ref([]);
const uoms = ref([]);
const searchQuery = ref("");
const filterGroup = ref("All");

//// Neoffice — one article, asked for by another screen
const single = computed(() => Boolean(props.article || props.draft));
//// Neoffice — what the site gives a new article (its unit), and whether it has purchase prices
const defaults = ref({ stock_uom: "", buying_prices: false });

const selectedProduct = ref(null);
const isCreating = ref(false);
const selectedFile = ref(null);
const fileInput = ref(null);
const isDraggingImage = ref(false);
const imageSettings = ref({ ...DEFAULT_IMAGE_SETTINGS });

/** Drives the mobile master-detail swap: list, or form, never both. */
const isFormOpen = computed(() => Boolean(selectedProduct.value) || isCreating.value);

const allowedExtensions = computed(() => imageSettings.value.extensions || []);
const imagesDisabledBySite = computed(() => allowedExtensions.value.length === 0);

/** `accept` for the picker: MIME types plus dotted extensions, since browsers
 *  differ on which they match. */
const imageAccept = computed(() =>
	[
		...(imageSettings.value.mime_types || []),
		...allowedExtensions.value.map((ext) => `.${ext.toLowerCase()}`),
	].join(",")
);

const maxImageSizeLabel = computed(() => formatFileSize(imageSettings.value.max_file_size || 0));

const allowedExtensionsLabel = computed(() =>
	allowedExtensions.value.map((ext) => ext.toUpperCase()).join(", ")
);
const validationErrors = ref({});
let productSearchTimer = null;

const form = ref({
	item_code: "",
	item_name: "",
	item_group: "",
	stock_uom: "Nos",
	//// Neoffice — a new article has no price until one is typed: it started at 0.00, which the « required » of the field accepted, and the dish was sold for nothing (24.12.2026). A price of 0 is typed.
	price: "",
	//// Neoffice — the purchase price
	buying_price: 0,
	image: "",
	disabled: false,
	is_stock_item: true,
	uom_conversions: [],
	//// Neoffice — the form carries the item's texts (asked on 19.12.2026)
	...textsOf(),
});
//// Neoffice — what the item said of its description when the screen read it (only what differs is sent)
const textsOriginal = ref(textsOf());
//// Neoffice — the purchase price the screen read: sent only when it changed
const buyingPriceOriginal = ref(0);
//// Neoffice — a picture found by the search is a file of the site already: the article is saved with its address, and no file waits to be sent
const showPictureSearch = ref(false);
function takePicture(url) {
	clearImage();
	form.value.image = url;
}
//// Neoffice — the price the article is saved with, which the percentages reckon from
const savedPrice = ref(0);
const isStep = (step) =>
	Number(form.value.price) !== savedPrice.value &&
	Number(form.value.price) === priceWithStep(savedPrice.value, step, props.currency);

// Computed
//// Neoffice — the group an item already sits in is always offered, even a group node (`is_group` = 1: « Services » holds 30 items on osiris): the list offers the leaf groups only, so the field of such an item read « Select Item Group », it was required, and saving meant picking another group, so moving the item by accident (NeoResto lot 1, 05.11.2026).
const rawItemGroupOptions = computed(() => {
	const options = itemGroups.value
		.filter((g) => !Number(g.is_group || 0))
		.map((g) => ({ label: g.name, value: g.name }));
	//// Neoffice — the item's own group, even a group node (see the note above)
	const current = form.value.item_group;
	if (current && !options.some((option) => option.value === current)) {
		options.unshift({ label: current, value: current });
	}
	return options;
});

const itemGroupOptions = computed(() => {
	return [{ label: __("All Groups"), value: "All" }, ...rawItemGroupOptions.value];
});

const uomOptions = computed(() => {
	return uoms.value.map((u) => ({ label: u.name, value: u.name }));
});

//// Neoffice — the two prices to the centime, the currency in the field (upstream: « Price (CHF) » and « 17.5 »)
const priceField = usePriceText(
	() => form.value.price,
	(value) => (form.value.price = value),
	() => props.currency
);
const buyingPriceField = usePriceText(
	() => form.value.buying_price,
	(value) => (form.value.buying_price = value),
	() => props.currency
);
//// Neoffice — the unit an article is counted in is in its list of units too (« Unit = 1 Unit »): its line says nothing. `at` is its place in the form, whose rows are all sent.
const otherUnits = computed(() =>
	form.value.uom_conversions
		.map((row, at) => ({ row, at }))
		.filter(({ row }) => !(row.uom && row.uom === form.value.stock_uom && Number(row.conversion_factor) === 1))
);
//// Neoffice — the explanation unfolded, one at a time: they stand behind a bulb (the house convention), and no longer take a line each
const help = ref("");
const pictureHelp = computed(() =>
	[
		__("Allowed file types: {0} — up to {1}.", [allowedExtensionsLabel.value, maxImageSizeLabel.value]),
		__("These are configurable in System Settings. Upload happens when the product is saved."),
	].join(" ")
);
const unitsHelp = computed(() =>
	[
		__("Define alternate selling units against the base UOM."),
		__("Example: if base UOM is Piece, Box factor 12 means 1 Box = 12 Pieces."),
	].join(" ")
);

const hasActiveProductFilters = computed(() => {
	return Boolean(searchQuery.value.trim()) || filterGroup.value !== "All";
});

function formatCurrency(amount) {
	return formatCurrencyUtil(Number.parseFloat(amount || 0), props.currency);
}

// Watchers
watch(
	() => props.modelValue,
	(val) => {
		show.value = val;
		//// Neoffice — one path loads the page, opened on the list or on one article (23.12.2026)
		if (val) loadPage();
	}
);

//// Neoffice — a screen that opens the page on one article mounts it already open: the watch above never sees it open
onMounted(() => {
	if (props.modelValue) loadPage();
});

async function loadPage() {
	loadItemGroups();
	loadUOMs();
	loadImageSettings();
	if (!single.value) {
		loadDefaults();
		refreshProducts();
		return;
	}
	//// Neoffice — one article: the form is up at once, and fills when the article is read
	if (props.draft) handleCreateNew();
	await loadDefaults();
	if (props.draft) startFrom(props.draft);
	else await openArticle(props.article);
}

async function loadDefaults() {
	try {
		const data = await call("pos_next.api.product_management.get_product_defaults");
		if (data && !Array.isArray(data)) defaults.value = data;
	} catch (error) {
		console.warn("The defaults of a new product could not be read", error);
	}
}

// A new article, from what the other screen knows of it
function startFrom(draft) {
	Object.assign(form.value, {
		item_name: draft.item_name || "",
		description: draft.item_name || "",
		item_group: draft.item_group || "",
		stock_uom: defaults.value.stock_uom || form.value.stock_uom,
		is_stock_item: Boolean(draft.is_stock_item),
	});
	opened.value = JSON.stringify(form.value);
}

async function openArticle(itemCode) {
	try {
		selectProduct(
			await call("pos_next.api.product_management.get_product", {
				pos_profile: props.posProfile,
				item_code: itemCode,
			})
		);
	} catch (error) {
		handleError(error, __("Failed to load products"));
		handleClose();
	}
}

// The description of an article follows its name while it only repeats it, as the ERP fills it in; one that somebody wrote is left alone (asked on 23.12.2026)
function nameTyped(value) {
	const same = (a, b) => String(a || "").trim() === String(b || "").trim();
	if (same(form.value.description, form.value.item_name)) form.value.description = value;
	form.value.item_name = value;
}

watch(show, (val) => {
	emit("update:modelValue", val);
	if (!val) {
		clearProductSearchTimer();
		returnToList();
	}
});

watch([searchQuery, filterGroup], () => {
	if (show.value) {
		queueProductsLoad();
	}
});

watch(
	() => form.value.item_name,
	() => clearValidationError("item_name")
);
watch(
	() => form.value.item_group,
	() => clearValidationError("item_group")
);
watch(
	() => form.value.stock_uom,
	() => clearValidationError("stock_uom")
);
watch(
	() => form.value.price,
	() => clearValidationError("price")
);

onBeforeUnmount(() => {
	clearProductSearchTimer();
});

// Actions
function handleClose() {
	//// Neoffice — the question asked before leaving goes with the page
	asksToLeave.value = false;
	show.value = false;
}

//// Neoffice — the drawer is not left without a word when something was typed in it: Esc, the veil, the cross and « Cancel » ask first. In the management of the products they close, as upstream.
const title = computed(() => form.value.item_code ? form.value.item_name : __("New Item"));
const opened = ref("");
const asksToLeave = ref(false);
const isChanged = () => Boolean(selectedFile.value) || (opened.value && JSON.stringify(form.value) !== opened.value);

function leave() {
	if (single.value && isChanged()) asksToLeave.value = true;
	else handleClose();
}

// A form that lacks something stays open, with what it lacks said beside the field
async function saveBeforeLeaving() {
	await saveProduct();
	asksToLeave.value = false;
}

function onEscape(event) {
	if (event.key !== "Escape" || event.defaultPrevented || !single.value || !show.value) return;
	// The question and the picture search take the key first
	if (asksToLeave.value || showPictureSearch.value) return;
	event.stopPropagation();
	leave();
}
onMounted(() => document.addEventListener("keydown", onEscape));
onBeforeUnmount(() => document.removeEventListener("keydown", onEscape));

function returnToList() {
	selectedProduct.value = null;
	isCreating.value = false;
	resetForm();
}

function resetForm() {
	form.value = {
		item_code: "",
		item_name: "",
		//// Neoffice — opened by another screen, the group is the one that screen proposes, or it is asked for: the first of the list says nothing of the article (asked on 23.12.2026)
		item_group: single.value ? "" : getDefaultItemGroup(),
		stock_uom: defaults.value.stock_uom || "Nos",
		price: "", //// Neoffice — see `form`
		//// Neoffice — the buying price, beside the selling one (asked on 23.12.2026)
		buying_price: 0,
		image: "",
		disabled: false,
		is_stock_item: true,
		uom_conversions: [],
		//// Neoffice — the form carries the item's texts (asked on 19.12.2026)
		...textsOf(),
	};
	//// Neoffice — the texts the screen read, to send only what changes (asked on 19.12.2026)
	textsOriginal.value = textsOf();
	buyingPriceOriginal.value = 0;
	selectedFile.value = null;
	validationErrors.value = {};
	if (fileInput.value) fileInput.value.value = "";
}

//// Neoffice — the description comes from the item itself, not from the list (a long text would weigh on every page of the list); the form keeps the
//// screen's own text until it arrives, and drops it if another product was opened meanwhile
async function loadTexts(itemCode) {
	try {
		const data = await call(
			"pos_next.api.product_management.get_product_texts",
			itemCode ? { item_code: itemCode } : {}
		);
		if ((form.value.item_code || "") !== (itemCode || "")) return;
		textsOriginal.value = textsOf(data);
		Object.assign(form.value, textsOf(data));
		//// Neoffice — the texts come after the rest: they are part of what the form held when it was opened (see `leave`)
		if (opened.value) opened.value = JSON.stringify({ ...JSON.parse(opened.value), ...textsOf(data) });
	} catch (error) {
		console.error(
			"[ProductManagement] The description of the product could not be read:",
			error
		);
	}
}

function selectProduct(product) {
	selectedProduct.value = product;
	isCreating.value = false;
	form.value = {
		item_code: product.name,
		item_name: product.item_name,
		item_group: product.item_group,
		stock_uom: product.stock_uom,
		price: product.price,
		//// Neoffice — the buying price, beside the selling one (asked on 23.12.2026)
		buying_price: product.buying_price || 0,
		image: product.image || "",
		disabled: Boolean(product.disabled),
		is_stock_item: Boolean(product.is_stock_item),
		uom_conversions: (product.uom_conversions || []).map((row) => ({
			uom: row.uom,
			conversion_factor: row.conversion_factor || 1,
		})),
		//// Neoffice — the form carries the item's texts (asked on 19.12.2026)
		...textsOf(),
	};
	//// Neoffice — the texts the screen read, to send only what changes (asked on 19.12.2026)
	textsOriginal.value = textsOf();
	buyingPriceOriginal.value = product.buying_price || 0;
	savedPrice.value = Number(product.price || 0);
	selectedFile.value = null;
	validationErrors.value = {};
	if (fileInput.value) fileInput.value.value = "";
	//// Neoffice — the texts of the item opened are read from the item itself, not from the list (asked on 19.12.2026)
	opened.value = JSON.stringify(form.value);
	loadTexts(product.name);
}

function handleCreateNew() {
	selectedProduct.value = null;
	isCreating.value = true;
	resetForm();
//// Neoffice — `resetForm` empties the texts too
}

function getDefaultItemGroup() {
	return rawItemGroupOptions.value[0]?.value || "";
}

function acceptImageFile(file) {
	clearValidationError("image");
	if (!file) return;

	const imageError = validateImageFile(file);
	if (imageError) {
		selectedFile.value = null;
		validationErrors.value = {
			...validationErrors.value,
			image: imageError,
		};
		if (fileInput.value) fileInput.value.value = "";
		showError(imageError);
		return;
	}

	selectedFile.value = file;
	const reader = new FileReader();
	reader.onload = (e) => {
		form.value.image = e.target.result;
	};
	reader.readAsDataURL(file);
}

function handleImageSelect(event) {
	acceptImageFile(event.target.files?.[0]);
}

function handleImageDrop(event) {
	isDraggingImage.value = false;
	acceptImageFile(event.dataTransfer?.files?.[0]);
}

function clearImage() {
	form.value.image = "";
	selectedFile.value = null;
	if (fileInput.value) fileInput.value.value = "";
}

function viewOnDesk() {
	//// Neoffice — the phone of a waiter has no way out to the desk (the product owner, 08.11.2026)
	if (!form.value.item_code || !props.mayLeave) return;
	const encodedItem = encodeURIComponent(form.value.item_code);
	window.open(`/app/item/${encodedItem}`, "_blank", "noopener,noreferrer");
}

function addUomConversion() {
	form.value.uom_conversions.push({
		uom: "",
		conversion_factor: 1,
	});
}

function removeUomConversion(index) {
	form.value.uom_conversions.splice(index, 1);
}

function buildSavedProduct(itemCode) {
	return {
		name: itemCode,
		item_name: form.value.item_name,
		item_group: form.value.item_group,
		stock_uom: form.value.stock_uom,
		price: Number(form.value.price || 0),
		//// Neoffice — the buying price, beside the selling one (asked on 23.12.2026)
		buying_price: Number(form.value.buying_price || 0),
		image: form.value.image || "",
		disabled: form.value.disabled ? 1 : 0,
		is_stock_item: form.value.is_stock_item ? 1 : 0,
		uom_conversions: form.value.uom_conversions.map((row) => ({
			uom: row.uom,
			conversion_factor: row.conversion_factor || 1,
		})),
	};
}

function productMatchesCurrentFilters(product) {
	if (product.disabled) {
		return false;
	}

	if (filterGroup.value !== "All" && product.item_group !== filterGroup.value) {
		return false;
	}

	//// Neoffice — upstream: the letters as typed, in one of the three; read as the list of the site reads them
	return lookingFor(searchQuery.value).finds(product.name, product.item_name, product.item_group);
}

function syncSavedProductToList(itemCode) {
	const savedProduct = buildSavedProduct(itemCode);
	const existingIndex = products.value.findIndex((product) => product.name === itemCode);

	if (!productMatchesCurrentFilters(savedProduct)) {
		if (existingIndex >= 0) {
			products.value.splice(existingIndex, 1);
		}
		return;
	}

	if (existingIndex >= 0) {
		products.value.splice(existingIndex, 1, savedProduct);
		return;
	}

	products.value.unshift(savedProduct);
}

function clearValidationError(field) {
	if (!validationErrors.value[field]) return;
	const nextErrors = { ...validationErrors.value };
	delete nextErrors[field];
	validationErrors.value = nextErrors;
}

function validateImageFile(file) {
	if (imagesDisabledBySite.value) {
		return __("No image file types are allowed by System Settings.");
	}

	// Match on extension, not MIME type: browsers report inconsistent types for
	// the same file, and the server validates on extension too.
	const extension = (file.name.split(".").pop() || "").toUpperCase();
	if (!allowedExtensions.value.includes(extension)) {
		return __("Image must be one of: {0}", [allowedExtensionsLabel.value]);
	}

	const maxBytes = imageSettings.value.max_file_size || 0;
	if (maxBytes && file.size > maxBytes) {
		return __("Image must be {0} or smaller", [maxImageSizeLabel.value]);
	}

	return "";
}

function formatFileSize(size) {
	if (size >= 1024 * 1024) {
		return `${(size / (1024 * 1024)).toFixed(1)} MB`;
	}
	return `${Math.max(Math.round(size / 1024), 1)} KB`;
}

function validateProductForm() {
	const errors = {};
	const itemName = form.value.item_name?.trim();
	const price = Number(form.value.price);

	if (!itemName) {
		errors.item_name = __("Product Name is required");
	}

	if (!form.value.item_group) {
		errors.item_group = __("Item Group is required");
	}

	if (!form.value.stock_uom) {
		errors.stock_uom = __("UOM is required");
	}

	if (form.value.price === "" || form.value.price === null || form.value.price === undefined) {
		errors.price = __("Price is required");
	} else if (Number.isNaN(price) || price < 0) {
		errors.price = __("Price must be zero or greater");
	}

	const invalidConversion = form.value.uom_conversions.find(
		(row) => row.uom && Number(row.conversion_factor || 0) <= 0
	);
	if (invalidConversion) {
		errors.uom_conversions = __("UOM conversion factor must be greater than zero");
	}

	if (selectedFile.value) {
		const imageError = validateImageFile(selectedFile.value);
		if (imageError) {
			errors.image = imageError;
		}
	}

	validationErrors.value = errors;

	if (Object.keys(errors).length > 0) {
		showError(__("Please fix the highlighted fields"));
		return false;
	}

	return true;
}

async function uploadImage(itemCode) {
	if (!selectedFile.value) return form.value.image;

	const formData = new FormData();
	formData.append("file", selectedFile.value, selectedFile.value.name);
	formData.append("is_private", "0");
	formData.append("folder", "Home/Attachments");
	formData.append("doctype", "Item");
	formData.append("docname", itemCode);
	formData.append("fieldname", "image");

	const response = await fetch("/api/method/upload_file", {
		method: "POST",
		headers: {
			"X-Frappe-CSRF-Token": window.csrf_token,
		},
		body: formData,
	});
	const responseData = await response.json().catch(() => ({}));

	if (!response.ok || responseData.exc) {
		throw new Error(__("Image upload failed"));
	}

	if (responseData.message?.file_url) {
		return responseData.message.file_url;
	}

	throw new Error(__("Image upload did not return a file URL"));
}

async function saveProduct() {
	if (!validateProductForm()) {
		return;
	}

	saveLoading.value = true;
	try {
		//// Neoffice — the description is sent apart, and only when the person changed it
		const payload = {
			...withoutTexts(form.value),
			...changedTexts(form.value, textsOriginal.value),
		};
		//// Neoffice — the purchase price, only when it changed: a save of something else needs no right on it
		if (Number(form.value.buying_price || 0) === Number(buyingPriceOriginal.value || 0)) delete payload.buying_price;

		// 1. Save product
		const result = await call("pos_next.api.product_management.save_product", {
			pos_profile: props.posProfile,
			data: JSON.stringify(payload),
		});

		const itemCode = result.item_code;

		// 2. Upload image if selected
		if (selectedFile.value) {
			const fileUrl = await uploadImage(itemCode);
			if (fileUrl !== form.value.image) {
				// Update item with image url
				await call("pos_next.api.product_management.update_product_image", {
					pos_profile: props.posProfile,
					item_code: itemCode,
					file_url: fileUrl,
				});
			}
			form.value.image = fileUrl;
		}

		showSuccess(__("Product saved successfully"));
		//// Neoffice — opened on one article by another screen: it is told what was saved, and the page closes (the till's own list of products is refreshed below)
		if (single.value) {
			const product = { ...buildSavedProduct(itemCode), description: form.value.description || "", created: isCreating.value };
			itemStore.invalidateCache();
			itemStore.refreshItem(itemCode, props.posProfile);
			emit("saved", product);
			handleClose();
			return;
		}
		//// Neoffice — what the saved form said of the item's texts becomes the reference for the next change (asked on 19.12.2026)
		textsOriginal.value = textsOf(form.value);
		buyingPriceOriginal.value = Number(form.value.buying_price || 0);
		savedPrice.value = Number(form.value.price || 0);
		await loadProducts();
		syncSavedProductToList(itemCode);
		selectedProduct.value = buildSavedProduct(itemCode);
		form.value.item_code = itemCode;
		isCreating.value = false;
		selectedFile.value = null;
		if (fileInput.value) fileInput.value.value = "";

		// Refresh itemStore to ensure POS UI gets updated items
		itemStore.invalidateCache();
		await itemStore.refreshItem(itemCode, props.posProfile);
	} catch (error) {
		handleError(error, __("Failed to save product"));
	} finally {
		saveLoading.value = false;
	}
}

// Data loading
function clearProductSearchTimer() {
	if (productSearchTimer) {
		clearTimeout(productSearchTimer);
		productSearchTimer = null;
	}
}

function queueProductsLoad() {
	clearProductSearchTimer();
	productSearchTimer = setTimeout(() => {
		productSearchTimer = null;
		loadProducts();
	}, SEARCH_DEBOUNCE_MS);
}

function refreshProducts() {
	clearProductSearchTimer();
	loadProducts();
}

async function loadProducts({ append = false } = {}) {
	const nextStart = append ? productOffset.value : 0;
	if (append) {
		loadingMore.value = true;
	} else {
		loading.value = true;
	}

	try {
		const params = {
			pos_profile: props.posProfile,
			start: nextStart,
			limit: PAGE_SIZE,
		};
		const searchTerm = searchQuery.value.trim();
		if (searchTerm) params.search_term = searchTerm;
		if (filterGroup.value !== "All") params.item_group = filterGroup.value;

		const data = await call("pos_next.api.product_management.get_products", params);
		const page = Array.isArray(data) ? data : [];
		const visibleProducts = page.slice(0, PAGE_SIZE);
		hasMore.value = page.length > PAGE_SIZE;
		products.value = append ? [...products.value, ...visibleProducts] : visibleProducts;
		productOffset.value = nextStart + visibleProducts.length;
	} catch (error) {
		handleError(error, __("Failed to load products"));
	} finally {
		if (append) {
			loadingMore.value = false;
		} else {
			loading.value = false;
		}
	}
}

async function loadMoreProducts() {
	if (!hasMore.value || loadingMore.value || loading.value) return;
	await loadProducts({ append: true });
}

async function loadItemGroups() {
	try {
		const data = await call("pos_next.api.product_management.get_item_groups", {
			pos_profile: props.posProfile,
		});
		itemGroups.value = data || [];
		//// Neoffice — opened by another screen, the group is the one that screen proposes, or it is asked for (23.12.2026)
		if (isCreating.value && !form.value.item_group && !single.value) {
			form.value.item_group = getDefaultItemGroup();
		}
	} catch (error) {
		handleError(error, __("Failed to load item groups"));
	}
}

async function loadImageSettings() {
	try {
		const data = await call("pos_next.api.product_management.get_product_image_settings");
		if (data) imageSettings.value = data;
	} catch (error) {
		// Non-fatal: fall back to defaults so the screen still works. The server
		// validates on upload regardless.
		console.warn("Failed to load image settings, using defaults", error);
	}
}

async function loadUOMs() {
	try {
		const data = await call("frappe.client.get_list", {
			doctype: "UOM",
			fields: ["name"],
			limit_page_length: 500,
			order_by: "name asc",
		});
		uoms.value = data || [];
	} catch (error) {
		handleError(error, __("Failed to load UOMs"));
	}
}
</script>

<style scoped>
.z-\[300\] {
	z-index: 300;
}
/* //// Neoffice — the columns of the form follow its own width: the list of the products may stand beside it, and the drawer has a width of its own (asked on 23.12.2026) */
.product-form {
	container-type: inline-size;
}
.product-form-head,
.product-form-pair {
	display: grid;
	gap: 1rem 1.25rem;
	align-items: start;
}
.product-form-picture {
	display: grid;
	grid-template-columns: 150px minmax(0, 1fr);
	gap: 0 0.75rem;
	align-items: start;
}
.product-form-picture > p {
	grid-column: 1 / -1;
}
@container (min-width: 560px) {
	.product-form-gestures {
		margin-top: 0.5rem;
	}
}
/* The currency stands in the field: frappe-ui keeps room for an icon there, not for three letters */
.product-form-price :deep(input) {
	padding-inline-start: 2.75rem;
}
/* A tick box is square: the theme's `rounded` makes a circle of it, which reads as a choice between the two */
.product-form-tick {
	border-radius: 4px;
}
@container (min-width: 560px) {
	.product-form-picture {
		display: block;
		max-width: 226px;
	}
	.product-form-head {
		grid-template-columns: 226px minmax(0, 1fr);
	}
	.product-form-pair {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}
}
</style>

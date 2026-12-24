<!-- //// Neoffice — added file (no upstream equivalent). The question asked before what was typed is dropped: save and go on, drop, or stay (design system §6.18, « leaving is protected »). -->
<!-- //// The words and the buttons are those of the card editor's own question (asked on 18.12.2026); the article page asks it too since 23.12.2026. -->
<template>
	<Dialog :model-value="true" :options="{ title: __('Unsaved changes'), size: 'sm' }" @update:model-value="$emit('stay')">
		<template #body-content>
			<p data-unsaved-question class="text-start text-base text-gray-700">{{ text }}</p>
		</template>
		<template #actions>
			<div class="flex flex-wrap gap-2">
				<Button variant="solid" data-unsaved-save :loading="saving" @click="$emit('save')">{{ __("Save and continue") }}</Button>
				<Button variant="subtle" data-unsaved-drop :disabled="saving" @click="$emit('drop')">{{ __("Discard changes") }}</Button>
				<Button variant="subtle" data-unsaved-stay :disabled="saving" @click="$emit('stay')">{{ __("Stay here") }}</Button>
			</div>
		</template>
	</Dialog>
</template>

<script setup>
import { Button, Dialog } from "frappe-ui"

defineProps({
	text: { type: String, required: true },
	saving: { type: Boolean, default: false },
})
defineEmits(["save", "drop", "stay"])
</script>

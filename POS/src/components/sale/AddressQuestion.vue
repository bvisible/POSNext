<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The question asked before a customer is made without an e-mail address, or with one that reaches nobody (29.12.2026: « it must really be hard -->
	<!-- //// not to give one »). The site words it and offers the answers it takes; the desk asks the very same one. Closed, it goes back to the field: only its own button says that they have no address. -->
	<Dialog
		:model-value="true"
		:options="{ title: question.title, size: 'md' }"
		@update:model-value="$emit('back')"
	>
		<template #body-content>
			<div class="space-y-4" data-test="address-question">
				<div class="space-y-2.5 text-start text-[15px] leading-snug">
					<p
						v-for="(line, at) in question.lines"
						:key="at"
						dir="auto"
						class="break-words"
						:class="
							line.strong
								? 'font-bold text-red-700 dark:text-red-300'
								: 'text-gray-700 dark:text-gray-200'
						"
					>
						{{ line.text }}
					</p>
				</div>
				<div class="space-y-2 pt-1">
					<button
						v-for="(answer, at) in answers"
						:key="answer"
						type="button"
						:data-test="`address-${answer}`"
						:class="at ? OTHER : FIRST"
						@click="$emit(answer)"
					>
						{{ question[answer] }}
					</button>
				</div>
			</div>
		</template>
	</Dialog>
</template>

<script setup>
/** `question`: `{ title, lines: [{ text, strong }], suggestion, back, none, use, keep }`, each answer its label or "". emits the answer: `back`, `none`, `use` or `keep`. */
import { Dialog } from "frappe-ui";
import { computed } from "vue";

const props = defineProps({ question: { type: Object, required: true } });
defineEmits(["back", "none", "use", "keep"]);

const FIRST =
	"min-h-[48px] w-full break-words rounded-xl bg-gray-900 px-5 py-2 text-[15px] font-semibold text-white dark:bg-gray-100 dark:text-gray-900";
const OTHER =
	"min-h-[48px] w-full rounded-xl border border-gray-300 px-4 py-2 text-[15px] font-semibold text-gray-900 dark:border-gray-600 dark:text-gray-100";
// the address first: what is suggested, or the field again; « they have none » is never the first one
const answers = computed(() => ["use", "back", "keep", "none"].filter((answer) => props.question[answer]));
</script>

<!--
  //// Neoffice — added file (no upstream equivalent). The state of a ticket in the history (28.12.2026): a sale of which something came back says « Refunded » or « Refunded in
  //// part », where ERPNext says « Credit Note Issued » from the first article on. A meal put on a hotel room says where it is, in place of the sale's status.
-->
<template>
	<span class="inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium" :class="said.tone">{{ said.text }}</span>
</template>

<script setup>
import { computed } from "vue";
import { getInvoiceStatusColor } from "@/utils/invoice";
import { refundedState } from "@/utils/ticketRow";

const props = defineProps({ ticket: { type: Object, required: true } });
const said = computed(() => {
	if (props.ticket.is_return) return { text: __("Refund"), tone: "bg-red-100 text-red-800" };
	const refunded = refundedState(props.ticket);
	if (refunded === "part") return { text: __("Refunded in part"), tone: "bg-red-100 text-red-800" };
	if (refunded === "whole") return { text: __("Refunded"), tone: "bg-red-100 text-red-800" };
	return { text: __(props.ticket.status), tone: getInvoiceStatusColor(props.ticket) };
});
</script>

import { createResource } from "frappe-ui";
import { computed, ref } from "vue";
//// Neoffice — the cash rounding step is read again once a shift is open (utils/cashRounding.js).
import { ensureCashRounding } from "@/utils/cashRounding";

export const shiftState = ref({
	pos_opening_shift: null,
	pos_profile: null,
	company: null,
	//// Neoffice — what proves that this device had the session open, for a sale made without the network that a colleague sends (pos_next/api/shifts.py, 24.12.2026)
	offline_proof: null,
	isOpen: false,
	/** Initial elapsed ms at the moment shift data was received from server */
	_initialElapsedMs: 0,
	/** Local timestamp (Date.now()) when shift data was received */
	_receivedAt: 0,
});

export function useShift() {
	// Check for existing open shift
	const checkOpeningShift = createResource({
		url: "pos_next.api.shifts.check_opening_shift",
		auto: false,
		onSuccess(data) {
			if (data) {
				// Compute initial elapsed time using server timestamps
				// (avoids timezone mismatch between server and browser)
				let initialElapsedMs = 0;
				if (data.server_now && data.pos_opening_shift?.period_start_date) {
					const serverNow = new Date(data.server_now).getTime();
					const shiftStart = new Date(
						data.pos_opening_shift.period_start_date
					).getTime();
					initialElapsedMs = Math.max(0, serverNow - shiftStart);
				}
				shiftState.value = {
					pos_opening_shift: data.pos_opening_shift,
					pos_profile: data.pos_profile,
					company: data.company,
					//// Neoffice — see offline_proof above
					offline_proof: data.offline_proof || null,
					isOpen: true,
					_initialElapsedMs: initialElapsedMs,
					_receivedAt: Date.now(),
				};
				// Store in localStorage for offline support
				localStorage.setItem(
					"pos_shift_data",
					JSON.stringify({
						...data,
						_initialElapsedMs: initialElapsedMs,
						_receivedAt: Date.now(),
					})
				);
			} else {
				shiftState.value = {
					pos_opening_shift: null,
					pos_profile: null,
					company: null,
					isOpen: false,
					_initialElapsedMs: 0,
					_receivedAt: 0,
				};
				localStorage.removeItem("pos_shift_data");
			}
		},
		onError(error) {
			console.error("Error checking opening shift:", error);
			// Try to load from localStorage
			const cachedData = localStorage.getItem("pos_shift_data");
			if (cachedData) {
				try {
					const data = JSON.parse(cachedData);
					shiftState.value = {
						pos_opening_shift: data.pos_opening_shift,
						pos_profile: data.pos_profile,
						company: data.company,
						//// Neoffice — see offline_proof above
						offline_proof: data.offline_proof || null,
						isOpen: true,
						_initialElapsedMs: data._initialElapsedMs || 0,
						_receivedAt: data._receivedAt || Date.now(),
					};
				} catch (e) {
					console.error("Error parsing cached shift data:", e);
				}
			}
		},
	});

	// Get opening dialog data (POS profiles, payment methods, etc.)
	const getOpeningDialogData = createResource({
		url: "pos_next.api.shifts.get_opening_dialog_data",
		auto: false,
	});

	// Create new opening shift
	const createOpeningShift = createResource({
		url: "pos_next.api.shifts.create_opening_shift",
		makeParams({ pos_profile, company, balance_details }) {
			return {
				pos_profile,
				company,
				balance_details: JSON.stringify(balance_details),
			};
		},
		onSuccess(data) {
			//// Neoffice — every shift opened in the till passes here: read its profile's cash rounding
			//// step now. main.js read it at page load, when no shift was open, so a session opened on
			//// the same page ran unrounded until a reload (26.91 charged instead of 26.90).
			ensureCashRounding({ force: true });
			shiftState.value = {
				pos_opening_shift: data.pos_opening_shift,
				pos_profile: data.pos_profile,
				company: data.company,
				//// Neoffice — see offline_proof above
				offline_proof: data.offline_proof || null,
				isOpen: true,
				_initialElapsedMs: 0,
				_receivedAt: Date.now(),
			};
			// Store in localStorage
			localStorage.setItem(
				"pos_shift_data",
				JSON.stringify({
					...data,
					_initialElapsedMs: 0,
					_receivedAt: Date.now(),
				})
			);
		},
		onError(error) {
			console.error("Error creating opening shift:", error);
		},
	});

	// Get closing shift data
	const getClosingShiftData = createResource({
		url: "pos_next.api.shifts.get_closing_shift_data",
		makeParams({ opening_shift }) {
			return { opening_shift };
		},
		auto: false,
	});

	// Submit closing shift
	const submitClosingShift = createResource({
		url: "pos_next.api.shifts.submit_closing_shift",
		makeParams({ closing_shift }) {
			return { closing_shift: JSON.stringify(closing_shift) };
		},
		onSuccess() {
			shiftState.value = {
				pos_opening_shift: null,
				pos_profile: null,
				company: null,
				isOpen: false,
				_initialElapsedMs: 0,
				_receivedAt: 0,
			};
			localStorage.removeItem("pos_shift_data");
		},
		onError(error) {
			console.error("Error submitting closing shift:", error);
		},
	});

	// Computed properties
	const hasOpenShift = computed(() => shiftState.value.isOpen);
	const currentShift = computed(() => shiftState.value.pos_opening_shift);
	const currentProfile = computed(() => shiftState.value.pos_profile);
	const currentCompany = computed(() => shiftState.value.company);

	return {
		// State
		shiftState,
		hasOpenShift,
		currentShift,
		currentProfile,
		currentCompany,

		// Resources
		checkOpeningShift,
		getOpeningDialogData,
		createOpeningShift,
		getClosingShiftData,
		submitClosingShift,
	};
}

export const SAMPLE_CALL_OUTCOMES = Object.freeze([
  {
    label: 'Response 1',
    note: 'FCR #1 — TEST-CUST-1001 status check',
    payload: {
      customer_number: 'TEST-CUST-1001',
      issue: 'APPOINTMENT_STATUS',
      timestamp: '2026-10-24T09:00:00+05:30',
      service: 'IN_CLINIC_CONSULTATION',
    },
  },
  {
    label: 'Response 2',
    note: 'Non-FCR #1 — First email for 2001/DIAGNOSTIC_CENTRE_CHANGE/LAB_TESTS on 2026-10-24',
    payload: {
      customer_number: 'TEST-CUST-2001',
      issue: 'DIAGNOSTIC_CENTRE_CHANGE',
      timestamp: '2026-10-24T23:58:00+05:30',
      service: 'LAB_TESTS',
    },
  },
  {
    label: 'Response 3',
    note: 'FCR #2 — Repeat FCR logged again',
    payload: {
      customer_number: 'TEST-CUST-1001',
      issue: 'APPOINTMENT_STATUS',
      timestamp: '2026-10-24T10:00:00+05:30',
      service: 'IN_CLINIC_CONSULTATION',
    },
  },
  {
    label: 'Response 4',
    note: 'Non-FCR #2 — Same-day repeat 90s later -> DUPLICATE_SUPPRESSED',
    payload: {
      customer_number: 'TEST-CUST-2001',
      issue: 'DIAGNOSTIC_CENTRE_CHANGE',
      timestamp: '2026-10-24T23:59:30+05:30',
      service: 'LAB_TESTS',
    },
  },
  {
    label: 'Response 5',
    note: 'FCR #3 — Third repeat FCR logged again',
    payload: {
      customer_number: 'TEST-CUST-1001',
      issue: 'APPOINTMENT_STATUS',
      timestamp: '2026-10-24T11:00:00+05:30',
      service: 'IN_CLINIC_CONSULTATION',
    },
  },
  {
    label: 'Response 6',
    note: 'Non-FCR #3 — Midnight IST rollover (2026-10-25) -> New email SENT',
    payload: {
      customer_number: 'TEST-CUST-2001',
      issue: 'DIAGNOSTIC_CENTRE_CHANGE',
      timestamp: '2026-10-25T00:00:00+05:30',
      service: 'LAB_TESTS',
    },
  },
  {
    label: 'Response 7',
    note: 'FCR #4 — Reschedule for LAB_TESTS',
    payload: {
      customer_number: 'TEST-CUST-1002',
      issue: 'APPOINTMENT_RESCHEDULE',
      timestamp: '2026-10-24T12:00:00+05:30',
      service: 'LAB_TESTS',
    },
  },
  {
    label: 'Response 8',
    note: 'Non-FCR #4 — Different issue (FACILITIES_COMPLAINT) -> Separate email SENT',
    payload: {
      customer_number: 'TEST-CUST-2001',
      issue: 'FACILITIES_COMPLAINT',
      timestamp: '2026-10-25T00:01:00+05:30',
      service: 'LAB_TESTS',
    },
  },
  {
    label: 'Response 9',
    note: 'FCR #5 — Reschedule for SURGERY',
    payload: {
      customer_number: 'TEST-CUST-1003',
      issue: 'APPOINTMENT_RESCHEDULE',
      timestamp: '2026-10-24T13:00:00+05:30',
      service: 'SURGERY',
    },
  },
  {
    label: 'Response 10',
    note: 'Non-FCR #5 — Different service (IN_CLINIC_CONSULTATION) -> Separate email SENT',
    payload: {
      customer_number: 'TEST-CUST-2001',
      issue: 'FACILITIES_COMPLAINT',
      timestamp: '2026-10-25T00:02:00+05:30',
      service: 'IN_CLINIC_CONSULTATION',
    },
  },
  {
    label: 'Response 11',
    note: 'Non-FCR #6 — HUMAN_AGENT_REQUEST for SURGERY -> Email SENT',
    payload: {
      customer_number: 'TEST-CUST-2002',
      issue: 'HUMAN_AGENT_REQUEST',
      timestamp: '2026-10-25T09:00:00+05:30',
      service: 'SURGERY',
    },
  },
  {
    label: 'Response 12',
    note: 'Non-FCR #7 — HUMAN_AGENT_REQUEST for ONLINE_CONSULTATION -> Email SENT',
    payload: {
      customer_number: 'TEST-CUST-2003',
      issue: 'HUMAN_AGENT_REQUEST',
      timestamp: '2026-10-25T10:00:00+05:30',
      service: 'ONLINE_CONSULTATION',
    },
  },
]);

export const EXPECTED_SAMPLE_SUMMARY = Object.freeze({
  totalCalls: 12,
  fcrRows: 5,
  nonFcrRows: 7,
  emailsSent: 6,
  duplicatesSuppressed: 1,
});

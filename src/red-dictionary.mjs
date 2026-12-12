// Source field names and mandatory classes: 17_DataDict. No workbook records.
export const redDictionary=[
  {
    "number": 1,
    "name": "Event ID",
    "required": "M",
    "mapping": "risk_event.code",
    "coverage": "MAPPED"
  },
  {
    "number": 2,
    "name": "Event Title",
    "required": "O",
    "mapping": "red_dossier.title",
    "coverage": "MAPPED"
  },
  {
    "number": 3,
    "name": "Event Description",
    "required": "M",
    "mapping": "red_dossier.description",
    "coverage": "MAPPED"
  },
  {
    "number": 4,
    "name": "Legal Entity",
    "required": "O",
    "mapping": "risk_event.entity_id",
    "coverage": "MAPPED"
  },
  {
    "number": 5,
    "name": "Org Unit ID",
    "required": "Sistem",
    "mapping": "business_process.org_id",
    "coverage": "MAPPED"
  },
  {
    "number": 6,
    "name": "Lokasi/Cabang",
    "required": "M",
    "mapping": "red_dossier.location",
    "coverage": "MAPPED"
  },
  {
    "number": 7,
    "name": "Produk",
    "required": "O",
    "mapping": "red_dossier.product",
    "coverage": "MAPPED"
  },
  {
    "number": 8,
    "name": "Process ID",
    "required": "M",
    "mapping": "red_dossier.process_id",
    "coverage": "MAPPED"
  },
  {
    "number": 9,
    "name": "AU ID",
    "required": "Sistem",
    "mapping": "business_process.au_id",
    "coverage": "MAPPED"
  },
  {
    "number": 10,
    "name": "Sistem/Aplikasi",
    "required": "M",
    "mapping": "red_dossier.application",
    "coverage": "MAPPED"
  },
  {
    "number": 11,
    "name": "Occurrence Date",
    "required": "M",
    "mapping": "risk_event.occurred_at",
    "coverage": "MAPPED"
  },
  {
    "number": 12,
    "name": "Discovery Date",
    "required": "M",
    "mapping": "red_dossier.discovered_at",
    "coverage": "MAPPED"
  },
  {
    "number": 13,
    "name": "Report Date",
    "required": "M",
    "mapping": "red_dossier.reported_at",
    "coverage": "MAPPED"
  },
  {
    "number": 14,
    "name": "Registration Date",
    "required": "M",
    "mapping": "risk_event.reported_at (pilot registration timestamp)",
    "coverage": "PARTIAL"
  },
  {
    "number": 15,
    "name": "Loss Recognition Date",
    "required": "C",
    "mapping": "red_dossier.loss_recognition_date",
    "coverage": "MAPPED"
  },
  {
    "number": 16,
    "name": "Event Type",
    "required": "M",
    "mapping": "risk_event.event_type",
    "coverage": "MAPPED"
  },
  {
    "number": 17,
    "name": "Event Flag",
    "required": "O",
    "mapping": "red_dossier.flags",
    "coverage": "MAPPED"
  },
  {
    "number": 18,
    "name": "Basel Event Type",
    "required": "M",
    "mapping": "red_dossier.basel_type",
    "coverage": "MAPPED"
  },
  {
    "number": 19,
    "name": "Primary Risk",
    "required": "M",
    "mapping": "approved risk taxonomy assignment",
    "coverage": "MAPPED"
  },
  {
    "number": 20,
    "name": "Secondary Risk",
    "required": "O",
    "mapping": "red_dossier.secondary_taxonomy_id",
    "coverage": "MAPPED"
  },
  {
    "number": 21,
    "name": "Risk ID",
    "required": "M",
    "mapping": "risk_event.risk_id",
    "coverage": "MAPPED"
  },
  {
    "number": 22,
    "name": "Root Cause Category",
    "required": "M",
    "mapping": "red_dossier.root_category",
    "coverage": "MAPPED"
  },
  {
    "number": 23,
    "name": "Root Cause Detail",
    "required": "M",
    "mapping": "incident_impact.root_cause",
    "coverage": "MAPPED"
  },
  {
    "number": 24,
    "name": "Failed Control ID",
    "required": "C",
    "mapping": "incident_impact.failed_control_id",
    "coverage": "MAPPED"
  },
  {
    "number": 25,
    "name": "Gross Loss (Rp jt)",
    "required": "C",
    "mapping": "risk_event.gross_idr; exact IDR",
    "coverage": "MAPPED"
  },
  {
    "number": 26,
    "name": "Recovery (Rp jt)",
    "required": "Sistem",
    "mapping": "incident_impact.loss_snapshot.recovery; historical",
    "coverage": "PARTIAL"
  },
  {
    "number": 27,
    "name": "Net Loss (Rp jt)",
    "required": "Sistem",
    "mapping": "incident_impact.loss_snapshot.net; historical",
    "coverage": "PARTIAL"
  },
  {
    "number": 28,
    "name": "Potential Loss (Rp jt)",
    "required": "M",
    "mapping": "risk_event.potential_idr; exact IDR",
    "coverage": "MAPPED"
  },
  {
    "number": 29,
    "name": "Non-Financial Impact",
    "required": "M",
    "mapping": "incident_impact.nonfinancial",
    "coverage": "MAPPED"
  },
  {
    "number": 30,
    "name": "Customers Affected",
    "required": "O",
    "mapping": "incident_impact.customers",
    "coverage": "MAPPED"
  },
  {
    "number": 31,
    "name": "Disruption Hours",
    "required": "M",
    "mapping": "incident_impact.disruption_minutes",
    "coverage": "MAPPED"
  },
  {
    "number": 32,
    "name": "Severity Level",
    "required": "Sistem",
    "mapping": "incident_impact.severity",
    "coverage": "MAPPED"
  },
  {
    "number": 33,
    "name": "Severity Label",
    "required": "Sistem",
    "mapping": "derived from severity",
    "coverage": "MAPPED"
  },
  {
    "number": 34,
    "name": "Regulatory Reporting Assessment",
    "required": "Sistem",
    "mapping": "red_dossier.assessment_required; compliance decision separate",
    "coverage": "MAPPED"
  },
  {
    "number": 35,
    "name": "Incident Owner",
    "required": "M",
    "mapping": "red_dossier.owner_ref",
    "coverage": "MAPPED"
  },
  {
    "number": 36,
    "name": "Action Plan ID",
    "required": "O",
    "mapping": "red_dossier.action_ref (reference only)",
    "coverage": "PARTIAL"
  },
  {
    "number": 37,
    "name": "Due Date",
    "required": "M",
    "mapping": "red_dossier.due_date",
    "coverage": "MAPPED"
  },
  {
    "number": 38,
    "name": "Status",
    "required": "M",
    "mapping": "red_dossier.status (dossier only; full incident lifecycle pending)",
    "coverage": "PARTIAL"
  },
  {
    "number": 39,
    "name": "Closure Date",
    "required": "O",
    "mapping": null,
    "coverage": "PENDING"
  },
  {
    "number": 40,
    "name": "Maker",
    "required": "O",
    "mapping": "red_dossier.maker_id",
    "coverage": "MAPPED"
  },
  {
    "number": 41,
    "name": "Checker",
    "required": "M",
    "mapping": "red_dossier.checker_id",
    "coverage": "MAPPED"
  },
  {
    "number": 42,
    "name": "Validation Status",
    "required": "O",
    "mapping": "red_dossier.status",
    "coverage": "MAPPED"
  },
  {
    "number": 43,
    "name": "Evidence Ref",
    "required": "O",
    "mapping": "red_dossier.evidence_ref",
    "coverage": "MAPPED"
  },
  {
    "number": 44,
    "name": "Confidentiality",
    "required": "M",
    "mapping": "red_dossier.confidentiality",
    "coverage": "MAPPED"
  },
  {
    "number": 45,
    "name": "Report Lag (days)",
    "required": "Sistem",
    "mapping": "red_dossier.report_lag_days",
    "coverage": "MAPPED"
  },
  {
    "number": 46,
    "name": "Timely Reported",
    "required": "Sistem",
    "mapping": "red_dossier.calendar_timely",
    "coverage": "MAPPED"
  },
  {
    "number": 47,
    "name": "Closure Days",
    "required": "Sistem",
    "mapping": null,
    "coverage": "PENDING"
  },
  {
    "number": 48,
    "name": "Overdue",
    "required": "Sistem",
    "mapping": null,
    "coverage": "PENDING"
  },
  {
    "number": 49,
    "name": "Recurring (12m)",
    "required": "Sistem",
    "mapping": "pending exact workbook title/process recurrence formula",
    "coverage": "PENDING"
  },
  {
    "number": 50,
    "name": "YearMonth",
    "required": "Sistem",
    "mapping": "derived from discovery (WIB)",
    "coverage": "MAPPED"
  },
  {
    "number": 51,
    "name": "LED Flag",
    "required": "Sistem",
    "mapping": "gross_idr > 0",
    "coverage": "MAPPED"
  },
  {
    "number": 52,
    "name": "Material Loss Flag",
    "required": "Sistem",
    "mapping": "net snapshot >= pilot threshold",
    "coverage": "PARTIAL"
  },
  {
    "number": 53,
    "name": "Within 12m",
    "required": "Sistem",
    "mapping": "pending fixed cut-off configuration",
    "coverage": "PENDING"
  }
];

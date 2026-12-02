// Hand-written mirrors of the backend response shapes (backend/lib/engine.py, lib/state.py, routers/*.py).
export type Mode = "simulation" | "live";
export type ZoneStatus = "ok" | "amber" | "critical" | "irrigating" | "nodata";
export type ActionKey = "irrigate_now" | "defer" | "no_need" | "monitor" | "insufficient" | "review";

export interface OodItem { feature: string; value: number; min: number; max: number }
export interface Alternative {
  delay_h: number; volume_l: number; before_vwc: number; predicted_delta: number; after_vwc: number;
  safe: boolean; adequate: boolean; supported: boolean; ood: OodItem[];
}
export interface Decision {
  zone: string; action: ActionKey; label: string; volume_l: number; delay_h: number; timing: string; reason: string; outcome: string;
  expected_after_vwc: number | null; model_used: boolean; can_execute: boolean; requires_review?: boolean;
  alternatives: Alternative[]; warnings: string[]; ood: OodItem[]; horizon_min: number; hours_until_need?: number;
  thresholds: { min_vwc: number; trigger_vwc: number; target_vwc: number; field_capacity_vwc: number; min_safe_vwc: number };
  experience_used: { id: string; volume_l: number; source_zone: string; verification: string } | null;
  reference_volume_l: number | null; avoided_l_estimate: number | null; status: ZoneStatus;
}
export interface ZoneState {
  source: "replay" | "live"; zone: string; issued_at: string; pre_vwc: number; sensor_age_min: number; sensor_valid: boolean;
  trend_vwc_h: number | null; hours_since_irrigation: number | null; forecast_et0_12h_mm: number | null; decision_id?: string;
  missing?: string[];
}
export interface Zone { id: string; name: string; state: ZoneState | null; decision: Decision }
export interface Verification {
  status: string; measured_after_vwc: number | null; basis: string; error?: number | null;
  evaluation?: { criteria: { name: string; pass: boolean }[]; passed: boolean };
}
export interface Run {
  id: string; zone_id: string; mode: Mode; status: string; target_l: number; delivered_l: number; flow_l_min: number;
  created_at: string; started_at?: string; ended_at?: string; duration_min?: number; sim_elapsed_min?: number; pre_vwc: number;
  expected_after_vwc: number | null; progress_basis: "simulated_flow" | "measured_flow"; shared_pump: boolean; sim_speed: number;
  verification?: Verification; verify_due_in_sim_min?: number; verify_due_at?: string; failure?: string; no_flow?: boolean;
  flow_l_min_measured?: number | null;
}
export interface Savings { status: "unavailable" | "simulated" | "measured"; message: string; baseline_l?: number; used_l?: number; saved_l?: number; saved_pct?: number }
export interface Water {
  budget_l: number; consumed_l: number; reserved_l: number; remaining_l: number; basis: string; measured: boolean;
  savings: Savings; avoided_events: number;
}
export interface Alert {
  key: string; title: string; severity: "critical" | "warning" | "info"; time: string; target: string; explanation: string;
  action: string; status: "active" | "acknowledged"; test?: boolean;
}
export interface HistoryItem { id: string; type: string; text: string; at: string; zone?: string }
export interface Experience {
  id: string; key: string; kind: "original" | "shared"; source_zone: string; beneficiary_zone: string; decision_id?: string;
  strategy: { delay_h: number; volume_l: number; duration_min: number }; initial_vwc: number; after_vwc: number | null;
  after_24h_vwc: number | null; min_24h_vwc?: number; conditions: { et0_12h_mm: number; trend_vwc_h: number; rain_3h_mm: number; hour: number };
  verification: string; basis: string; suitable: boolean; date: string; derived_from?: string;
  evaluation?: { criteria: { name: string; pass: boolean }[]; passed: boolean };
}
export interface ShareOffer { experience: Experience; target_zone: string; message: string }
export interface Dashboard {
  mode: Mode; physical_control_enabled: boolean; independent_valves: boolean;
  device: { connected: boolean; last_seen_s: number | null }; zones: Zone[];
  priority: { zone: string; name: string; reason: string } | null; run: Run | null; water: Water;
  alerts: Alert[]; alert_count: number; history: HistoryItem[]; share_offer: ShareOffer | null;
  replay: { index: number; total: number; issued_at: string }; sim_speed: number; horizon_min: number;
  pump: { flow_l_min: number };
  leaks: { id: string; zone_id: string | null; title: string }[];
}
export interface SimResult {
  zone_id: string; initial_vwc: number; before_vwc: number; after_vwc: number | null; volume_l: number; duration_min: number;
  delay_h: number; safe: boolean; ood: OodItem[]; points: { t_min: number; vwc: number; label: string }[]; horizon_min: number;
  recommendation: { action: ActionKey; label: string; volume_l: number; delay_h: number; after_vwc: number | null }; limitations: string[];
}
export interface ShareEval {
  experience: Experience; target_zone: string; target_state: { pre_vwc: number; issued_at: string };
  comparison: { name: string; source: number; target: number; unit: string; similar: boolean }[];
  expected_after_vwc: number | null; volume_l: number; ood: OodItem[]; criteria: { name: string; pass: boolean }[]; passed: boolean;
  target_needs_irrigation: boolean; current_recommendation: { label: string; volume_l: number }; potential_saving_l: number | null;
  limitations: string[];
}
export interface ReplayData { label: string; index: number; points: { i: number; t: string; a: number; b: number; a_action: string; b_action: string }[] }
export interface Settings {
  mode: Mode; replay_index: number; sim_speed: number; daily_budget_l: number; max_duration_min: number; max_volume_l: number;
  command_expiry_s: number; physical_control_enabled: boolean; independent_valves: boolean; tds_threshold_ppm: number | null; leak_flow_factor: number; overvolume_factor: number; alert_phones: string[]; water_price_sar_m3: number | null; sms_from_number: string; whatsapp_enabled: boolean; whatsapp_from: string; whatsapp_content_sid: string;
  baseline: { liters_per_day: number; source: string; note: string; set_at: string } | null; site_lat: number; site_lon: number;
  timezone: string; calibration: Record<string, string>; zones: Record<string, { name: string; plant: string; area_m2: number; root_depth_m: number }>;
}
export interface ModelInfo {
  model_type: string; hyperparameters: Record<string, number>; sklearn_version: string; target: string; horizon_min: number;
  n_features: number; features: string[]; training_ranges: Record<string, [number, number]>; split_counts: Record<string, number>;
  split_periods: Record<string, [string, string]>; validation_r2_selection_model: number;
  test_metrics: { r2: number; mae: number; rmse: number; mse: number }; baseline_mean_metrics: { r2: number; mae: number; rmse: number };
  audit: Record<string, number | boolean>; data_basis: string; feature_importance: { feature: string; importance: number }[];
  purpose: string; status: string; version: string; artifact: string; limitations: string[];
}
export interface ModelValidation {
  points: { actual: number; predicted: number; zone_id: string }[]; residual_hist: { bin: number; count: number }[];
  metrics: { r2: number; mae: number; rmse: number }; baseline: { r2: number; mae: number; rmse: number }; method: string;
}
export interface Report {
  days: number; total_l: number; by_mode: { simulation: number; live: number }; operations: number; avg_volume_l: number | null;
  avg_duration_min: number | null; time_in_range_pct: Record<string, number>; time_in_range_basis: string; postponements: HistoryItem[];
  predicted_vs_measured: { zone: string; expected: number | null; measured: number; basis: string; at: string }[]; experiences: number;
  abnormal: Run[]; baseline: Settings["baseline"]; savings: { baseline_l: number; used_l: number; saved_l: number; label: string } | null;
  zone_attribution_note: string; runs: Run[];
}
export interface Sensor { key: string; name: string; unit: string; value: number | boolean | null; last_update: string | null; status: string; quality: string; calibration: string }
export interface Devices { device_seen: string | null; sensors: Sensor[]; key_configured: boolean; mode: Mode; recent_commands: { id: string; type: string; status: string; created_at: string }[] }
export interface Inventory {
  datasets: { name: string; source: string; records: number; variables: number; classification: string; intended_use: string; date_range: [string, string] | null; missing: number | null; limitations?: string }[];
  checks: { check_ar: string; status: string; evidence_ar: string }[]; sources: { source_id: string; title: string; limitations: string }[]; notebook: string;
}
export interface ImportPreview {
  filename: string; rows: number; columns: string[]; sample: Record<string, string>[]; suggested_mapping: Record<string, string>;
  fields: Record<string, string>; classes: Record<string, string>; issues: string[]; unit_note: string | null; missing: Record<string, number>; duplicates_in_file: number;
}
export interface ImportRecord { id: string; filename: string; rows: number; imported: number; skipped_duplicates: number; classification: string; zone: string | null; at: string; note: string; issues: string[] }
export interface WeeklyDay { date: string; Z01_l: number; Z02_l: number }
export interface Weekly {
  mode: Mode; days: WeeklyDay[]; totals: Record<"Z01" | "Z02", { water_l: number }>;
  water_basis: string; zone_note: string; price_sar_m3: number | null; cost_basis: string | null;
  costs: { days: { date: string; Z01_sar: number; Z02_sar: number }[]; totals: Record<"Z01" | "Z02", number> } | null;
}
export interface Notification { id: string; kind: "leak" | "test"; ref: string | null; to: string; channel?: "sms" | "whatsapp"; status: "sent" | "failed" | "not_configured"; detail: string; body: string; at: string }
export interface Notifications { configured: boolean; sender_source: "settings" | "secret" | "none"; whatsapp_sender: string; whatsapp_sandbox: boolean; items: Notification[] }
export interface Leak {
  id: string; type: "flow_pump_off" | "flow_no_run" | "high_flow" | "over_volume"; title: string; explanation: string;
  zone_id: string | null; target: string; run_id: string | null; flow_l_min: number; auto_stop: boolean; stop_command_id: string;
  at: string; resolved: boolean; resolved_at?: string; note?: string;
}

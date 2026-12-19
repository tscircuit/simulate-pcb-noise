import { expect, test } from "bun:test"
import { analyzeEye } from "../lib/eye"
import { compileSource } from "../lib/sources"
import { interpolateWaveform, type Waveform } from "../lib/waveform"

const hash = "a".repeat(64)

test("interpolateWaveform preserves constant plateaus and stays within sample bounds", () => {
  const waveform: Waveform = {
    format: "simulation_pcb_noise_waveform_json_v1",
    run_id: "interp-bounds",
    observation_name: "v",
    unit: "V",
    variant: "total",
    time: { kind: "explicit", times_s: [0, 1, 2] },
    values: [0.7, 0.7, 1.8],
    valid_intervals_s: [{ start_s: 0, end_s: 2 }],
    bandwidth_hz: 1e9,
    input_sha256: hash,
    source_sha256: hash,
    full_resolution: true,
  }
  const value = interpolateWaveform(waveform, 0.20312499999998707)
  expect(value).toBe(0.7)
  expect(value).toBeGreaterThanOrEqual(0.7)
  expect(value).toBeLessThanOrEqual(0.7)
})

test("analyzeEye retains all eye samples without negative bin indices when plateau voltage rounds below minVoltage", () => {
  const ui = 1e-9
  const source = compileSource({
    kind: "prbs",
    order: 7,
    baud_rate_hz: 1 / ui,
    low_voltage_v: 0.7,
    high_voltage_v: 1.8,
    rise_time_s: 1e-10,
    fall_time_s: 1e-10,
    edge_time_convention: "10_90",
    seed: 1,
    algorithm: "lfsr_fibonacci",
    algorithm_version: "1",
  })
  const step = ui / 100
  const count = 80 * 100 + 1
  const values = Array.from({ length: count }, (_, i) => source.valueAt(i * step))
  const waveform: Waveform = {
    format: "simulation_pcb_noise_waveform_json_v1",
    run_id: "eye-bounds",
    observation_name: "v",
    unit: "V",
    variant: "total",
    time: { kind: "uniform", start_s: 0, step_s: step, count },
    values,
    valid_intervals_s: [{ start_s: 0, end_s: (count - 1) * step }],
    bandwidth_hz: 10e9,
    input_sha256: hash,
    source_sha256: hash,
    full_resolution: true,
  }

  const result = analyzeEye(waveform, {
    signal_kind: "active_nrz",
    rise_time_s: 1e-10,
    threshold_v: 1.25,
    timing: {
      kind: "known_ui",
      unit_interval_s: ui,
      epoch_s: 0,
      sample_offset_s: ui / 2,
    },
    waveform_sha256: hash,
    timing_sha256: hash,
  })

  expect(result.status).toBe("eye_available")
  if (result.status !== "eye_available") return

  const totalCount = result.eye.counts.reduce((sum, entry) => sum + entry, 0)
  expect(totalCount).toBe(result.eye.complete_window_count * result.eye.time_bins)

  const negativeKeys = Object.keys(result.eye.counts).filter((key) => Number(key) < 0)
  expect(negativeKeys).toEqual([])
})

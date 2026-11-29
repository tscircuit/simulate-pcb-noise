import { expect, test } from "bun:test"
import { buildCoupledLineModel } from "../lib/geometry"

function buildCoupledFixture(pourRecord: Record<string, unknown>) {
  const records: Record<string, unknown>[] = [
    {
      type: "pcb_board",
      pcb_board_id: "board",
      center: { x: 0, y: 0 },
      width: 24,
      height: 5,
      num_layers: 2,
      thickness: 0.27,
      stackup: {
        source: "specified",
        layers: [
          {
            type: "copper",
            layer: "top",
            thickness_mm: 0.035,
            conductivity_s_per_m: 5.8e7,
          },
          {
            type: "dielectric",
            thickness_mm: 0.2,
            dielectric_constant: 4.2,
            dielectric_constant_frequency_hz: 1e9,
            dielectric_loss_tangent: 0,
            dielectric_loss_tangent_frequency_hz: 1e9,
          },
          {
            type: "copper",
            layer: "bottom",
            thickness_mm: 0.035,
            conductivity_s_per_m: 5.8e7,
          },
        ],
      },
    },
    { type: "source_net", source_net_id: "gnd", is_ground: true },
    pourRecord,
  ]
  const ports: Record<string, unknown>[] = []
  const sources: Record<string, unknown>[] = []
  const terminations: Record<string, unknown>[] = []

  for (let line = 0; line < 2; line++) {
    const y = line ? 0.3 : -0.3
    for (let side = 0; side < 2; side++) {
      const name = `p${line}${side}`
      const x = side ? 10 : -10
      const groundY = y + 1
      for (const [suffix, layer, py] of [
        ["", "top", y],
        ["g", "bottom", groundY],
      ] as const) {
        records.push({
          type: "source_port",
          source_port_id: `s${name}${suffix}`,
          name: `${name}${suffix}`,
        })
        records.push({
          type: "pcb_port",
          pcb_port_id: `${name}${suffix}`,
          source_port_id: `s${name}${suffix}`,
          x,
          y: py,
          layers: [layer],
        })
        records.push({
          type: "pcb_smtpad",
          pcb_smtpad_id: `pad${name}${suffix}`,
          pcb_port_id: `${name}${suffix}`,
          layer,
          shape: "rect",
          x,
          y: py,
          width: 0.3,
          height: 0.3,
        })
      }
      records.push({
        type: "source_trace",
        source_trace_id: `g${name}`,
        connected_source_port_ids: [`s${name}g`],
        connected_source_net_ids: ["gnd"],
      })
      ports.push({
        name,
        signal_contact: {
          contact_type: "pcb_port",
          pcb_port_id: name,
          x,
          y,
          layer: "top",
        },
        reference_contact: {
          contact_type: "pcb_port",
          pcb_port_id: `${name}g`,
          x,
          y: groundY,
          layer: "bottom",
        },
      })
      if (!side) {
        sources.push({
          name: `source${line}`,
          port_name: name,
          role: line ? "victim" : "aggressor",
          source_model: { kind: "thevenin", resistance_ohms: 50 },
          waveform: { kind: "dc", voltage_v: 0 },
        })
      } else {
        terminations.push({
          name: `load${line}`,
          port_name: name,
          model: { kind: "resistor", resistance_ohms: 50, bias_voltage_v: 0 },
        })
      }
    }
    records.push({
      type: "source_trace",
      source_trace_id: `trace${line}`,
      connected_source_port_ids: [`sp${line}0`, `sp${line}1`],
      connected_source_net_ids: [],
    })
    records.push({
      type: "pcb_trace",
      pcb_trace_id: `pcbtrace${line}`,
      source_trace_id: `trace${line}`,
      route: [
        { route_type: "wire", x: -10, y, width: 0.3, layer: "top" },
        { route_type: "wire", x: 10, y, width: 0.3, layer: "top" },
      ],
    })
  }

  const config = {
    type: "simulation_pcb_noise_configuration",
    simulation_pcb_noise_configuration_id: "config",
    simulation_experiment_id: "experiment",
    pcb_board_id: "board",
    duration_s: 64e-9,
    sample_interval_s: 20e-12,
    ports,
    sources,
    terminations,
    observations: ports.map((p) => ({
      name: p.name,
      port_name: p.name,
      quantity: "voltage",
    })),
  }

  return { records, config }
}

test("rejects zero-area retraced 4-vertex L-polyline ground pours and accepts 90/180-rotated rect ground pours", () => {
  const zeroAreaBrep = buildCoupledFixture({
    type: "pcb_copper_pour",
    pcb_copper_pour_id: "plane",
    source_net_id: "gnd",
    layer: "bottom",
    shape: "brep",
    brep_shape: {
      outer_ring: {
        vertices: [
          { x: -12, y: -2.5 },
          { x: 12, y: -2.5 },
          { x: -12, y: -2.5 },
          { x: -12, y: 2.5 },
        ],
      },
      inner_rings: [],
    },
  })
  const rejectedReport = buildCoupledLineModel(
    zeroAreaBrep.records,
    zeroAreaBrep.config,
  )
  expect(rejectedReport.status).toBe("unsupported")
  expect(rejectedReport.issues[0]?.code).toBe("unsupported_geometry")

  const rotated90Rect = buildCoupledFixture({
    type: "pcb_copper_pour",
    pcb_copper_pour_id: "plane",
    source_net_id: "gnd",
    layer: "bottom",
    shape: "rect",
    center: { x: 0, y: 0 },
    width: 5,
    height: 24,
    rotation: 90,
  })
  expect(
    buildCoupledLineModel(rotated90Rect.records, rotated90Rect.config).status,
  ).toBe("complete")

  const rotated180FloatRect = buildCoupledFixture({
    type: "pcb_copper_pour",
    pcb_copper_pour_id: "plane",
    source_net_id: "gnd",
    layer: "bottom",
    shape: "rect",
    center: { x: 0, y: 0 },
    width: 24,
    height: 5,
    rotation: 180 - 1e-9,
  })
  expect(
    buildCoupledLineModel(
      rotated180FloatRect.records,
      rotated180FloatRect.config,
    ).status,
  ).toBe("complete")
})

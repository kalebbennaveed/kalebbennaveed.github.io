const stages = [
  ["MPPI", "planner_ms"],
  ["Candidate generation", "candidate_generation_ms"],
  ["Reachable-set propagation", "reachable_tubes_ms"],
  ["Tube clearance checks", "geometry_checks_ms"],
  ["Selection and dispatch", "selection_and_dispatch_ms"],
  ["Total", "total_ms"],
];

export function timedStages(verified, campaign = false, postMission = false, pace = false) {
  if (campaign) {
    const tracked = verified ? [
      ["Observation updates", "observation_ms"],
      ["Mission candidate checks and selection", "mission_ms"],
    ] : [];
    if (postMission) tracked.push([pace ? "Local MPPI, verification and selection" : "Exploration and decision overhead", "post_mission_ms"]);
    return [["Mission MPPI", "planner_ms"], ...tracked,
      [postMission || !verified ? "Other planning and dispatch" : "Remaining search and dispatch", "remaining_ms"], stages[5]];
  }
  return verified ? stages : [stages[0], stages[4], stages[5]];
}

export function renderPairedProfile(record, pair) {
  const panel = document.getElementById("profile-paired");
  panel.hidden = true;
  if (record.variant !== "method-1" || !pair?.generated_at ||
      pair.generated_at !== record.recording_info?.generated_at) return;
  const layouts = {
    mapped: "in a compiled loop",
    sharded: "on six logical CPU devices, one full trajectory per device",
    batched: "in one dense batch",
    dense: "in one dense batch",
  };
  const layout = layouts[pair.layout];
  if (record.recording_info.tube_layout && layouts[record.recording_info.tube_layout] !== layout) return;
  if (pair.layout === "sharded" && (pair.tube_device_count !== 6 || record.recording_info.tube_device_count !== 6)) return;
  if (pair.history_kernel && pair.history_kernel !== record.recording_info.history_kernel) return;
  const stages = [["Complete planning update", pair.original_median_ms, pair.published_median_ms]];
  const plannerDevices = pair.planner_device_count;
  if (plannerDevices) {
    if (plannerDevices !== record.recording_info.planner_device_count || !pair.reference_planner_devices) return;
    stages.push(["MPPI search", pair.original_planner_median_ms, pair.published_planner_median_ms]);
  }
  stages.push(["Reachable-set propagation", pair.original_tube_median_ms, pair.published_tube_median_ms]);
  if (!layout || !stages.every(([, before, after]) =>
      Number.isFinite(before) && before > 0 && Number.isFinite(after) && after > 0)) return;
  const period = pair.benchmark_date ? pair.benchmark_date + " paired runs. " : "";
  const setup = pair.history_kernel
    ? "Both planners score MPPI trajectories on three CPU devices and verify six complete tubes. The published solver uses ARM64 history projection and reuses velocity projections across residual thresholds."
    : plannerDevices
    ? `The reference MPPI planner scores samples on ${pair.reference_planner_devices} device, and the published planner uses ${plannerDevices}. For the residual bound, the published solver computes the three acceleration outputs and a single representative zero output. Both versions propagate six full candidate tubes on six logical CPU devices.`
    : `The published solver propagates all six candidates ${layout}.`;
  document.getElementById("profile-layout").textContent = period + setup;
  const download = document.getElementById("profile-paired-download");
  download.hidden = !plannerDevices;
  download.href = pair.history_kernel ? download.dataset.acceleratedHref : download.dataset.plannerHref;
  document.getElementById("profile-before-label").textContent = pair.baseline_label || "Original";
  document.getElementById("profile-after-label").textContent = pair.published_label || "Published";
  document.getElementById("profile-paired-stages").replaceChildren(...stages.map(([label, before, after]) => {
    const row = document.createElement("tr");
    const stage = document.createElement("th");
    stage.scope = "row";
    stage.textContent = label;
    row.append(stage);
    for (const text of [`${before.toFixed(1)} ms`, `${after.toFixed(1)} ms`, `${(before / after).toFixed(2)}×`]) {
      const cell = document.createElement("td");
      cell.textContent = text;
      row.append(cell);
    }
    return row;
  }));
  panel.hidden = false;
}

function quantile(sorted, fraction) {
  const index = (sorted.length - 1) * fraction;
  const lower = Math.floor(index);
  return sorted[lower] + (index - lower) * (sorted[Math.ceil(index)] - sorted[lower]);
}

export function renderComputeProfile(record, course, variant) {
  const { epochs, recording_info: info } = record;
  const first = epochs[0];
  const rest = epochs.slice(1);
  const total = rest.reduce((sum, epoch) => sum + epoch.computation.total_ms, 0);
  // Older DevQuad exports omit schedule metadata. The three settings below
  // are shared by the twelve archived course configurations.
  const settings = info?.schedule ?? (record.profile === "devquad"
    ? { iterations: 3, samples: 256, integration_step: 0.001 }
    : {});
  const period = settings.update_period ?? (rest.length ? rest[0].time - first.time : null);
  const periodMs = period * 1000;
  const date = info?.generated_at?.slice(0, 10);
  const provenance = [date && `${date} UTC`, info?.devices?.join(", ") || info?.backend].filter(Boolean);
  const get = (id) => document.getElementById(id);

  get("profile-source").textContent = `${course} · ${variant} · ${epochs.length} planning updates` +
    (provenance.length ? ` · recorded ${provenance.join(" on ")}` : "");
  if (period > 0 && rest.length) {
    const misses = rest.filter((epoch) => epoch.computation.total_ms > periodMs).length;
    get("profile-deadlines").textContent =
      `${misses} of ${rest.length} updates after the first exceeded the ${periodMs.toFixed(0)} ms planning period.`;
  } else {
    get("profile-deadlines").textContent = "This recording contains only the initial update.";
  }

  const postMission = Number.isFinite(first.computation.post_mission_ms);
  const rows = timedStages(record.gatekeeper_enabled, record.campaign, postMission, record.pace).map(([label, key]) => {
    const times = rest.map((epoch) => epoch.computation[key]).sort((a, b) => a - b);
    const sum = times.reduce((a, b) => a + b, 0);
    const values = times.length
      ? [sum / times.length, quantile(times, 0.5), quantile(times, 0.95), times.at(-1)]
      : [null, null, null, null];
    const row = document.createElement("tr");
    const stage = document.createElement("th");
    stage.scope = "row";
    stage.textContent = label;
    row.append(stage);
    for (const ms of [first.computation[key], ...values]) {
      const cell = document.createElement("td");
      cell.textContent = Number.isFinite(ms) ? ms.toFixed(2) : "—";
      row.append(cell);
    }
    const share = document.createElement("td");
    share.textContent = total > 0 ? `${(100 * sum / total).toFixed(1)}%` : "—";
    row.append(share);
    return row;
  });
  get("profile-stages").replaceChildren(...rows);

  const schedule = [];
  if (period > 0) schedule.push(`The planner runs at ${1 / period} Hz in simulated time.`);
  if (settings.iterations && settings.samples) {
    schedule.push(`Each ${record.pace ? "mission or local search" : "update"} uses ${settings.iterations} MPPI sampling iterations of ${settings.samples} velocity sequences each.`);
  }
  if (record.pace) {
    const local = epochs.filter(e => e.prefix_valid);
    const checked = local.reduce((sum,e) => sum + e.prefix_passed.length, 0);
    schedule.push("Both controllers also run local MPPI after startup. This flight used " + local.length +
      " local searches and checked " + checked.toLocaleString("en-US") + " additional candidate tubes.");
  } else if (record.campaign && record.gatekeeper_enabled) {
    const count = epochs.filter(e => e.tried_probe).length;
    const checks = epochs.filter(e => e.passing_paces != null).length;
    schedule.push(checks ? "Safety checks also evaluated slower mission schedules at " + checks + " updates."
      : "The mission search and safety checks can also test slower schedules.");
    if (record.variant === "active") {
      schedule.push("Additional MPPI searches for information ran at " + count + " updates." +
        (postMission ? " Exploration and decision overhead includes probe checks and final selection."
          : " Their search and verification times are included in the remaining time."));
    }
  } else if (record.gatekeeper_enabled) {
    const count = epochs.reduce((sum, e) => sum + e.candidates.length, 0);
    schedule.push(`Gatekeeper propagates and checks ${count.toLocaleString("en-US")} candidate tubes across this recording.`);
  }
  const step = record.campaign ? record.settings.step : record.dt;
  schedule.push(`The neural controller runs at ${1 / record.control_period} Hz. The prediction step is ${step * 1000} ms.`);
  if (settings.integration_step) schedule.push(`Ground truth is integrated every ${settings.integration_step * 1000} ms.`);
  get("profile-schedule").textContent = schedule.join(" ");

  const runtime = info?.runtime;
  const refinement = get("profile-refinement");
  refinement.hidden = record.campaign || !(runtime && record.gatekeeper_enabled);
  refinement.textContent = refinement.hidden ? "" :
    "The optimized solver uses the Picard image from the enclosure check for the first remainder refinement. Reuse saves one dynamics evaluation per reachable-set step.";
  get("profile-runtime").hidden = !runtime;
  if (!runtime) return;
  get("profile-runtime-description").textContent =
    `The flight loop took ${runtime.flight_s.toFixed(1)} s of wall time for ${record.metrics.duration.toFixed(2)} s of simulated flight and ${runtime.executed_control_periods} executed control periods. Replay export follows the flight loop.`;
  get("profile-runtime-stages").replaceChildren(...[
    ["Planning, including the first update", runtime.planning_s],
    ["Ground-truth integration and transfer", runtime.truth_integration_s],
    [record.campaign ? "Recording replay geometry" : "Writing per-update archives", runtime.epoch_archive_s],
    ["Evaluating residual diagnostics", runtime.residual_diagnostics_s],
    ["Setup and other bookkeeping", runtime.setup_and_other_bookkeeping_s],
  ].flatMap(([label, seconds]) => {
    const term = document.createElement("dt"), value = document.createElement("dd");
    term.textContent = label;
    value.textContent = `${seconds.toFixed(2)} s`;
    return [term, value];
  }));
}

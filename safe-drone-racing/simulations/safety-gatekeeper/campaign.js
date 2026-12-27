import {paceModes} from "./pace.js?v=pace-1";

// These flights share one kinematic target. The matched-model flight is a
// controller diagnostic and must never substitute for that target.
export const campaignModes = {
  active: {
    number: 5, label: "Active MPPI", subtitle: "Safe tracking and exploration",
    description: "After one survey lap, a second MPPI search looks for maneuvers that reduce model uncertainty where tracking is difficult. Each proposed maneuver includes its own backup.",
    observe: "Jump to a probe to compare the mission and exploratory paths. The drone can practice a requested velocity elsewhere on the course.",
  },
  passive: {
    number: 4, label: "Passive learning", subtitle: "Safe tracking and online updates",
    description: "The controller learns from measurements along the trajectory it flies. It uses the same safety checks as active MPPI and never plans a maneuver specifically to learn.",
    observe: "Compare the same seed and lap with active MPPI. Both controllers start with the same model and receive measurements at 20 Hz.",
  },
  safety: {
    number: 3, label: "Safety only", subtitle: "Safe tracking with a fixed model",
    description: "The planner tracks the fast target using the original residual predictor and fixed uncertainty bounds. Gatekeeper can shorten a racing segment or switch to backup immediately.",
    observe: "The residual predictor and its bounds stay fixed throughout the flight.",
  },
  mismatch: {
    number: 2, label: "Model mismatch", subtitle: "Unfiltered MPPI with model error",
    description: "MPPI uses the fixed predictor. The simulated plant follows different residual dynamics. The controller executes its reference directly without Gatekeeper.",
    observe: "The simulation stops at the first recorded terminal event. A missed gate or expired reference is reported separately from contact.",
  },
  nominal: {
    number: 1, label: "Matched model", subtitle: "Unfiltered MPPI with matching dynamics",
    description: "The planner and plant use the same residual predictor. This flight shows how the controller tracks the target when that model is correct.",
    observe: "The target time comes from the planner’s periodic trajectory. The matched-model drone still starts from rest and has its own measured lap times.",
  },
};

const stops = {
  completed: "Completed",
  commitment_expired: "Reference expired",
  planner_no_feasible_solution: "No feasible MPPI plan",
  collision_or_boundary: "Contact or boundary violation",
  missed_gate: "Missed gate",
  containment_failure: "Containment failure",
  startup_certificate_failed: "Initial backup failed verification",
};
export function outcomeLabel(status, pace = false) {
  if (pace && status === "collision_or_boundary") return "Gate contact or invalid state";
  return stops[status] ?? status.replaceAll("_", " ");
}

// "long" without an explicit attempt is the original shared entry point.
// "archive" and old attempt links keep the full 125 s recordings.
export function requestedRecording(params, archivedModes) {
  const run = params.get("run");
  const set = run === "archive" || (run === "long" && params.has("attempt"))
    ? "long" : run === "benchmark" ? "benchmark" : run === "pace" ? "pace" : "campaign";
  const modes = set === "pace" ? paceModes : set === "campaign" ? campaignModes : archivedModes;
  const n = Number(params.get("scenario"));
  const variant = Object.keys(modes).find(key => modes[key].number === n)
    ?? (set === "campaign" || set === "pace" ? "active" : "method-1");
  const key = set === "campaign" || set === "pace" ? "seed" : "attempt";
  return {set, variant, seed:params.has(key) ? Number(params.get(key)) : undefined};
}

export async function decodeCampaign(bytes, entry) {
  if (entry.replay_sha256 && globalThis.crypto?.subtle) {
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const hash = Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2,"0")).join("");
    if (hash !== entry.replay_sha256) throw Error("Replay bytes differ from the recording index.");
  }
  const raw = JSON.parse(new TextDecoder().decode(bytes));
  if (raw.seed !== entry.seed || raw.variant !== entry.variant ||
      raw.reference_sha256 !== entry.reference_sha256 ||
      (entry.selector === "pace") !== (raw.selector === "pace") || Boolean(entry.gate_only) !== Boolean(raw.gate_only) ||
      (entry.recording_sha256 && raw.recording_sha256 !== entry.recording_sha256) ||
      raw.status !== entry.status || raw.metrics.duration !== entry.metrics.duration ||
      raw.laps.length !== entry.laps.length || raw.laps.some((t,i) => t !== entry.laps[i]))
    throw Error("Recording does not match this course, mode, seed or lap history.");
  return raw;
}

export function campaignIndex(manifest, seed, pace = false) {
  const seeds = [...new Set(manifest.recordings.map(r => r.seed))].sort((a, b) => a - b);
  if (!seeds.length) throw Error("No simulation recordings available for this track.");
  const selectedSeed = seed ?? seeds[0];
  if (!seeds.includes(selectedSeed)) throw Error("No recording for MPPI seed " + selectedSeed + " on this track.");
  const rows = manifest.recordings.filter(r => r.seed === selectedSeed);
  const byMode = new Map(rows.map(r => [r.variant, r]));
  if (pace && (rows.length !== 2 || !byMode.has("active") || !byMode.has("passive") ||
      rows.some(r => r.selector !== "pace" || !r.gate_only)))
    throw Error("Expected a paired gate-only pace trial for this seed.");
  if (!pace && rows.some(r => r.selector === "pace" || r.gate_only))
    throw Error("The original campaign cannot contain gate-only trials.");
  if (byMode.size !== rows.length || rows.some(r => !Object.hasOwn(campaignModes, r.variant) ||
      r.target_s !== rows[0].target_s || r.reference_sha256 !== rows[0].reference_sha256))
    throw Error("Inconsistent campaign scenario index.");
  return {seed: selectedSeed, seeds, entries: Object.keys(campaignModes).map(m => byMode.get(m)).filter(Boolean)};
}

export function matchedLaps(entries) {
  const active = entries.find(e => e.variant === "active");
  const passive = entries.find(e => e.variant === "passive");
  if (!active || !passive || active.seed !== passive.seed || active.reference_sha256 !== passive.reference_sha256) return null;
  const end = Math.min(active.laps.length, passive.laps.length);
  if (end < 2) return null;
  const mean = row => row.laps.slice(1, end).reduce((s, x) => s + x, 0) / (end - 1);
  const a = mean(active), p = mean(passive);
  return {end, active: a, passive:p, saved:p - a, savedPct:100 * (p - a) / p, gap:a - active.target_s};
}

export function completedAt(events, time) {
  let lo = 0, hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (events[mid][0] <= time + 1e-8) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function flightPhase(e, time) {
  if (!e.commitment) return "No commitment";
  if (e.commitment.switch_seconds == null) return "Direct tracking";
  if (time >= e.commitment.start_time + e.commitment.switch_seconds - 1e-8) return "Backup";
  if (e.selector === "pace") return e.commitment.probe ? "Information-weighted plan" : "Mission tracking";
  if (e.commitment.probe) return "Information gathering";
  return e.survey && e.decision === "survey_lap" ? "Survey lap" : "Mission tracking";
}

// Label the elapsed interval by the commitment in force at its left endpoint.
// A new decision at the right endpoint affects the following segment.
export function executedProbeSegments(record) {
  let j = 0;
  return record.samples.slice(0,-1).map(sample => {
    while (record.epochs[j+1]?.time <= sample.time + 1e-8) j++;
    const phase = flightPhase(record.epochs[j], sample.time);
    return phase === "Information gathering" || phase === "Information-weighted plan";
  });
}

export function sweepBounds(boxes, start, step) {
  return boxes.map((box, i) => ({
    start_time:start + step * i, end_time:start + step * (i+1),
    center:box.slice(0,3).map((lo, k) => (lo + box[k+3])/2),
    radius:box.slice(0,3).map((lo, k) => (box[k+3] - lo)/2),
  }));
}

// The cyan and violet paths meet at the recorded switch. A retained plan
// keeps its original clock, even when a scrub jumps straight into backup.
export function decisionPaths(record, epoch) {
  const c = epoch.commitment;
  if (!c) return {nominal:epoch.nominal};
  const first = Math.max(0, Math.round((epoch.time - c.start_time) / record.dt));
  const split = c.switch_seconds == null ? c.points.length : Math.round(c.switch_seconds / record.dt);
  const mission = c.probe ? record.epochs[c.source_epoch].mission : null;
  return {
    nominal:epoch.nominal, mission:mission?.slice(first),
    primary:c.points.slice(first, split+1), backup:c.points.slice(Math.max(first, split)),
    swept:c.boxes ? sweepBounds(c.boxes, c.start_time, record.dt).slice(first) : undefined,
  };
}

export function campaignRecord(data, manifest) {
  const {settings, poses, events, epochs, metrics, variant, seed, status, runtime} = data;
  const filtered = ["active", "passive", "safety"].includes(variant);
  const samples = poses.map(([time, ...state]) => ({
    time, state, speed:Math.hypot(...state.slice(3, 6)), gates:completedAt(events, time),
  }));
  const {period:dt, horizon} = settings;
  const updates = epochs.map((e, i) => {
    // Use the original time base when no new schedule was installed.
    const src = epochs[e.source_epoch];
    if ((e.source_epoch !== -1 && (!src || src.source_epoch !== e.source_epoch)) ||
        (e.source_epoch !== i && (e.source_epoch !== (epochs[i-1]?.source_epoch ?? -1) ||
          e.points || e.boxes || (src && (src.switch_s !== e.switch_s || src.index !== e.index)))))
      throw Error("Invalid source for retained plan");
    const commitment = src ? {
      source_epoch:e.source_epoch, start_time:src.time, points:src.points, boxes:src.boxes,
      probe:src.source === "explore", switch_seconds:src.switch_s, retained:e.source_epoch !== i,
    } : null;
    const computation = {total_ms:e.total_ms, planner_ms:e.planner_ms};
    if (filtered) {
      computation.observation_ms = e.observation_ms;
      computation.mission_ms = e.mission_ms;
    }
    if (filtered && Number.isFinite(e.decision_ms))
      computation.post_mission_ms = e.decision_ms - e.observation_ms - e.mission_ms;
    computation.remaining_ms = e.total_ms - e.planner_ms - (e.observation_ms || 0) - (e.mission_ms || 0) -
      (computation.post_mission_ms || 0);
    return {...e, commitment, computation};
  });
  const pace = data.selector === "pace" && data.gate_only === true;
  const label = outcomeLabel(status, pace);
  return {
    ...data, campaign:true, pace, audited:manifest.audited === true,
    track:manifest.track, epochs:updates, samples, dt, horizon,
    control_period:dt, gatekeeper_enabled:filtered, collision_model:{radius:settings.body_radius},
    outcome:{label, time:metrics.duration, position:status === "collision_or_boundary" ? samples.at(-1).state.slice(0,3) : null},
    recording_info:{planner_seed:seed, runtime, schedule:{
      update_period:data.period, integration_step:data.integration_step, samples:settings.samples, iterations:settings.iterations,
    }},
  };
}

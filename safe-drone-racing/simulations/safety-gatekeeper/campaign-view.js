import {campaignModes, matchedLaps, completedAt, flightPhase, outcomeLabel} from "./campaign.js?v=pace-1";
import {paceModes, paceDecision} from "./pace.js?v=pace-1";

const $ = name => document.getElementById(name);
const num = (n, digits=2) => Number.isFinite(n) ? n.toFixed(digits) : "—";
function element(tag, text = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}
const reasons = {
  survey_lap:"The controller is measuring tracking deficits on the first lap.",
  positive_information_value:"The verified probe’s predicted benefit exceeded its extra mission cost.",
  complete_verified_prefix:"The controller kept the reserved probe. It skipped the slower mission alternatives and a new probe search.",
  retained_certificate:"No new mission plan qualified, so the planner skipped the probe search.",
  no_reducible_target:"The remaining uncertainty was too small to justify a search.",
  no_incremental_gain:"The proposal offered too little additional information over the mission.",
  no_verified_probe:"None of the proposed exploratory maneuvers passed the safety checks.",
  insufficient_net_value:"No safe proposal met the information and cost thresholds.",
  invalid_baseline_cost:"The planner could not evaluate the mission cost, so it skipped exploration.",
  learning_disabled:"",
};

export function configureCampaign(enabled, environment, seed, pace = false) {
  document.body.classList.toggle("pace", pace);
  $("pace-scope").hidden = !pace;
  $("pace-method").hidden = !pace;
  $("campaign-query-caption").hidden = pace;
  $("pace-query-caption").hidden = !pace;
  $("probe-trail-label").textContent = pace ? "Information-weighted prefix" : "Flown probe";
  $("next-probe").textContent = pace ? "Next information choice" : "Next probe";
  document.body.classList.toggle("campaign", enabled);
  $("query-chart").hidden = true;
  $("campaign-link").hidden = enabled;
  const link = new URL(location.href);
  link.search = new URLSearchParams({run:"campaign", environment, scenario:5, seed:seed ?? 71});
  link.hash = "";
  $("campaign-link").href = link;
  $("campaign-summary").hidden = !enabled;
  $("campaign-sections").hidden = !enabled;
  $("show-locator-control").hidden = !enabled;
  $("campaign-laps").hidden = !enabled;
  $("campaign-decision").hidden = !enabled;
  $("campaign-method").hidden = !enabled || pace;
  $("campaign-clock").hidden = !enabled;
  $("legacy-comparison").hidden = enabled;
  $("legacy-method").hidden = enabled;
  $("mppi-profile").hidden = enabled;
  $("show-mission-control").hidden = !enabled;
  $("focus-tube").textContent = enabled ? "Fit plan" : "Fit tube";
  $("active-legend").textContent = enabled ? "Committed plan" : "Executed reference";
  $("scene-title").hidden = enabled;
}

export function showCampaign(record, entries, seeds, onSeed, onJump) {
  prepareQueries(record);
  const modes = record.pace ? paceModes : campaignModes;
  const info = modes[record.variant];
  const outcome = status => outcomeLabel(status, record.pace);
  const {seed, variant, metrics:m, target_s:target, laps, status} = record;
  $("seed").replaceChildren(...seeds.map(n => new Option(String(n),String(n))));
  $("seed").value = String(seed);
  $("seed").onchange = () => onSeed(Number($("seed").value));
  $("attempt-controls").hidden = true;
  $("scenario-label").textContent = info.label + " · MPPI seed " + seed;
  $("scenario-title").textContent = info.subtitle;
  $("scenario-description").textContent = info.description;
  $("scenario-observe").textContent = info.observe;
  const flying = laps.slice(1);
  const best = flying.length ? Math.min(...flying) : null;
  const rows = [
    laps.length + " complete laps · " + m.gates_passed + " gates",
    "Nominal lap " + num(target) + " s · Best flying lap " + (best ? num(best)+" s" : "unavailable"),
    outcome(status) + " at " + num(m.duration) + " of " + record.requested_duration + " s",
  ];
  if (record.pace) {
    const points = record.epochs.find(e => e.prefix_query_count)?.prefix_query_count;
    $("pace-query-caption").textContent = "Each bar tracks one of 24 nominal velocities, sampled at the midpoints of equal course sectors. Select a bar to inspect that sector." +
      (points ? " The information estimate uses " + points + " velocities sampled uniformly in nominal lap time." : "");
    $("pace-learning").textContent = "Both controllers learn from executed measurements. The model assumes each component of residual acceleration depends only on velocity along that axis." +
      (record.transport_bounds ? " Each observation also bounds the true residual at neighboring velocities. Subtracting the prior at those velocities gives a second bound on model error." : "");
    $("pace-verification").textContent = "Every accepted plan requires a valid reachable tube and clearance from gate frames and supports for " +
      num(record.horizon) + " s. Room surfaces, cables, floor and ceiling are excluded from that check. A negative diagnostic margin indicates a recorded violation of an excluded boundary.";
    if (variant === "active") rows.push("Information changed the winning plan at " + record.probes + (record.probes === 1 ? " update" : " updates"));
    rows.push("Minimum gate clearance " + num(m.min_clearance,3) + " m");
    if (Number.isFinite(m.min_auxiliary_clearance)) rows.push("Minimum diagnostic margin " + num(m.min_auxiliary_clearance,3) + " m");
  } else if (variant === "active") rows.push(record.probes + (record.probes === 1 ? " exploratory maneuver" : " exploratory maneuvers"));
  $("run-summary").replaceChildren(...rows.map(t => element("p",t)));
  if (record.pace && m.min_auxiliary_clearance < 0)
    $("run-summary").lastElementChild.classList.add("diagnostic-violation");
  $("contact-control").hidden = !record.outcome.position;
  $("focus-contact").hidden = !record.outcome.position;
  $("contact-detail").hidden = status === "completed";
  $("contact-detail").textContent = outcome(status) + " at " + num(m.duration) + " s." +
    (record.outcome.position ? " The red cross marks the drone’s center at that sample." : "");
  $("baseline-note").hidden = record.gatekeeper_enabled;
  $("show-backup-key").hidden = !record.gatekeeper_enabled;
  $("show-sweeps-control").hidden = !record.gatekeeper_enabled;
  $("show-mission-control").hidden = record.pace || variant !== "active";
  $("next-probe").hidden = variant !== "active";
  $("scene-track").textContent = (record.pace ? "Gate-only · " : "") + info.label + " · seed " + seed;
  $("data-campaign").href = $("recording-download").href;
  $("campaign-downloads").hidden = !record.audited || record.pace;
  $("pace-download").hidden = !record.audited || !record.pace;
  const pair = matchedLaps(entries);
  const matchSummary = $("paired-summary");
  if (pair) {
    const result = Math.abs(pair.saved) < 0.005 ? "The mean times matched to 0.01 s."
      : "Active was " + num(Math.abs(pair.saved)) + " s " + (pair.saved > 0 ? "faster" : "slower") +
        " per lap (" + num(Math.abs(pair.savedPct),1) + "%).";
    const gap = Math.abs(pair.gap) < 0.005 ? "The active mean matched the nominal time to 0.01 s."
      : "The active mean was " + num(Math.abs(pair.gap)) + " s " + (pair.gap > 0 ? "above" : "below") + " the nominal time.";
    matchSummary.textContent = (pair.end === 2 ? "Lap 2" : "Laps 2–"+pair.end) +
      " · Active " + num(pair.active) + " s · Passive " + num(pair.passive) + " s. " + result + " " + gap;
  } else {
    matchSummary.textContent = "No paired flying laps for this seed. Both active and passive must complete lap 2.";
  }
  $("campaign-conditions").textContent = "The path and prescribed speed profile give a nominal lap time of " + num(target) +
    " s. Each drone starts from rest. The comparison excludes launch and uses lap numbers both learners completed." +
    (entries.some(r => ["active", "passive"].includes(r.variant) && r.status !== "completed")
      ? " One or both learning flights stopped early. See the outcomes below." : "");
  $("lap-caption").textContent = "Lap times in seconds · MPPI seed " + seed;
  const head = element("tr");
  for (const name of ["Lap", "Nominal", ...entries.map(e => modes[e.variant].label)]) {
    const cell = element("th", name);
    cell.scope = "col";
    head.append(cell);
  }
  $("campaign-head").replaceChildren(head);
  const count = Math.max(...entries.map(e => e.laps.length));
  const rowsByLap = [];
  const makeCell = (entry, value) => {
    const cell = element("td", value);
    if (entry.variant === variant) cell.className = "current-mode";
    return cell;
  };
  for (let lap = 0; lap < count; ++lap) {
    const row = element("tr");
    const th = element("th", lap ? String(lap+1) : "1 · Launch");
    th.scope = "row";
    row.append(th, element("td", lap ? num(target) : "—"));
    for (const entry of entries) {
      const cell = makeCell(entry, "—");
      if (entry.laps[lap] != null) {
        const time = entry.laps.slice(0,lap).reduce((a,b) => a+b, 0);
        const btn = element("button", num(entry.laps[lap]));
        btn.type = "button";
        btn.title = "Replay " + modes[entry.variant].label + ", lap " + (lap+1);
        btn.setAttribute("aria-label", btn.title + ", " + btn.textContent + " seconds");
        btn.onclick = () => onJump(entry.variant, time);
        cell.replaceChildren(btn);
      }
      row.append(cell);
    }
    rowsByLap.push(row);
  }
  $("campaign-body").replaceChildren(...rowsByLap);
  const footer = (label, render) => {
    const row = element("tr");
    const name = element("th",label);
    name.scope = "row";
    row.append(name,element("td",""));
    for (const entry of entries) row.append(makeCell(entry, render(entry)));
    return row;
  };
  $("campaign-foot").replaceChildren(
    footer("First flying lap", r => r.laps.length >= 2 ? num(r.laps[1]) : "—"),
    footer("Last flying lap", r => r.laps.length >= 2 ? num(r.laps.at(-1))+" (L"+r.laps.length+")" : "—"),
    footer("Best flying lap", r => r.laps.length >= 2 ? num(Math.min(...r.laps.slice(1))) : "—"),
    footer("Last 3 flying laps", r => r.laps.length >= 4 ? num(r.laps.slice(-3).reduce((a,b)=>a+b,0)/3) : "—"),
    ...(record.pace ? [
      footer("Min. gate clearance (m)", r => num(r.metrics.min_clearance,3)),
      footer("Min. diagnostic margin (m)", r => num(r.metrics.min_auxiliary_clearance,3)),
    ] : []),
    footer("Recorded (s)", r => num(r.metrics.duration)),
    footer("Outcome", r => outcome(r.status)),
  );
}

const seconds = t => Number(t.toFixed(2)) + " s";
const percent = factor => Number((100 * factor).toFixed(2)) + "%";

function planLabel(origin) {
  if (origin.switch_s === 0) return "Backup only";
  if (origin.source === "explore") {
    const scale = origin.probe_scale == null ? "" : " · " + percent(origin.probe_scale);
    return "Probe · " + seconds(origin.switch_s) + scale;
  }
  return (origin.pace_ratio == null ? "Mission" : "Slower mission") + " · " + seconds(origin.switch_s);
}

// Only the origin identifies the plan in force. Checks at a retained update
// describe new alternatives, never a replacement for the original schedule.
export function decisionReadout(record, index) {
  if (record.pace) return paceDecision(record, index);
  const e = record.epochs[index], c = e.commitment;
  let summary = reasons[e.decision] || "";
  const values = [];
  if (record.gatekeeper_enabled) {
    if (c) {
      const origin = record.epochs[c.source_epoch];
      values.push([c.retained ? "Retained plan" : "Selected plan", planLabel(origin)]);
      if (e.source === "retained")
        summary = record.variant === "active" ? reasons.retained_certificate : "No new mission plan qualified.";
    }
    if (e.mission_switches_s)
      values.push(["Mission switches passed (s)", e.mission_switches_s.map(t=>Number(t.toFixed(2))).join(", ") || "None"]);
    else values.push(["Original mission schedules passed", e.passing_mission+" / "+record.settings.switches.length]);
    if (e.passing_paces != null) values.push(["Slower schedules passed", e.passing_paces+" / "+record.settings.switches.length]);
    if (e.source === "explore" && e.mission_switch_s != null)
      values.push(["Competing mission", e.mission_switch_s === 0 ? "Backup only" : seconds(e.mission_switch_s) +
        (e.pace_ratio == null ? "" : " · " + num(e.pace_ratio * record.settings.racing_speed) + " m/s")]);
    else if (e.pace_ratio != null && !c?.retained)
      values.push(["Mission speed setting", num(e.pace_ratio * record.settings.racing_speed)+" m/s"]);
    if (e.probe_options?.length) {
      const bySwitch = new Map();
      for (const [t, scale] of e.probe_options) {
        if (!bySwitch.has(t)) bySwitch.set(t, []);
        bySwitch.get(t).push(percent(scale));
      }
      for (const [t, scales] of bySwitch)
        values.push(["Probes passed at "+seconds(t), scales.join(", ")]);
    } else if (e.passing_probes != null) {
      values.push(["Probe schedules passed", e.passing_probes+" / "+record.settings.switches.length]);
    }
    if (Number.isFinite(e.benefit)) {
      if (Number.isFinite(e.mission_gain) && Number.isFinite(e.probe_gain))
        values.push(["Gain · mission → probe", num(e.mission_gain,4)+" → "+num(e.probe_gain,4)]);
      values.push(["Forecast information benefit", num(e.benefit)],
                  ["Extra mission cost", num(e.cost_increase)], ["Smallest verified margin", num(100*e.margin,1)+" cm"]);
    }
    values.push(["Observations used", e.observations.toLocaleString("en-US")],
                ["Mean error radius", num(e.radius,4)+" m/s²"]);
  }
  const context = (e.mission_switches_s ? "Switch times are delays to backup. " : "") +
    (e.probe_options?.length || c?.probe ? "Scale is the fraction of the proposed change to the mission command. " : "") +
    "The error radius averages 24 target velocities across three axes.";
  const desc = !c ? "No new plan or previous commitment is available."
    : !record.gatekeeper_enabled
      ? (c.retained ? "The controller kept its previous MPPI plan." : "The neural controller tracks the MPPI plan directly.")
      : (c.retained ? "Retained from " : "Committed at ") + num(c.start_time) +
        " s. Backup starts at " + num(c.start_time+c.switch_seconds) + " s. Checked through " + num(c.start_time+record.horizon) + " s.";
  return {summary, values, context, desc};
}

export function campaignDecision(record, index) {
  const {summary, values, context, desc, options} = decisionReadout(record, index);
  $("pace-options").hidden = !options?.length;
  if (options) $("pace-rows").replaceChildren(...options.map(o => {
    const row = element("tr");
    row.className = o.selected ? "chosen" : o.minimum ? "minimum" : "";
    row.append(element("th",o.label), ...[num(o.delay),num(o.speed),num(o.cost),num(o.gain,4),num(o.score),o.status].map(text => element("td", text)));
    return row;
  }));
  $("focus-tube").disabled = !record.epochs[index].commitment?.points?.length;
  $("next-probe").disabled = !record.epochs.some((p,i) => i > index && p.source === "explore");
  $("decision-summary").textContent = summary;
  $("decision-metrics").replaceChildren(...values.flatMap(([k,v])=>[element("dt",k),element("dd",v)]));
  $("decision-context").hidden = !record.gatekeeper_enabled;
  $("decision-context").textContent = context;
  $("active-detail").textContent = desc;
}

export function campaignClock(record, epoch, time) {
  const gates = completedAt(record.events,time), n = record.track.gates.length;
  const complete = Math.floor(gates / n);
  const start = complete ? record.events[complete*n-1][0] : 0;
  const ended = time >= record.metrics.duration - 1e-7;
  updateQueries(record, epoch, ended);
  const phase = flightPhase(epoch, time);
  const finish = ended && complete && time-start < 1e-7;
  $("scene-lap").textContent = "Lap " + (finish ? complete : complete+1) + " · " +
    num(finish ? record.laps[complete-1] : Math.max(0,time-start)) + " s";
  $("scene-target").textContent = "Nominal lap " + num(record.target_s) + " s" +
    (complete ? " · Last lap " + num(record.laps[complete-1]) + " s" : "");
  $("gate-count").textContent = gates + " gates passed";
  $("drone-locator").className = ended && record.status !== "completed" ? "stopped"
    : (phase === "Information gathering" || phase === "Information-weighted plan") ? "probe" : phase === "Backup" ? "backup" : "";
  $("scene-status").textContent = ended ? record.outcome.label : phase;
  $("active-title").textContent = ended ? record.outcome.label : phase;
}

// This diagnostic follows the model used at the start of a decision. Show the
// final measurement update only when the replay reaches the actual endpoint.
let queryView;
function prepareQueries(record) {
  queryView = null;
  const chart = $("query-chart");
  chart.hidden = !record.queries || document.documentElement.classList.contains("embedded");
  if (chart.hidden) return;
  const host = $("query-bars");
  const refresh = () => updateQueries(record, queryView.epoch, queryView.ended, true);
  const buttons = record.queries.velocity.map((_, j) => {
    const button = element("button");
    button.type = "button";
    button.append(element("i"),element("b"),element("span",String(j+1)));
    button.onclick = () => {
      queryView.pinned = queryView.pinned === j ? null : j;
      refresh();
    };
    return button;
  });
  host.replaceChildren(...buttons);
  queryView = {buttons, pinned:null, epoch:record.epochs[0], ended:false};
  $("query-axis").onchange = refresh;
  refresh();
}

function updateQueries(record, epoch, ended, force = false) {
  const view = queryView;
  if (!view || (!force && view.epoch === epoch && view.ended === ended)) return;
  view.epoch = epoch;
  view.ended = ended;
  const axis = $("query-axis").value;
  const value = r => axis === "mean" ? (r[0]+r[1]+r[2])/3 : r[Number(axis)];
  const initial = record.epochs[0].query_radii.map(value);
  const current = (ended ? record.queries.final_radii : epoch.query_radii).map(value);
  const scale = Math.max(...initial, 1e-10);
  const chosen = view.pinned ?? epoch.sector;
  view.buttons.forEach((button,j) => {
    button.children[0].style.height = (100*initial[j]/scale) + "%";
    button.children[1].style.height = (100*current[j]/scale) + "%";
    button.classList.toggle("here", epoch.sector === j);
    button.setAttribute("aria-pressed", String(view.pinned === j));
    button.title = "Sector " + (j+1) + " · " + num(initial[j],4) + " → " + num(current[j],4) + " m/s²";
    button.setAttribute("aria-label",button.title);
  });
  const vector = row => "(" + row.map(x => num(x,1)).join(", ") + ")";
  $("query-readout").textContent = view.buttons[chosen].title +
    "  ·  v = " + vector(record.queries.velocity[chosen]) + " m/s  ·  a = " +
    vector(record.queries.acceleration[chosen]) + " m/s²" +
    (epoch.query_priority ? "  ·  Priority at replan " + num(value(epoch.query_priority[chosen]),3) : "");
}

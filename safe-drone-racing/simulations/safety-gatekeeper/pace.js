// The gate-only trials are a separate collection. Only the two paired learners
// belong here, with the same scenario numbers they use in the original viewer.
export const paceModes = {
  active: {
    number:5, label:"Active MPPI", subtitle:"Tracking with an information reward",
    description:"The planner weighs tracking error against the predicted reduction in model uncertainty. It can choose a different maneuver or backup speed to learn velocities requested by the nominal trajectory.",
    observe:"Compare the minimum tracking loss with the selected plan. Pink marks a flown prefix where the information reward changed the choice.",
  },
  passive: {
    number:4, label:"Passive MPPI", subtitle:"Tracking without an information reward",
    description:"The planner minimizes predicted tracking loss over the next planning interval. It uses the same search budget, backup options and gate checks as active MPPI.",
    observe:"Both controllers update their residual estimates from executed measurements. The passive planner assigns zero weight to information gain.",
  },
};

export function paceCourses(catalog, environments) {
  if (catalog?.gate_only !== true || !Array.isArray(catalog.courses)) return [];
  return catalog.courses.filter(c => environments.some(env => env.id === c.environment) &&
    Array.isArray(c.seeds) && c.seeds.length && c.seeds.every(Number.isInteger));
}

export function paceDestination(courses, environment, seed, variant) {
  const course = courses.find(item => item.environment === environment);
  if (!course) return null;
  return {run:"pace", environment, seed:course.seeds.includes(seed) ? seed : course.seeds[0],
    scenario:paceModes[variant]?.number ?? paceModes.active.number};
}

const fmt = (n, d=2) => Number.isFinite(n) ? n.toFixed(d) : "—";
const option = id => id === 0 ? "Base" : "#" + id;

export function paceOptions(e, baseSpeed) {
  if (!e.prefix_valid) return [];
  return e.prefix_valid.map((valid, i) => {
    const cost = e.prefix_costs[i], gain = e.prefix_gains[i];
    const eligible = valid && Number.isFinite(cost) && Number.isFinite(gain);
    const failed = i === 0 ? "No base" : !e.prefix_passed[i-1] ? "Tube failed" :
      !e.prefix_path_finite[i-1] ? "Path failed" : "Invalid";
    return {
      label:option(i), selected:i === e.prefix_choice, minimum:i === e.prefix_mission,
      speed:i ? e.prefix_backup_speeds[i-1] : valid ? baseSpeed : null,
      delay:i ? e.prefix_switches_s[i-1] : valid ? e.prefix_base_switch_s : null,
      cost:eligible ? cost : null, gain:eligible ? gain : null,
      score:eligible ? cost - e.prefix_price*gain : null,
      status:eligible ? (i === e.prefix_choice ? "Selected" : i === e.prefix_mission ? "Min loss" : "Eligible") : failed,
    };
  });
}

export function paceDecision(record, index) {
  const e = record.epochs[index], c = e.commitment;
  const origin = c && record.epochs[c.source_epoch];
  const active = record.variant === "active";
  const options = paceOptions(e, record.settings.backup_speed);
  const chosen = options[e.prefix_choice], best = options[e.prefix_mission];
  const values = [];
  if (origin) {
    const name = origin.prefix_choice != null ? option(origin.prefix_choice) : "Backup only";
    values.push([c.retained ? "Retained plan" : "Selected plan", name],
      ["Switch to backup", "+" + fmt(c.switch_seconds) + " s"],
      ["Backup speed setting", fmt(origin.selected_backup_speed) + " m/s"]);
  }
  let summary;
  if (!c) summary = "No verified plan was available.";
  else if (c.retained) summary = "No replacement qualified. The previous plan keeps its original backup and expiry.";
  else if (e.decision === "startup_backup") summary = "The initial plan uses the verified backup immediately.";
  else if (!chosen || !best) summary = "No alternative qualified. The controller uses the verified immediate backup.";
  else {
    summary = chosen.minimum
      ? "The selected plan had the lowest predicted tracking loss."
      : "The predicted information reward outweighed the extra tracking loss.";
    values.push(["Minimum tracking loss", best.label + " · " + fmt(best.cost,3)]);
    if (active) {
      values.push(["Selected tracking loss", fmt(chosen.cost,3)],
        ["Predicted gain · min loss → selected", fmt(best.gain,4) + " → " + fmt(chosen.gain,4)],
        ["Information weight", fmt(e.prefix_price,3)]);
      if (!chosen.minimum) values.push(["Extra tracking loss",fmt(chosen.cost-best.cost,3)],
        ["Extra weighted gain",fmt(e.prefix_price*(chosen.gain-best.gain),3)]);
    }
  }
  if (e.mission_switches_s)
    values.push(["Mission switches passed (s)", e.mission_switches_s.map(t=>Number(t.toFixed(2))).join(", ") || "None"]);
  if (e.first_failure && e.rejection_reason) {
    const longest = Math.max(...record.settings.switches);
    const step = e.first_failure[record.settings.switches.indexOf(longest)];
    const cause = e.rejection_reason === "flow_inclusion" ? "Flow enclosure" : "Gate clearance";
    if (step >= 0) values.push([longest + " s mission · first failed step",
      cause + " at +" + fmt(step * record.settings.step) + " s"]);
  }
  if (options.length) values.push(["Local plans eligible",options.slice(1).filter(row => row.score != null).length + " / " + (options.length-1)]);
  if (Number.isFinite(e.margin)) values.push(["Minimum verified gate margin",fmt(100*e.margin,1)+" cm"]);
  values.push(["Observations used",e.observations.toLocaleString("en-US")],
    ["Mean radius · 24 sectors",fmt(e.radius,4) + " m/s²"]);
  const desc = !c ? "No new plan or prior commitment."
    : (c.retained ? "Retained from " : "Committed at ") + fmt(c.start_time) + " s. Backup starts at " +
      fmt(c.start_time+c.switch_seconds) + " s. Gate clearance checked through " + fmt(c.start_time+record.horizon) + " s.";
  const context = "Switch delays start at commitment. The backup speed is a reference along the course. " +
    (options.length ? "Loss and gain cover the next " + fmt(record.period) + " s, including any backup motion." : "");
  return {summary, values, context, desc, options};
}

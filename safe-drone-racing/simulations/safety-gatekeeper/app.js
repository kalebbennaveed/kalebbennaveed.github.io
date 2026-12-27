import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createGate, createDrone } from "./models.js?v=devquad-1";
import { createFlyLabRoom } from "./flylab-room.js";
import {
  addPositionBounds,
  addSweptBounds,
  addDroneEnvelope,
  addCurrentBound,
} from "./uncertainty.js";
import { addRejectionBox, addEventMarker } from "./rejection.js?v=contact-2";
import { candidateDecision, activeCommitment } from "./decision-state.js?v=long-replays-1";
import { drawTubeProfile } from "./tube-profile.js?v=long-replays-1";
import { drawFlightDiagnostics } from "./flight-diagnostics.js?v=campaign-20261226";
import { scenarios, scenarioFor } from "./scenarios.js?v=devquad-full-45";
import { campaignIndex, campaignModes, campaignRecord, decisionPaths, decodeCampaign, executedProbeSegments, requestedRecording } from "./campaign.js?v=pace-1";
import { campaignClock, campaignDecision, configureCampaign, showCampaign } from "./campaign-view.js?v=pace-1";
import { renderComputeProfile, renderPairedProfile, timedStages } from "./compute-profile.js?v=pace-1";

import { paceCourses, paceDestination, paceModes } from "./pace.js?v=pace-1";
import { unpack, ReplayGeometry } from "./long-replay.js?v=1";

const recordingVersion = "pace-1";
const embedded = document.documentElement.classList.contains("embedded");
let manifest, seedOptions, campaignSeed, paceTracks = [];
const pairedCollection = () => activeSet === "campaign" || activeSet === "pace";
function updateCollectionLinks(env, seed, variant) {
  const pace = activeSet === "pace";
  const dest = paceDestination(paceTracks, env.id, seed, variant);
  $("pace-option").hidden = !dest;
  $("pace-link").hidden = activeSet !== "campaign" || !dest;
  if (dest) $("pace-link").href = "?" + new URLSearchParams(dest);
  for (const tab of document.querySelectorAll("[data-environment]")) {
    tab.hidden = pace && !paceTracks.some(c => c.environment === tab.dataset.environment);
  }
}
function scenario(record) {
  return record.pace ? paceModes[record.variant] : record.campaign ? campaignModes[record.variant] : scenarioFor(record);
}
function dataBase(env) {
  return activeSet === "benchmark" ? `./data/${env.directory}` : `./data/${activeSet}/${env.id}/`;
}
let geometryReader, geometryEpoch, pendingEpoch = -1, activeSet = "long", environmentRequest = 0;
let comparisonIndex, flightAttempts = [], attemptIndex = 0, resetTimer = null;
const $ = (id) => document.getElementById(id),
  num = (x, n = 2) => (Number.isFinite(x) ? x.toFixed(n) : "—");
const colors = {
  nominal: 0xedba74,
  active: 0x71e2db,
  candidate: 0xc6b4ff,
  flown: 0xdce5ef,
};
let environment,
  entries,
  record,
  time = 0,
  selected = 0,
  tubeTime = 2.5,
  playing = false,
  evolving = false;
let request = 0,
  epochIndex = -1,
  lastFrame = 0,
  lastUpdate = 0,
  cameraMode = "orbit",
  anchor = null;
const scene = new THREE.Scene();
scene.background = new THREE.Color("#242831");
const camera = new THREE.PerspectiveCamera(42, 1, 0.02, 160);
camera.up.set(0, 0, 1);
const renderer = new THREE.WebGLRenderer({
  canvas: $("scene"),
  antialias: true,
});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const controls = new OrbitControls(camera, $("scene"));
controls.enableDamping = true;
scene.add(new THREE.HemisphereLight(0xe2ecff, 0x333944, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 2.7);
sun.position.set(-10, -7, 20);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, {
  left: -25,
  right: 25,
  top: 25,
  bottom: -25,
  far: 60,
});
scene.add(sun);
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(90, 90),
  new THREE.MeshStandardMaterial({ color: 0x343843, roughness: 0.95 }),
);
ground.receiveShadow = true;
ground.position.z = -0.02;
scene.add(ground);
const course = new THREE.Group(),
  paths = new THREE.Group(),
  trailGroup = new THREE.Group();
scene.add(course, paths, trailGroup);
const drone = createDrone();
scene.add(drone);
let room, route, flownTrail, contactGroup;
function clear(group) {
  group.traverse((child) => {
    if (!child.isSprite) child.geometry?.dispose();
    if (child.isInstancedMesh) child.dispose();
    const materials = Array.isArray(child.material)
      ? child.material
      : [child.material];
    materials.forEach((m) => { m?.map?.dispose(); m?.dispose(); });
  });
  group.clear();
}
function line(parent, points, color, { dashed = false, opacity = 1 } = {}) {
  if (!points?.length) return;
  const geometry = new THREE.BufferGeometry().setFromPoints(
    points.map((p) => new THREE.Vector3(...p)),
  );
  const material = dashed
    ? new THREE.LineDashedMaterial({
        color,
        dashSize: 0.12,
        gapSize: 0.1,
        transparent: true,
        opacity,
        toneMapped: false,
      })
    : new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity,
        toneMapped: false,
      });
  const l = new THREE.Line(geometry, material);
  if (dashed) l.computeLineDistances();
  parent.add(l);
  return l;
}
function recordedTrail(r) {
  const probe = executedProbeSegments(r);
  const points = [], rgb = [];
  const normal = new THREE.Color(colors.flown), info = new THREE.Color(0xff4797);
  for (let i=0; i<probe.length; i++) {
    const color = probe[i] ? info : normal;
    for (let j=i; j<=i+1; j++) {
      points.push(...r.samples[j].state.slice(0,3));
      rgb.push(color.r,color.g,color.b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(points,3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(rgb,3));
  const trail = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({vertexColors:true,toneMapped:false}));
  trailGroup.add(trail);
  return trail;
}
function currentEpoch() {
  let lo = 0, hi = record.epochs.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (record.epochs[mid].time <= time + 1e-8) lo = mid;
    else hi = mid - 1;
  }
  return [geometryEpoch?.index === lo ? geometryEpoch.value : record.epochs[lo], lo];
}
function sampleAt(t) {
  let a = 0,
    b = record.samples.length - 1;
  while (a < b) {
    const m = Math.ceil((a + b) / 2);
    if (record.samples[m].time <= t) a = m;
    else b = m - 1;
  }
  const s = record.samples[a],
    next = record.samples[Math.min(a + 1, record.samples.length - 1)];
  const f = next.time > s.time ? (t - s.time) / (next.time - s.time) : 0;
  const p = new THREE.Vector3(...s.state.slice(0, 3)).lerp(
    new THREE.Vector3(...next.state.slice(0, 3)),
    f,
  );
  const q = (s) =>
    new THREE.Quaternion(s.state[7], s.state[8], s.state[9], s.state[6]).normalize();
  return { sample: s, index: a, p, q: q(s).slerp(q(next), f) };
}
function fit(points) {
  const box = new THREE.Box3();
  points
    .filter((p) => p?.every(Number.isFinite))
    .forEach((p) => box.expandByPoint(new THREE.Vector3(...p)));
  if (box.isEmpty()) return;
  const center = box.getCenter(new THREE.Vector3()),
    size = box.getSize(new THREE.Vector3()).length();
  controls.target.copy(center);
  camera.position
    .copy(center)
    .add(
      new THREE.Vector3(0.65, -1, 0.7)
        .normalize()
        .multiplyScalar(Math.max(1, (size * 1.2) / Math.min(camera.aspect, 1))),
    );
  camera.lookAt(center);
  controls.update();
  anchor = null;
}
function resetCamera(mode = cameraMode) {
  cameraMode = mode;
  anchor = null;
  if (mode === "follow" || mode === "drone") {
    controls.target.copy(drone.position);
    camera.position
      .copy(drone.position)
      .add(
        new THREE.Vector3(
          ...(mode === "drone" ? [0.32, -0.52, 0.27] : [-1.3, -1.8, 0.9]),
        ),
      );
    anchor = drone.position.clone();
  } else {
    fit(record.track.centerline);
    if (mode === "top") {
      camera.position
        .copy(controls.target)
        .add(
          new THREE.Vector3(
            0,
            -0.01,
            Math.max(12, camera.position.distanceTo(controls.target)),
          ),
        );
    }
  }
  controls.update();
  document
    .querySelectorAll("[data-camera]")
    .forEach((b) => b.classList.toggle("active", b.dataset.camera === mode));
}
const projection = new THREE.Vector3();
function renderScene() {
  renderer.render(scene, camera);
  const ring = $("drone-locator");
  if (!record?.campaign || !$("show-locator").checked || !["orbit", "top"].includes(cameraMode)) {
    ring.hidden = true;
    return;
  }
  projection.copy(drone.position).project(camera);
  ring.hidden = Math.max(Math.abs(projection.x), Math.abs(projection.y), Math.abs(projection.z)) > 1;
  if (!ring.hidden) {
    ring.style.left = ((projection.x + 1) * 50) + "%";
    ring.style.top = ((1 - projection.y) * 50) + "%";
  }
}
function resize() {
  const r = $("scene").getBoundingClientRect();
  renderer.setSize(r.width, r.height, false);
  camera.aspect = r.width / r.height;
  camera.updateProjectionMatrix();
  if (record) charts();
  if (record && embedded) {
    if (cameraMode === "orbit") resetCamera("orbit");
    renderScene();
  }
}
new ResizeObserver(resize).observe($("scene").parentElement);
function charts() {
  if (embedded) return;
  drawFlightDiagnostics(record, time);
  if (record.gatekeeper_enabled && !record.campaign) {
    const [e] = currentEpoch();
    drawTubeProfile(
      e.candidates[selected]?.position_bounds,
      tubeTime,
      record.dt,
    );
  }
}
function timing(e) {
  $("timing").replaceChildren(
    ...timedStages(record.gatekeeper_enabled, record.campaign, Number.isFinite(e.computation.post_mission_ms), record.pace).flatMap(([name, key]) => {
      const dt = document.createElement("dt"),
        dd = document.createElement("dd");
      dt.textContent = name;
      dd.textContent = `${num(e.computation[key], 2)} ms`;
      return [dt, dd];
    }),
  );
}
function decisions(e, index) {
  $("update-time").textContent = `Update ${index + 1} · ${num(e.time)} s`;
  timing(e);
  $("previous-decision").disabled = index === 0 && time <= e.time + 1e-8;
  $("next-decision").disabled = index + 1 >= record.epochs.length;
  $("next-choice").hidden = !record.gatekeeper_enabled || record.campaign;
  if (record.campaign) {
    campaignDecision(record, index);
    return;
  }
  $("next-choice").disabled = nextChoice(index) === -1;
  if (!record.gatekeeper_enabled) {
    $("active-title").textContent =
      e.selection.index === null
        ? "Previous MPPI reference retained"
        : "MPPI reference applied";
    $("active-detail").textContent =
      e.selection.index === null
        ? "The optimizer did not find a feasible replacement. No reachable-set check was run."
        : "The neural controller executes the planner’s reference directly. Gatekeeper is disabled.";
    return;
  }
  const pass = e.candidates.filter(c => c.verification.accepted).length;
  $("selection-rule").textContent = index === 0
    ? `Startup checks the immediate-backup candidate. ${pass} of ${e.candidates.length} candidates passed.`
    : e.selection.index == null
      ? `${pass} of ${e.candidates.length} passed. Gatekeeper retained the previous commitment when available.`
      : `${pass} of ${e.candidates.length} passed. Gatekeeper selected the longest passing racing prefix, ${num(e.candidates[e.selection.index].switch_seconds, 1)} s.`;
  const active = activeCommitment(e, time);
  $("active-title").textContent = active.label;
  $("active-detail").textContent = active.detail;
  $("candidate-buttons").replaceChildren(
    ...e.candidates.map((c, i) => {
      const state = candidateDecision(e, i),
        b = document.createElement("button");
      b.className =
        (state.kind === "committed"
          ? "committed"
          : state.kind === "passed"
            ? "passed"
            : "rejected") + (i === selected ? " active" : "");
      b.setAttribute("aria-pressed", String(i === selected));
      b.textContent =
        c.switch_seconds === 0
          ? "Backup immediately"
          : `${c.switch_seconds.toFixed(1)} s racing`;
      const small = document.createElement("small");
      small.textContent = state.label;
      b.append(small);
      b.onclick = () => {
        selected = i;
        tubeTime = record.horizon || 2.5;
        evolving = false;
        drawPaths();
      };
      return b;
    }),
  );
  const c = e.candidates[selected],
    state = candidateDecision(e, selected);
  $("candidate-status").textContent = `${state.label} · ${state.detail}`;
  const failure = c.rejection;
  $("focus-failure").disabled = !failure;
  $("failure-detail").classList.toggle("passed-check", !failure);
  $("failure-detail").textContent = failure
    ? failure.region_validated
      ? `At +${num(failure.time_offset)} s: clearance from ${failure.obstacle || "an obstacle"} was not established.`
      : `At +${num(failure.time_offset)} s: propagation could not establish the next set. The red cross marks the predicted position at that time; it is not a collision or an uncertainty boundary.`
    : "The complete candidate tube passed the recorded checks.";
}
function requestGeometry(index) {
  if (pendingEpoch === index) return;
  pendingEpoch = index;
  const reader = geometryReader;
  $("geometry-status").hidden = false;
  $("geometry-status").textContent = "Loading recorded paths and tube geometry…";
  reader.epoch(index).then(value => {
    if (reader !== geometryReader || pendingEpoch !== index) return;
    if (currentEpoch()[1] !== index) {
      pendingEpoch = -1;
      return;
    }
    geometryEpoch = {index, value};
    pendingEpoch = -1;
    $("geometry-status").hidden = true;
    $("focus-tube").disabled = !record.gatekeeper_enabled;
    drawPaths();
  }).catch(error => {
    if (reader !== geometryReader || pendingEpoch !== index) return;
    pendingEpoch = -1;
    if (currentEpoch()[1] === index) $("geometry-status").textContent = error.message;
  });
}

function drawCampaignPaths(e) {
  const plan = decisionPaths(record, e);
  if ($("show-nominal").checked) line(paths, plan.nominal, colors.nominal, {opacity:0.9});
  if ($("show-mission").checked) line(paths, plan.mission, 0xef91a8, {dashed:true});
  if ($("show-active").checked) {
    line(paths, plan.primary, colors.active);
    line(paths, plan.backup, colors.candidate);
  }
  if (plan.swept && $("show-sweeps").checked) addSweptBounds(paths, plan, e.time);
}
function drawPaths() {
  if (!record) return;
  const [e, index] = currentEpoch();
  clear(paths);
  if (record.campaign) {
    drawCampaignPaths(e);
    if (!embedded) decisions(e, index);
    charts();
    epochIndex = index;
    return;
  }
  selected = Math.min(selected, e.candidates.length - 1);
  if (geometryReader && e.nominal) {
    pendingEpoch = -1;
    $("geometry-status").hidden = true;
    $("focus-tube").disabled = !record.gatekeeper_enabled;
  }
  if (geometryReader && !e.nominal) {
    decisions(e, index);
    $("focus-tube").disabled = true;
    $("tube-note").textContent = "";
    charts();
    epochIndex = index;
    requestGeometry(index);
    return;
  }
  if ($("show-nominal").checked)
    line(paths, e.nominal, colors.nominal, { opacity: 0.85 });
  if ($("show-active").checked && e.commitment) {
    const c = e.commitment;
    line(
      paths,
      c.points.slice(
        Math.max(0, Math.floor((time - c.start_time) / record.dt)),
      ),
      colors.active,
    );
  }
  if (record.gatekeeper_enabled) {
    const c = e.candidates[selected],
      bounds = c.position_bounds;
    const horizon = (c.points.length - 1) * record.dt,
      end = e.time + tubeTime;
    const validUntil = Math.max(
        0,
        (bounds?.validated_until ?? e.time) - e.time,
      ),
      split = Math.floor(validUntil / record.dt) + 1;
    line(
      paths,
      c.points.slice(0, Math.min(split, Math.floor(tubeTime / record.dt) + 1)),
      colors.candidate,
    );
    if (validUntil < horizon - 1e-8 && tubeTime > validUntil)
      line(
        paths,
        c.points.slice(
          Math.max(0, split - 1),
          Math.floor(tubeTime / record.dt) + 1,
        ),
        0x858b99,
        { dashed: true, opacity: 0.75 },
      );
    const count = Math.min(
      bounds?.radii.length || 0,
      Math.max(0, Math.floor(tubeTime / record.dt + 1e-6)),
    );
    const shown = bounds
      ? {
          ...bounds,
          centers: bounds.centers.slice(0, count),
          radii: bounds.radii.slice(0, count),
          swept: bounds.swept.filter((b) => b.end_time <= end + 1e-7),
        }
      : null;
    if ($("show-tube").checked && shown) {
      addPositionBounds(paths, c.points, shown, e.time, record.dt);
      addSweptBounds(paths, shown, e.time);
      if (evolving) addCurrentBound(paths, shown.swept.at(-1));
    }
    if ($("show-body").checked && shown)
      addDroneEnvelope(paths, shown.swept, record.collision_model.radius);
    if (
      $("show-rejected").checked &&
      c.rejection &&
      tubeTime >= c.rejection.time_offset
    ) {
      if (c.rejection.region_validated)
        addRejectionBox(paths, c.rejection.position_box);
      else addEventMarker(paths, c.rejection.marker_position);
    }
    $("tube-time").max = horizon;
    $("tube-time").value = tubeTime;
    $("tube-clock").textContent = `+${num(tubeTime)} s`;
    $("tube-note").textContent =
      `${shown?.swept.length || 0} recorded time slabs. ${validUntil >= horizon - 1e-7 ? "The full 2.5 s tube is established." : `The established tube ends at +${num(validUntil)} s; the gray suffix has no verified set.`} Position widths are shown at their actual scale. The body envelope adds the ${num(record.collision_model.radius)} m collision radius.`;
  }
  decisions(e, index);
  charts();
  epochIndex = index;
}
function update() {
  if (!record) return;
  const s = sampleAt(time);
  drone.position.copy(s.p);
  drone.quaternion.copy(s.q);
  $("clock").textContent = `${num(time)} / ${num(record.metrics.duration)} s`;
  $("timeline").value = time;
  $("speed").textContent = num(s.sample.speed, 1);
  $("gate-count").textContent = `${s.sample.gates} gates passed`;
  const [e, index] = currentEpoch();
  if (index !== epochIndex) {
    selected = e.selection?.index ?? 0;
    tubeTime = 2.5;
    drawPaths();
  }
  if (record.gatekeeper_enabled && !record.campaign) {
    const active = activeCommitment(e, time);
    $("active-title").textContent = active.label;
    $("active-detail").textContent = active.detail;
  }
  $("scene-status").textContent =
    time >= record.metrics.duration - 0.005
      ? record.outcome.label
      : record.gatekeeper_enabled
        ? "Flying the committed reference"
        : "Direct MPPI + neural controller";
  if (record.campaign) campaignClock(record, e, time);
  if (cameraMode === "follow") {
    if (anchor) {
      const delta = s.p.clone().sub(anchor);
      camera.position.add(delta);
      controls.target.add(delta);
    }
    anchor = s.p.clone();
  }
  flownTrail.visible = $("show-flown").checked;
  if (record.campaign) {
    const span = $("path-span").value;
    let first = 0;
    if (span === "lap") {
      const n = record.track.gates.length;
      let lap = Math.floor(s.sample.gates / n);
      if (lap && record.events[lap*n-1][0] >= record.metrics.duration-1e-8) lap--;
      if (lap) first = sampleAt(record.events[lap*n-1][0]).index;
    }
    const last = span === "all" ? record.samples.length-1 : s.index;
    flownTrail.geometry.setDrawRange(2*first, 2*(last-first));
  } else flownTrail.geometry.setDrawRange(0, s.index + 1);
  contactGroup.visible = $("show-contact").checked;
  charts();
}
function play(value) {
  if (!value && resetTimer !== null) {
    clearTimeout(resetTimer);
    resetTimer = null;
    $("attempt-transition").hidden = true;
  }
  playing = value;
  $("play").textContent = value ? "Ⅱ" : "▶";
  $("play").setAttribute("aria-label", value ? "Pause replay" : "Play replay");
}
function showSummary() {
  const info = scenarioFor(record),
    m = record.metrics,
    epochs = record.epochs.slice(1);
  const mean = epochs.length
    ? epochs.reduce((a, e) => a + e.computation.total_ms, 0) / epochs.length
    : null;
  const requestedDuration = record.requested_duration ?? 45;
  const seed = record.recording_info.planner_seed;
  $("requested-flight").textContent = activeSet === "long"
    ? `The three comparison rows use their primary attempt with MPPI seed ${flightAttempts[0].seed}. Each requests ${requestedDuration} s.`
    : `Each run requests ${requestedDuration} s. A stop is shown at its recorded time and location when available.`;
  $("attempt-controls").hidden = flightAttempts.length < 2;
  if (flightAttempts.length > 1) {
    const total = flightAttempts.reduce((sum, a) => sum + a.metrics.duration, 0);
    $("recording-attempt").replaceChildren(...flightAttempts.map((a,i) => {
      const outcome = a.status === "completed" ? "completed" : "stopped";
      return new Option(`Attempt ${i+1} · seed ${a.seed} · ${num(a.metrics.duration,2)} s · ${outcome}`, String(a.seed));
    }));
    $("recording-attempt").value = String(seed);
    $("attempt-description").textContent = `${num(total,2)} s across ${flightAttempts.length} independent recordings. Each attempt starts from the initial state with its own MPPI seed and clock.`;
  }
  $("scenario-label").textContent = flightAttempts.length > 1
    ? `${info.label} · Attempt ${attemptIndex+1} of ${flightAttempts.length} · seed ${seed}` : info.label;
  $("contact-control").hidden = !record.outcome.position;
  $("focus-contact").hidden = !record.outcome.position;
  $("contact-detail").textContent = record.outcome.position
    ? `Red cross: first recorded contact/boundary violation at ${num(record.outcome.time)} s. Location is the drone’s center at that sample.`
    : "No recorded collision. A rejected candidate or an expired reference is not a crash.";
  $("scenario-title").textContent = info.subtitle;
  $("scenario-description").textContent = info.description;
  $("scenario-observe").textContent = info.observe;
  $("run-summary").replaceChildren(
    ...[
      `${num(m.duration, 2)} / ${requestedDuration} s recorded · ${m.gates_passed} gates`,
      `${num(m.mean_speed)} m/s mean · ${num(m.max_speed)} m/s peak`,
      `${num(mean, 1)} ms per update, excluding the first`,
      record.tracking
        ? `Course distance: ${num(record.tracking.course_position_rmse)} m RMS · ${num(record.tracking.course_position_p95)} m at the 95th percentile`
        : "",
      record.outcome.label,
    ].map((text) => {
      const p = document.createElement("p");
      p.textContent = text;
      return p;
    }),
  );
  $("course-details").textContent =
    `${record.track.gates.length} gates; ${num(record.track.gates[0].width)} × ${num(record.track.gates[0].height)} m openings. Body radius: ${num(record.collision_model.radius)} m. MPCC progress weight: ${record.planner_settings.progress}; contouring weight: ${record.planner_settings.contour}. The route and these settings are the same for all three comparisons in this environment.`;
  $("comparison-results").replaceChildren(
    ...entries.map((entry) => {
      const card = document.createElement("div");
      card.className = "result-card";
      const title = document.createElement("h3");
      title.textContent = scenarios[entry.variant].label;
      card.append(title);
      const metrics = entry.metrics;
      for (const text of [
        scenarios[entry.variant].subtitle,
        metrics
          ? `${num(metrics.duration, 1)} s · ${metrics.gates_passed} gates passed`
          : "Recording available",
        metrics
          ? `Mean ${num(metrics.mean_speed)} m/s · peak ${num(metrics.max_speed)} m/s`
          : "",
        entry.status?.replaceAll("_", " ") || "",
        entry.attempts?.length ? `${entry.attempts.length} additional independent attempt${entry.attempts.length > 1 ? "s" : ""} in the playlist` : "",
      ]) {
        const p = document.createElement("p");
        p.textContent = text;
        card.append(p);
      }
      return card;
    }),
  );
}
function seek(value) {
  if (!record || !Number.isFinite(value)) return;
  play(false);
  time = Math.min(record.metrics.duration, Math.max(0, value));
  update();
  controls.update();
  renderScene();
}
async function replayLap(variant, start) {
  if (record.variant !== variant) await loadVariant(variant, campaignSeed);
  if (record.variant !== variant || !record.campaign) return;
  seek(start);
  $("flight-scene").scrollIntoView({block:"start"});
  play(true);
}
async function loadVariant(variant, seed, autoplay = false) {
  const token = ++request;
  try {
    await showVariant(variant, token, seed, autoplay);
  } catch (error) {
    if (token === request) fail(error);
  }
}

async function showVariant(variant, token, seed, autoplay) {
  play(false);
  evolving = false;
  $("loading").hidden = false;
  $("content").inert = true;
  $("error").hidden = true;
  const primary = entries.find(row => row.variant === variant);
  const attempts = [{...primary, seed:primary.seed ?? 71}, ...(primary.attempts || [])];
  const index = Math.max(0, attempts.findIndex(a => a.seed === seed));
  const entry = attempts[index];
  const base = dataBase(environment);
  const url = new URL(base + entry.file, location.href);
  url.searchParams.set("v", entry.replay_sha256?.slice(0, 16) || recordingVersion);
  let data, reader, first;
  if (pairedCollection()) {
    const raw = await decodeCampaign(await unpack(url), entry);
    if (token !== request) return;
    data = campaignRecord(raw, manifest);
  } else if (activeSet === "long") {
    data = JSON.parse(new TextDecoder().decode(await unpack(url)));
    reader = new ReplayGeometry(data, url);
    first = await reader.epoch(0);
  } else {
    const response = await fetch(url);
    if (!response.ok) throw Error(`Recording unavailable (${response.status})`);
    data = await response.json();
  }
  if (token !== request) return;
  if (!data.samples.length)
    throw Error(
      "The recording has no executed trajectory: " + data.outcome.label,
    );
  flightAttempts = attempts;
  attemptIndex = index;
  record = data;
  $("recording-download").href = url.href;
  $("recording-download").textContent = activeSet === "long" ? "Download this flight’s overview (compressed JSON)" : "Download this flight’s replay (JSON)";
  geometryReader = reader;
  geometryEpoch = reader ? {index:0, value:first} : null;
  pendingEpoch = -1;
  $("geometry-status").hidden = true;
  time = 0;
  selected = 0;
  epochIndex = -1;
  tubeTime = 2.5;
  clear(course);
  clear(trailGroup);
  flownTrail = record.campaign ? recordedTrail(record) :
    line(trailGroup, record.samples.map(s => s.state.slice(0,3)), colors.flown, {opacity:.85});
  $("path-span-control").hidden = !record.campaign;
  $("probe-trail-key").hidden = !record.campaign || record.variant !== "active";
  contactGroup = new THREE.Group();
  trailGroup.add(contactGroup);
  if (record.outcome.position) addEventMarker(contactGroup, record.outcome.position, .3);
  record.track.gates.forEach((g, i) => course.add(createGate(g, i, true)));
  room = record.track.room ? createFlyLabRoom(record.track.room) : null;
  if (room) course.add(room);
  route = line(course, record.track.centerline, 0xc5c8a1, { opacity: 0.52 });
  route.visible = $("show-route").checked;
  $("room-control").hidden = !room;
  if (room) room.visible = $("show-room").checked;
  configureCampaign(Boolean(record.campaign), environment.id, entry.seed, record.pace);
  updateCollectionLinks(environment, entry.seed, variant);
  $("contact-detail").hidden = false;
  $("show-sweeps-control").hidden = true;
  $("show-backup-key").hidden = true;
  $("next-probe").hidden = true;
  $("gatekeeper-controls").hidden = !record.gatekeeper_enabled || record.campaign;
  $("baseline-note").hidden = record.gatekeeper_enabled;
  $("focus-tube").disabled = !record.gatekeeper_enabled;
  $("timeline").max = record.metrics.duration;
  if (record.campaign) {
    showCampaign(record, entries, seedOptions, seed => loadEnvironment(environment, variant, seed), replayLap);
  } else showSummary();
  renderComputeProfile(record, environment.name, scenario(record).label);
  $("profile-paired").hidden = true;
  $("long-timing-note").hidden = activeSet !== "long";
  if (activeSet === "benchmark" && record.variant === "method-1") {
    const environmentId = environment.id;
    comparisonIndex ??= fetch(`./data/compute-comparison.json?v=${recordingVersion}`, {cache: "no-cache"})
      .then((res) => res.ok ? res.json() : {})
      .catch(() => ({}));
    comparisonIndex.then((index) => {
      if (token === request) renderPairedProfile(data, index[environmentId]);
    });
  }
  $("content").hidden = false;
  $("content").inert = false;
  $("loading").hidden = true;
  document
    .querySelectorAll("[data-variant]")
    .forEach((b) =>
      b.setAttribute("aria-selected", String(b.dataset.variant === variant)),
    );
  const permalink = new URL(location.href);
  permalink.searchParams.set("run", activeSet === "long" ? "archive" : activeSet);
  if (record.campaign) permalink.searchParams.set("seed", String(campaignSeed));
  else permalink.searchParams.delete("seed");
  if (attempts.length > 1) permalink.searchParams.set("attempt", String(entry.seed));
  else permalink.searchParams.delete("attempt");
  permalink.searchParams.set("environment", environment.id);
  permalink.searchParams.set("scenario", String(scenario(record).number));
  history.replaceState(null, "", permalink);
  resize();
  update();
  resetCamera("orbit");
  if (autoplay) play(true);
}
async function loadEnvironment(env, variant, seed) {
  const token = ++environmentRequest;
  ++request;
  try {
    await showEnvironment(env, variant, token, seed);
  } catch (error) {
    if (token === environmentRequest) fail(error);
  }
}

async function showEnvironment(env, variant, token, seed) {
  play(false);
  if (activeSet === "pace") {
    const dest = paceDestination(paceTracks, env.id, seed, variant);
    if (!dest) throw Error("No gate-only trials are available on this course.");
    seed = dest.seed;
  }
  const base = dataBase(env);
  $("loading").hidden = false;
  $("content").inert = true;
  $("variants").inert = true;
  const response = await fetch(
    `${base}index.json?v=${recordingVersion}`,
    { cache: "no-cache" },
  );
  if (!response.ok) throw Error("Environment recordings unavailable");
  const incoming = await response.json();
  if (token !== environmentRequest) return;
  environment = env;
  const order = ["method-1", "baseline-1", "baseline-2"];
  if (pairedCollection()) {
    manifest = incoming;
    ({seed:campaignSeed, seeds:seedOptions, entries} = campaignIndex(manifest, seed, activeSet === "pace"));
    seed = campaignSeed;
  } else {
    entries = activeSet === "long"
      ? [...incoming].sort((a,b) => order.indexOf(a.variant) - order.indexOf(b.variant))
      : incoming;
  }
  const modes = activeSet === "pace" ? paceModes : activeSet === "campaign" ? campaignModes : scenarios;
  $("environment-description").textContent = env.description;
  document
    .querySelectorAll("[data-environment]")
    .forEach((b) =>
      b.setAttribute("aria-selected", String(b.dataset.environment === env.id)),
    );
  $("variants").replaceChildren(
    ...entries.map((e) => {
      const b = document.createElement("button");
      b.dataset.variant = e.variant;
      b.setAttribute("role", "tab");
      const title = document.createElement("strong"),
        sub = document.createElement("small");
      title.textContent = modes[e.variant].label;
      sub.textContent = modes[e.variant].subtitle;
      b.append(title, sub);
      b.onclick = () => loadVariant(e.variant, pairedCollection() ? campaignSeed : undefined).catch(fail);
      return b;
    }),
  );
  $("variants").inert = false;
  if (!entries.some(e => e.variant === variant)) {
    if (pairedCollection() && Object.hasOwn(modes, variant) && manifest.audited)
      throw Error("The requested mode is missing from the audited campaign.");
    variant = pairedCollection() ? entries[0].variant : "method-1";
  }
  await loadVariant(variant, seed);
}
function nextChoice(index) {
  if (!record.gatekeeper_enabled) return -1;
  const current = record.epochs[index].selection.index;
  return record.epochs.findIndex((epoch, i) => i > index && epoch.selection.index !== current);
}
$("next-probe").onclick = () => {
  const index = currentEpoch()[1];
  const probe = record.epochs.find((e,i) => i > index && e.source === "explore");
  if (probe) seek(probe.time);
};
$("next-choice").onclick = () => {
  const next = nextChoice(currentEpoch()[1]);
  if (next < 0) return;
  play(false);
  time = record.epochs[next].time;
  update();
  drawPaths();
};
function jumpDecision(direction) {
  if (!record) return;
  play(false);
  const [e,index] = currentEpoch();
  const step = direction < 0 && time > e.time + 1e-8 ? index : index + direction;
  time = record.epochs[Math.max(0, Math.min(record.epochs.length-1, step))].time;
  update();
  drawPaths();
}
$("previous-decision").onclick = () => jumpDecision(-1);
$("next-decision").onclick = () => jumpDecision(1);

function fail(error) {
  console.error(error);
  $("variants").inert = false;
  $("error").textContent = error.message;
  $("error").hidden = false;
  $("loading").hidden = true;
  $("content").inert = false;
}
function finishAttempt() {
  update();
  drawPaths();
  const next = flightAttempts[attemptIndex + 1];
  if (!next || !$("continue-attempts").checked) {
    play(false);
    return;
  }
  $("attempt-transition").textContent = `${record.outcome.label} at ${num(time)} s. Attempt ${attemptIndex+2} restarts at 0.00 s with seed ${next.seed}.`;
  $("attempt-transition").hidden = false;
  resetTimer = setTimeout(() => {
    resetTimer = null;
    $("attempt-transition").hidden = true;
    loadVariant(record.variant, next.seed, true);
  }, 1800);
}
$("recording-attempt").onchange = () => loadVariant(record.variant, Number($("recording-attempt").value));
$("continue-attempts").onchange = () => {
  if (resetTimer !== null) play(false);
};
$("play").onclick = () => {
  if (playing) { play(false); return; }
  if (time >= record.metrics.duration) {
    if (flightAttempts[attemptIndex+1] && $("continue-attempts").checked) {
      play(true);
      finishAttempt();
      return;
    }
    time = 0;
    update();
  }
  play(true);
};
$("restart").onclick = () => {
  play(false);
  time = 0;
  update();
};
$("timeline").oninput = () => {
  play(false);
  time = Number($("timeline").value);
  update();
  drawPaths();
};
$("tube-time").oninput = () => {
  evolving = false;
  tubeTime = Number($("tube-time").value);
  drawPaths();
};
$("evolve").onclick = () => {
  play(false);
  if (tubeTime >= 2.5) tubeTime = 0;
  evolving = !evolving;
  $("evolve").textContent = evolving ? "Ⅱ Pause" : "▶ Evolve";
};
$("full-tube").onclick = () => {
  evolving = false;
  tubeTime = 2.5;
  $("evolve").textContent = "▶ Evolve";
  drawPaths();
};
for (const id of [
  "show-tube",
  "show-rejected",
  "show-mission",
  "show-sweeps",
  "show-body",
  "show-nominal",
  "show-active",
])
  $(id).onchange = drawPaths;
$("show-route").onchange = () => {
  route.visible = $("show-route").checked;
};
$("show-room").onchange = () => {
  if (room) room.visible = $("show-room").checked;
};
$("show-flown").onchange = update;
$("path-span").onchange = update;
$("show-contact").onchange = update;
$("focus-contact").onclick = () => {
  if (!record.outcome.position) return;
  play(false);
  time = record.outcome.time;
  update();
  cameraMode = "tube";
  fit([record.outcome.position]);
};
$("focus-tube").onclick = () => {
  play(false);
  cameraMode = "tube";
  const [e] = currentEpoch();
  const c = record.campaign ? e.commitment : e.candidates[selected];
  if (c?.points) fit(c.points);
};
$("focus-failure").onclick = () => {
  play(false);
  cameraMode = "tube";
  const [e] = currentEpoch(),
    failure = e.candidates[selected].rejection,
    box = failure?.region_validated ? failure.position_box : null;
  if (box)
    fit([
      box.center.map((v, i) => v - box.radius[i]),
      box.center.map((v, i) => v + box.radius[i]),
    ]);
  else if (failure?.marker_position) fit([failure.marker_position]);
};
$("focus-drone").onclick = () => {
  play(false);
  resetCamera("drone");
};
for (const b of document.querySelectorAll("[data-camera]"))
  b.onclick = () => resetCamera(b.dataset.camera);
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;
  // Embedded views are driven by the presentation's shared seek clock.
  if (embedded && !playing) return;
  if (record) {
    if (playing && resetTimer === null) {
      time = Math.min(
        record.metrics.duration,
        time + dt * Number($("playback-speed").value),
      );
      drone.userData.rotors.forEach(
        (r, i) => (r.rotation.z += (i % 2 ? 1 : -1) * dt * 70),
      );
      if (time >= record.metrics.duration) finishAttempt();
    }
    if (evolving) {
      tubeTime = Math.min(2.5, tubeTime + dt);
      if (tubeTime >= 2.5) {
        evolving = false;
        $("evolve").textContent = "▶ Evolve";
        drawPaths();
      }
      if (now - lastUpdate > 60) drawPaths();
    }
    if (now - lastUpdate > 60 && (playing || evolving)) {
      update();
      lastUpdate = now;
    }
  }
  controls.update();
  renderScene();
}
async function start() {
  await drone.userData.ready;
  const response = await fetch(`./data/environments.json?v=${recordingVersion}`, {
    cache: "no-cache",
  });
  const envs = await response.json();
  $("environments").replaceChildren(
    ...envs.map((env) => {
      const b = document.createElement("button");
      b.dataset.environment = env.id;
      b.setAttribute("role", "tab");
      const strong = document.createElement("strong"),
        small = document.createElement("small");
      strong.textContent = env.label;
      small.textContent = env.name;
      b.append(strong, small);
      b.onclick = () => loadEnvironment(env, record?.variant, pairedCollection() ? campaignSeed : undefined).catch(fail);
      return b;
    }),
  );
  const params = new URLSearchParams(location.search);
  const {set, variant, seed} = requestedRecording(params, scenarios);
  activeSet = set;
  const requested = envs.find(e => e.id === params.get("environment"));
  let env = requested || envs[0];
  // The original collection still works in checkouts without the optional
  // experiment. Ordinary slide embeds never fetch an unrelated catalog.
  if (!embedded || activeSet === "pace") {
    const catalog = await fetch("./data/pace/index.json?v=" + recordingVersion, {cache:"no-cache"})
      .then(r => r.ok ? r.json() : null).catch(() => null);
    paceTracks = paceCourses(catalog, envs);
    if (activeSet === "pace") {
      if (!paceTracks.length) {
        activeSet = "campaign";
        $("pace-notice").textContent = "Gate-only recordings are unavailable. Showing the original campaign.";
      } else {
        if (!paceDestination(paceTracks, env.id, seed, variant)) {
          env = envs.find(e => e.id === paceTracks[0].environment);
          if (requested) $("pace-notice").textContent =
            "This course has no paired trial. Showing gate-only recordings for " + env.name + ".";
        }
        if (seed != null && paceDestination(paceTracks,env.id,seed,variant).seed !== seed)
          $("pace-notice").textContent += " The requested seed is unavailable. Showing the first recorded seed.";
      }
      $("pace-notice").hidden = !$("pace-notice").textContent;
    }
  }
  updateCollectionLinks(env, seed, variant);
  $("recording-set").value = activeSet;
  $("recording-set").onchange = () => {
    $("pace-notice").hidden = true;
    const retainSeed = pairedCollection();
    activeSet = $("recording-set").value;
    const sameSeed = retainSeed && pairedCollection() ? campaignSeed : undefined;
    loadEnvironment(environment || env, record?.variant || variant, sameSeed).catch(fail);
  };
  await loadEnvironment(env, variant, seed);
  if (record && (embedded || location.hash === "#flight-scene" || params.has("t"))) {
    const startTime = Number(params.get("t"));
    if (Number.isFinite(startTime) && startTime > 0) {
      time = Math.min(startTime, record.metrics.duration);
      update();
      drawPaths();
    }
    // A link to one flight should hold its terminal state until the user restarts it.
    $("continue-attempts").checked = false;
    if (!embedded) $("flight-scene").scrollIntoView();
  }
  if (record?.campaign && embedded) {
    // A same-origin deck can synchronize its canvases to one common clock.
    window.campaignSeek = seek;
    seek(time);
    window.parent.postMessage({type:"campaign-ready", duration:record.metrics.duration}, location.origin);
  }
  if (record && params.get("play") === "1") play(true);
  requestAnimationFrame(frame);
}
start().catch(fail);

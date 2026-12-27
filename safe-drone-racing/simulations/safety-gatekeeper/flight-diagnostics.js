// Recorded quantities only. A common time cursor links both plots to the replay.
const chartCache = new WeakMap();

function drawCursor(ctx, x, top, bottom) {
  ctx.setLineDash([]);
  ctx.strokeStyle = "#fff8";
  ctx.beginPath();
  ctx.moveTo(x, top);
  ctx.lineTo(x, bottom);
  ctx.stroke();
}

export function drawFlightDiagnostics(record, time) {
  if (!record.samples?.length) return;
  const samples = record.samples;
  for (const [id, unit, first, second, labels] of [
    [
      "command-speed-chart",
      "m/s",
      (s) => s.speed,
      (s) =>
        s.predicted_speed ??
        (s.desired_velocity ? Math.hypot(...s.desired_velocity) : NaN),
      [
        "Actual",
        samples[1]?.predicted_speed != null ? "Predicted" : "Requested",
      ],
    ],
    [
      "altitude-chart",
      "m",
      (s) => s.state[2],
      (s) => s.predicted_altitude,
      ["Actual", "Predicted"],
    ],
  ]) {
    const canvas = document.getElementById(id);
    if (!canvas?.clientWidth) continue;
    const w = canvas.clientWidth,
      h = 180,
      dpr = Math.min(devicePixelRatio, 2);
    const end = samples.at(-1).time || 1, left = 42, right = w - 12, top = 24, bottom = h - 27;
    const x = t => left + (right - left) * t / end;
    const cached = chartCache.get(canvas);
    if (cached?.record === record && cached.width === w && cached.dpr === dpr) {
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(cached.background, 0, 0, w, h);
      drawCursor(ctx, x(time), top, bottom);
      continue;
    }
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    const values = samples
      .flatMap((s) => [first(s), second(s)])
      .filter(Number.isFinite);
    const max = Math.max(1, ...values) * 1.12;
    const y = v => bottom - (bottom - top) * v / max;
    ctx.font = "11px system-ui";
    ctx.fillStyle = "#b8c4d6";
    ctx.fillText(unit, 5, 13);
    for (let k = 0; k <= 4; k++) {
      const v = (max * k) / 4;
      ctx.fillStyle = "#b8c4d6";
      ctx.fillText(v.toFixed(1), 3, y(v) + 4);
      ctx.strokeStyle = "#353d49";
      ctx.beginPath();
      ctx.moveTo(left, y(v));
      ctx.lineTo(right, y(v));
      ctx.stroke();
    }
    (record.campaign ? [first] : [first, second]).forEach((read, k) => {
      ctx.strokeStyle = ["#71e2db", "#efb75f"][k];
      ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = 1.8;
      ctx.setLineDash(k ? [5, 3] : []);
      ctx.beginPath();
      let begun = false;
      for (const s of samples) {
        const value = read(s);
        if (!Number.isFinite(value)) {
          begun = false;
          continue;
        }
        if (!begun) ctx.moveTo(x(s.time), y(value));
        else ctx.lineTo(x(s.time), y(value));
        begun = true;
      }
      ctx.stroke();
      ctx.fillText(labels[k], left + k * 90, 13);
    });
    ctx.fillStyle = "#b8c4d6";
    ctx.fillText("0 s", left, h - 7);
    ctx.textAlign = "right";
    ctx.fillText(`${end.toFixed(0)} s`, right, h - 7);
    const background = document.createElement("canvas");
    background.width = canvas.width;
    background.height = canvas.height;
    background.getContext("2d").drawImage(canvas, 0, 0);
    chartCache.set(canvas, {record, width:w, dpr, background});
    drawCursor(ctx, x(time), top, bottom);
  }
}

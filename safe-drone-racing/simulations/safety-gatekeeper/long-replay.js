// Geometry pages store all recorded trajectory points and validated 10 ms boxes as
// little-endian float64 values. Pages hosts may transparently decode gzip.
export async function unpack(url) {
  const response = await fetch(url);
  if (!response.ok) throw Error(`Recording unavailable (${response.status}): ${url}`);
  const raw = await response.arrayBuffer();
  const header = new Uint8Array(raw, 0, Math.min(2, raw.byteLength));
  if (header[0] !== 0x1f || header[1] !== 0x8b) return raw;
  const decoded = new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(decoded).arrayBuffer();
}

export class ReplayGeometry {
  constructor(record, base) {
    this.record = record;
    this.base = base;
    this.pages = new Map();
    this.size = record.geometry_chunks.epochs_per_chunk;
  }

  page(index) {
    const key = Math.floor(index / this.size);
    let page = this.pages.get(key);
    if (page) this.pages.delete(key);
    else {
      const name = `geometry-${String(key).padStart(3, "0")}.f64.gz`;
      page = unpack(new URL(name, this.base)).then(bytes => new Float64Array(bytes));
      page.catch(() => { if (this.pages.get(key) === page) this.pages.delete(key); });
    }
    this.pages.set(key, page);
    if (this.pages.size > 3) this.pages.delete(this.pages.keys().next().value);
    return page;
  }

  async geometry(index) {
    const e = this.record.epochs[index], values = await this.page(index);
    let offset = e.geometry_offset;
    function triples(n) {
      if (offset + 3*n > values.length) throw Error("Truncated replay geometry");
      return Array.from({length:n}, () => [values[offset++], values[offset++], values[offset++]]);
    }
    const nominal = triples(e.nominal_count), dt = this.record.dt;
    const candidates = e.candidates.map(candidate => {
      const points = triples(candidate.point_count), n = candidate.box_count;
      if (!this.record.gatekeeper_enabled) return {...candidate, points, position_bounds:null};
      const centers = triples(n), radii = triples(n), sweptCenters = triples(n), sweptRadii = triples(n);
      const swept = sweptCenters.map((center, i) => ({
        start_time:e.time + i*dt, end_time:e.time + (i+1)*dt, center, radius:sweptRadii[i],
      }));
      const bounds = {start_time:e.time + dt, centers, radii, swept, validated_until:e.time + n*dt,
        kind:"absolute_diffreach_position_boxes"};
      return {...candidate, points, position_bounds:bounds};
    });
    return {...e, nominal, candidates};
  }

  async epoch(index) {
    const e = await this.geometry(index);
    if (e.commitment) {
      const original = e.commitment.source_epoch === index ? e : await this.geometry(e.commitment.source_epoch);
      const chosen = original.candidates[e.commitment.candidate_index];
      e.commitment = {...e.commitment, points:chosen.points, position_bounds:chosen.position_bounds};
    }
    return e;
  }
}

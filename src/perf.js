// What the headset really does, written down every 5 seconds and sent to the computer that serves the page. Nothing leaves your network.
// Never in the way: no work per frame beyond a few sums, and if the server cannot listen, it stops asking.
export class Perf {
  constructor() {
    this.ms = new Float32Array(1024);
    this.q = [];
    this.on = false;
    this.deaf = false;
    this.busy = false;
  }
  start(info) {
    this.id = Date.now();
    this.on = true;
    this.t0 = performance.now();
    this.info = info;
    this.all = { n: 0, ms: 0, late: 0, slow: 0 };
    this.clear();
  }
  clear() {
    this.n = this.sum = this.cpu = this.cpuMax = this.late = this.pause = 0;
  }
  // raw: ms since the last frame, cpu: ms our own code took, goal: ms a frame should take
  frame(raw, cpu, goal, look) {
    if (!this.on) return;
    if (raw > 1000) {
      this.pause++;
      return;
    } // headset off or menu open: not a slow frame
    if (this.n < 1024) this.ms[this.n++] = raw;
    this.sum += raw;
    this.cpu += cpu;
    if (cpu > this.cpuMax) this.cpuMax = cpu;
    if (raw > goal * 1.5) this.late++;
    if (this.sum >= 5000 || this.n === 1024) this.note(goal, look);
  }
  note(goal, look) {
    const n = this.n;
    if (n < 10) {
      this.clear();
      return;
    }
    const A = this.all;
    A.n += n;
    A.ms += this.sum;
    A.late += this.late;
    A.slow = Math.max(A.slow, this.sum / n);
    const f = this.ms.slice(0, n).sort(),
      r = (v, d = 1) => +v.toFixed(d);
    this.q.push({
      visit: this.id,
      t: r((performance.now() - this.t0) / 1000, 0),
      ...this.info,
      goal: r(1000 / goal, 0),
      fps: r((n * 1000) / this.sum),
      ms: r(this.sum / n),
      p95: r(f[Math.floor(n * 0.95)]),
      worst: r(f[n - 1]),
      late: r((100 * this.late) / n),
      cpu: r(this.cpu / n, 2),
      cpuMax: r(this.cpuMax),
      pause: this.pause,
      ...look(),
    });
    this.clear();
    if (this.q.length > 200) this.q.shift();
    this.send();
  }
  // what the walk was like, in one line, for the page you come back to
  stop(goal, look) {
    if (!this.on) return '';
    this.note(goal, look);
    this.on = false;
    this.send();
    const A = this.all;
    return A.n
      ? `Your last walk: ${((A.n * 1000) / A.ms).toFixed(0)} frames a second on average, ${(1000 / A.slow).toFixed(0)} in the slowest five seconds, ${((100 * A.late) / A.n).toFixed(1)}% late (aim ${(1000 / goal).toFixed(0)}).`
      : '';
  }
  async send() {
    if (this.busy || this.deaf || !this.q.length) return;
    this.busy = true;
    const part = this.q.slice(0, 50);
    try {
      const a = await fetch('/perf', {
        method: 'POST',
        keepalive: true,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(part),
      });
      if (a.ok) this.q = this.q.filter((x) => !part.includes(x));
      else this.deaf = true;
    } catch {
      /* network blinked: keep them for the next try */
    }
    this.busy = false;
  }
}

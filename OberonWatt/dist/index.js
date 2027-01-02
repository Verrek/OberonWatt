const targets = [30, 40, 45, 48, 50, 60, 90, 120];
const cpuGrid = [800, 1280, 1600, 1829, 1969, 2327, 2560, 3200];
const gpuGrid = [500, 625, 750, 875, 1000, 1125, 1250, 1375, 1500, 1625, 1750, 1875, 2000];
const starts = [{
  cpu: 2327,
  gpu: 1250
}, {
  cpu: 2560,
  gpu: 1625
}, {
  cpu: 2560,
  gpu: 1875
}, {
  cpu: 3200,
  gpu: 2000
}];
const median3 = a => [...a].sort((x, y) => x - y)[1];
// Two independent blocks of three accepted Gamescope windows per estimate.
// Never command clocks here. The selected pair is only a HOST startup hint.
class Efficiency {
  constructor() {
    this.key = "";
    this.points = [];
    this.pair = "";
    this.stamp = -Infinity;
    this.source = "";
    this.records = [];
    this.best = void 0;
    this.reference = "";
  }
  get profiles() {
    return this.records.length;
  }
  compareTo(pair) {
    this.reference = pair;
    this.rank(false);
  }
  forget() {
    this.interrupt();
    this.records = [];
    this.rank();
  }
  get count() {
    return this.points.length;
  }
  interrupt() {
    this.points = [];
    this.pair = "";
    this.source = "";
    this.stamp = -Infinity;
  }
  load(app, goal) {
    this.interrupt();
    this.reference = "";
    this.key = "oberonwatt.eff." + app + "." + goal;
    this.records = [];
    try {
      const data = JSON.parse(localStorage.getItem(this.key) || "[]");
      if (Array.isArray(data) && data.length <= cpuGrid.length * gpuGrid.length) {
        for (const x of data) {
          if (x && cpuGrid.some(c => gpuGrid.some(g => x.pair === c + "/" + g)) && [x.w, x.fps, x.p95, x.time].every(Number.isFinite) && x.w > 0 && x.w <= 1000 && x.fps >= goal * .99 && x.fps <= 500 && x.p95 > 0 && x.p95 * goal <= 1050 && !this.records.some(r => r.pair === x.pair)) this.records.push(x);
        }
      }
    } catch {}
    this.rank(false);
  }
  rank(write = true) {
    const now = Date.now();
    this.records = this.records.filter(x => now >= x.time && now - x.time < 86400000);
    this.best = undefined;
    // A lower clock is not evidence of lower power. Compare similar delivery.
    for (const a of this.records) {
      if (this.best && a.w >= this.best.w) continue;
      if (this.records.some(b => (!this.reference || b.pair === this.reference || a.pair === this.reference) && a !== b && Math.abs(a.fps - b.fps) <= .05 * Math.min(a.fps, b.fps) && a.p95 <= b.p95 * 1.05 && b.w - a.w >= Math.max(2, .05 * b.w))) this.best = a;
    }
    if (write && this.key) try {
      localStorage.setItem(this.key, JSON.stringify(this.records));
    } catch {}
  }
  reject(pair) {
    this.interrupt();
    if (this.records.some(x => x.pair === pair)) {
      this.records = this.records.filter(x => x.pair !== pair);
      this.rank();
    }
  }
  accept(pair, s, goal, p, now) {
    var _s$source;
    if (!this.key || s.reason || !((_s$source = s.source) !== null && _s$source !== void 0 && _s$source.startsWith("gs-")) || s.fps < goal * .99 || s.fps > 500 || s.p95 <= 0 || s.p95 * goal > 1050 || ![s.fps, s.p95, p.at, p.cpu, p.gpu, now].every(Number.isFinite) || p.cpu <= 0 || p.gpu <= 0 || p.cpu > 500 || p.gpu > 500 || now < p.at || now - p.at > 3250) {
      this.interrupt();
      return;
    }
    if (this.pair !== pair || this.source !== s.source || p.at - this.stamp > 5500) this.interrupt();
    if (p.at <= this.stamp) return;
    this.stamp = p.at;
    this.pair = pair;
    this.source = s.source;
    this.points.push({
      w: p.cpu + p.gpu,
      fps: s.fps,
      p95: s.p95
    });
    if (this.points.length < 6) return;
    const block = i => {
      const part = this.points.slice(i, i + 3);
      return {
        w: median3(part.map(x => x.w)),
        fps: median3(part.map(x => x.fps)),
        p95: median3(part.map(x => x.p95))
      };
    };
    const a = block(0),
      b = block(3);
    this.points = [];
    if (Math.max(a.w, b.w) > 1.10 * Math.min(a.w, b.w) || Math.max(a.fps, b.fps) > 1.05 * Math.min(a.fps, b.fps)) return;
    const entry = {
      pair,
      w: (a.w + b.w) / 2,
      fps: (a.fps + b.fps) / 2,
      p95: Math.max(a.p95, b.p95),
      time: Date.now()
    };
    this.records = this.records.filter(x => x.pair !== pair);
    this.records.push(entry);
    this.rank();
  }
}
class AutoEco {
  confirmedPower(s, p, now) {
    if (!this.live || this.trial || this.activeBoost || this.boostSince !== null || this.shortCount || p.at < this.powerAfter || this.last !== s) {
      this.efficiency.interrupt();
      return;
    }
    this.efficiency.accept(this.caps.cpu + "/" + this.caps.gpu, s, this.goal, p, now);
  }
  learnKey() {
    return "oberonwatt.failed." + this.app + "." + this.goal;
  }
  learnFailure(axis) {
    if (!this.app || !this.live) return;
    const value = axis + "/" + this.caps.cpu + "/" + this.caps.gpu;
    this.penalty = value;
    try {
      localStorage.setItem(this.learnKey(), JSON.stringify([value, Date.now()]));
    } catch {}
  }
  leaveBoost(now) {
    this.boostSince = this.lowSince = null;
    this.activeBoost = false;
    this.fastAfter = now + 1000;
    this.retryBoost = now + 30000;
    this.hold = now + 15000;
    this.clearWindow();
    this.note = "HOST erneut testen";
  }
  retryAt(key) {
    return this.blocked[key] - ((this.reserve >= 4 || this.fastSource && this.headroom >= 6) && this.quickRetry[key] ? 60000 : 0);
  }
  constructor(base, goal, live) {
    this.base = base;
    this.goal = goal;
    this.live = live;
    this.efficiency = new Efficiency();
    this.powerAfter = 0;
    this.caps = void 0;
    this.near = 0;
    this.retryNear = 0;
    this.gpuMisses = 0;
    this.evaluation = void 0;
    this.stats = {
      count: 0,
      sum: 0,
      met: 0,
      boost: 0
    };
    this.app = 0;
    this.penalty = "";
    this.allowBoost = false;
    this.boostSince = null;
    this.lowSince = null;
    this.retryBoost = 0;
    this.activeBoost = false;
    this.hostFPS = 0;
    this.boostCount = 0;
    this.boostSum = 0;
    this.boostProbeAfter = 0;
    this.recent = [];
    this.reserve = 0;
    this.bad = 0;
    this.steady = 0;
    this.smooth = 0;
    this.onTarget = 0;
    this.tails = [];
    this.anchor = 0;
    this.last = void 0;
    this.at = 0;
    this.hold = 0;
    this.start = 0;
    this.note = "Warte auf Messung";
    this.steps = {
      cpu: cpuGrid.filter(v => v >= 2327),
      gpu: gpuGrid.filter(v => v >= 1250)
    };
    this.trial = void 0;
    this.blocked = {
      cpu: 0,
      gpu: 0
    };
    this.spare = [];
    this.lastFailure = {
      cpu: -Infinity,
      gpu: -Infinity
    };
    this.quickRetry = {
      cpu: false,
      gpu: false
    };
    this.memory = "";
    this.candidate = "";
    this.returnSteps = 0;
    this.returnUntil = 0;
    this.rushUntil = 0;
    this.headroom = 0;
    this.revision = 0;
    this.freshAfter = 0;
    // Short windows can only request a HOST increase or undo a trial.
    // Never count them towards a saving, memory or BOOST decision.
    this.fastSource = "";
    this.fastStamp = -1;
    this.fastAfter = 0;
    this.shortCount = 0;
    this.shortAt = -1;
    this.shortStamp = -1;
    this.shortBand = 0;
    this.caps = starts[base];
  }
  retarget(app, next, now) {
    if (next === this.goal || !targets.includes(next)) return;
    const warm = this.boostSince === null && this.fastSource;
    this.returnSteps = this.live && next < this.goal ? 7 : 0;
    this.rushUntil = warm && next > this.goal ? now + 6000 : 0;
    this.returnUntil = now + 30000;
    if (this.boostSince !== null) this.leaveBoost(now);
    this.hostFPS = this.boostCount = this.boostSum = 0;
    this.stats = {
      count: 0,
      sum: 0,
      met: 0,
      boost: 0
    };
    this.retryNear = 0;
    // Keep a confirmed Gamescope identity across a HOST target change.
    if (!warm) {
      this.fastSource = "";
      this.fastStamp = -1;
    }
    this.fastAfter = Math.max(this.fastAfter, now + 500);
    this.revision++;
    this.gpuMisses = 0;
    this.goal = next;
    this.boostProbeAfter = 0;
    // Keep the capture, actual caps, boost permission and safety cooldowns.
    this.clearWindow();
    this.powerAfter = now;
    this.trial = this.last = undefined;
    this.at = this.start = this.hold = 0;
    this.lowSince = null;
    this.candidate = this.memory = "";
    this.loadMemory(app);
    this.note = "Warte auf Messung";
    this.freshAfter = now + 2500;
  }
  available(cpu, gpu) {
    if (Array.isArray(cpu)) this.steps.cpu = cpuGrid.filter(v => cpu.includes(v));
    if (Array.isArray(gpu)) this.steps.gpu = gpuGrid.filter(v => gpu.includes(v));
  }
  clearWindow() {
    this.efficiency.interrupt();
    this.resetShort();
    this.near = 0;
    this.evaluation = undefined;
    this.recent = [];
    this.reserve = this.bad = this.steady = this.smooth = this.onTarget = 0;
    this.spare = [];
    this.headroom = 0;
    this.tails = [];
    this.anchor = 0;
  }
  reset(note) {
    this.returnSteps = this.rushUntil = 0;
    this.gpuMisses = 0;
    this.fastSource = "";
    this.fastStamp = -1;
    this.clearWindow();
    if (this.boostSince !== null) this.leaveBoost(this.at);
    this.lowSince = null;
    this.at = this.start = 0;
    this.candidate = "";
    this.last = this.trial = undefined;
    this.note = note;
    this.caps = starts[this.base];
  }
  // Record only after sync confirmed the requested clocks. Never overwrite the fixed profile.
  remember(app) {
    if (!this.live || !this.candidate) return;
    const value = this.candidate;
    this.candidate = "";
    if (this.penalty.endsWith("/" + value)) {
      this.penalty = "";
      try {
        localStorage.removeItem(this.learnKey());
      } catch {}
    }
    if (this.memory === value) return;
    try {
      localStorage.setItem("oberonwatt.stable." + app + "." + this.goal, value);
      this.memory = value;
      this.efficiency.compareTo(value);
    } catch {}
  }
  loadMemory(app) {
    this.app = app;
    this.efficiency.load(app, this.goal);
    this.penalty = "";
    try {
      const [key, at] = JSON.parse(localStorage.getItem(this.learnKey()) || "[]");
      if (typeof key === "string" && Number.isSafeInteger(at) && Date.now() >= at && Date.now() - at < 86400000) this.penalty = key;
    } catch {}
    try {
      const v = localStorage.getItem("oberonwatt.stable." + app + "." + this.goal);
      if (v && cpuGrid.some(c => gpuGrid.some(g => v === c + "/" + g))) this.memory = v;
    } catch {}
    this.efficiency.compareTo(this.memory);
  }
  locks(now = this.at) {
    return ["gpu", "cpu"].map(key => {
      const seconds = Math.ceil((this.retryAt(key) - now) / 1000);
      return seconds > 0 ? " · " + key.toUpperCase() + " gesperrt " + seconds + " s" : "";
    }).join("");
  }
  status() {
    var _this$last;
    const load = (_this$last = this.last) === null || _this$last === void 0 ? void 0 : _this$last.gpuLoad;
    const countdown = this.locks();
    return this.note + countdown + (load ? " · GPU " + Math.round(load) + " %" : "") + (this.memory ? " · Zuletzt stabil " + this.memory + " MHz" : "");
  }
  observe(s, now) {
    var _this$trial, _this$trial2, _this$trial3, _this$trial4;
    // A missed confirmation must never carry a candidate into a later tick.
    this.candidate = "";
    if (s.reason || !s.source || !Number.isSafeInteger(s.stamp) || s.stamp < 0 || !Number.isFinite(s.fps) || s.fps < 10 || s.fps > 500 || !Number.isFinite(s.p95) || s.p95 <= 0 || s.p95 > 200) {
      this.reset(s.reason || "Messung pausiert");
      return;
    }
    if (this.last) {
      const dt = now - this.at,
        elapsed = s.stamp - this.last.stamp;
      if (s.source === this.last.source && elapsed >= 0 && dt >= 0 && dt < 2700) return;
      if (s.source !== this.last.source || dt > 6500 || elapsed < 0 || Math.abs(dt - elapsed) > 1700) {
        this.reset("Signalwechsel · zurück zum Startprofil");
        return;
      }
      if (elapsed < 1800) {
        this.reset("Keine neuen Bilder");
        return;
      }
    }
    if (!this.last) this.start = now;
    this.fastSource = s.source.startsWith("gs-") ? s.source : "";
    this.fastStamp = s.stamp;
    this.last = s;
    this.at = now;
    const cost = s.p95 * this.goal / 1000;
    this.stats.count++;
    this.stats.sum += s.fps;
    if (s.fps >= this.goal * .99) this.stats.met++;
    if (this.activeBoost) this.stats.boost++;
    const poor = s.fps < this.goal * .95 || cost > 1.25;
    const good = s.fps >= this.goal * .99 && cost < 1.09;
    const spare = s.fps >= this.goal * 1.05 && s.p95 <= Math.round(100000 / this.goal) / 100;
    // Only confirmed HOST maximum samples count toward the sustained deficit.
    if (this.boostSince !== null) {
      this.reserve = spare ? this.reserve + 1 : 0;
      this.steady = good ? this.steady + 1 : 0;
      const elapsed = now - this.boostSince;
      if (this.activeBoost) {
        this.boostCount++;
        this.boostSum += s.fps;
      }
      // Discard an ineffective BOOST trial. A frame cap can conceal spare
      // capacity, so periodically recheck HOST even after a useful boost.
      const mean = this.boostSum / Math.max(1, this.boostCount);
      const ineffective = elapsed >= 15000 && this.boostCount >= 4 && mean < this.goal * .99 && mean < this.hostFPS + this.goal * .03;
      const probe = elapsed >= 15000 && this.steady >= 4 && now >= this.boostProbeAfter;
      if (!this.allowBoost || !this.activeBoost && elapsed >= 12000 || elapsed >= 15000 && this.reserve >= 4 || ineffective || probe || elapsed >= 90000) {
        this.leaveBoost(now);
        if (ineffective) this.retryBoost = now + 120000;
        if (probe) this.boostProbeAfter = now + 120000;
      } else this.note = this.activeBoost ? "BOOST aktiv" : "BOOST angefordert";
      return;
    }
    // Compare two full windows after a regular upstep. Short emergency
    // windows and discontinuities discard the comparison.
    const ev = this.evaluation;
    if (ev) {
      ev.sum += s.fps;
      ev.tail += s.p95;
      ev.n++;
      if (ev.n >= 2) {
        const useful = ev.sum / ev.n >= ev.fps + this.goal * .015 || ev.tail / ev.n < ev.p95 * .96;
        if (ev.axis === "gpu") this.gpuMisses = useful ? 0 : this.gpuMisses + 1;else this.gpuMisses = 0;
        this.evaluation = undefined;
        if (ev.near && !useful && !poor && !good && this.steps[ev.axis].includes(ev.previous[ev.axis])) {
          this.caps = ev.previous;
          this.retryNear = now + 60000;
          this.hold = now + 15000;
          this.clearWindow();
          this.note = "Kein Gewinn · zurück";
          return;
        }
      }
    }
    if (this.live && this.allowBoost && this.caps.cpu === 3200 && this.caps.gpu === 2000 && now >= this.retryBoost && s.fps < this.goal * .95) {
      if (this.lowSince === null) {
        this.lowSince = now;
        this.hostFPS = s.fps;
      } else this.hostFPS = (this.hostFPS + s.fps) / 2;
      const left = Math.ceil((6000 - (now - this.lowSince)) / 1000);
      if (left > 0) {
        this.note = "BOOST prüfen · " + left + " s";
        return;
      }
      this.efficiency.reject("3200/2000");
      this.boostSince = now;
      this.boostCount = this.boostSum = 0;
      this.candidate = "";
      this.clearWindow();
      this.note = "BOOST angefordert";
      return;
    }
    this.lowSince = null;
    this.spare.push(spare);
    if (this.spare.length > 8) this.spare.shift();
    const margin = this.spare.filter(Boolean).length;
    this.recent.push(good);
    if (this.recent.length > 8) this.recent.shift();
    const count = this.recent.filter(Boolean).length;
    this.steady = good ? this.steady + 1 : 0;
    // At a limiter there is no measurable FPS surplus. Probe one axis
    // only after sustained smooth delivery, independent of GPU load.
    this.smooth = good && cost <= 1.05 ? this.smooth + 1 : 0;
    this.reserve = s.fps >= this.goal * 1.2 && cost <= .90 ? this.reserve + 1 : 0;
    this.headroom = s.fps >= this.goal * 1.10 && cost <= 1 ? this.headroom + 1 : 0;
    // A flat FPS signal can conceal spare capacity. Test one step, never infer a cap.
    const direct = this.live && !!this.fastSource;
    // Retain the initial normalized P95 across consecutive GPU reductions.
    // A slowly worsening frame time must not become the next reference.
    const capped = direct && s.fps >= this.goal * .99 && s.fps <= this.goal * 1.01 && cost <= 1.24;
    if (capped) {
      this.tails.push(cost);
      if (this.tails.length > 4) this.tails.shift();
    } else this.tails = [];
    this.onTarget = this.tails.length;
    const mean = this.tails.reduce((a, b) => a + b, 0) / Math.max(1, this.onTarget);
    const baseline = (_this$trial = this.trial) === null || _this$trial === void 0 ? void 0 : _this$trial.baseline;
    const needed = ((_this$trial2 = this.trial) === null || _this$trial2 === void 0 ? void 0 : _this$trial2.axis) === "cpu" || this.caps.gpu < 1250 ? 4 : 2;
    const passing = baseline !== undefined && this.onTarget >= needed && mean <= baseline * 1.08 && mean <= 1.18;
    const startProbe = this.onTarget === 4 && mean <= 1.16;
    const follow = passing && ((_this$trial3 = this.trial) === null || _this$trial3 === void 0 ? void 0 : _this$trial3.axis) === "gpu" && now >= this.trial.until;
    this.anchor = follow ? baseline : startProbe ? mean : 0;
    const probe = direct && (!!this.anchor || this.headroom >= 4 || this.headroom > 0 && this.spare.length >= 6 && this.spare.slice(-6).every(Boolean));
    this.bad = poor ? this.bad + 1 : 0;
    const delay = Math.ceil((this.hold - now) / 1000);
    const ready = probe || this.reserve >= 4 || spare && this.spare.length === 8 && margin >= 6 || this.smooth >= 10;
    const quickTrial = !!((_this$trial4 = this.trial) !== null && _this$trial4 !== void 0 && _this$trial4.quick);
    const finished = this.trial && now >= this.trial.until;
    const failed = baseline !== undefined ? !passing && this.headroom < needed : !good || !quickTrial && count < 4;
    const revert = this.trial && (this.bad >= 2 || s.fps < this.goal * .8 || finished && failed || baseline !== undefined && poor);
    if (finished && !revert && this.shortCount && now - this.shortAt < 850) {
      this.note = "FPS-Rückgang prüfen";
      return;
    }
    if (finished && !revert) this.trial = undefined;
    if ((this.steady >= 8 || finished && (passing || this.steady >= 4)) && !this.trial) this.candidate = this.caps.cpu + "/" + this.caps.gpu;
    const emergency = s.fps < this.goal * .8;
    this.near = !this.trial && !poor && s.fps >= this.goal * .95 && s.fps < this.goal * .99 ? this.near + 1 : 0;
    const narrow = this.near >= 5 && now >= this.retryNear && this.live;
    const up = emergency || this.bad >= 2 || !!revert || narrow;
    const progress = baseline !== undefined ? "Spartest prüfen" : this.onTarget === 4 && !startProbe ? "Bildzeiten schwanken" : this.onTarget ? "Ziel stabil " + Math.min(4, this.onTarget) + "/4" : direct && this.headroom ? "Reserve " + Math.min(4, this.headroom) + "/4" : this.reserve > 0 ? "Reserve " + Math.min(4, this.reserve) + "/4" : spare ? margin + "/8 Reserve · 6 nötig" : good ? "Ziel halten" : "Reserve fehlt";
    this.note = poor ? "Mehr Leistung prüfen · 1/2" : progress + (delay > 0 ? " · noch " + delay + " s" : !good && !capped ? " · Ziel knapp" : "");
    if (!up && this.shortCount && now - this.shortAt < 850) {
      this.note = "FPS-Rückgang prüfen";
      return;
    }
    // A lower target opens a bounded series of probes, each evaluated
    // using a full, fresh 2.5 s sample. Never infer spare power from a cap.
    if (!good || now > this.returnUntil || this.returnSteps <= 3 && !this.headroom) this.returnSteps = 0;
    if (this.returnSteps && this.smooth && s.source.startsWith("gs-") && !up && !this.trial && delay <= 0) {
      this.change(now, false, false, undefined, false, true);
      return;
    }
    if (!emergency && !revert && now - this.start < 5500) {
      if (this.bad >= 2) this.note = "Messung läuft …";
      return;
    }
    if (!up && (!ready || delay > 0 || this.trial)) return;
    this.change(now, up, !!revert, s, narrow);
  }
  resetShort() {
    this.shortCount = this.shortBand = 0;
    this.shortAt = this.shortStamp = -1;
  }
  accelerate(s, now) {
    var _this$evaluation;
    if (!this.live || this.boostSince !== null || now < this.fastAfter || !this.fastSource || s.source !== this.fastSource || !Number.isSafeInteger(s.stamp) || s.reason || !Number.isFinite(s.fps) || s.fps < 10 || s.fps >= this.goal * .98 || !Number.isFinite(s.p95) || s.p95 <= 0 || s.p95 > 200) {
      this.resetShort();
      return false;
    }
    if (s.stamp <= this.fastStamp) return false;
    this.fastStamp = s.stamp;
    const cost = s.p95 * this.goal / 1000;
    const severe = s.fps < this.goal * .8;
    const near = s.fps >= this.goal * .95;
    if (cost <= (severe ? 1.10 : near ? 1.015 : 1.04) || near && now < this.retryNear) {
      this.resetShort();
      return false;
    }
    const band = severe ? 1 : near ? 5 : 2;
    const age = now - this.shortAt,
      span = s.stamp - this.shortStamp;
    if (band !== this.shortBand || age > 850 || span > 850) this.resetShort();
    // An open panel polls every 250 ms. Do not double-count overlapping windows.
    if (this.shortCount && (age < 400 || span < 400)) return false;
    this.shortAt = now;
    this.shortStamp = s.stamp;
    this.shortBand = band;
    if (++this.shortCount < band) return false;
    this.resetShort();
    const beforeTrial = !!this.trial,
      before = this.caps,
      priorNote = this.note;
    if (!severe && ((_this$evaluation = this.evaluation) === null || _this$evaluation === void 0 ? void 0 : _this$evaluation.axis) === "gpu") {
      const ev = this.evaluation;
      this.gpuMisses = s.fps < ev.fps + this.goal * .015 && s.p95 >= ev.p95 * .96 ? this.gpuMisses + 1 : 0;
    }
    this.change(now, true, !!this.trial, severe ? undefined : s, near);
    if (before === this.caps) {
      this.note = priorNote;
      return false;
    }
    this.candidate = "";
    this.last = undefined;
    this.lowSince = null;
    this.at = now;
    this.start = 0;
    this.freshAfter = now + 2500;
    // Shorten recovery only for a deliberate large target increase.
    this.fastAfter = now + (severe && !(now < this.rushUntil && s.fps < this.goal * .75 && !beforeTrial) ? 1000 : 500);
    return true;
  }
  change(now, up, revert, s, narrow = false, quick = false) {
    if (up) this.returnSteps = 0;
    const {
      cpu,
      gpu
    } = this.caps;
    // GPU utilization is telemetry only. Try the smaller GPU steps first.
    const cpuFirst = up ? this.gpuMisses >= 2 || cpu < 2327 && gpu >= 1250 : gpu <= 1250 && cpu > 2327;
    const order = cpuFirst ? ["cpu", "gpu"] : ["gpu", "cpu"];
    const skipped = [];
    const direct = this.live && !!this.fastSource;
    let next;
    let axis;
    if (revert && this.trial) {
      if (!this.steps[this.trial.axis].includes(this.trial.previous[this.trial.axis])) {
        this.reset("Taktstufe fehlt · Startprofil");
        return;
      }
      axis = this.trial.axis;
      next = this.trial.previous;
    } else {
      for (const key of order) {
        const grid = this.steps[key];
        const i = grid.indexOf(this.caps[key]);
        if (i < 0) {
          skipped.push(key.toUpperCase() + " · Takt nicht gemeldet");
          continue;
        }
        let v = grid[i + (up ? 1 : -1)];
        const floor = key === "cpu" ? 2327 : 1250;
        // After a sustained loss, recover to the known ECO+ range one axis at a time.
        if (up && !narrow && this.caps[key] < floor && grid.includes(floor)) v = floor;
        if (v === undefined) {
          skipped.push(key.toUpperCase() + " · " + (up ? "Maximum" : "Minimum"));
          continue;
        }
        if (!up) {
          if (v < floor) {
            const fullWindow = this.anchor && this.onTarget === 4 || this.headroom >= 4;
            const adjacent = key === "gpu" ? gpu - v === 125 : cpuGrid.indexOf(cpu) - cpuGrid.indexOf(v) === 1;
            if (!adjacent) {
              skipped.push(key.toUpperCase() + " · Zwischenstufe fehlt");
              continue;
            }
            if (!direct || quick || !fullWindow) {
              skipped.push(key.toUpperCase() + " · Reserve abwarten");
              continue;
            }
          }
          if (now < this.retryAt(key)) {
            skipped.push(key.toUpperCase() + " · Testpause");
            continue;
          }
          const preferred = this.memory ? this.memory.split("/").map(Number) : null;
          const known = preferred === null || preferred === void 0 ? void 0 : preferred[key === "cpu" ? 0 : 1];
          if (quick) {
            if (key === "gpu" && known && v < known && (!this.headroom || cpu > preferred[0])) {
              skipped.push("GPU · Startwert prüfen");
              continue;
            }
            if (key === "cpu" && (!known || v < known)) {
              if (gpu !== 1250 || !this.headroom) {
                skipped.push("CPU · Reserve abwarten");
                continue;
              }
              // Require two fresh long samples before an unlearned CPU probe.
              if (this.headroom < 2) return;
            }
          }
          // Lowering the other axis must not bypass a failed combination.
          const pair = {
            cpu,
            gpu,
            [key]: v
          };
          const repeat = direct ? 12 : 20;
          const [axisFailed, failedCpu, failedGpu] = this.penalty.split("/");
          const failed = key === axisFailed && pair.cpu <= Number(failedCpu) && pair.gpu <= Number(failedGpu);
          let surplus = 0;
          for (let j = this.spare.length - 1; j >= 0 && this.spare[j]; j--) surplus++;
          if (failed && this.reserve < 4 && this.smooth < repeat && !(direct && this.headroom > 0 && surplus >= 6)) {
            const strong = direct && this.headroom > 0;
            skipped.push(key.toUpperCase() + " " + v + " MHz · Fehlversuch · " + (strong ? "Reserve " + surplus + "/6" : "stabil " + this.smooth + "/" + repeat));
            continue;
          }
          if (key === "cpu" && cpu - v > 640 || key === "gpu" && gpu - v > 125) {
            skipped.push(key.toUpperCase() + " · Zwischenstufe fehlt");
            continue;
          }
          const need = direct ? 8 : 15;
          if (key === "cpu" && cpu - v > 300 && !quick && this.reserve < 4 && this.smooth < need && !(this.anchor && this.onTarget === 4 && this.tails.every(x => x <= 1.16))) {
            skipped.push("CPU · stabil " + this.smooth + "/" + need);
            continue;
          }
        }
        next = {
          cpu,
          gpu,
          [key]: v
        };
        axis = key;
        break;
      }
    }
    if (!next || !axis) {
      if (quick) this.returnSteps = 0;
      this.note = up ? "Ziel verfehlt · Auto-Maximum" : cpu === this.steps.cpu[0] && gpu === this.steps.gpu[0] ? cpu === 2327 && gpu === 1250 ? "ECO+ stabil" : "Minimum stabil" : skipped.join(" · ") || "Ziel halten";
      return;
    }
    const label = axis.toUpperCase() + " " + next[axis] + " MHz";
    if (!this.live) {
      this.note = "Empfehlung · " + label + " testen";
      return;
    }
    if (up) this.efficiency.reject(cpu + "/" + gpu);
    if (!up) this.blocked[axis] = 0;
    if (revert) {
      this.learnFailure(axis);
      this.quickRetry[axis] = now - this.lastFailure[axis] >= 120000;
      this.lastFailure[axis] = now;
      this.blocked[axis] = now + 90000;
    }
    const baseline = !up && !quick && direct && this.anchor ? this.anchor : undefined;
    const dwell = !up && (next.cpu < 2327 || next.gpu < 1250) ? 11500 : baseline ? axis === "gpu" ? 5500 : 11500 : quick ? axis === "cpu" ? 5500 : 2500 : direct && axis === "gpu" && (this.onTarget >= 4 || this.headroom >= 4) ? 11500 : 15000;
    this.trial = up ? undefined : {
      axis,
      previous: this.caps,
      until: now + dwell,
      quick,
      baseline
    };
    if (quick) {
      this.returnSteps--;
      if (axis === "cpu") this.returnSteps = 0;
    }
    this.hold = now + (up ? 30000 : dwell);
    this.note = (revert ? "Zurück · " : up ? "Mehr Leistung · " : "Spartest · ") + label;
    this.fastAfter = now + (quick || baseline || next.cpu < 2327 || next.gpu < 1250 ? 500 : 1000);
    const previous = this.caps;
    this.caps = next;
    this.clearWindow();
    if (!up || revert || !s) this.gpuMisses = 0;else {
      if (narrow) this.retryNear = now + 30000;
      this.evaluation = {
        axis,
        previous,
        fps: s.fps,
        p95: s.p95,
        near: narrow,
        n: 0,
        sum: 0,
        tail: 0
      };
    }
  }
}

const english = {
  "Sparsamer Start · ": "Efficient start · ",
  "Messfenster · ": "Sample windows · ",
  "Gemessene Taktpaare · ": "Measured clock pairs · ",
  "Verbrauchsdaten für dieses Ziel löschen": "Clear power history for this target",
  "Diagnose als CSV speichern": "Save diagnostics as CSV",
  "Export fehlgeschlagen": "Export failed",
  "HOST übernehmen · Automatik starten": "Take over HOST · Start auto",
  "Nur ohne anderen Taktregler. Ersetzt die Grenzen. Bei Spielende gelten wieder 3500/2230 MHz.": "Only if no other clock manager is active. Replaces current limits and restores 3500/2230 MHz on release.",
  "Für diese Sitzung pausieren": "Pause for this session",
  "Fortsetzen": "Resume",
  "FPS – · Warte auf Messung": "FPS – · Waiting for data",
  "Seit Regelstart": "Current run",
  "Ziel erreicht": "On target",
  "Keine Sensorwerte": "Sensor data unavailable",
  "Warte auf Freigabe": "Waiting for clearance",
  "Regelung pausiert": "Control paused",
  "Start ausstehend": "Start pending",
  "Aus": "Off",
  "Erweitert": "Advanced",
  "FPS-Limit in Steam einstellen.": "Set the FPS limit in Steam.",
  "Auto-ECO · BOOST erlauben": "Auto-ECO · Allow BOOST",
  "Pro Spiel · 173 W nach 6 s unter 95 % des Ziels bei maximalem HOST-Takt.": "Per game · 173 W after 6 s below 95% of target at maximum HOST clocks.",
  "Spielprofil": "Game profile",
  "Spiel wird erkannt …": "Detecting game …",
  "Kein Spiel aktiv": "No game running",
  "Individuell": "Custom",
  "Boost aus": "Boost off",
  " W Soll": " W target",
  "Gespeichert ": "Saved ",
  "kein Wattwert": "no power target",
  " · pausiert": " · paused",
  " · vorher ": " · previous ",
  "Gespeichert · ": "Saved · ",
  " noch unbestätigt": " pending confirmation",
  "Oberon-Regelung inaktiv": "Oberon control inactive",
  "„Automatisch regeln“ speichert Auto-ECO für dieses Spiel. „Stoppen“ schaltet den Autostart aus.": "“Start automatic control” saves Auto-ECO for this game. “Stop” disables auto-start.",
  "Starte ein Spiel, um ein Profil zu wählen.": "Launch a game to choose a profile.",
  "HOST · Taktprofile": "HOST · Clock profiles",
  "Automatik": "Automatic",
  "Beobachtung": "Monitoring",
  "Testversion": "Experimental",
  "Gamescope · Ohne Steam-Startoptionen testen.": "Gamescope · No Steam launch options needed.",
  "Zuerst ein festes HOST-Profil wählen.": "Select a fixed HOST profile first.",
  "Startprofil ": "Initial profile ",
  " · Autostart aktiv": " · Auto-start enabled",
  " · nur diese Sitzung": " · this session only",
  " · Ziel pro Spiel gespeichert beim Start": " · target saved per game on start",
  "Ziel · ": "Target · ",
  "Stoppen · Startprofil laden": "Stop and restore initial profile",
  "Nur beobachten": "Monitor only",
  "Automatisch regeln": "Start automatic control",
  "Festes Profil · CPU / GPU in MHz": "Fixed profile · CPU / GPU in MHz",
  "Zurück zu ": "Restore ",
  "HOST-Limits aufheben": "Clear HOST limits",
  "Für HOST zuerst BOOST-Sperre ausschalten.": "Unlock BOOST before using HOST.",
  "Eigene Obergrenzen · erst beim Übernehmen aktiv": "Custom limits · take effect when applied",
  "Taktgrenzen übernehmen": "Apply clock limits",
  "BOOST · GPU-Budget": "BOOST · GPU power budget",
  "Sparsam": "Economy",
  "Leise": "Quiet",
  "Ausgewogen": "Balanced",
  "Leistung": "Performance",
  "Standard": "Default",
  "Profil entfernen": "Remove profile",
  "BOOST sperren": "Lock BOOST off",
  "Nur für dieses Spiel. HOST übernimmt auch die GPU. Das Wattlimit kann entfallen und der Verbrauch steigen.": "For this game only. HOST also controls the GPU. The power limit may be removed and power use may rise.",
  "Das Budget ist der Sollwert für die GPU. Der Gesamtverbrauch der PS5 kann höher sein.": "The budget is the GPU power target. Total PS5 power use may be higher.",
  "Grenzen · CPU ": "Limits · CPU "
};
const messages = {
  "HOST bereits begrenzt": "Existing HOST limits",
  "Kein Gewinn · zurück": "No improvement · reverting",
  "Statusprüfung": "Status check",
  "HOST erneut testen": "Retry HOST",
  "BOOST aktiv": "BOOST active",
  "BOOST angefordert": "BOOST requested",
  "BOOST prüfen": "Checking BOOST",
  "BOOST nicht verfügbar": "BOOST unavailable",
  "Warte auf Messung": "Waiting for data",
  "Zuletzt stabil": "Last stable",
  "Messung pausiert": "Monitoring paused",
  "Signalwechsel · zurück zum Startprofil": "Signal changed · initial profile restored",
  "Keine neuen Bilder": "No new frames",
  "Mehr Leistung prüfen": "Checking for a boost",
  "Ziel halten": "Holding target",
  "Reserve fehlt": "Insufficient headroom",
  "Reserve": "Headroom",
  "6 nötig": "6 required",
  "gesperrt": "locked for",
  "noch ": "wait ",
  "Ziel knapp": "Close to target",
  "Messung läuft": "Measuring",
  "Taktstufe fehlt · Startprofil": "Missing clock step · initial profile",
  "Ziel verfehlt": "Below target",
  "Auto-Maximum": "Automatic limit reached",
  "Minimum stabil": "Minimum stable",
  "ECO+ stabil": "ECO+ stable",
  "Grenzen halten": "Holding limits",
  "Ziel stabil": "Stable target",
  "stabil ": "stable ",
  "Fehlversuch": "Previous trial failed",
  "FPS-Rückgang prüfen": "Checking FPS drop",
  "Takt nicht gemeldet": "Clock not reported",
  "Testpause": "Trial cooldown",
  "Startwert prüfen": "Checking baseline",
  "Reserve abwarten": "Waiting for headroom",
  "Zwischenstufe fehlt": "Missing intermediate step",
  "Empfehlung": "Recommendation",
  " testen": " trial",
  "Zurück": "Restored",
  "Mehr Leistung": "Boost",
  "Spartest prüfen": "Checking lower limit",
  "Bildzeiten schwanken": "Uneven frame times",
  "Spartest": "Lower limit trial",
  "Verbinde …": "Connecting …",
  "Messlücke": "Gap in data",
  "Sammle Bildzeiten": "Collecting frame times",
  "Keine aktuellen Bilder für App": "No recent frames for app",
  "Zu viele fehlende Bildzeiten": "Too many missing frame times",
  "Warte auf App": "Waiting for app",
  "Mehrere Sitzungen": "Multiple sessions",
  "Kein Socket im Game Mode": "No socket in Game Mode",
  "Steuerprotokoll v6 nicht verfügbar": "Control protocol v6 unavailable",
  "Verbindung fehlt oder beendet": "Connection unavailable or closed",
  "Ungültige Aufnahme.": "Invalid capture.",
  "Andere App aktiv.": "Another app is active.",
  "Aufnahmestopp unbestätigt.": "Capture stop unconfirmed.",
  "HOST-Profil wählen.": "Select a HOST profile.",
  "Falscher MangoHud-Nutzer.": "Wrong MangoHud user.",
  "Keine gültige App-ID.": "Invalid app ID.",
  "Messordner ~/AutoEco/": "Log folder ~/AutoEco/",
  " fehlt.": " missing.",
  "Messdatei für ps5 nicht verfügbar.": "Measurement file unavailable for ps5.",
  "Ungültige CSV-Daten.": "Invalid CSV data.",
  "Ungültiges Profil": "Invalid profile",
  "Plugin startet noch.": "Plugin starting.",
  "Plugin wird beendet.": "Plugin shutting down.",
  "Messdienst nicht erreichbar": "Measurement service unavailable",
  "Aufnahme angefordert · Warte auf Messdaten": "Capture requested · Waiting for data",
  "Keine CSV · Messordner und Startoptionen prüfen.": "No CSV · Check log folder and launch options.",
  "HOST-Grenzen nicht bestätigt.": "HOST limits unconfirmed.",
  "Wattwert nicht bestätigt.": "Power target unconfirmed.",
  "BOOST-Aus nicht bestätigt.": "BOOST off unconfirmed.",
  "ps5-perf fehlt in /usr/bin, /usr/sbin und /usr/libexec.": "ps5-perf missing from /usr/bin, /usr/sbin and /usr/libexec.",
  "Zeitüberschreitung bei": "Timeout running",
  "ps5-perf meldet einen Fehler.": "ps5-perf reported an error.",
  "Aktuelles GPU-Budget ist nicht lesbar.": "Cannot read GPU budget.",
  "Budget extern geändert. Bitte Profil erneut wählen.": "Budget changed externally. Select profile again.",
  "Oberon-Leistungsregelung inaktiv. ps5-perf status prüfen.": "Oberon power control inactive. Check ps5-perf status.",
  "Ausgangswert über 173 W. Erst auf Standard zurückstellen.": "Initial value above 173 W. Restore defaults first.",
  "Angefordertes Budget wurde nicht bestätigt.": "Requested budget unconfirmed.",
  "BOOST unverändert. Oberon und Schutzstatus prüfen.": "BOOST unchanged. Check Oberon and protection status.",
  "BOOST extern aktiviert. Profil prüfen.": "BOOST enabled externally. Check profile.",
  "HOST noch nicht bestätigt.": "HOST unconfirmed.",
  "BOOST-Umschaltung nicht bestätigt.": "BOOST change unconfirmed.",
  "HOST braucht eine gemeinsame CPU-Policy.": "HOST requires a shared CPU policy.",
  "HOST braucht simple_ondemand für die GPU.": "HOST requires simple_ondemand for the GPU.",
  "Grenze oder HOST nicht bestätigt": "Limit or HOST unconfirmed",
  "HOST-Rückstellung offen": "HOST restore pending",
  "Zuerst BOOST-Sperre ausschalten und Universal prüfen.": "Unlock BOOST and check Universal first.",
  "Taktstufe nicht verfügbar oder Minimum zu hoch.": "Clock step unavailable or minimum too high.",
  "HOST-Limit extern geändert oder Rückstellung offen.": "HOST limit changed externally or restore pending.",
  "HOST braucht 3500/2230 MHz als Ausgangsgrenzen.": "HOST requires initial limits of 3500/2230 MHz.",
  "Grenze extern geändert.": "Limit changed externally.",
  "ECO im HOST-Modus nicht bestätigt.": "ECO unconfirmed in HOST mode.",
  "Vorheriges HOST-Profil aktiv.": "Previous HOST profile active.",
  "Ordner gehört nicht ps5.": "Folder not owned by ps5.",
  "Messordner zu voll. Alte Logs verschieben.": "Log folder full. Move old logs.",
  "Mehrere aktive Logs.": "Multiple active logs.",
  "Warte auf aktuelles MangoHud-Log.": "Waiting for current MangoHud log.",
  "Letztes Log beendet · Stoppen, dann „Automatisch regeln“ wählen.": "Log ended · Stop and start automatic control again.",
  "Log ohne neue Daten · Warte auf Aufnahme.": "No new data · Waiting for capture.",
  "Log nicht verfügbar.": "Log unavailable.",
  "Warte auf MangoHud-Einzelbilder.": "Waiting for MangoHud frames.",
  "CSV unvollständig.": "Incomplete CSV.",
  "Unterbrochene Messung.": "Measurement interrupted.",
  "Hänger oder Messlücke.": "Stall or gap in data.",
  "Sammle Einzelbilder": "Collecting frames",
  "Messung unklar. log_interval=0 prüfen.": "Unreliable data. Check log_interval=0.",
  "Zuerst BOOST-Sperre ausschalten.": "Unlock BOOST first.",
  "HOST nur bis 173 W Ausgangswert.": "HOST requires an initial budget of at most 173 W.",
  "Budget nicht bestätigt.": "Budget unconfirmed."
};
const languageKey = "oberonwatt.language";
let steamLanguage = "";
let preference = "auto";
async function detectLanguage() {
  try {
    preference = localStorage.getItem(languageKey) || "auto";
  } catch {}
  try {
    var _SteamClient, _SteamClient$GetCurre;
    const value = await ((_SteamClient = window.SteamClient) === null || _SteamClient === void 0 || (_SteamClient = _SteamClient.Settings) === null || _SteamClient === void 0 || (_SteamClient$GetCurre = _SteamClient.GetCurrentLanguage) === null || _SteamClient$GetCurre === void 0 ? void 0 : _SteamClient$GetCurre.call(_SteamClient));
    if (typeof value === "string") steamLanguage = value;
  } catch {}
}
function language() {
  var _window$navigator;
  const raw = preference === "de" || preference === "en" ? preference : steamLanguage || ((_window$navigator = window.navigator) === null || _window$navigator === void 0 ? void 0 : _window$navigator.language) || "de";
  return /^(german|de)([-_]|$)/i.test(raw) ? "de" : "en";
}
function cycleLanguage() {
  preference = preference === "auto" ? "de" : preference === "de" ? "en" : "auto";
  try {
    localStorage.setItem(languageKey, preference);
  } catch {}
}
function languageLabel() {
  const de = language() === "de";
  return (de ? "Sprache · " : "Language · ") + (preference === "auto" ? "Steam · " : "") + (de ? "Deutsch" : "English");
}
function t(s) {
  var _english$s;
  return language() === "de" ? s : (_english$s = english[s]) !== null && _english$s !== void 0 ? _english$s : s;
}
// Translate only internal status messages after the meter has parsed them.
const parts = Object.keys(messages).sort((a, b) => b.length - a.length);
function message(s) {
  if (language() === "de") return s;
  for (const key of parts) if (s.includes(key)) s = s.split(key).join(messages[key]);
  return s;
}

const manifest = {"name":"OberonWatt"};
const API_VERSION = 3;
const internalAPIConnection = window.__DECKY_SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED_deckyLoaderAPIInit;
if (!internalAPIConnection) {
    throw new Error('[@decky/api]: Failed to connect to the loader as as the loader API was not initialized. This is likely a bug in Decky Loader.');
}
let api;
try {
    api = internalAPIConnection.connect(API_VERSION, manifest.name);
}
catch {
    api = internalAPIConnection.connect(1, manifest.name);
    console.warn(`[@decky/api] Requested API version ${API_VERSION} but the running loader only supports version 1. Some features may not work.`);
}
if (api._version != API_VERSION) {
    console.warn(`[@decky/api] Requested API version ${API_VERSION} but the running loader only supports version ${api._version}. Some features may not work.`);
}
const callable = api.callable;
const definePlugin = (fn) => {
    return (...args) => {
        return fn(...args);
    };
};










const sample = callable("sample_frames");
const fpsKey = app => "oberonwatt.fps." + app;
let auto = null,
  goal = 60;
const sync = callable("sync_budget");
const cpus = [1600, 1829, 1969, 2327, 2560, 3200, 3500];
const gpus = [1250, 1375, 1500, 1625, 1750, 1875, 2000, 2125];
const profiles = [{
  name: "ECO+",
  cpu: 2327,
  gpu: 1250
}, {
  name: "ECO",
  cpu: 2560,
  gpu: 1625
}, {
  name: "Balanced",
  cpu: 2560,
  gpu: 1875
}, {
  name: "Performance",
  cpu: 3200,
  gpu: 2000
}];
const encode = v => v.cpu + "/" + v.gpu;
function decode(value) {
  if (value === "3500/2000" && localStorage.getItem(ecoKey(id) + ".custom") !== "1") return profiles[3];
  if (value === "1") return profiles[1];
  if (!value) return null;
  const [cpu, gpu] = value.split("/").map(Number);
  return cpus.includes(cpu) && gpus.includes(gpu) && encode({
    cpu,
    gpu
  }) === value ? {
    cpu,
    gpu
  } : null;
}
const nameOf = v => {
  var _profiles$find$name, _profiles$find;
  return (_profiles$find$name = (_profiles$find = profiles.find(p => encode(p) === encode(v))) === null || _profiles$find === void 0 ? void 0 : _profiles$find.name) !== null && _profiles$find$name !== void 0 ? _profiles$find$name : "Individuell";
};
let paused = false,
  eco = null,
  draft = profiles[1];
const ecoKey = id => "oberonwatt.eco." + id;
const pauseKey = id => "oberonwatt.pause." + id;
const levels = [90, 110, 130, 150, 173];
const key = id => "oberonwatt.v1." + id;
let id = 0,
  title = "",
  target = 0,
  previous = -1,
  running = false,
  stopped = false,
  queued = false;
let visible = null;
let state = {};
function game() {
  var _window$SteamUIStore, _ref, _app$appid;
  const store = (_window$SteamUIStore = window.SteamUIStore) !== null && _window$SteamUIStore !== void 0 ? _window$SteamUIStore : DFL.Router;
  const app = store === null || store === void 0 ? void 0 : store.MainRunningApp;
  const n = Number((_ref = (_app$appid = app === null || app === void 0 ? void 0 : app.appid) !== null && _app$appid !== void 0 ? _app$appid : store === null || store === void 0 ? void 0 : store.MainRunningAppID) !== null && _ref !== void 0 ? _ref : 0);
  return {
    id: Number.isSafeInteger(n) && n > 0 && n !== 769 && n !== 4294967295 ? n : 0,
    name: app === null || app === void 0 ? void 0 : app.display_name
  };
}
let request = null;
let confirmed = 0;
let releaseNeeded = false,
  draftApp = 0;
const meterControl = callable("control_meter");
let capture = null,
  captureApp = 0,
  connected = false,
  startedAt = 0,
  meterHint = "";
async function reconcileMeter(session, app) {
  if (capture === session && (!session || captureApp === app)) return;
  if (capture && connected) {
    try {
      meterHint = (await meterControl(captureApp, false)).error || "";
    } catch {
      meterHint = "Aufnahmestopp unbestätigt.";
    }
  }
  capture = null;
  connected = false;
  if (!session || session !== auto || stopped || game().id !== app) return;
  capture = session;
  captureApp = app;
  meterHint = "";
  try {
    const reply = await meterControl(app, true);
    connected = !!reply.ok;
    meterHint = reply.error || "";
  } catch {
    meterHint = "Messdienst nicht erreichbar.";
  }
  startedAt = performance.now();
  if (stopped && connected) await reconcileMeter(null, 0);
}
function meterReading(r) {
  if (!r.reason || !/^(Letztes Log|Warte auf aktuelles|Log ohne neue)/.test(r.reason)) return r;
  const age = performance.now() - startedAt;
  if (!connected && meterHint) return {
    ...r,
    reason: meterHint
  };
  if (connected && age < 9000) return {
    ...r,
    reason: "Aufnahme angefordert · Warte auf Messdaten …"
  };
  if (connected && r.reason.startsWith("Warte")) return {
    ...r,
    reason: "Keine CSV · Messordner und Startoptionen prüfen."
  };
  return r;
}
const boostKey = app => "oberonwatt.autoboost." + app;
const autoKey = app => "oberonwatt.auto." + app;
let sessionPaused = false;
let resumeBase = -1,
  expanded = false,
  wanted = false,
  fixed = null;
let suspended = false,
  reconnectAt = 0,
  generation = 0,
  applying = false;
function baseFor(profile) {
  const found = profiles.findIndex(p => profile && encode(profile) === encode(p));
  return found < 0 ? 1 : found;
}
function newSession(base, live) {
  const next = new AutoEco(base, goal, live);
  next.allowBoost = localStorage.getItem(boostKey(id)) === "1";
  next.loadMemory(id);
  return next;
}
let profileError = "";
const readRails = callable("read_rails");
let railsBusy = false,
  railsText = "",
  railsEpoch = 0,
  nextRails = 0;
let power = {
  at: -Infinity,
  cpu: 0,
  gpu: 0
};
function resetRails() {
  power = {
    at: -Infinity,
    cpu: 0,
    gpu: 0
  };
  railsEpoch++;
  railsText = "";
  nextRails = 0;
}
async function pollRails() {
  var _auto;
  const now = performance.now();
  if (stopped || !visible && !((_auto = auto) !== null && _auto !== void 0 && _auto.live) || railsBusy || now < nextRails) return;
  const epoch = railsEpoch;
  nextRails = now + 1000;
  railsBusy = true;
  let text = "Keine Sensorwerte";
  try {
    var _r$CPU, _r$GFX;
    const r = await readRails();
    if (epoch === railsEpoch && !stopped) power = {
      at: now,
      cpu: (_r$CPU = r.CPU) !== null && _r$CPU !== void 0 ? _r$CPU : 0,
      gpu: (_r$GFX = r.GFX) !== null && _r$GFX !== void 0 ? _r$GFX : 0
    };
    const fmt = n => typeof n === "number" && Number.isFinite(n) && n > 0 ? n.toFixed(1) + " W" : "–";
    const cpu = fmt(r.CPU),
      gpu = fmt(r.GFX);
    if (cpu !== "–" || gpu !== "–") text = "CPU " + cpu + " · GPU " + gpu;
  } catch {
    if (epoch === railsEpoch) power.at = -Infinity;
    // An unavailable sensor must never leave the old value on screen.
  } finally {
    railsBusy = false;
    if (epoch === railsEpoch && !stopped && visible && text !== railsText) {
      railsText = text;
      visible();
    }
  }
}
const sampleFast = callable("sample_fast");
let preview;
let readingFast = false;
const saveTrace = callable("save_trace");
let trace = [],
  origin = 0,
  logStatus = "",
  saving = false,
  lastSample = -Infinity;
function record(event, r, caps, rpc = 0, reason = "") {
  if (!id) return;
  const now = performance.now();
  if (event === "sample" || event === "missing") {
    if (now - lastSample < 400) return;
    lastSample = now;
  }
  if (!trace.length) origin = now;
  const value = n => typeof n === "number" && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
  const watts = now - power.at <= 3250 ? power : undefined;
  trace.push([value(now - origin), event, goal, value(r === null || r === void 0 ? void 0 : r.fps), value(r === null || r === void 0 ? void 0 : r.p95), value(state.cpuCap), value(state.gpuCap), value(caps === null || caps === void 0 ? void 0 : caps.cpu), value(caps === null || caps === void 0 ? void 0 : caps.gpu), Number(state.owner === "boost"), value(rpc), value(watts === null || watts === void 0 ? void 0 : watts.cpu), value(watts === null || watts === void 0 ? void 0 : watts.gpu), String(reason || (r === null || r === void 0 ? void 0 : r.reason) || "").replace(/[\x00-\x1f]/g, " ").slice(0, 180)]);
  if (trace.length > 960) trace.shift();
}
async function fastTick() {
  const session = auto,
    app = id;
  if (stopped || !session || session !== capture || !connected || !app || suspended || readingFast || app !== game().id || !visible && (!session.live || session.boostSince !== null) || session.last && !session.last.source.startsWith("gs-")) return;
  const revision = session.revision,
    caps = session.caps,
    start = performance.now();
  readingFast = true;
  try {
    var _r$source;
    const r = await sampleFast(app);
    const now = performance.now();
    if (stopped || app !== id || app !== game().id || auto !== session || session !== capture || revision !== session.revision || session.caps !== caps || request || now - start > 240) return;
    const valid = !r.reason && ((_r$source = r.source) === null || _r$source === void 0 ? void 0 : _r$source.startsWith("gs-")) && Number.isSafeInteger(r.stamp) && r.stamp >= 0 && (!session.fastSource || session.fastSource === r.source) && r.fps >= 10 && r.fps <= 500 && Number.isFinite(r.fps) && Number.isFinite(r.p95) && r.p95 > 0 && r.p95 <= 200;
    preview = valid && visible ? {
      session,
      reading: r,
      at: now,
      revision
    } : undefined;
    if (r.control && !running && state.owner === "host" && state.eco && state.cpuCap === caps.cpu && state.gpuCap === caps.gpu && session.accelerate(r.control, now)) {
      record("up", r.control, session.caps, 0, session.note + session.locks(now));
      void tick(true);
    } else {
      var _visible;
      record(r.control && !r.control.reason ? "sample" : "missing", r.control);
      // Give a pending short-window recovery priority over another saving step.
      if (valid && !running && session.returnSteps && session.fastSource && !session.shortCount && (!session.last || now - session.at >= 2750) && now >= session.freshAfter && now <= session.returnUntil) void tick();
      (_visible = visible) === null || _visible === void 0 || _visible();
    }
  } catch {
    if (session === auto && !stopped) {
      var _visible2;
      preview = undefined;
      (_visible2 = visible) === null || _visible2 === void 0 || _visible2();
    }
  } finally {
    readingFast = false;
  }
}
async function tick(fast = false) {
  if (stopped) return;
  if (running) {
    queued = true;
    return;
  }
  running = true;
  try {
    var _watts;
    const current = game();
    const changed = id !== current.id;
    if (changed) {
      var _visible3;
      trace = [];
      logStatus = "";
      lastSample = -Infinity;
      sessionPaused = false;
      resetRails();
      auto = null;
      request = null;
      confirmed = 0;
      state = {};
      generation++;
      suspended = false;
      wanted = false;
      fixed = null;
      reconnectAt = 0;
      id = current.id;
      profileError = "";
      resumeBase = -1;
      meterHint = "";
      draftApp = 0;
      target = 0;
      paused = false;
      eco = null;
      draft = profiles[1];
      (_visible3 = visible) === null || _visible3 === void 0 || _visible3();
    }
    title = id ? current.name || "App " + id : "Kein Spiel aktiv";
    if (changed && previous !== 0) releaseNeeded = true;
    if (releaseNeeded) {
      const release = await sync(0, false, false, false, false, 2560, 1625);
      if (release.error) {
        state = release;
        return;
      }
      previous = 0;
      releaseNeeded = false;
      if (stopped || game().id !== id) {
        queued = true;
        return;
      }
    }
    const saved = id ? Number(localStorage.getItem(key(id))) : 0;
    target = levels.includes(saved) ? saved : 0;
    paused = !!id && localStorage.getItem(pauseKey(id)) === "1";
    fixed = id ? decode(localStorage.getItem(ecoKey(id))) : null;
    const mode = id ? localStorage.getItem(autoKey(id)) : null;
    wanted = !!id && !paused && (mode === "fps" || !!fixed && mode === encode(fixed) && profiles.some(p => encode(p) === mode));
    eco = wanted && !sessionPaused ? profiles[baseFor(fixed)] : fixed;
    if (draftApp !== id) {
      goal = Number(localStorage.getItem(fpsKey(id)));
      if (!targets.includes(goal)) goal = 60;
      // Arm once per launch. Never infer consent from an old FPS target.
      resumeBase = wanted ? baseFor(fixed) : -1;
      draft = eco !== null && eco !== void 0 ? eco : profiles[1];
      draftApp = id;
    }
    const revisionAtStart = generation;
    const pending = request;
    request = null;
    const adopt = (pending === null || pending === void 0 ? void 0 : pending.app) === id ? pending.adopt : undefined;
    const manual = !!pending && pending.app === id && !adopt;
    applying = manual || !!adopt;
    const desired = manual ? (_watts = pending.watts) !== null && _watts !== void 0 ? _watts : target : target;
    const pause = manual ? pending.pause : paused;
    let useEco = manual ? pending.eco : eco;
    if (manual || !eco || !auto || paused || encode(eco) !== encode(profiles[auto.base])) auto = null;
    const session = auto;
    let measured;
    if (capture !== session) await reconcileMeter(session, id);
    if (stopped) return;
    if (session !== auto || game().id !== id) {
      queued = true;
      return;
    }
    if (suspended && !manual) return;
    if (session && fast) useEco = session.caps;else if (session) {
      const revision = session.revision;
      let reading;
      try {
        reading = await sample(id);
      } catch {
        reading = {
          reason: "Messdienst nicht erreichbar"
        };
      }
      if (stopped) return;
      if (session !== auto || request || game().id !== id) {
        queued = true;
        return;
      }
      if ((reading.reconnect || !connected) && performance.now() >= reconnectAt) {
        reconnectAt = performance.now() + 12000;
        try {
          const reply = await meterControl(id, true);
          connected = !!reply.ok;
          meterHint = reply.error || "";
        } catch {
          connected = false;
        }
        if (stopped || session !== auto || request || game().id !== id) {
          queued = true;
          return;
        }
      }
      const fresh = revision === session.revision && performance.now() >= session.freshAfter;
      session.activeBoost = state.owner === "boost";
      session.available(state.cpuSteps, state.gpuSteps);
      if (fresh) {
        const current = meterReading(reading);
        const before = session.caps;
        const prior = session.last;
        session.observe(current, performance.now());
        if (session.last === current && prior !== current && session.caps === before && state.owner === "host" && state.eco && state.cpuCap === before.cpu && state.gpuCap === before.gpu) measured = {
          sample: current,
          power: {
            ...power
          },
          revision
        };
        record(reading.reason ? "missing" : "slow", reading, session.caps, 0, reading.reason || (prior === session.last ? "Messfenster überlappt" : session.note + session.locks(performance.now())));
        if (reading.reason) preview = undefined;
      }
      useEco = session.caps;
    }
    if (session && session.boostSince !== null) {
      const fwAt = performance.now();
      const fw = await sync(173, true, false, false, false, 2560, 1625, true);
      if (stopped) return;
      if (game().id !== id || session !== auto || request || session.boostSince === null) {
        queued = true;
        return;
      }
      if (fw.error || fw.watts !== 173 || fw.boost !== true) {
        profileError = fw.error || "BOOST nicht verfügbar";
        record("error", undefined, undefined, performance.now() - fwAt, profileError);
        session.leaveBoost(performance.now());
        if (fw.guard) {
          profileError = "";
          state = fw;
          auto = null;
          confirmed = 0;
          suspended = fw.retryable !== true;
          resumeBase = suspended ? -1 : baseFor(fixed);
          return;
        }
        if (fw.retryable === false) {
          suspended = true;
          auto = null;
          resumeBase = -1;
          state = fw;
          return;
        }
      } else {
        state = fw;
        record("boost", undefined, undefined, performance.now() - fwAt);
        confirmed = 0;
        session.note = fw.owner === "boost" ? "BOOST aktiv" : "BOOST angefordert";
        return;
      }
    }
    const token = useEco ? -3 : pause ? -2 : desired;
    if (visible || token || previous !== token || manual) {
      var _useEco$cpu, _useEco, _useEco$gpu, _useEco2;
      const before = draft;
      if (adopt && (!useEco || game().id !== id || generation !== revisionAtStart)) {
        queued = true;
        return;
      }
      const sent = performance.now();
      const change = useEco && (useEco.cpu !== state.cpuCap || useEco.gpu !== state.gpuCap);
      if (change) record("request", undefined, useEco !== null && useEco !== void 0 ? useEco : undefined);
      const result = adopt && useEco ? await sync(0, true, false, false, true, useEco.cpu, useEco.gpu, false, adopt) : await sync(useEco ? 0 : desired, !!visible || manual, manual, !useEco && pause, !!useEco, (_useEco$cpu = (_useEco = useEco) === null || _useEco === void 0 ? void 0 : _useEco.cpu) !== null && _useEco$cpu !== void 0 ? _useEco$cpu : 2560, (_useEco$gpu = (_useEco2 = useEco) === null || _useEco2 === void 0 ? void 0 : _useEco2.gpu) !== null && _useEco$gpu !== void 0 ? _useEco$gpu : 1625);
      if (stopped) return;
      previous = result.error ? -1 : token;
      if (game().id !== id) {
        queued = true;
        return;
      }
      if (!manual && generation !== revisionAtStart) {
        queued = true;
        return;
      }
      if (result.eco || result.error || result.watts || manual || !token) state = result;
      if (result.error) record("error", undefined, useEco !== null && useEco !== void 0 ? useEco : undefined, performance.now() - sent, result.error);
      if (result.error) {
        if (result.guard || result.existing) profileError = "";
        if (wanted && !sessionPaused) {
          suspended = result.retryable === false;
          resumeBase = suspended ? -1 : baseFor(fixed);
        }
        if (manual && useEco) profileError = encode(useEco) + " MHz · " + result.error;
        auto = null;
        confirmed = 0;
        return;
      }
      if (useEco) {
        confirmed = 0;
        if (!result.eco || result.owner !== "host" || result.cpuCap !== useEco.cpu || result.gpuCap !== useEco.gpu) {
          auto = null;
          suspended = wanted;
          state = {
            error: "HOST-Grenzen nicht bestätigt."
          };
          record("error", undefined, useEco, performance.now() - sent, state.error);
          return;
        }
        if (change) {
          var _session$trial, _session$trial2;
          const done = performance.now();
          record("confirmed", undefined, useEco, done - sent);
          if (session) {
            session.powerAfter = done + 500;
            session.efficiency.interrupt();
          }
          if (session && session === auto && ((_session$trial = session.trial) !== null && _session$trial !== void 0 && _session$trial.quick || (_session$trial2 = session.trial) !== null && _session$trial2 !== void 0 && _session$trial2.baseline)) {
            session.fastAfter = Math.max(session.fastAfter, done + 500);
            session.freshAfter = Math.max(session.freshAfter, done + 2500);
          }
        }
        if (manual) {
          sessionPaused = false;
          wanted = false;
          localStorage.removeItem(autoKey(id));
          localStorage.setItem(ecoKey(id), encode(useEco));
          fixed = useEco;
          if (encode(useEco) === "3500/2000") localStorage.setItem(ecoKey(id) + ".custom", "1");
          if (draft === before) draft = useEco;
        }
        if (!session && !manual && !request && !auto && resumeBase >= 0 && encode(useEco) === encode(profiles[resumeBase]) && wanted && !paused) {
          var _auto$efficiency$best, _result$cpuSteps2, _result$gpuSteps2;
          // control_meter requires confirmed HOST limits. Reconcile on the next pass.
          profileError = "";
          auto = newSession(resumeBase, true);
          // Learned pairs have already passed AutoEco grid validation.
          // Re-test deep limits in the new scene before using them again.
          const stable = [(_auto$efficiency$best = auto.efficiency.best) === null || _auto$efficiency$best === void 0 ? void 0 : _auto$efficiency$best.pair, auto.memory].map(value => {
            if (!value) return null;
            const [cpu, gpu] = value.split("/").map(Number);
            return {
              cpu: Math.max(cpu, 2327),
              gpu: Math.max(gpu, 1250)
            };
          }).find(pair => {
            var _result$cpuSteps, _result$gpuSteps;
            return pair && pair.cpu >= 2327 && pair.gpu >= 1250 && ((_result$cpuSteps = result.cpuSteps) === null || _result$cpuSteps === void 0 ? void 0 : _result$cpuSteps.includes(pair.cpu)) && ((_result$gpuSteps = result.gpuSteps) === null || _result$gpuSteps === void 0 ? void 0 : _result$gpuSteps.includes(pair.gpu));
          });
          if (stable && (_result$cpuSteps2 = result.cpuSteps) !== null && _result$cpuSteps2 !== void 0 && _result$cpuSteps2.includes(stable.cpu) && (_result$gpuSteps2 = result.gpuSteps) !== null && _result$gpuSteps2 !== void 0 && _result$gpuSteps2.includes(stable.gpu)) {
            auto.caps = stable;
            auto.freshAfter = performance.now() + 2500;
          }
          resumeBase = -1;
          queued = true;
        }
        if (!session) eco = useEco;else if (session === auto && !request) {
          if (!change && measured && measured.revision === session.revision) session.confirmedPower(measured.sample, measured.power, performance.now());
          session.remember(id);
        }
        return;
      }
      if (manual) {
        if (desired && result.watts !== desired) {
          state = {
            error: "Wattwert nicht bestätigt."
          };
          confirmed = 0;
          return;
        }
        if (pause && !result.paused) {
          state = {
            error: "BOOST-Aus nicht bestätigt."
          };
          return;
        }
        sessionPaused = false;
        wanted = false;
        localStorage.removeItem(autoKey(id));
        if (pending.watts === 0) {
          for (const fps of targets) {
            localStorage.removeItem("oberonwatt.stable." + id + "." + fps);
            localStorage.removeItem("oberonwatt.eff." + id + "." + fps);
            localStorage.removeItem("oberonwatt.failed." + id + "." + fps);
          }
          localStorage.removeItem(fpsKey(id));
          localStorage.removeItem(boostKey(id));
          goal = 60;
        }
        localStorage.removeItem(ecoKey(id));
        localStorage.removeItem(ecoKey(id) + ".custom");
        eco = fixed = null;
        if (pause) localStorage.setItem(pauseKey(id), "1");else localStorage.removeItem(pauseKey(id));
        paused = pause;
        if (desired) localStorage.setItem(key(id), String(desired));else localStorage.removeItem(key(id));
        target = desired;
      }
      if (result.watts) confirmed = target === result.watts ? target : 0;
    }
  } catch (e) {
    if (wanted && !sessionPaused) resumeBase = baseFor(fixed);
    auto = null;
    previous = -1;
    confirmed = 0;
    state = {
      error: String(e)
    };
    record("error", undefined, undefined, 0, state.error);
  } finally {
    var _visible4;
    applying = false;
    running = false;
    (_visible4 = visible) === null || _visible4 === void 0 || _visible4();
    if (queued) {
      queued = false;
      void tick();
    }
  }
}
function select(rendered, value, pause = false, useEco = null) {
  if (!rendered || releaseNeeded || draftApp !== rendered || rendered !== id || game().id !== rendered) {
    void tick();
    return;
  }
  generation++;
  suspended = false;
  auto = null;
  resumeBase = -1;
  profileError = "";
  request = {
    app: rendered,
    watts: value,
    pause,
    eco: useEco
  };
  void tick();
}
function Panel() {
  var _preview, _auto2, _auto4, _profiles$shown$name, _profiles$shown, _state$owner, _auto5, _auto6, _auto7, _auto$last;
  const [, refresh] = SP_REACT.useState(0);
  SP_REACT.useEffect(() => {
    void detectLanguage().then(() => {
      var _visible5;
      return (_visible5 = visible) === null || _visible5 === void 0 ? void 0 : _visible5();
    });
    visible = () => refresh(n => n + 1);
    void tick();
    return () => {
      visible = null;
      preview = undefined;
      resetRails();
    };
  }, []);
  const boostOption = {
    label: t("Auto-ECO · BOOST erlauben"),
    description: t("Pro Spiel · 173 W nach 6 s unter 95 % des Ziels bei maximalem HOST-Takt."),
    checked: !!id && localStorage.getItem(boostKey(id)) === "1",
    disabled: !id || paused || releaseNeeded,
    onChange: v => {
      if (!rendered || rendered !== id || game().id !== id || paused) return;
      if (v) localStorage.setItem(boostKey(id), "1");else localStorage.removeItem(boostKey(id));
      if (auto) {
        auto.allowBoost = v;
        if (!v && auto.boostSince !== null) {
          auto.leaveBoost(performance.now());
          void tick();
        }
      }
      refresh(n => n + 1);
    }
  };
  const selected = target;
  const base = profiles.findIndex(p => eco && encode(p) === encode(eco));
  const shown = profiles.findIndex(p => p.cpu === state.cpuCap && p.gpu === state.gpuCap);
  const canStart = base >= 0 && shown === base && !!state.eco && !paused;
  function start(live) {
    if (!rendered || game().id !== rendered || rendered !== id || releaseNeeded || request || applying || suspended) return;
    resumeBase = -1;
    generation++;
    if (auto) {
      auto = null;
      sessionPaused = false;
      wanted = false;
      localStorage.removeItem(autoKey(id));
    } else if (canStart && eco && encode(eco) === encode(profiles[base])) {
      localStorage.setItem(fpsKey(id), String(goal));
      if (live) {
        wanted = true;
        localStorage.setItem(autoKey(id), "fps");
      } else {
        sessionPaused = false;
        wanted = false;
        localStorage.removeItem(autoKey(id));
      }
      profileError = "";
      auto = newSession(base, live);
    }
    refresh(n => n + 1);
    void tick();
  }
  const rendered = releaseNeeded || draftApp !== id ? 0 : id;
  const enabled = wanted || !!auto;
  const reading = auto && ((_preview = preview) === null || _preview === void 0 ? void 0 : _preview.session) === auto && preview.revision === auto.revision && performance.now() - preview.at < 500 ? preview.reading : (_auto2 = auto) !== null && _auto2 !== void 0 && _auto2.last && !auto.last.source.startsWith("gs-") ? auto.last : undefined;
  function choose(v) {
    if (!rendered || rendered !== id || game().id !== id || releaseNeeded || paused || request || applying || !Number.isInteger(v) || v < 0 || v > targets.length) return;
    sessionPaused = false;
    if (v === 0) {
      if (!wanted && !auto) return;
      generation++;
      suspended = false;
      wanted = false;
      auto = null;
      resumeBase = -1;
      profileError = "";
      localStorage.removeItem(autoKey(id));
    } else {
      goal = targets[v - 1];
      record("target");
      localStorage.setItem(fpsKey(id), String(goal));
      if (auto) {
        const boosting = auto.boostSince !== null;
        auto.retarget(id, goal, performance.now());
        if (boosting) void tick();
        refresh(n => n + 1);
        return;
      }
      // Moving through intermediate targets must not consume HOST retries
      // or dismiss an outstanding protection / ownership error.
      if (wanted && state.error && (suspended || state.retryable === true)) {
        refresh(n => n + 1);
        return;
      }
      generation++;
      suspended = false;
      wanted = true;
      resumeBase = baseFor(fixed);
      profileError = "";
      localStorage.setItem(autoKey(id), "fps");
    }
    refresh(n => n + 1);
    void tick();
  }
  function toggleSession() {
    var _auto3;
    if (!rendered || game().id !== rendered || rendered !== id || request || applying || suspended || !wanted || !((_auto3 = auto) !== null && _auto3 !== void 0 && _auto3.live) && !sessionPaused) return;
    generation++;
    sessionPaused = !sessionPaused;
    auto = null;
    resumeBase = sessionPaused ? -1 : baseFor(fixed);
    refresh(n => n + 1);
    void tick();
  }
  const offer = state.existing;
  function recover() {
    if (!offer || offer !== state.existing || !rendered || rendered !== id || game().id !== id || request || running || applying || paused || !wanted || sessionPaused || auto) return;
    generation++;
    suspended = false;
    profileError = "";
    resumeBase = baseFor(fixed);
    request = {
      app: id,
      watts: null,
      pause: false,
      eco: null,
      adopt: offer
    };
    void tick();
  }
  const stats = (_auto4 = auto) === null || _auto4 === void 0 ? void 0 : _auto4.stats;
  const status = state.guard && state.retryable ? t("Warte auf Freigabe") : suspended || sessionPaused ? t("Regelung pausiert") : auto ? auto.live ? t("Automatik") : t("Beobachtung") : wanted ? t("Start ausstehend") : state.eco ? t((_profiles$shown$name = (_profiles$shown = profiles[shown]) === null || _profiles$shown === void 0 ? void 0 : _profiles$shown.name) !== null && _profiles$shown$name !== void 0 ? _profiles$shown$name : "Individuell") : state.watts ? state.watts + t(" W Soll") : t("Aus");
  return SP_JSX.jsxs(DFL.PanelSection, {
    title: t("Spielprofil"),
    children: [SP_JSX.jsx(DFL.PanelSectionRow, {
      children: SP_JSX.jsxs("div", {
        style: {
          background: "#142833",
          borderRadius: 8,
          padding: 12,
          overflowWrap: "anywhere"
        },
        children: [SP_JSX.jsx("div", {
          style: {
            fontWeight: 600
          },
          children: id ? title : t("Kein Spiel aktiv")
        }), SP_JSX.jsxs("div", {
          style: {
            fontSize: 18,
            color: "#74e7d2",
            margin: "5px 0"
          },
          children: [status, " ", (_state$owner = state.owner) === null || _state$owner === void 0 ? void 0 : _state$owner.toUpperCase()]
        }), auto && SP_JSX.jsx("div", {
          children: reading ? reading.fps.toFixed(1) + " FPS · P95 " + reading.p95.toFixed(1) + " ms" : t("FPS – · Warte auf Messung")
        }), SP_JSX.jsx("div", {
          style: {
            fontSize: 14,
            fontVariantNumeric: "tabular-nums",
            margin: "3px 0"
          },
          children: railsText ? t(railsText) : "CPU – · GPU –"
        }), state.eco && SP_JSX.jsxs("div", {
          style: {
            fontSize: 13
          },
          children: ["Max. CPU ", state.cpuCap, " MHz \xB7 GPU ", state.gpuCap, " MHz"]
        }), auto && SP_JSX.jsx("div", {
          style: {
            fontSize: 13,
            marginTop: 5
          },
          children: message(auto.note + auto.locks(performance.now()))
        }), id > 0 && SP_JSX.jsxs("div", {
          style: {
            fontSize: 12,
            opacity: .8,
            marginTop: 5
          },
          children: [t("Gespeichert · "), wanted ? goal + " FPS" : fixed ? t(nameOf(fixed)) : selected ? selected + " W" : t("Aus")]
        }), paused && SP_JSX.jsx("div", {
          children: t("Für HOST zuerst BOOST-Sperre ausschalten.")
        }), (state.error || profileError) && SP_JSX.jsx("div", {
          style: {
            color: "#ffcf89"
          },
          children: message(profileError || state.error || "")
        })]
      })
    }), offer && wanted && !sessionPaused && SP_JSX.jsx(DFL.PanelSectionRow, {
      children: SP_JSX.jsx(DFL.ButtonItem, {
        layout: "below",
        disabled: !rendered || applying || !!request || paused,
        description: t("Nur ohne anderen Taktregler. Ersetzt die Grenzen. Bei Spielende gelten wieder 3500/2230 MHz."),
        onClick: recover,
        children: t("HOST übernehmen · Automatik starten")
      })
    }), SP_JSX.jsx(DFL.PanelSectionRow, {
      children: SP_JSX.jsx(DFL.SliderField, {
        label: t("Ziel · ") + (enabled ? goal + " FPS" : t("Aus")),
        min: 0,
        max: targets.length,
        value: enabled ? targets.indexOf(goal) + 1 : 0,
        step: 1,
        notchCount: targets.length + 1,
        notchTicksVisible: true,
        showValue: false,
        disabled: !rendered || paused || applying || !!request,
        onChange: choose
      })
    }), SP_JSX.jsx(DFL.PanelSectionRow, {
      children: SP_JSX.jsx("div", {
        style: {
          fontSize: 12,
          opacity: .85
        },
        children: id ? t("FPS-Limit in Steam einstellen.") : t("Starte ein Spiel, um ein Profil zu wählen.")
      })
    }), wanted && (((_auto5 = auto) === null || _auto5 === void 0 ? void 0 : _auto5.live) || sessionPaused) && SP_JSX.jsx(DFL.PanelSectionRow, {
      children: SP_JSX.jsx(DFL.ButtonItem, {
        layout: "below",
        disabled: !rendered || suspended || applying || !!request,
        onClick: toggleSession,
        children: sessionPaused ? t("Fortsetzen") : t("Für diese Sitzung pausieren")
      })
    }), SP_JSX.jsx(DFL.PanelSectionRow, {
      children: SP_JSX.jsxs(DFL.ButtonItem, {
        layout: "below",
        onClick: () => {
          expanded = !expanded;
          refresh(n => n + 1);
        },
        children: [expanded ? "▾ " : "▸ ", t("Erweitert")]
      })
    }), expanded && [((_auto6 = auto) === null || _auto6 === void 0 ? void 0 : _auto6.live) && SP_JSX.jsx(DFL.PanelSectionRow, {
      children: SP_JSX.jsxs("div", {
        style: {
          fontSize: 13
        },
        children: [auto.efficiency.best ? t("Sparsamer Start · ") + auto.efficiency.best.pair + " MHz · " + auto.efficiency.best.w.toFixed(1) + " W" : t("Messfenster · ") + auto.efficiency.count + "/6", SP_JSX.jsx("br", {}), t("Gemessene Taktpaare · "), auto.efficiency.profiles]
      })
    }, "eff"), ((_auto7 = auto) === null || _auto7 === void 0 ? void 0 : _auto7.live) && auto.efficiency.profiles > 0 && SP_JSX.jsx(DFL.PanelSectionRow, {
      children: SP_JSX.jsx(DFL.ButtonItem, {
        layout: "below",
        onClick: () => {
          var _auto8;
          if (!((_auto8 = auto) !== null && _auto8 !== void 0 && _auto8.live) || id !== rendered || game().id !== id || auto.stats !== stats) return;
          auto.efficiency.forget();
          refresh(n => n + 1);
        },
        children: t("Verbrauchsdaten für dieses Ziel löschen")
      })
    }, "clear-eff"), stats && stats.count > 0 && SP_JSX.jsx(DFL.PanelSectionRow, {
      children: SP_JSX.jsxs("div", {
        style: {
          fontSize: 13
        },
        children: [t("Seit Regelstart"), " \xB7 \xD8 ", (stats.sum / stats.count).toFixed(1), " FPS", SP_JSX.jsx("br", {}), t("Ziel erreicht"), " ", Math.round(100 * stats.met / stats.count), " % \xB7 BOOST ", Math.round(100 * stats.boost / stats.count), " %"]
      })
    }, "stats"), id > 0 && SP_JSX.jsx(DFL.PanelSectionRow, {
      children: SP_JSX.jsx(DFL.ButtonItem, {
        layout: "below",
        disabled: !trace.length || saving,
        onClick: async () => {
          var _visible6;
          if (saving || !trace.length || !rendered || rendered !== id || game().id !== id) return;
          const snapshot = trace;
          saving = true;
          logStatus = "";
          refresh(n => n + 1);
          let file = "";
          try {
            file = await saveTrace(id, trace.slice());
          } catch {}
          saving = false;
          if (snapshot === trace) logStatus = file ? "~/Downloads/" + file : t("Export fehlgeschlagen");
          (_visible6 = visible) === null || _visible6 === void 0 || _visible6();
        },
        children: t("Diagnose als CSV speichern")
      })
    }, "trace"), logStatus && SP_JSX.jsx(DFL.PanelSectionRow, {
      children: SP_JSX.jsx("div", {
        style: {
          fontSize: 12,
          overflowWrap: "anywhere"
        },
        children: logStatus
      })
    }, "logfile"), SP_JSX.jsx(DFL.PanelSectionRow, {
      children: SP_JSX.jsx(DFL.ToggleField, {
        ...boostOption
      })
    }, "advanced-0"), SP_JSX.jsx(DFL.PanelSectionRow, {
      children: SP_JSX.jsxs("div", {
        style: {
          fontSize: 13
        },
        children: ["App ", id || "–", " \xB7 ", auto ? ((_auto$last = auto.last) !== null && _auto$last !== void 0 && _auto$last.source.startsWith("gs-") ? "Gamescope · " : "") + message(auto.status()) : message(meterHint) || t("HOST · Taktprofile")]
      })
    }, "advanced-1"), SP_JSX.jsx(DFL.PanelSectionRow, {
      children: SP_JSX.jsx(DFL.ButtonItem, {
        layout: "below",
        disabled: !rendered || sessionPaused || suspended || !auto && !canStart,
        onClick: () => start(false),
        children: auto ? t("Stoppen · Startprofil laden") : t("Nur beobachten")
      })
    }, "advanced-2"), !auto && SP_JSX.jsx(DFL.PanelSectionRow, {
      children: SP_JSX.jsx(DFL.ButtonItem, {
        layout: "below",
        disabled: !rendered || sessionPaused || suspended || !canStart,
        onClick: () => start(true),
        children: t("Automatisch regeln")
      })
    }, "advanced-3"), SP_JSX.jsx(DFL.PanelSectionRow, {
      children: SP_JSX.jsx("div", {
        style: {
          fontSize: 12,
          opacity: .8
        },
        children: t("Festes Profil · CPU / GPU in MHz")
      })
    }, "advanced-4"), ...profiles.map(p => SP_JSX.jsx(DFL.PanelSectionRow, {
      children: SP_JSX.jsxs(DFL.ButtonItem, {
        layout: "below",
        disabled: !rendered || paused,
        onClick: () => select(rendered, null, false, p),
        children: [!auto && !wanted && state.eco && profiles[shown] === p ? "✓ " : "", p.name, " \xB7 ", p.cpu, " / ", p.gpu]
      })
    }, p.name)), eco && SP_JSX.jsx(DFL.PanelSectionRow, {
      children: SP_JSX.jsx(DFL.ButtonItem, {
        layout: "below",
        onClick: () => select(rendered, null),
        children: selected ? t("Zurück zu ") + selected + " W" : t("HOST-Limits aufheben")
      })
    }, "advanced-5"), SP_JSX.jsx(DFL.PanelSectionRow, {
      children: SP_JSX.jsx("div", {
        style: {
          fontSize: 13,
          opacity: .85,
          marginTop: 6
        },
        children: paused ? t("Für HOST zuerst BOOST-Sperre ausschalten.") : t("Eigene Obergrenzen · erst beim Übernehmen aktiv")
      })
    }, "advanced-6"), ...["cpu", "gpu"].map(kind => {
      const steps = kind === "cpu" ? cpus : gpus;
      return SP_JSX.jsx(DFL.PanelSectionRow, {
        children: SP_JSX.jsx(DFL.SliderField, {
          label: kind.toUpperCase() + " · " + draft[kind] + " MHz",
          value: steps.indexOf(draft[kind]),
          min: 0,
          max: steps.length - 1,
          step: 1,
          notchCount: steps.length,
          notchTicksVisible: true,
          showValue: false,
          disabled: !rendered || paused,
          onChange: v => {
            if (rendered && rendered === id && Number.isInteger(v) && steps[v] !== undefined) {
              draft = {
                ...draft,
                [kind]: steps[v]
              };
              refresh(n => n + 1);
            }
          }
        })
      }, kind);
    }), SP_JSX.jsx(DFL.PanelSectionRow, {
      children: SP_JSX.jsx(DFL.ButtonItem, {
        layout: "below",
        disabled: !rendered || paused,
        onClick: () => select(rendered, null, false, draft),
        children: t("Taktgrenzen übernehmen")
      })
    }, "advanced-7"), SP_JSX.jsx(DFL.PanelSectionRow, {
      children: SP_JSX.jsx("div", {
        style: {
          fontSize: 13,
          color: "#74e7d2",
          marginTop: 12
        },
        children: t("BOOST · GPU-Budget")
      })
    }, "advanced-8"), ...levels.map((w, i) => SP_JSX.jsx(DFL.PanelSectionRow, {
      children: SP_JSX.jsxs(DFL.ButtonItem, {
        layout: "below",
        disabled: !rendered || state.ready === false || paused,
        onClick: () => select(rendered, w),
        children: [confirmed === w && state.owner === "boost" ? "✓  " : "", w, " W \xB7 ", [t("Sparsam"), t("Leise"), t("Ausgewogen"), t("Leistung"), "Maximum · BOOST"][i]]
      })
    }, w)), SP_JSX.jsx(DFL.PanelSectionRow, {
      children: SP_JSX.jsx(DFL.ButtonItem, {
        layout: "below",
        disabled: !rendered || !selected && !paused && !eco && !state.error && !wanted,
        onClick: () => select(rendered, 0),
        children: t("Profil entfernen")
      })
    }, "advanced-9"), SP_JSX.jsx(DFL.PanelSectionRow, {
      children: SP_JSX.jsx(DFL.ToggleField, {
        label: t("BOOST sperren"),
        checked: !eco && paused,
        disabled: !rendered || !!eco || !paused && state.boost == null,
        onChange: v => select(rendered, null, v),
        description: t("Nur für dieses Spiel. HOST übernimmt auch die GPU. Das Wattlimit kann entfallen und der Verbrauch steigen.")
      })
    }, "advanced-10"), SP_JSX.jsx(DFL.PanelSectionRow, {
      children: SP_JSX.jsx("div", {
        style: {
          fontSize: 12,
          opacity: .75
        },
        children: t("Das Budget ist der Sollwert für die GPU. Der Gesamtverbrauch der PS5 kann höher sein.")
      })
    }, "advanced-11"), SP_JSX.jsx(DFL.PanelSectionRow, {
      children: SP_JSX.jsx(DFL.ButtonItem, {
        layout: "below",
        onClick: () => {
          cycleLanguage();
          refresh(n => n + 1);
        },
        children: languageLabel()
      })
    }, "advanced-12")]]
  });
}
export default definePlugin(() => {
  sessionPaused = false;
  expanded = false;
  auto = null;
  stopped = false;
  draftApp = 0;
  resumeBase = -1;
  previous = -1;
  void tick();
  let half = false;
  const quick = setInterval(() => {
    if (visible) void pollRails();
    half = !half;
    if (visible || half) return fastTick();
  }, 250);
  const timer = setInterval(() => {
    var _auto9;
    if (!visible && (_auto9 = auto) !== null && _auto9 !== void 0 && _auto9.live && game().id === id) void pollRails();
    return tick();
  }, 3000);
  return {
    name: "OberonWatt",
    titleView: SP_JSX.jsx(SP_JSX.Fragment, {
      children: "OberonWatt"
    }),
    content: SP_JSX.jsx(Panel, {}),
    icon: SP_JSX.jsx("svg", {
      viewBox: "0 0 24 24",
      width: "1em",
      height: "1em",
      fill: "currentColor",
      children: SP_JSX.jsx("path", {
        d: "M14 1 4 14h7l-1 9 10-13h-7z"
      })
    }),
    onDismount() {
      stopped = true;
      resetRails();
      clearInterval(quick);
      clearInterval(timer);
      preview = undefined;
      void reconcileMeter(null, 0);
      void sync(0, false, false, false, false, 2560, 1625).catch(() => {});
    }
  };
});


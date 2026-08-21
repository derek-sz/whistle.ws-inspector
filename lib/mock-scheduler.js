'use strict';

class BoundedScheduler {
  constructor({ now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout } = {}) { this.now = now; this.setTimer = setTimer; this.clearTimer = clearTimer; this.jobs = new Map(); this.paused = false; }
  add(job, callback, metrics) {
    const state = { job, callback, metrics, sequence: 0, nextAt: this.now() + job.intervalMs, timer: null, running: false };
    this.jobs.set(job.id, state); this.arm(state); return state;
  }
  arm(state) {
    if (this.paused || !this.jobs.has(state.job.id)) return;
    state.timer = this.setTimer(() => this.run(state), Math.max(0, state.nextAt - this.now()));
  }
  async run(state) {
    if (this.paused || !this.jobs.has(state.job.id)) return;
    const now = this.now(); const interval = state.job.intervalMs;
    const due = Math.max(1, Math.floor((now - state.nextAt) / interval) + 1);
    const execute = Math.min(due, state.job.maxCatchUpTicks || 1); const skipped = due - execute;
    state.metrics.schedulerTicks += execute; state.metrics.skippedTicks += skipped; state.metrics.schedulerLagMaxMs = Math.max(state.metrics.schedulerLagMaxMs, Math.max(0, now - state.nextAt));
    state.nextAt += due * interval;
    if (state.running) { state.metrics.overlappingTicks += execute; this.arm(state); return; }
    state.running = true;
    try {
      for (let index = 0; index < execute; index += 1) { state.sequence += 1; await state.callback({ sequence: state.sequence, scheduledAt: state.nextAt - (execute - index) * interval, now }); }
    } catch { state.metrics.errors += 1; }
    finally { state.running = false; this.arm(state); }
  }
  pause() { this.paused = true; for (const state of this.jobs.values()) this.clearTimer(state.timer); }
  resume() { if (!this.paused) return; this.paused = false; const now = this.now(); for (const state of this.jobs.values()) { state.nextAt = now + state.job.intervalMs; this.arm(state); } }
  stop() { for (const state of this.jobs.values()) this.clearTimer(state.timer); this.jobs.clear(); }
}

module.exports = { BoundedScheduler };

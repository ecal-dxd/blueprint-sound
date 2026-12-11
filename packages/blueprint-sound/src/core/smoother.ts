/** One-pole smoothing evaluated on read, so it is exact whatever the read rate. */
export class Smoother {
  private y = Number.NaN;
  private target = Number.NaN;
  private t = 0;

  constructor(public tau: number) {}

  /** Set a new target at time `now` (seconds). The first target is taken as is. */
  set(target: number, now: number): void {
    if (Number.isNaN(this.y)) {
      this.y = target;
      this.t = now;
    } else {
      this.read(now);
    }
    this.target = target;
  }

  read(now: number): number {
    if (Number.isNaN(this.y)) return Number.NaN;
    const dt = now - this.t;
    if (dt > 0) {
      this.y = this.tau > 0 ? this.y + (this.target - this.y) * (1 - Math.exp(-dt / this.tau)) : this.target;
      this.t = now;
    }
    return this.y;
  }

  get ready(): boolean {
    return !Number.isNaN(this.y);
  }
}

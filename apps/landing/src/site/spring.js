// Unit-mass springs, stepped with semi-implicit Euler in small substeps so that
// stiff settings stay stable whatever the frame rate.

// Substep length: 1/240 s keeps k up to ~200 stable.
const SUB = 1 / 240;

export class Spring {
  constructor(x = 0, { k = 30, c = 11, eps = 1e-4 } = {}) {
    this.x = x;
    this.v = 0;
    this.t = x;
    this.k = k;
    this.c = c;
    this.eps = eps;
  }
  // Advance by dt seconds; returns true while the spring is still moving.
  step(dt) {
    dt = Math.min(Math.max(dt, 0), 0.25);
    while (dt > 0) {
      const h = Math.min(SUB, dt);
      dt -= h;
      this.v += (this.k * (this.t - this.x) - this.c * this.v) * h;
      this.x += this.v * h;
    }
    if (Math.abs(this.t - this.x) < this.eps && Math.abs(this.v) < this.eps * 10) {
      this.x = this.t;
      this.v = 0;
      return false;
    }
    return true;
  }
  snap() {
    this.x = this.t;
    this.v = 0;
  }
}

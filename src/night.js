// The night holds its breath: the moon stays where it is, so its light could be traced beforehand. Only the mist comes and goes.
import { U } from './glsl.js';
import { clamp } from './world.js';
export class Night {
  constructor() {
    this.k0 = U.uMoonK.value;
    this.f = [Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28];
    this.t = 0;
    this.mist = null;
    this.update(0);
  }
  update(dt) {
    this.t += dt;
    const [f0, f1, f2] = this.f,
      t = this.t;
    U.uMist.value =
      this.mist ??
      clamp(
        0.36 +
          0.3 * Math.sin((t / 1020) * 6.28 + f0) +
          0.2 * Math.sin((t / 430) * 6.28 + f1) +
          0.07 * Math.sin((t / 170) * 6.28 + f2),
        0,
        1,
      );
  }
}

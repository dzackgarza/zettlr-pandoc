/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Specs of the zoom of a picture with the wheel
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A turn of the wheel changes the size as in Eye of GNOME.
 *
 * END HEADER
 */

import { equal, ok } from "node:assert/strict";
import { zoomByWheel } from "source/common/util/wheel-zoom";

/** A turn of the wheel; upwards is positive. */
const turn = (clicks: number) => ({ wheelDeltaY: clicks * 120 }) as unknown as WheelEvent;

describe("The zoom of a picture with the wheel", function () {
  it("enlarges by 5 % for a click upwards and takes it back for one downwards", function () {
    equal(zoomByWheel(40, turn(1)), 42);
    ok(Math.abs(zoomByWheel(zoomByWheel(40, turn(1)), turn(-1)) - 40) < 1e-9);
  });

  it("gives the small turns of a touchpad the same size as the click that they make", function () {
    let size = 100;
    for (let part = 0; part < 10; part += 1) {
      size = zoomByWheel(size, turn(0.1));
    }
    ok(Math.abs(size - 105) < 1e-9);
  });

  it("stops at the limits, and never goes back to one from a size past it", function () {
    equal(zoomByWheel(1990, turn(1)), 2000);
    equal(zoomByWheel(2.01, turn(-1)), 2);
    equal(zoomByWheel(5000, turn(1)), 5000);
    ok(zoomByWheel(5000, turn(-1)) < 5000);
    equal(zoomByWheel(1, turn(-1)), 1);
  });
});

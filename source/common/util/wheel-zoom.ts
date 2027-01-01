/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        zoomByWheel
 * CVM-Role:        Utility function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The size of a picture after a turn of the wheel, as Eye of
 *                  GNOME computes it: each click upwards multiplies the size
 *                  by one factor and each click downwards divides it by the
 *                  same one, between a smallest and a largest size. So as many
 *                  clicks back give the size from before.
 *
 * END HEADER
 */

/** The factor of one click (`zoom-multiplier` of Eye of GNOME). */
const CLICK_FACTOR = 1.05;
/** The `wheelDeltaY` of one click. A touchpad sends parts of it. */
const CLICK = 120;
/** The sizes that the wheel reaches, in percent (Eye of GNOME: 2 % to 20 times). */
const SMALLEST = 2;
const LARGEST = 2000;

/** A wheel event has this in Chromium, in the same unit on each system. */
type LegacyWheel = { wheelDeltaY: number };

/**
 * @param   {number}      size   The size that the picture shows now, in percent
 * @param   {WheelEvent}  event  The turn of the wheel
 *
 * @return  {number}             The new size, in percent
 */
export function zoomByWheel(size: number, event: WheelEvent): number {
  const clicks = (event as WheelEvent & LegacyWheel).wheelDeltaY / CLICK;
  const wanted = size * CLICK_FACTOR ** clicks;
  // A size from elsewhere can be past a limit. The wheel moves it only back.
  return clicks > 0
    ? Math.max(size, Math.min(wanted, LARGEST))
    : Math.min(size, Math.max(wanted, SMALLEST));
}

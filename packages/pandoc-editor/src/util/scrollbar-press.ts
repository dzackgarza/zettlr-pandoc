/** Whether the press is on one of the scrollbars of its target. */
export function isOnScrollbar(event: MouseEvent): boolean {
  const { target } = event;
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  // The offsets of the event start at the padding edge of the target, and
  // the scrollbars stand between that edge and the border. The scrollbars
  // of the window belong to its root element, which has no such offsets.
  const { clientLeft, clientTop, clientHeight, clientWidth, offsetHeight, offsetWidth } = target;
  if (getComputedStyle(target).display === "inline" || target === document.documentElement) {
    return false;
  }
  const hasVertical = offsetWidth - clientWidth > 2 * clientLeft;
  const hasHorizontal = offsetHeight - clientHeight > 2 * clientTop;
  return (
    (hasVertical && event.offsetX >= clientWidth) ||
    (hasHorizontal && event.offsetY >= clientHeight)
  );
}

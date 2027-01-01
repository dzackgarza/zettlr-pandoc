/** Resolves after the idle period in which the editor draws its formulas. */
export async function idlePeriod(): Promise<void> {
  await new Promise<void>((resolve) => {
    requestIdleCallback(() => resolve());
  });
}

/**
 * Resolves when the editor has drawn the formulas of its page: a worker
 * typesets them, and the editor draws them in an idle period after that.
 */
export async function formulasDrawn(root: ParentNode): Promise<void> {
  do {
    await idlePeriod();
  } while (root.querySelector(".preview-math-source") !== null);
}

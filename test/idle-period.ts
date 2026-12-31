/** Resolves after the idle period in which the editor draws its formulas. */
export async function idlePeriod(): Promise<void> {
  await new Promise<void>((resolve) => {
    requestIdleCallback(() => resolve());
  });
}

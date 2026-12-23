function withClockStep<T>(step: number, run: () => T): T {
  const realNow = Date.now;
  let now = realNow.call(Date);
  Date.now = () => {
    now += step;
    return now;
  };
  try {
    return run();
  } finally {
    Date.now = realNow;
  }
}

export function withParserTimePassed<T>(run: () => T): T {
  return withClockStep(1000, run);
}

export function withParserTimeStopped<T>(run: () => T): T {
  return withClockStep(0, run);
}

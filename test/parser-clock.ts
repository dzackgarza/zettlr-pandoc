/** Runs with a clock on which the time of the parser is over at each look. */
export function withParserTimePassed<T>(run: () => T): T {
  const realNow = Date.now;
  let now = realNow.call(Date);
  Date.now = () => {
    now += 1000;
    return now;
  };
  try {
    return run();
  } finally {
    Date.now = realNow;
  }
}

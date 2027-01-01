# External process

Runs the external tools of the main process and of the workspace service. Each run has the same time limit
rules, the same stop of its processes and the same causes of a failure. The
package imports nothing from the application and runs in Node only.

```ts
import { requireSuccess, runProcess } from "@dzack/external-process/run-process";
import { describeProbe, probeTool } from "@dzack/external-process/probe-tool";
import { startApplication } from "@dzack/external-process/start-application";
```

| Module        | Content                                                                                                                                               |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `run-process` | `runProcess`: one run of a program and its outcome. `describeOutcome`, `requireExit` and `requireSuccess` turn an outcome into a cause or a value. `startProcess`: a program that runs until it is stopped. |
| `probe-tool`  | `probeTool`: whether a tool answers `<tool> --version` on a PATH. `describeProbe` names why a tool was not found.                                    |
| `start-application` | `startApplication`: a program that the author goes on to use, such as a viewer. |

## A run

`runProcess` takes the program, its arguments, its environment, a working
folder, the text on standard input, a time limit (milliseconds, or `"none"`),
`waitForGroup` and an optional `AbortSignal`. It does not start a shell: a
caller that runs shell text starts `sh -c` and gives each value as an
argument.

- The text on standard input can be a promise: the program then starts before
  its text is there, and the time limit counts from the text. `onStderr` gets
  the standard error so far, while the program runs.
- The program leads a process group of its own. A time limit that passes
  sends SIGTERM to the group and SIGKILL `KILL_GRACE_MS` later. A program
  that a signal ends leaves no process of its group. The exit of the process
  that called `runProcess` stops each run that has not ended.
- An abort of `signal` stops the group in the same way. The promise rejects
  with the reason of the signal after the group has ended. A signal that is
  already aborted starts no program.
- `osPriority` (a value of `os.constants.priority`) is the share of the
  processors for the program and what it starts. Without it the program has the
  share of the caller. On Linux the session that the program leads gets the
  same value, because the kernel compares nice values within a session only
  (sched(7), autogroup).
- `waitForGroup: true`: the run ends when no process of its group is left,
  also a process that the program started and that closed its output (the
  TeX of a Pandoc filter). `false`: the run ends when the program and its
  output streams end, and a process that the program left running goes on.
- The answer is one of `exit` (with the exit code), `signal`, `timeout` and
  `not-started`. A program that does not start names its cause: `absent`,
  `not-executable`, `no-working-directory`, or `failed` with the errno. The
  promise rejects only for an abort and for a fault of the function.

## A server

`startProcess` starts a program that keeps running, such as a language
server, in a process group of its own and with the `osPriority` of the
request. The caller has its standard input and
output. `outcome` resolves with the exit code or the signal and the end of the
standard error. `stop` sends SIGTERM to the group and SIGKILL `KILL_GRACE_MS`
later. The exit of the calling process sends SIGTERM, so that the server can
stop the processes that it started outside of the group. A program that does
not start names its cause as a run does.

## An application

`startApplication` starts a program that can run longer than the caller and
returns the `ChildProcess` of Node. On Linux it gives the program the null
device in place of each open file of the caller, as `LaunchProcess` of
Chromium does by closing them. The main process of Electron has sockets
without a close-on-exec mark, and `spawn` would pass them on.

## A probe

`probeTool(tool, env)` runs `<tool> --version` with a limit of
`PROBE_TIME_LIMIT_MS`. A probe that found its tool is kept for the PATH and
the tool, so each caller gets the same answer and the tool starts one time;
concurrent callers share the run. A tool that was not found is probed again
at the next request. The exit code of `--version` does not count: a tool that
ends answered.

## Proof

`test/start-application.spec.ts`: a program gets no open file of the caller.
`test/run-process.spec.ts`: the time limit stops the processes that the
program started, an abort stops them too, a run that waits for its group ends
after the last of them, the input and outputs of a run, a signal, the three causes of a failed start,
the share of the processors, and the probe cache.

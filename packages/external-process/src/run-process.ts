import { type ChildProcess, spawn } from 'child_process';
import { stat } from 'fs/promises';
import { readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

export const KILL_GRACE_MS = 2_000;

export type TimeLimit = number | 'none';

export interface ProcessRequest {
  command: string;
  args: readonly string[];
  env: NodeJS.ProcessEnv;
  cwd?: string;
  input?: string;
  timeLimitMs: TimeLimit;
  waitForGroup: boolean;
  /**
   * Stops the process and every process of its group. The run then rejects
   * with the reason of the signal, after the group has ended.
   */
  signal?: AbortSignal;
}

export type NotStarted =
  { reason: 'absent' } | { reason: 'not-executable' } | { reason: 'no-working-directory'; cwd: string; message: string } | { reason: 'failed'; code: string; message: string };

export type ProcessOutcome =
  | { ended: 'exit'; code: number; stdout: string; stderr: string }
  | { ended: 'signal'; signal: NodeJS.Signals; stdout: string; stderr: string }
  | { ended: 'timeout'; timeLimitMs: number; stdout: string; stderr: string }
  | ({ ended: 'not-started' } & NotStarted);
const activeRuns = new Set<ChildProcess>();

function signalGroup(run: ChildProcess, signal: NodeJS.Signals): void {
  if (run.pid === undefined) {
    return;
  }
  try {
    process.kill(-run.pid, signal);
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ESRCH')) {
      throw error;
    }
  }
}

function groupHasLiveMembers(pid: number): boolean {
  try {
    process.kill(-pid, 0);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false;
    throw error;
  }
  if (process.platform !== 'linux') {
    const listed = spawnSync('/bin/ps', ['-axo', 'pgid=,stat='], { encoding: 'utf8' });
    if (listed.status !== 0) throw listed.error ?? new Error('Cannot inspect process groups');
    return listed.stdout.split('\n').some((line) => {
      const [group, state] = line.trim().split(/\s+/);
      return Number(group) === pid && !/^[ZX]/.test(state ?? '');
    });
  }
  for (const entry of readdirSync('/proc')) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      const stat = readFileSync('/proc/' + entry + '/stat', 'utf8');
      const [state, , group] = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      if (Number(group) === pid && state !== 'Z' && state !== 'X') return true;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'ESRCH' && code !== 'EACCES') throw error;
    }
  }
  return false;
}
process.on('exit', () => {
  for (const run of activeRuns) {
    signalGroup(run, 'SIGKILL');
  }
});

function notStarted(error: NodeJS.ErrnoException): NotStarted {
  if (error.code === 'ENOENT') {
    return { reason: 'absent' };
  }
  if (error.code === 'EACCES') {
    return { reason: 'not-executable' };
  }
  if (error.code === undefined) {
    throw new Error(`A child process failed to start with an error that has no errno code: ${error.message}`);
  }
  return { reason: 'failed', code: error.code, message: error.message };
}

export async function runProcess(request: ProcessRequest): Promise<ProcessOutcome> {
  if (request.cwd !== undefined) {
    const folder = await stat(request.cwd).catch((error: NodeJS.ErrnoException) => error);
    if (folder instanceof Error || !folder.isDirectory()) {
      return {
        ended: 'not-started',
        reason: 'no-working-directory',
        cwd: request.cwd,
        message: folder instanceof Error ? folder.message : `${request.cwd} is not a folder`,
      };
    }
  }

  request.signal?.throwIfAborted();
  return await new Promise<ProcessOutcome>((resolve, reject) => {
    const child = spawn(request.command, [...request.args], {
      env: request.env,
      cwd: request.cwd,
      shell: false,
      detached: true,
      stdio: [request.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    });
    activeRuns.add(child);

    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let aborted = false;
    let graceTimer: NodeJS.Timeout | undefined;
    let groupTimer: NodeJS.Timeout | undefined;
    let closed: { code: number | null; signal: NodeJS.Signals | null } | undefined;
    let forceKill = false;
    let settled = false;
    const stopGroup = (): void => {
      signalGroup(child, 'SIGTERM');
      graceTimer = setTimeout(() => {
        forceKill = true;
        signalGroup(child, 'SIGKILL');
      }, KILL_GRACE_MS);
    };
    const limitTimer =
      request.timeLimitMs === 'none'
        ? undefined
        : setTimeout(() => {
            timedOut = true;
            stopGroup();
          }, request.timeLimitMs);
    const onAbort = (): void => {
      if (timedOut) return;
      aborted = true;
      clearTimeout(limitTimer);
      stopGroup();
    };
    request.signal?.addEventListener('abort', onAbort, { once: true });
    const settle = (outcome: ProcessOutcome): void => {
      settled = true;
      activeRuns.delete(child);
      clearTimeout(limitTimer);
      clearTimeout(graceTimer);
      clearTimeout(groupTimer);
      request.signal?.removeEventListener('abort', onAbort);
      if (aborted) {
        reject(request.signal?.reason);
      } else {
        resolve(outcome);
      }
    };
    const finishWhenGroupStops = (): void => {
      if (settled || closed === undefined || child.pid === undefined) return;
      const { code, signal } = closed;
      if ((request.waitForGroup || timedOut || aborted || signal !== null) && groupHasLiveMembers(child.pid)) {
        if (forceKill) signalGroup(child, 'SIGKILL');
        groupTimer = setTimeout(finishWhenGroupStops, 25);
        return;
      }
      if (timedOut && request.timeLimitMs !== 'none') {
        settle({ ended: 'timeout', timeLimitMs: request.timeLimitMs, stdout, stderr });
      } else if (signal !== null) {
        settle({ ended: 'signal', signal, stdout, stderr });
      } else if (code !== null) {
        settle({ ended: 'exit', code, stdout, stderr });
      } else {
        throw new Error('Child process closed without an exit code or signal: ' + request.command);
      }
    };

    child.stdout?.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr?.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.once('error', (error: NodeJS.ErrnoException) => {
      if (child.pid !== undefined) {
        throw new Error(`${request.command} gave an error after its start: ${error.message}`);
      }
      settle({ ended: 'not-started', ...notStarted(error) });
    });
    child.once('exit', (_code, signal) => {
      if (signal !== null && !timedOut && !aborted) {
        clearTimeout(limitTimer);
        forceKill = true;
        signalGroup(child, 'SIGKILL');
      }
    });
    child.once('close', (code, signal) => {
      if (child.pid === undefined) return;
      closed = { code, signal };
      finishWhenGroupStops();
    });
    if (child.stdin !== null && request.input !== undefined) {
      child.stdin.on('error', (error: NodeJS.ErrnoException) => {
        if (error.code !== 'EPIPE') {
          throw error;
        }
      });
      child.stdin.end(request.input);
    }
  });
}

export function describeOutcome(command: string, outcome: ProcessOutcome): string {
  switch (outcome.ended) {
    case 'exit': {
      const text = outcome.stderr.trim();
      return `${command} ended with exit code ${outcome.code}${text === '' ? '' : `: ${text}`}`;
    }
    case 'signal':
      return `${command} was stopped by the signal ${outcome.signal}`;
    case 'timeout':
      return `${command} did not end within ${formatDuration(outcome.timeLimitMs)}`;
    case 'not-started':
      return describeNotStarted(command, outcome);
  }
}

export function describeNotStarted(command: string, cause: NotStarted): string {
  switch (cause.reason) {
    case 'absent':
      return `${command} is not on the PATH`;
    case 'not-executable':
      return `${command} is on the PATH but not executable`;
    case 'no-working-directory':
      return `${command} did not start: its working folder ${cause.cwd} cannot be used (${cause.message})`;
    case 'failed':
      return `${command} did not start (${cause.code}: ${cause.message})`;
  }
}

export function formatDuration(milliseconds: number): string {
  return milliseconds % 1000 === 0 ? `${milliseconds / 1000} s` : `${milliseconds} ms`;
}

export type ProcessExit = Extract<ProcessOutcome, { ended: 'exit' }>;

export function requireExit(command: string, outcome: ProcessOutcome): ProcessExit {
  if (outcome.ended === 'exit') {
    return outcome;
  }
  throw new Error(describeOutcome(command, outcome));
}

export function requireSuccess(command: string, outcome: ProcessOutcome): string {
  if (outcome.ended === 'exit' && outcome.code === 0) {
    return outcome.stdout;
  }
  throw new Error(describeOutcome(command, outcome));
}

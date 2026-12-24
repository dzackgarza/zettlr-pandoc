/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        handleInvokeChannel, handleFixedChannel, handleBareChannel,
 *                  handleBareChannelOnce, onSendChannel, onceSendChannel,
 *                  onSendSyncChannel, onSendSyncBareChannel
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The main-process side of window.ipc.invoke. Each function
 *                  registers the handler of one invoke channel with the
 *                  types of the channel tables of
 *                  source/types/renderer/ipc-bridge.ts, the tables that type
 *                  the call of a window. A handler map of a command channel
 *                  has one handler for each command of the contract, and
 *                  each handler returns the response that the contract
 *                  declares for its command. The functions for
 *                  window.ipc.send and window.ipc.sendSync register a
 *                  listener with the types of the send tables of the same
 *                  file.
 *
 * END HEADER
 */

import type {
  IpcBareChannelContracts,
  IpcFixedChannelContracts,
  IpcInvokeContracts,
  IpcRequestOf,
  IpcResponseOf,
  IpcSendContracts,
  IpcSendSyncBareContracts,
  IpcSendSyncContracts,
} from "@dts/renderer/ipc-bridge";
import { type IpcMainEvent, type IpcMainInvokeEvent, ipcMain } from "electron";

/**
 * What a handler may return for the response R. A function without a return
 * statement has the type `void` in TypeScript and gives `undefined` at run
 * time, so it answers a response that holds `undefined`.
 */
export type Answer<R> = undefined extends R ? R | void : R;

/** A channel whose message carries a command. */
export type InvokeChannel = keyof IpcInvokeContracts;

/** A command of a command channel. */
export type InvokeCommand<C extends InvokeChannel> = keyof IpcInvokeContracts[C] & string;

/** The message of one command: the command and the fields of its request. */
export type InvokeMessage<C extends InvokeChannel, K extends InvokeCommand<C>> = {
  command: K;
} & IpcRequestOf<IpcInvokeContracts[C][K]>;

/** The response that the contract declares for one command. */
export type InvokeResponse<C extends InvokeChannel, K extends InvokeCommand<C>> = IpcResponseOf<
  IpcInvokeContracts[C][K]
>;

/**
 * The handlers of a command channel: one for each command of its contract.
 * A map without a command of the contract, with a command that the contract
 * does not name, or with a handler whose answer is not the response of its
 * command does not compile.
 */
export type InvokeHandlers<C extends InvokeChannel> = {
  [K in InvokeCommand<C>]: (
    event: IpcMainInvokeEvent,
    message: InvokeMessage<C, K>,
  ) => Answer<InvokeResponse<C, K>> | Promise<Answer<InvokeResponse<C, K>>>;
};

/**
 * Gives a message to the handler of its command. The handler map is a mapped
 * type over the commands, so the handler of the command K takes the message
 * of K and gives the response of K without a cast (TypeScript #47109).
 */
function answer<C extends InvokeChannel, K extends InvokeCommand<C>>(
  channel: C,
  handlers: InvokeHandlers<C>,
  event: IpcMainInvokeEvent,
  message: InvokeMessage<C, K>,
): Answer<InvokeResponse<C, K>> | Promise<Answer<InvokeResponse<C, K>>> {
  if (typeof message !== "object" || message === null) {
    throw new Error(`The channel ${channel} received a message without a command.`);
  }
  const command: K = message.command;
  if (!Object.hasOwn(handlers, command)) {
    throw new Error(`The channel ${channel} has no command ${String(command)}.`);
  }
  return handlers[command](event, message);
}

/**
 * Registers the handlers of a command channel. A message whose command has
 * no handler is an error that names the channel and the command.
 */
export function handleInvokeChannel<C extends InvokeChannel>(
  channel: C,
  handlers: InvokeHandlers<C>,
): void {
  // Electron types the message of a window as `any`. The call of the window
  // is typed by the same table (IpcInvoke), so the message is one of the
  // channel; `answer` examines its command before a handler gets it.
  ipcMain.handle(channel, (event, message: InvokeMessage<C, InvokeCommand<C>>) =>
    answer(channel, handlers, event, message),
  );
}

/** A channel whose message has one shape and no command. */
export type FixedChannel = keyof IpcFixedChannelContracts;

/** The handler of a channel whose message has one shape. */
export type FixedChannelHandler<C extends FixedChannel> = (
  event: IpcMainInvokeEvent,
  message: IpcFixedChannelContracts[C]["request"],
) =>
  | Answer<IpcFixedChannelContracts[C]["response"]>
  | Promise<Answer<IpcFixedChannelContracts[C]["response"]>>;

/** Registers the handler of a channel whose message has one shape. */
export function handleFixedChannel<C extends FixedChannel>(
  channel: C,
  handler: FixedChannelHandler<C>,
): void {
  // Electron types the message as `any`; the call of the window is typed by
  // IpcFixedChannelContracts.
  ipcMain.handle(channel, (event, message: IpcFixedChannelContracts[C]["request"]) =>
    handler(event, message),
  );
}

/** A channel that a window invokes without a message. */
export type BareChannel = keyof IpcBareChannelContracts;

/** The handler of a channel without a message. */
export type BareChannelHandler<C extends BareChannel> = (
  event: IpcMainInvokeEvent,
) => Answer<IpcBareChannelContracts[C]> | Promise<Answer<IpcBareChannelContracts[C]>>;

/** Registers the handler of a channel without a message. */
export function handleBareChannel<C extends BareChannel>(
  channel: C,
  handler: BareChannelHandler<C>,
): void {
  ipcMain.handle(channel, (event) => handler(event));
}

/**
 * Registers the handler of a channel without a message for one invoke; the
 * handler goes away after it answered.
 */
export function handleBareChannelOnce<C extends BareChannel>(
  channel: C,
  handler: BareChannelHandler<C>,
): void {
  ipcMain.handleOnce(channel, (event) => handler(event));
}

/** A channel on which a window sends a message and waits for no answer. */
export type SendChannel = keyof IpcSendContracts;

/** The listener of a send channel: it gets the message that the table declares. */
export type SendChannelListener<C extends SendChannel> = (
  event: IpcMainEvent,
  ...message: IpcSendContracts[C]
) => void;

/** Registers the listener of a channel of window.ipc.send. */
export function onSendChannel<C extends SendChannel>(
  channel: C,
  listener: SendChannelListener<C>,
): void {
  // Electron types the arguments of a window as `any[]`; the call of the
  // window is typed by IpcSendContracts.
  ipcMain.on(channel, (event, ...message: IpcSendContracts[C]) => listener(event, ...message));
}

/**
 * Registers the listener of a channel of window.ipc.send for one message;
 * the listener goes away after it got the message. The returned function
 * removes a listener that got no message.
 */
export function onceSendChannel<C extends SendChannel>(
  channel: C,
  listener: SendChannelListener<C>,
): () => void {
  const receive = (event: IpcMainEvent, ...message: IpcSendContracts[C]): void =>
    listener(event, ...message);
  ipcMain.once(channel, receive);
  return () => {
    ipcMain.off(channel, receive);
  };
}

/** A channel on which a window sends a command and blocks until the answer. */
export type SendSyncChannel = keyof IpcSendSyncContracts;

/** A command of a sendSync channel. */
export type SendSyncCommand<C extends SendSyncChannel> = keyof IpcSendSyncContracts[C] & string;

/** The message of one command: the command and the fields of its request. */
export type SendSyncMessage<C extends SendSyncChannel, K extends SendSyncCommand<C>> = {
  command: K;
} & IpcRequestOf<IpcSendSyncContracts[C][K]>;

/** The response that the contract declares for one command. */
export type SendSyncResponse<
  C extends SendSyncChannel,
  K extends SendSyncCommand<C>,
> = IpcResponseOf<IpcSendSyncContracts[C][K]>;

/**
 * The handlers of a sendSync channel: one for each command of its contract.
 * A handler returns the response of its command; the window that sent the
 * command gets it as the return value of window.ipc.sendSync.
 */
export type SendSyncHandlers<C extends SendSyncChannel> = {
  [K in SendSyncCommand<C>]: (
    event: IpcMainEvent,
    message: SendSyncMessage<C, K>,
  ) => SendSyncResponse<C, K>;
};

function answerSync<C extends SendSyncChannel, K extends SendSyncCommand<C>>(
  channel: C,
  handlers: SendSyncHandlers<C>,
  event: IpcMainEvent,
  message: SendSyncMessage<C, K>,
): SendSyncResponse<C, K> {
  if (typeof message !== "object" || message === null) {
    throw new Error(`The channel ${channel} received a message without a command.`);
  }
  const command: K = message.command;
  if (!Object.hasOwn(handlers, command)) {
    throw new Error(`The channel ${channel} has no command ${String(command)}.`);
  }
  return handlers[command](event, message);
}

/**
 * Registers the handlers of a channel of window.ipc.sendSync. A message
 * whose command has no handler is an error that names the channel and the
 * command.
 */
export function onSendSyncChannel<C extends SendSyncChannel>(
  channel: C,
  handlers: SendSyncHandlers<C>,
): void {
  // Electron types the message of a window as `any`; the call of the window
  // is typed by IpcSendSyncContracts, and `answerSync` examines the command.
  ipcMain.on(channel, (event, message: SendSyncMessage<C, SendSyncCommand<C>>) => {
    event.returnValue = answerSync(channel, handlers, event, message);
  });
}

/** A channel of window.ipc.sendSync that takes no message. */
export type SendSyncBareChannel = keyof IpcSendSyncBareContracts;

/** Registers the handler of a channel of window.ipc.sendSync without a message. */
export function onSendSyncBareChannel<C extends SendSyncBareChannel>(
  channel: C,
  handler: (event: IpcMainEvent) => IpcSendSyncBareContracts[C],
): void {
  ipcMain.on(channel, (event) => {
    event.returnValue = handler(event);
  });
}

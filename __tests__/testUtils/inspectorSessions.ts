/**
 * Pulumi serializes dynamic providers through an inspector session with `Debugger.enable`
 * (@pulumi/pulumi runtime/closure/v8Hooks.js) and never closes it. Every `@pulumi/pulumi` copy opens its own — one
 * per test file, and one per case for files that reload through `withStack` — and every open session keeps a native
 * copy of the source of every script compiled after it. Left open, one AKS file grew native memory by ~1.3 GB per test
 * (45 GB over its 57 tests), so the sessions are tracked here and closed once the copy that opened them is done.
 *
 * The list lives on the `Session` class because the core module is shared by every test file in a worker, while this
 * module is loaded once per file. Kept free of `@pulumi/pulumi` imports: the jest setup file loads it for every file.
 */
import * as inspector from 'inspector';

const SessionClass = inspector.Session as typeof inspector.Session & { __open?: inspector.Session[] };
if (!SessionClass.__open) {
  const open: inspector.Session[] = (SessionClass.__open = []);
  const connect = SessionClass.prototype.connect;
  SessionClass.prototype.connect = function (this: inspector.Session) {
    connect.call(this);
    open.push(this);
  };
}

/** Disconnects every inspector session opened so far; the `@pulumi/pulumi` copies that own them must be done. */
export function closeInspectorSessions() {
  for (const session of SessionClass.__open!.splice(0)) session.disconnect();
}

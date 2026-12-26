import { closeInspectorSessions } from './inspectorSessions';

// A test file's `@pulumi/pulumi` copy is done once the file is; close its debugger session before the worker moves on.
afterAll(closeInspectorSessions);

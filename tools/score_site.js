'use strict';
// Backward-compatible entry point. The previous score was a string-presence
// heuristic; use the current reproducible static + integration quality gate.
require('./quality-gate');

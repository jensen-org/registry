//! bidi-js declares an ES default export, while Node loads its CommonJS build, whose module is the factory.

import type { Bidi } from "../node_modules/bidi-js/src/bidi.js";

declare function bidiFactory(): Bidi;
export = bidiFactory;

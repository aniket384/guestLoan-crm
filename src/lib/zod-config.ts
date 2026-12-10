import { z } from "zod";

/** Zod 4 probes `new Function("")` to JIT-compile parsers. Under our CSP (no 'unsafe-eval') the browser reports that probe
 *  as a violation even though zod falls back safely. Disable the JIT so the app runs with a strict CSP and zero violations. */
z.config({ jitless: true });

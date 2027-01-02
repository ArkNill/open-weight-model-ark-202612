/* Shared Zod v4 entrypoint with jitless mode enabled before any schema definition.
 * Strict CSP (`script-src 'self'`, no `unsafe-eval`) & zero browser probing:
 * prevents Zod v4 `allowsEval` from touching browser UA strings or calling `new Function("")`.
 */
import { z } from "zod";

z.config({ jitless: true });

export { z };

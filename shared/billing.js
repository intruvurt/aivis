/* Root-level re-export of the billing runtime module.
 * The canonical source lives at `src/billing.ts` (compiled to `dist/billing.js`).
 * This file exists so root-level barrels (`shared/index.ts`, `shared/types/index.ts`)
 * can resolve `./billing.js` / `../billing.js` during the declaration emit pass
 * (tsconfig.types.json compiles every .ts file under shared/, including root).
 */
export * from './src/billing.js';
export { BILLING_FEATURE_REQUIRED_PLAN, CITATION_PRESET_HOURS, DATASET_VERTICALS } from './src/billing.js';
export default {};
//# sourceMappingURL=billing.js.map
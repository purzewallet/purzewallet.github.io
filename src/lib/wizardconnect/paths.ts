// WizardConnect derivation paths and input-path helpers (pure, no dependencies).
//
// The three paths are fixed by the WizardConnect spec / Cashonize and must not change:
//   receive = m/44'/145'/0'/0, change = m/44'/145'/0'/1, defi (Cauldron) = m/44'/145'/0'/7

export const WIZARD_PATHS = {
  receive: "m/44'/145'/0'/0",
  change: "m/44'/145'/0'/1",
  defi: "m/44'/145'/0'/7",
} as const;

export type WizardPathName = keyof typeof WIZARD_PATHS;
export const WIZARD_PATH_NAMES = Object.keys(WIZARD_PATHS) as WizardPathName[];

/** Account-level parent of all three WizardConnect paths. */
export const WIZARD_ACCOUNT_PATH = "m/44'/145'/0'";

/** One entry of `inputPaths`: [inputIndex, pathName, childIndex]. */
export type WizardInputPath = [inputIndex: number, pathName: WizardPathName, childIndex: number];

const MAX_CHILD_INDEX = 0x7fffffff; // non-hardened range

export function isWizardPathName(value: unknown): value is WizardPathName {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(WIZARD_PATHS, value);
}

/** Human readable label, e.g. "Input 0: defi / 12". */
export function describeInputPath(entry: WizardInputPath): string {
  return `Input ${entry[0]}: ${entry[1]} / ${entry[2]}`;
}

/** Full path of an entry, e.g. m/44'/145'/0'/7/12. */
export function fullPathOf(pathName: WizardPathName, childIndex: number): string {
  return `${WIZARD_PATHS[pathName]}/${childIndex}`;
}

/**
 * Strict validation of the `inputPaths` array a dApp sends. Throws a descriptive Error;
 * returns a normalised copy. `inputCount` is the number of inputs of the transaction.
 */
export function validateInputPaths(raw: unknown, inputCount: number): WizardInputPath[] {
  if (!Array.isArray(raw)) throw new Error('inputPaths must be an array');
  const seen = new Set<number>();
  const result: WizardInputPath[] = [];
  for (const entry of raw) {
    if (!Array.isArray(entry) || entry.length !== 3) {
      throw new Error('Each inputPaths entry must be [inputIndex, pathName, childIndex]');
    }
    const [inputIndex, pathName, childIndex] = entry as [unknown, unknown, unknown];
    if (!Number.isInteger(inputIndex) || (inputIndex as number) < 0 || (inputIndex as number) >= inputCount) {
      throw new Error(`inputPaths refers to input ${String(inputIndex)}, but the transaction has ${inputCount} inputs`);
    }
    if (!isWizardPathName(pathName)) {
      throw new Error(`Unknown path name "${String(pathName)}" (expected receive, change or defi)`);
    }
    if (!Number.isInteger(childIndex) || (childIndex as number) < 0 || (childIndex as number) > MAX_CHILD_INDEX) {
      throw new Error(`Invalid child index ${String(childIndex)} for input ${String(inputIndex)}`);
    }
    if (seen.has(inputIndex as number)) throw new Error(`Input ${String(inputIndex)} appears twice in inputPaths`);
    seen.add(inputIndex as number);
    result.push([inputIndex as number, pathName, childIndex as number]);
  }
  return result;
}

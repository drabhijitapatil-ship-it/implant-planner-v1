import type { NewCaseSetup } from './useNewCaseSetup';
import type { NewCaseForm } from './useNewCaseForm';
import type { NewCaseSubmit } from './caseSubmit';
import type { NewCaseProgress } from './caseProgress';

/** Everything a New Case section can read, straight from the hooks. */
export type NewCase = NewCaseSetup & NewCaseForm & NewCaseSubmit & NewCaseProgress;

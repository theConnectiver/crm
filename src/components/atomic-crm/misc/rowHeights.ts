/**
 * Pixel height of one loaded row per list family. LoadingState reserves
 * `rows * height` with these same values, and a test per family measures the
 * real rows against them, so the skeleton and the list cannot drift apart.
 */
export const COMPANY_ROW_HEIGHT = 64.5;
export const TASK_ROW_HEIGHT = 64;
export const DEAL_CARD_HEIGHT = 84;
export const EMPTY_STATE_HEIGHT = 240;

/** Rows shown while the first page loads. */
export const COMPANY_LOADING_ROWS = 7;
export const TASK_LOADING_ROWS = 4;
export const DEAL_LOADING_ROWS = 4;

/**
 * AEGIS-SAR physics kernel public surface.
 * Pure TypeScript — runs identically in the browser, the Node server,
 * and the vitest suite.
 */

export * from './types';
export { mulberry32, createSmoothNoise } from './prng';
export { buildScene, dbToLin, linToDb, roadCenterY } from './scene';
export { evaluatePair, runDetectionEngine, summarizeRun, fastRegionalBg, computeMadZ } from './engine';
export { SCENARIOS, getScenario, scenarioList } from './scenarios';

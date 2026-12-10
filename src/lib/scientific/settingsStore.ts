import { TheoreticalDistributionId, clampHouseEdgePct } from './fairnessMath';
import { SampleWindowOption } from './historicalAnalyzer';
import { clampPriorAlpha } from './bayesianEngine';

export interface ScientificAnalysisSettings {
  distribution: TheoreticalDistributionId;
  houseEdgePct: number;
  windowOption: SampleWindowOption;
  priorAlpha: number;
  customThreshold: number;
}

const SETTINGS_KEY = 'aviator_scientific_settings_v1';

export function createDefaultScientificSettings(): ScientificAnalysisSettings {
  return {
    distribution: 'pareto-house-edge',
    houseEdgePct: 3.0,
    windowOption: 'all',
    priorAlpha: 50,
    customThreshold: 2.5,
  };
}

export function loadScientificSettings(): ScientificAnalysisSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return createDefaultScientificSettings();
    const p = JSON.parse(raw) as Partial<ScientificAnalysisSettings>;
    const def = createDefaultScientificSettings();
    const validDist: TheoreticalDistributionId[] = [
      'pareto-house-edge',
      'instant-bust-pareto',
      'shifted-exponential-ref',
    ];
    const validWin: SampleWindowOption[] = [50, 100, 500, 1000, 'all'];
    return {
      distribution: validDist.includes(p.distribution as TheoreticalDistributionId)
        ? (p.distribution as TheoreticalDistributionId)
        : def.distribution,
      houseEdgePct:
        typeof p.houseEdgePct === 'number'
          ? clampHouseEdgePct(p.houseEdgePct)
          : def.houseEdgePct,
      windowOption: validWin.includes(p.windowOption as SampleWindowOption)
        ? (p.windowOption as SampleWindowOption)
        : def.windowOption,
      priorAlpha:
        typeof p.priorAlpha === 'number'
          ? clampPriorAlpha(p.priorAlpha)
          : def.priorAlpha,
      customThreshold:
        typeof p.customThreshold === 'number' &&
        Number.isFinite(p.customThreshold) &&
        p.customThreshold >= 1.01 &&
        p.customThreshold <= 1000
          ? Number(p.customThreshold.toFixed(2))
          : def.customThreshold,
    };
  } catch {
    return createDefaultScientificSettings();
  }
}

export function saveScientificSettings(
  settings: ScientificAnalysisSettings
): void {
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

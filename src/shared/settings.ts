import model from '../../model.json';

export const VIDEO_CHECKS = ['quality', 'performance', 'off'] as const;

export type VideoCheck = (typeof VIDEO_CHECKS)[number];

export interface Settings {
  enabled: boolean;
  minSize: number;
  threshold: number;
  checkMetadata: boolean;
  checkWatermark: boolean;
  checkPlatform: boolean;
  /** Images are also scored with the extra model, which finds more but takes longer. */
  extraModel: boolean;
  videoCheck: VideoCheck;
  includeBackgrounds: boolean;
  showScore: boolean;
  showVideoChart: boolean;
  showChecked: boolean;
  /** The "AI?" badge starts at `possibleThresholdLow` instead of `possibleThreshold`. */
  showPossible: boolean;
  disabledHosts: string[];
}

// Phones score several times slower than computers and pay for it with their battery.
const ON_ANDROID = /\bAndroid\b/.test(navigator.userAgent);

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  enabled: true,
  minSize: 200,
  threshold: model.threshold,
  checkMetadata: true,
  checkWatermark: true,
  checkPlatform: true,
  extraModel: !ON_ANDROID,
  videoCheck: ON_ANDROID ? 'performance' : 'quality',
  includeBackgrounds: true,
  showScore: true,
  showVideoChart: true,
  showChecked: true,
  showPossible: false,
  disabledHosts: [],
};

const CALIBRATION = JSON.stringify({ ...model.calibration, cascade: model.cascade });

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function normalizeSettings(raw: unknown): Settings {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof Settings, unknown>>;
  const bool = (key: 'enabled' | 'checkMetadata' | 'checkWatermark' | 'checkPlatform' | 'extraModel' | 'includeBackgrounds' | 'showScore' | 'showVideoChart' | 'showChecked' | 'showPossible') =>
    typeof input[key] === 'boolean' ? (input[key] as boolean) : DEFAULT_SETTINGS[key];
  const num = (key: 'minSize' | 'threshold', min: number, max: number) => {
    const value = Number(input[key]);
    return Number.isFinite(value) ? clamp(value, min, max) : DEFAULT_SETTINGS[key];
  };
  const hosts = Array.isArray(input.disabledHosts)
    ? [...new Set(input.disabledHosts.filter((h): h is string => typeof h === 'string').map(normalizeHost).filter(Boolean))]
    : [];
  return {
    enabled: bool('enabled'),
    minSize: Math.round(num('minSize', 16, 4096)),
    threshold: num('threshold', 0.01, 0.99),
    checkMetadata: bool('checkMetadata'),
    checkWatermark: bool('checkWatermark'),
    checkPlatform: bool('checkPlatform'),
    extraModel: bool('extraModel'),
    videoCheck: VIDEO_CHECKS.find((level) => level === input.videoCheck) ?? DEFAULT_SETTINGS.videoCheck,
    includeBackgrounds: bool('includeBackgrounds'),
    showScore: bool('showScore'),
    showVideoChart: bool('showVideoChart'),
    showChecked: bool('showChecked'),
    showPossible: bool('showPossible'),
    disabledHosts: hosts,
  };
}

export function normalizeHost(host: string): string {
  return host.trim().toLowerCase().replace(/^www\./, '');
}

export function isActiveOn(settings: Settings, hostname: string): boolean {
  return settings.enabled && !settings.disabledHosts.includes(normalizeHost(hostname));
}

/** Whether verdicts found under one of the settings no longer hold under the other. */
export function checksChanged(a: Settings, b: Settings): boolean {
  return a.checkMetadata !== b.checkMetadata || a.checkWatermark !== b.checkWatermark || a.extraModel !== b.extraModel;
}

export function possibleFrom(settings: Settings): number | null {
  const from = settings.showPossible ? model.possibleThresholdLow : model.possibleThreshold;
  return settings.threshold > from ? from : null;
}

export function toStorage(settings: Settings): Record<string, unknown> {
  return { ...settings, calibration: CALIBRATION };
}

export function fromStorage(stored: unknown): Settings {
  const raw = (stored && typeof stored === 'object' ? stored : {}) as Record<string, unknown>;
  return normalizeSettings(raw.calibration === CALIBRATION ? raw : { ...raw, threshold: undefined });
}

export async function loadSettings(): Promise<Settings> {
  const { settings } = await browser.storage.local.get('settings');
  return fromStorage(settings);
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = normalizeSettings({ ...(await loadSettings()), ...patch });
  await browser.storage.local.set({ settings: toStorage(next) });
  return next;
}

export function onSettingsChanged(listener: (settings: Settings) => void): void {
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.settings) listener(fromStorage(changes.settings.newValue));
  });
}

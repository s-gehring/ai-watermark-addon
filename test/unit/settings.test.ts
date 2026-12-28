import { afterEach, describe, expect, it, vi } from 'vitest';
import model from '../../model.json';
import { checksChanged, DEFAULT_SETTINGS, fromStorage, isActiveOn, normalizeSettings, possibleFrom, toStorage } from '../../src/shared/settings';

describe('normalizeSettings', () => {
  it('falls back to defaults for missing or invalid input', () => {
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings({ minSize: 'big', enabled: 'yes' })).toEqual(DEFAULT_SETTINGS);
  });

  it('clamps numbers and normalizes hosts', () => {
    const settings = normalizeSettings({
      minSize: 5,
      threshold: 1.5,
      disabledHosts: [' WWW.Example.com ', 'example.com', 42, ''],
    });
    expect(settings.minSize).toBe(16);
    expect(settings.threshold).toBe(0.99);
    expect(settings.disabledHosts).toEqual(['example.com']);
  });
});

describe('defaults on Android', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it.each([
    ['Mozilla/5.0 (Android 17; Mobile; rv:162.0) Gecko/162.0 Firefox/162.0', { extraModel: false, videoCheck: 'performance' }],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0', { extraModel: true, videoCheck: 'quality' }],
  ])('start with more performance only on a phone: %s', async (userAgent, expected) => {
    vi.resetModules();
    vi.stubGlobal('navigator', { userAgent });
    const settings = await import('../../src/shared/settings');
    expect(settings.normalizeSettings({})).toMatchObject(expected);
    expect(settings.normalizeSettings({ extraModel: true, videoCheck: 'quality' })).toMatchObject({ extraModel: true, videoCheck: 'quality' });
  });
});

describe('fromStorage', () => {
  it('keeps a threshold saved under the current calibration', () => {
    const saved = toStorage({ ...DEFAULT_SETTINGS, threshold: 0.5, minSize: 300 });
    expect(fromStorage(saved)).toMatchObject({ threshold: 0.5, minSize: 300 });
  });

  it('resets a threshold saved under another calibration and keeps the rest', () => {
    const legacy = { ...DEFAULT_SETTINGS, threshold: 0.5, minSize: 300 };
    expect(fromStorage(legacy)).toMatchObject({ threshold: DEFAULT_SETTINGS.threshold, minSize: 300 });
    expect(fromStorage({ ...toStorage(legacy), calibration: 'other' }).threshold).toBe(DEFAULT_SETTINGS.threshold);
  });

  it('resets a threshold saved before the cascade was added', () => {
    const saved = { ...DEFAULT_SETTINGS, threshold: 0.5, calibration: JSON.stringify(model.calibration) };
    expect(fromStorage(saved).threshold).toBe(DEFAULT_SETTINGS.threshold);
  });
});

describe('possibleFrom', () => {
  const switchedOn = { ...DEFAULT_SETTINGS, showPossible: true };

  it('scores videos with more quality unless another known level is stored', () => {
    expect(normalizeSettings({}).videoCheck).toBe('quality');
    expect(normalizeSettings({ videoCheck: 'economical' }).videoCheck).toBe('quality');
    expect(normalizeSettings({ videoCheck: 'performance' }).videoCheck).toBe('performance');
    expect(normalizeSettings({ videoCheck: 'off' }).videoCheck).toBe('off');
  });

  it('starts the second badge tier just below the threshold by default', () => {
    expect(model.possibleThreshold).toBeLessThan(model.threshold);
    expect(possibleFrom(DEFAULT_SETTINGS)).toBe(model.possibleThreshold);
    expect(possibleFrom(normalizeSettings({}))).toBe(model.possibleThreshold);
  });

  it('starts it at the lower bound from model.json when the option is switched on', () => {
    expect(model.possibleThresholdLow).toBeLessThan(model.possibleThreshold);
    expect(possibleFrom(switchedOn)).toBe(model.possibleThresholdLow);
    expect(possibleFrom(normalizeSettings({ showPossible: true }))).toBe(model.possibleThresholdLow);
  });

  it('has no second tier when the threshold is at or below its start', () => {
    expect(possibleFrom({ ...DEFAULT_SETTINGS, threshold: model.possibleThreshold })).toBeNull();
    expect(possibleFrom({ ...switchedOn, threshold: model.possibleThresholdLow })).toBeNull();
    expect(possibleFrom({ ...switchedOn, threshold: 0.5 })).toBeNull();
    expect(possibleFrom({ ...switchedOn, threshold: 0.81 })).toBe(model.possibleThresholdLow);
  });
});

describe('checksChanged', () => {
  it('drops verdicts when a check or the extra model is switched, not when only the display changes', () => {
    for (const key of ['checkMetadata', 'checkWatermark', 'extraModel'] as const) {
      expect(checksChanged(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, [key]: !DEFAULT_SETTINGS[key] })).toBe(true);
    }
    expect(checksChanged(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, showScore: false, threshold: 0.5 })).toBe(false);
  });
});

describe('isActiveOn', () => {
  it('respects the global switch and disabled sites', () => {
    const settings = normalizeSettings({ disabledHosts: ['example.com'] });
    expect(isActiveOn(settings, 'www.example.com')).toBe(false);
    expect(isActiveOn(settings, 'example.org')).toBe(true);
    expect(isActiveOn({ ...settings, enabled: false }, 'example.org')).toBe(false);
  });
});

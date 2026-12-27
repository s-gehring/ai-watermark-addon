import model from '../../model.json';
import { deleteExtraModel, downloadExtraModel, EXTRA_MODEL_MB, hasExtraModel } from '../shared/extra-model';
import { localize } from '../shared/i18n';
import { loadSettings, saveSettings, type Settings, type VideoCheck } from '../shared/settings';

const form = document.getElementById('form') as HTMLFormElement;
const field = <T extends HTMLElement>(name: string) => form.elements.namedItem(name) as unknown as T;
const thresholdValue = document.getElementById('thresholdValue') as HTMLOutputElement;
const saved = document.getElementById('saved')!;
const extraModelProgress = document.getElementById('extraModelProgress') as HTMLProgressElement;
const extraModelStatus = document.getElementById('extraModelStatus')!;
let savedTimer = 0;
let download: AbortController | null = null;

function showThreshold(percent: number): void {
  thresholdValue.value = `${percent} %`;
  field<HTMLInputElement>('showPossible').disabled = percent <= model.possibleThresholdLow * 100;
}

function render(settings: Settings): void {
  field<HTMLInputElement>('minSize').value = String(settings.minSize);
  field<HTMLInputElement>('threshold').value = String(Math.round(settings.threshold * 100));
  showThreshold(Math.round(settings.threshold * 100));
  for (const key of ['checkMetadata', 'checkWatermark', 'checkPlatform', 'includeBackgrounds', 'showPossible', 'showScore', 'showVideoChart', 'showChecked'] as const) {
    field<HTMLInputElement>(key).checked = settings[key];
  }
  field<HTMLSelectElement>('videoCheck').value = settings.videoCheck;
  field<HTMLTextAreaElement>('disabledHosts').value = settings.disabledHosts.join('\n');
}

async function save(): Promise<void> {
  const next = await saveSettings({
    minSize: Number(field<HTMLInputElement>('minSize').value),
    threshold: Number(field<HTMLInputElement>('threshold').value) / 100,
    checkMetadata: field<HTMLInputElement>('checkMetadata').checked,
    checkWatermark: field<HTMLInputElement>('checkWatermark').checked,
    checkPlatform: field<HTMLInputElement>('checkPlatform').checked,
    videoCheck: field<HTMLSelectElement>('videoCheck').value as VideoCheck,
    includeBackgrounds: field<HTMLInputElement>('includeBackgrounds').checked,
    showPossible: field<HTMLInputElement>('showPossible').checked,
    showScore: field<HTMLInputElement>('showScore').checked,
    showVideoChart: field<HTMLInputElement>('showVideoChart').checked,
    showChecked: field<HTMLInputElement>('showChecked').checked,
    disabledHosts: field<HTMLTextAreaElement>('disabledHosts').value.split(/\s+/).filter(Boolean),
  });
  showThreshold(Math.round(next.threshold * 100));
  saved.hidden = false;
  clearTimeout(savedTimer);
  savedTimer = window.setTimeout(() => (saved.hidden = true), 1500);
}

function showExtraModel(status: 'Hint' | 'Loading' | 'Ready' | 'Failed' | 'Missing', share: number | null = null): void {
  extraModelProgress.hidden = share === null;
  extraModelProgress.value = share ?? 0;
  extraModelStatus.textContent = browser.i18n.getMessage(`optionsExtraModel${status}`);
}

/** The option stays on only while the file is there: the browser may clear stored data when space runs short. */
async function renderExtraModel(settings: Settings): Promise<void> {
  const stored = await hasExtraModel().catch(() => false);
  field<HTMLInputElement>('extraModel').checked = settings.extraModel && stored;
  showExtraModel(!settings.extraModel ? 'Hint' : stored ? 'Ready' : 'Missing');
  if (settings.extraModel && !stored) await saveSettings({ extraModel: false });
}

async function toggleExtraModel(): Promise<void> {
  const box = field<HTMLInputElement>('extraModel');
  download?.abort();
  download = null;
  if (!box.checked) {
    await saveSettings({ extraModel: false });
    await deleteExtraModel();
    return showExtraModel('Hint');
  }
  const current = (download = new AbortController());
  showExtraModel('Loading', 0);
  try {
    await downloadExtraModel((share) => current === download && showExtraModel('Loading', share), current.signal);
    if (current !== download) return;
    await saveSettings({ extraModel: true });
    showExtraModel('Ready');
  } catch (error) {
    if (current !== download) return;
    console.error('[ai-watermark] model download failed', error);
    box.checked = false;
    showExtraModel('Failed');
  }
  download = null;
}

localize();
document.getElementById('extraModelLabel')!.textContent = browser.i18n.getMessage('optionsExtraModel', [`${EXTRA_MODEL_MB} MB`]);
document.getElementById('showPossibleLabel')!.textContent = browser.i18n.getMessage('optionsShowPossible', [
  `${Math.round(model.possibleThresholdLow * 100)} %`,
  `${Math.round(model.possibleThreshold * 100)} %`,
]);
void loadSettings().then((settings) => {
  render(settings);
  return renderExtraModel(settings);
});
form.addEventListener('input', (event) => {
  if ((event.target as HTMLInputElement).name === 'threshold') {
    showThreshold(Number(field<HTMLInputElement>('threshold').value));
  }
});
form.addEventListener('change', (event) => void ((event.target as HTMLInputElement).name === 'extraModel' ? toggleExtraModel() : save()));

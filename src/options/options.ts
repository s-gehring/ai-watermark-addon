import model from '../../model.json';
import { localize } from '../shared/i18n';
import { loadSettings, saveSettings, type Settings, type VideoCheck } from '../shared/settings';

const form = document.getElementById('form') as HTMLFormElement;
const field = <T extends HTMLElement | RadioNodeList>(name: string) => form.elements.namedItem(name) as unknown as T;
const thresholdValue = document.getElementById('thresholdValue') as HTMLOutputElement;
const saved = document.getElementById('saved')!;
let savedTimer = 0;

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
  field<RadioNodeList>('imageCheck').value = settings.extraModel ? 'quality' : 'performance';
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
    extraModel: field<RadioNodeList>('imageCheck').value === 'quality',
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

localize();
document.getElementById('showPossibleLabel')!.textContent = browser.i18n.getMessage('optionsShowPossible', [
  `${Math.round(model.possibleThresholdLow * 100)} %`,
  `${Math.round(model.possibleThreshold * 100)} %`,
]);
void loadSettings().then(render);
form.addEventListener('input', (event) => {
  if ((event.target as HTMLInputElement).name === 'threshold') {
    showThreshold(Number(field<HTMLInputElement>('threshold').value));
  }
});
form.addEventListener('change', () => void save());

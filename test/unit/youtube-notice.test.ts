import { describe, expect, it } from 'vitest';
import { hasAiNotice } from '../../src/content/youtube-notice';

// shaped like the description of a watch page in ytInitialData (2026-12-20)
const section = (article: string) => ({
  howThisWasMadeSectionViewModel: {
    sectionTitle: { content: 'How this was made' },
    bodyText: {
      content: 'Sounds or visuals were altered or fully generated. Learn more',
      commandRuns: [{ onTap: { innertubeCommand: { urlEndpoint: { url: `//support.google.com/youtube/answer/${article}?hl=en` } } } }],
    },
  },
});
// the other layout: a row of the video details whose label opens a sheet with the notice
const detailsRow = (article: string) => ({
  itemSectionRenderer: {
    contents: [{ linearLayoutViewModel: { items: [
      { sectionHeaderViewModel: { headline: { content: 'Video details' } } },
      { listViewModel: { listItems: [
        { listItemViewModel: { title: { content: 'Date' }, trailingLabel: { content: 'Sep 10, 2026' } } },
        { listItemViewModel: {
          title: { content: 'How was this content made?' },
          trailingLabel: {
            content: 'Made with AI',
            commandRuns: [{ onTap: { innertubeCommand: { showSheetCommand: { panelLoadingStrategy: { inlineContent: { sheetViewModel: { content: { linearLayoutViewModel: { items: [
              { listItemViewModel: { title: { content: 'Made with AI' } } },
              { basicContentViewModel: { paragraphs: [{ text: {
                content: 'Sounds or visuals were altered or fully generated with AI. Learn more',
                commandRuns: [{ onTap: { innertubeCommand: { urlEndpoint: { url: `//support.google.com/youtube/answer/${article}?hl=en` } } } }],
              } }] } },
            ] } } } } } } } } }],
          },
        } },
      ] } },
    ] } }],
  },
});
const watchPage = (...items: object[]) => ({
  contents: {
    twoColumnWatchNextResults: { results: {} },
  },
  engagementPanels: [
    { engagementPanelSectionListRenderer: { content: { structuredDescriptionContentRenderer: { items: [{ videoDescriptionHeaderRenderer: {} }, ...items] } } } },
  ],
});

describe('hasAiNotice', () => {
  it('finds the notice on altered or synthetic content in the page data', () => {
    expect(hasAiNotice(watchPage(section('15447836')))).toBe(true);
  });

  it('finds the notice in the video details layout', () => {
    expect(hasAiNotice(watchPage(detailsRow('15447836')))).toBe(true);
    expect(hasAiNotice(watchPage(detailsRow('15569972')))).toBe(false);
  });

  it('does not count other sections or other help articles', () => {
    expect(hasAiNotice(watchPage())).toBe(false);
    expect(hasAiNotice(watchPage(section('15569972')))).toBe(false);
    expect(hasAiNotice(watchPage({ expandableMetadataRenderer: { url: 'https://support.google.com/youtube/answer/15447836' } }))).toBe(false);
  });

  it('copes with missing or odd data', () => {
    for (const data of [undefined, null, 'text', 3, [], {}]) expect(hasAiNotice(data)).toBe(false);
    let deep: object = section('15447836');
    for (let i = 0; i < 500; i++) deep = { child: deep };
    expect(hasAiNotice(deep)).toBe(false);
  });
});

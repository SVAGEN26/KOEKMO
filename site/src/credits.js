// Source credits and licence terms shown in the page footer, utjamning.html and the PDF report.
// index.html and utjamning.html carry the same text as static HTML; tests/credits.test.mjs checks they agree.

export const SKR_2026 = {
  title: 'Prognosunderlag K 2026-2033',
  circular: '26:28',
  url: 'https://skr.se/download/18.22a5529f1a0fb7804e67d572/1791283712510/Prognosunderlag-K-2026-2033-26028.xlsm',
};
export const SKR_2021 = {
  title: 'Cirkulär 21:35',
  circular: '21:35',
  url: 'https://extra.skr.se/download/18.4c5da23117c02359242545dc/1633090430755/21035.pdf',
};
export const RIKSBANK_RETRIEVED = '24 november 2026';
export const ISSUES_URL = 'https://github.com/SVAGEN26/KOEKMO/issues';

// "Källa: SKR, ..." for an SKR revenue path, chosen by the path's vintage (publication date).
export function skrCredit(vintage) {
  const source = String(vintage ?? '').startsWith('2021') ? SKR_2021 : String(vintage ?? '').startsWith('2026') ? SKR_2026 : null;
  if (!source) return 'Källa: SKR.';
  const title = source === SKR_2026 ? `${source.title} (cirkulär ${source.circular})` : source.title;
  return `Källa: SKR, <a href="${source.url}">${title}</a>.`;
}

export const SOURCES_HTML = `<strong>Källor.</strong> Källa: SCB, Statistikdatabasen. Källa: Kolada. `
  + `Källa: Sveriges riksbank, räntestatistik (SWEA), hämtad ${RIKSBANK_RETRIEVED}. `
  + `Källa: SKR, <a href="${SKR_2026.url}">${SKR_2026.title} (cirkulär ${SKR_2026.circular})</a>. `
  + `Källan anges också vid varje tabell som visar data oförändrade. Scenarier, räntebanor, omräkningar och andra `
  + `bearbetningar är KOEKMO:s egna beräkningar och ska inte tillskrivas källorna.`;
export const SITE_URL = 'https://svagen26.github.io/KOEKMO/';
// The PDF report opens in a blank tab, so it links the published LICENSE.txt by its full address.
export const licenceHtml = (href = 'LICENSE.txt') => `MIT-licensen gäller projektets egen kod och dokumentation. Data från SKR, Kolada, SCB, `
  + `Sveriges riksbank och kommunerna lyder under respektive källas villkor. <a href="${href}">LICENSE.txt</a>`;
export const CONTACT_HTML = `Kontakt: <a href="${ISSUES_URL}">frågor och felrapporter i GitHub-repots issues</a>. `
  + `Ansvarig: John Tinnerholm.`;

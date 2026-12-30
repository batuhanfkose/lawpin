import './style.css';
import data from './recorded.json';

const messages = {
  en: {
    skip: 'Skip to comparison',
    dark: 'Dark mode',
    light: 'Light mode',
    eyebrow: 'JAPAN · SOURCE CODE REVIEW',
    headline: 'When a law changes, know which line to review.',
    subtitle:
      'Pin a Japanese law article to source code. Review the text diff only when that article changes.',
    install: 'Try it locally',
    section: '01 / COMPARE',
    compare: 'Inspect a recorded change',
    recorded: 'Recorded data · not live',
    choose: 'Example',
    code: 'Pinned source',
    article: 'Article text and diff',
    source: 'View e-Gov response ↗',
    text: 'Read article text',
    captured: 'Recorded on',
    base: 'Reviewed',
    candidate: 'Compared',
    future: 'Scheduled',
    reviewed: 'This is the reviewed baseline.',
    unchanged: 'The law revision changed, but this article did not. No alert.',
    changed: 'The article text changed. Review the source location below.',
    upcoming: 'A future revision changes this article. Review before the listed date.',
    unchangedName: 'No alert · Labor Standards Act, Article 1',
    changedName: 'Changed · Personal Information Protection Act, Article 2',
    upcomingName: 'Upcoming · Labor Standards Act, Article 115',
    disclaimer:
      'LawPin flags text differences for human review. It does not interpret law, give legal advice, or establish compliance.',
    processed: 'Recorded article text processed by LawPin.',
  },
  ja: {
    skip: '比較へ移動',
    dark: 'ダークモード',
    light: 'ライトモード',
    eyebrow: '日本の法令とコードレビュー',
    headline: '法令が変わったら、見直すべきコードの行がわかる。',
    subtitle: 'コードと法令の条文を関連付け、参照している条文に差分があるときだけ確認します。',
    install: 'ローカルで試す',
    section: '01 / 比較',
    compare: '記録した改正データを比較',
    recorded: '記録データ（リアルタイムではありません）',
    choose: '事例',
    code: '条文を参照するコード',
    article: '条文と差分',
    source: 'e-Gov API の応答を見る ↗',
    text: '条文を読む',
    captured: '取得日',
    base: '確認済み',
    candidate: '比較対象',
    future: '施行予定',
    reviewed: '確認済みの基準版です。',
    unchanged: '法令の版は変わりましたが、この条文に差分はありません。',
    changed: '条文に差分があります。下のコードを確認してください。',
    upcoming: '未施行の版に条文の差分があります。表示された日付の前に確認してください。',
    unchangedName: '差分なし · 労働基準法 第1条',
    changedName: '変更あり · 個人情報保護法 第2条',
    upcomingName: '施行予定 · 労働基準法 第115条',
    disclaimer:
      'LawPin は条文の差分を知らせるツールです。法的助言ではありません。適法性を判定しません。',
    processed: '取得した条文を LawPin が加工しています。',
  },
} as const;

type Language = keyof typeof messages;
type Label = keyof (typeof messages)['en'];
const el = <T extends HTMLElement = HTMLElement>(id: string) => {
  const item = document.getElementById(id);
  if (!item) throw new Error(`Missing #${id}`);
  return item as T;
};
let language: Language = 'en';
let dark = matchMedia('(prefers-color-scheme: dark)').matches;
let revision = 1;
const example = el<HTMLSelectElement>('example');
const entries = data as typeof data & { id: 'unchanged' | 'changed' | 'upcoming' }[];
const names = {
  unchanged: 'unchangedName',
  changed: 'changedName',
  upcoming: 'upcomingName',
} as const;
const displayLine = (line: string) => line.replace(/^.*?: /, '');
const lineLocation = (line: string) => line.slice(0, line.indexOf(': '));
const txt = (key: Label): string => messages[language][key];

function render() {
  document.documentElement.lang = language;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelectorAll<HTMLElement>('[data-label]').forEach((item) => {
    item.textContent = txt(item.dataset.label as Label);
  });
  el('language').lang = language === 'en' ? 'ja' : 'en';
  el('language').textContent = language === 'en' ? '日本語' : 'English';
  el('theme').textContent = txt(dark ? 'light' : 'dark');
  el('theme').setAttribute('aria-pressed', String(dark));
  const id = example.value || 'changed';
  example.replaceChildren(
    ...entries.map((item) => new Option(txt(names[item.id as keyof typeof names]), item.id)),
  );
  example.value = id;
  paintComparison();
}

function paintComparison() {
  const sample = entries.find((item) => item.id === example.value) ?? entries[0];
  if (!sample) return;
  const baseline = revision === 0;
  const selected = baseline ? sample.base : sample.compared;
  const state = baseline ? 'UNCHANGED' : sample.status;
  const options = [sample.base, sample.compared].map((item, index) => {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-pressed', String(index === revision));
    const title = document.createElement('strong');
    title.textContent = txt(
      index === 0 ? 'base' : sample.id === 'upcoming' ? 'future' : 'candidate',
    );
    const date = document.createElement('time');
    date.dateTime = item.date;
    date.textContent = item.date;
    button.append(title, date);
    button.addEventListener('click', () => {
      revision = index;
      paintComparison();
      el('timeline').querySelectorAll<HTMLButtonElement>('button')[index]?.focus();
    });
    li.append(button);
    return li;
  });
  el('timeline').replaceChildren(...options);
  const status = el('status');
  status.dataset.status = state;
  const badge = document.createElement('b');
  badge.textContent = state;
  status.replaceChildren(
    badge,
    document.createTextNode(baseline ? txt('reviewed') : txt(sample.id as Label)),
  );
  el('code').textContent =
    ` 7 │ // fictional implementation\n 8 │ // @law ${sample.ref}\n 9 │ export const reviewRequired = true;`;
  el('data-date').textContent = `${txt('captured')}: ${sample.capturedAt.slice(0, 10)} UTC`;
  el<HTMLAnchorElement>('source-link').href = selected.source;
  const lines = baseline ? [] : sample.diff;
  el('diff').replaceChildren(
    ...lines.map((line) => {
      const span = document.createElement('p');
      span.dataset.kind = line.kind;
      span.textContent =
        line.kind === 'moved' && line.from !== undefined
          ? `↪ ${language === 'ja' ? '移動' : 'Moved'}: ${lineLocation(line.from)} → ${lineLocation(line.text)}\n${displayLine(line.text)}`
          : `${line.kind === 'added' ? '+' : '−'} ${displayLine(line.text)}`;
      return span;
    }),
  );
  el('text').replaceChildren(
    ...selected.lines.map((value) => {
      const p = document.createElement('p');
      p.textContent = displayLine(value);
      return p;
    }),
  );
}

el('theme').addEventListener('click', () => {
  dark = !dark;
  render();
});
el('language').addEventListener('click', () => {
  language = language === 'en' ? 'ja' : 'en';
  render();
});
example.addEventListener('change', () => {
  revision = 1;
  paintComparison();
});
render();

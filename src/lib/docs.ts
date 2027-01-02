/**
 * The developer documentation at /docs, in both languages.
 *
 * Like the legal documents, this is a whole document with an order, headings
 * and lists, so it lives here rather than as a few hundred dotted keys in
 * `i18n.ts`. The prose is translated; the code is not. Every code sample is a
 * file in `src/docs/samples`, shared by both languages, and each runnable one
 * was driven through a real sign-in against a local provider before it was
 * put here. `{{ISSUER}}` in a sample becomes the configured issuer, so the page
 * never shows a URL that is not this server.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { highlight, langOf } from './highlight.js';
import type { Lang } from './i18n.js';

export const SAMPLE_NAMES = [
  'quickstart.sh',
  'token-response.json',
  'userinfo.json',
  'devapps.sh',
  'env',
  'express.mjs',
  'react-server.mjs',
  'react-app.jsx',
  'react-vite.js',
  'next-lib.ts',
  'next-login.ts',
  'next-callback.ts',
  'next-logout.ts',
  'next-page.tsx',
  'php.php',
  'python.py',
  'refresh.mjs',
  'refresh.php',
  'refresh.py',
  'idtoken.mjs',
  'store-postgres.sql',
  'store-mysql.sql',
  'store-prisma',
  'button.html',
  'button.jsx',
  'popup.js',
  'popup-button.html',
  'popup-express.mjs',
  'popup-callback.html',
  'skill.sh',
  'skill-claude.sh',
  'skill-agents.sh',
] as const;

export type SampleName = (typeof SAMPLE_NAMES)[number];

let sampleCache: Map<SampleName, string> | null = null;

const samples = (): Map<SampleName, string> => {
  if (!sampleCache) {
    sampleCache = new Map(
      SAMPLE_NAMES.map((name) => {
        const path = fileURLToPath(new URL(`../docs/samples/${name}.txt`, import.meta.url));
        return [name, readFileSync(path, 'utf8').replace(/\s+$/, '')];
      }),
    );
  }
  return sampleCache;
};

/** One file inside a code block or a tab: a caption and its contents. */
export interface DocsFile {
  label: string;
  sample: SampleName;
}

export interface DocsTab {
  id: string;
  label: string;
  intro?: string;
  files: DocsFile[];
}

export type DocsBlock =
  | { kind: 'p'; text: string }
  | { kind: 'h3'; text: string; id?: string }
  | { kind: 'ul'; items: string[] }
  | { kind: 'ol'; items: string[] }
  | { kind: 'note'; tone: 'info' | 'warn'; title: string; text: string }
  | { kind: 'code'; file: DocsFile }
  | { kind: 'tabs'; id: string; label: string; tabs: DocsTab[] }
  | { kind: 'table'; head: string[]; rows: string[][] }
  | { kind: 'cards'; items: Array<{ title: string; text: string }> }
  | { kind: 'preview'; items: DocsPreview[] }
  | { kind: 'downloads'; items: DocsDownload[] }
  | { kind: 'prompt'; label: string; hint: string; text: string };

/** One live sign-in button in the preview, styled by /brand/gorka-button.css. */
export interface DocsPreview {
  /** Extra classes after `gorka-btn`, e.g. `gorka-btn--light`. Empty for the default. */
  variant: string;
  label: string;
  caption: string;
  /** Shown on a dark slab, for the variants made for dark pages. */
  dark?: boolean;
}

/** A file to download from /brand. */
export interface DocsDownload {
  href: string;
  title: string;
  text: string;
  /** A small picture of the file, or nothing for text files. */
  img?: string;
}

export interface DocsSection {
  id: string;
  title: string;
  kicker: string;
  blocks: DocsBlock[];
}

/** A tile in the quick links grid at the top of the page. */
export interface DocsQuick {
  href: string;
  title: string;
  text: string;
  /** One of the site's 3D objects in /img, purely decorative. */
  img: string;
}

/** A group of sections in the sidebar, in page order. */
export interface DocsGroup {
  title: string;
  ids: string[];
}

export interface DocsPage {
  title: string;
  kicker: string;
  intro: string;
  chips: string[];
  quick: DocsQuick[];
  /** Label above the row of language buttons. */
  langsLabel: string;
  groups: DocsGroup[];
  sections: DocsSection[];
}

/** The example languages, in the order the page shows them. */
export const EXAMPLE_LANGS = [
  { id: 'examples-node', label: 'Node.js' },
  { id: 'examples-react', label: 'React' },
  { id: 'examples-next', label: 'Next.js' },
  { id: 'examples-php', label: 'PHP' },
  { id: 'examples-python', label: 'Python' },
] as const;

/**
 * Inline markup for prose: `code` and [label](href). Nothing else, because
 * nothing else is needed and every extra rule is one more way to get the
 * escaping wrong. The view prints each segment with <%= %>.
 */
export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'link'; text: string; href: string };

export const inline = (source: string): Inline[] => {
  const out: Inline[] = [];
  const pattern = /`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  for (const match of source.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > last) out.push({ kind: 'text', text: source.slice(last, index) });
    if (match[1] !== undefined) out.push({ kind: 'code', text: match[1] });
    else out.push({ kind: 'link', text: match[2] ?? '', href: match[3] ?? '' });
    last = index + match[0].length;
  }
  if (last < source.length) out.push({ kind: 'text', text: source.slice(last) });
  return out;
};

const p = (text: string): DocsBlock => ({ kind: 'p', text });
const h3 = (text: string): DocsBlock => ({ kind: 'h3', text });
const ul = (...items: string[]): DocsBlock => ({ kind: 'ul', items });
const ol = (...items: string[]): DocsBlock => ({ kind: 'ol', items });
const info = (title: string, text: string): DocsBlock => ({ kind: 'note', tone: 'info', title, text });
const warn = (title: string, text: string): DocsBlock => ({ kind: 'note', tone: 'warn', title, text });
const code = (label: string, sample: SampleName): DocsBlock => ({ kind: 'code', file: { label, sample } });
const table = (head: string[], ...rows: string[][]): DocsBlock => ({ kind: 'table', head, rows });
const cards = (...items: Array<[string, string]>): DocsBlock => ({
  kind: 'cards',
  items: items.map(([title, text]) => ({ title, text })),
});
const file = (label: string, sample: SampleName): DocsFile => ({ label, sample });

/**
 * The examples are the same code in both languages; only the intros move.
 * Each language is its own sub-heading with an id rather than a tab, so the
 * sidebar and the language buttons can link straight to it.
 */
const exampleBlocks = (intro: {
  node: string;
  react: string;
  next: string;
  php: string;
  python: string;
}): DocsBlock[] => [
  { kind: 'h3', id: 'examples-node', text: 'Node.js · Express' },
  p(intro.node),
  code('server.mjs', 'express.mjs'),
  { kind: 'h3', id: 'examples-react', text: 'React' },
  p(intro.react),
  code('server/index.mjs', 'react-server.mjs'),
  code('src/App.jsx', 'react-app.jsx'),
  code('vite.config.js', 'react-vite.js'),
  { kind: 'h3', id: 'examples-next', text: 'Next.js · App Router' },
  p(intro.next),
  code('lib/gorkaapi.ts', 'next-lib.ts'),
  code('app/api/auth/login/route.ts', 'next-login.ts'),
  code('app/api/auth/callback/route.ts', 'next-callback.ts'),
  code('app/api/auth/logout/route.ts', 'next-logout.ts'),
  code('app/page.tsx', 'next-page.tsx'),
  { kind: 'h3', id: 'examples-php', text: 'PHP' },
  p(intro.php),
  code('index.php', 'php.php'),
  { kind: 'h3', id: 'examples-python', text: 'Python · Flask' },
  p(intro.python),
  code('app.py', 'python.py'),
];

/**
 * The sign-in button section. The live preview, the code and the downloads
 * are the same in both languages; only the words move.
 */
const buttonBlocks = (t: {
  intro: string;
  previewCaptions: [string, string, string, string, string];
  stepsTitle: string;
  steps: [string, string, string, string];
  codeIntro: string;
  variantsHead: [string, string];
  variants: [string, string, string, string, string, string, string];
  downloadsTitle: string;
  downloads: { css: string; mark: string; logo: string; zip: string; skill: string };
  aiTitle: string;
  aiIntro: string;
  aiSteps: [string, string, string];
  rulesTitle: string;
  rules: string;
}): DocsBlock[] => [
  p(t.intro),
  {
    kind: 'preview',
    items: [
      { variant: '', label: 'Zaloguj przez GorkaAPI', caption: t.previewCaptions[0] },
      { variant: 'gorka-btn--lime', label: 'Zaloguj przez GorkaAPI', caption: t.previewCaptions[1] },
      { variant: 'gorka-btn--light', label: 'Sign in with GorkaAPI', caption: t.previewCaptions[2], dark: true },
      { variant: 'gorka-btn--sm', label: 'Zaloguj przez GorkaAPI', caption: t.previewCaptions[3] },
      { variant: 'gorka-btn--icon', label: 'Zaloguj przez GorkaAPI', caption: t.previewCaptions[4] },
    ],
  },
  h3(t.stepsTitle),
  ol(...t.steps),
  p(t.codeIntro),
  {
    kind: 'tabs',
    id: 'button',
    label: 'Button',
    tabs: [
      { id: 'html', label: 'HTML · PHP · EJS', files: [file('index.html', 'button.html')] },
      { id: 'react', label: 'React · Next.js', files: [file('GorkaButton.jsx', 'button.jsx')] },
    ],
  },
  table(
    t.variantsHead,
    ['`gorka-btn`', t.variants[0]],
    ['`gorka-btn--light`', t.variants[1]],
    ['`gorka-btn--lime`', t.variants[2]],
    ['`gorka-btn--sm`', t.variants[3]],
    ['`gorka-btn--block`', t.variants[4]],
    ['`gorka-btn--icon`', t.variants[5]],
    ['`gorka-btn--pop`', t.variants[6]],
  ),
  { kind: 'h3', id: 'button-downloads', text: t.downloadsTitle },
  {
    kind: 'downloads',
    items: [
      { href: '/brand/gorka-button.css', title: 'gorka-button.css', text: t.downloads.css },
      { href: '/brand/gorka-mark.png', title: 'gorka-mark.png', text: t.downloads.mark, img: '/brand/gorka-mark.png' },
      { href: '/brand/gorka-logo.png', title: 'gorka-logo.png', text: t.downloads.logo, img: '/brand/gorka-logo.png' },
      { href: '/brand/gorkaapi-button.zip', title: 'gorkaapi-button.zip', text: t.downloads.zip },
      { href: '/brand/gorkaapi-button/SKILL.md', title: 'SKILL.md', text: t.downloads.skill },
    ],
  },
  { kind: 'h3', id: 'button-ai', text: t.aiTitle },
  p(t.aiIntro),
  ol(...t.aiSteps),
  code('Terminal', 'skill.sh'),
  info(t.rulesTitle, t.rules),
];

/**
 * The section for people building with an AI agent. The prompt is the whole
 * point: it is short enough to paste anywhere and sends the agent to the
 * `gorkaapi` skill on this server, which carries the tested samples as its
 * reference code. Selecting it is one click (`user-select: all`), the same
 * trick the developer panel uses for secrets, because the page runs no script
 * and so has no copy button.
 */
const aiBlocks = (t: {
  intro: string;
  promptTitle: string;
  promptIntro: string;
  promptHint: string;
  prompt: string;
  installTitle: string;
  installIntro: string;
  tabs: { claudeCode: string; claudeApp: string; agents: string; builders: string };
  downloadsTitle: string;
  downloads: { zip: string; skill: string };
  whatTitle: string;
  what: [string, string, string, string, string];
  secretTitle: string;
  secret: string;
  reviewTitle: string;
  review: string;
}): DocsBlock[] => [
  p(t.intro),
  { kind: 'h3', id: 'ai-prompt', text: t.promptTitle },
  p(t.promptIntro),
  { kind: 'prompt', label: 'Prompt', hint: t.promptHint, text: t.prompt },
  { kind: 'h3', id: 'ai-install', text: t.installTitle },
  p(t.installIntro),
  {
    kind: 'tabs',
    id: 'agents',
    label: 'Agent',
    tabs: [
      { id: 'claude-code', label: 'Claude Code', intro: t.tabs.claudeCode, files: [file('Terminal', 'skill-claude.sh')] },
      { id: 'claude-app', label: 'Claude.ai · Desktop', intro: t.tabs.claudeApp, files: [] },
      { id: 'agents', label: 'Cursor · Codex · Copilot', intro: t.tabs.agents, files: [file('Terminal', 'skill-agents.sh')] },
      { id: 'builders', label: 'Lovable · Bolt · v0', intro: t.tabs.builders, files: [] },
    ],
  },
  { kind: 'h3', id: 'ai-downloads', text: t.downloadsTitle },
  {
    kind: 'downloads',
    items: [
      { href: '/brand/gorkaapi.zip', title: 'gorkaapi.zip', text: t.downloads.zip },
      { href: '/brand/gorkaapi/SKILL.md', title: 'SKILL.md', text: t.downloads.skill },
    ],
  },
  h3(t.whatTitle),
  ol(...t.what),
  warn(t.secretTitle, t.secret),
  info(t.reviewTitle, t.review),
];

/**
 * Sign-in in a popup window. The code is the same in both languages; the
 * samples were driven through a real sign-in (allow and cancel) in Chromium.
 */
const popupBlocks = (t: {
  intro: string;
  howTitle: string;
  how: [string, string, string, string, string];
  frontTitle: string;
  frontIntro: string;
  backTitle: string;
  backIntro: string;
  otherIntro: string;
  safeTitle: string;
  safe: string;
  fallbackTitle: string;
  fallback: string;
}): DocsBlock[] => [
  p(t.intro),
  h3(t.howTitle),
  ol(...t.how),
  { kind: 'h3', id: 'popup-front', text: t.frontTitle },
  p(t.frontIntro),
  code('public/gorka-popup.js', 'popup.js'),
  code('index.html', 'popup-button.html'),
  { kind: 'h3', id: 'popup-back', text: t.backTitle },
  p(t.backIntro),
  code('server.mjs', 'popup-express.mjs'),
  p(t.otherIntro),
  code('/callback?popup', 'popup-callback.html'),
  warn(t.safeTitle, t.safe),
  info(t.fallbackTitle, t.fallback),
];

const refreshTabs: DocsBlock = {
  kind: 'tabs',
  id: 'refresh',
  label: 'Refresh',
  tabs: [
    { id: 'node', label: 'Node.js', files: [file('refresh.mjs', 'refresh.mjs')] },
    { id: 'php', label: 'PHP', files: [file('refresh.php', 'refresh.php')] },
    { id: 'python', label: 'Python', files: [file('refresh.py', 'refresh.py')] },
  ],
};

const storageTabs: DocsBlock = {
  kind: 'tabs',
  id: 'storage',
  label: 'Database',
  tabs: [
    { id: 'postgres', label: 'PostgreSQL · SQLite', files: [file('schema.sql', 'store-postgres.sql')] },
    { id: 'mysql', label: 'MySQL · MariaDB', files: [file('schema.sql', 'store-mysql.sql')] },
    { id: 'prisma', label: 'Prisma', files: [file('schema.prisma + callback', 'store-prisma')] },
  ],
};

const pl: DocsPage = {
  title: 'Dokumentacja API',
  kicker: 'dla developerów',
  intro:
    'Wszystko, czego potrzebujesz, żeby dodać do swojej apki przycisk „Zaloguj przez GorkaAPI”: jak to działa, gotowy kod w kilku językach, co dostajesz o uczniu i co warto zapisać u siebie.',
  chips: ['OAuth 2.0 · OpenID Connect', 'PKCE wymagane', 'darmowe i open source'],
  quick: [
    { href: '#start', title: 'Szybki start', text: 'Działające logowanie w 5 minut.', img: 'gorka_obj_35.png' },
    { href: '#examples', title: 'Przykłady kodu', text: 'Node, React, Next.js, PHP, Python.', img: 'gorka_obj_09.png' },
    { href: '/dev/apps', title: 'Zarejestruj apkę', text: 'Dostań `client_id` i sekret.', img: 'gorka_obj_04.png' },
    { href: '#data', title: 'Co dostajesz', text: 'Imię, klasa, rola, e-mail.', img: 'gorka_obj_07.png' },
    { href: '#storage', title: 'Co zapisywać', text: 'Tabela `users` i upsert po `sub`.', img: 'gorka_obj_12.png' },
    { href: '#errors', title: 'Typowe błędy', text: 'Co znaczy błąd i jak go naprawić.', img: 'gorka_obj_43.png' },
  ],
  langsLabel: 'Skocz do przykładu',
  groups: [
    { title: 'Zacznij tutaj', ids: ['start', 'ai', 'flow', 'register'] },
    { title: 'Integracja', ids: ['data', 'examples', 'button', 'popup', 'storage', 'tokens', 'idtoken'] },
    { title: 'Referencja', ids: ['endpoints', 'limits', 'errors'] },
    { title: 'Więcej', ids: ['security', 'ideas', 'faq'] },
  ],
  sections: [
    {
      id: 'start',
      title: 'Szybki start',
      kicker: 'w 5 minut',
      blocks: [
        ol(
          'Zaloguj się i otwórz [Twoje apki](/dev/apps).',
          'Zarejestruj apkę: nazwa i redirect URI, np. `http://localhost:3001/callback`.',
          'Skopiuj `client_id` i `client_secret` do pliku `.env`. Sekret zobaczysz tylko raz.',
          'Wybierz swój język w sekcji [Przykłady](#examples), wklej kod i uruchom.',
          'Kliknij „Sign in with GorkaAPI”. Po powrocie masz imię, klasę i e-mail ucznia.',
        ),
        p('Tak wygląda cały przepływ w czystym HTTP. Każda biblioteka i każdy przykład niżej robi dokładnie to samo:'),
        code('HTTP · curl', 'quickstart.sh'),
        p('A tak odpowiada `/userinfo`:'),
        code('GET /userinfo', 'userinfo.json'),
      ],
    },
    {
      id: 'ai',
      title: 'Vibecoding z AI',
      kicker: 'skill dla Claude i innych agentów',
      blocks: aiBlocks({
        intro:
          'Piszesz apkę z Claude, Cursorem, Lovable albo innym AI? Nie musisz czytać całej dokumentacji. Daj agentowi skill `gorkaapi`: instrukcję i przetestowany kod dla każdego języka, z których wie, jak podłączyć logowanie bezpiecznie, zamiast zgadywać OAuth z pamięci.',
        promptTitle: 'Najszybciej: skopiuj prompt',
        promptIntro:
          'Kliknij w ramkę, a zaznaczy się cała. Skopiuj (Ctrl+C, na Macu Cmd+C) i wklej agentowi. Działa wszędzie, gdzie agent umie otworzyć link: Claude Code, Claude.ai, Cursor, Codex, Copilot.',
        promptHint: 'kliknij, żeby zaznaczyć',
        prompt: [
          'Dodaj do mojej apki logowanie „Zaloguj przez GorkaAPI” (szkolne OpenID Connect).',
          '',
          'Najpierw przeczytaj skill {{ISSUER}}/brand/gorkaapi/SKILL.md i trzymaj się go dokładnie. Wskazuje gotowy, przetestowany kod dla każdego języka. Nie pisz OAuth z pamięci.',
          '',
          'Zanim zaczniesz:',
          '1. Sprawdź, w czym jest projekt, i wybierz pasujący przykład.',
          '2. Napisz mi, jakie redirect URI mam wpisać w {{ISSUER}}/dev/apps.',
          '3. client_id i client_secret wpiszę sam do .env. Nie proś mnie o nie w czacie.',
          '',
          'Na koniec przejdź checklistę z końca skilla.',
        ].join('\n'),
        installTitle: 'Albo zainstaluj skill na stałe',
        installIntro:
          'Skill to folder z instrukcją, kodem dla Node, Reacta, Next.js, PHP i Pythona oraz plikami przycisku. Instalujesz go raz, a agent sam po niego sięga, gdy poprosisz o logowanie GorkaAPI. Nie potrzebuje do tego internetu.',
        tabs: {
          claudeCode:
            'Rozpakuj `gorkaapi.zip` do `.claude/skills/` w projekcie albo do `~/.claude/skills/` dla wszystkich projektów. Na Windowsie możesz po prostu rozpakować go w Eksploratorze. Potem napisz „dodaj logowanie przez GorkaAPI”.',
          claudeApp:
            'Pobierz `gorkaapi.zip` (niżej). W Claude otwórz Ustawienia, potem Możliwości (Capabilities), sekcję Skills, i wgraj plik. Skill działa w czacie na claude.ai i w aplikacji Claude na komputer.',
          agents:
            'Te agenty czytają plik `AGENTS.md` w głównym folderze projektu. Rozpakuj skill obok i dopisz do `AGENTS.md` jedną linijkę, która każe go użyć:',
          builders:
            'Te narzędzia nie instalują skilli, ale mają miejsce na stałą wiedzę o projekcie (Knowledge, Project instructions albo Rules). Wklej tam treść [SKILL.md](/brand/gorkaapi/SKILL.md), a w czacie użyj promptu wyżej. Logowanie potrzebuje backendu: w Lovable to funkcja Supabase Edge, w v0 i Bolt trasa API w Next.js albo serwer Node. Redirect URI to adres, pod którym apka naprawdę działa, z `https://`.',
        },
        downloadsTitle: 'Pliki skilla',
        downloads: {
          zip: 'Cały skill: instrukcja, kod dla każdego języka i przycisk.',
          skill: 'Sama instrukcja, jeden plik do wklejenia.',
        },
        whatTitle: 'Co zrobi agent',
        what: [
          'Sprawdzi, w czym jest Twój projekt, i weźmie przetestowany kod dla tego języka.',
          'Powie Ci, jakie redirect URI wpisać w [Twoich apkach](/dev/apps).',
          'Doda na serwerze trasy logowania, callbacku i wylogowania, z `state` i PKCE.',
          'Zapisze uczniów w Twojej bazie po `sub` i wstawi przycisk „Zaloguj przez GorkaAPI”.',
          'Na koniec przejdzie checklistę bezpieczeństwa.',
        ],
        secretTitle: 'Sekretu nie wklejaj do czatu',
        secret:
          '`client_secret` wpisz sam do pliku `.env`. Nie wysyłaj go agentowi w wiadomości i nie pozwól wpisać go w kod ani w zmienne z przedrostkiem `NEXT_PUBLIC_` lub `VITE_`, bo trafią do przeglądarki. Jeśli sekret wyciekł, kliknij „Wymień sekret” w [Twoich apkach](/dev/apps).',
        reviewTitle: 'Sprawdź po agencie',
        review:
          'AI pisze szybko, ale nie zawsze dobrze. Zanim dasz apkę ludziom, przejdź [checklistę przed wdrożeniem](#security) i przeklikaj logowanie od początku do końca, także przycisk „Anuluj” na ekranie zgody.',
      }),
    },
    {
      id: 'flow',
      title: 'Jak to działa',
      kicker: 'authorization code + PKCE',
      blocks: [
        p('To ten sam mechanizm co „Zaloguj przez Google”. Twoja apka nigdy nie widzi hasła ucznia, dostaje tylko to, na co uczeń się zgodził.'),
        ol(
          'Twoja apka przekierowuje przeglądarkę ucznia na `/authorize` z parametrami `client_id`, `redirect_uri`, `scope`, `state` i `code_challenge`.',
          'Uczeń loguje się na GorkaAPI (jeśli jeszcze nie jest) i klika „Zezwól” na ekranie zgody.',
          'GorkaAPI odsyła go na Twój `redirect_uri` z jednorazowym `code` i Twoim `state`.',
          'Twój serwer wymienia `code` na tokeny w `/token`, wysyłając `client_secret` i `code_verifier`.',
          'Twój serwer pyta `/userinfo` z `access_token` i dostaje profil ucznia.',
        ),
        h3('Trzy rzeczy, które robią to bezpiecznym'),
        ul(
          '`state`: losowy ciąg, który zapisujesz przed przekierowaniem i porównujesz po powrocie. Bez tego ktoś może podrzucić przeglądarce ofiary swój kod.',
          'PKCE: losowy `code_verifier` zostaje u Ciebie, na `/authorize` idzie tylko jego hash SHA-256 (`code_challenge`). Skradziony `code` jest bez niego bezużyteczny. GorkaAPI odrzuca każde żądanie bez `code_challenge`, a `plain` nie jest akceptowane, tylko `S256`.',
          '`client_secret` zostaje na serwerze. Wymiana kodu (krok 4) to zawsze połączenie serwer do serwera.',
        ),
        warn(
          'Krok 4 nigdy z przeglądarki',
          'Jeśli sekret trafi do JavaScriptu na froncie, do aplikacji mobilnej albo do repo, każdy może go przeczytać i podszywać się pod Twoją apkę. Dlatego nawet przykład dla Reacta ma mały backend.',
        ),
        info(
          'Przycisk „Załóż konto” w Twojej apce',
          'Dodaj do `/authorize` parametr `screen=register`. Strona GorkaAPI zacznie wtedy od zakładania konta i linku do [pomocy krok po kroku](/pomoc), a formularz logowania schowa pod spodem. Bez tego parametru wszystko działa jak zwykle.',
        ),
      ],
    },
    {
      id: 'register',
      title: 'Rejestracja apki',
      kicker: 'panel developera',
      blocks: [
        ol(
          'Zaloguj się na [GorkaAPI](/login) szkolnym kontem.',
          'Wejdź w [Twoje apki](/dev/apps).',
          'Wpisz nazwę, opcjonalnie URL logo, i redirect URI, jeden na linię.',
          'Kliknij „Zarejestruj apkę” i od razu skopiuj `client_secret`. Przechowujemy tylko jego hash, więc nikt, łącznie z nami, nie odczyta go później. Zgubiony sekret: „Wymień sekret” i zaktualizuj `.env`.',
        ),
        code('.env', 'env'),
        h3('Zasady dla redirect URI'),
        ul(
          'Porównanie znak po znaku. `https://twoja-apka.example/callback` i `https://twoja-apka.example/callback/` to dwa różne adresy.',
          'Bez gwiazdek (`*`), bez `#fragmentu`.',
          '`http://` tylko na `localhost`, `127.0.0.1` i adresach z sieci lokalnej (`192.168.x.x`, `10.x.x.x`, `172.16.x.x` do `172.31.x.x`), np. `http://192.168.1.20:3000/callback`, żeby przetestować apkę z telefonu w tym samym Wi-Fi. Publiczne adresy i domeny muszą być `https://`.',
          'Maksymalnie 10 adresów na apkę. Wpisz od razu wersję lokalną i produkcyjną.',
          '`localhost` i `127.0.0.1` to różne adresy (i różne ciasteczka). Używaj konsekwentnie jednego.',
        ),
        h3('To samo z terminala'),
        code('POST /dev/apps', 'devapps.sh'),
        table(
          ['Metoda', 'Ścieżka', 'Co robi'],
          ['`GET`', '`/dev/apps`', 'Lista Twoich apek. Nigdy nie zwraca sekretu.'],
          ['`POST`', '`/dev/apps`', 'Rejestruje apkę, sekret jest w odpowiedzi jeden raz.'],
          ['`PATCH`', '`/dev/apps/:id`', 'Zmienia `name`, `logoUrl` albo `redirectUris`.'],
          ['`POST`', '`/dev/apps/:id/rotate-secret`', 'Nowy sekret. Stary przestaje działać od razu.'],
          ['`DELETE`', '`/dev/apps/:id`', 'Usuwa apkę.'],
        ),
        info(
          'Jedna apka, jeden klient',
          'Nie dziel `client_id` między dwa projekty. Każdy dostaje swój, wtedy uczeń widzi na ekranie zgody właściwą nazwę, a wymiana sekretu w jednym nie psuje drugiego.',
        ),
      ],
    },
    {
      id: 'data',
      title: 'Co dostajesz o uczniu',
      kicker: 'scope i claimy',
      blocks: [
        p('`scope` mówi, o co prosisz. Każdy scope to osobna linijka na ekranie zgody, więc proś o minimum. `openid` jest zawsze wymagany.'),
        table(
          ['Scope', 'Claimy w /userinfo', 'Uczeń widzi'],
          ['`openid`', '`sub`', 'Że to on, pod anonimowym numerem konta'],
          ['`profile`', '`username`, `displayName`', 'Nazwę użytkownika i wyświetlaną nazwę'],
          ['`email`', '`email`, `email_verified`', 'Szkolny e-mail'],
          ['`class`', '`class`, `class_verified`, `role`, `graduated`', 'Klasę, czy potwierdził ją Librus, rolę w szkole i czy jest absolwentem'],
          ['`offline_access`', 'brak', 'Że apka może pozostać zalogowana bez pytania za każdym razem'],
        ),
        table(
          ['Claim', 'Typ', 'Uwagi'],
          ['`sub`', 'string (UUID)', 'Stały identyfikator. Na nim opieraj swoją bazę.'],
          ['`username`', 'string', 'Unikalny, małe litery. Traktuj jak etykietę, nie jak klucz.'],
          ['`displayName`', 'string', 'Dowolny tekst, np. „Jan Przykładowy”. Do wyświetlania.'],
          ['`email`', 'string', 'Szkolny adres, znormalizowany. Nie ma go wcale, gdy uczeń założył konto przez Librusa i nie dodał adresu, więc nie wymagaj go.'],
          ['`email_verified`', 'boolean', '`true`, gdy jest `email`, bo niezweryfikowanego adresu nie da się podać. Sprawdzaj mimo to.'],
          ['`class`', 'string albo `null`', 'Np. `"2c"`. Może być puste. Zmienia się co rok.'],
          ['`class_verified`', 'boolean', '`true`, gdy klasę potwierdził Librus w tym roku szkolnym. `false` znaczy, że uczeń wpisał ją sam.'],
          ['`role`', '`STUDENT` · `TEACHER` · `ADMIN`', 'Do uprawnień w Twojej apce.'],
          ['`graduated`', 'boolean', '`true`, gdy uczeń skończył szkołę.'],
        ),
        info(
          'Profil jest w /userinfo, nie w id_token',
          '`id_token` zawiera tylko `sub`, `iss`, `aud`, `iat` i `exp`. Imię, klasę i e-mail zawsze bierz z `/userinfo`.',
        ),
      ],
    },
    {
      id: 'examples',
      title: 'Przykłady',
      kicker: 'gotowy kod',
      blocks: [
        p('Każdy przykład to kompletna, działająca apka: przycisk logowania, callback, wymiana kodu, `/userinfo` i wylogowanie. Wszystkie zostały przetestowane pełnym logowaniem. Bez bibliotek OAuth, żeby było widać każdy krok.'),
        ...exampleBlocks({
          node: 'Express z `express-session`. Najkrótsza droga do działającego logowania.',
          react:
            'React działa w przeglądarce, więc nie może trzymać sekretu. Mały serwer Express robi logowanie, a React pyta tylko `/api/me`. Vite przekierowuje `/api` do serwera, więc wszystko jest na jednym originie i ciasteczko działa samo. Tokeny nigdy nie trafiają do przeglądarki.',
          next: 'App Router, route handlers. Stan i verifier jadą przez 10 minut w podpisanym ciasteczku. Po zalogowaniu przeglądarka dostaje tylko losowy identyfikator sesji, a profil zostaje na serwerze, więc uczeń go nie odczyta, a wylogowanie naprawdę kończy sesję. Redirect URI: `http://localhost:3000/api/auth/callback`.',
          php: 'Czysty PHP 8 z rozszerzeniem curl, bez Composera i frameworka. Jeden plik. Działa też na XAMPP i zwykłym hostingu.',
          python: 'Flask i `requests`. Uwaga: domyślna sesja Flaska to podpisane (nie szyfrowane) ciasteczko, więc nie trzymaj w niej tokenów.',
        }),
        info(
          'Wolisz bibliotekę?',
          'GorkaAPI to standardowy OpenID Connect, więc działa z każdą biblioteką OIDC, która obsługuje PKCE: `openid-client` (Node), `league/oauth2-client` (PHP), `Authlib` (Python). Podaj jej issuer `{{ISSUER}}` i włącz PKCE `S256`. Profil pobierz z `/userinfo`.',
        ),
      ],
    },
    {
      id: 'popup',
      title: 'Logowanie w okienku',
      kicker: 'popup jak w Google',
      blocks: popupBlocks({
        intro:
          'Zamiast wychodzić z Twojej strony, uczeń loguje się w małym okienku, tak jak przy „Zaloguj przez Google”. Twoja strona zostaje otwarta, a po zalogowaniu okienko samo się zamyka i strona przeładowuje się już z zalogowanym uczniem. To nakładka na dowolny przykład z [Przykładów](#examples): redirect URI zostaje ten sam, nic nie rejestrujesz od nowa.',
        howTitle: 'Jak to działa',
        how: [
          'Przycisk ma atrybut `data-gorka-popup`. Skrypt `gorka-popup.js` otwiera Twoją trasę logowania z `?popup=1` w okienku 480 × 720.',
          '`/login` zapisuje w sesji, że to logowanie z okienka, i przekierowuje na GorkaAPI jak zwykle.',
          'Uczeń loguje się i klika „Zezwól” w okienku. GorkaAPI odsyła okienko na Twój `/callback`.',
          '`/callback` robi wszystko jak zwykle (state, wymiana kodu, `/userinfo`, sesja), ale zamiast przekierowania odpowiada małą stroną, która przez `postMessage` mówi Twojej stronie „gotowe” i zamyka okienko.',
          'Twoja strona się przeładowuje. Ciasteczko sesji już jest, bo okienko i strona dzielą ciasteczka.',
        ],
        frontTitle: 'Front: skrypt i przycisk',
        frontIntro:
          'Jeden plik dla każdego stacku, także React i Next.js. Wrzuć go do folderu ze statycznymi plikami i dodaj `data-gorka-popup` do przycisku z sekcji [Przycisk logowania](#button).',
        backTitle: 'Backend: dwie zmiany',
        backIntro:
          'Przykład Express z [Przykładów](#examples) z okienkiem. Zmiany są oznaczone `POPUP`: `/login` zapamiętuje `popup`, a `/callback` w okienku odpowiada stroną zamiast przekierowania.',
        otherIntro:
          'PHP, Python albo Next.js? Te same dwie zmiany: zapisz `popup` obok `state` i `code_verifier`, a w `/callback` zamiast przekierowania odeślij tę stronę z wynikiem w miejscu `RESULT`. Przy anulowaniu (`error=access_denied`) też ją odeślij, z `ok: false`.',
        safeTitle: 'Przez postMessage idzie tylko „gotowe”',
        safe:
          'Nigdy nie wysyłaj tokenów ani profilu przez `postMessage`. Sesję ustawia serwer ciasteczkiem, a wiadomość mówi tylko `ok` albo kod błędu. Wysyłaj ją wyłącznie na swój origin (`window.location.origin`, nigdy `"*"`) i po drugiej stronie sprawdzaj `event.origin`.',
        fallbackTitle: 'Zablokowane okienko, telefon, brak JavaScriptu',
        fallback:
          'Przycisk dalej jest zwykłym linkiem, więc gdy przeglądarka zablokuje okienko, logowanie po prostu idzie w tej samej karcie. Na telefonie okienko otwiera się jako nowa karta i też działa. Jeśli strona, która otworzyła okienko, zniknęła, `/callback` przechodzi na `/` w samym okienku.',
      }),
    },
    {
      id: 'storage',
      title: 'Co zapisywać u siebie',
      kicker: 'baza danych i sekrety',
      blocks: [
        p('GorkaAPI mówi Ci, kim jest uczeń. Wszystko inne (punkty, ustawienia, posty) trzymasz u siebie, w tabeli powiązanej przez `sub`.'),
        table(
          ['Co', 'Zapisać?', 'Dlaczego'],
          ['`sub`', 'Tak, jako unikalny klucz', 'Nigdy się nie zmienia. Username i e-mail mogą.'],
          ['`username`, `displayName`', 'Tak, jako kopię', 'Odświeżaj przy każdym logowaniu.'],
          ['`class`, `class_verified`, `role`, `graduated`', 'Tak, jako kopię', 'Klasa zmienia się we wrześniu. Uprawnienia sprawdzaj na świeżych danych.'],
          ['`email`', 'Tylko jeśli naprawdę wysyłasz maile', 'Mniej danych osobowych, mniej problemów.'],
          ['`access_token`', 'Nie, albo tylko w sesji na serwerze', 'Żyje godzinę. Nigdy w `localStorage`.'],
          ['`refresh_token`', 'Tylko jeśli działasz, gdy ucznia nie ma', 'Na serwerze, najlepiej zaszyfrowany. Rotuje przy każdym użyciu.'],
          ['`id_token`', 'Nie', 'Po zalogowaniu nie jest potrzebny.'],
          ['`client_secret`', 'Tylko w zmiennej środowiskowej', 'Nigdy w repo, nigdy na froncie.'],
          ['Hasło ucznia', 'Nigdy go nie zobaczysz', 'O to właśnie chodzi.'],
        ),
        p('Wzór: jedna tabela `users` z `gorka_sub` jako unikalnym kluczem i upsert przy każdym logowaniu. Nowy uczeń dostaje wiersz, powracający ma odświeżone dane.'),
        storageTabs,
        warn(
          'Nie używaj e-maila ani username jako klucza',
          'Jeśli oprzesz konta na `email` albo `username`, zmiana któregoś z nich zrobi z ucznia nową osobę bez jego danych. `sub` jest stały na zawsze.',
        ),
      ],
    },
    {
      id: 'button',
      title: 'Przycisk logowania',
      kicker: 'gotowy styl i animacje',
      blocks: buttonBlocks({
        intro:
          'Przycisk w stylu GorkaAPI do wklejenia na dowolną stronę: jeden plik CSS, bez JavaScriptu, z animacją przy najechaniu i kliknięciu. Najedź na przyciski niżej, żeby zobaczyć, jak się ruszają.',
        previewCaptions: ['Domyślny', 'Lime', 'Jasny, na ciemne tło', 'Mały, do paska nawigacji', 'Sama ikona'],
        stepsTitle: 'Krok po kroku',
        steps: [
          'Pobierz `gorka-button.css` i `gorka-mark.png` (niżej) i wrzuć je do folderu ze statycznymi plikami, np. `public/`. Możesz też linkować je prosto z `{{ISSUER}}/brand/`.',
          'Dołącz CSS raz, w `<head>` albo w głównym layoucie.',
          'Wklej kod przycisku. `href` to Twoja trasa logowania z [Przykładów](#examples), np. `/login` albo `/api/auth/login`.',
          'Gotowe. Animacje same się wyłączą u osób, które mają w systemie włączone ograniczenie ruchu.',
        ],
        codeIntro: 'Kod przycisku. Warianty łączysz, dopisując klasy obok `gorka-btn`.',
        variantsHead: ['Klasa', 'Kiedy'],
        variants: [
          'Domyślny: ciemny przycisk, magentowy cień. Na jasne strony.',
          'Biały z fioletowym cieniem. Na ciemne albo kolorowe tło.',
          'Limonkowy z fioletowym cieniem. Gdy przycisk ma krzyczeć.',
          'Mniejszy, 44 px wysokości. Do paska nawigacji.',
          'Na całą szerokość. Karty logowania i telefony.',
          'Samo G. Dodaj `aria-label="Zaloguj przez GorkaAPI"`.',
          'Wskakuje przy wczytaniu strony. Najwyżej jeden na stronę.',
        ],
        downloadsTitle: 'Pliki do pobrania',
        downloads: {
          css: 'Cały przycisk ze wszystkimi wariantami i animacjami.',
          mark: 'Literka G, która siedzi w przycisku.',
          logo: 'Pełne logo GorkaAPI, np. do stopki.',
          zip: 'Skill dla agentów AI: instrukcja i wszystkie pliki wyżej.',
          skill: 'Sama instrukcja dla AI, jako jeden plik.',
        },
        aiTitle: 'Dodaj przycisk przez AI',
        aiIntro:
          'Piszesz z Claude Code, Cursorem albo innym agentem? Daj mu skill `gorkaapi-button`. To instrukcja z plikami, z której agent wie, jak wstawić przycisk w tym stylu, podłączyć go do logowania i czego nie robić (np. nie wkładać sekretu do frontu). Chcesz, żeby agent zrobił całe logowanie, a nie tylko przycisk? Weź skill `gorkaapi` z sekcji [Vibecoding z AI](#ai).',
        aiSteps: [
          'Claude Code: rozpakuj `gorkaapi-button.zip` do `.claude/skills/` w projekcie. Potem po prostu napisz „dodaj przycisk logowania GorkaAPI”.',
          'Claude.ai: Ustawienia, potem Możliwości (Capabilities), Skills i wgraj ten sam plik `.zip`.',
          'Inne agenty: pobierz `SKILL.md` do projektu i napisz agentowi, żeby się go trzymał.',
        ],
        rulesTitle: 'Zasady marki',
        rules:
          'Napis zawsze w pełnej wersji: „Zaloguj przez GorkaAPI” albo „Sign in with GorkaAPI”. Nie przefarbowuj, nie rozciągaj i nie przycinaj logo. Przycisk tylko przekierowuje na Twój serwer, a logowanie robi backend.',
      }),
    },
    {
      id: 'ideas',
      title: 'Co możesz z tym zbudować',
      kicker: 'pomysły',
      blocks: [
        p('Kilka rzeczy, które dają same claimy, bez żadnego dodatkowego API:'),
        cards(
          ['Czat albo tablica klasy', 'Filtruj po `class`. Uczeń z `2c` widzi tylko wątki `2c`.'],
          ['Panel dla nauczycieli', '`role === "TEACHER"` odblokowuje zarządzanie. Nie musisz nikogo ręcznie dodawać.'],
          ['Ranking klas', 'Sumuj punkty z Twojej tabeli pogrupowane po `class`.'],
          ['Tylko dla obecnych uczniów', 'Gdy `graduated` jest `true`, pokaż tryb tylko do odczytu albo archiwum.'],
          ['Odznaka z klasą', 'Wyświetl `displayName` i `class` obok posta, bez formularza profilu.'],
          ['Zero rejestracji', 'Nie potrzebujesz formularza, resetu hasła ani maili weryfikacyjnych. Mamy to za Ciebie.'],
        ),
      ],
    },
    {
      id: 'tokens',
      title: 'Tokeny, odświeżanie i wylogowanie',
      kicker: 'po zalogowaniu',
      blocks: [
        p('Tak wygląda odpowiedź z `/token`:'),
        code('POST /token', 'token-response.json'),
        ul(
          '`access_token` ważny 1 godzinę. Wysyłasz go jako `Authorization: Bearer` do `/userinfo`.',
          '`refresh_token` ważny 30 dni i rotowany: każde odświeżenie daje nowy, a stary od razu przestaje działać. Bez `offline_access` w scope jest też związany z sesją ucznia w GorkaAPI: przestaje działać, gdy uczeń się z niej wyloguje, albo 14 dni po tym, jak ostatnio zalogował się przez nią do jakiejkolwiek apki. Jeśli odświeżasz, gdy ucznia nie ma, poproś o `offline_access` razem z `prompt=consent`: bez tego promptu standard każe ten scope pominąć.',
          '`id_token` to podpisany JWT z samym `sub`. Przydaje się, jeśli chcesz sprawdzić podpis (niżej).',
        ),
        p('Większość apek nie potrzebuje refresh tokena: logujesz ucznia, zapisujesz profil w swojej sesji i tyle. Potrzebujesz go tylko, jeśli pytasz `/userinfo` później, gdy ucznia nie ma przy komputerze.'),
        refreshTabs,
        warn(
          'Użycie starego refresh tokena wylogowuje wszystko',
          'Jeśli wyślesz refresh token, który był już użyty, GorkaAPI uzna to za kradzież i unieważni cały grant: nowy refresh token i access token też przestaną działać. Najczęstsza przyczyna to dwa równoległe odświeżenia. Odświeżaj w jednym miejscu i zawsze zapisuj nowy token przed kolejnym użyciem.',
        ),
        h3('Wylogowanie'),
        ol(
          'Usuń swoją sesję (ciasteczko). To wystarcza w 99% apek.',
          'Jeśli trzymasz refresh token, unieważnij go w `/token/revocation` (funkcja `revokeToken` wyżej).',
          'Chcesz wylogować ucznia także z samego GorkaAPI? Wyślij go na `{{ISSUER}}/session/end?client_id=TWOJ_CLIENT_ID`. Zobaczy stronę z potwierdzeniem. Powrót do Twojej apki (`post_logout_redirect_uri`) nie jest jeszcze obsługiwany.',
        ),
      ],
    },
    {
      id: 'idtoken',
      title: 'Weryfikacja id_token',
      kicker: 'opcjonalnie',
      blocks: [
        p('Jeśli pobierasz profil z `/userinfo` po HTTPS ze swojego serwera, nie musisz weryfikować `id_token`. Przyda się, gdy chcesz przekazać tożsamość dalej, np. do innej usługi. Klucze publiczne są pod `/jwks`, algorytm to zawsze `RS256`.'),
        code('Node.js · jose', 'idtoken.mjs'),
        warn(
          'Issuer co do znaku',
          '`iss` w tokenie to dokładnie `{{ISSUER}}`, bez ukośnika na końcu. Inny zapis tego samego adresu sprawi, że poprawne tokeny zostaną odrzucone.',
        ),
      ],
    },
    {
      id: 'endpoints',
      title: 'Endpointy',
      kicker: 'dokumentacja referencyjna',
      blocks: [
        p('Czytaj je z discovery zamiast wpisywać na sztywno. Są tu, żebyś wiedział, czego się spodziewać.'),
        table(
          ['Endpoint', 'Do czego'],
          ['`GET /.well-known/openid-configuration`', 'Discovery. Zacznij tutaj.'],
          ['`GET /authorize`', 'Tu wysyłasz przeglądarkę ucznia.'],
          ['`POST /token`', 'Kod na tokeny, odświeżanie. Tylko z serwera, z Basic auth.'],
          ['`GET /userinfo`', 'Profil ucznia. Nagłówek `Authorization: Bearer`.'],
          ['`GET /jwks`', 'Klucze publiczne do weryfikacji `id_token`.'],
          ['`POST /token/revocation`', 'Unieważnia refresh lub access token.'],
          ['`POST /token/introspection`', 'Sprawdza, czy token jest jeszcze ważny. Działa tylko dla tokenów wydanych twojej aplikacji; dla cudzych odpowiada active: false.'],
          ['`GET /session/end`', 'Wylogowanie z samego GorkaAPI.'],
        ),
        ul(
          'Tylko `response_type=code`, tylko PKCE `S256`, tylko `RS256`.',
          'Uwierzytelnienie klienta: `client_secret_basic` (nagłówek `Authorization: Basic`). ID i sekret zakoduj przez `encodeURIComponent` przed base64, jak w przykładach.',
          'Odpowiedź na callback zawiera też `iss`. Możesz sprawdzić, że równa się `{{ISSUER}}`.',
        ),
      ],
    },
    {
      id: 'limits',
      title: 'Limity i czasy życia',
      kicker: 'liczby',
      blocks: [
        table(
          ['Co', 'Ile'],
          ['`code` z callbacku', '5 minut, jednorazowy'],
          ['`access_token`', '1 godzina'],
          ['`id_token`', '1 godzina'],
          ['`refresh_token`', '30 dni, rotowany przy każdym użyciu'],
          ['Sesja ucznia na GorkaAPI', '14 dni'],
          ['Otwarte żądanie logowania (`/authorize` do callbacku)', '30 minut'],
          ['Redirect URI na apkę', '10'],
          ['Próby logowania', '10 na minutę, 60 na godzinę'],
          ['Maile z kodem przy rejestracji', '1 na minutę i 5 na godzinę na jeden adres; 60 na minutę i 400 na godzinę z jednego adresu IP (cała szkoła wychodzi przez jedno IP, a odrzucone ponowienia go nie obciążają)'],
          ['`POST /token`, `/token/introspection`, `/token/revocation` razem', '300 na minutę, 5000 na godzinę z jednego adresu IP'],
        ),
      ],
    },
    {
      id: 'errors',
      title: 'Typowe błędy',
      kicker: 'i jak je naprawić',
      blocks: [
        table(
          ['Co widzisz', 'Przyczyna', 'Naprawa'],
          ['`invalid_request`: requires PKCE', 'Brak `code_challenge`.', 'Dodaj `code_challenge` i `code_challenge_method=S256`.'],
          ['`invalid_request`: code_challenge_method', 'Wysłałeś `plain`.', 'Wyślij `S256`: base64url z SHA-256 verifiera, nie sam verifier.'],
          ['`invalid_redirect_uri`, strona 400 bez przekierowania', '`redirect_uri` nie zgadza się znak po znaku.', 'Porównaj z panelem: ukośnik na końcu, `http` i `https`, port, `localhost` i `127.0.0.1`.'],
          ['`invalid_grant` na `/token`', 'Kod użyty drugi raz, starszy niż 5 minut, zły `code_verifier` albo inny `redirect_uri` niż na `/authorize`.', 'Każdy kod raz. Wyślij verifier, nie hash. Ten sam `redirect_uri` w obu miejscach.'],
          ['`invalid_grant` przy odświeżaniu', 'Refresh token wygasł, był już użyty albo unieważniony.', 'Zaloguj ucznia ponownie. Zobacz ostrzeżenie o rotacji.'],
          ['`invalid_client` (401) na `/token`', 'Zły `client_id` albo sekret, albo sekret był wymieniony.', 'Sprawdź `.env`. Wysyłaj przez Basic auth.'],
          ['`401 invalid_token` z `/userinfo`', 'Token wygasł albo wysłałeś `id_token` zamiast `access_token`.', 'Wyślij `tokens.access_token`. Po godzinie odśwież.'],
          ['`error=access_denied` w callbacku', 'Uczeń kliknął „Anuluj”.', 'To nie błąd. Pokaż ładny komunikat.'],
          ['„Bad state” po powrocie', 'Ciasteczko z `state` nie wróciło: `SameSite=Strict`, inny host (`localhost` a `127.0.0.1`) albo restart serwera z sesją w pamięci.', 'Użyj `SameSite=Lax` i jednego hosta.'],
          ['Błąd CORS przy `fetch` do `/token`', 'Wymieniasz kod z przeglądarki.', 'Przenieś to na serwer. Przeglądarka nigdy nie woła `/token`.'],
          ['`429 too_many_requests`', 'Przekroczony limit.', 'Przeczytaj nagłówek `Retry-After` i poczekaj.'],
        ),
      ],
    },
    {
      id: 'security',
      title: 'Checklista przed wdrożeniem',
      kicker: 'bezpieczeństwo',
      blocks: [
        ul(
          '`client_secret` tylko w zmiennej środowiskowej, `.env` w `.gitignore`.',
          'Nowy losowy `state` i `code_verifier` przy każdym logowaniu, sprawdzany i usuwany po powrocie.',
          'Wymiana kodu i `/userinfo` tylko z serwera.',
          'Ciasteczko sesji: `HttpOnly`, `SameSite=Lax`, `Secure` na produkcji.',
          'Nowa sesja po zalogowaniu (`session.regenerate`, `session_regenerate_id`).',
          'Konta powiązane przez `sub`, nie e-mail.',
          'Produkcja na `https://`, z produkcyjnym redirect URI dodanym w panelu.',
          'Prosisz tylko o scope, których naprawdę używasz.',
          'Wyświetlając `displayName` w HTML, escapuj go. To tekst wpisany przez ucznia.',
        ),
      ],
    },
    {
      id: 'faq',
      title: 'Pytania',
      kicker: 'faq',
      blocks: [
        h3('Czy mogę pobrać listę wszystkich uczniów albo całej klasy?'),
        p('Nie. Dostajesz tylko dane ucznia, który sam się zalogował i się zgodził. Listę klasy budujesz sam z uczniów, którzy weszli do Twojej apki.'),
        h3('Czy mogę użyć tego w aplikacji mobilnej, bocie Discorda albo grze?'),
        p('Tak, ale przez własny backend, tak jak w przykładzie dla Reacta. Aplikacja otwiera przeglądarkę na Twój serwer, serwer robi logowanie. Sekret nigdy nie trafia do samej aplikacji.'),
        h3('Czy mogę zapisać swoje dane w GorkaAPI?'),
        p('Nie. GorkaAPI zna tylko to, co jest w tabeli claimów. Wszystko inne trzymasz w swojej bazie.'),
        h3('Dlaczego uczeń widzi ekran zgody przy każdej nowej apce?'),
        p('Bo to on decyduje, co udostępnia. Po pierwszej zgodzie kolejne logowania to jedno kliknięcie. Pomijać ten ekran mogą tylko apki prowadzone przez samo GorkaAPI, więc pisz kod tak, jakby ekran pojawiał się zawsze.'),
        h3('Czy to kosztuje?'),
        p('Nie. GorkaAPI jest darmowe i open source, prowadzone przez uczniów.'),
        h3('Coś nie działa?'),
        p('Sprawdź [Typowe błędy](#errors). Wzorcowy klient jest w repo GorkaAPI w `examples/test-client`. Prosząc kogoś o pomoc, podawaj treść błędu i swój `client_id`, nigdy sekret.'),
      ],
    },
  ],
};

const en: DocsPage = {
  title: 'API documentation',
  kicker: 'for developers',
  intro:
    'Everything you need to add a "Sign in with GorkaAPI" button to your app: how it works, ready code in several languages, what you learn about the student and what is worth saving on your side.',
  chips: ['OAuth 2.0 · OpenID Connect', 'PKCE required', 'free and open source'],
  quick: [
    { href: '#start', title: 'Quick start', text: 'A working sign-in in 5 minutes.', img: 'gorka_obj_35.png' },
    { href: '#examples', title: 'Code examples', text: 'Node, React, Next.js, PHP, Python.', img: 'gorka_obj_09.png' },
    { href: '/dev/apps', title: 'Register an app', text: 'Get a `client_id` and a secret.', img: 'gorka_obj_04.png' },
    { href: '#data', title: 'What you get', text: 'Name, class, role, email.', img: 'gorka_obj_07.png' },
    { href: '#storage', title: 'What to save', text: 'A `users` table, upserted by `sub`.', img: 'gorka_obj_12.png' },
    { href: '#errors', title: 'Common errors', text: 'What an error means and how to fix it.', img: 'gorka_obj_43.png' },
  ],
  langsLabel: 'Jump to an example',
  groups: [
    { title: 'Start here', ids: ['start', 'ai', 'flow', 'register'] },
    { title: 'Integration', ids: ['data', 'examples', 'button', 'popup', 'storage', 'tokens', 'idtoken'] },
    { title: 'Reference', ids: ['endpoints', 'limits', 'errors'] },
    { title: 'More', ids: ['security', 'ideas', 'faq'] },
  ],
  sections: [
    {
      id: 'start',
      title: 'Quick start',
      kicker: 'in 5 minutes',
      blocks: [
        ol(
          'Sign in and open [Your apps](/dev/apps).',
          'Register an app: a name and a redirect URI, for example `http://localhost:3001/callback`.',
          'Copy `client_id` and `client_secret` into a `.env` file. You see the secret exactly once.',
          'Pick your language under [Examples](#examples), paste the code and run it.',
          'Press "Sign in with GorkaAPI". When you come back you have the student\'s name, class and email.',
        ),
        p('This is the whole flow in plain HTTP. Every library and every example below does exactly this:'),
        code('HTTP · curl', 'quickstart.sh'),
        p('And this is what `/userinfo` answers:'),
        code('GET /userinfo', 'userinfo.json'),
      ],
    },
    {
      id: 'ai',
      title: 'Build it with AI',
      kicker: 'a skill for Claude and other agents',
      blocks: aiBlocks({
        intro:
          'Building your app with Claude, Cursor, Lovable or another AI? You do not have to read all of these docs. Give your agent the `gorkaapi` skill: instructions and tested code for every language, so it wires up the sign-in safely instead of guessing OAuth from memory.',
        promptTitle: 'Fastest: copy the prompt',
        promptIntro:
          'Click the box and all of it gets selected. Copy it (Ctrl+C, Cmd+C on a Mac) and paste it to your agent. It works anywhere the agent can open a link: Claude Code, Claude.ai, Cursor, Codex, Copilot.',
        promptHint: 'click to select',
        prompt: [
          'Add "Sign in with GorkaAPI" (the school\'s OpenID Connect login) to my app.',
          '',
          'First read the skill at {{ISSUER}}/brand/gorkaapi/SKILL.md and follow it exactly. It points to tested code for every stack. Do not write OAuth from memory.',
          '',
          'Before you start:',
          '1. Check what the project is built with and pick the matching example.',
          '2. Tell me the exact redirect URIs to register at {{ISSUER}}/dev/apps.',
          '3. I will put client_id and client_secret into .env myself. Do not ask me for them in the chat.',
          '',
          'When you are done, go through the checklist at the end of the skill.',
        ].join('\n'),
        installTitle: 'Or install the skill for good',
        installIntro:
          'The skill is a folder with the instructions, code for Node, React, Next.js, PHP and Python, and the button files. Install it once and the agent reaches for it by itself whenever you ask for GorkaAPI sign-in. It needs no internet for that.',
        tabs: {
          claudeCode:
            'Unzip `gorkaapi.zip` into `.claude/skills/` in your project, or into `~/.claude/skills/` for every project. On Windows you can simply extract it in Explorer. Then ask "add sign in with GorkaAPI".',
          claudeApp:
            'Download `gorkaapi.zip` (below). In Claude open Settings, then Capabilities, the Skills section, and upload the file. The skill works in chats on claude.ai and in the Claude desktop app.',
          agents:
            'These agents read an `AGENTS.md` file in the root of the project. Unzip the skill next to it and add one line to `AGENTS.md` that tells them to use it:',
          builders:
            'These tools do not install skills, but they have a place for standing project knowledge (Knowledge, Project instructions or Rules). Paste the contents of [SKILL.md](/brand/gorkaapi/SKILL.md) there, and use the prompt above in the chat. The sign-in needs a backend: a Supabase Edge Function in Lovable, a Next.js API route or a Node server in v0 and Bolt. The redirect URI is the address the app really runs at, with `https://`.',
        },
        downloadsTitle: 'Skill files',
        downloads: {
          zip: 'The whole skill: instructions, code for every language and the button.',
          skill: 'Just the instructions, as one file to paste.',
        },
        whatTitle: 'What the agent will do',
        what: [
          'Check what your project is built with and take the tested code for that language.',
          'Tell you the redirect URIs to enter in [Your apps](/dev/apps).',
          'Add server routes for sign-in, the callback and sign-out, with `state` and PKCE.',
          'Save students in your database by `sub` and add the "Sign in with GorkaAPI" button.',
          'Finish by going through the security checklist.',
        ],
        secretTitle: 'Do not paste the secret into the chat',
        secret:
          'Put `client_secret` into `.env` yourself. Do not send it to the agent in a message, and do not let it go into code or into variables prefixed `NEXT_PUBLIC_` or `VITE_`, which end up in the browser. If the secret leaks, press "Rotate secret" in [Your apps](/dev/apps).',
        reviewTitle: 'Check the agent\'s work',
        review:
          'AI writes fast, not always well. Before real people use your app, go through the [deployment checklist](#security) and click through the whole sign-in yourself, including "Cancel" on the consent screen.',
      }),
    },
    {
      id: 'flow',
      title: 'How it works',
      kicker: 'authorization code + PKCE',
      blocks: [
        p('It is the same mechanism as "Sign in with Google". Your app never sees the student\'s password, only what the student agreed to share.'),
        ol(
          'Your app redirects the student\'s browser to `/authorize` with `client_id`, `redirect_uri`, `scope`, `state` and `code_challenge`.',
          'The student signs in to GorkaAPI (if they are not already) and presses "Allow" on the consent screen.',
          'GorkaAPI sends them back to your `redirect_uri` with a one-time `code` and your `state`.',
          'Your server swaps the `code` for tokens at `/token`, sending the `client_secret` and the `code_verifier`.',
          'Your server calls `/userinfo` with the `access_token` and gets the student\'s profile.',
        ),
        h3('Three things make it safe'),
        ul(
          '`state`: a random string you save before the redirect and compare when the student comes back. Without it, someone can plant their own code in a victim\'s browser.',
          'PKCE: a random `code_verifier` stays with you, and only its SHA-256 hash (`code_challenge`) goes to `/authorize`. A stolen `code` is useless without it. GorkaAPI rejects any request without a `code_challenge`, and only `S256` is accepted, never `plain`.',
          '`client_secret` stays on the server. The code exchange (step 4) is always server to server.',
        ),
        warn(
          'Never do step 4 in the browser',
          'If the secret ends up in front-end JavaScript, in a mobile app or in a repo, anyone can read it and pretend to be your app. That is why even the React example has a small backend.',
        ),
        info(
          'A "Create account" button in your app',
          'Add `screen=register` to `/authorize`. The GorkaAPI page then leads with creating an account and a link to the [step-by-step help](/pomoc), with the sign-in form folded underneath. Without the parameter, nothing changes.',
        ),
      ],
    },
    {
      id: 'register',
      title: 'Registering your app',
      kicker: 'developer panel',
      blocks: [
        ol(
          'Sign in to [GorkaAPI](/login) with your school account.',
          'Open [Your apps](/dev/apps).',
          'Enter a name, optionally a logo URL, and your redirect URIs, one per line.',
          'Press "Register app" and copy the `client_secret` straight away. We only keep its hash, so nobody, us included, can read it later. Lost it? Press "Rotate secret" and update your `.env`.',
        ),
        code('.env', 'env'),
        h3('Rules for redirect URIs'),
        ul(
          'Compared character by character. `https://your-app.example/callback` and `https://your-app.example/callback/` are two different URIs.',
          'No wildcards (`*`), no `#fragment`.',
          '`http://` only on `localhost`, `127.0.0.1` and local network addresses (`192.168.x.x`, `10.x.x.x`, `172.16.x.x` to `172.31.x.x`), such as `http://192.168.1.20:3000/callback`, to test your app from a phone on the same Wi-Fi. Public addresses and domains must be `https://`.',
          'Up to 10 per app. Register your local and your production URI right away.',
          '`localhost` and `127.0.0.1` are different hosts (with different cookies). Pick one and stick to it.',
        ),
        h3('The same from a terminal'),
        code('POST /dev/apps', 'devapps.sh'),
        table(
          ['Method', 'Path', 'What it does'],
          ['`GET`', '`/dev/apps`', 'Lists your apps. Never returns a secret.'],
          ['`POST`', '`/dev/apps`', 'Registers an app, the secret is in the answer once.'],
          ['`PATCH`', '`/dev/apps/:id`', 'Changes `name`, `logoUrl` or `redirectUris`.'],
          ['`POST`', '`/dev/apps/:id/rotate-secret`', 'New secret. The old one stops working at once.'],
          ['`DELETE`', '`/dev/apps/:id`', 'Deletes the app.'],
        ),
        info(
          'One app, one client',
          'Do not share a `client_id` between two projects. Give each its own, so the consent screen shows the right name and rotating one secret does not break the other app.',
        ),
      ],
    },
    {
      id: 'data',
      title: 'What you learn about the student',
      kicker: 'scopes and claims',
      blocks: [
        p('`scope` says what you are asking for. Every scope is one more line on the consent screen, so ask for the minimum. `openid` is always required.'),
        table(
          ['Scope', 'Claims in /userinfo', 'The student sees'],
          ['`openid`', '`sub`', 'That it is them, under an anonymous account number'],
          ['`profile`', '`username`, `displayName`', 'Their username and display name'],
          ['`email`', '`email`, `email_verified`', 'Their school email'],
          ['`class`', '`class`, `class_verified`, `role`, `graduated`', 'Their class, whether Librus confirmed it, role at school and whether they graduated'],
          ['`offline_access`', 'none', 'That the app can stay signed in without asking every time'],
        ),
        table(
          ['Claim', 'Type', 'Notes'],
          ['`sub`', 'string (UUID)', 'The stable id. Build your database on this.'],
          ['`username`', 'string', 'Unique, lowercase. Treat it as a label, not a key.'],
          ['`displayName`', 'string', 'Free text, e.g. "Jan Przykładowy". For display.'],
          ['`email`', 'string', 'The school address, normalised. Missing altogether when the student made the account through Librus and has not added an address, so do not require it.'],
          ['`email_verified`', 'boolean', '`true` whenever there is an `email`, since an unverified one cannot be added. Check it anyway.'],
          ['`class`', 'string or `null`', 'E.g. `"2c"`. Can be empty. Changes every year.'],
          ['`class_verified`', 'boolean', '`true` when Librus confirmed the class this school year. `false` means the student typed it in.'],
          ['`role`', '`STUDENT` · `TEACHER` · `ADMIN`', 'For permissions in your app.'],
          ['`graduated`', 'boolean', '`true` once the student has left school.'],
        ),
        info(
          'The profile is in /userinfo, not in the id_token',
          'The `id_token` holds only `sub`, `iss`, `aud`, `iat` and `exp`. Always take names, class and email from `/userinfo`.',
        ),
      ],
    },
    {
      id: 'examples',
      title: 'Examples',
      kicker: 'ready code',
      blocks: [
        p('Each example is a complete, working app: a sign-in button, the callback, the code exchange, `/userinfo` and sign-out. Every one of them was tested with a full sign-in. No OAuth libraries, so you can see every step.'),
        ...exampleBlocks({
          node: 'Express with `express-session`. The shortest route to a working sign-in.',
          react:
            'React runs in the browser, so it cannot hold a secret. A small Express server does the sign-in and React only asks `/api/me`. Vite proxies `/api` to that server, so everything is one origin and the cookie just works. Tokens never reach the browser.',
          next: 'App Router route handlers. The state and verifier ride in a signed cookie for 10 minutes. After sign-in the browser gets only a random session id and the profile stays on the server, so the student cannot read it and signing out really ends the session. Redirect URI: `http://localhost:3000/api/auth/callback`.',
          php: 'Plain PHP 8 with the curl extension, no Composer, no framework. One file. Works on XAMPP and ordinary hosting too.',
          python: 'Flask and `requests`. Note that Flask\'s default session is a signed (not encrypted) cookie, so do not keep tokens in it.',
        }),
        info(
          'Prefer a library?',
          'GorkaAPI is standard OpenID Connect, so any OIDC library with PKCE support works: `openid-client` (Node), `league/oauth2-client` (PHP), `Authlib` (Python). Give it the issuer `{{ISSUER}}` and turn on PKCE `S256`. Read the profile from `/userinfo`.',
        ),
      ],
    },
    {
      id: 'popup',
      title: 'Sign-in in a popup',
      kicker: 'a small window, like Google',
      blocks: popupBlocks({
        intro:
          'Instead of leaving your page, the student signs in in a small window, the way "Sign in with Google" works. Your page stays open; after sign-in the window closes by itself and your page reloads with the student signed in. It goes on top of any of the [Examples](#examples): the redirect URI stays the same and nothing has to be registered again.',
        howTitle: 'How it works',
        how: [
          'The button carries `data-gorka-popup`. The `gorka-popup.js` script opens your sign-in route with `?popup=1` in a 480 × 720 window.',
          '`/login` notes in the session that this sign-in runs in a popup, then redirects to GorkaAPI as usual.',
          'The student signs in and presses "Allow" in the window. GorkaAPI sends the window back to your `/callback`.',
          '`/callback` does everything as usual (state, code exchange, `/userinfo`, session), but instead of redirecting it answers with a small page that tells your page "done" through `postMessage` and closes the window.',
          'Your page reloads. The session cookie is already there, because the window and the page share cookies.',
        ],
        frontTitle: 'Front end: script and button',
        frontIntro:
          'One file for every stack, React and Next.js included. Put it in your static folder and add `data-gorka-popup` to the button from [The sign-in button](#button).',
        backTitle: 'Back end: two changes',
        backIntro:
          'The Express example from [Examples](#examples) with the popup. The changes are marked `POPUP`: `/login` remembers `popup`, and `/callback` answers the popup with a page instead of a redirect.',
        otherIntro:
          'PHP, Python or Next.js? The same two changes: save `popup` next to `state` and `code_verifier`, and in `/callback` send this page with the result in place of `RESULT` instead of redirecting. Send it on cancel (`error=access_denied`) too, with `ok: false`.',
        safeTitle: 'Only "done" goes through postMessage',
        safe:
          'Never send tokens or the profile through `postMessage`. The server sets the session with a cookie, and the message only says `ok` or an error code. Post it to your own origin only (`window.location.origin`, never `"*"`) and check `event.origin` on the other side.',
        fallbackTitle: 'Blocked popup, phones, no JavaScript',
        fallback:
          'The button is still an ordinary link, so when the browser blocks the window the sign-in simply runs in the same tab. On a phone the window opens as a new tab and works too. If the page that opened it is gone, `/callback` moves on to `/` in the window itself.',
      }),
    },
    {
      id: 'storage',
      title: 'What to save on your side',
      kicker: 'database and secrets',
      blocks: [
        p('GorkaAPI tells you who the student is. Everything else (points, settings, posts) lives in your own database, in a table linked by `sub`.'),
        table(
          ['What', 'Save it?', 'Why'],
          ['`sub`', 'Yes, as a unique key', 'It never changes. Username and email can.'],
          ['`username`, `displayName`', 'Yes, as a copy', 'Refresh it on every sign-in.'],
          ['`class`, `class_verified`, `role`, `graduated`', 'Yes, as a copy', 'The class changes in September. Check permissions against fresh data.'],
          ['`email`', 'Only if you really send email', 'Less personal data, fewer problems.'],
          ['`access_token`', 'No, or only in a server-side session', 'It lives one hour. Never in `localStorage`.'],
          ['`refresh_token`', 'Only if you act while the student is away', 'On the server, ideally encrypted. It rotates on every use.'],
          ['`id_token`', 'No', 'Not needed once the student is signed in.'],
          ['`client_secret`', 'Only in an environment variable', 'Never in the repo, never in the front end.'],
          ['The student\'s password', 'You never see it', 'That is the whole point.'],
        ),
        p('The pattern: one `users` table with `gorka_sub` as a unique key, and an upsert on every sign-in. A new student gets a row, a returning one gets fresh data.'),
        storageTabs,
        warn(
          'Do not key on email or username',
          'If your accounts hang off `email` or `username`, a change to either turns the student into a new person with none of their data. `sub` is fixed forever.',
        ),
      ],
    },
    {
      id: 'button',
      title: 'The sign-in button',
      kicker: 'ready-made style and motion',
      blocks: buttonBlocks({
        intro:
          'The GorkaAPI button, ready to paste into any page: one CSS file, no JavaScript, with motion on hover and on press. Hover over the buttons below to see them move.',
        previewCaptions: ['Default', 'Lime', 'Light, for dark pages', 'Small, for a navbar', 'Icon only'],
        stepsTitle: 'Step by step',
        steps: [
          'Download `gorka-button.css` and `gorka-mark.png` (below) into your static folder, such as `public/`. Or link them straight from `{{ISSUER}}/brand/`.',
          'Load the CSS once, in `<head>` or your root layout.',
          'Paste the button. `href` is your own sign-in route from the [Examples](#examples), such as `/login` or `/api/auth/login`.',
          'Done. The motion switches itself off for anyone who asks their system for less of it.',
        ],
        codeIntro: 'The button. Combine variants by adding classes next to `gorka-btn`.',
        variantsHead: ['Class', 'When'],
        variants: [
          'Default: an ink button with a magenta shadow. For light pages.',
          'White with a purple shadow. For dark or colourful backgrounds.',
          'Lime with a purple shadow. When the button has to shout.',
          'Smaller, 44px tall. For a navbar.',
          'Full width. Sign-in cards and phones.',
          'Just the G. Add `aria-label="Sign in with GorkaAPI"`.',
          'Pops in when the page loads. One per page at most.',
        ],
        downloadsTitle: 'Downloads',
        downloads: {
          css: 'The whole button, with every variant and animation.',
          mark: 'The G that sits inside the button.',
          logo: 'The full GorkaAPI logo, for a footer.',
          zip: 'A skill for AI agents: the instructions and every file above.',
          skill: 'Just the instructions for the AI, as one file.',
        },
        aiTitle: 'Add it with AI',
        aiIntro:
          'Coding with Claude Code, Cursor or another agent? Give it the `gorkaapi-button` skill. It is a set of instructions plus the files, so the agent knows how to place the button in this style, wire it to sign-in, and what not to do (like putting the secret in the front end). Want the agent to build the whole sign-in, not just the button? Use the `gorkaapi` skill from [Build it with AI](#ai).',
        aiSteps: [
          'Claude Code: unzip `gorkaapi-button.zip` into `.claude/skills/` in your project. Then just ask it to "add a GorkaAPI sign-in button".',
          'Claude.ai: Settings, then Capabilities, Skills, and upload the same `.zip`.',
          'Other agents: download `SKILL.md` into your project and tell the agent to follow it.',
        ],
        rulesTitle: 'Brand rules',
        rules:
          'Always the full label: "Sign in with GorkaAPI" or "Zaloguj przez GorkaAPI". Do not recolour, stretch or crop the logo. The button only sends people to your server; your backend does the sign-in.',
      }),
    },
    {
      id: 'ideas',
      title: 'What you can build with it',
      kicker: 'ideas',
      blocks: [
        p('A few things the claims give you on their own, with no extra API:'),
        cards(
          ['A class chat or board', 'Filter on `class`. A student in `2c` only sees the `2c` threads.'],
          ['A teacher panel', '`role === "TEACHER"` unlocks management. Nobody has to be added by hand.'],
          ['A class leaderboard', 'Sum points from your own table, grouped by `class`.'],
          ['Current students only', 'When `graduated` is `true`, show a read-only mode or an archive.'],
          ['A class badge', 'Show `displayName` and `class` next to a post, with no profile form.'],
          ['Zero sign-up', 'No registration form, no password reset, no verification email. We already did that.'],
        ),
      ],
    },
    {
      id: 'tokens',
      title: 'Tokens, refreshing and signing out',
      kicker: 'after sign-in',
      blocks: [
        p('This is what `/token` answers:'),
        code('POST /token', 'token-response.json'),
        ul(
          '`access_token` is valid for 1 hour. Send it as `Authorization: Bearer` to `/userinfo`.',
          '`refresh_token` is valid for 30 days and rotates: every refresh gives you a new one and the old one stops working at once. Without `offline_access` in the scope it is also tied to the student\'s GorkaAPI session: it stops when they sign out of GorkaAPI, or 14 days after they last signed in to any app through it. If you refresh while the student is away, ask for `offline_access` together with `prompt=consent`: without that prompt the standard has the scope dropped.',
          '`id_token` is a signed JWT holding just `sub`. Useful if you want to check the signature (below).',
        ),
        p('Most apps never need the refresh token: sign the student in, keep the profile in your session, done. You only need it if you call `/userinfo` later, while the student is not at the keyboard.'),
        refreshTabs,
        warn(
          'Reusing an old refresh token signs everything out',
          'If you send a refresh token that was already used, GorkaAPI treats it as theft and revokes the whole grant: the new refresh token and access token stop working too. The usual cause is two refreshes running in parallel. Refresh in one place and always save the new token before the next use.',
        ),
        h3('Signing out'),
        ol(
          'Delete your own session (the cookie). That is enough for 99% of apps.',
          'If you keep a refresh token, revoke it at `/token/revocation` (the `revokeToken` function above).',
          'Want to sign the student out of GorkaAPI itself too? Send them to `{{ISSUER}}/session/end?client_id=YOUR_CLIENT_ID`. They get a confirmation page. Coming back to your app (`post_logout_redirect_uri`) is not supported yet.',
        ),
      ],
    },
    {
      id: 'idtoken',
      title: 'Verifying the id_token',
      kicker: 'optional',
      blocks: [
        p('If you fetch the profile from `/userinfo` over HTTPS from your server, you do not need to verify the `id_token`. It helps when you want to pass the identity on, for example to another service. The public keys are at `/jwks` and the algorithm is always `RS256`.'),
        code('Node.js · jose', 'idtoken.mjs'),
        warn(
          'The issuer, character for character',
          '`iss` in the token is exactly `{{ISSUER}}`, with no trailing slash. Any other spelling of the same address makes perfectly good tokens fail.',
        ),
      ],
    },
    {
      id: 'endpoints',
      title: 'Endpoints',
      kicker: 'reference',
      blocks: [
        p('Read them from discovery instead of hardcoding them. They are listed here so you know what to expect.'),
        table(
          ['Endpoint', 'What for'],
          ['`GET /.well-known/openid-configuration`', 'Discovery. Start here.'],
          ['`GET /authorize`', 'Where you send the student\'s browser.'],
          ['`POST /token`', 'Code to tokens, refreshing. Server only, with Basic auth.'],
          ['`GET /userinfo`', 'The student\'s profile. `Authorization: Bearer` header.'],
          ['`GET /jwks`', 'Public keys for verifying the `id_token`.'],
          ['`POST /token/revocation`', 'Revokes a refresh or access token.'],
          ['`POST /token/introspection`', 'Checks whether a token is still valid. Works only for tokens issued to your own app; any other token answers active: false.'],
          ['`GET /session/end`', 'Signs the student out of GorkaAPI itself.'],
        ),
        ul(
          'Only `response_type=code`, only PKCE `S256`, only `RS256`.',
          'Client authentication: `client_secret_basic` (an `Authorization: Basic` header). Run the id and secret through `encodeURIComponent` before base64, as the examples do.',
          'The callback also carries `iss`. You can check that it equals `{{ISSUER}}`.',
        ),
      ],
    },
    {
      id: 'limits',
      title: 'Limits and lifetimes',
      kicker: 'numbers',
      blocks: [
        table(
          ['What', 'How much'],
          ['`code` from the callback', '5 minutes, single use'],
          ['`access_token`', '1 hour'],
          ['`id_token`', '1 hour'],
          ['`refresh_token`', '30 days, rotated on every use'],
          ['The student\'s session on GorkaAPI', '14 days'],
          ['An open sign-in request (`/authorize` to callback)', '30 minutes'],
          ['Redirect URIs per app', '10'],
          ['Sign-in attempts', '10 a minute, 60 an hour'],
          ['Sign-up code emails', '1 a minute and 5 an hour per address; 60 a minute and 400 an hour per IP address (the whole school shares one IP, and refused resends do not count against it)'],
          ['`POST /token`, `/token/introspection`, `/token/revocation` together', '300 a minute, 5000 an hour per IP address'],
        ),
      ],
    },
    {
      id: 'errors',
      title: 'Common errors',
      kicker: 'and how to fix them',
      blocks: [
        table(
          ['What you see', 'Cause', 'Fix'],
          ['`invalid_request`: requires PKCE', 'No `code_challenge`.', 'Add `code_challenge` and `code_challenge_method=S256`.'],
          ['`invalid_request`: code_challenge_method', 'You sent `plain`.', 'Send `S256`: base64url of the SHA-256 of the verifier, not the verifier itself.'],
          ['`invalid_redirect_uri`, a 400 page with no redirect', 'The `redirect_uri` does not match character for character.', 'Compare with the panel: trailing slash, `http` vs `https`, port, `localhost` vs `127.0.0.1`.'],
          ['`invalid_grant` at `/token`', 'The code was used twice, is older than 5 minutes, the `code_verifier` is wrong, or the `redirect_uri` differs from the one on `/authorize`.', 'Use each code once. Send the verifier, not the hash. The same `redirect_uri` in both places.'],
          ['`invalid_grant` when refreshing', 'The refresh token expired, was already used, or was revoked.', 'Sign the student in again. See the rotation warning.'],
          ['`invalid_client` (401) at `/token`', 'Wrong `client_id` or secret, or the secret was rotated.', 'Check your `.env`. Send them with Basic auth.'],
          ['`401 invalid_token` from `/userinfo`', 'The token expired, or you sent the `id_token` instead of the `access_token`.', 'Send `tokens.access_token`. Refresh after an hour.'],
          ['`error=access_denied` on the callback', 'The student pressed "Cancel".', 'Not a bug. Show a friendly message.'],
          ['"Bad state" on the way back', 'The cookie holding `state` did not come back: `SameSite=Strict`, a different host (`localhost` vs `127.0.0.1`), or a restart of a server with in-memory sessions.', 'Use `SameSite=Lax` and one host.'],
          ['A CORS error on `fetch` to `/token`', 'You are exchanging the code in the browser.', 'Move it to your server. The browser never calls `/token`.'],
          ['`429 too_many_requests`', 'A rate limit was hit.', 'Read the `Retry-After` header and wait.'],
        ),
      ],
    },
    {
      id: 'security',
      title: 'Checklist before you ship',
      kicker: 'security',
      blocks: [
        ul(
          '`client_secret` only in an environment variable, `.env` in `.gitignore`.',
          'A fresh random `state` and `code_verifier` for every sign-in, checked and thrown away on the way back.',
          'The code exchange and `/userinfo` only from your server.',
          'Session cookie: `HttpOnly`, `SameSite=Lax`, `Secure` in production.',
          'A new session after sign-in (`session.regenerate`, `session_regenerate_id`).',
          'Accounts linked by `sub`, not by email.',
          'Production on `https://`, with the production redirect URI added in the panel.',
          'Only the scopes you actually use.',
          'Escape `displayName` when you put it in HTML. It is text a student typed.',
        ),
      ],
    },
    {
      id: 'faq',
      title: 'Questions',
      kicker: 'faq',
      blocks: [
        h3('Can I get a list of every student, or of a whole class?'),
        p('No. You only get the student who signed in and agreed. Build your class lists from the students who used your app.'),
        h3('Can I use it in a mobile app, a Discord bot or a game?'),
        p('Yes, through a backend of your own, like the React example. The app opens a browser on your server and the server does the sign-in. The secret never ends up in the app itself.'),
        h3('Can I store my own data in GorkaAPI?'),
        p('No. GorkaAPI only knows what is in the claims table. Everything else lives in your database.'),
        h3('Why does the student see a consent screen for every new app?'),
        p('Because they decide what to share. After the first approval, signing in is one click. Only apps run by GorkaAPI itself may skip the screen, so write your code as if it always appears.'),
        h3('Does it cost anything?'),
        p('No. GorkaAPI is free and open source, run by students.'),
        h3('Something is not working?'),
        p('Check [Common errors](#errors). The reference client is in the GorkaAPI repo under `examples/test-client`. When you ask someone for help, share the error text and your `client_id`, never the secret.'),
      ],
    },
  ],
};

export const DOCS: Record<Lang, DocsPage> = { pl, en };

/** The page in one language, with {{ISSUER}} filled in everywhere. */
export const docsPage = (lang: Lang, issuer: string): DocsPage => {
  const fill = (text: string): string => text.split('{{ISSUER}}').join(issuer);
  const page = DOCS[lang];
  return JSON.parse(JSON.stringify(page), (_key, value: unknown) =>
    typeof value === 'string' ? fill(value) : value,
  ) as DocsPage;
};

/** The contents of one sample file, with {{ISSUER}} filled in. */
export const sampleCode = (name: SampleName, issuer: string): string =>
  (samples().get(name) ?? '').split('{{ISSUER}}').join(issuer);

/** The same, coloured and escaped, ready for <%- %>. */
export const sampleHtml = (name: SampleName, issuer: string): string =>
  highlight(sampleCode(name, issuer), langOf(name));

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/**
 * Only links this document actually uses: a page on this site, an anchor on
 * this page, or an https URL. Anything else is printed as plain text.
 */
const safeHref = (href: string): boolean =>
  (href.startsWith('/') && !href.startsWith('//')) || href.startsWith('#') || href.startsWith('https://');

/** Prose with its inline markup turned into escaped HTML, for <%- %>. */
export const renderInline = (source: string): string =>
  inline(source)
    .map((segment) => {
      if (segment.kind === 'code') return `<code>${escapeHtml(segment.text)}</code>`;
      if (segment.kind === 'link' && safeHref(segment.href)) {
        return `<a href="${escapeHtml(segment.href)}">${escapeHtml(segment.text)}</a>`;
      }
      return escapeHtml(segment.text);
    })
    .join('');

/** Sections in sidebar order, which is the order the page reads in. */
export const orderedSections = (page: DocsPage): DocsSection[] =>
  page.groups.flatMap((group) =>
    group.ids.map((id) => {
      const section = page.sections.find((candidate) => candidate.id === id);
      if (!section) throw new Error(`docs group names a missing section: ${id}`);
      return section;
    }),
  );

/** The sub-headings with an id inside a section, for the sidebar. */
export const subheadings = (section: DocsSection): Array<{ id: string; text: string }> =>
  section.blocks.flatMap((block) => (block.kind === 'h3' && block.id ? [{ id: block.id, text: block.text }] : []));

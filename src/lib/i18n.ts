/**
 * Two languages, Polish first. The students are Polish and the design is
 * written in Polish, so `pl` is the default and `en` is the fallback for
 * anything a translator has not reached yet.
 *
 * HTML is localised. The JSON API is not: it answers developers, and the
 * integration docs are written in English.
 */

export const LANGUAGES = ['pl', 'en'] as const;
export type Lang = (typeof LANGUAGES)[number];
export const DEFAULT_LANG: Lang = 'pl';
export const LANG_COOKIE = 'gorka_lang';

export const isLang = (value: unknown): value is Lang =>
  typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value);

type Dict = Record<string, string>;

const pl: Dict = {
  // chrome
  'brand.tagline': 'jeden login do wszystkich szkolnych apek',
  'meta.description':
    'Jedno konto do wszystkich aplikacji zbudowanych przez uczniów w szkole. Weryfikujesz się raz szkolnym mailem. Open source, bez reklam.',
  'meta.imageAlt': 'GorkaAPI — jedno konto, cała szkoła',
  'footer.tag': 'open source · przez uczniów, dla uczniów',
  'lang.pl': 'polski',
  'lang.en': 'english',
  'lang.switchTo': 'English',
  'nav.how': 'Jak działa',
  'nav.dev': 'Dla devów',
  'nav.signin': 'Zaloguj',
  'nav.docs': 'Dokumentacja',
  'common.back': 'Wróć',
  'common.backToSignIn': 'Wróć do logowania',
  // Szkolne adresy mają postać nazwisko.imie@domena, a domenę dopisuje serwer.
  'email.placeholder': 'nazwisko.imie',

  // landing
  'landing.title': 'GorkaAPI — jedno konto, cała szkoła',
  'landing.badge': 'Jedno logowanie do wszystkich uczniowskich apek',
  'landing.headline1': 'Jedno konto.',
  'landing.headline2': 'Cała szkoła.',
  'landing.lede':
    'Weryfikujesz się raz szkolnym mailem. Potem wchodzisz do każdej apki zbudowanej przez uczniów jednym kliknięciem. Open source, bez reklam, prowadzone przez uczniów.',
  'landing.ctaPrimary': 'Zaloguj się',
  'landing.ctaSecondary': 'Podłącz swoją apkę',
  'landing.meta': 'open source · prowadzone przez uczniów, dla uczniów',
  'landing.marquee1': 'jedno konto',
  'landing.marquee2': 'cała szkoła',
  'landing.marquee3': 'open source',
  'landing.marquee4': 'zero reklam',
  'landing.marquee5': 'imię + klasa',
  'landing.marquee6': '30 dni sesji',

  'landing.step1.kicker': '01 · weryfikacja',
  'landing.step1.title': 'Szkolny mail, jeden raz',
  'landing.step1.body': 'Kod z maila potwierdza, że jesteś uczniem. Tyle.',
  'landing.step2.kicker': '02 · zgoda',
  'landing.step2.title': 'Ty decydujesz, co widzi apka',
  'landing.step2.body': 'Sam wybierasz zakres. Nigdy hasło.',
  'landing.step3.kicker': '03 · gotowe',
  'landing.step3.title': 'Jeden przycisk w każdej apce',
  'landing.step3.body': 'Cofniesz dostęp kiedy chcesz.',

  'landing.dev.kicker': 'dla developerów',
  'landing.dev.title': 'Budujesz apkę dla szkoły?',
  'landing.dev.body':
    'Wklej przycisk, dostań nazwę i klasę zalogowanego ucznia. Bez własnej bazy haseł, bez formularza rejestracji, bez spamu.',
  'landing.dev.chip1': 'OAuth 2.0 · OIDC',
  'landing.dev.chip2': 'PKCE wymagane',
  'landing.dev.chip3': 'darmowe',
  'landing.dev.cta': 'Zarejestruj apkę',
  'landing.dev.docs': 'Czytaj dokumentację',
  'landing.dev.snippetLabel': 'discovery',

  // login
  'login.title': 'Zaloguj się',
  'login.titleTo': 'Zaloguj się do {app}',
  'login.kicker': 'zaloguj się szkolnym kontem',
  'login.identifier': 'Nazwa użytkownika lub szkolny e-mail',
  'login.password': 'Hasło',
  'login.submit': 'Zaloguj się',
  'login.forgot': 'Nie pamiętasz hasła?',
  'login.create': 'Załóż konto',

  // register
  'register.headKicker': 'nowe konto',
  'register.step': 'krok {n} z 3',
  'register.email.kicker': 'szkolny e-mail',
  'register.email.title': 'Twój szkolny e-mail',
  'register.email.help':
    'Musi kończyć się na {domains}. Żaden inny adres nie zadziała i nic nie wysyłamy nigdzie indziej.',
  'register.email.helpOne':
    'Wpisz tylko część przed @, czyli nazwisko.imie. Resztę, {domain}, dopisujemy za Ciebie. Nic nie wysyłamy pod inny adres.',
  'register.email.label': 'Szkolny e-mail',
  'register.email.submit': 'Wyślij mi kod',
  'register.email.have': 'Masz już konto?',

  'register.code.headKicker': 'sprawdź maila',
  'register.code.kicker': 'kod weryfikacyjny',
  'register.code.title': 'Wpisz kod',
  'register.code.sentTo': 'Wysłaliśmy sześciocyfrowy kod na {email}. Jest ważny 10 minut.',
  'register.code.mailbox':
    'Nie szukaj w prywatnej skrzynce. Kod poszedł na Twoją szkolną skrzynkę. Zaloguj się tym samym szkolnym kontem na:',
  'register.code.label': 'Kod weryfikacyjny',
  'register.code.submit': 'Zweryfikuj',
  'register.code.nothing': 'Nic nie przyszło? Sprawdź spam, a potem poproś o nowy kod.',
  'register.code.resend': 'Wyślij nowy kod',

  'register.profile.headKicker': 'kim jesteś?',
  'register.profile.kicker': 'to zobaczą apki',
  'register.profile.title': 'Dokończ konto',
  'register.profile.body': 'Twój e-mail jest zweryfikowany. To zobaczą apki innych uczniów.',
  'register.profile.username': 'Nazwa użytkownika',
  'register.profile.displayName': 'Wyświetlana nazwa',
  'register.profile.class': 'Klasa (opcjonalnie, np. 3b)',
  'register.profile.password': 'Hasło',
  'register.profile.submit': 'Załóż konto',

  // consent
  'consent.headKicker': 'zgoda',
  'consent.title': '{app} chce użyć Twojego konta GorkaAPI',
  'consent.titleSuffix': 'chce użyć Twojego konta GorkaAPI',
  'consent.willBeAble': 'Jeśli przejdziesz dalej, ta aplikacja będzie mogła:',
  'consent.neverPassword':
    'Nigdy nie zobaczy Twojego hasła. Dostęp cofniesz w każdej chwili w ustawieniach konta GorkaAPI.',
  'consent.allow': 'Zezwól',
  'consent.cancel': 'Anuluj',

  // confirm_login
  'confirmLogin.headKicker': 'potwierdź',
  'confirmLogin.titlePrefix': 'Zalogować Cię do',
  'confirmLogin.asYou': 'Zalogujesz się jako:',
  'confirmLogin.notYou':
    'To nie Ty? Wybierz „Inne konto”. Nie klikałeś w nic takiego? Naciśnij „Nie teraz”. Nic nie zostanie przekazane.',
  'confirmLogin.continue': 'Tak, zaloguj mnie',
  'confirmLogin.switch': 'Inne konto',
  'confirmLogin.cancel': 'Nie teraz',

  // scopes
  'scope.openid': 'Rozpoznać, że to Ty — po anonimowym numerze konta',
  'scope.profile': 'Zobaczyć Twoją nazwę użytkownika i wyświetlaną nazwę',
  'scope.email': 'Zobaczyć Twój szkolny e-mail i to, czy jest zweryfikowany',
  'scope.class': 'Zobaczyć Twoją klasę, rolę w szkole i czy jesteś absolwentem',
  'scope.offline_access': 'Pozostać zalogowaną apką bez pytania Cię za każdym razem',

  // account
  'account.headKicker': 'twoje konto',
  'account.kicker': 'zalogowano',
  'account.email': 'e-mail',
  'account.username': 'nazwa użytkownika',
  'account.class': 'klasa',
  'account.role': 'rola',
  'account.notSet': 'nie ustawiono',
  'account.verified': 'e-mail zweryfikowany',
  'account.unverified': 'e-mail niezweryfikowany',
  'account.apps': 'Twoje apki',
  'account.signout': 'Wyloguj się',

  // developer panel
  'dev.headKicker': 'konsola developera',
  'dev.title': 'Twoje apki',
  'dev.lede':
    'Tu rejestrujesz apki, które logują uczniów przez GorkaAPI. Każda dostaje własny client_id i sekret, a uczniowie widzą jej nazwę na ekranie zgody.',
  'dev.newKicker': 'nowa apka',
  'dev.newTitle': 'Zarejestruj nową apkę',
  'dev.name': 'Nazwa apki',
  'dev.namePlaceholder': 'np. Plan lekcji',
  'dev.nameHint': 'Uczniowie zobaczą ją przy logowaniu i na ekranie zgody.',
  'dev.logo': 'URL logo (opcjonalnie)',
  'dev.logoHint': 'Kwadratowy obrazek na https. Bez niego pokażemy pierwszą literę nazwy.',
  'dev.redirectUris': 'Redirect URI (jeden na linię, maks. {max})',
  'dev.redirectPlaceholder': 'https://twoja-apka.pl/callback\nhttp://localhost:3001/callback',
  'dev.redirectHint':
    'Pełny adres, na który odeślemy kod. Musi się zgadzać co do znaku. Bez gwiazdek, a samo http tylko na localhost.',
  'dev.submit': 'Zarejestruj apkę',
  'dev.registeredKicker': 'Zarejestrowane',
  'dev.none': 'Nie masz jeszcze żadnych apek',
  'dev.noneBody':
    'Zarejestruj pierwszą w formularzu. Zajmie to minutę, a client_id i sekret dostaniesz od razu.',
  'dev.added': 'dodana',
  'dev.firstParty': 'wewnętrzna',
  'dev.firstPartyLocked': 'Usunąć może tylko admin',
  'dev.rotate': 'Wymień sekret',
  'dev.secretKicker': 'skopiuj sekret',
  'dev.secretTitle': 'Skopiuj teraz swój client secret',
  'dev.secretFor': 'dla apki',
  'dev.secretWarn':
    'To jedyny raz, kiedy go pokazujemy. Trzymamy tylko jego hash, więc później nie da się go odczytać. Jeśli go zgubisz, wymień go na nowy.',
  'dev.envHint': 'Albo skopiuj od razu cały plik .env:',
  'dev.envComment': '# .env (dodaj go do .gitignore, nigdy nie commituj)',
  'dev.howtoKicker': 'jak podłączyć',
  'dev.howto1': 'Zarejestruj apkę i skopiuj client_id oraz sekret.',
  'dev.howto2': 'Wklej je do pliku .env na serwerze, nigdy do kodu, który działa w przeglądarce.',
  'dev.howto3': 'Weź z dokumentacji przykład dla swojego języka i uruchom go.',
  'dev.quickStart': 'Szybki start',
  'dev.delete': 'Usuń apkę',
  'dev.deleteKicker': 'na pewno?',
  'dev.deleteAbout': 'usuwanie apki',
  'dev.deleteTitle': 'Usunąć „{name}”?',
  'dev.deleteWarn':
    'Tego nie da się cofnąć. Od razu po usunięciu nikt nie zaloguje się przez tę apkę: jej client_id i sekret przestają działać, a każdy, kto jest przez nią zalogowany, wyląduje na błędzie.',
  'dev.deleteConfirm': 'Tak, usuń',
  'dev.deleteCancel': 'Zostaw',
  'dev.nameRequired': 'Podaj nazwę apki.',
  'dev.nameTooLong': 'Nazwa apki może mieć najwyżej {max} znaków.',
  'dev.logoInvalid': 'URL logo musi być pełnym adresem URL, na przykład https://example.pl/logo.png.',

  // forgot / reset
  'forgot.headKicker': 'reset hasła',
  'forgot.kicker': 'nie pamiętasz hasła?',
  'forgot.title': 'Zresetuj hasło',
  'forgot.email': 'Szkolny e-mail',
  'forgot.submit': 'Wyślij mi link',
  'forgot.sentTitle': 'Sprawdź maila',
  'forgot.sentBody':
    'Jeśli ten adres należy do konta, link do resetu już leci. Jest ważny 30 minut.',
  'reset.headKicker': 'nowe hasło',
  'reset.title': 'Wybierz nowe hasło',
  'reset.help': 'Minimum 10 znaków. Wybierz takie, którego nigdzie indziej nie używasz.',
  'reset.password': 'Nowe hasło',
  'reset.submit': 'Ustaw nowe hasło',

  // errors
  'error.headKicker': 'błąd',
  'error.title': 'Coś nie zadziałało',
  'error.generic': 'Przepraszamy, to nie zadziałało. Spróbuj za chwilę.',
  'error.notFoundTitle': 'Nie ma takiej strony',
  'error.notFound': 'Ta strona nie istnieje.',
  'error.expiredTitle': 'To żądanie wygasło',
  'error.expired':
    'To żądanie logowania nie jest już ważne. Mogło zostać już dokończone albo wisiało zbyt długo. Zacznij od nowa z aplikacji, do której się logowałeś.',
  'error.cannotContinue': 'Nie można kontynuować',
  'error.signInAgain': 'Zaloguj się jeszcze raz.',
  // Shown on registration and on the password reset form, so it says nothing
  // about registering in particular.
  'error.domain_not_allowed': 'Tylko adresy szkolne. Dozwolone domeny: {domains}.',
  'error.invalid_email': 'To nie wygląda na adres e-mail.',
  'error.invalid_reset_token': 'Ten link do resetu już nie działa. Poproś o nowy.',
  'error.email_taken': 'Ten adres ma już konto. Zaloguj się.',
  'error.username_taken': 'Ta nazwa użytkownika jest zajęta.',
  'error.invalid_code': 'Zły kod. Zostały {left} próby.',
  'error.code_expired': 'Ten kod wygasł. Poproś o nowy.',
  'error.code_burned': 'Za dużo błędnych prób. Poproś o nowy kod.',
  'error.code_not_found': 'Brak aktywnego kodu dla tego adresu. Poproś o nowy.',
  'error.invalid_ticket': 'Ta sesja rejestracji wygasła. Zacznij od nowa.',
  'error.missing_ticket': 'Najpierw zweryfikuj swój adres e-mail.',
  'error.weak_password': 'Hasło musi mieć co najmniej 10 znaków.',
  'error.common_password': 'To hasło jest zbyt popularne, wybierz inne.',
  'error.too_many_requests': 'Za dużo żądań. Spróbuj ponownie za chwilę.',
  'error.unauthorized': 'Najpierw się zaloguj.',
  'error.first_party':
    'To apka wewnętrzna. Usunąć ją może tylko administrator, żeby nikt nie wyłączył logowania całej szkole jednym kliknięciem.',
  // One code, refused for several reasons; the panel picks the reason's own line.
  'error.invalid_redirect_uri.wildcard': 'Symbole wieloznaczne (*) nie są dozwolone: {uri}',
  'error.invalid_redirect_uri.not_absolute': 'To nie jest pełny adres URL: {uri}',
  'error.invalid_redirect_uri.fragment':
    'Redirect URI nie może mieć fragmentu (części po #): {uri}',
  'error.invalid_redirect_uri.scheme': 'Obsługiwane są tylko http i https: {uri}',
  'error.invalid_redirect_uri.plain_http':
    'Zwykłe http jest dozwolone tylko na localhost. Użyj https dla {host}.',
  'error.invalid_redirect_uri.none': 'Podaj co najmniej jeden redirect URI.',
  'error.invalid_redirect_uri.too_many': 'Możesz podać najwyżej {max} redirect URI.',
  'error.invalid_redirect_uri.duplicate': 'Ten sam redirect URI jest na liście dwa razy.',
  'error.badCredentials': 'Zła nazwa użytkownika lub hasło.',
  'error.fillBoth': 'Wypełnij oba pola.',

  // legal + accessibility
  'legal.terms': 'Regulamin',
  'legal.privacy': 'Prywatność',
  'legal.cookies': 'Cookies',
  'legal.accessibility': 'Dostępność',
  'legal.updated': 'Aktualizacja',
  'legal.contents': 'Spis treści',
  'legal.related': 'Zobacz też',

  // docs
  'docs.contents': 'Spis treści',
  'docs.tabsLabel': 'Wybierz język',
  'docs.backToTop': 'Na górę',
  'docs.topNav': 'Dokumentacja',
  'docs.home': 'Strona główna',
  'docs.yourApps': 'Twoje apki',
  'docs.menu': 'Spis treści',
  'docs.linkTo': 'Link do sekcji',
  'docs.quickLinks': 'Szybkie linki',
  'docs.registerApp': 'Zarejestruj apkę',
  'docs.seeExamples': 'Przykłady kodu',
  'docs.signInButton': 'Przycisk i logo',
  'docs.discovery': 'Discovery JSON',
  'docs.errors': 'Coś nie działa?',
  'docs.issuer': 'Twój issuer',
  'docs.issuerHint': 'Wpisz go dokładnie tak, bez ukośnika na końcu.',
  'legal.cookieName': 'nazwa',
  'legal.cookiePurpose': 'do czego',
  'legal.cookieLife': 'jak długo',

  'a11y.skip': 'Przejdź do treści',
  'a11y.legend': 'Twoje ustawienia dostępności',
  'a11y.motion': 'Mniej ruchu',
  'a11y.motionHint':
    'Zatrzymuje jadący napis, wskakujące litery i unoszące się obiekty. Włącza się też samo, jeśli Twój system prosi o ograniczenie animacji.',
  'a11y.contrast': 'Wyższy kontrast',
  'a11y.contrastHint':
    'Czysta biel zamiast papieru w kratkę, mocniejsze krawędzie i wyraźniejsza obwódka zaznaczenia.',
  'a11y.flat': 'Wyprostowany układ',
  'a11y.flatHint': 'Ustawia proste wszystkie przekrzywione karty, naklejki i przyciski.',
  'a11y.zoom': 'Powiększenie strony',
  'a11y.zoomHint': 'Skaluje całą stronę, tak samo jak powiększenie w przeglądarce, ale zapamiętane.',
  'a11y.save': 'Zapisz ustawienia',
  'a11y.reset': 'Przywróć domyślne',
  'a11y.saved': 'Zapisano. Strona jest już przeładowana z Twoimi ustawieniami.',
};

const en: Dict = {
  'brand.tagline': 'one login for every school app',
  'meta.description':
    'One account for every app built by students at the school. Verify once with your school email. Open source, no ads.',
  'meta.imageAlt': 'GorkaAPI — one account, the whole school',
  'footer.tag': 'open source · by students, for students',
  'lang.pl': 'polski',
  'lang.en': 'english',
  'lang.switchTo': 'Polski',
  'nav.how': 'How it works',
  'nav.dev': 'For devs',
  'nav.signin': 'Sign in',
  'nav.docs': 'Docs',
  'common.back': 'Back',
  'common.backToSignIn': 'Back to sign in',
  // School addresses are surname.firstname@domain, and the server adds the
  // domain, so the field only ever asks for the first half.
  'email.placeholder': 'surname.firstname',

  'landing.title': 'GorkaAPI — one account, the whole school',
  'landing.badge': 'One login for every student-built app',
  'landing.headline1': 'One account.',
  'landing.headline2': 'Whole school.',
  'landing.lede':
    'Verify once with your school email. After that you get into every app built by students at the school with one click. Open source, no ads, run by students.',
  'landing.ctaPrimary': 'Sign in',
  'landing.ctaSecondary': 'Connect your app',
  'landing.meta': 'open source · run by students, for students',
  'landing.marquee1': 'one account',
  'landing.marquee2': 'whole school',
  'landing.marquee3': 'open source',
  'landing.marquee4': 'no ads',
  'landing.marquee5': 'name + class',
  'landing.marquee6': '30 day sessions',

  'landing.step1.kicker': '01 · verification',
  'landing.step1.title': 'School email, once',
  'landing.step1.body': 'A code in your inbox proves you are a student. That is it.',
  'landing.step2.kicker': '02 · consent',
  'landing.step2.title': 'You decide what the app sees',
  'landing.step2.body': 'You pick the scope. Never your password.',
  'landing.step3.kicker': '03 · done',
  'landing.step3.title': 'One button in every app',
  'landing.step3.body': 'Revoke access whenever you want.',

  'landing.dev.kicker': 'for developers',
  'landing.dev.title': 'Building an app for school?',
  'landing.dev.body':
    'Drop in a button, get the signed-in student’s name and class. No password database of your own, no signup form, no spam.',
  'landing.dev.chip1': 'OAuth 2.0 · OIDC',
  'landing.dev.chip2': 'PKCE required',
  'landing.dev.chip3': 'free',
  'landing.dev.cta': 'Register an app',
  'landing.dev.docs': 'Read the docs',
  'landing.dev.snippetLabel': 'discovery',

  'login.title': 'Sign in',
  'login.titleTo': 'Sign in to {app}',
  'login.kicker': 'sign in with your school account',
  'login.identifier': 'Username or school email',
  'login.password': 'Password',
  'login.submit': 'Sign in',
  'login.forgot': 'Forgot your password?',
  'login.create': 'Create an account',

  'register.headKicker': 'new account',
  'register.step': 'step {n} of 3',
  'register.email.kicker': 'school email',
  'register.email.title': 'Your school email',
  'register.email.help':
    'It has to end in {domains}. No other address works, and nothing is sent anywhere else.',
  'register.email.helpOne':
    'Type only the part before @, so surname.firstname. We add the rest, {domain}, for you. Nothing is sent to any other address.',
  'register.email.label': 'School email',
  'register.email.submit': 'Send me a code',
  'register.email.have': 'Already have an account?',

  'register.code.headKicker': 'check your mail',
  'register.code.kicker': 'verification code',
  'register.code.title': 'Enter your code',
  'register.code.sentTo': 'We sent a six digit code to {email}. It is valid for 10 minutes.',
  'register.code.mailbox':
    'Do not look in your private mail. The code went to your school mailbox. Sign in with the same school account at:',
  'register.code.label': 'Verification code',
  'register.code.submit': 'Verify',
  'register.code.nothing': 'Nothing arrived? Check the junk folder, then ask for a new code.',
  'register.code.resend': 'Send a new code',

  'register.profile.headKicker': 'who are you?',
  'register.profile.kicker': 'this is what apps see',
  'register.profile.title': 'Finish your account',
  'register.profile.body': 'Your email is verified. This is what other students’ apps will see.',
  'register.profile.username': 'Username',
  'register.profile.displayName': 'Display name',
  'register.profile.class': 'Class (optional, for example 3b)',
  'register.profile.password': 'Password',
  'register.profile.submit': 'Create account',

  'consent.headKicker': 'consent',
  'consent.title': '{app} wants to use your GorkaAPI account',
  'consent.titleSuffix': 'wants to use your GorkaAPI account',
  'consent.willBeAble': 'If you continue, this app will be able to:',
  'consent.neverPassword':
    'It will never see your password. You can revoke access at any time from your GorkaAPI account.',
  'consent.allow': 'Allow',
  'consent.cancel': 'Cancel',

  'confirmLogin.headKicker': 'confirm',
  'confirmLogin.titlePrefix': 'Sign you in to',
  'confirmLogin.asYou': 'You will sign in as:',
  'confirmLogin.notYou':
    'Not you? Choose "Another account". Did not click anything like this? Press "Not now". Nothing will be shared.',
  'confirmLogin.continue': 'Yes, sign me in',
  'confirmLogin.switch': 'Another account',
  'confirmLogin.cancel': 'Not now',

  'scope.openid': 'Know that this is you, using an anonymous account number',
  'scope.profile': 'See your username and display name',
  'scope.email': 'See your school email address and whether it is verified',
  'scope.class': 'See your class, your role at school and whether you have graduated',
  'scope.offline_access': 'Stay signed in without asking you every time',

  'account.headKicker': 'your account',
  'account.kicker': 'signed in',
  'account.email': 'email',
  'account.username': 'username',
  'account.class': 'class',
  'account.role': 'role',
  'account.notSet': 'not set',
  'account.verified': 'email verified',
  'account.unverified': 'email not verified',
  'account.apps': 'Your apps',
  'account.signout': 'Sign out',

  'dev.headKicker': 'developer console',
  'dev.title': 'Your apps',
  'dev.lede':
    'Register the apps that sign students in with GorkaAPI. Each one gets its own client_id and secret, and students see its name on the consent screen.',
  'dev.newKicker': 'new app',
  'dev.newTitle': 'Register a new app',
  'dev.name': 'App name',
  'dev.namePlaceholder': 'e.g. Timetable',
  'dev.nameHint': 'Students see it when they sign in and on the consent screen.',
  'dev.logo': 'Logo URL (optional)',
  'dev.logoHint': 'A square image on https. Without one we show the first letter of the name.',
  'dev.redirectUris': 'Redirect URIs (one per line, up to {max})',
  'dev.redirectPlaceholder': 'https://your-app.example/callback\nhttp://localhost:3001/callback',
  'dev.redirectHint':
    'The full address we send the code back to. It has to match character for character. No wildcards, and plain http only on localhost.',
  'dev.submit': 'Register app',
  'dev.registeredKicker': 'Registered',
  'dev.none': 'No apps yet',
  'dev.noneBody':
    'Register your first one with the form. It takes a minute, and you get the client_id and secret straight away.',
  'dev.added': 'added',
  'dev.firstParty': 'first-party',
  'dev.firstPartyLocked': 'Only an admin can delete it',
  'dev.rotate': 'Rotate secret',
  'dev.secretKicker': 'copy your secret',
  'dev.secretTitle': 'Copy your client secret now',
  'dev.secretFor': 'for',
  'dev.secretWarn':
    'This is the only time it is shown. Only a hash of it is stored, so it cannot be looked up later. If you lose it, rotate it.',
  'dev.envHint': 'Or copy the whole .env in one go:',
  'dev.envComment': '# .env (add it to .gitignore, never commit it)',
  'dev.howtoKicker': 'how to connect',
  'dev.howto1': 'Register the app and copy the client_id and secret.',
  'dev.howto2': 'Put them in a .env on your server, never in code that runs in the browser.',
  'dev.howto3': 'Take the example for your stack from the docs and run it.',
  'dev.quickStart': 'Quick start',
  'dev.delete': 'Delete app',
  'dev.deleteKicker': 'are you sure?',
  'dev.deleteAbout': 'deleting an app',
  'dev.deleteTitle': 'Delete “{name}”?',
  'dev.deleteWarn':
    'This cannot be undone. Nobody will be able to sign in through this app any more: its client_id and secret stop working immediately, and anyone signed in through it lands on an error.',
  'dev.deleteConfirm': 'Yes, delete it',
  'dev.deleteCancel': 'Keep it',
  'dev.nameRequired': 'Give the app a name.',
  'dev.nameTooLong': 'The app name can be at most {max} characters.',
  'dev.logoInvalid': 'The logo URL must be a full URL, for example https://example.pl/logo.png.',

  'forgot.headKicker': 'password reset',
  'forgot.kicker': 'forgot your password?',
  'forgot.title': 'Reset your password',
  'forgot.email': 'School email',
  'forgot.submit': 'Send me a reset link',
  'forgot.sentTitle': 'Check your mail',
  'forgot.sentBody':
    'If that address belongs to an account, a reset link is on its way. It is valid for 30 minutes.',
  'reset.headKicker': 'new password',
  'reset.title': 'Choose a new password',
  'reset.help': 'At least 10 characters. Pick something you have not used elsewhere.',
  'reset.password': 'New password',
  'reset.submit': 'Set new password',

  'error.headKicker': 'error',
  'error.title': 'Something went wrong',
  'error.generic': 'Sorry, that did not work. Try again in a moment.',
  'error.notFoundTitle': 'Not found',
  'error.notFound': 'This page does not exist.',
  'error.expiredTitle': 'This request expired',
  'error.expired':
    'That sign-in request is no longer valid. It may have been completed already, or left open too long. Start again from the app you were signing in to.',
  'error.cannotContinue': 'Cannot continue',
  'error.signInAgain': 'Sign in again.',
  // Shown on registration and on the password reset form, so it says nothing
  // about registering in particular.
  'error.domain_not_allowed': 'School addresses only. Allowed domains: {domains}.',
  'error.invalid_email': 'That does not look like an email address.',
  'error.invalid_reset_token': 'That reset link is no longer valid. Ask for a new one.',
  'error.email_taken': 'That address already has an account. Sign in instead.',
  'error.username_taken': 'That username is taken.',
  'error.invalid_code': 'Wrong code. {left} attempts left.',
  'error.code_expired': 'That code has expired. Ask for a new one.',
  'error.code_burned': 'Too many wrong attempts. Ask for a new code.',
  'error.code_not_found': 'No active code for that address. Ask for a new one.',
  'error.invalid_ticket': 'That registration session expired. Start again.',
  'error.missing_ticket': 'Verify your email address first.',
  'error.weak_password': 'Password must be at least 10 characters.',
  'error.common_password': 'That password is too common, pick another one.',
  'error.too_many_requests': 'Too many requests. Try again shortly.',
  'error.unauthorized': 'Sign in first.',
  'error.first_party':
    'This is a first-party app. Only an admin can delete it, so that nobody switches off the whole school’s login with one click.',
  // One code, refused for several reasons; the panel picks the reason's own line.
  'error.invalid_redirect_uri.wildcard': 'Wildcards are not allowed: {uri}',
  'error.invalid_redirect_uri.not_absolute': 'Not an absolute URL: {uri}',
  'error.invalid_redirect_uri.fragment': 'A redirect URI cannot have a fragment: {uri}',
  'error.invalid_redirect_uri.scheme': 'Only http and https are supported: {uri}',
  'error.invalid_redirect_uri.plain_http':
    'Plain http is only allowed on localhost. Use https for {host}.',
  'error.invalid_redirect_uri.none': 'Register at least one redirect URI.',
  'error.invalid_redirect_uri.too_many': 'At most {max} redirect URIs.',
  'error.invalid_redirect_uri.duplicate': 'The same redirect URI is listed twice.',
  'error.badCredentials': 'Wrong username or password.',
  'error.fillBoth': 'Fill in both fields.',

  // legal + accessibility
  'legal.terms': 'Terms',
  'legal.privacy': 'Privacy',
  'legal.cookies': 'Cookies',
  'legal.accessibility': 'Accessibility',
  'legal.updated': 'Updated',
  'legal.contents': 'Contents',
  'legal.related': 'See also',

  // docs
  'docs.contents': 'Contents',
  'docs.tabsLabel': 'Pick a language',
  'docs.backToTop': 'Back to top',
  'docs.topNav': 'Docs',
  'docs.home': 'Home',
  'docs.yourApps': 'Your apps',
  'docs.menu': 'Contents',
  'docs.linkTo': 'Link to section',
  'docs.quickLinks': 'Quick links',
  'docs.registerApp': 'Register an app',
  'docs.seeExamples': 'Code examples',
  'docs.signInButton': 'Button and logo',
  'docs.discovery': 'Discovery JSON',
  'docs.errors': 'Something broken?',
  'docs.issuer': 'Your issuer',
  'docs.issuerHint': 'Use it exactly like this, with no trailing slash.',
  'legal.cookieName': 'name',
  'legal.cookiePurpose': 'what for',
  'legal.cookieLife': 'how long',

  'a11y.skip': 'Skip to content',
  'a11y.legend': 'Your accessibility settings',
  'a11y.motion': 'Less motion',
  'a11y.motionHint':
    'Stops the scrolling text, the letters popping in and the floating objects. It also switches itself on when your system asks for reduced motion.',
  'a11y.contrast': 'Higher contrast',
  'a11y.contrastHint': 'Plain white instead of grid paper, harder edges and a stronger focus outline.',
  'a11y.flat': 'Flat layout',
  'a11y.flatHint': 'Straightens every tilted card, sticker and button.',
  'a11y.zoom': 'Page scale',
  'a11y.zoomHint': 'Scales the whole page the way browser zoom does, but remembered.',
  'a11y.save': 'Save settings',
  'a11y.reset': 'Reset to defaults',
  'a11y.saved': 'Saved. The page has reloaded with your settings.',
};

const DICTS: Record<Lang, Dict> = { pl, en };

/** `{name}` placeholders are replaced from params. Unknown keys return the key. */
export const translate = (
  lang: Lang,
  key: string,
  params?: Record<string, string | number>,
): string => {
  const raw = DICTS[lang][key] ?? DICTS.en[key] ?? key;
  if (!params) return raw;
  return raw.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
};

export type Translator = (key: string, params?: Record<string, string | number>) => string;

/** Parses an Accept-Language header for the first language we actually have. */
export const fromAcceptLanguage = (header: string | undefined): Lang | null => {
  if (!header) return null;
  const tags = header
    .split(',')
    .map((part) => {
      const [tag = '', ...rest] = part.trim().split(';');
      const q = rest.find((item) => item.trim().startsWith('q='));
      return { tag: tag.trim().toLowerCase(), q: q ? Number(q.split('=')[1]) : 1 };
    })
    .filter((entry) => entry.tag)
    .sort((a, b) => b.q - a.q);

  for (const { tag } of tags) {
    const base = tag.split('-')[0];
    if (isLang(base)) return base;
  }
  return null;
};

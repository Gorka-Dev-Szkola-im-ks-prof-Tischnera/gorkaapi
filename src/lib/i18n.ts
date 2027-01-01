/**
 * Two languages, Polish first. The students are Polish and the design is
 * written in Polish, so `pl` is the default and `en` is the fallback for
 * anything a translator has not reached yet.
 *
 * HTML is localised. The JSON API is not: it answers developers, and the
 * integration docs are written in English.
 *
 * Adding a string: put the same key in both `pl` and `en` below, then use it
 * as t('area.thing') in a view or req.t('area.thing') in a route. Keys are
 * dotted, grouped by page or feature ('landing.*', 'register.code.*',
 * 'error.<HttpError code>' for errors errorText() translates). Placeholders
 * are written {name} and filled from the second argument.
 *
 * A key missing from `pl` silently falls back to `en`, and a key missing from
 * both renders as the key itself. The i18n test only spot-checks a couple of
 * keys, so a missing translation will not fail the build: check both
 * languages by eye (?lang=en switches) before you commit.
 *
 * Which language a request gets is decided in src/middleware/i18n.ts.
 * Longer bilingual content lives elsewhere: /docs in src/lib/docs.ts, legal
 * pages in src/lib/legal.ts.
 */

const LANGUAGES = ['pl', 'en'] as const;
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
  'meta.imageAlt': 'GorkaAPI: jedno konto, cała szkoła',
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
  'landing.title': 'GorkaAPI: jedno konto, cała szkoła',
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
  'landing.dev.ai': 'Vibecodujesz? Skopiuj skill dla AI',
  'landing.dev.snippetLabel': 'discovery',

  // the sign-in window (partials/win-open, win-close)
  'win.to': 'Logujesz się do',
  'win.account': 'Szkolne konto',
  'win.newAccount': 'Nowe konto',
  'win.trouble': 'Coś nie działa?',

  // login
  // In a *.heading the word between asterisks is the pink one (partials/heading).
  'login.title': 'Zaloguj się',
  'login.heading': 'Zaloguj *się*',
  'login.titleTo': 'Zaloguj się do {app}',
  'login.identifier': 'Nazwa użytkownika lub szkolny e-mail',
  'login.password': 'Hasło',
  'login.submit': 'Zaloguj się',
  'login.forgot': 'Nie pamiętasz hasła?',
  'login.tab.have': 'Mam konto',
  'login.tab.new': 'Pierwszy raz',
  'login.tabs': 'Masz już konto?',

  // the login prompt opened with screen=register
  'login.register.title': 'Załóż konto',
  'login.register.heading': 'Załóż *konto*',
  'login.register.body':
    'Konto GorkaAPI zakładasz raz. Potem wchodzisz nim do {app} i do innych szkolnych apek.',
  'login.register.start': 'Załóż konto szkolnym mailem',
  'login.register.guide': 'Pokaż mi krok po kroku',
  'login.register.have': 'Mam już konto, zaloguj mnie',

  // register
  'register.step': 'krok {n} z 3',
  'register.steps.email': 'E-mail',
  'register.steps.code': 'Kod',
  'register.steps.profile': 'Konto',
  'register.email.title': 'Twój szkolny e-mail',
  'register.email.heading': 'Załóż *konto*',
  'register.email.help':
    'Musi kończyć się na {domains}. Żaden inny adres nie zadziała i nic nie wysyłamy nigdzie indziej.',
  'register.email.helpOne':
    'Wpisz tylko część przed @, czyli nazwisko.imie. Resztę dopisujemy za Ciebie.',
  'register.email.label': 'Szkolny e-mail',
  'register.email.submit': 'Wyślij mi kod',
  'register.email.unknown': 'Nie znam swojego adresu',
  // Under a per-address 429: the code from a moment ago is probably in the
  // inbox already, and this is the only way to the page that takes it.
  'register.email.haveCode': 'Mam już kod, wpiszę go',

  'register.code.title': 'Wpisz kod',
  'register.code.heading': 'Wpisz *kod*',
  'register.code.sentTo': 'Wysłaliśmy sześciocyfrowy kod na {email}. Jest ważny 10 minut.',
  'register.code.mailbox':
    'Nie szukaj w prywatnej skrzynce. Kod poszedł na szkolną, otworzy się w nowej karcie.',
  'register.code.open': 'Otwórz szkolną pocztę',
  'register.code.label': 'Kod weryfikacyjny',
  'register.code.submit': 'Zweryfikuj',
  'register.code.wait': 'Wpisz 6 cyfr',
  'register.code.nothing': 'Nic nie przyszło? Sprawdź spam, a potem poproś o nowy kod.',
  'register.code.resend': 'Wyślij nowy kod',
  'register.code.change': 'Zmień adres',

  'register.profile.title': 'Dokończ konto',
  'register.profile.heading': 'Dokończ *konto*',
  'register.profile.body': 'Adres potwierdzony. Ostatni krok: wybierz login i nowe hasło do GorkaAPI.',
  'register.profile.username': 'Nazwa użytkownika',
  'register.profile.usernameHint':
    'Twój login do GorkaAPI: 3-30 znaków, małe litery bez polskich znaków, cyfry, a w środku też . - _',
  'register.profile.displayName': 'Wyświetlana nazwa',
  'register.profile.displayNameHint': 'Tak zobaczą Cię inni, np. Żaneta Łęcka.',
  'register.profile.class': 'Klasa (opcjonalnie)',
  'register.profile.classHint': 'Bez spacji, np. 3b.',
  'register.profile.password': 'Nowe hasło do GorkaAPI',
  'register.profile.passwordHint': 'Co najmniej 10 znaków. Wymyśl nowe, nie wpisuj hasła do poczty.',
  'register.profile.submit': 'Załóż konto',
  'register.profile.wait': 'Uzupełnij pola',

  // The Librus page (src/routes/librus.ts) and the orange button that leads
  // there. Every promise here is a fact about src/lib/librus.ts: change both.
  'librus.button.login': 'Zaloguj się przez *Librusa*',
  'librus.button.register': 'Załóż konto przez *Librusa*',
  'librus.button.password': 'Ustaw nowe hasło przez *Librusa*',
  'librus.button.class': 'Potwierdź klasę przez *Librusa*',
  'librus.or': 'albo',
  'librus.title.signin': 'Zaloguj się przez Librusa',
  'librus.title.class': 'Potwierdź klasę przez Librusa',
  'librus.title.password': 'Nowe hasło przez Librusa',
  'librus.heading.signin': 'Zaloguj się przez *Librusa*',
  'librus.heading.class': 'Potwierdź *klasę*',
  'librus.heading.password': 'Ustaw nowe *hasło*',
  'librus.lede.signin':
    'Librus potwierdzi, że jesteś z tej szkoły i w której klasie. Jeśli nie masz jeszcze konta, założysz je w następnym kroku.',
  'librus.lede.class': 'Librus potwierdzi, w której jesteś klasie.',
  'librus.lede.password': 'Librus potwierdzi, że to Ty, a potem wymyślisz nowe hasło do GorkaAPI.',
  'librus.promise.forget': 'Login i hasło do Librusa od razu usuwamy',
  'librus.promise.forgetMore':
    'Wysyłamy je do Librusa jeden raz i zapominamy. Nie trafiają do naszej bazy ani do logów.',
  'librus.promise.read': 'Sprawdzamy tylko, kim jesteś, klasę i szkołę',
  'librus.promise.readMore': 'Ocen, frekwencji i wiadomości nie otwieramy.',
  'librus.promise.yearly': 'Raz na rok szkolny',
  'librus.promise.yearlyMore': 'We wrześniu zmienia się klasa, więc wtedy potwierdzisz ją jeszcze raz.',
  'librus.login': 'Login do Librusa',
  'librus.loginHint': 'Ten z Synergii, np. 1234567u. Konto ucznia, nie rodzica.',
  'librus.password': 'Hasło do Librusa',
  'librus.submit': 'Sprawdź w Librusie',
  'librus.independent': 'GorkaAPI to projekt uczniów. Nie jest związane z firmą Librus.',
  'librus.useEmail': 'Wolę szkolny e-mail',
  'librus.profile.body':
    'Librus potwierdził klasę {class}. Ostatni krok: wybierz login i nowe hasło do GorkaAPI.',
  'librus.profile.forgotten': 'Twój login i hasło do Librusa są już usunięte.',
  'librus.profile.haveAccount': 'Mam już konto GorkaAPI, tylko potwierdzę w nim klasę',
  'librus.profile.passwordHint': 'Co najmniej 10 znaków. Wymyśl nowe, nie wpisuj hasła do Librusa.',

  // /pomoc: the sign-up help wizard. Short, warm, for 14 to 19 year olds.
  'help.title': 'Pomoc przy zakładaniu konta',
  'help.headKicker': 'pomoc krok po kroku',
  'help.tag': 'pomoc',
  'help.back': 'Wróć',
  'help.stepOf': 'krok {n} z {total}',
  'help.newTab': '(otwiera się w nowej karcie)',
  'help.step.start': 'start',
  'help.step.name': 'imię i nazwisko',
  'help.step.address': 'twój adres',
  'help.step.mailbox': 'poczta',
  'help.step.send': 'wyślij kod',
  'help.step.code': 'wpisz kod',
  'help.step.profile': 'profil',
  'help.stepsDone': 'wszystkie kroki za Tobą',
  'help.signIn': 'Zaloguj się',
  'help.haveAccount': 'Masz już konto GorkaAPI?',
  'help.start.else': 'Chodzi o coś innego?',

  'help.start.title': 'Zakładamy konto',
  'help.start.question1': 'Czy masz swojego maila?',
  'help.start.question2': 'I czy pamiętasz hasło?',
  'help.start.noteHint': 'chodzi o szkolną pocztę',
  'help.start.lede':
    'Konto GorkaAPI zakładasz szkolnym mailem. Przeprowadzimy Cię przez to w 7 krótkich krokach, to jakieś 3 minuty.',
  'help.start.choices': 'Twoja odpowiedź',
  'help.start.yes': 'Tak, mam maila i pamiętam hasło',
  'help.start.yesBody': 'Super, lecimy dalej.',
  'help.start.unknown': 'Nie wiem, jaki mam adres',
  'help.start.unknownBody': 'Zgadniemy go z imienia i nazwiska.',
  'help.start.password': 'Nie pamiętam hasła do poczty',
  'help.start.passwordBody': 'Powiemy, kogo o nie zapytać.',

  'help.name.title': 'Jak się nazywasz?',
  'help.name.body':
    'Wpisz imię i nazwisko tak, jak masz w dzienniku. Na tej podstawie podpowiemy Twój szkolny adres.',
  'help.name.first': 'Imię',
  'help.name.firstHint': 'Tylko pierwsze, bez drugiego imienia.',
  'help.name.last': 'Nazwisko',
  'help.name.lastHint': 'Dwuczłonowe wpisz z myślnikiem, np. Nowak-Kowalska.',
  'help.name.submit': 'Pokaż mój adres',
  'help.name.privacy':
    'Imienia i nazwiska nie zapisujemy na serwerze. Służą tylko do podpowiedzi adresu i wyświetlanej nazwy. Więcej:',
  'help.name.privacyLink': 'polityka prywatności',
  'help.name.type': 'Znam swój adres, wpiszę go',
  'help.name.typeBody': 'Pominiemy podpowiedź z imienia i nazwiska.',
  'help.name.known': 'Znasz już swój adres?',
  'help.name.knownLink': 'Idź dalej z {email}',
  'help.name.error': 'Wpisz imię i nazwisko literami, a podpowiemy adres.',

  'help.address.title': 'To Twój adres?',
  'help.address.body':
    'Szkolne adresy wyglądają tak: nazwisko.imie, małymi literami i bez polskich znaków. Jeśli coś się nie zgadza, popraw to w polu.',
  'help.address.preview': 'podpowiadamy',
  'help.address.label': 'Twój szkolny adres',
  'help.address.check': 'Jedna literówka i kod poleci w próżnię. Sprawdź dokładnie.',
  'help.address.submit': 'Tak, to mój adres',
  'help.address.other': 'Masz innego?',
  'help.address.otherBody': 'Nie znasz adresu, masz inny albo chcesz prywatny?',
  'help.address.invalid': 'Ten adres nie pasuje do szkolnej poczty. Sprawdź, czy nie ma literówki.',
  'help.address.polish':
    'W szkolnym adresie nie ma polskich liter: ł to l, ż i ź to z, ą to a i tak dalej. Poprawiliśmy to w polu, sprawdź i potwierdź jeszcze raz.',
  'help.address.typeTitle': 'Wpisz swój szkolny adres',
  'help.address.typeBody':
    'Szkolne adresy wyglądają tak: nazwisko.imie, małymi literami i bez polskich znaków.',
  'help.address.typeSubmit': 'To mój adres, dalej',

  'help.other.title': 'Masz innego?',
  'help.other.body': 'Wybierz, co pasuje do Ciebie.',
  'help.other.unknown': 'Nie znam swojego',
  'help.other.unknownBody': 'Nie wiem, jaki mam szkolny adres.',
  'help.other.school': 'Mam szkolny, ale inny',
  'help.other.schoolBody': 'Mój adres wygląda inaczej albo jest stary.',
  'help.other.private': 'Chcę dodać swój (prywatny)',
  'help.other.privateBody': 'Wolę Gmaila albo inną prywatną skrzynkę.',
  'help.other.password': 'Nie pamiętam hasła do poczty',
  'help.other.passwordBody': 'Adres znam, hasła nie.',

  'help.unknown.title': 'Zapytaj w szkole',
  'help.unknown.body': 'Szkolny adres i hasło do poczty ma każdy uczeń. Jeśli ich nie znasz, zapytaj:',
  'help.unknown.it': 'nauczyciela informatyki',
  'help.unknown.tutor': 'swojego wychowawcę',
  'help.unknown.say': 'Powiedz, że chodzi o szkolną pocztę. Jak już poznasz adres, wróć tutaj.',
  'help.unknown.back': 'Mam adres, wracam',

  'help.school.title': 'Mam szkolny, ale inny',
  'help.school.body':
    'Może to stary adres, a może coś przeoczyliśmy. Napisz zgłoszenie, a sprawdzimy to.',
  'help.school.label': 'Twój szkolny adres',
  'help.school.submit': 'Napisz zgłoszenie',
  'help.school.where': 'Przejdziesz do formularza, a ten adres już w nim będzie.',
  'help.school.tryAgain': 'Jednak spróbuję z podpowiedzią',

  'help.private.title': 'Czemu nie prywatny?',
  'help.private.body':
    'Żeby mieć 100% pewności, że jesteś z Górki, potrzebujemy szkolnego maila. Gmaila założy każdy, szkolny adres ma tylko uczeń.',
  'help.private.otherApp':
    'Logujesz się do innej apki? Sprawdź, czy nie ma własnego logowania. Wtedy GorkaAPI nie jest Ci potrzebne.',
  'help.private.ticketLead': 'Masz ważny powód?',
  'help.private.ticket': 'Napisz zgłoszenie',
  'help.private.replyTo': 'Odpiszemy na adres, który podasz w formularzu.',
  'help.private.useSchool': 'Dobra, użyję szkolnego',

  'help.password.title': 'Nie pamiętasz hasła do poczty?',
  'help.password.body':
    'Hasło do szkolnej poczty ustawia szkoła, nie my, więc stąd go nie zmienimy. Poproś nauczyciela informatyki, żeby je zresetował.',
  'help.password.gorka': 'Chodzi o hasło do konta GorkaAPI, które już masz? To co innego:',
  'help.password.reset': 'zresetuj hasło GorkaAPI',
  'help.password.back': 'Mam hasło, wracam',

  'help.mailbox.title': 'Zaloguj się do poczty',
  'help.mailbox.body': 'Kod przyjdzie na szkolną pocztę. Otwórz ją teraz w nowej karcie i zaloguj się.',
  'help.mailbox.login': 'login',
  'help.mailbox.password': 'hasło',
  'help.mailbox.passwordValue': 'to od szkolnej poczty',
  'help.mailbox.open': 'Otwórz szkolną pocztę',
  'help.mailbox.stay': 'Zostaw pocztę otwartą i wróć do tej karty.',
  'help.mailbox.next': 'Poczta otwarta, dalej',
  'help.mailbox.forgot': 'Nie pamiętam hasła do poczty',

  'help.send.title': 'Wyślij sobie kod',
  'help.send.body': 'Wyślemy sześciocyfrowy kod na ten adres. Będzie ważny 10 minut.',
  'help.send.label': 'Szkolny adres',
  'help.send.submit': 'Wyślij mi kod',
  'help.send.subject': 'Szukaj maila z tematem „Twój kod do GorkaAPI”. Nie ma? Zajrzyj do folderu Spam.',

  'help.done.title': 'Konto gotowe!',
  'help.done.body': 'Twoje konto GorkaAPI już działa, a ta przeglądarka jest w nim zalogowana.',
  'help.done.login': 'login',
  'help.done.email': 'adres',
  'help.done.next': 'Ostatnia rzecz: w Górka Guesser kliknij „Zaloguj szkolnym kontem”.',
  'help.done.back': 'Wróć do Górka Guesser',
  'help.done.account': 'Moje konto GorkaAPI',

  // consent
  'consent.headKicker': 'zgoda',
  'consent.heading': 'Co zobaczy *apka*',
  'consent.as': 'Zalogowano jako',
  'consent.switch': 'To nie Ty? Zmień konto',
  'consent.willBeAble': 'Po Twojej zgodzie będzie mogła:',
  'consent.neverPassword':
    'Nigdy nie zobaczy Twojego hasła. Dostęp cofniesz w każdej chwili w ustawieniach konta GorkaAPI.',
  'consent.allow': 'Zezwól',
  'consent.cancel': 'Anuluj',
  'consent.deny': 'Nie zezwalam',

  // confirm_login
  'confirmLogin.headKicker': 'potwierdź',
  'confirmLogin.heading': 'To *Ty?*',
  'confirmLogin.asYou': 'Zalogujesz się jako:',
  'confirmLogin.notYou':
    'To nie Ty? Wybierz „Inne konto”. Nie klikałeś w nic takiego? Naciśnij „Anuluj”. Nic nie zostanie przekazane.',
  'confirmLogin.continue': 'Tak, zaloguj mnie',
  'confirmLogin.switch': 'Inne konto',

  // --- on the way back to the app -------------------------------------------
  'continue.headKicker': 'chwila',
  'continue.title': 'Już przechodzimy dalej',
  'continue.heading': 'Już *lecimy*',
  'continue.body': 'Nic nie klikaj, za chwilę wrócisz do aplikacji.',
  'continue.late': 'Nadal tu jesteś? Jeśli aplikacja już się otworzyła, zamknij tę stronę. Jeśli nie:',
  'continue.link': 'przejdź dalej',

  // scopes
  // One line each in a 520px popup (views/interaction.ejs), so keep them short.
  // The class takes two, and both answers are still on screen there.
  'scope.openid': 'Rozpoznać, że to Ty, po anonimowym numerze konta',
  'scope.profile': 'Zobaczyć Twoją nazwę i nazwę użytkownika',
  'scope.email': 'Zobaczyć szkolny e-mail i czy jest potwierdzony',
  'scope.class': 'Zobaczyć Twoją klasę i czy potwierdził ją Librus, rolę i status absolwenta',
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
  'account.classVerified': 'klasa potwierdzona',
  'account.classUntil': 'klasa potwierdzona do',
  'account.apps': 'Twoje apki',
  'account.signout': 'Wyloguj się',

  // tickets: /zgloszenia (the author) and /panel (teachers and admins)
  'role.STUDENT': 'uczeń',
  'role.TEACHER': 'nauczyciel',
  'role.ADMIN': 'administrator',

  'ticket.link': 'Napisz do nas',
  'ticket.headKicker': 'zgłoszenia',
  'ticket.mine': 'Twoje zgłoszenia',
  'ticket.mineNone': 'Nie masz jeszcze żadnych zgłoszeń.',
  'ticket.mineNoneBody': 'Coś nie działa albo masz pytanie? Napisz, odpowiemy tutaj i mailem.',
  'ticket.new': 'Nowe zgłoszenie',
  'ticket.number': 'nr {n}',

  'ticket.form.title': 'Napisz do nas',
  'ticket.form.body':
    'Zgłoszenia czytają administratorzy GorkaAPI i nauczyciele z tej szkoły. Odpowiedź dostaniesz na maila i zobaczysz ją na stronie zgłoszenia.',
  'ticket.form.faster': 'Szybciej bez czekania:',
  'ticket.form.reset': 'nowe hasło',
  'ticket.form.register': 'zakładanie konta krok po kroku',
  'ticket.form.signIn': 'Masz konto?',
  'ticket.form.signInLink': 'Zaloguj się',
  'ticket.form.signInWhy': ', a zgłoszenie znajdziesz potem na swoim koncie.',
  'ticket.form.as': 'Piszesz jako {name}. Odpowiedź przyjdzie na {email}.',
  'ticket.form.asNoAddress': 'Piszesz jako {name}. Odpowiedź znajdziesz w swoich zgłoszeniach.',
  'ticket.form.category': 'Czego dotyczy?',
  'ticket.form.name': 'Imię',
  'ticket.form.email': 'E-mail do odpowiedzi',
  'ticket.form.emailHint': 'Taki, do którego masz teraz dostęp. Nie musi być szkolny.',
  'ticket.form.subject': 'Temat',
  'ticket.form.message': 'Wiadomość',
  'ticket.form.messageHint': 'Co się stało i na jakiej stronie? Nie wpisuj haseł ani kodów z maila.',
  'ticket.form.submit': 'Wyślij zgłoszenie',

  'ticket.category.konto': 'Konto i adres',
  'ticket.category.logowanie': 'Logowanie i hasło',
  'ticket.category.apka': 'Szkolna apka',
  'ticket.category.blad': 'Błąd na stronie',
  'ticket.category.inne': 'Coś innego',

  'ticket.prefill.subject': 'Mój szkolny adres nie działa',
  'ticket.prefill.body': 'Adres, którego dotyczy zgłoszenie: {email}',

  'ticket.error.category': 'Wybierz, czego dotyczy zgłoszenie.',
  'ticket.error.name': 'Wpisz imię, najwyżej {name} znaków.',
  'ticket.error.email': 'Wpisz poprawny adres e-mail, bo inaczej nie mamy jak odpisać.',
  'ticket.error.subject': 'Wpisz temat, najwyżej {subject} znaków.',
  'ticket.error.body': 'Wpisz wiadomość, najwyżej {body} znaków.',

  // The author's words for a status. The team's are under panel.status.
  'ticket.status.OPEN': 'czeka na odpowiedź',
  'ticket.status.ANSWERED': 'odpowiedź jest',
  'ticket.status.CLOSED': 'zamknięte',

  'ticket.ok.new': 'Zgłoszenie wysłane. Odpowiedź przyjdzie na {email}.',
  'ticket.ok.newNoAddress': 'Zgłoszenie wysłane. Odpowiedź pojawi się na tej stronie.',
  'ticket.ok.reply': 'Wiadomość dodana.',
  'ticket.ok.closed': 'Zgłoszenie zamknięte. Jeśli problem wróci, po prostu napisz tu jeszcze raz.',
  'ticket.keep.title': 'Zapisz ten link',
  'ticket.keep.body':
    'Tylko przez niego wrócisz do tego zgłoszenia, bo piszesz bez konta. Nie podawaj go nikomu. Przyjdzie też w mailu z odpowiedzią.',
  'ticket.thread': 'Rozmowa',
  'ticket.from.you': 'Ty',
  'ticket.from.team': 'Zespół GorkaAPI',
  'ticket.reply': 'Dopisz coś',
  'ticket.replyClosed': 'Problem wrócił? Napisz',
  'ticket.replySubmit': 'Wyślij',
  'ticket.close': 'Sprawa załatwiona',

  'panel.title': 'Zgłoszenia',
  'panel.badge': 'panel',
  'panel.nav': 'Panel',
  'panel.nav.tickets': 'Zgłoszenia',
  'panel.nav.apps': 'Aplikacje',
  'panel.nav.teachers': 'Nauczyciele',
  'panel.waiting': 'czeka: {n}',
  'panel.tabs': 'Które zgłoszenia',
  'panel.tab.nowe': 'Do odpowiedzi',
  'panel.tab.odpowiedziane': 'Czekają na autora',
  'panel.tab.zamkniete': 'Zamknięte',
  'panel.none.nowe': 'Nikt teraz nie czeka na odpowiedź.',
  'panel.none.odpowiedziane': 'Nie czekamy na niczyją odpowiedź.',
  'panel.none.zamkniete': 'Nie ma jeszcze zamkniętych zgłoszeń.',
  'panel.guest': 'bez konta',
  'panel.messages': 'wiadomości: {n}',
  'panel.prev': 'Poprzednia strona',
  'panel.next': 'Następna strona',
  'panel.back': 'Wszystkie zgłoszenia',
  'panel.status.OPEN': 'do odpowiedzi',
  'panel.status.ANSWERED': 'czeka na autora',
  'panel.status.CLOSED': 'zamknięte',
  'panel.author': 'Kto pisze',
  'panel.name': 'imię',
  'panel.category': 'kategoria',
  'panel.sent': 'wysłane',
  'panel.unverified':
    'Ta osoba pisze bez konta i nikt nie sprawdził, czy adres jest jej. Nie zdradzaj danych innych osób i nie zmieniaj nic na koncie tylko na podstawie tej wiadomości.',
  'panel.reply': 'Twoja odpowiedź',
  'panel.replyHint': 'Autor dostanie ją mailem, podpisaną „Zespół GorkaAPI”.',
  'panel.replyHintNoAddress': 'To konto nie ma maila. Autor przeczyta ją w swoich zgłoszeniach.',
  'panel.send': 'Wyślij odpowiedź',
  'panel.sendClose': 'Wyślij i zamknij',
  'panel.actions': 'Zgłoszenie',
  'panel.close': 'Zamknij zgłoszenie',
  'panel.reopen': 'Otwórz ponownie',
  'panel.delete': 'Usuń zgłoszenie',
  'panel.deleteWarn': 'Zniknie cała rozmowa, także u autora. Tego nie da się cofnąć.',
  'panel.deleteYes': 'Tak, usuń na zawsze',

  'panel.ok.sent': 'Odpowiedź zapisana i wysłana mailem.',
  'panel.ok.noAddress': 'Odpowiedź zapisana. Autor nie ma maila na koncie, przeczyta ją w swoich zgłoszeniach.',
  'panel.ok.notMailed':
    'Odpowiedź jest zapisana, ale mail nie wyszedł. Autor zobaczy ją dopiero, gdy wejdzie na stronę zgłoszenia.',
  'panel.ok.closed': 'Zgłoszenie zamknięte.',
  'panel.ok.reopened': 'Zgłoszenie znowu otwarte.',
  'panel.ok.deleted': 'Zgłoszenie usunięte.',
  'panel.ok.approved': 'Gotowe, ta osoba ma teraz rolę nauczyciela.',
  'panel.ok.rejected': 'Prośba odrzucona.',
  'panel.ok.alreadyDecided': 'Ktoś już rozpatrzył tę prośbę, więc nic się nie zmieniło. Poniżej widać, kto ma rolę.',
  'panel.ok.revoked': 'Rola nauczyciela odebrana.',

  'panel.apps.title': 'Aplikacje',
  'panel.apps.body':
    'Wszystkie aplikacje, do których można się zalogować kontem GorkaAPI. To tylko podgląd: zmienia je ich autor.',
  'panel.apps.none': 'Nikt jeszcze nie zarejestrował aplikacji.',
  'panel.apps.owner': 'autor',
  'panel.apps.noOwner': 'brak przypisanego autora',
  'panel.apps.where': 'adresy',

  'panel.teachers.title': 'Nauczyciele',
  'panel.teachers.body':
    'Nauczyciel czyta wszystkie zgłoszenia i odpowiada na nie, a szkolne apki dostają informację, że to nauczyciel. Zatwierdzaj tylko osoby, o których wiesz, że uczą w szkole.',
  'panel.teachers.pending': 'Prośby',
  'panel.teachers.pendingNone': 'Nikt teraz nie prosi o rolę nauczyciela.',
  'panel.teachers.list': 'Mają rolę',
  'panel.teachers.listNone': 'Nikt nie ma jeszcze roli nauczyciela.',
  'panel.teachers.approve': 'Zatwierdź',
  'panel.teachers.reject': 'Odrzuć',
  'panel.teachers.revoke': 'Odbierz rolę',

  'teacher.title': 'Jestem nauczycielem',
  'teacher.body':
    'Nauczyciel odpowiada na zgłoszenia uczniów i widzi wszystkie aplikacje podłączone do GorkaAPI. Administrator potwierdzi najpierw, że uczysz w tej szkole.',
  'teacher.note': 'Czego uczysz? (opcjonalnie)',
  'teacher.noteHint': 'Pomoże administratorowi Cię rozpoznać.',
  'teacher.submit': 'Wyślij prośbę',
  'teacher.pending': 'Prośba czeka na administratora. Damy znać mailem, gdy ją zatwierdzi.',
  'teacher.rejected': 'Administrator nie potwierdził tej roli. Jeśli to pomyłka, wyślij prośbę jeszcze raz.',
  'teacher.back': 'Wróć na konto',
  'register.profile.teacher': 'Jestem nauczycielem',
  'register.profile.teacherHint': 'Administrator to potwierdzi. Do tego czasu masz zwykłe konto.',
  'account.tickets': 'Twoje zgłoszenia',
  'account.panel': 'Otwórz panel',
  'account.teacherPending': 'rola nauczyciela: czeka',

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
  'dev.redirectPlaceholder': 'https://twoja-apka.example/callback\nhttp://localhost:3001/callback',
  'dev.redirectHint':
    'Pełny adres, na który odeślemy kod. Musi się zgadzać co do znaku. Bez gwiazdek, a samo http tylko na localhost i adresach z sieci lokalnej (192.168.x.x).',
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
  'forgot.title': 'Zresetuj hasło',
  'forgot.heading': 'Zresetuj *hasło*',
  'forgot.email': 'Szkolny e-mail',
  'forgot.submit': 'Wyślij mi link',
  'forgot.sentTitle': 'Sprawdź maila',
  'forgot.sentHeading': 'Sprawdź *maila*',
  'forgot.sentBody':
    'Jeśli ten adres należy do konta, link do resetu już leci. Jest ważny 30 minut.',
  'reset.headKicker': 'nowe hasło',
  'reset.title': 'Wybierz nowe hasło',
  'reset.heading': 'Wybierz nowe *hasło*',
  'reset.help': 'Minimum 10 znaków. Wybierz takie, którego nigdzie indziej nie używasz.',
  'reset.password': 'Nowe hasło',
  'reset.submit': 'Ustaw nowe hasło',

  // errors
  'error.headKicker': 'błąd',
  'oidc.error.title': 'Nie udało się zalogować',
  'oidc.error.redirectUri': 'Ta apka chciała Cię odesłać na adres, którego nie ma w jej ustawieniach w GorkaAPI, więc zatrzymaliśmy logowanie.',
  'oidc.error.client': 'Nie znamy apki, która Cię tu wysłała. Może została usunięta albo ma literówkę w ustawieniach.',
  'oidc.error.pkce': 'Ta apka wysłała niepełną prośbę o logowanie (brakuje zabezpieczenia PKCE), więc jej nie przyjęliśmy.',
  'oidc.error.scope': 'Ta apka prosi o dane, których GorkaAPI nie udostępnia.',
  'oidc.error.responseType': 'Ta apka próbuje logować w sposób, którego GorkaAPI nie obsługuje.',
  'oidc.error.expired': 'Ta prośba o logowanie została już użyta albo wygasła. Jeśli apka Cię zalogowała, zamknij tę stronę. Jeśli nie, wróć do niej i kliknij logowanie jeszcze raz.',
  'oidc.error.generic': 'Coś poszło nie tak z tą prośbą o logowanie. Wróć do apki i spróbuj jeszcze raz.',
  'oidc.error.whoseFault': 'Z Twoim kontem wszystko w porządku. Jeśli to się powtarza, daj znać autorowi apki i pokaż mu szczegóły poniżej.',
  'oidc.error.details': 'Szczegóły dla autora apki',
  'oidc.logout.kicker': 'wylogowanie',
  'oidc.logout.title': 'Wylogować z GorkaAPI?',
  'oidc.logout.message': 'Apka prosi o wylogowanie Cię z konta GorkaAPI w tej przeglądarce.',
  'oidc.logout.messageApp': 'Apka {app} prosi o wylogowanie Cię z konta GorkaAPI w tej przeglądarce.',
  'oidc.logout.yes': 'Tak, wyloguj',
  'oidc.logout.no': 'Nie, zostaw zalogowane',
  'oidc.loggedOut.title': 'Wylogowano',
  'oidc.loggedOut.message': 'Wylogowanie z GorkaAPI się udało. Możesz zamknąć tę kartę.',
  'oidc.loggedOut.messageApp': 'Wylogowanie z {app} i GorkaAPI się udało. Możesz zamknąć tę kartę.',
  'error.title': 'Coś nie zadziałało',
  'error.generic': 'Przepraszamy, to nie zadziałało. Spróbuj za chwilę.',
  'error.notFoundTitle': 'Nie ma takiej strony',
  'error.notFound': 'Ta strona nie istnieje.',
  'error.expiredTitle': 'To żądanie wygasło',
  'error.expiredHeading': 'Czas *minął*',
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
  // The profile form's own checks, one line per field that failed.
  'error.invalid_username':
    'Nazwa użytkownika: 3-30 znaków, małe litery bez polskich znaków, cyfry, kropka, myślnik lub podkreślnik. Na początku i na końcu litera albo cyfra.',
  'error.invalid_display_name': 'Wpisz wyświetlaną nazwę, najwyżej 80 znaków.',
  'error.invalid_class': 'Klasę wpisz bez spacji, np. 3b.',
  'error.too_many_requests': 'Za dużo żądań. Spróbuj ponownie za chwilę.',
  // The send limits say which one ran out: one address, or the whole school
  // network behind its one IP.
  // Neutral on purpose: the address is charged before we look at whether it
  // has an account, so a refused retry may follow a send that never happened.
  'error.too_many_requests.email':
    'Ten adres był użyty przed chwilą. Jeśli przyszła od nas wiadomość, skorzystaj z niej (zajrzyj też do Spamu). Kolejną możemy wysłać za {wait}.',
  'error.too_many_requests.ip':
    'Z tej sieci poszło właśnie bardzo dużo kodów, pewnie pół szkoły zakłada konta. Spróbuj znowu za {wait}.',
  'error.too_many_requests.ticket': 'Sporo tego naraz. Spróbuj znowu za {wait}.',
  'error.forbidden': 'Nie masz dostępu do tej strony.',
  'error.not_found': 'Nie ma tu nic takiego. Może zostało usunięte albo link jest niepełny.',
  'error.unauthorized': 'Najpierw się zaloguj.',
  'error.unauthorized.bad_credentials': 'Zła nazwa użytkownika lub hasło.',
  'error.email_not_verified': 'Najpierw potwierdź swój szkolny e-mail.',
  'error.librus_credentials': 'Librus nie przyjął tego loginu lub hasła.',
  'error.librus_captcha':
    'Librus chce sprawdzić, że nie jesteś robotem. Zaloguj się raz na synergia.librus.pl i wróć tutaj.',
  'error.librus_busy': 'Librus prosi o chwilę przerwy. Spróbuj za kilka minut.',
  'error.librus_unavailable': 'Librus teraz nie odpowiada. Spróbuj później.',
  'error.librus_wrong_school': 'To konto w Librusie jest z innej szkoły.',
  'error.librus_not_student': 'Zaloguj się kontem ucznia. Konto rodzica ani nauczyciela tu nie zadziała.',
  'error.librus_taken': 'To konto w Librusie jest już połączone z kontem GorkaAPI. Zaloguj się przez Librusa.',
  'error.librus_other_person':
    'To konto w Librusie należy do kogoś innego niż zalogowane konto GorkaAPI. Wyloguj się i wejdź na swoje.',
  'error.librus_no_account': 'Z tym kontem w Librusie nie jest połączone żadne konto GorkaAPI.',
  'error.librus_expired': 'Zaczął się nowy rok szkolny. Potwierdź klasę przyciskiem „Zaloguj się przez Librusa”.',
  'error.first_party':
    'To apka wewnętrzna. Usunąć ją może tylko administrator, żeby nikt nie wyłączył logowania całej szkole jednym kliknięciem.',
  // One code, refused for several reasons; the panel picks the reason's own line.
  'error.invalid_redirect_uri.wildcard': 'Symbole wieloznaczne (*) nie są dozwolone: {uri}',
  'error.invalid_redirect_uri.not_absolute': 'To nie jest pełny adres URL: {uri}',
  'error.invalid_redirect_uri.fragment':
    'Redirect URI nie może mieć fragmentu (części po #): {uri}',
  'error.invalid_redirect_uri.scheme': 'Obsługiwane są tylko http i https: {uri}',
  'error.invalid_redirect_uri.plain_http':
    'Zwykłe http jest dozwolone tylko na localhost i adresach z sieci lokalnej (192.168.x.x, 10.x.x.x, 172.16-31.x.x). Użyj https dla {host}.',
  'error.invalid_redirect_uri.none': 'Podaj co najmniej jeden redirect URI.',
  'error.invalid_redirect_uri.too_many': 'Możesz podać najwyżej {max} redirect URI.',
  'error.invalid_redirect_uri.duplicate': 'Ten sam redirect URI jest na liście dwa razy.',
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
  'docs.aiSkill': 'Skill dla AI',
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
  'meta.imageAlt': 'GorkaAPI: one account, the whole school',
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

  'landing.title': 'GorkaAPI: one account, the whole school',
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
  'landing.dev.ai': 'Vibecoding? Copy the AI skill',
  'landing.dev.snippetLabel': 'discovery',

  // the sign-in window (partials/win-open, win-close)
  'win.to': 'Signing in to',
  'win.account': 'School account',
  'win.newAccount': 'New account',
  'win.trouble': 'Something not working?',

  'login.title': 'Sign in',
  'login.heading': 'Sign *in*',
  'login.titleTo': 'Sign in to {app}',
  'login.identifier': 'Username or school email',
  'login.password': 'Password',
  'login.submit': 'Sign in',
  'login.forgot': 'Forgot your password?',
  'login.tab.have': 'I have an account',
  'login.tab.new': 'First time here',
  'login.tabs': 'Do you have an account?',

  'login.register.title': 'Create an account',
  'login.register.heading': 'Create an *account*',
  'login.register.body':
    'You create a GorkaAPI account once. Then you use it to get into {app} and every other school app.',
  'login.register.start': 'Create an account with school email',
  'login.register.guide': 'Show me step by step',
  'login.register.have': 'I already have an account, sign me in',

  'register.step': 'step {n} of 3',
  'register.steps.email': 'Email',
  'register.steps.code': 'Code',
  'register.steps.profile': 'Account',
  'register.email.title': 'Your school email',
  'register.email.heading': 'Create an *account*',
  'register.email.help':
    'It has to end in {domains}. No other address works, and nothing is sent anywhere else.',
  'register.email.helpOne':
    'Type only the part before the @, that is surname.firstname. We add the rest for you.',
  'register.email.label': 'School email',
  'register.email.submit': 'Send me a code',
  'register.email.unknown': 'I do not know my address',
  'register.email.haveCode': 'I already have a code, let me type it',

  'register.code.title': 'Enter your code',
  'register.code.heading': 'Enter your *code*',
  'register.code.sentTo': 'We sent a six digit code to {email}. It is valid for 10 minutes.',
  'register.code.mailbox':
    'Not your private mailbox. The code went to the school one, it opens in a new tab.',
  'register.code.open': 'Open the school mailbox',
  'register.code.label': 'Verification code',
  'register.code.submit': 'Verify',
  'register.code.wait': 'Enter 6 digits',
  'register.code.nothing': 'Nothing arrived? Check the junk folder, then ask for a new code.',
  'register.code.resend': 'Send a new code',
  'register.code.change': 'Change address',

  'register.profile.title': 'Finish your account',
  'register.profile.heading': 'Finish your *account*',
  'register.profile.body': 'Address confirmed. Last step: pick a username and a new password for GorkaAPI.',
  'register.profile.username': 'Username',
  'register.profile.usernameHint':
    'Your GorkaAPI login: 3-30 characters, lowercase letters without Polish ones, digits, and . - _ in the middle.',
  'register.profile.displayName': 'Display name',
  'register.profile.displayNameHint': 'How others will see you, for example Żaneta Łęcka.',
  'register.profile.class': 'Class (optional)',
  'register.profile.classHint': 'No spaces, for example 3b.',
  'register.profile.password': 'New GorkaAPI password',
  'register.profile.passwordHint': 'At least 10 characters. Make up a new one, not your mailbox password.',
  'register.profile.submit': 'Create account',
  'register.profile.wait': 'Fill in the fields',

  'librus.button.login': 'Sign in with *Librus*',
  'librus.button.register': 'Create an account with *Librus*',
  'librus.button.password': 'Set a new password with *Librus*',
  'librus.button.class': 'Confirm your class with *Librus*',
  'librus.or': 'or',
  'librus.title.signin': 'Sign in with Librus',
  'librus.title.class': 'Confirm your class with Librus',
  'librus.title.password': 'New password with Librus',
  'librus.heading.signin': 'Sign in with *Librus*',
  'librus.heading.class': 'Confirm your *class*',
  'librus.heading.password': 'Set a new *password*',
  'librus.lede.signin':
    'Librus confirms that you go to this school, and which class you are in. If you have no account yet, you make one in the next step.',
  'librus.lede.class': 'Librus confirms which class you are in.',
  'librus.lede.password': 'Librus confirms that it is you, and then you make up a new GorkaAPI password.',
  'librus.promise.forget': 'We delete your Librus login and password right away',
  'librus.promise.forgetMore':
    'We send them to Librus once and forget them. They never reach our database or our logs.',
  'librus.promise.read': 'We only check who you are, your class and your school',
  'librus.promise.readMore': 'We do not open your grades, attendance or messages.',
  'librus.promise.yearly': 'Once a school year',
  'librus.promise.yearlyMore': 'Your class changes in September, so that is when you confirm it again.',
  'librus.login': 'Librus login',
  'librus.loginHint': 'The Synergia one, for example 1234567u. A student account, not a parent one.',
  'librus.password': 'Librus password',
  'librus.submit': 'Check with Librus',
  'librus.independent': 'GorkaAPI is made by students. It is not connected with the company Librus.',
  'librus.useEmail': 'I would rather use my school email',
  'librus.profile.body':
    'Librus confirmed class {class}. Last step: pick a username and a new password for GorkaAPI.',
  'librus.profile.forgotten': 'Your Librus login and password are already deleted.',
  'librus.profile.haveAccount': 'I already have a GorkaAPI account and only want to confirm my class',
  'librus.profile.passwordHint': 'At least 10 characters. Make up a new one, not your Librus password.',

  'help.title': 'Help with creating an account',
  'help.headKicker': 'help, step by step',
  'help.tag': 'help',
  'help.back': 'Back',
  'help.stepOf': 'step {n} of {total}',
  'help.newTab': '(opens in a new tab)',
  'help.step.start': 'start',
  'help.step.name': 'your name',
  'help.step.address': 'your address',
  'help.step.mailbox': 'mailbox',
  'help.step.send': 'send the code',
  'help.step.code': 'enter the code',
  'help.step.profile': 'profile',
  'help.stepsDone': 'all steps done',
  'help.signIn': 'Sign in',
  'help.haveAccount': 'Already have a GorkaAPI account?',
  'help.start.else': 'Is it about something else?',

  'help.start.title': 'Let us set up your account',
  'help.start.question1': 'Do you have your own email?',
  'help.start.question2': 'And do you remember the password?',
  'help.start.noteHint': 'we mean your school mail',
  'help.start.lede':
    'You create a GorkaAPI account with your school email. We will walk you through it in 7 short steps, about 3 minutes.',
  'help.start.choices': 'Your answer',
  'help.start.yes': 'Yes, I have it and know the password',
  'help.start.yesBody': 'Great, let us go.',
  'help.start.unknown': 'I do not know my address',
  'help.start.unknownBody': 'We will work it out from your name.',
  'help.start.password': 'I forgot my mailbox password',
  'help.start.passwordBody': 'We will tell you who to ask.',

  'help.name.title': 'What is your name?',
  'help.name.body':
    'Type your first and last name as they are in the school register. We will use them to suggest your school address.',
  'help.name.first': 'First name',
  'help.name.firstHint': 'Only the first one, no middle name.',
  'help.name.last': 'Last name',
  'help.name.lastHint': 'Double-barrelled? Use a hyphen, e.g. Nowak-Kowalska.',
  'help.name.submit': 'Show my address',
  'help.name.privacy':
    'We do not store your name on the server. It is only used to suggest your address and display name. More in the',
  'help.name.privacyLink': 'privacy policy',
  'help.name.type': 'I know my address, let me type it',
  'help.name.typeBody': 'We will skip the suggestion from your name.',
  'help.name.known': 'Already know your address?',
  'help.name.knownLink': 'Continue with {email}',
  'help.name.error': 'Type your first and last name in letters and we will suggest the address.',

  'help.address.title': 'Is this your address?',
  'help.address.body':
    'School addresses look like this: surname.firstname, in lowercase and without Polish letters. If something is off, fix it in the field.',
  'help.address.preview': 'our guess',
  'help.address.label': 'Your school address',
  'help.address.check': 'One typo and the code flies into the void. Check it carefully.',
  'help.address.submit': 'Yes, that is my address',
  'help.address.other': 'Have a different one?',
  'help.address.otherBody': 'Do not know it, have another one, or want a private one?',
  'help.address.invalid': 'That address does not fit the school mail. Check it for a typo.',
  'help.address.polish':
    'School addresses have no Polish letters: ł is l, ż and ź are z, ą is a, and so on. We fixed that in the field, check it and confirm again.',
  'help.address.typeTitle': 'Type your school address',
  'help.address.typeBody':
    'School addresses look like this: surname.firstname, in lowercase and without Polish letters.',
  'help.address.typeSubmit': 'That is my address, next',

  'help.other.title': 'Have a different one?',
  'help.other.body': 'Pick what fits you.',
  'help.other.unknown': 'I do not know mine',
  'help.other.unknownBody': 'I do not know my school address.',
  'help.other.school': 'I have a school one, but different',
  'help.other.schoolBody': 'My address looks different or is an old one.',
  'help.other.private': 'I want to add my own (private)',
  'help.other.privateBody': 'I would rather use Gmail or another private mailbox.',
  'help.other.password': 'I forgot my mailbox password',
  'help.other.passwordBody': 'I know the address, not the password.',

  'help.unknown.title': 'Ask at school',
  'help.unknown.body': 'Every student has a school address and a mailbox password. If you do not know yours, ask:',
  'help.unknown.it': 'your IT teacher',
  'help.unknown.tutor': 'your form tutor',
  'help.unknown.say': 'Say it is about your school mail. Once you know the address, come back here.',
  'help.unknown.back': 'I have it, take me back',

  'help.school.title': 'A school address, but different',
  'help.school.body':
    'Maybe it is an old address, or maybe we missed something. Write us a ticket and we will look into it.',
  'help.school.label': 'Your school address',
  'help.school.submit': 'Write a ticket',
  'help.school.where': 'The ticket form opens next, with this address already in it.',
  'help.school.tryAgain': 'Actually, I will try the suggestion',

  'help.private.title': 'Why not a private one?',
  'help.private.body':
    'To be 100% sure you are from Górka, we need your school mail. Anyone can make a Gmail, only students have a school address.',
  'help.private.otherApp':
    'Signing in to another app? Check whether it has its own sign-in. Then you do not need GorkaAPI at all.',
  'help.private.ticketLead': 'Got a good reason?',
  'help.private.ticket': 'Write a ticket',
  'help.private.replyTo': 'We will reply to the address you give in the form.',
  'help.private.useSchool': 'Fine, I will use my school one',

  'help.password.title': 'Forgot your mailbox password?',
  'help.password.body':
    'The school sets the mailbox password, not us, so we cannot change it from here. Ask your IT teacher to reset it.',
  'help.password.gorka': 'Do you mean the password of a GorkaAPI account you already have? That is different:',
  'help.password.reset': 'reset your GorkaAPI password',
  'help.password.back': 'I have it, take me back',

  'help.mailbox.title': 'Sign in to your mailbox',
  'help.mailbox.body': 'The code will arrive in your school mailbox. Open it now in a new tab and sign in.',
  'help.mailbox.login': 'login',
  'help.mailbox.password': 'password',
  'help.mailbox.passwordValue': 'the one for your school mail',
  'help.mailbox.open': 'Open school mail',
  'help.mailbox.stay': 'Keep the mailbox open and come back to this tab.',
  'help.mailbox.next': 'I am signed in, next',
  'help.mailbox.forgot': 'I forgot my mailbox password',

  'help.send.title': 'Send yourself a code',
  'help.send.body': 'We will send a six digit code to this address. It is valid for 10 minutes.',
  'help.send.label': 'School address',
  'help.send.submit': 'Send me a code',
  'help.send.subject': 'Look for a mail titled "Your GorkaAPI code". Not there? Check the junk folder.',

  'help.done.title': 'Your account is ready!',
  'help.done.body': 'Your GorkaAPI account works, and this browser is signed in to it.',
  'help.done.login': 'username',
  'help.done.email': 'address',
  'help.done.next': 'One last thing: in Górka Guesser, press "Zaloguj szkolnym kontem" (sign in with school account).',
  'help.done.back': 'Back to Górka Guesser',
  'help.done.account': 'My GorkaAPI account',


  'consent.headKicker': 'consent',
  'consent.heading': 'What the app *sees*',
  'consent.as': 'Signed in as',
  'consent.switch': 'Not you? Switch account',
  'consent.willBeAble': 'If you allow it, it will be able to:',
  'consent.neverPassword':
    'It will never see your password. You can revoke access at any time from your GorkaAPI account.',
  'consent.allow': 'Allow',
  'consent.cancel': 'Cancel',
  'consent.deny': 'Do not allow',

  'confirmLogin.headKicker': 'confirm',
  'confirmLogin.heading': 'Is this *you?*',
  'confirmLogin.asYou': 'You will sign in as:',
  'confirmLogin.notYou':
    'Not you? Choose "Another account". Did not click anything like this? Press "Cancel". Nothing will be shared.',
  'confirmLogin.continue': 'Yes, sign me in',
  'confirmLogin.switch': 'Another account',

  'continue.headKicker': 'one moment',
  'continue.title': 'Moving on',
  'continue.heading': 'On our *way*',
  'continue.body': 'No need to press anything, you will be back in the app in a moment.',
  'continue.late': 'Still here? If the app has already opened, close this page. If not:',
  'continue.link': 'continue',

  'scope.openid': 'Know it is you, by an anonymous account number',
  'scope.profile': 'See your name and username',
  'scope.email': 'See your school email and if it is confirmed',
  'scope.class': 'See your class and if Librus confirmed it, your role and if you have graduated',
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
  'account.classVerified': 'class confirmed',
  'account.classUntil': 'class confirmed until',
  'account.apps': 'Your apps',
  'account.signout': 'Sign out',

  // tickets: /zgloszenia (the author) and /panel (teachers and admins)
  'role.STUDENT': 'student',
  'role.TEACHER': 'teacher',
  'role.ADMIN': 'administrator',

  'ticket.link': 'Write to us',
  'ticket.headKicker': 'tickets',
  'ticket.mine': 'Your tickets',
  'ticket.mineNone': 'You have no tickets yet.',
  'ticket.mineNoneBody': 'Something broken, or a question? Write to us. We answer here and by email.',
  'ticket.new': 'New ticket',
  'ticket.number': 'no. {n}',

  'ticket.form.title': 'Write to us',
  'ticket.form.body':
    'Tickets are read by the GorkaAPI admins and by teachers at this school. You get the answer by email and see it on the ticket page.',
  'ticket.form.faster': 'Faster, with no waiting:',
  'ticket.form.reset': 'a new password',
  'ticket.form.register': 'creating an account step by step',
  'ticket.form.signIn': 'Have an account?',
  'ticket.form.signInLink': 'Sign in',
  'ticket.form.signInWhy': ' and you will find the ticket on your account later.',
  'ticket.form.as': 'You are writing as {name}. The answer goes to {email}.',
  'ticket.form.asNoAddress': 'You are writing as {name}. You will find the answer in your tickets.',
  'ticket.form.category': 'What is it about?',
  'ticket.form.name': 'First name',
  'ticket.form.email': 'Email for the answer',
  'ticket.form.emailHint': 'One you can open right now. It does not have to be a school one.',
  'ticket.form.subject': 'Subject',
  'ticket.form.message': 'Message',
  'ticket.form.messageHint': 'What happened, and on which page? Leave out passwords and codes from emails.',
  'ticket.form.submit': 'Send the ticket',

  'ticket.category.konto': 'Account and address',
  'ticket.category.logowanie': 'Signing in and passwords',
  'ticket.category.apka': 'A school app',
  'ticket.category.blad': 'A bug on this site',
  'ticket.category.inne': 'Something else',

  'ticket.prefill.subject': 'My school address does not work',
  'ticket.prefill.body': 'The address this is about: {email}',

  'ticket.error.category': 'Pick what the ticket is about.',
  'ticket.error.name': 'Type your first name, {name} characters at most.',
  'ticket.error.email': 'Type a valid email address, or we have no way to answer.',
  'ticket.error.subject': 'Type a subject, {subject} characters at most.',
  'ticket.error.body': 'Type a message, {body} characters at most.',

  // The author's words for a status. The team's are under panel.status.
  'ticket.status.OPEN': 'waiting for an answer',
  'ticket.status.ANSWERED': 'answered',
  'ticket.status.CLOSED': 'closed',

  'ticket.ok.new': 'Ticket sent. The answer will come to {email}.',
  'ticket.ok.newNoAddress': 'Ticket sent. The answer will appear on this page.',
  'ticket.ok.reply': 'Message added.',
  'ticket.ok.closed': 'Ticket closed. If the problem comes back, just write here again.',
  'ticket.keep.title': 'Save this link',
  'ticket.keep.body':
    'It is the only way back to this ticket, because you are writing without an account. Keep it to yourself. It also comes in the email with the answer.',
  'ticket.thread': 'Conversation',
  'ticket.from.you': 'You',
  'ticket.from.team': 'GorkaAPI team',
  'ticket.reply': 'Add something',
  'ticket.replyClosed': 'Problem back? Write to us',
  'ticket.replySubmit': 'Send',
  'ticket.close': 'This is sorted',

  'panel.title': 'Tickets',
  'panel.badge': 'panel',
  'panel.nav': 'Panel',
  'panel.nav.tickets': 'Tickets',
  'panel.nav.apps': 'Apps',
  'panel.nav.teachers': 'Teachers',
  'panel.waiting': 'waiting: {n}',
  'panel.tabs': 'Which tickets',
  'panel.tab.nowe': 'To answer',
  'panel.tab.odpowiedziane': 'Waiting for the author',
  'panel.tab.zamkniete': 'Closed',
  'panel.none.nowe': 'Nobody is waiting for an answer right now.',
  'panel.none.odpowiedziane': 'We are not waiting to hear from anyone.',
  'panel.none.zamkniete': 'No closed tickets yet.',
  'panel.guest': 'no account',
  'panel.messages': 'messages: {n}',
  'panel.prev': 'Previous page',
  'panel.next': 'Next page',
  'panel.back': 'All tickets',
  'panel.status.OPEN': 'to answer',
  'panel.status.ANSWERED': 'waiting for the author',
  'panel.status.CLOSED': 'closed',
  'panel.author': 'Who is writing',
  'panel.name': 'name',
  'panel.category': 'category',
  'panel.sent': 'sent',
  'panel.unverified':
    'This person has no account and nobody checked that the address is theirs. Do not share anything about other people, and do not change an account because of this message alone.',
  'panel.reply': 'Your answer',
  'panel.replyHint': 'The author gets it by email, signed “GorkaAPI team”.',
  'panel.replyHintNoAddress': 'This account has no email. The author reads it in their tickets.',
  'panel.send': 'Send the answer',
  'panel.sendClose': 'Send and close',
  'panel.actions': 'Ticket',
  'panel.close': 'Close ticket',
  'panel.reopen': 'Open again',
  'panel.delete': 'Delete the ticket',
  'panel.deleteWarn': 'The whole conversation goes, for the author too. This cannot be undone.',
  'panel.deleteYes': 'Yes, delete it for good',

  'panel.ok.sent': 'Answer saved and sent by email.',
  'panel.ok.noAddress': 'Answer saved. The author has no email on the account and will read it in their tickets.',
  'panel.ok.notMailed':
    'The answer is saved, but the email did not go out. The author will only see it on the ticket page.',
  'panel.ok.closed': 'Ticket closed.',
  'panel.ok.reopened': 'Ticket open again.',
  'panel.ok.deleted': 'Ticket deleted.',
  'panel.ok.approved': 'Done, this person has the teacher role now.',
  'panel.ok.rejected': 'Request refused.',
  'panel.ok.alreadyDecided': 'Somebody has already decided this request, so nothing changed. The list below shows who has the role.',
  'panel.ok.revoked': 'Teacher role taken away.',

  'panel.apps.title': 'Apps',
  'panel.apps.body':
    'Every app that takes a GorkaAPI sign-in. This is a view only: an app is changed by its author.',
  'panel.apps.none': 'Nobody has registered an app yet.',
  'panel.apps.owner': 'author',
  'panel.apps.noOwner': 'no author on record',
  'panel.apps.where': 'addresses',

  'panel.teachers.title': 'Teachers',
  'panel.teachers.body':
    'A teacher reads and answers every ticket, and school apps are told that they are a teacher. Approve only people you know teach at the school.',
  'panel.teachers.pending': 'Requests',
  'panel.teachers.pendingNone': 'Nobody is asking for the teacher role right now.',
  'panel.teachers.list': 'Have the role',
  'panel.teachers.listNone': 'Nobody has the teacher role yet.',
  'panel.teachers.approve': 'Approve',
  'panel.teachers.reject': 'Refuse',
  'panel.teachers.revoke': 'Take the role away',

  'teacher.title': 'I am a teacher',
  'teacher.body':
    'A teacher answers students’ tickets and sees every app connected to GorkaAPI. First an administrator confirms that you teach at this school.',
  'teacher.note': 'What do you teach? (optional)',
  'teacher.noteHint': 'It helps the administrator recognise you.',
  'teacher.submit': 'Send the request',
  'teacher.pending': 'Your request is waiting for an administrator. We will email you once it is approved.',
  'teacher.rejected': 'An administrator did not confirm this role. If that is a mistake, send the request again.',
  'teacher.back': 'Back to your account',
  'register.profile.teacher': 'I am a teacher',
  'register.profile.teacherHint': 'An administrator will confirm it. Until then you have an ordinary account.',
  'account.tickets': 'Your tickets',
  'account.panel': 'Open the panel',
  'account.teacherPending': 'teacher role: waiting',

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
    'The full address we send the code back to. It has to match character for character. No wildcards, and plain http only on localhost and local network addresses (192.168.x.x).',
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
  'forgot.title': 'Reset your password',
  'forgot.heading': 'Reset your *password*',
  'forgot.email': 'School email',
  'forgot.submit': 'Send me a reset link',
  'forgot.sentTitle': 'Check your mail',
  'forgot.sentHeading': 'Check your *mail*',
  'forgot.sentBody':
    'If that address belongs to an account, a reset link is on its way. It is valid for 30 minutes.',
  'reset.headKicker': 'new password',
  'reset.title': 'Choose a new password',
  'reset.heading': 'Choose a new *password*',
  'reset.help': 'At least 10 characters. Pick something you have not used elsewhere.',
  'reset.password': 'New password',
  'reset.submit': 'Set new password',

  'error.headKicker': 'error',
  'oidc.error.title': 'Sign-in did not work',
  'oidc.error.redirectUri': 'This app wanted to send you back to an address that is not in its GorkaAPI settings, so we stopped the sign-in.',
  'oidc.error.client': 'We do not know the app that sent you here. It may have been deleted, or its settings have a typo.',
  'oidc.error.pkce': 'This app sent an incomplete sign-in request (the PKCE protection is missing), so we did not accept it.',
  'oidc.error.scope': 'This app asks for data GorkaAPI does not share.',
  'oidc.error.responseType': 'This app tries to sign in in a way GorkaAPI does not support.',
  'oidc.error.expired': 'This sign-in request was already used, or it expired. If the app signed you in, close this page. If not, go back to it and press sign in again.',
  'oidc.error.generic': 'Something went wrong with this sign-in request. Go back to the app and try again.',
  'oidc.error.whoseFault': 'Your account is fine. If this keeps happening, tell the app\'s author and show them the details below.',
  'oidc.error.details': 'Details for the app\'s author',
  'oidc.logout.kicker': 'sign out',
  'oidc.logout.title': 'Sign out of GorkaAPI?',
  'oidc.logout.message': 'An app asks to sign you out of GorkaAPI in this browser.',
  'oidc.logout.messageApp': '{app} asks to sign you out of GorkaAPI in this browser.',
  'oidc.logout.yes': 'Yes, sign me out',
  'oidc.logout.no': 'No, keep me signed in',
  'oidc.loggedOut.title': 'Signed out',
  'oidc.loggedOut.message': 'You are signed out of GorkaAPI. You can close this tab.',
  'oidc.loggedOut.messageApp': 'You are signed out of {app} and GorkaAPI. You can close this tab.',
  'error.title': 'Something went wrong',
  'error.generic': 'Sorry, that did not work. Try again in a moment.',
  'error.notFoundTitle': 'Not found',
  'error.notFound': 'This page does not exist.',
  'error.expiredTitle': 'This request expired',
  'error.expiredHeading': 'Time is *up*',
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
  'error.invalid_username':
    'Username: 3-30 characters, lowercase letters without Polish ones, digits, dot, dash or underscore. It starts and ends with a letter or digit.',
  'error.invalid_display_name': 'Type a display name, at most 80 characters.',
  'error.invalid_class': 'Type the class without spaces, for example 3b.',
  'error.too_many_requests': 'Too many requests. Try again shortly.',
  'error.too_many_requests.email':
    'This address was used a moment ago. If a message from us arrived, use it (check the junk folder too). We can send another one in {wait}.',
  'error.too_many_requests.ip':
    'A lot of codes just went out from this network, probably half the school is signing up. Try again in {wait}.',
  'error.too_many_requests.ticket': 'That is a lot at once. Try again in {wait}.',
  'error.forbidden': 'You do not have access to this page.',
  'error.not_found': 'There is nothing like that here. It may have been deleted, or the link is incomplete.',
  'error.unauthorized': 'Sign in first.',
  'error.unauthorized.bad_credentials': 'Wrong username or password.',
  'error.email_not_verified': 'Verify your school email address first.',
  'error.librus_credentials': 'Librus did not accept that login or password.',
  'error.librus_captcha':
    'Librus wants to check that you are not a robot. Sign in once at synergia.librus.pl and come back here.',
  'error.librus_busy': 'Librus is asking for a short break. Try again in a few minutes.',
  'error.librus_unavailable': 'Librus is not answering right now. Try again later.',
  'error.librus_wrong_school': 'That Librus account is from another school.',
  'error.librus_not_student': 'Sign in with a student account. A parent or teacher account does not work here.',
  'error.librus_taken': 'That Librus account already belongs to a GorkaAPI account. Sign in with Librus.',
  'error.librus_other_person':
    'That Librus account belongs to someone other than the GorkaAPI account signed in here. Sign out and use your own.',
  'error.librus_no_account': 'No GorkaAPI account is connected to that Librus account.',
  'error.librus_expired': 'A new school year has started. Confirm your class with the "Sign in with Librus" button.',
  'error.first_party':
    'This is a first-party app. Only an admin can delete it, so that nobody switches off the whole school’s login with one click.',
  // One code, refused for several reasons; the panel picks the reason's own line.
  'error.invalid_redirect_uri.wildcard': 'Wildcards are not allowed: {uri}',
  'error.invalid_redirect_uri.not_absolute': 'Not an absolute URL: {uri}',
  'error.invalid_redirect_uri.fragment': 'A redirect URI cannot have a fragment: {uri}',
  'error.invalid_redirect_uri.scheme': 'Only http and https are supported: {uri}',
  'error.invalid_redirect_uri.plain_http':
    'Plain http is only allowed on localhost and local network addresses (192.168.x.x, 10.x.x.x, 172.16-31.x.x). Use https for {host}.',
  'error.invalid_redirect_uri.none': 'Register at least one redirect URI.',
  'error.invalid_redirect_uri.too_many': 'At most {max} redirect URIs.',
  'error.invalid_redirect_uri.duplicate': 'The same redirect URI is listed twice.',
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
  'docs.aiSkill': 'Skill for AI',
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

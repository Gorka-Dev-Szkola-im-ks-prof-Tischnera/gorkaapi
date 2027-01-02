/**
 * The legal and accessibility documents, in both languages.
 *
 * They live here rather than in `i18n.ts` for one reason: shape. Everything in
 * the dictionary is a short string that a view drops into place, while these
 * are whole documents with an order, headings and lists. Flattening them into
 * a few hundred dotted keys would make both files harder to read and neither
 * of them correct.
 *
 * `legal.ejs` renders any of these. Adding a section is a matter of adding it
 * here, in both languages, and nothing else.
 *
 * How to edit safely:
 *   - Build blocks with the helpers below: p('one paragraph'), ul('item',
 *     'item') and rows({ name, purpose, life }) for the cookie table (plus
 *     the rarer `links` and `settings` block kinds in LegalBlock). Text is
 *     escaped when rendered, so no HTML or markdown goes in these strings.
 *   - Change `pl` and `en` together, section for section. tests/legal.test.ts
 *     only checks that both languages have every document with the same
 *     number of sections, so a sentence changed in one language alone will
 *     not be caught.
 *   - Bump `updated` (in both languages) whenever the meaning of a document
 *     changes, not for typo fixes. It is shown to readers as the date of the
 *     version they are reading.
 *   - Section ids become URL anchors (/privacy#jakie-dane), so renaming one
 *     breaks links to it. Ids are per language and need not match.
 */

import type { Lang } from './i18n.js';

export type LegalSlug = 'terms' | 'privacy' | 'cookies' | 'accessibility';

/** One row of the cookie table: what it is, why it exists, how long it lives. */
export interface LegalRow {
  name: string;
  purpose: string;
  life: string;
}

export type LegalBlock =
  | { kind: 'p'; text: string }
  | { kind: 'ul'; items: string[] }
  | { kind: 'rows'; rows: LegalRow[] }
  | { kind: 'links'; items: Array<{ label: string; href: string }> }
  /** Slot for the live accessibility form. Only the accessibility doc uses it. */
  | { kind: 'settings' };

export interface LegalSection {
  id: string;
  title: string;
  blocks: LegalBlock[];
}

export interface LegalDoc {
  slug: LegalSlug;
  title: string;
  kicker: string;
  updated: string;
  intro: string;
  sections: LegalSection[];
}

export const LEGAL_PATHS: Record<LegalSlug, string> = {
  terms: '/terms',
  privacy: '/privacy',
  cookies: '/cookies',
  accessibility: '/accessibility',
};

const p = (text: string): LegalBlock => ({ kind: 'p', text });
const ul = (...items: string[]): LegalBlock => ({ kind: 'ul', items });
const rows = (...list: LegalRow[]): LegalBlock => ({ kind: 'rows', rows: list });

const pl: Record<LegalSlug, LegalDoc> = {
  terms: {
    slug: 'terms',
    title: 'Regulamin',
    kicker: 'zasady korzystania',
    updated: 'styczeń 2027',
    intro: 'Po co jest GorkaAPI, kto może mieć konto i czego nie wolno.',
    sections: [
      {
        id: 'czym-jest',
        title: 'Czym jest GorkaAPI',
        blocks: [
          p(
            'GorkaAPI to serwis logowania dla jednej szkoły. Weryfikujesz się raz szkolnym adresem e-mail, a potem logujesz się jednym przyciskiem do aplikacji zbudowanych przez uczniów tej szkoły. Nie jest to serwis komercyjny: prowadzą go uczniowie, kod jest otwarty, nie ma reklam.',
          ),
          p(
            'Korzystanie z serwisu oznacza akceptację tego regulaminu. Jeśli się z nim nie zgadzasz, nie zakładaj konta.',
          ),
        ],
      },
      {
        id: 'kto-moze',
        title: 'Kto może założyć konto',
        blocks: [
          ul(
            'Konto może założyć osoba posiadająca aktywny szkolny adres e-mail w dozwolonej domenie albo konto ucznia tej szkoły w Librusie.',
            'Rejestracja z adresu prywatnego jest niemożliwa i nie ma od tego wyjątków.',
            'Absolwenci zachowują konto po ukończeniu szkoły, z oznaczeniem roli.',
            'Jedna osoba może mieć jedno konto.',
            'Konto założone przez Librusa działa do końca sierpnia danego roku szkolnego. Potem trzeba potwierdzić klasę jeszcze raz, tym samym sposobem. Nie dotyczy to konta, do którego dodasz szkolny adres e-mail.',
          ),
        ],
      },
      {
        id: 'konto-i-haslo',
        title: 'Konto i hasło',
        blocks: [
          ul(
            'Hasło jest Twoje i tylko Twoje. Nie udostępniaj go nikomu, także nauczycielom i administratorom serwisu.',
            'Odpowiadasz za wszystko, co dzieje się na Twoim koncie.',
            'Jeśli podejrzewasz, że ktoś poznał Twoje hasło, zmień je natychmiast i zgłoś to administratorowi.',
            'GorkaAPI nigdy nie poprosi Cię o hasło mailem ani na czacie. Hasło podajesz wyłącznie na stronie logowania tego serwisu.',
            'Nazwa użytkownika i wyświetlana nazwa nie mogą zawierać wulgaryzmów, treści obraźliwych ani danych osobowych innych osób.',
          ),
        ],
      },
      {
        id: 'co-widza-apki',
        title: 'Co widzą aplikacje',
        blocks: [
          p(
            'Przy pierwszym logowaniu do danej aplikacji zobaczysz ekran zgody z listą tego, o co prosi. Aplikacja dostaje wyłącznie to, na co się zgodzisz, i nigdy nie widzi Twojego hasła.',
          ),
          ul(
            'openid: anonimowy numer Twojego konta, po którym aplikacja rozpoznaje, że to znowu Ty.',
            'profile: nazwa użytkownika i wyświetlana nazwa.',
            'email: szkolny adres e-mail i informacja, czy jest zweryfikowany (konto założone przez Librusa nie ma go, dopóki go nie dodasz).',
            'class: klasa, informacja, czy potwierdził ją Librus, rola w szkole i to, czy jesteś absolwentem.',
            'offline_access: możliwość pozostania zalogowanym bez pytania Cię za każdym razem.',
          ),
          p(
            'Zgodę możesz cofnąć w każdej chwili w ustawieniach konta. Po cofnięciu aplikacja przestaje mieć dostęp, ale dane, które już pobrała, pozostają u niej. Rozliczasz się z tym z jej autorem, nie z nami.',
          ),
        ],
      },
      {
        id: 'zasady',
        title: 'Czego nie wolno',
        blocks: [
          ul(
            'Prób logowania cudzym kontem, zgadywania haseł i obchodzenia limitów prób.',
            'Automatycznego odpytywania serwisu w sposób, który go obciąża lub psuje innym.',
            'Podszywania się pod inną osobę, nauczyciela lub aplikację.',
            'Rejestrowania aplikacji podszywającej się pod cudzą, w tym używania jej nazwy lub logo.',
            'Zbierania danych innych uczniów w celach innych niż działanie Twojej aplikacji.',
          ),
        ],
      },
      {
        id: 'dla-devow',
        title: 'Zasady dla autorów aplikacji',
        blocks: [
          p(
            'Rejestrując aplikację, bierzesz na siebie odpowiedzialność za dane uczniów, które przez nią przechodzą.',
          ),
          ul(
            'Proś wyłącznie o zakresy, których naprawdę używasz.',
            'Nie proś użytkownika o hasło do GorkaAPI. Nigdy, pod żadnym pozorem.',
            'PKCE jest wymagane. Aplikacja bez niego nie zaloguje nikogo.',
            'Trzymaj client secret po stronie serwera. Sekret w kodzie działającym w przeglądarce jest sekretem publicznym.',
            'Podawaj dokładne redirect URI. Adresy z symbolami wieloznacznymi nie są przyjmowane.',
            'Nie odsprzedawaj ani nie przekazuj danych uczniów nikomu spoza swojej aplikacji.',
            'Usuwaj dane ucznia, który o to poprosi, i wskaż w swojej aplikacji, jak to zrobić.',
          ),
          p(
            'Administrator może wyłączyć aplikację naruszającą te zasady bez uprzedzenia. Jest to wyłącznie środek ochrony kont uczniów, nie kara za jakość kodu.',
          ),
        ],
      },
      {
        id: 'dostepnosc-uslugi',
        title: 'Dostępność usługi',
        blocks: [
          p(
            'Serwis dostarczany jest w stanie, w jakim jest, bez gwarancji ciągłości działania. Jest to projekt uczniowski utrzymywany po lekcjach: mogą zdarzyć się przerwy, a dane mogą zostać utracone w wyniku awarii. Jeśli budujesz aplikację, która musi działać zawsze, nie opieraj jej wyłącznie na GorkaAPI.',
          ),
        ],
      },
      {
        id: 'zawieszenie',
        title: 'Zawieszenie i usunięcie konta',
        blocks: [
          ul(
            'Konto naruszające regulamin może zostać zawieszone lub usunięte.',
            'Konto możesz usunąć sam, zgłaszając to administratorowi.',
            'Usunięcie konta unieważnia wszystkie zgody dla aplikacji i wszystkie aktywne sesje.',
          ),
        ],
      },
      {
        id: 'zmiany',
        title: 'Zmiany regulaminu',
        blocks: [
          p(
            'Regulamin może się zmienić, na przykład gdy dojdzie nowy zakres danych albo nowa funkcja. Data ostatniej zmiany widnieje na górze strony. Dalsze korzystanie z serwisu po zmianie oznacza jej akceptację.',
          ),
        ],
      },
    ],
  },

  privacy: {
    slug: 'privacy',
    title: 'Polityka prywatności',
    kicker: 'twoje dane',
    updated: 'styczeń 2027',
    intro: 'Co zbieramy, po co, komu to trafia i jak długo to trzymamy.',
    sections: [
      {
        id: 'administrator',
        title: 'Kto przetwarza dane',
        blocks: [
          p(
            'Administratorem danych jest zespół uczniowski prowadzący GorkaAPI w ramach szkoły. Serwis nie jest przedsięwzięciem komercyjnym, nie sprzedaje danych i nie wyświetla reklam.',
          ),
          p(
            'W sprawach dotyczących danych osobowych skontaktuj się z opiekunem projektu lub administratorem szkolnym.',
          ),
        ],
      },
      {
        id: 'jakie-dane',
        title: 'Jakie dane zbieramy',
        blocks: [
          ul(
            'Szkolny adres e-mail oraz data jego weryfikacji.',
            'Nazwa użytkownika i wyświetlana nazwa.',
            'Klasa, rola w szkole i data ukończenia szkoły, jeśli została podana.',
            'Hasło, wyłącznie w postaci skrótu argon2id. Nie przechowujemy go w postaci jawnej i nie da się go odczytać.',
            'Opcjonalny zapasowy adres e-mail do odzyskiwania konta.',
            'Jeśli korzystasz z Librusa: klasę, datę jej potwierdzenia, datę, do której jest ważne, i nieodwracalny kod (HMAC) Twojego loginu, po którym rozpoznajemy to samo konto za rok. Z Librusa odczytujemy tylko imię i nazwisko, login, klasę i nazwę szkoły. Nie otwieramy ocen, frekwencji ani wiadomości.',
            'Loginu i hasła do Librusa nie zbieramy. Przechodzą przez nasz serwer jeden raz, prosto do Librusa, i znikają, gdy tylko odpowie. Nie trafiają do bazy ani do logów.',
            'Kody weryfikacyjne i tokeny resetu hasła, także wyłącznie w postaci skrótów, wraz z liczbą prób.',
            'Jeśli włączysz weryfikację dwuetapową: zaszyfrowany klucz, z którego aplikacja w telefonie liczy kody, i skróty niewykorzystanych kodów zapasowych. Usuwamy je, gdy ją wyłączysz. Numeru telefonu nie zbieramy.',
            'Sesje logowania oraz zgody wydane aplikacjom (który uczeń, jakiej aplikacji, na jakie zakresy).',
            'Aplikacje zarejestrowane przez Ciebie jako autora: nazwa, logo, adresy powrotu i skrót sekretu.',
            'Zgłoszenia, które do nas wysyłasz: temat, treść i cała rozmowa. Jeśli piszesz bez konta, także imię i adres e-mail do odpowiedzi.',
            'Prośba o rolę nauczyciela: krótki opis, jeśli go podasz, i decyzja administratora.',
            'Techniczne liczniki limitów zapytań, potrzebne do powstrzymania ataków siłowych.',
            'Imię i nazwisko wpisane w pomocy przy zakładaniu konta (/pomoc). Służą tylko do podpowiedzi szkolnego adresu i do wypełnienia pola „Wyświetlana nazwa”. Nie zapisujemy ich na serwerze: podróżują w adresie strony, więc zostają w historii przeglądarki (na wspólnym komputerze, na przykład w pracowni, użyj okna prywatnego), a do kroku z profilem przez najwyżej 30 minut w ciasteczku gorka_reg_name.',
          ),
          p(
            'Logi serwera zapisują metodę, ścieżkę, kod odpowiedzi i czas obsługi żądania. Nie zapisują adresów IP ani zawartości zapytań, bo w adresach podróżują kody weryfikacyjne.',
          ),
        ],
      },
      {
        id: 'po-co',
        title: 'Po co ich używamy',
        blocks: [
          ul(
            'Aby potwierdzić, że jesteś uczniem lub pracownikiem tej szkoły.',
            'Aby utrzymać Twoje zalogowanie i wydać aplikacjom tokeny, na które się zgodziłeś.',
            'Aby umożliwić odzyskanie konta po zapomnianym haśle.',
            'Aby powstrzymać nadużycia: zgadywanie haseł, spam rejestracyjny, przeciążanie serwisu.',
            'Aby autor aplikacji mógł zarządzać swoimi aplikacjami.',
            'Aby odpowiedzieć na Twoje zgłoszenie.',
          ),
        ],
      },
      {
        id: 'podstawa',
        title: 'Podstawa prawna (RODO)',
        blocks: [
          ul(
            'Art. 6 ust. 1 lit. b: przetwarzanie niezbędne do świadczenia usługi logowania, o którą prosisz.',
            'Art. 6 ust. 1 lit. a: zgoda, którą wydajesz osobno każdej aplikacji na ekranie zgody i którą możesz cofnąć.',
            'Art. 6 ust. 1 lit. f: uzasadniony interes w postaci bezpieczeństwa kont i powstrzymywania nadużyć.',
          ),
        ],
      },
      {
        id: 'komu',
        title: 'Komu przekazujemy dane',
        blocks: [
          p(
            'Aplikacjom, którym sam wydasz zgodę, i tylko w zakresie, na który się zgodzisz. Listę wydanych zgód widzisz w ustawieniach konta i możesz je tam cofnąć.',
          ),
          p(
            'Poza tym dane trafiają wyłącznie do dostawców niezbędnych do działania serwisu: hostingu aplikacji i bazy danych oraz usługi wysyłki poczty, która dostarcza kody weryfikacyjne, linki resetu hasła i odpowiedzi na zgłoszenia. Nie korzystamy z narzędzi analitycznych, sieci reklamowych ani skryptów śledzących.',
          ),
          p(
            'Gdy sam wybierzesz logowanie przez Librusa, Twój login i hasło do Librusa wysyłamy do Librus Synergia, żeby sprawdzić, kim jesteś. Librus widzi wtedy zwykłe logowanie na Twoje konto. GorkaAPI nie jest związane z firmą Librus.',
          ),
          p(
            'Zgłoszenia (/zgloszenia) czytają administratorzy GorkaAPI i nauczyciele z tej szkoły, których rolę potwierdził administrator. Widzą treść rozmowy oraz Twoją nazwę, klasę, rolę i adres e-mail, a gdy piszesz bez konta: podane imię i adres. Nauczyciele widzą też listę aplikacji podłączonych do GorkaAPI i ich autorów.',
          ),
        ],
      },
      {
        id: 'jak-dlugo',
        title: 'Jak długo je trzymamy',
        blocks: [
          ul(
            'Dane konta: przez cały czas istnienia konta.',
            'Login i hasło do Librusa: kilka sekund, tylko w pamięci serwera, do chwili gdy Librus odpowie.',
            'Potwierdzenie klasy z Librusa: ważne do końca sierpnia danego roku szkolnego.',
            'Sesja logowania: 12 godzin, odnawiana w trakcie korzystania.',
            'Kody weryfikacyjne: 10 minut. Linki resetu hasła: 30 minut.',
            'Tokeny odświeżania i zgody dla aplikacji: do 30 dni od ostatniego użycia albo do cofnięcia zgody.',
            'Zgłoszenia ucznia i prośba o rolę nauczyciela: tak długo jak konto. Zgłoszenia wysłane bez konta: do usunięcia przez administratora, o co możesz poprosić w samym zgłoszeniu.',
            'Liczniki limitów zapytań: do końca okna czasowego, czyli najwyżej doby.',
            'Po usunięciu konta dane są kasowane razem z nim, a powiązane zgody i sesje przestają działać natychmiast.',
          ),
        ],
      },
      {
        id: 'prawa',
        title: 'Twoje prawa',
        blocks: [
          ul(
            'Dostęp do swoich danych i otrzymanie ich kopii.',
            'Sprostowanie danych nieprawidłowych.',
            'Usunięcie konta i powiązanych danych.',
            'Ograniczenie przetwarzania i sprzeciw wobec przetwarzania opartego na uzasadnionym interesie.',
            'Przeniesienie danych w ustrukturyzowanym formacie.',
            'Cofnięcie zgody wydanej aplikacji, w każdej chwili i bez podawania powodu.',
            'Skarga do Prezesa Urzędu Ochrony Danych Osobowych, jeśli uważasz, że przetwarzanie narusza RODO.',
          ),
        ],
      },
      {
        id: 'bezpieczenstwo',
        title: 'Bezpieczeństwo',
        blocks: [
          ul(
            'Hasła są hashowane algorytmem argon2id. Nigdy nie są zapisywane w postaci jawnej.',
            'Loginu i hasła do Librusa nie zapisujemy nigdzie, nawet w postaci skrótu hasła. Z kodu, który zostaje, nie da się odczytać loginu bez klucza trzymanego poza bazą.',
            'Cała komunikacja idzie po HTTPS.',
            'Ciasteczka sesji są httpOnly i SameSite=Lax, a w produkcji dodatkowo Secure.',
            'Strony serwisu nie wykonują żadnego JavaScriptu: polityka bezpieczeństwa treści blokuje skrypty w całości.',
            'Każda aplikacja musi używać PKCE, więc przechwycony kod autoryzacyjny jest bezużyteczny.',
            'Sekrety aplikacji przechowujemy wyłącznie w postaci skrótów. Zgubionego sekretu nie da się odczytać, można go tylko wymienić.',
          ),
        ],
      },
    ],
  },

  cookies: {
    slug: 'cookies',
    title: 'Polityka cookies',
    kicker: 'ciasteczka',
    updated: 'styczeń 2027',
    intro: 'Krótka lista, bo używamy tylko tego, co jest niezbędne.',
    sections: [
      {
        id: 'zasada',
        title: 'Zasada',
        blocks: [
          p(
            'GorkaAPI nie korzysta z analityki, reklam ani plików śledzących. Nie ma tu banera zgody, bo nie ma na co się zgadzać: każde ciasteczko poniżej jest niezbędne do działania logowania albo zapisuje ustawienie, o które sam poprosiłeś.',
          ),
          p(
            'Wszystkie są ustawiane przez ten serwis. Żadne nie należy do podmiotu trzeciego i żadne nie opuszcza tej domeny.',
          ),
        ],
      },
      {
        id: 'niezbedne',
        title: 'Ciasteczka niezbędne',
        blocks: [
          rows(
            {
              name: 'gorka_sid',
              purpose:
                'Utrzymuje Twoje zalogowanie w GorkaAPI. Podpisane, httpOnly, niedostępne dla żadnego skryptu.',
              life: '12 godzin, odnawiane w trakcie korzystania',
            },
            {
              name: '_session',
              purpose:
                'Sesja serwera OpenID Connect. Dzięki niej kolejne logowanie do znanej aplikacji nie wymaga ponownego podawania hasła.',
              life: 'do wylogowania',
            },
            {
              name: '_interaction, _interaction_resume',
              purpose:
                'Pamiętają jedno trwające logowanie: z której aplikacji przyszedłeś i dokąd wrócić po podaniu hasła lub wyrażeniu zgody.',
              life: 'do 30 minut, kasowane po zakończeniu logowania',
            },
            {
              name: 'gorka_step',
              purpose:
                'Tylko przy weryfikacji dwuetapowej: pamięta, że hasło się zgadzało, i czeka na kod z aplikacji. Samo nikogo nie loguje.',
              life: 'do 10 minut, kasowane po wpisaniu kodu',
            },
            {
              name: 'gorka_reg, gorka_reg_return, gorka_reg_name',
              purpose:
                'Prowadzą przez zakładanie konta: pierwsze pamięta, że kod z maila się zgadzał albo co potwierdził Librus (imię i nazwisko, klasa i nieodwracalny kod, nigdy login ani hasło), drugie: do której aplikacji wrócić, gdy konto już istnieje, a trzecie: imię i nazwisko wpisane w pomocy krok po kroku, żeby wypełnić nimi pole „Wyświetlana nazwa”.',
              life: 'do 30 minut, kasowane w chwili założenia konta',
            },
          ),
        ],
      },
      {
        id: 'ustawienia',
        title: 'Ciasteczka z Twoimi ustawieniami',
        blocks: [
          rows(
            {
              name: 'gorka_lang',
              purpose: 'Wybrany język interfejsu: polski albo angielski.',
              life: '1 rok',
            },
            {
              name: 'gorka_a11y',
              purpose:
                'Ustawienia dostępności: mniej ruchu, wyższy kontrast, wyprostowany układ i powiększenie.',
              life: '1 rok',
            },
          ),
          p(
            'Oba przechowują wyłącznie Twój wybór. Nie ma w nich żadnego identyfikatora i nie da się po nich rozpoznać osoby.',
          ),
        ],
      },
      {
        id: 'blokowanie',
        title: 'Blokowanie ciasteczek',
        blocks: [
          p(
            'Ciasteczka możesz skasować lub zablokować w ustawieniach przeglądarki. Zablokowanie ciasteczek niezbędnych uniemożliwi zalogowanie się, bo serwer nie będzie miał jak rozpoznać Twojej sesji. Skasowanie ciasteczek z ustawieniami cofnie tylko język i ustawienia dostępności do wartości domyślnych.',
          ),
        ],
      },
    ],
  },

  accessibility: {
    slug: 'accessibility',
    title: 'Deklaracja dostępności',
    kicker: 'dostępność',
    updated: 'wrzesień 2026',
    intro: 'Co działa, czego brakuje i czym możesz dopasować interfejs do siebie.',
    sections: [
      {
        id: 'ustawienia',
        title: 'Ustawienia dostępności',
        blocks: [
          p(
            'Strona główna jest celowo głośna: napisy jadą, litery wskakują, obiekty się unoszą. Poniższe przełączniki wyciszają to na wszystkich stronach serwisu, łącznie z ekranem logowania.',
          ),
          { kind: 'settings' },
          p(
            'Ustawienia zapisują się w ciasteczku gorka_a11y i obowiązują w tej przeglądarce. Nie ma tu JavaScriptu, więc zmiana wymaga kliknięcia „Zapisz”, a strona przeładuje się już wyciszona.',
          ),
        ],
      },
      {
        id: 'stan',
        title: 'Stan dostępności',
        blocks: [
          p(
            'Dążymy do zgodności ze standardem WCAG 2.1 na poziomie AA, ale nie deklarujemy pełnej zgodności i nie przeszliśmy zewnętrznego audytu. Poniżej opisujemy stan faktyczny.',
          ),
          ul(
            'Wszystkie strony są zwykłym HTML-em renderowanym po stronie serwera i działają w całości bez JavaScriptu.',
            'Każde pole formularza ma powiązaną etykietę, a komunikaty błędów są tekstem, nie samym kolorem.',
            'Zaznaczony element ma wyraźną obwódkę o grubości 3 pikseli.',
            'Kontrolki mają wysokość co najmniej 44 pikseli, więc da się w nie trafić palcem.',
            'Treść to ciemny tekst na jasnym papierze, bez szarego drobnego druku.',
            'Animacje wyłączają się automatycznie, jeśli w systemie masz ustawione ograniczenie ruchu.',
            'Obrazy dekoracyjne mają pusty atrybut alt i są pomijane przez czytniki ekranu.',
            'Strona działa przy powiększeniu do 200% i na wąskim ekranie telefonu.',
          ),
        ],
      },
      {
        id: 'ograniczenia',
        title: 'Znane ograniczenia',
        blocks: [
          ul(
            'Nagłówek strony głównej rozbija napis na pojedyncze litery, żeby każda mogła wskoczyć osobno. Czytnik ekranu może przez to przeczytać go literami. Ustawienie „mniej ruchu” zatrzymuje animację, ale nie zmienia struktury.',
            'Kolor limonkowy i żółty na białym papierze mają kontrast poniżej progu 4.5:1. Używamy ich wyłącznie na tłach z ciemnym tekstem i na elementach ozdobnych, ale w kilku miejscach są też w akcentach.',
            'Nie przeprowadziliśmy testów z udziałem osób korzystających z czytników ekranu ani z klawiatury jako jedynego urządzenia wejściowego.',
          ),
        ],
      },
      {
        id: 'klawiatura',
        title: 'Obsługa klawiaturą',
        blocks: [
          ul(
            'Tab i Shift+Tab przechodzą między elementami, a zaznaczenie jest zawsze widoczne.',
            'Enter zatwierdza formularz, spacja wciska zaznaczony przycisk.',
            'Nie ma tu pułapek na zaznaczenie: nigdzie nie da się utknąć, bo nie ma okien modalnych ani przechwytywania klawiszy.',
            'Powiększenie w przeglądarce (Ctrl i plus, na Macu Cmd i plus) działa niezależnie od ustawienia powyżej.',
          ),
        ],
      },
      {
        id: 'zglaszanie',
        title: 'Zgłaszanie problemów',
        blocks: [
          p(
            'Jeśli czegoś nie da się użyć, napisz do opiekuna projektu albo zgłoś to na szkolnym kanale. Opisz, co chciałeś zrobić, na czym się zatrzymało i z czego korzystasz: przeglądarka, telefon, czytnik ekranu. Nie potrzebujemy nazwy standardu ani numeru wytycznej.',
          ),
          p(
            'Zgłoszenia dotyczące dostępności traktujemy priorytetowo. Konto w GorkaAPI jest bramą do pozostałych szkolnych aplikacji, więc niedostępne logowanie odcina od wszystkiego naraz.',
          ),
        ],
      },
      {
        id: 'podstawa',
        title: 'Podstawa deklaracji',
        blocks: [
          p(
            'Deklarację sporządzono na podstawie samooceny zespołu projektu, we wrześniu 2026 roku. GorkaAPI jest niekomercyjnym projektem uczniowskim i nie jest podmiotem publicznym w rozumieniu ustawy z 4 kwietnia 2019 r. o dostępności cyfrowej stron internetowych i aplikacji mobilnych podmiotów publicznych. Publikujemy tę deklarację, bo uważamy, że każdy uczeń szkoły powinien móc się zalogować.',
          ),
        ],
      },
    ],
  },
};

const en: Record<LegalSlug, LegalDoc> = {
  terms: {
    slug: 'terms',
    title: 'Terms of service',
    kicker: 'the rules',
    updated: 'January 2027',
    intro: 'What GorkaAPI is for, who may hold an account, and what is not allowed.',
    sections: [
      {
        id: 'what-it-is',
        title: 'What GorkaAPI is',
        blocks: [
          p(
            'GorkaAPI is a sign-in service for one school. You verify once with your school email address, then sign in to apps built by students at that school with a single button. It is not a commercial service: students run it, the code is open, and there are no ads.',
          ),
          p('Using the service means accepting these terms. If you do not accept them, do not create an account.'),
        ],
      },
      {
        id: 'who-may',
        title: 'Who may create an account',
        blocks: [
          ul(
            'Anyone with an active school email address in an allowed domain, or a student account of this school in Librus.',
            'Registering with a private address is impossible, and there are no exceptions.',
            'Graduates keep their account, marked with their role.',
            'One person, one account.',
            'An account made through Librus works until the end of August of that school year. After that the class has to be confirmed again, the same way. This does not apply once you add your school email address to it.',
          ),
        ],
      },
      {
        id: 'account',
        title: 'Your account and password',
        blocks: [
          ul(
            'Your password is yours alone. Do not share it with anyone, including teachers and the people running this service.',
            'You are responsible for everything done from your account.',
            'If you suspect someone learned your password, change it immediately and tell an administrator.',
            'GorkaAPI will never ask for your password by email or chat. You type it only on this service’s own sign-in page.',
            'Usernames and display names must not contain slurs, abusive content, or another person’s personal data.',
          ),
        ],
      },
      {
        id: 'what-apps-see',
        title: 'What apps can see',
        blocks: [
          p(
            'The first time you sign in to an app you get a consent screen listing what it asks for. An app receives only what you agree to, and never sees your password.',
          ),
          ul(
            'openid: an anonymous account number, so the app can tell it is you again.',
            'profile: your username and display name.',
            'email: your school email address and whether it is verified (an account made through Librus has none until you add one).',
            'class: your class, whether Librus confirmed it, your role at the school, and whether you have graduated.',
            'offline_access: staying signed in without asking you every time.',
          ),
          p(
            'You can withdraw consent at any time in your account settings. The app loses access immediately, but data it already collected stays with it. That part is between you and its author, not us.',
          ),
        ],
      },
      {
        id: 'not-allowed',
        title: 'What is not allowed',
        blocks: [
          ul(
            'Signing in as someone else, guessing passwords, or working around attempt limits.',
            'Automated traffic that loads the service down or breaks it for other people.',
            'Impersonating another person, a teacher, or an app.',
            'Registering an app that impersonates another one, including using its name or logo.',
            'Collecting other students’ data for anything other than running your own app.',
          ),
        ],
      },
      {
        id: 'for-developers',
        title: 'Rules for app authors',
        blocks: [
          p('Registering an app makes you responsible for the student data that passes through it.'),
          ul(
            'Ask only for the scopes you actually use.',
            'Never ask a user for their GorkaAPI password. Not once, not for any reason.',
            'PKCE is required. An app without it signs nobody in.',
            'Keep the client secret on your server. A secret shipped to a browser is a public secret.',
            'Register exact redirect URIs. Wildcards are not accepted.',
            'Do not sell or pass student data to anyone outside your app.',
            'Delete a student’s data when they ask, and say in your app how to ask.',
          ),
          p(
            'An administrator can disable an app that breaks these rules without warning. That is a way to protect student accounts, not a judgement on your code.',
          ),
        ],
      },
      {
        id: 'availability',
        title: 'Availability',
        blocks: [
          p(
            'The service is provided as is, with no uptime guarantee. It is a student project maintained after school hours: outages happen, and data can be lost to a failure. If you are building something that has to work at all times, do not rest it on GorkaAPI alone.',
          ),
        ],
      },
      {
        id: 'suspension',
        title: 'Suspension and deletion',
        blocks: [
          ul(
            'An account that breaks these terms can be suspended or deleted.',
            'You can have your own account deleted by asking an administrator.',
            'Deleting an account revokes every app consent and ends every active session.',
          ),
        ],
      },
      {
        id: 'changes',
        title: 'Changes to these terms',
        blocks: [
          p(
            'These terms can change, for example when a new scope or feature arrives. The date at the top of the page says when they last did. Continuing to use the service after a change means accepting it.',
          ),
        ],
      },
    ],
  },

  privacy: {
    slug: 'privacy',
    title: 'Privacy policy',
    kicker: 'your data',
    updated: 'January 2027',
    intro: 'What we collect, why, who else sees it, and how long we keep it.',
    sections: [
      {
        id: 'controller',
        title: 'Who processes your data',
        blocks: [
          p(
            'The data controller is the student team running GorkaAPI at the school. This is not a commercial venture: we do not sell data and we do not show ads.',
          ),
          p('For anything about your personal data, contact the project supervisor or a school administrator.'),
        ],
      },
      {
        id: 'what-we-collect',
        title: 'What we collect',
        blocks: [
          ul(
            'Your school email address and the date it was verified.',
            'Your username and display name.',
            'Your class, your role at the school, and your graduation date if it was set.',
            'Your password, only as an argon2id hash. We never store it in the clear and it cannot be read back.',
            'An optional recovery email address for getting back into your account.',
            'If you use Librus: your class, when it was confirmed, until when that counts, and an irreversible code (HMAC) of your login, which is how we recognise the same account a year later. From Librus we read only your name, login, class and the name of your school. We do not open grades, attendance or messages.',
            'We do not collect your Librus login or password. They pass through our server once, straight to Librus, and are gone as soon as it answers. They never reach the database or the logs.',
            'Verification codes and password reset tokens, also only as hashes, with the number of attempts.',
            'If you turn on two-step verification: the encrypted key the app on your phone counts the codes from, and hashes of the recovery codes you have not used. We delete them when you turn it off. We do not collect your phone number.',
            'Sign-in sessions and the consents you granted to apps: which student, which app, which scopes.',
            'Apps you registered as an author: name, logo, redirect URIs, and a hash of the secret.',
            'Tickets you send us: the subject, the message and the whole conversation. If you write without an account, also a first name and an email address for the answer.',
            'A request for the teacher role: a short note, if you add one, and the decision of an admin.',
            'Rate-limit counters, which is what stops brute-force attempts.',
            'The first and last name typed into the sign-up help (/pomoc). They are used only to suggest your school address and to fill in the "Display name" field. We do not store them on the server: they travel in the page address, so they stay in the browser history (on a shared computer, in a computer lab say, use a private window), and reach the profile step in the gorka_reg_name cookie, for at most 30 minutes.',
          ),
          p(
            'Server logs record the method, path, response code and how long a request took. They do not record IP addresses or query strings, because verification codes travel in those.',
          ),
        ],
      },
      {
        id: 'why',
        title: 'What we use it for',
        blocks: [
          ul(
            'Confirming that you are a student or member of staff at this school.',
            'Keeping you signed in and issuing apps the tokens you consented to.',
            'Letting you recover your account after a forgotten password.',
            'Stopping abuse: password guessing, registration spam, traffic that overloads the service.',
            'Letting an app author manage their own apps.',
            'Answering your ticket.',
          ),
        ],
      },
      {
        id: 'legal-basis',
        title: 'Legal basis (GDPR)',
        blocks: [
          ul(
            'Article 6(1)(b): processing needed to provide the sign-in service you asked for.',
            'Article 6(1)(a): the consent you give each app on its consent screen, which you can withdraw.',
            'Article 6(1)(f): a legitimate interest in account security and in stopping abuse.',
          ),
        ],
      },
      {
        id: 'who-else',
        title: 'Who else receives it',
        blocks: [
          p(
            'Apps you consent to, and only the scopes you agreed to. Your account settings list every consent you granted and let you withdraw them.',
          ),
          p(
            'Beyond that, data reaches only the providers the service needs to run: application and database hosting, and the mail service that delivers verification codes, password reset links and answers to tickets. We use no analytics, no ad networks and no tracking scripts.',
          ),
          p(
            'When you choose to sign in through Librus, we send your Librus login and password to Librus Synergia to check who you are. Librus then sees an ordinary sign-in to your account. GorkaAPI is not connected with the company Librus.',
          ),
          p(
            'Tickets (/zgloszenia) are read by the GorkaAPI admins and by teachers at this school whose role an admin has confirmed. They see the conversation and your name, class, role and email address, or the first name and address you gave if you write without an account. Teachers also see the list of apps connected to GorkaAPI and their authors.',
          ),
        ],
      },
      {
        id: 'retention',
        title: 'How long we keep it',
        blocks: [
          ul(
            'Account data: for as long as the account exists.',
            'Librus login and password: a few seconds, only in the memory of the server, until Librus answers.',
            'Class confirmation from Librus: valid until the end of August of that school year.',
            'Sign-in session: 12 hours, renewed while you keep using the service.',
            'Verification codes: 10 minutes. Password reset links: 30 minutes.',
            'Refresh tokens and app consents: up to 30 days from last use, or until you withdraw consent.',
            'A student’s tickets and request for the teacher role: for as long as the account exists. Tickets sent without an account: until an admin deletes them, which you can ask for in the ticket itself.',
            'Rate-limit counters: until the end of their window, so a day at most.',
            'When an account is deleted its data goes with it, and every consent and session stops working immediately.',
          ),
        ],
      },
      {
        id: 'rights',
        title: 'Your rights',
        blocks: [
          ul(
            'Access your data and get a copy of it.',
            'Correct anything that is wrong.',
            'Have your account and its data deleted.',
            'Restrict processing, and object to processing based on legitimate interest.',
            'Receive your data in a structured, portable format.',
            'Withdraw consent from an app at any time, without giving a reason.',
            'Complain to the Polish data protection authority (PUODO) if you believe the processing breaks the GDPR.',
          ),
        ],
      },
      {
        id: 'security',
        title: 'Security',
        blocks: [
          ul(
            'Passwords are hashed with argon2id. They are never stored in the clear.',
            'Your Librus login and password are not saved anywhere, not even as a password hash. The code that stays cannot be turned back into the login without a key kept outside the database.',
            'All traffic goes over HTTPS.',
            'Session cookies are httpOnly and SameSite=Lax, and Secure in production.',
            'The pages run no JavaScript at all: the content security policy blocks scripts outright.',
            'Every app must use PKCE, so an intercepted authorization code is useless on its own.',
            'App secrets are stored only as hashes. A lost secret cannot be read back, only replaced.',
          ),
        ],
      },
    ],
  },

  cookies: {
    slug: 'cookies',
    title: 'Cookie policy',
    kicker: 'cookies',
    updated: 'January 2027',
    intro: 'A short list, because we only set what is necessary.',
    sections: [
      {
        id: 'principle',
        title: 'The principle',
        blocks: [
          p(
            'GorkaAPI uses no analytics, no advertising and no tracking cookies. There is no consent banner because there is nothing to consent to: every cookie below is either required for sign-in to work, or records a setting you asked for yourself.',
          ),
          p('All of them are set by this service. None belongs to a third party and none leaves this domain.'),
        ],
      },
      {
        id: 'necessary',
        title: 'Necessary cookies',
        blocks: [
          rows(
            {
              name: 'gorka_sid',
              purpose: 'Keeps you signed in to GorkaAPI. Signed, httpOnly, unreachable from any script.',
              life: '12 hours, renewed while you use the service',
            },
            {
              name: '_session',
              purpose:
                'The OpenID Connect server’s own session. It is why signing in again to an app you already know does not ask for your password.',
              life: 'until you sign out',
            },
            {
              name: '_interaction, _interaction_resume',
              purpose:
                'Remember one sign-in in progress: which app you came from and where to return after you type your password or give consent.',
              life: 'up to 30 minutes, cleared when the sign-in finishes',
            },
            {
              name: 'gorka_step',
              purpose:
                'Only with two-step verification: remembers that the password was right and waits for the code from the app. It signs nobody in by itself.',
              life: 'up to 10 minutes, deleted once the code is typed',
            },
            {
              name: 'gorka_reg, gorka_reg_return, gorka_reg_name',
              purpose:
                'Carry you through creating an account: the first remembers that the code from your mail checked out, or what Librus confirmed (your name, your class and an irreversible code, never the login or password), the second which app to return to once the account exists, and the third the name typed into the step-by-step help, to fill in the "Display name" field.',
              life: 'up to 30 minutes, cleared the moment the account exists',
            },
          ),
        ],
      },
      {
        id: 'settings',
        title: 'Cookies holding your settings',
        blocks: [
          rows(
            { name: 'gorka_lang', purpose: 'Your chosen interface language, Polish or English.', life: '1 year' },
            {
              name: 'gorka_a11y',
              purpose: 'Your accessibility settings: less motion, higher contrast, flat layout and page scale.',
              life: '1 year',
            },
          ),
          p('Both hold nothing but your choice. Neither carries an identifier and neither can identify a person.'),
        ],
      },
      {
        id: 'blocking',
        title: 'Blocking cookies',
        blocks: [
          p(
            'You can clear or block cookies in your browser settings. Blocking the necessary ones makes signing in impossible, because the server has no way to recognise your session. Clearing the settings cookies only resets the language and the accessibility switches to their defaults.',
          ),
        ],
      },
    ],
  },

  accessibility: {
    slug: 'accessibility',
    title: 'Accessibility statement',
    kicker: 'accessibility',
    updated: 'September 2026',
    intro: 'What works, what does not, and how to fit the interface to you.',
    sections: [
      {
        id: 'settings',
        title: 'Accessibility settings',
        blocks: [
          p(
            'The front page is deliberately loud: text scrolls, letters pop in, objects float. The switches below quiet that down across the whole service, including the sign-in screen.',
          ),
          { kind: 'settings' },
          p(
            'Settings are stored in the gorka_a11y cookie and apply in this browser. There is no JavaScript here, so a change needs the Save button, and the page comes back already quieted.',
          ),
        ],
      },
      {
        id: 'state',
        title: 'Where we stand',
        blocks: [
          p(
            'We aim at WCAG 2.1 level AA but do not claim full conformance, and no external audit has been done. What follows is the actual state.',
          ),
          ul(
            'Every page is plain server-rendered HTML and works completely without JavaScript.',
            'Every form field has a label, and error messages are text rather than colour alone.',
            'The focused element gets a clearly visible 3px outline.',
            'Controls are at least 44px tall, so they can be hit with a thumb.',
            'Body copy is dark ink on light paper, with no grey fine print.',
            'Animation switches itself off when your system asks for reduced motion.',
            'Decorative images carry an empty alt attribute and are skipped by screen readers.',
            'The pages work at 200% zoom and on a narrow phone screen.',
          ),
        ],
      },
      {
        id: 'limits',
        title: 'Known limitations',
        blocks: [
          ul(
            'The front page headline is split into single letters so each can animate in. A screen reader may therefore read it letter by letter. The "less motion" setting stops the animation but does not change the structure.',
            'Lime and yellow on white paper fall below a 4.5:1 contrast ratio. We use them as backgrounds behind dark text and on decoration, but a few accents still rely on them.',
            'We have not tested with people who use a screen reader, or a keyboard as their only input device.',
          ),
        ],
      },
      {
        id: 'keyboard',
        title: 'Keyboard use',
        blocks: [
          ul(
            'Tab and Shift+Tab move between elements, and the focused one is always visible.',
            'Enter submits a form, Space presses the focused button.',
            'There are no focus traps: nothing can hold you, because there are no modals and nothing intercepts keys.',
            'Browser zoom (Ctrl and plus, Cmd and plus on a Mac) works independently of the setting above.',
          ),
        ],
      },
      {
        id: 'reporting',
        title: 'Reporting a problem',
        blocks: [
          p(
            'If something is unusable, write to the project supervisor or post on the school channel. Say what you were trying to do, where it stopped, and what you are using: browser, phone, screen reader. You do not need a standard name or a guideline number.',
          ),
          p(
            'Accessibility reports come first. A GorkaAPI account is the door to every other school app, so a sign-in nobody can use cuts off all of them at once.',
          ),
        ],
      },
      {
        id: 'basis',
        title: 'Basis of this statement',
        blocks: [
          p(
            'This statement was written from a self-assessment by the project team, in September 2026. GorkaAPI is a non-commercial student project and is not a public body under the Polish Act of 4 April 2019 on the digital accessibility of websites and mobile applications of public bodies. We publish it because we think every student at the school should be able to sign in.',
          ),
        ],
      },
    ],
  },
};

export const LEGAL_DOCS: Record<Lang, Record<LegalSlug, LegalDoc>> = { pl, en };

export const legalDoc = (lang: Lang, slug: LegalSlug): LegalDoc => LEGAL_DOCS[lang][slug];

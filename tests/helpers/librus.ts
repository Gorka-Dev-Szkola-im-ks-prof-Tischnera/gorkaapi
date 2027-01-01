import { setLibrusFetch } from '../../src/lib/librus.js';

export type LibrusPupil = {
  password: string;
  me: { Account: Record<string, unknown>; User: Record<string, unknown> };
  schoolClass?: Record<string, unknown>;
  school?: Record<string, unknown>;
};

export type FakeLibrus = {
  /** Keyed by login, lowercase. Change it mid-test to start a new school year. */
  pupils: Map<string, LibrusPupil>;
  /** "METHOD host/path" of every request, in order. */
  calls: string[];
  /** Answers the next sign-in form with this instead. */
  formAnswer: (() => Response) | null;
};

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const redirect = (location: string, ...cookies: string[]): Response => {
  const headers = new Headers({ location });
  for (const cookie of cookies) headers.append('set-cookie', cookie);
  return new Response(null, { status: 302, headers });
};

export const pupil = (
  overrides: { firstName?: string; lastName?: string; login?: string; number?: number; year?: number } = {},
): LibrusPupil => {
  const name = { FirstName: overrides.firstName ?? 'Jan', LastName: overrides.lastName ?? 'Przykładowy' };
  const year = overrides.year ?? new Date().getUTCFullYear() + 1;
  return {
    password: 'haslo-do-librusa',
    me: { Account: { ...name, Login: overrides.login ?? '1234567u', GroupId: 8 }, User: name },
    schoolClass: { Number: overrides.number ?? 3, Symbol: 'T', EndSchoolYear: `${year}-06-25` },
    school: { Name: 'Zespół Szkół w Rabce-Zdroju', Town: 'Rabka-Zdrój' },
  };
};

/**
 * A pretend Librus in place of the network, with the same steps as the real
 * one as far as myLibri has seen them: the form answers only when the cookies
 * from the redirects before it come back, each host has its own DZIENNIKSID,
 * and the gateway wants the session cookie the last redirect sets.
 */
export const fakeLibrus = (...pupils: LibrusPupil[]): FakeLibrus => {
  const fake: FakeLibrus = {
    pupils: new Map(pupils.map((one) => [String(one.me.Account.Login).toLowerCase(), one])),
    calls: [],
    formAnswer: null,
  };

  setLibrusFetch(async (input, init) => {
    const url = new URL(input);
    const method = init.method ?? 'GET';
    const at = `${method} ${url.host}${url.pathname}`;
    fake.calls.push(at);
    const sent = (init.headers as Record<string, string>).Cookie ?? '';
    const cookies = Object.fromEntries(
      sent
        .split('; ')
        .filter(Boolean)
        .map((pair) => pair.split('=') as [string, string]),
    );

    switch (at) {
      case 'GET synergia.librus.pl/loguj/portalRodzina':
        return redirect(
          'http://api.librus.pl/OAuth/Authorization?client_id=46&scope=mydata',
          'DZIENNIKSID=syn1; path=/; secure; HttpOnly',
        );
      case 'GET api.librus.pl/OAuth/Authorization':
        if (!url.searchParams.has('scope')) return new Response('<html>Librus Synergia</html>');
        return redirect(
          '/OAuth/Authorization?client_id=46',
          'DZIENNIKSID=api1; path=/; secure',
          'oauth_state=st4te; expires=Wed, 21 Oct 2099 07:28:00 GMT; path=/',
        );
      case 'POST api.librus.pl/OAuth/Authorization': {
        if (fake.formAnswer) return fake.formAnswer();
        if (cookies.DZIENNIKSID !== 'api1' || cookies.oauth_state !== 'st4te') {
          return redirect('https://synergia.librus.pl/loguj/portalRodzina?error=invalid_request');
        }
        const body = new URLSearchParams(String(init.body));
        const login = body.get('login')?.toLowerCase() ?? '';
        if (fake.pupils.get(login)?.password !== body.get('pass')) {
          return json(403, { status: 'error', errors: [{ message: 'Nieprawidłowy login lub hasło.' }] });
        }
        return json(200, { status: 'ok', goTo: `/OAuth/Authorization/Grant?client_id=46&who=${login}` });
      }
      case 'GET api.librus.pl/OAuth/Authorization/Grant':
        return redirect(`https://synergia.librus.pl/uczen/index?code=${url.searchParams.get('who')}`);
      case 'GET synergia.librus.pl/uczen/index':
        return new Response('<html>Synergia</html>', {
          headers: { 'set-cookie': `oauth_token=${url.searchParams.get('code')}; path=/; secure` },
        });
    }

    const who = fake.pupils.get(cookies.oauth_token ?? '');
    if (!who) return new Response('', { status: 401 });
    switch (at) {
      case 'GET synergia.librus.pl/gateway/api/2.0/Me':
        return json(200, { Me: who.me });
      case 'GET synergia.librus.pl/gateway/api/2.0/Classes':
        return who.schoolClass ? json(200, { Class: who.schoolClass }) : json(404, {});
      case 'GET synergia.librus.pl/gateway/api/2.0/Schools':
        return json(200, { School: who.school });
      default:
        return new Response('', { status: 404 });
    }
  });

  return fake;
};

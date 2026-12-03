# Security policy

GorkaAPI holds student accounts and signs the tokens every Górka Dev app
trusts, so a security bug here affects every app at once.

## Reporting a vulnerability

Report it privately through GitHub: open the **Security** tab of this
repository and press **Report a vulnerability**
([direct link](../../security/advisories/new)). Only the maintainers can see
the report.

Please do not:

- open a public issue, pull request or discussion about it,
- test against the production instance at `gorkaapi.pl` or against real
  student accounts. Run a local copy (see the README) and reproduce it there.

Include what you found, the steps to reproduce it on a local instance, and
what an attacker could do with it. A maintainer answers inside the private
advisory.
Once a fix is deployed, the advisory is published and you are credited unless
you ask not to be.

## Supported versions

Only the current `main` branch, which is what runs on `gorkaapi.pl`, gets
security fixes.

## In scope

- Sign-in, sign-up, password reset and session handling.
- The OAuth 2.0 / OpenID Connect endpoints, tokens and the consent screen.
- The developer panel (`/dev/apps`) and client secrets.
- Leaks of student data (email, class, role) to anyone who should not see it.

Problems in apps that use GorkaAPI to sign in belong to those apps' own
repositories.

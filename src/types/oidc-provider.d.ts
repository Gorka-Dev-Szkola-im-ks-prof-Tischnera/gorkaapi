/**
 * oidc-provider v9 ships no type definitions and the DefinitelyTyped package
 * still targets v8, so this declares the slice of the API this service uses.
 * Everything here was read off lib/ in the installed version.
 */
declare module 'oidc-provider' {
  import type { IncomingMessage, ServerResponse } from 'node:http';

  export type AdapterPayload = Record<string, unknown>;

  export interface Adapter {
    upsert(id: string, payload: AdapterPayload, expiresIn: number): Promise<void>;
    find(id: string): Promise<AdapterPayload | undefined | void>;
    findByUserCode(userCode: string): Promise<AdapterPayload | undefined | void>;
    findByUid(uid: string): Promise<AdapterPayload | undefined | void>;
    consume(id: string): Promise<void>;
    destroy(id: string): Promise<void>;
    revokeByGrantId(grantId: string): Promise<void>;
  }

  export type AdapterFactory = (modelName: string) => Adapter;

  export type ClaimsUse = 'id_token' | 'userinfo';

  export interface Account {
    accountId: string;
    claims(
      use: ClaimsUse,
      scope: string,
      claims: Record<string, unknown>,
      rejected: string[],
    ): Promise<Record<string, unknown>> | Record<string, unknown>;
  }

  export interface ClientMetadata {
    client_id: string;
    client_secret?: string;
    client_name?: string;
    logo_uri?: string;
    redirect_uris: string[];
    grant_types?: string[];
    response_types?: string[];
    token_endpoint_auth_method?: string;
    application_type?: string;
    scope?: string;
    post_logout_redirect_uris?: string[];
    [key: string]: unknown;
  }

  export interface ClientInstance {
    clientId: string;
    clientSecret?: string;
    clientName?: string;
    logoUri?: string;
    redirectUris: string[];
    scope?: string;
    compareClientSecret(actual: string): Promise<boolean> | boolean;
    grantTypeAllowed?(grantType: string): boolean;
    /**
     * Declared through `extraClientMetadata`. oidc-provider camelCases only the
     * metadata names it recognises, so an extra property keeps the snake_case
     * spelling the adapter gave it.
     */
    is_first_party?: boolean;
  }

  export interface PromptDetail {
    name: string;
    reasons: string[];
    details: Record<string, unknown>;
  }

  export interface InteractionDetails {
    uid: string;
    jti: string;
    prompt: PromptDetail;
    params: Record<string, unknown>;
    session?: { accountId: string; uid: string; cookie: string };
    grantId?: string;
    lastSubmission?: Record<string, unknown>;
    returnTo: string;
    save(ttl?: number): Promise<string>;
    persist(): Promise<string>;
  }

  export interface InteractionResult {
    login?: { accountId: string; remember?: boolean; acr?: string; amr?: string[]; ts?: number };
    consent?: { grantId?: string };
    error?: string;
    error_description?: string;
    [key: string]: unknown;
  }

  export interface GrantInstance {
    accountId?: string;
    clientId?: string;
    addOIDCScope(scope: string): void;
    addOIDCClaims(claims: string[]): void;
    addResourceScope(indicator: string, scope: string): void;
    save(): Promise<string>;
    jti?: string;
  }

  export interface GrantConstructor {
    new (props?: { accountId?: string; clientId?: string }): GrantInstance;
    find(id: string): Promise<GrantInstance | undefined>;
  }

  export interface ClientConstructor {
    prototype: ClientInstance;
    find(clientId: string): Promise<ClientInstance | undefined>;
  }

  export interface SessionInstance {
    accountId?: string;
    /** Reader form only. The one-argument call returns the stored grant id. */
    grantIdFor(clientId: string): string | undefined;
  }

  /**
   * What `loadExistingGrant` is handed. It is the koa context, but everything
   * the hook needs hangs off `ctx.oidc`, the provider's own request context.
   */
  export interface GrantContext {
    oidc: {
      provider: Provider;
      client: ClientInstance;
      session?: SessionInstance;
      params: Record<string, unknown>;
      result?: InteractionResult;
      /** Requested scopes, already narrowed to the ones the provider supports. */
      requestParamOIDCScopes: Set<string>;
      /** Claims named in the `claims` request parameter, empty when there is none. */
      requestParamClaims: Set<string>;
    };
  }

  /**
   * What an interaction policy check is handed. The same koa context the other
   * hooks get, narrowed to the parts a check is allowed to look at.
   *
   * `client` and `session` are optional, not just their nested fields: the
   * checks this app writes run before the login prompt has necessarily
   * resolved, so `oidc.session?.accountId` and `oidc.client?.clientId` are
   * how they are read, and the property a check actually turns a security
   * decision on (`session`) has to agree with that.
   */
  export interface PolicyContext {
    oidc: {
      client?: ClientInstance;
      session?: SessionInstance;
      params: Record<string, unknown>;
      result?: InteractionResult;
      prompts: Set<string>;
      promptPending(name: string): boolean;
    };
  }

  export type PolicyCheckFn = (ctx: PolicyContext) => boolean | Promise<boolean>;
  export type PolicyDetailsFn = (
    ctx: PolicyContext,
  ) => Record<string, unknown> | Promise<Record<string, unknown> | undefined> | undefined;

  /**
   * Not exported at the top level on purpose: the installed package has no
   * top-level `Check` or `Prompt` export (only `interactionPolicy.Check` and
   * `interactionPolicy.Prompt`), and a `declare module` that advertises one
   * fails at boot for whoever imports it, not at the type-checked call site.
   * `PromptCheck` and `InteractionPrompt` exist only to type
   * `interactionPolicy` below and the `Prompt` type this module does export.
   */
  class PromptCheck {
    /** Truthy: this prompt is needed. */
    static readonly REQUEST_PROMPT: true;
    /** Falsy: nothing to ask. */
    static readonly NO_NEED_TO_PROMPT: false;
    /**
     * The runtime constructor (lib/helpers/interaction_policy/check.js) shifts
     * every argument left by one when `error` is a function: the "error"
     * position doubles as the check function whenever no error code is given,
     * and what looks like a `check` argument in that shape is actually
     * `details`. A single signature with `error: string | PolicyCheckFn`
     * cannot tell these two shapes apart and accepts one the library then
     * mis-binds; these two overloads can.
     */
    constructor(
      reason: string,
      description: string,
      error: string,
      check: PolicyCheckFn,
      details?: PolicyDetailsFn,
    );
    constructor(reason: string, description: string, check: PolicyCheckFn, details?: PolicyDetailsFn);
    reason: string;
    error?: string;
  }

  class InteractionPrompt {
    constructor(
      info: { name: string; requestable?: boolean },
      details?: PromptCheck | PolicyDetailsFn,
      ...checks: PromptCheck[]
    );
    name: string;
    requestable: boolean;
  }

  /** The shape `interactionPolicy.base()` returns a `Prompt[]` of. */
  export type Prompt = InteractionPrompt;

  /** The ordered prompt list `interactionPolicy.base()` returns. */
  export interface PromptList extends Array<InteractionPrompt> {
    get(name: string): InteractionPrompt | undefined;
    remove(name: string): void;
    clear(): void;
    add(prompt: InteractionPrompt, index?: number): void;
  }

  export const interactionPolicy: {
    base(): PromptList;
    Check: typeof PromptCheck;
    Prompt: typeof InteractionPrompt;
  };

  export interface ExtraClientMetadata {
    properties?: string[];
    validator?(
      ctx: unknown,
      key: string,
      value: unknown,
      metadata: Record<string, unknown>,
    ): void;
  }

  export interface Configuration {
    adapter?: AdapterFactory;
    clients?: ClientMetadata[];
    jwks?: { keys: unknown[] };
    scopes?: string[];
    claims?: Record<string, string[] | null>;
    routes?: Record<string, string>;
    pkce?: { required?: (ctx: unknown, client: ClientInstance) => boolean; methods?: string[] };
    features?: Record<string, Record<string, unknown>>;
    cookies?: Record<string, unknown>;
    ttl?: Record<string, number | ((...args: unknown[]) => number)>;
    interactions?: {
      url?(ctx: unknown, interaction: InteractionDetails): Promise<string> | string;
      policy?: Prompt[];
    };
    findAccount?(ctx: unknown, sub: string, token?: unknown): Promise<Account | undefined>;
    clientBasedCORS?(ctx: unknown, origin: string, client: ClientInstance): boolean;
    issueRefreshToken?(ctx: unknown, client: ClientInstance, code: unknown): Promise<boolean> | boolean;
    rotateRefreshToken?: boolean | ((ctx: unknown) => boolean);
    renderError?(ctx: unknown, out: Record<string, string>, error: unknown): Promise<void> | void;
    loadExistingGrant?(ctx: GrantContext): Promise<GrantInstance | undefined>;
    extraClientMetadata?: ExtraClientMetadata;
    clientDefaults?: Partial<ClientMetadata>;
    enabledJWA?: Record<string, string[]>;
    clientAuthMethods?: string[];
    responseTypes?: string[];
    [key: string]: unknown;
  }

  export class Provider {
    constructor(issuer: string, configuration?: Configuration);
    callback(): (req: IncomingMessage, res: ServerResponse) => void;
    interactionDetails(req: IncomingMessage, res: ServerResponse): Promise<InteractionDetails>;
    interactionFinished(
      req: IncomingMessage,
      res: ServerResponse,
      result: InteractionResult,
      options?: { mergeWithLastSubmission?: boolean },
    ): Promise<void>;
    interactionResult(
      req: IncomingMessage,
      res: ServerResponse,
      result: InteractionResult,
      options?: { mergeWithLastSubmission?: boolean },
    ): Promise<string>;
    on(event: string, listener: (...args: any[]) => void): this;
    proxy: boolean;
    readonly Grant: GrantConstructor;
    readonly Client: ClientConstructor;
    readonly issuer: string;
  }

  export const errors: Record<string, new (...args: any[]) => Error>;

  export default Provider;
}

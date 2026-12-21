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
    /** When the app's request reached us, in epoch seconds. */
    iat: number;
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
    /** When the student signed in, in epoch seconds. */
    loginTs?: number;
    /** Reader form only. The one-argument call returns the stored grant id. */
    grantIdFor(clientId: string): string | undefined;
    destroy(): Promise<void>;
  }

  /** The koa context `createContext` builds around a plain node request. */
  export interface NodeContext {
    cookies: {
      set(name: string, value: string | null, options?: Record<string, unknown>): void;
    };
  }

  export interface SessionConstructor {
    /** The session this request's cookie names, or a new empty one. Never throws for a miss. */
    get(ctx: NodeContext): Promise<SessionInstance>;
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
   */
  export interface PolicyContext {
    oidc: {
      client: ClientInstance;
      session: SessionInstance & { accountId?: string };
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

  export class Check {
    /** Truthy: this prompt is needed. */
    static readonly REQUEST_PROMPT: true;
    /** Falsy: nothing to ask. */
    static readonly NO_NEED_TO_PROMPT: false;
    constructor(
      reason: string,
      description: string,
      error: string | PolicyCheckFn,
      check?: PolicyCheckFn | PolicyDetailsFn,
      details?: PolicyDetailsFn,
    );
    reason: string;
    error?: string;
  }

  export class Prompt {
    constructor(
      info: { name: string; requestable?: boolean },
      details?: Check | PolicyDetailsFn,
      ...checks: Check[]
    );
    name: string;
    requestable: boolean;
    checks: Check[] & { add(check: Check, index?: number): void };
  }

  /** The ordered prompt list `interactionPolicy.base()` returns. */
  export interface PromptList extends Array<Prompt> {
    get(name: string): Prompt | undefined;
    remove(name: string): void;
    clear(): void;
    add(prompt: Prompt, index?: number): void;
  }

  export const interactionPolicy: {
    base(): PromptList;
    Check: typeof Check;
    Prompt: typeof Prompt;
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
    /**
     * Extra authorization request parameters to keep (they reach
     * interactionDetails().params). The object form adds a validator per name.
     */
    extraParams?:
      | string[]
      | Record<string, ((ctx: unknown, value: unknown, client: ClientInstance) => void | Promise<void>) | null>;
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
    createContext(req: IncomingMessage, res: ServerResponse): NodeContext;
    cookieName(type: 'session' | 'interaction' | 'resume' | 'state'): string;
    proxy: boolean;
    readonly Session: SessionConstructor;
    readonly Grant: GrantConstructor;
    readonly Client: ClientConstructor;
    readonly issuer: string;
  }

  export const errors: Record<string, new (...args: any[]) => Error>;

  export default Provider;
}

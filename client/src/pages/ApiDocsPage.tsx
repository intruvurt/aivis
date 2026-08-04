import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import {
  BookOpen,
  Braces,
  Code2,
  Cpu,
  FileJson,
  Globe,
  KeyRound,
  Lock,
  Network,
  ShieldCheck,
  Waypoints,
} from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import {
  buildBreadcrumbSchema,
  buildTechArticleSchema,
  buildWebPageSchema,
  buildSharedProductSchema,
} from '../lib/seoSchema.js';
import PublicPageFrame from '../components/PublicPageFrame.js';
import SubtlePagination from '../components/SubtlePagination.js';
import { useTranslation } from 'react-i18next';
import { initApiClient } from '../lib/openApiLoader.js';

type MethodSpec = {
  method: 'GET' | 'POST' | 'DELETE';
  path: string;
  summary: string;
  auth: string;
  parameters?: Array<{ name: string; type: string; description: string; required?: boolean }>;
  body?: Array<{ name: string; type: string; description: string; required?: boolean }>;
  returns: string;
  errors?: string[];
};

type InterfaceSpec = {
  id: string;
  title: string;
  icon: React.ElementType;
  description: string;
  usage: string;
  methods: MethodSpec[];
};

const interfaces: InterfaceSpec[] = [
  {
    id: 'rest-overview',
    title: 'External REST API',
    icon: Braces,
    description:
      'The AiVIS Cite Ledger external REST API exposes audit, analytics, evidence, competitor, usage, and page validation resources for workspace-scoped integrations.',
    usage:
      'Use this surface when you need paginated records, evidence-linked responses, or scheduled integration jobs that pull data into internal reporting systems.',
    methods: [
      {
        method: 'GET',
        path: '/api/v1/openapi.json',
        summary: 'Returns the machine-readable OpenAPI 3.0.3 document for the v1 API.',
        auth: 'None',
        returns:
          'An OpenAPI document containing tags, schemas, security schemes, and route definitions.',
      },
      {
        method: 'GET',
        path: '/api/v1/audits',
        summary: 'Lists audits with pagination metadata.',
        auth: 'Bearer avis_* API key with read:audits',
        parameters: [
          {
            name: 'limit',
            type: 'integer',
            description: 'Results per page. Range: 1 to 100. Default: 25.',
          },
          { name: 'offset', type: 'integer', description: 'Pagination offset. Default: 0.' },
        ],
        returns:
          'A paginated collection of audit summaries with id, url, visibility_score, and created_at.',
        errors: ['401 INVALID_API_KEY', '403 INSUFFICIENT_SCOPE', '429 RATE_LIMITED'],
      },
      {
        method: 'GET',
        path: '/api/v1/audits/{id}',
        summary: 'Returns the full audit payload for a single audit.',
        auth: 'Bearer avis_* API key with read:audits',
        parameters: [
          { name: 'id', type: 'uuid', description: 'The audit identifier.', required: true },
        ],
        returns:
          'An audit record with result, recommendations, content analysis, technical signals, and platform-level visibility outputs.',
        errors: ['401 INVALID_API_KEY', '403 INSUFFICIENT_SCOPE', '404 Not found'],
      },
      {
        method: 'GET',
        path: '/api/v1/analytics',
        summary: 'Returns score history grouped by URL and period summary data.',
        auth: 'Bearer avis_* API key with read:analytics',
        parameters: [
          {
            name: 'days',
            type: 'integer',
            description: 'Lookback window in days. Range: 1 to 365. Default: 90.',
          },
        ],
        returns:
          'Analytics data containing time-series scores, summary aggregates, and platform averages.',
        errors: ['401 INVALID_API_KEY', '403 INSUFFICIENT_SCOPE'],
      },
      {
        method: 'GET',
        path: '/api/v1/competitors',
        summary: 'Lists competitor tracking records visible to the current workspace.',
        auth: 'Bearer avis_* API key with read:audits',
        returns: 'A collection of competitor records with nickname, latest score, and timestamps.',
        errors: ['401 INVALID_API_KEY', '403 INSUFFICIENT_SCOPE'],
      },
      {
        method: 'GET',
        path: '/api/v1/evidence/{auditId}',
        summary: 'Returns the evidence manifest and recommendation-linked evidence for one audit.',
        auth: 'Bearer avis_* API key with read:audits',
        parameters: [
          { name: 'auditId', type: 'uuid', description: 'The audit identifier.', required: true },
        ],
        returns:
          'An evidence payload suitable for evidence-first reporting or downstream traceability.',
        errors: ['401 INVALID_API_KEY', '404 Not found'],
      },
      {
        method: 'GET',
        path: '/api/v1/usage',
        summary: 'Returns current-month metered API usage for the authenticated workspace.',
        auth: 'Bearer avis_* API key',
        returns: 'A usage snapshot for the current billing period.',
        errors: ['401 INVALID_API_KEY'],
      },
      {
        method: 'POST',
        path: '/api/v1/page-validation',
        summary: 'Runs and stores a technical page validation check for one public URL.',
        auth: 'Bearer avis_* API key with read:audits',
        body: [
          { name: 'url', type: 'uri', description: 'The public URL to validate.', required: true },
        ],
        returns: 'A stored page validation record.',
        errors: ['400 Invalid or private URL', '401 INVALID_API_KEY'],
      },
      {
        method: 'GET',
        path: '/api/v1/page-validation/{id}',
        summary: 'Returns a stored page validation record by ID.',
        auth: 'Bearer avis_* API key with read:audits',
        parameters: [
          {
            name: 'id',
            type: 'uuid',
            description: 'The validation record identifier.',
            required: true,
          },
        ],
        returns: 'A previously stored validation result.',
        errors: ['404 Not found'],
      },
    ],
  },
  {
    id: 'oauth-interface',
    title: 'OAuth 2.0 API',
    icon: Lock,
    description:
      'The OAuth interface implements the Authorization Code grant so third-party applications can obtain scoped access tokens without sharing API keys.',
    usage:
      'Use this surface when a third-party application needs delegated access on behalf of an Alignment-or-higher user or workspace.',
    methods: [
      {
        method: 'POST',
        path: '/api/oauth/clients',
        summary: 'Registers a new OAuth client application.',
        auth: 'Authenticated session, Alignment or higher',
        body: [
          {
            name: 'name',
            type: 'string',
            description: 'Client display name. Range: 2 to 120 characters.',
            required: true,
          },
          {
            name: 'redirect_uris',
            type: 'string[]',
            description: 'One to five HTTPS redirect URIs, or localhost for development.',
            required: true,
          },
          {
            name: 'scopes',
            type: 'string[]',
            description: 'Requested scopes from read:audits, read:analytics, write:audits.',
          },
        ],
        returns: 'The newly created client plus a one-time client_secret value.',
        errors: ['400 Invalid client metadata', '403 Higher paid plan required'],
      },
      {
        method: 'GET',
        path: '/api/oauth/clients',
        summary: 'Lists enabled OAuth clients owned by the current user.',
        auth: 'Authenticated session',
        returns: 'A collection of registered OAuth clients with scopes and redirect URIs.',
      },
      {
        method: 'DELETE',
        path: '/api/oauth/clients/{id}',
        summary: 'Disables one OAuth client.',
        auth: 'Authenticated session',
        parameters: [
          { name: 'id', type: 'uuid', description: 'The client identifier.', required: true },
        ],
        returns: 'A success flag when the client is disabled.',
        errors: ['404 Client not found'],
      },
      {
        method: 'GET',
        path: '/api/oauth/authorize',
        summary: 'Validates the authorization request and returns consent metadata.',
        auth: 'Authenticated session',
        parameters: [
          {
            name: 'client_id',
            type: 'string',
            description: 'OAuth client identifier.',
            required: true,
          },
          {
            name: 'redirect_uri',
            type: 'uri',
            description: 'One registered redirect URI.',
            required: true,
          },
          { name: 'response_type', type: 'string', description: 'Must be code.', required: true },
          { name: 'scope', type: 'string', description: 'Space-delimited scope list.' },
          {
            name: 'state',
            type: 'string',
            description: 'Opaque caller state forwarded back to the client.',
          },
        ],
        returns: 'Consent metadata used by the frontend to render approval UI.',
        errors: ['400 Invalid client_id, redirect_uri, or response_type'],
      },
      {
        method: 'POST',
        path: '/api/oauth/authorize',
        summary: 'Approves or denies the authorization request.',
        auth: 'Authenticated session, Alignment or higher',
        body: [
          {
            name: 'client_id',
            type: 'string',
            description: 'OAuth client identifier.',
            required: true,
          },
          {
            name: 'redirect_uri',
            type: 'uri',
            description: 'A registered redirect URI.',
            required: true,
          },
          { name: 'scopes', type: 'string[]', description: 'The scopes to grant.' },
          { name: 'state', type: 'string', description: 'Opaque caller state.' },
          {
            name: 'approved',
            type: 'boolean',
            description: 'Whether the user approved the request.',
            required: true,
          },
        ],
        returns: 'A redirect URL containing either code + state or an access_denied error.',
        errors: ['400 redirect_uri mismatch', '403 Higher paid plan required'],
      },
      {
        method: 'POST',
        path: '/api/oauth/token',
        summary: 'Exchanges an authorization code for an access token.',
        auth: 'Client credentials in request body',
        body: [
          {
            name: 'grant_type',
            type: 'string',
            description: 'Must be authorization_code.',
            required: true,
          },
          {
            name: 'code',
            type: 'string',
            description: 'One-time authorization code.',
            required: true,
          },
          {
            name: 'redirect_uri',
            type: 'uri',
            description: 'The same redirect URI used during authorization.',
            required: true,
          },
          {
            name: 'client_id',
            type: 'string',
            description: 'OAuth client identifier.',
            required: true,
          },
          {
            name: 'client_secret',
            type: 'string',
            description: 'OAuth client secret.',
            required: true,
          },
        ],
        returns: 'An avist_* access token with a one-hour TTL.',
        errors: [
          '400 unsupported_grant_type',
          '400 invalid_request',
          '401 Invalid client credentials or code',
        ],
      },
      {
        method: 'POST',
        path: '/api/oauth/revoke',
        summary: 'Revokes an OAuth access token.',
        auth: 'Public endpoint with token + client credentials',
        body: [
          {
            name: 'token',
            type: 'string',
            description: 'The avist_* token to revoke.',
            required: true,
          },
          {
            name: 'client_id',
            type: 'string',
            description: 'OAuth client identifier.',
            required: true,
          },
          {
            name: 'client_secret',
            type: 'string',
            description: 'OAuth client secret.',
            required: true,
          },
        ],
        returns: 'A success response when the token is revoked or already inactive.',
      },
    ],
  },
  {
    id: 'mcp-interface',
    title: 'MCP and WebMCP Integrations API',
    icon: Cpu,
    description:
      'Connect AI assistant tools to AiVIS Cite Ledger over JSON-RPC style HTTP endpoints. These interfaces support citation tracking, competitor checks, brand integrity diagnostics, and monitoring workflows using API keys, OAuth tokens, or session JWTs.',
    usage:
      'Use MCP for desktop or IDE assistant connections, and WebMCP for browser-oriented clients. Both surfaces expose the same core tools with scope, tier, and auth enforcement.',
    methods: [
      {
        method: 'GET',
        path: '/api/mcp',
        summary: 'Returns MCP server metadata and capabilities.',
        auth: 'Bearer avis_* API key, avist_* OAuth token, or session JWT',
        returns: 'Server metadata, capability flags, and integration hints.',
        errors: ['401 Missing or invalid token', '403 Starter tier required'],
      },
      {
        method: 'GET',
        path: '/api/mcp/tools',
        summary: 'Lists MCP tools visible to the current principal and tier.',
        auth: 'Bearer avis_* API key, avist_* OAuth token, or session JWT',
        returns: 'A tool list with input schemas, required scopes, and tier gates.',
      },
      {
        method: 'POST',
        path: '/api/mcp/call',
        summary: 'Executes one MCP tool call.',
        auth: 'Bearer avis_* API key, avist_* OAuth token, or session JWT',
        body: [
          { name: 'name', type: 'string', description: 'The MCP tool name.', required: true },
          {
            name: 'arguments',
            type: 'object',
            description: 'Tool-specific argument object.',
            required: true,
          },
        ],
        returns: 'Tool output or a queued audit reference, depending on the tool.',
        errors: [
          '401 Invalid token',
          '403 Tool scope or tier denied',
          '429 Failed-auth rate limit',
        ],
      },
      {
        method: 'GET',
        path: '/.well-known/mcp.json',
        summary: 'Publishes unauthenticated discovery metadata for the MCP endpoint.',
        auth: 'None',
        returns: 'A manifest containing the MCP URL and discovery endpoints.',
      },
      {
        method: 'GET',
        path: '/.well-known/webmcp.json',
        summary: 'Publishes unauthenticated discovery metadata for WebMCP.',
        auth: 'None',
        returns: 'A manifest pointing to /api/webmcp, /api/webmcp/tools, and manifest endpoints.',
      },
      {
        method: 'GET',
        path: '/api/webmcp/tools',
        summary: 'Lists browser-friendly tool definitions.',
        auth: 'Bearer avis_* API key, avist_* OAuth token, or session JWT',
        returns: 'WebMCP tool metadata keyed by tool name.',
      },
      {
        method: 'POST',
        path: '/api/webmcp/tools/{toolName}',
        summary: 'Invokes one WebMCP tool.',
        auth: 'Bearer avis_* API key, avist_* OAuth token, or session JWT',
        parameters: [
          {
            name: 'toolName',
            type: 'string',
            description: 'The WebMCP tool to execute.',
            required: true,
          },
        ],
        returns: 'The invoked tool result, including async status endpoints for queued audits.',
      },
    ],
  },
  {
    id: 'github-interface',
    title: 'GitHub App API',
    icon: Network,
    description:
      'The GitHub App interface manages installation state, callback handling, repository inspection, and webhook ingestion for Auto Score Fix pull request workflows.',
    usage:
      'Use this surface to connect a repository-scoped GitHub App installation instead of storing long-lived personal access tokens.',
    methods: [
      {
        method: 'POST',
        path: '/api/github-app/webhook',
        summary: 'Receives installation lifecycle and merged pull request events from GitHub.',
        auth: 'GitHub HMAC signature in x-hub-signature-256',
        returns: 'A webhook acknowledgement if the payload signature is valid.',
        errors: ['401 Missing or invalid signature', '400 Invalid JSON payload'],
      },
      {
        method: 'GET',
        path: '/api/github-app/callback',
        summary:
          'Finalizes the installation flow after GitHub redirects the browser back to AiVIS Cite Ledger.',
        auth: 'Signed state parameter',
        parameters: [
          {
            name: 'installation_id',
            type: 'number',
            description: 'GitHub installation identifier.',
            required: true,
          },
          { name: 'setup_action', type: 'string', description: 'Install or update action.' },
          {
            name: 'state',
            type: 'string',
            description: 'Signed state tying the install to a user or workspace.',
            required: true,
          },
        ],
        returns:
          'A browser redirect to the Score Fix UI with installation status query parameters.',
      },
      {
        method: 'GET',
        path: '/api/github-app/status',
        summary:
          'Returns whether the GitHub App is configured and installed for the current user or workspace.',
        auth: 'Authenticated session + workspace context',
        returns: 'App metadata plus installation status for the current workspace.',
      },
      {
        method: 'GET',
        path: '/api/github-app/install-url',
        summary: 'Returns the signed installation URL used to start the GitHub App install flow.',
        auth: 'Authenticated session + workspace context',
        returns: 'A signed GitHub installation URL.',
      },
      {
        method: 'GET',
        path: '/api/github-app/repos',
        summary: 'Lists repositories visible to the current installation.',
        auth: 'Authenticated session + workspace context',
        returns: 'Repository metadata from the installation token.',
      },
      {
        method: 'GET',
        path: '/api/github-app/branches',
        summary: 'Lists branches for one installed repository.',
        auth: 'Authenticated session + workspace context',
        parameters: [
          {
            name: 'repo',
            type: 'string',
            description: 'The repository full name, for example owner/name.',
            required: true,
          },
        ],
        returns: 'Branch metadata from the installation token.',
      },
    ],
  },
  {
    id: 'compliance-interface',
    title: 'Compliance API',
    icon: ShieldCheck,
    description:
      'The compliance interface exposes public policy metadata and session-authenticated consent records.',
    usage:
      'Use this surface when you need public disclosure data or to synchronize consent state inside the signed-in product.',
    methods: [
      {
        method: 'GET',
        path: '/api/compliance/policy',
        summary: 'Returns consumer policy and disclaimer metadata.',
        auth: 'None',
        returns: 'Policy metadata suitable for public display or legal surface checks.',
      },
      {
        method: 'GET',
        path: '/api/compliance/consent',
        summary: 'Returns consent records for the signed-in account or workspace.',
        auth: 'Authenticated session',
        returns: 'Consent records visible to the current session.',
        errors: ['401 Session authentication required'],
      },
      {
        method: 'POST',
        path: '/api/compliance/consent',
        summary: 'Creates or updates one consent status record.',
        auth: 'Authenticated session',
        body: [
          { name: 'consentType', type: 'string', description: 'The consent category to update.' },
          { name: 'status', type: 'string', description: 'One of accepted, declined, or revoked.' },
          {
            name: 'policyVersion',
            type: 'string',
            description:
              'Optional policy version override; defaults to the current policy version.',
          },
          { name: 'source', type: 'string', description: 'Optional source label such as web.' },
        ],
        returns: 'The updated consent status.',
        errors: ['401 Session authentication required'],
      },
    ],
  },
];

const API_DOCS_COPY = {
  en: {
    title: 'API Documentation',
    subtitle:
      'Practical reference for AiVIS Cite Ledger REST, OAuth 2.0, MCP, GitHub App, and compliance endpoints',
    h1: 'AiVIS Cite Ledger API',
    intro:
      'Audit how AI systems understand your brand. Compare model outputs, validate citations, detect misinformation, and automate monitoring through APIs and webhooks — all backed by verifiable CITE LEDGER evidence. This reference documents the public REST API, OAuth 2.0 Authorization Code flow, MCP/WebMCP integrations, GitHub App lifecycle, and compliance endpoints.',
    conceptsTitle: 'AiVIS Cite Ledger API concepts and usage',
    interfacesTitle: 'Interfaces',
    authTitle: 'Authentication',
  },
  es: {
    title: 'Documentación de API',
    subtitle:
      'Referencia estilo MDN para las superficies REST, OAuth, MCP, GitHub App y cumplimiento de AiVIS Cite Ledger',
    h1: 'API de AiVIS Cite Ledger',
    intro:
      'La API de AiVIS Cite Ledger audita si un sitio es legible por máquinas, estructuralmente extraíble y apto para citas en respuestas generadas por IA. Esta referencia documenta la API REST pública, el flujo OAuth delegado, las interfaces MCP para agentes, el ciclo de vida de GitHub App y los endpoints de cumplimiento.',
    conceptsTitle: 'Conceptos y uso de la API de AiVIS Cite Ledger',
    interfacesTitle: 'Interfaces',
    authTitle: 'Autenticación',
  },
  de: {
    title: 'API-Dokumentation',
    subtitle:
      'MDN-Referenz fuer die REST-, OAuth-, MCP-, GitHub-App- und Compliance-Schnittstellen von AiVIS Cite Ledger',
    h1: 'AiVIS Cite Ledger API',
    intro:
      'Die AiVIS Cite Ledger API prueft, ob eine Website maschinenlesbar, strukturell extrahierbar und fuer Zitate in KI-generierten Antworten geeignet ist. Diese Referenz dokumentiert die oeffentliche REST-API, den delegierten OAuth-Flow, agentenfaehige MCP-Schnittstellen, den GitHub-App-Lebenszyklus und Compliance-Endpunkte.',
    conceptsTitle: 'AiVIS Cite Ledger API-Konzepte und Nutzung',
    interfacesTitle: 'Schnittstellen',
    authTitle: 'Authentifizierung',
  },
  uk: {
    title: 'API документація',
    subtitle:
      'Довідник у стилі MDN для REST, OAuth, MCP, GitHub App та compliance-поверхонь AiVIS Cite Ledger',
    h1: 'API AiVIS Cite Ledger',
    intro:
      'API AiVIS Cite Ledger перевіряє, чи сайт є машиночитним, структурно придатним до витягування та готовим до цитування в AI-відповідях. У цьому довіднику описано публічний REST API, делегований OAuth-потік, MCP-інтерфейси для агентів, життєвий цикл GitHub App і compliance-ендпойнти.',
    conceptsTitle: 'Концепти та використання API AiVIS Cite Ledger',
    interfacesTitle: 'Інтерфейси',
    authTitle: 'Автентифікація',
  },
} as const;

const INTERFACE_COPY = {
  es: {
    'rest-overview': {
      title: 'API REST Externa',
      description:
        'La API REST externa de AiVIS Cite Ledger expone recursos de auditoria, analitica, evidencia, competidores, uso y validacion de pagina para integraciones por workspace.',
      usage:
        'Usa esta superficie cuando necesites registros paginados, respuestas vinculadas a evidencia o trabajos de integracion programados.',
    },
    'oauth-interface': {
      title: 'API OAuth 2.0',
      description:
        'La interfaz OAuth implementa Authorization Code para acceso delegado con scopes sin compartir claves API.',
      usage:
        'Usala cuando una app de terceros necesite acceso en nombre de un usuario o workspace con permisos.',
    },
    'mcp-interface': {
      title: 'API MCP y WebMCP',
      description:
        'Las interfaces MCP exponen auditoria y analitica de AiVIS Cite Ledger a agentes de IA por endpoints HTTP tipo JSON-RPC.',
      usage:
        'Usa MCP para descubrimiento de herramientas por agentes y WebMCP para integraciones orientadas a navegador.',
    },
    'github-interface': {
      title: 'API de GitHub App',
      description:
        'Gestiona instalacion, callback, inspeccion de repositorios y webhooks para flujos Auto Score Fix.',
      usage:
        'Usa esta superficie para instalaciones de GitHub App por repositorio sin usar tokens personales de larga duracion.',
    },
    'compliance-interface': {
      title: 'API de Compliance',
      description:
        'Expone metadatos de politicas publicas y registros de consentimiento autenticados por sesion.',
      usage:
        'Usa esta superficie para consultar politicas publicas y sincronizar estado de consentimiento.',
    },
  },
  de: {
    'rest-overview': {
      title: 'Externe REST-API',
      description:
        'Die externe REST-API von AiVIS Cite Ledger stellt Audit-, Analyse-, Evidenz-, Wettbewerbs-, Nutzungs- und Seitenvalidierungsressourcen bereit.',
      usage:
        'Nutze diese Schnittstelle fuer paginierte Datensaetze, evidenzgebundene Antworten und geplante Integrationsjobs.',
    },
    'oauth-interface': {
      title: 'OAuth-2.0-API',
      description:
        'Die OAuth-Schnittstelle nutzt den Authorization-Code-Flow fuer delegierten Zugriff mit Scopes ohne API-Key-Weitergabe.',
      usage:
        'Nutze diese Schnittstelle, wenn Drittanbieter-Apps Zugriff im Namen eines Nutzers oder Workspace benoetigen.',
    },
    'mcp-interface': {
      title: 'MCP- und WebMCP-API',
      description:
        'MCP-Schnittstellen stellen Audit- und Analysefunktionen fuer KI-Agenten ueber JSON-RPC-aehnliche HTTP-Endpunkte bereit.',
      usage:
        'Nutze MCP fuer agentennative Tool-Erkennung und WebMCP fuer browserorientierte Agent-Integrationen.',
    },
    'github-interface': {
      title: 'GitHub-App-API',
      description:
        'Verwaltet Installationsstatus, Callback-Handling, Repository-Inspektion und Webhook-Ingestion fuer Auto-Score-Fix-Workflows.',
      usage:
        'Nutze diese Schnittstelle fuer repositorybasierte GitHub-App-Installationen statt langlebiger Personal Access Tokens.',
    },
    'compliance-interface': {
      title: 'Compliance-API',
      description:
        'Stellt oeffentliche Richtlinienmetadaten und sitzungsauthentifizierte Einwilligungsdaten bereit.',
      usage:
        'Nutze diese Schnittstelle fuer Policy-Abfragen und die Synchronisierung des Einwilligungsstatus.',
    },
  },
  uk: {
    'rest-overview': {
      title: 'Зовнішній REST API',
      description:
        'Зовнішній REST API AiVIS Cite Ledger надає ресурси аудиту, аналітики, доказів, конкурентів, використання та валідації сторінок.',
      usage:
        'Використовуйте цей інтерфейс для пагінованих записів, evidence-first відповідей і планових інтеграційних задач.',
    },
    'oauth-interface': {
      title: 'OAuth 2.0 API',
      description:
        'OAuth-інтерфейс реалізує Authorization Code для делегованого доступу зі scope без передачі API-ключів.',
      usage:
        'Використовуйте його, коли сторонній застосунок має отримати доступ від імені користувача або workspace.',
    },
    'mcp-interface': {
      title: 'MCP та WebMCP API',
      description:
        'Інтерфейси MCP відкривають можливості аудиту й аналітики AiVIS Cite Ledger для AI-агентів через HTTP-ендпойнти у стилі JSON-RPC.',
      usage:
        'Використовуйте MCP для агентного discovery/invoke, а WebMCP для браузерно-орієнтованих інтеграцій.',
    },
    'github-interface': {
      title: 'GitHub App API',
      description:
        'Керує встановленням, callback, переглядом репозиторіїв і webhooks для Auto Score Fix workflow.',
      usage:
        'Використовуйте цей інтерфейс для встановлення GitHub App на рівні репозиторію замість довгоживучих персональних токенів.',
    },
    'compliance-interface': {
      title: 'Compliance API',
      description:
        'Надає публічні policy-метадані та consent-записи, доступні через сесійну автентифікацію.',
      usage:
        'Використовуйте цей інтерфейс для публічних policy-даних та синхронізації статусів consent.',
    },
  },
} as const;

function normalizeLocale(raw?: string): 'en' | 'es' | 'de' | 'uk' {
  const normalized = String(raw || 'en').toLowerCase();
  if (normalized.startsWith('es')) return 'es';
  if (normalized.startsWith('de')) return 'de';
  if (normalized.startsWith('uk') || normalized.startsWith('ua')) return 'uk';
  return 'en';
}

const commonErrors = [
  {
    code: '401 INVALID_API_KEY',
    detail:
      'The API key is missing, invalid, disabled, revoked, expired, or not allowed for the current tier.',
  },
  {
    code: '403 INSUFFICIENT_SCOPE',
    detail:
      'The current API key or token is valid but does not include the scope required by the requested operation.',
  },
  {
    code: '403 Tier gate',
    detail:
      'The principal is authenticated, but the current tier does not include the requested surface such as OAuth registration or specific MCP tools.',
  },
  {
    code: '404 Not found',
    detail:
      'The requested audit, validation record, or installation-scoped resource is missing or outside the caller workspace boundary.',
  },
  {
    code: '429 RATE_LIMITED',
    detail:
      'The API or failed-auth limiter has throttled the caller to preserve production stability.',
  },
];

function Badge({
  children,
  tone = 'emerald',
}: {
  children: React.ReactNode;
  tone?: 'emerald' | 'cyan' | 'amber' | 'violet';
}) {
  const toneClass = {
    emerald: 'border-emerald-300/40 bg-emerald-500/12 text-emerald-200',
    cyan: 'border-cyan-300/40 bg-cyan-500/12 text-cyan-200',
    amber: 'border-amber-300/40 bg-amber-500/12 text-amber-100',
    violet: 'border-violet-300/40 bg-violet-500/12 text-violet-200',
  }[tone];

  return (
    <span
      className={`inline-flex items-center gap-2 px-3 py-1 rounded-full border text-xs font-semibold tracking-[0.08em] uppercase ${toneClass}`}
    >
      {children}
    </span>
  );
}

function MethodBlock({ spec }: { spec: MethodSpec }) {
  return (
    <article className="rounded-xl border border-white/12 bg-charcoal-light/30 p-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="inline-flex items-center rounded-md bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-200">
          {spec.method}
        </span>
        <code className="text-sm text-white/90 break-all">{spec.path}</code>
      </div>

      <p className="mt-3 text-sm text-white/80 leading-relaxed">
        <strong>{`${spec.path} ${spec.method === 'GET' ? 'endpoint' : 'operation'}`}</strong>{' '}
        {spec.summary}
      </p>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div>
          <h4 className="text-sm font-semibold text-white">Authentication</h4>
          <p className="mt-1 text-sm text-white/70 leading-relaxed">{spec.auth}</p>
        </div>
        <div>
          <h4 className="text-sm font-semibold text-white">Return value</h4>
          <p className="mt-1 text-sm text-white/70 leading-relaxed">{spec.returns}</p>
        </div>
      </div>

      {spec.parameters && spec.parameters.length > 0 && (
        <div className="mt-4">
          <h4 className="text-sm font-semibold text-white">Parameters</h4>
          <dl className="mt-2 space-y-2">
            {spec.parameters.map((parameter) => (
              <div
                key={parameter.name}
                className="rounded-lg border border-white/8 bg-charcoal/70 p-3"
              >
                <dt className="text-sm font-medium text-white">
                  <code>{parameter.name}</code>{' '}
                  <span className="text-white/45">{parameter.type}</span>
                  {parameter.required && (
                    <span className="ml-2 text-[10px] uppercase tracking-wide text-amber-200">
                      required
                    </span>
                  )}
                </dt>
                <dd className="mt-1 text-sm text-white/65 leading-relaxed">
                  {parameter.description}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {spec.body && spec.body.length > 0 && (
        <div className="mt-4">
          <h4 className="text-sm font-semibold text-white">Request body</h4>
          <dl className="mt-2 space-y-2">
            {spec.body.map((field) => (
              <div key={field.name} className="rounded-lg border border-white/8 bg-charcoal/70 p-3">
                <dt className="text-sm font-medium text-white">
                  <code>{field.name}</code> <span className="text-white/45">{field.type}</span>
                  {field.required && (
                    <span className="ml-2 text-[10px] uppercase tracking-wide text-amber-200">
                      required
                    </span>
                  )}
                </dt>
                <dd className="mt-1 text-sm text-white/65 leading-relaxed">{field.description}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {spec.errors && spec.errors.length > 0 && (
        <div className="mt-4">
          <h4 className="text-sm font-semibold text-white">Exceptions and error responses</h4>
          <ul className="mt-2 space-y-1.5 text-sm text-white/65">
            {spec.errors.map((error) => (
              <li key={error}>• {error}</li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}

function InterfaceSection({ section }: { section: InterfaceSpec }) {
  const Icon = section.icon;

  return (
    <section id={section.id} className="scroll-mt-24">
      <div className="rounded-2xl border border-white/12 bg-charcoal-light/40 p-6 sm:p-7">
        <div className="flex items-start gap-3">
          <div className="rounded-xl border border-white/12 bg-charcoal/80 p-3 text-cyan-200">
            <Icon className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-2xl font-bold tracking-tight text-white">{section.title}</h2>
            <p className="mt-2 text-sm text-white/75 leading-relaxed">{section.description}</p>
            <p className="mt-2 text-sm text-white/62 leading-relaxed">{section.usage}</p>
          </div>
        </div>

        <div className="mt-6 space-y-4">
          {section.methods.map((method) => (
            <MethodBlock key={`${method.method}:${method.path}`} spec={method} />
          ))}
        </div>
      </div>
    </section>
  );
}

export default function ApiDocsPage() {
  const [interfacePage, setInterfacePage] = useState(1);
  const { i18n } = useTranslation();
  const locale = normalizeLocale(i18n.resolvedLanguage || i18n.language);
  const copy = API_DOCS_COPY[locale];
  const localizedInterfaces = interfaces.map((section) => {
    if (locale === 'en') return section;
    const override = INTERFACE_COPY[locale]?.[section.id as keyof (typeof INTERFACE_COPY)['es']];
    if (!override) return section;
    return {
      ...section,
      title: override.title,
      description: override.description,
      usage: override.usage,
    };
  });

  const INTERFACES_PER_PAGE = 2;
  const interfaceTotalPages = Math.max(
    1,
    Math.ceil(localizedInterfaces.length / INTERFACES_PER_PAGE)
  );
  const pagedInterfaces = useMemo(() => {
    const start = (interfacePage - 1) * INTERFACES_PER_PAGE;
    return localizedInterfaces.slice(start, start + INTERFACES_PER_PAGE);
  }, [localizedInterfaces, interfacePage]);

  useEffect(() => {
    void initApiClient();
  }, []);

  useEffect(() => {
    setInterfacePage(1);
  }, [locale]);

  useEffect(() => {
    setInterfacePage((previous) => Math.min(previous, interfaceTotalPages));
  }, [interfaceTotalPages]);

  usePageMeta({
    title: 'API Docs | MDN-Style Developer Reference',
    description:
      'MDN-style reference documentation for the AiVIS Cite Ledger API: overview, auth models, resource interfaces, method details, return values, errors, and agent discovery endpoints.',
    path: '/api-docs',
    structuredData: [
      buildTechArticleSchema({
        title: 'AiVIS Cite Ledger API Documentation',
        description:
          'MDN-style reference documentation for the AiVIS Cite Ledger API including overview, interfaces, methods, parameters, return values, and error semantics.',
        path: '/api-docs',
        proficiencyLevel: 'Expert',
        dependencies: 'AiVIS Cite Ledger account · API key or OAuth token · Workspace access',
      }),
      buildWebPageSchema({
        path: '/api-docs',
        name: 'AiVIS Cite Ledger API Documentation',
        description:
          'Structured reference documentation for the AiVIS Cite Ledger external API, OAuth, MCP, GitHub App, and compliance endpoints.',
      }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'API Docs', path: '/api-docs' },
      ]),
      buildSharedProductSchema(),
    ],
  });

  return (
    <PublicPageFrame
      icon={Code2}
      title={copy.title}
      subtitle={copy.subtitle}
      maxWidthClass="max-w-6xl"
    >
      <main id="api-docs-main-content" aria-label="API documentation content">
        <section className="space-y-6">
          <nav
            className="overflow-x-auto rounded-2xl border border-white/12 bg-charcoal-light/35 p-4"
            aria-label="API documentation sections"
          >
            <ul className="min-w-max flex flex-wrap gap-2 text-xs text-white/70">
              <li>
                <a
                  href="#api-docs-concepts"
                  className="rounded-md px-2 py-1 hover:bg-white/10 hover:text-white"
                >
                  Concepts
                </a>
              </li>
              <li>
                <a
                  href="#api-docs-auth"
                  className="rounded-md px-2 py-1 hover:bg-white/10 hover:text-white"
                >
                  Authentication
                </a>
              </li>
              <li>
                <a
                  href="#api-docs-examples"
                  className="rounded-md px-2 py-1 hover:bg-white/10 hover:text-white"
                >
                  Examples
                </a>
              </li>
              <li>
                <a
                  href="#api-docs-errors"
                  className="rounded-md px-2 py-1 hover:bg-white/10 hover:text-white"
                >
                  Errors
                </a>
              </li>
              <li>
                <a
                  href="#api-docs-discovery"
                  className="rounded-md px-2 py-1 hover:bg-white/10 hover:text-white"
                >
                  Discovery
                </a>
              </li>
            </ul>
          </nav>
          <div className="rounded-2xl border border-white/12 bg-charcoal-light/40 p-6 sm:p-8">
            <div className="flex flex-wrap items-center gap-3">
              <Badge tone="emerald">
                <BookOpen className="w-3.5 h-3.5" />
                MDN-style reference
              </Badge>
              <Badge tone="cyan">
                <FileJson className="w-3.5 h-3.5" />
                OpenAPI-backed
              </Badge>
              <Badge tone="violet">
                <KeyRound className="w-3.5 h-3.5" />
                Multi-auth
              </Badge>
            </div>

            <h1 className="mt-4 text-3xl font-bold tracking-tight text-balance sm:text-4xl">
              {copy.h1}
            </h1>
            <p className="mt-3 max-w-3xl break-words text-white/78 leading-relaxed">{copy.intro}</p>
          </div>

          <div className="grid gap-4 lg:grid-cols-[1.25fr_0.75fr]">
            <article
              id="api-docs-concepts"
              className="min-w-0 rounded-2xl border border-white/12 bg-charcoal-light/35 p-6 scroll-mt-24"
            >
              <h2 className="text-xl font-semibold text-white">{copy.conceptsTitle}</h2>
              <div className="mt-4 space-y-3 text-sm text-white/72 leading-relaxed">
                <p>
                  The external API is resource-oriented and evidence-first. Audits, analytics,
                  usage, and validation records are returned in stable JSON envelopes so downstream
                  systems can store results without inventing visibility claims.
                </p>
                <p>
                  Authentication differs by surface. The external REST API uses workspace-scoped
                  <code className="mx-1">avis_*</code> Bearer API keys. OAuth returns delegated
                  <code className="mx-1">avist_*</code> access tokens. MCP and WebMCP accept both,
                  and also accept the in-product session JWT for the first-party console.
                </p>
                <p>
                  Tier enforcement remains server-authoritative. Signal is required for OAuth client
                  registration, Starter is the baseline for MCP access, and higher-risk operations
                  are further gated per tool or route.
                </p>
              </div>
            </article>

            <aside className="min-w-0 rounded-2xl border border-white/12 bg-charcoal-light/35 p-6">
              <h2 className="text-xl font-semibold text-white">{copy.interfacesTitle}</h2>
              <ul className="mt-4 space-y-3 text-sm">
                {localizedInterfaces.map((section) => {
                  const Icon = section.icon;
                  return (
                    <li key={section.id}>
                      <a
                        href={`#${section.id}`}
                        className="flex min-w-0 items-start gap-3 rounded-xl border border-white/8 bg-charcoal/60 px-4 py-3 text-white/80 hover:border-white/18 hover:text-white transition-colors"
                      >
                        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
                        <span>
                          <span className="block font-medium text-white">{section.title}</span>
                          <span className="mt-0.5 block break-words text-xs text-white/55 line-clamp-2">
                            {section.description}
                          </span>
                        </span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </aside>
          </div>

          <article
            id="api-docs-auth"
            className="min-w-0 rounded-2xl border border-white/12 bg-charcoal-light/35 p-6 scroll-mt-24"
          >
            <h2 className="text-xl font-semibold text-white">{copy.authTitle}</h2>
            <div className="mt-4 grid gap-4 md:grid-cols-3">
              {[
                {
                  title: 'API key',
                  detail:
                    'Use Authorization: Bearer avis_* for the external REST API and MCP interfaces. Keys are workspace-bound and scope-limited.',
                },
                {
                  title: 'OAuth access token',
                  detail:
                    'Use Authorization: Bearer avist_* for delegated app access and agent integrations that should not hold a raw API key.',
                },
                {
                  title: 'Session authentication',
                  detail:
                    'Use the signed-in browser session for consent routes, OAuth client management, GitHub App status, and first-party consoles.',
                },
              ].map((item) => (
                <div
                  key={item.title}
                  className="rounded-xl border border-white/10 bg-charcoal/70 p-4"
                >
                  <h3 className="text-sm font-semibold text-white">{item.title}</h3>
                  <p className="mt-2 text-sm text-white/65 leading-relaxed">{item.detail}</p>
                </div>
              ))}
            </div>
          </article>

          <article
            id="api-docs-examples"
            className="min-w-0 rounded-2xl border border-white/12 bg-charcoal-light/35 p-6 scroll-mt-24"
          >
            <h2 className="text-xl font-semibold text-white">Examples</h2>
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-white/10 bg-charcoal/70 p-4">
                <h3 className="text-sm font-semibold text-white">List audits</h3>
                <pre className="mt-3 max-w-full overflow-x-auto rounded-lg border border-white/8 bg-charcoal px-3 py-3 text-[11px] text-white/85 sm:text-xs">
                  {`curl "https://api.aivis.biz/api/v1/audits?limit=25&offset=0" \\
  -H "Authorization: Bearer avis_your_api_key"`}
                </pre>
              </div>
              <div className="rounded-xl border border-white/10 bg-charcoal/70 p-4">
                <h3 className="text-sm font-semibold text-white">MCP server configuration</h3>
                <pre className="mt-3 max-w-full overflow-x-auto rounded-lg border border-white/8 bg-charcoal px-3 py-3 text-[11px] text-white/85 sm:text-xs">
                  {`{
  "mcpServers": {
    "aivis": {
      "url": "https://api.aivis.biz/api/mcp",
      "headers": {
        "Authorization": "Bearer avis_your_api_key"
      }
    }
  }
}`}
                </pre>
              </div>
            </div>
          </article>

          <SubtlePagination
            page={interfacePage}
            totalPages={interfaceTotalPages}
            onPageChange={setInterfacePage}
            itemLabel="API interface sections"
          />

          <AnimatePresence mode="wait">
            <motion.div
              key={`interfaces-page-${interfacePage}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              className="space-y-6"
            >
              {pagedInterfaces.map((section) => (
                <InterfaceSection key={section.id} section={section} />
              ))}
            </motion.div>
          </AnimatePresence>

          <SubtlePagination
            page={interfacePage}
            totalPages={interfaceTotalPages}
            onPageChange={setInterfacePage}
            itemLabel="API interface sections"
          />

          <article
            id="api-docs-errors"
            className="min-w-0 rounded-2xl border border-white/12 bg-charcoal-light/35 p-6 scroll-mt-24"
          >
            <h2 className="text-xl font-semibold text-white">Common error responses</h2>
            <dl className="mt-4 space-y-3">
              {commonErrors.map((error) => (
                <div
                  key={error.code}
                  className="rounded-xl border border-white/10 bg-charcoal/70 p-4"
                >
                  <dt className="text-sm font-semibold text-white">{error.code}</dt>
                  <dd className="mt-1 text-sm text-white/65 leading-relaxed">{error.detail}</dd>
                </div>
              ))}
            </dl>
          </article>

          <article
            id="api-docs-discovery"
            className="min-w-0 rounded-2xl border border-white/12 bg-charcoal-light/35 p-6 scroll-mt-24"
          >
            <h2 className="text-xl font-semibold text-white">Specifications and discovery</h2>
            <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {[
                {
                  icon: FileJson,
                  title: 'OpenAPI document',
                  text: '/api/v1/openapi.json publishes the machine-readable REST schema.',
                },
                {
                  icon: Waypoints,
                  title: 'MCP discovery',
                  text: '/.well-known/mcp.json publishes MCP discovery metadata.',
                },
                {
                  icon: Globe,
                  title: 'WebMCP discovery',
                  text: '/.well-known/webmcp.json publishes browser-native tool discovery metadata.',
                },
                {
                  icon: Lock,
                  title: 'OAuth flow',
                  text: 'Authorization Code grant with one-hour avist_* access tokens.',
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="min-w-0 rounded-xl border border-white/10 bg-charcoal/70 p-4"
                  >
                    <Icon className="h-4 w-4 text-cyan-300" />
                    <h3 className="mt-3 text-sm font-semibold text-white">{item.title}</h3>
                    <p className="mt-2 text-sm text-white/65 leading-relaxed">{item.text}</p>
                  </div>
                );
              })}
            </div>
          </article>

          <article className="rounded-2xl border border-white/12 bg-charcoal-light/35 p-6">
            <h2 className="text-xl font-semibold text-white">See also</h2>
            <div className="mt-4 flex flex-wrap gap-3 text-sm">
              <Link
                to="/pricing#signal"
                className="rounded-lg border border-white/12 bg-charcoal/70 px-4 py-2 text-white/80 hover:text-white hover:border-white/22 transition-colors"
              >
                Pricing and tier access
              </Link>
              <Link
                to="/help"
                className="rounded-lg border border-white/12 bg-charcoal/70 px-4 py-2 text-white/80 hover:text-white hover:border-white/22 transition-colors"
              >
                Help center
              </Link>
              <a
                href="https://developer.mozilla.org/en-US/docs/MDN/Writing_guidelines/Howto/Write_an_api_reference"
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-lg border border-white/12 bg-charcoal/70 px-4 py-2 text-white/80 hover:text-white hover:border-white/22 transition-colors"
              >
                MDN API reference guideline
              </a>
            </div>
          </article>
        </section>
      </main>
    </PublicPageFrame>
  );
}

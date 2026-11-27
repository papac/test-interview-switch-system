/**
 * Frontières de l'architecture hexagonale par fonctionnalité (design §5, ADR-001).
 *   src/@vendor/                     socle générique (domaine, application, infrastructure, interface)
 *   src/app/<feature>/core/domain    règles métier pures
 *   src/app/<feature>/core/application  services applicatifs et ports
 *   src/app/<feature>/infrastructure    adaptateurs (persistance, HTTP sortant, Blnk, Keycloak…)
 *   src/app/<feature>/interface         contrôleurs, commandes/requêtes CQRS, guards
 * Exécuté par `npm run arch` (inclus dans `npm test`).
 */
const FRAMEWORKS = '^(node_modules/)?(@nestjs|typeorm|pg|undici|express|unleash-client|nestjs-pino|pino|jose)(/|$)';

module.exports = {
  forbidden: [
    {
      name: 'domain-is-pure',
      comment: 'Le domaine ne dépend que du domaine de sa fonctionnalité et du domaine du socle.',
      severity: 'error',
      from: { path: '(^|/)app/([^/]+)/core/domain/' },
      to: { pathNot: ['(^|/)app/$2/core/domain/', '(^|/)@vendor/domain/', 'node_modules/uuid'] },
    },
    {
      name: 'vendor-domain-is-pure',
      comment: 'Le domaine du socle ne dépend d\'aucun framework.',
      severity: 'error',
      from: { path: '(^|/)@vendor/domain/' },
      to: { path: [FRAMEWORKS, '(^|/)@vendor/(application|infrastructure|interface)/'] },
    },
    {
      name: 'application-no-infra',
      comment: "Les services applicatifs ne connaissent ni le framework, ni le transport, ni le stockage.",
      severity: 'error',
      from: { path: '(^|/)app/[^/]+/core/application/' },
      to: { path: ['/infrastructure/', '/interface/', FRAMEWORKS] },
    },
    {
      name: 'features-via-index',
      comment: "Une fonctionnalité n'en utilise une autre que par sa surface publique (index.ts).",
      severity: 'error',
      from: { path: '(^|/)app/([^/]+)/' },
      to: {
        path: '(^|/)app/[^/]+/',
        pathNot: ['(^|/)app/$2/', '(^|/)app/[^/]+/index\\.ts$'],
      },
    },
    {
      name: 'vendor-not-app',
      comment: 'Le socle ne dépend d\'aucune fonctionnalité.',
      severity: 'error',
      from: { path: '(^|/)@vendor/' },
      to: { path: '(^|/)app/' },
    },
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '\\.spec\\.ts$' },
    tsConfig: { fileName: 'tsconfig.json' },
    tsPreCompilationDeps: true,
  },
};

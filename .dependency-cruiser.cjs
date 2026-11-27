/**
 * Frontières de la Clean Architecture par fonctionnalité (design §5, ADR-001).
 * Exécuté par `npm run arch` (inclus dans `npm test`).
 */
const FRAMEWORKS = '^(node_modules/)?(@nestjs|typeorm|pg|undici|express|unleash-client|nestjs-pino|pino)';

module.exports = {
  forbidden: [
    {
      name: 'domain-is-pure',
      comment: 'Le domaine ne dépend que du domaine de sa fonctionnalité et du noyau partagé.',
      severity: 'error',
      from: { path: '/domain/' },
      to: {
        pathNot: ['/domain/', '^src/shared/kernel/'],
      },
    },
    {
      name: 'application-no-infra',
      comment: "Les cas d'usage ne connaissent ni le framework, ni le transport, ni le stockage.",
      severity: 'error',
      from: { path: '/application/' },
      to: { path: ['/infrastructure/', FRAMEWORKS] },
    },
    {
      name: 'features-via-index',
      comment: "Une fonctionnalité n'en utilise une autre que par sa surface publique (index.ts).",
      severity: 'error',
      from: { path: '(^|/)features/([^/]+)/' },
      to: {
        path: '(^|/)features/[^/]+/',
        pathNot: ['(^|/)features/$2/', '(^|/)features/[^/]+/index\\.ts$'],
      },
    },
    {
      name: 'shared-not-features',
      comment: 'Le code partagé ne dépend d\'aucune fonctionnalité.',
      severity: 'error',
      from: { path: '^src/shared/' },
      to: { path: '^src/features/' },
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

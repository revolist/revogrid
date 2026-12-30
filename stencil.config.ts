import { Config } from '@stencil/core';
import { sass } from '@stencil/sass';
import { angularOutputTarget } from '@revolist/stencil-angular-output';
import { reactOutputTarget } from '@stencil/react-output-target';
import { vueOutputTarget } from '@stencil/vue-output-target';
import { svelteOutputTarget } from '@revolist/svelte-output-target';
import { vueOutputTarget as vue2OutputTarget } from '@revolist/stencil-vue2-output-target';
import { dashOutputTarget } from '@revolist/stencil-dash-output-target';
import { eventListOutputTarget } from './scripts/event-list.plugin';
import { hydrateTypesOutputTarget } from './scripts/hydrate-types.plugin';
import { demoDropdownStyles } from './scripts/demo-dropdown-styles.plugin';

const componentCorePackage = '@revolist/revogrid';
const parent = './packages';
const entry = 'revogrid.ts';

const excludeComponents = [
  'revogr-clipboard',
  'revogr-data',
  'revogr-edit',
  'revogr-focus',
  'revogr-header',
  'revogr-order-editor',
  'revogr-overlay-selection',
  'revogr-row-headers',
  'revogr-scroll-virtual',
  'revogr-temp-range',
  'revogr-viewport-scroll',
];

const directivesProxyFile = (name: string, filepath = entry) =>
  `${parent}/${name}/lib/${filepath}`;

const angularPath = (name: string, filepath = entry) =>
  `${parent}/angular/projects/${name}/src/lib/${filepath}`;

const customElementsDir = 'standalone';

export const config: Config = {
  // https://github.com/ionic-team/stencil/blob/master/src/declarations/stencil-public-compiler.ts
  enableCache: true,
  hashFileNames: false,
  autoprefixCss: false,
  minifyCss: true,
  minifyJs: false, // Keep VNode unminified for inner properties access
  preamble: 'Built by Revolist OU ❤️',
  hashedFileNameLength: 8,
  invisiblePrehydration: false,
  extras: {
    // This is to tackle an Angular specific performance issue:
    initializeNextTick: true,
    // Don’t need any of these so setting them to “false”:
    scriptDataOpts: false,
    appendChildSlotFix: false,
    cloneNodeFix: false,
    slotChildNodesFix: false,
    // Required by Vite to bundle a Stencil project (https://github.com/vitejs/vite/issues/12434#issuecomment-1471305880)
    enableImportInjection: true,
  },

  namespace: 'revo-grid',
  taskQueue: 'async',
  validatePrimaryPackageOutputTarget: true,
  plugins: [sass()],
  // proxies
  outputTargets: [
    // #region Vue
    vue2OutputTarget({
      componentCorePackage,
      proxiesFile: directivesProxyFile('vue2'),
      excludeComponents,
    }),
    vueOutputTarget({
      componentCorePackage,
      proxiesFile: directivesProxyFile('vue3'),
      excludeComponents,
      includePolyfills: true,
    }),
    // #endregion

    // #region Angular
    angularOutputTarget({
      componentCorePackage,
      outputType: 'standalone',
      customElementsDir: customElementsDir,
      directivesProxyFile: angularPath('angular-datagrid', `components.ts`),
      directivesArrayFile: angularPath('angular-datagrid', entry),
      excludeComponents,
      lazyLoadCustomElements: true,
    }),
    // #endregion

    // #region React
    reactOutputTarget({
      componentCorePackage,
      proxiesFile: directivesProxyFile('react'),
      excludeComponents,
    }),
    // #endregion

    // #region Svelte
    svelteOutputTarget({
      componentCorePackage,
      proxiesFile: directivesProxyFile('svelte'),
      includeDefineCustomElements: true,
      legacy: false,
      excludeComponents,
    }),
    // #endregion

    // #region Dash
    dashOutputTarget({
      outputDir: './packages/dash/src/lib/components',
      components: ['revo-grid'],
      componentNames: {
        'revo-grid': 'RevoGrid',
      },
      customElements: {
        'revo-grid': {
          importPath: '../define-custom-elements.js',
          defineCustomElement: 'defineCustomElement',
        },
      },
      excludeProperties: [
        'editors',
        'focusTemplate',
        'jobsBeforeRender',
        'plugins',
        'registerVNode',
      ],
      defaultEvents: [
        'afteredit',
        'afterfocus',
        'headerclick',
        'roworderchanged',
        'aftersortingapply',
        'beforefilterapply',
        'aftercolumnresize',
      ],
    }),
    // #endregion

    // custom element, no polifil
    {
      type: 'dist-custom-elements',
      customElementsExportBehavior: 'single-export-module',
      minify: true,
      dir: customElementsDir,
      generateTypeDeclarations: true,
      empty: true,
    },
    {
      type: 'dist',
      esmLoaderPath: '../loader',
      empty: true,
      isPrimaryPackageOutputTarget: true,
    },
    {
      type: 'docs-readme',
      dir: './docs/guide/api',
      footer: '*Built with ❤️ by Revolist OU*',
    },
    eventListOutputTarget({
      mdPath: './docs/guide/api/events.md',
      tsPath: './src/types/events.ts',
      footer: '*Built with ❤️ by Revolist OU*',
    }),
    {
      type: 'docs-vscode',
      file: 'vscode-data.json',
    },
    {
      type: 'dist-hydrate-script',
    },
    hydrateTypesOutputTarget(),
    demoDropdownStyles,
    {
      type: 'www',
      copy: [
        { src: 'serve', dest: '.' },
        {
          src: '../node_modules/@revolist/ui/browser/revo-ui.js',
          dest: './revo-ui/revo-ui.js',
        },
        {
          src: '../node_modules/@revolist/ui/styles.css',
          dest: './revo-ui/styles.css',
        },
        { src: '**/e2e/*.html' },
        { src: '**/e2e/*.css' },
      ],
      serviceWorker: null, // disable service workers
    },
  ],
  nodeResolve: {
    preferBuiltins: true,
  },
  devServer: {
    // Bind to localhost explicitly so Chrome's Private Network Access policy
    // does not block script requests from the 0.0.0.0 loopback address.
    address: 'localhost',
  },
  testing: {
    // lodash is aliased to lodash-es (ESM), so we need Jest to transform it
    transformIgnorePatterns: ['/node_modules/(?!(lodash)/)'],
    roots: ['<rootDir>/src', '<rootDir>/test'],
    testRegex: ['/test/.*\\.spec\\.ts$'],
    transform: {
      '^.+\\.(ts|tsx|jsx|css|mjs|js)$':
        '<rootDir>/node_modules/@stencil/core/testing/jest-preprocessor.js',
    },
  },
};

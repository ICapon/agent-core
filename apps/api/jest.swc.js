/** Opciones de @swc/jest: decoradores legacy + metadata (necesarios para NestJS/TypeORM). */
module.exports = {
  swcrc: false,
  jsc: {
    target: 'es2021',
    parser: { syntax: 'typescript', decorators: true },
    transform: { legacyDecorator: true, decoratorMetadata: true },
    keepClassNames: true,
  },
  module: { type: 'commonjs' },
  sourceMaps: 'inline',
};

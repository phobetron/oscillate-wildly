/** Internal key for the default adapter mapping. Custom source names are application data. */
export const model = Symbol.for('oscillate-wildly.model');

export type Model = 'ellipse' | 'rose' | 'helix' | 'lissajous' | 'lorenz' | 'duffing' | 'vander-pol';

export const modelOf = (source: object): Model | undefined =>
  (source as { readonly [model]?: Model })[model];

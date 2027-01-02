# Runnable quickstart

[Library overview](../README.md)

Animate a purple dot with TypeScript and [Rsbuild](https://rsbuild.rs/guide/start/quick-start).
The dot orbits every six seconds until you click **Remove animation**.

Already have a project that handles npm imports? Start with the
[HTML marker example](../README.md#animate-a-dom-marker-with-an-adapter).

## Create the project

With Node.js 20.19 or later and pnpm installed, run these commands.

```sh
mkdir motion-demo
cd motion-demo
pnpm init
pnpm add oscillate-wildly
pnpm add -D @rsbuild/core typescript
mkdir src
```

In `motion-demo/package.json`, set `type` and `scripts` to the values below.
Keep the dependencies that pnpm added.

```json
{
  "type": "module",
  "scripts": {
    "dev": "rsbuild dev",
    "build": "rsbuild build",
    "typecheck": "tsc --noEmit"
  }
}
```

## Add the files

Start in `motion-demo`.

### `rsbuild.config.ts`

Rsbuild loads these files and adds the script tag automatically.

```ts
import { defineConfig } from '@rsbuild/core';

export default defineConfig({
  source: { entry: { index: './src/index.ts' } },
  html: { template: './index.html' },
});
```

### `tsconfig.json`

These settings let TypeScript check your code against browser APIs.

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "noEmit": true,
    "verbatimModuleSyntax": true,
    "skipLibCheck": true,
    "lib": ["ES2022", "DOM"]
  },
  "include": ["src"]
}
```

### `index.html`

The `dot` moves inside `orbit`. The animation is decorative, so `aria-hidden`
lets screen readers skip it.

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Oscillate Wildly quickstart</title>
  </head>
  <body>
    <h1>My first animation</h1>
    <div id="orbit" aria-hidden="true">
      <span id="dot"></span>
    </div>
    <button id="remove-orbit" type="button">Remove animation</button>
  </body>
</html>
```

### `src/style.css`

Position the dot at the top left. The library moves it using a CSS transform.

```css
#orbit {
  position: relative;
  width: min(100%, 24rem);
  height: 16rem;
  overflow: hidden;
  background: #eef2ff;
}
#dot {
  position: absolute;
  left: 0;
  top: 0;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #4338ca;
}
```

### `src/index.ts`

`createEllipseMotion` defines the path. `animateDom` moves the dot. Its
controller lets you stop playback and release the element with `dispose()`.

```ts
import './style.css';
import { createEllipseMotion } from 'oscillate-wildly';
import { animateDom } from 'oscillate-wildly/dom';

const viewport = document.querySelector<HTMLElement>('#orbit')!;
const marker = document.querySelector<HTMLElement>('#dot')!;
const removeButton = document.querySelector<HTMLButtonElement>('#remove-orbit')!;

const controller = animateDom(
  { viewport, marker },
  createEllipseMotion({ periodSeconds: 6, inclination: Math.PI / 3 }),
);

removeButton.addEventListener('click', () => {
  controller.dispose(); // Release the animation before removing its target.
  viewport.remove();
  removeButton.disabled = true;
}, { once: true });
```

## Run and verify

```sh
pnpm typecheck
pnpm dev
```

Open the local URL printed by Rsbuild. The dot grows as it comes closer and
shrinks as it moves away. The path leaves space around the edge of the viewport.

- **Change the tilt.** `Math.PI / 3` means 60° in radians. Set `inclination`
  to `0` for a circle with a constant dot size.
- **Change the speed.** Set `periodSeconds` to `3` to double the speed.
- **Stop the demo.** Click **Remove animation**. The box disappears and the
  button becomes disabled.

If the dot stays still, check your device's reduced motion setting. If the
dot is missing, check that the CSS loads and the HTML IDs match the selectors.
The `!` tells TypeScript to assume the element exists without checking.

Run `pnpm build` to create the files for static hosting in `dist/`.

In a framework, start playback when the elements appear and call `dispose()`
when the component leaves the page. See [integration examples](./integration.md)
or [choose another motion](./motions.md).

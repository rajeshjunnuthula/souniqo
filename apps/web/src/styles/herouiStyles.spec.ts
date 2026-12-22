import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * globals.css imports HeroUI's stylesheets one component at a time (the full
 * import would add ~400 KB of CSS to every page). The risk: using a component
 * whose stylesheet is not imported renders it silently unstyled.
 * This test fails in that case, and names the line to add.
 */

const srcDir = path.resolve(import.meta.dirname, '..');
const globalsCss = readFileSync(
  path.join(srcDir, 'styles/globals.css'),
  'utf8',
);

const require = createRequire(import.meta.url);
const stylesComponentsDir = path.join(
  path.dirname(require.resolve('@heroui/styles/package.json')),
  'dist/components',
);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return sourceFiles(full);
    }
    const isSource =
      /\.tsx?$/.test(entry.name) && !entry.name.includes('.spec.');
    return isSource ? [full] : [];
  });
}

/** Every component name imported from '@heroui/react' by our own code. */
function usedHeroUiComponents(): string[] {
  const names = new Set<string>();
  for (const file of sourceFiles(srcDir)) {
    const code = readFileSync(file, 'utf8');
    for (const match of code.matchAll(
      /import\s*\{([^}]+)\}\s*from\s*['"]@heroui\/react['"]/g,
    )) {
      for (const part of (match[1] ?? '').split(',')) {
        const name = part.trim().split(/\s+as\s+/)[0] ?? '';
        if (name && !name.startsWith('type ')) {
          names.add(name);
        }
      }
    }
  }
  return [...names].sort();
}

const kebab = (name: string) =>
  name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();

/** HeroUI names its files inconsistently (field-error.css but textfield.css), so try both. */
function stylesheetFor(component: string): string | undefined {
  return [kebab(component), component.toLowerCase()].find((name) =>
    existsSync(path.join(stylesComponentsDir, `${name}.css`)),
  );
}

describe('HeroUI stylesheet imports', () => {
  const components = usedHeroUiComponents();

  it('finds the HeroUI components our code uses', () => {
    expect(components).toContain('Button');
    expect(components).toContain('TextField');
  });

  it.each(components)(
    'imports the stylesheet for %s (if it has one)',
    (component) => {
      const stylesheet = stylesheetFor(component);
      if (stylesheet === undefined) {
        return;
      } // e.g. Form renders a plain <form> and has no stylesheet
      expect(
        globalsCss,
        `${component} is used but globals.css has no import for it. Add: @import '@heroui/styles/components/${stylesheet}.css' layer(components);`,
      ).toContain(`@heroui/styles/components/${stylesheet}.css`);
    },
  );
});

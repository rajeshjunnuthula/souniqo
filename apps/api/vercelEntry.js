// Vercel checks that the start file exists before it builds anything, so it cannot be pointed at
// dist/, which only exists after the build. What runs in the end is dist/vercel/main.js, which
// Vercel finds through `outputDirectory` in vercel.json.
import './dist/vercel/main.js';

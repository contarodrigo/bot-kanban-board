import { defineConfig } from 'vitest/config'

// Panel tests import `orca/testing`, which only `orca plugin test .` provides.
export default defineConfig({
  test: { exclude: ['**/node_modules/**', '**/.orca/**', 'src/panel/**'] },
})

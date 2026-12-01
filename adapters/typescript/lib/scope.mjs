// What the extractor reads when a config sets no scope, and what it leaves out.

/* The file names the extractor parses. */
export const CODE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']

/* Left out of a scope the extractor works out for itself: tests and their fixtures, evals, instruments, tools, scripts and
   build output. A pattern matches when "/" plus the file's path contains it. A config's own include brings any of them back. */
export const TEST_PATTERNS = ['/test/', '/tests/', '/test-d/', '/__tests__/', '/__mocks__/', '/e2e/', '/fixtures/', '/__fixtures__/', '.test.', '.test-d.', '.spec.']
export const DEFAULT_EXCLUDE = [...TEST_PATTERNS, '/evals/', '/instruments/', '/tools/', '/scripts/', '/dist/', '/examples/', '/example/']

export const matches = (patterns, file) => patterns.some(p => `/${file}`.includes(p))

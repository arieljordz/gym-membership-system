const ts = () => new Date().toISOString();

// Keep test output readable: only errors are printed under NODE_ENV=test
// (set TEST_VERBOSE=1 to see everything).
const quiet = () => process.env.NODE_ENV === "test" && !process.env.TEST_VERBOSE;

export const logger = {
  info: (...args) => {
    if (!quiet()) console.log(`[${ts()}] [INFO] `, ...args);
  },
  warn: (...args) => {
    if (!quiet()) console.warn(`[${ts()}] [WARN] `, ...args);
  },
  error: (...args) => console.error(`[${ts()}] [ERROR]`, ...args),
  debug: (...args) => {
    if (process.env.NODE_ENV !== "production" && !quiet()) console.debug(`[${ts()}] [DEBUG]`, ...args);
  },
};

export default logger;

/**
 * The fields of an error that are safe and useful to log.
 *
 * A Prisma message quotes the arguments of the failed query, which can include a
 * message body or a student's name, so only its code and stack frames are kept.
 */
export function describeError(error: unknown): Record<string, unknown> {
  if (!(error instanceof Error)) {
    return { error: String(error) };
  }

  const code = (error as { code?: unknown }).code;
  const frames = (error.stack ?? '')
    .split('\n')
    .filter((line) => /^\s+at /.test(line))
    .slice(0, 15)
    .map((line) => line.trim());

  return {
    errorName: error.name,
    ...(typeof code === 'string' ? { errorCode: code } : {}),
    ...(error.name.startsWith('PrismaClient') ? {} : { error: error.message }),
    stack: frames,
  };
}

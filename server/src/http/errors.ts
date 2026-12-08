export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  static badRequest(message: string, details?: unknown): AppError {
    return new AppError(400, 'bad_request', message, details);
  }

  static unauthorized(message = 'Authentication required'): AppError {
    return new AppError(401, 'unauthorized', message);
  }

  static forbidden(message = 'You do not have permission to perform this action'): AppError {
    return new AppError(403, 'forbidden', message);
  }

  static notFound(message = 'Resource not found'): AppError {
    return new AppError(404, 'not_found', message);
  }

  static conflict(message: string): AppError {
    return new AppError(409, 'conflict', message);
  }

  static serviceUnavailable(message = 'The service is temporarily unavailable'): AppError {
    return new AppError(503, 'service_unavailable', message);
  }
}

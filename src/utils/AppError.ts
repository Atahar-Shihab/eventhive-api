export interface ErrorDetail {
  field: string;
  message: string;
}

/** Custom operational HTTP error handled by the centralized error middleware. */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly errors?: ErrorDetail[];
  public readonly isOperational: boolean;

  constructor(statusCode: number, message: string, errors?: ErrorDetail[]) {
    super(message);
    this.statusCode = statusCode;
    this.errors = errors;
    this.isOperational = true;
    Object.setPrototypeOf(this, new.target.prototype);
    Error.captureStackTrace(this, this.constructor);
  }
}

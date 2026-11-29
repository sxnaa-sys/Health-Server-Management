import { sendError } from '../middleware/errors.js';

export function validateRequest(source, schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      return sendError(
        res,
        400,
        'INVALID_REQUEST',
        'The request contains unsupported input.',
      );
    }
    res.locals.validated ??= {};
    res.locals.validated[source] = result.data;
    next();
  };
}

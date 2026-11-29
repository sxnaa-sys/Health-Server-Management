export function sendError(res, status, code, message) {
  const requestId = res.locals.requestId;
  const error = { code, message, ...(requestId && { requestId }) };
  return res.status(status).json({ ok: false, error });
}

export function handleErrors(logger) {
  return (error, req, res, _next) => {
    if (res.headersSent) {
      req.socket.destroy();
      return;
    }
    if (error.type === 'entity.parse.failed') {
      return sendError(
        res,
        400,
        'INVALID_JSON',
        'The request body is not valid JSON.',
      );
    }
    if (error.type === 'entity.too.large') {
      return sendError(
        res,
        413,
        'PAYLOAD_TOO_LARGE',
        'The request body is too large.',
      );
    }
    if (
      error.type === 'encoding.unsupported' ||
      error.type === 'charset.unsupported'
    ) {
      return sendError(
        res,
        415,
        'UNSUPPORTED_ENCODING',
        'The request encoding is unsupported.',
      );
    }
    logger.error(
      {
        status: 500,
        ...(res.locals.requestId && { requestId: res.locals.requestId }),
      },
      'Unhandled request error',
    );
    return sendError(
      res,
      500,
      'INTERNAL_ERROR',
      'An unexpected error occurred.',
    );
  };
}

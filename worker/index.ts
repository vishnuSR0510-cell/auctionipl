// Worker entry point. The runtime only allows handlers and Durable Object classes to be exported here.
// Routing lives in ./router.ts; room state lives in ./room.ts.

import { ErrorCode } from '../shared/errors';
import { errorResponse, handleRequest } from './router';

export { RoomDurableObject } from './room';

export default {
  async fetch(request, env): Promise<Response> {
    try {
      return await handleRequest(request, env);
    } catch (err) {
      // Log only the error type and message; never request bodies (they can contain tokens).
      console.error('Unhandled error', err instanceof Error ? `${err.name}: ${err.message}` : 'unknown');
      return errorResponse(ErrorCode.INVALID_MESSAGE, 'Internal error', 500);
    }
  },
} satisfies ExportedHandler<Env>;
